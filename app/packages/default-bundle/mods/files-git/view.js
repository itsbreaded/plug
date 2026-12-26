import { forms, layers } from './generated/bundled-ui.js';
import { feedback } from './feedback.js';
import { desktop, dispatch } from './desktop.js';
import { workspace } from './workspace.js';
import { imageCache, pipeText, writeText } from './files.js';
import { controls } from './react-controls.js';

// When the panel actually unmounts, keep only
// draft text and its original comparison basis, never the previous view or host.
const suspended = new Map();
const listeners = new Map();

export function observeGuest(directory, cx, host = globalThis.window, doc = globalThis.document) {
  const group = listeners.get(directory) ?? new Set();
  listeners.set(directory, group);
  const notify = () => cx.notify();
  group.add(notify);
  host?.addEventListener?.('focus', notify);
  host?.addEventListener?.('blur', notify);
  doc?.addEventListener?.('visibilitychange', notify);
  const cleanup = cx.cleanup;
  cx.cleanup = () => {
    group.delete(notify);
    if (!group.size) listeners.delete(directory);
    host?.removeEventListener?.('focus', notify);
    host?.removeEventListener?.('blur', notify);
    doc?.removeEventListener?.('visibilitychange', notify);
    cleanup?.();
  };
  return () => group.forEach((refresh) => refresh());
}

export function guestWindow(doc = globalThis.document) {
  const platform = globalThis.navigator?.platform ?? '';
  return {
    active: doc?.hasFocus?.() ?? true,
    visible: doc?.visibilityState !== 'hidden',
    platform: platform.startsWith('Win') ? 'windows' : platform.startsWith('Mac') ? 'macos' : 'linux',
  };
}

export async function optionalText(read) {
  try {
    return await read();
  } catch (error) {
    if (error.code === 'ENOENT' || /(?:^|: )ENOENT: no such file or directory, open /.test(error.message))
      return null;
    throw error;
  }
}
export function preserveDrafts(view, key, cx, peerId) {
  if (!(view.drafts instanceof Map)) return;
  const cleanup = cx.cleanup;
  cx.cleanup = () => {
    const drafts = suspended.get(key) ?? new Map();
    for (const [id, doc] of view.drafts) {
      doc.editor?.sourceModel?.dispose();
      if (!doc.editable || !doc.editor) continue;
      const value = doc.editor.value();
      if (value === doc.savedValue) continue;
      const { original, savedValue, crlf, bom } = doc;
      drafts.set(JSON.stringify([id, peerId(doc.on)]), { value, original, savedValue, crlf, bom });
    }
    if (drafts.size) suspended.set(key, drafts);
    cleanup?.();
  };
  const notify = cx.notify;
  cx.notify = () => {
    if (cx.stopped) return;
    const drafts = suspended.get(key);
    if (drafts)
      for (const [id, doc] of view.drafts) {
        const saved = JSON.stringify([id, peerId(doc.on)]);
        const draft = drafts.get(saved);
        if (!draft) continue;
        if (!doc?.editable || !doc.editor || doc.loading) continue;
        drafts.delete(saved);
        if (!drafts.size) suspended.delete(key);
        if (doc.editor.value() === draft.value) continue;
        const { value, ...basis } = draft;
        doc.conflict = doc.original !== draft.original;
        Object.assign(doc, basis);
        doc.editor.set_value(value);
      }
    notify();
  };
}

export function session(redraw, report) {
  let stopped = false;
  const timers = new Set();
  function schedule(ms, fn, repeat = false) {
    if (stopped) return;
    const id = (repeat ? setInterval : setTimeout)(() => {
      if (!repeat) timers.delete(id);
      cx.invoke(fn);
    }, ms);
    timers.add(id);
    return {
      cancel() {
        clearTimeout(id);
        timers.delete(id);
      },
    };
  }
  const cx = {
    notify() {
      if (!stopped) redraw();
    },
    invoke(fn, value, event) {
      if (stopped || !fn) return;
      const task = Object.create(cx);
      task.stop_propagation = () => {
        event?.stopPropagation();
        event?.preventDefault();
      };
      try {
        Promise.resolve(fn(value, task)).catch(cx.error);
      } catch (e) {
        cx.error(e);
      }
    },
    error(e) {
      if (!stopped) report(e?.message || String(e), e);
    },
    spawn(fn) {
      let done = false;
      schedule(0, async () => {
        try {
          await fn(cx);
        } finally {
          done = true;
        }
      });
      return { is_done: () => done || stopped };
    },
    timer: {
      every: (ms, fn) => schedule(ms, () => fn(cx), true),
      after: (ms, fn) => schedule(ms, () => fn(cx)),
    },
    sleep: (ms) => new Promise((resolve) => schedule(ms, resolve)),
    read_from_clipboard: () => navigator.clipboard.readText(),
    write_to_clipboard: (text) => navigator.clipboard.writeText(text),
    get stopped() {
      return stopped;
    },
    dispose() {
      if (stopped) return;
      stopped = true;
      cx.cleanup?.();
      for (const id of timers) clearTimeout(id);
      timers.clear();
    },
    check() {
      if (stopped) throw Error('Mod unloaded');
    },
  };
  return cx;
}

export function palette(t) {
  const onAccent = t.accent_foreground ?? t.solid_foreground ?? t.background;
  return {
    ...t,
    chrome: t.chrome ?? t.surface,
    dim: t.dim ?? t.muted,
    input: t.input ?? t.border,
    canvas: t.canvas ?? t.background,
    popover: t.popover ?? t.raised,
    solid: t.solid ?? t.accent,
    solid_foreground: t.solid_foreground ?? onAccent,
    accent_foreground: onAccent,
  };
}

function Peek({ ctx, target, close }) {
  const { api, React: R } = ctx,
    h = R.createElement;
  const world = api.useWorld();
  const t = world.terminals.find((item) => item.address === target.address);
  const live =
    world.connected &&
    world.coreId === target.core &&
    t?.state === 'live' &&
    t.created_ms === target.created &&
    t.parent === target.parent &&
    !api.locatePane(target.address);
  const ref = R.useRef(null);
  const [pending, busy] = R.useState(false);
  const [error, report] = R.useState('');
  R.useLayoutEffect(() => {
    if (!live) return close();
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, [live]);
  if (!live) return null;
  async function keep() {
    busy(true);
    try {
      const now = api.getState().world;
      if (
        now.coreId !== target.core ||
        now.terminals.find((item) => item.address === t.address)?.created_ms !== target.created
      )
        throw Error('Helper changed');
      await dispatch(api, null, 'terminal.keep', { terminal: t.address });
      close();
    } catch (e) {
      report(e.message);
      busy(false);
    }
  }
  const { Button } = forms(ctx.React);
  return h(
    layers(ctx.React).Dialog,
    {
      ref,
      onCancel: close,
      'aria-label': 'Helper preview',
      style: {
        width: 'min(94vw,1000px)',
        height: '80vh',
        margin: 'auto',
        padding: 0,
        background: 'var(--plug-background)',
        color: 'inherit',
        border: '1px solid var(--plug-border)',
        display: 'flex',
        flexDirection: 'column',
      },
    },
    h(
      'header',
      {
        style: {
          display: 'flex',
          padding: 8,
          gap: 8,
          alignItems: 'center',
          borderBottom: '1px solid var(--plug-border)',
        },
      },
      h(
        'strong',
        { style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
        t.name || t.title || t.address,
      ),
      t.machine && h('span', null, t.machine),
      error && h('span', { role: 'alert' }, error),
      h(Button, { pending, onClick: keep }, 'Keep as tab'),
      h(Button, { onClick: close }, 'Close'),
    ),
    h(
      'div',
      { style: { flex: 1, minHeight: 0, position: 'relative' } },
      h(api.TerminalPreview, { address: t.address }),
    ),
  );
}

// A vault scan can finish after its Space has gone off screen. Use the
// guest's own matching and editor logic without changing the visible list,
// saved selection, scroll position or focus.
function finishCard(cards, entry, request, cx) {
  const { machine, folder, scope, ticket } = request;
  if (
    cards.machine === machine &&
    cards.folder === folder &&
    cards.scope === scope &&
    cards.ticket === ticket
  )
    return;
  const editors = cards.editors.filter((editor) => !cards.selected || editor !== cards.editor);
  if (!editors.length) return;
  const background = {
    ...request,
    ...entry,
    editors,
    editor: { closeFind() {} },
    editorClock: cards.editorClock,
    saved: { [scope]: cards.saved[scope] },
    saveSelection() {},
    autoScroll: { stop() {} },
    rows: () => [],
    query: { set_value() {} },
    select(file, task) {
      if (!file || (cards.machine === machine && cards.folder === folder && cards.selected === file)) return;
      cards.select.call(this, file, task);
    },
  };
  cards.syncSelection.call(background, cx, false, true);
  cards.editorClock = background.editorClock;
}

function trackCardScans(cards) {
  const { load, deactivate } = cards;
  const scans = new Map();
  cards.deactivate = function (...args) {
    scans.clear();
    return deactivate.apply(this, args);
  };
  cards.load = function (cx, ...args) {
    const key = this.machine + '\u0000' + this.folder;
    const previous = this.loads.get(key);
    const requests = new Map();
    // load also schedules a folder watcher. Only the completed listing
    // releases requests, and a forced reload supersedes the old task.
    const context = Object.create(cx);
    context.spawn = (fn) =>
      cx.spawn(async (task) => {
        await fn(task);
        if (scans.get(key) !== requests || this.loads.has(key)) return;
        scans.delete(key);
        const entry = this.vaults.get(key);
        if (!entry?.loaded || entry.error) return;
        for (const request of requests.values()) finishCard(this, entry, request, task);
      });
    load.call(this, context, ...args);
    if (this.loads.get(key) !== previous) {
      scans.set(key, requests);
      remember();
    }
  };
  return remember;

  function remember() {
    const { machine, folder, scope, ticket, editorContext } = cards;
    const requests = scans.get(machine + '\u0000' + folder);
    if (!requests || (!ticket && !cards.saved[scope]?.file)) return;
    requests.delete(scope);
    requests.set(scope, { machine, folder, scope, ticket, editorContext });
    if (requests.size > cards.editors.length) requests.delete(requests.keys().next().value);
  }
}

// The supplied Files & Git panel already owns a four-editor LRU. Its vault and
// empty-selection paths call detach(), which drops the buffer, pending reads
// and prepared Markdown. Leave those slots available for its normal lookup.
export function retainCards(cards) {
  if (
    !Array.isArray(cards?.editors) ||
    !cards.editors.length ||
    !cards.editors.includes(cards.editor) ||
    cards.editor.constructor === Object ||
    !['syncFolder', 'syncSelection', 'select', 'deactivate'].every((k) => typeof cards[k] === 'function') ||
    !cards.editors.every((e) => typeof e.detach === 'function' && typeof e.open === 'function')
  )
    return;
  const { syncFolder, select } = cards;
  const remember =
    cards.loads && cards.vaults && cards.saved && typeof cards.load === 'function'
      ? trackCardScans(cards)
      : null;
  const blank = new cards.editor.constructor(
    cards.autoScroll,
    () => {},
    cards.drafts,
    () => false,
  );
  let navigating = false;
  for (const editor of cards.editors) {
    const detach = editor.detach;
    editor.detach = function (...args) {
      if (navigating && !cards.selected && cards.editor === this) {
        // A list-only view must have no active document or keyboard target.
        cards.editor = blank;
        return;
      }
      return detach.apply(this, args);
    };
  }
  // During the containment check there is no selected document yet. Let
  // repeated opens join that check instead of taking another editor slot.
  const opening = new WeakMap();
  cards.select = function (file, ...args) {
    const pending =
      file &&
      this.editors.find((editor) => {
        const target = opening.get(editor);
        return (
          editor.access?.checking &&
          target?.access === editor.access &&
          target.file === file &&
          target.machine === this.machine &&
          target.folder === this.folder
        );
      });
    const editors = this.editors;
    if (pending) {
      this.editor = pending;
      this.editors = [pending];
    }
    navigating = !file;
    try {
      const result = select.call(this, file, ...args);
      const { editor, machine, folder } = this;
      if (file && editor.access?.checking)
        opening.set(editor, { access: editor.access, file, machine, folder });
      return result;
    } finally {
      this.editors = editors;
      navigating = false;
    }
  };
  cards.syncFolder = function (cx) {
    const { folder, machineLoaded } = this;
    navigating = true;
    try {
      syncFolder.call(this, cx);
    } finally {
      navigating = false;
    }
    remember?.();
    if (this.loaded && this.folder && (this.folder !== folder || this.machineLoaded !== machineLoaded)) {
      // Restore from the cached listing before the local rescan finishes.
      this.syncSelection(cx, false, true);
    }
  };
}

export function panelIcons(h, cx, asset) {
  const icons = new Map();
  function icon(path) {
    const file = path.split('/').pop();
    if (!icons.has(path)) {
      const fallback = {
        'git-compare.svg': '⇄',
        'chevron-left.svg': '‹',
        'files.svg': '▤',
        'chevron-down.svg': '⌄',
        'chevron-right.svg': '›',
        'folder.svg': '▰',
        'plus.svg': '+',
        'minus.svg': '−',
        'spinner.svg': '…',
        'git-branch.svg': '⑂',
      };
      icons.set(path, fallback[file] || '·');
      if (/^mods\/(?:[\w-]+\/)*[\w.-]+\.svg$/.test(path)) {
        asset(path)
          .then((svg) => {
            if (!svg || cx.stopped) return;
            const url = 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
            icons.set(
              path,
              h('span', {
                style: {
                  display: 'block',
                  width: '100%',
                  height: '100%',
                  background: 'currentColor',
                  mask: url + ' center / contain no-repeat',
                },
              }),
            );
            cx.notify();
          })
          .catch(() => {});
      }
    }
    return icons.get(path);
  }
  return icon;
}

export async function mount(ctx, cx, root, placement, services) {
  const { enabled, load, child: mountChild, asset } = services;
  const prefix = 'plug:' + root + ':';
  const directory = root.slice(0, root.lastIndexOf('/'));
  const name = root.slice(root.lastIndexOf('/') + 1);
  const sharedKey = (k) => 'plug:' + directory + ':shared:' + k;
  const storage = {
    removeItem: (k) => {
      cx.check();
      localStorage.removeItem(prefix + k);
    },
    getItem: (k) => localStorage.getItem(prefix + k),
    setItem: (k, v) => {
      cx.check();
      localStorage.setItem(prefix + k, v);
    },
  };
  const world = workspace(ctx.api, placement);
  const { tab, machine, spaces, panes, focused } = world;
  const props = placement.props ?? {
    ...(root.endsWith('/win98') ? { role: 'desktop' } : {}),
    pane: focused()?.pane,
    terminal: placement.address,
    space: placement.spaceKey,
    folder: spaces().find((s) => s.active)?.folder,
  };
  cx.open_url = (url) => ctx.host.openExternal(url);
  // Parallel Git reads may share one in-flight identity probe. Never cache
  // a successful probe across later requests or across panel lifetimes.
  let probing;
  async function verifyCore() {
    cx.check();
    probing ??= ctx.host.run('hc', ['server', 'status', '--json']).finally(() => { probing = null; });
    const result = await probing;
    const expected = ctx.api.getState().world.coreId;
    if (!expected || result.code || JSON.parse(result.stdout).core?.id !== expected)
      throw Error('hc and Plug must use the same core to access remote files');
    cx.check();
  }
  if (machine) await verifyCore();
  const [cache, { default: libraries }, { default: create }] = await Promise.all([
    imageCache(ctx, cx), import('./generated/controls.js'), load(),
  ]);
  cx.check();
  const broadcast = observeGuest(directory, cx);
  const commands = [];
  let dialog, resolveCommand;
  function peek(target) {
    const close = () => {
      if (dialog === node) {
        dialog = null;
        cx.notify();
      }
    };
    const node = h(Peek, { ctx, target, close, key: target.address });
    dialog = node;
    cx.notify();
  }
  const layout = {
    id: 'main',
    get hidden() {
      return !!placement.dock?.current?.expanded;
    },
    active: 'workspace-view',
    children: [
      { id: 'files-git-panel', get hidden() { return name !== 'files-git' || !!placement.panelWindow?.hidden; } },
    ],
  };
  const h = ctx.React.createElement;
  function show(prompt, content) {
    if (dialog) throw Error('Close the current dialog first');
    function close() {
      dialog = null;
      cx.notify();
    }
    dialog = h(
      'div',
      {
        role: 'dialog',
        style: {
          position: placement.tree ? 'fixed' : 'absolute',
          inset: '8%',
          zIndex: 10,
          overflow: 'auto',
          padding: 16,
          background: 'var(--plug-background)',
          border: '1px solid var(--plug-border)',
        },
        onKeyDown: (e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            close();
          }
        },
      },
      h(forms(ctx.React).Button, { onClick: () => close() }, 'Close'),
      h('p', null, prompt),
      content,
    );
    cx.notify();
  }
  let child,
    closing = false;
  function closeChild() {
    const old = child;
    child = null;
    // A dismissed overlay must release its shared state before the next open.
    old?.instance?.close();
    old?.cx.dispose();
    if (old) cx.notify();
  }
  const cleanup = cx.cleanup;
  cx.cleanup = () => {
    closeChild();
    cleanup?.();
  };
  function focusDialog(el) {
    if (el && !el.contains(el.ownerDocument.activeElement)) el.focus();
  }
  function openChild(mod, properties) {
    if (!/^[\w-]+$/.test(mod) || (placement.depth ?? 0) >= 6) throw Error('Invalid or recursive overlay');
    if (!enabled(mod))
      throw Error('Missing Files & Git dialog: ' + mod);
    const overlay = crypto.randomUUID();
    closeChild();
    const guest = { id: overlay, properties, cx: session(cx.notify, cx.error) };
    child = guest;
    mountChild(ctx, guest.cx, directory + '/' + mod, {
      ...placement,
      closing: false,
      parentImages: { get: (path) => cache.urls.get(cache.home + '/' + path) },
      openSibling: openChild,
      depth: (placement.depth ?? 0) + 1,
      props: { ...properties, overlay },
      close: () => {
        if (child === guest)
          queueMicrotask(() => {
            if (child === guest) closeChild();
          });
      },
    })
      .then((instance) => {
        if (child === guest) {
          guest.instance = instance;
          cx.notify();
        }
      })
      .catch((error) => {
        if (child === guest) {
          closeChild();
          cx.error(error);
        }
      });
    return overlay;
  }
  const api = {
    feedback: feedback(ctx),
    checking: () => false,
    window: () => placement.panelWindow?.hidden ? { ...guestWindow(), active: false, visible: false } : guestWindow(placement.panelWindow?.child?.document),
    panelWindow: () => placement.panelWindow,
    layout: () => placement.tree?.root ?? layout,
    spaces,
    panes,
    focused,
    ...desktop(ctx, cx, { ...placement, directory, asset }, props, verifyCore),
    closeOverlay(id) {
      if (closing || cx.stopped) return;
      if (placement.close && (!id || id === props.overlay)) {
        placement.closing = true;
        return placement.close();
      }
      if (child && child.id === id) return closeChild();
      if (!id) placement.dock?.current?.close();
    },
    machines: () => ctx.api.getState().world.machines,
    settings: () => {
      const s = ctx.api.getState().settings;
      return {
        zoom: 1,
        font_size: s?.terminalFontSize ?? 13,
        font_family: s?.terminalFontFamily || 'monospace',
      };
    },
    theme: () => palette(ctx.api.getState().theme),
    shared: (key) =>
      JSON.parse(localStorage.getItem(sharedKey(key)) ?? storage.getItem('shared:' + key) ?? 'null'),
    setShared: (key, value) => {
      cx.check();
      const serialized = JSON.stringify(value ?? null);
      if (localStorage.getItem(sharedKey(key)) !== serialized) {
        localStorage.setItem(sharedKey(key), serialized);
        broadcast();
      }
      return null;
    },
    exec: async (file, args, { cwd: dir, on, stdin, input, timeout, signal } = {}) => {
      cx.check();
      if (input != null || (stdin != null && typeof stdin !== 'string')) throw Error('Expected text input');
      const deadline = Math.min(600000, Math.max(1, Math.ceil(Number(timeout) || 30000)));
      if (on || world.machine || file === 'hc') await verifyCore();
      if (on) {
        world.checkPeer(on);
        const argsForHost = ['exec', '--on', on];
        if (dir) argsForHost.push('--cwd', dir);
        argsForHost.push('--timeout', String(Math.ceil(deadline / 1000)));
        if (stdin != null) argsForHost.push('--stdin');
        argsForHost.push('--', file, ...args);
        signal?.throwIfAborted();
        let result;
        if (stdin == null && !signal) result = await ctx.host.run('hc', argsForHost);
        else {
          const child = await ctx.host.spawn('hc', argsForHost);
          const cancel = () => child.cancel().catch(() => {});
          signal?.addEventListener('abort', cancel, { once: true });
          try {
            result = await pipeText(child, stdin ?? '', () => {
              signal?.throwIfAborted();
              cx.check();
              world.checkPeer(on);
            }, deadline);
            signal?.throwIfAborted();
          } finally {
            signal?.removeEventListener('abort', cancel);
          }
        }
        world.checkPeer(on);
        // The guest probes for sh on unknown machines. A failed spawn is distinct from an exit code.
        if (result.code) {
          let failure;
          try {
            failure = JSON.parse(result.stderr).error;
          } catch {}
          if (failure?.kind === 'spawn_failed') throw Error(failure.message);
        }
        return result;
      }
      const executable = file === 'node' ? '@plug/node' : file;
      if (stdin != null)
        return pipeText(await ctx.host.spawn(executable, args, { cwd: dir }), stdin, cx.check, deadline);
      return ctx.host.run(executable, args, dir, deadline);
    },
    readTextFile: async (path, options) => {
      cx.check();
      if (options?.on) {
        await verifyCore();
        world.checkPeer(options.on);
        const res = await ctx.host.run('hc', ['file', 'read', '--on', options.on, '--', path]);
        world.checkPeer(options.on);
        if (res.code) {
          let error;
          try {
            error = JSON.parse(res.stderr).error;
          } catch {}
          if (error?.kind === 'not_found' && error.message?.startsWith('no file ')) return null;
          throw Error(res.stderr || 'Remote file read failed');
        }
        return res.stdout;
      }
      if (path === cache.home + '/settings.json') return null;
      return optionalText(() => ctx.host.readText(path));
    },
    writeRemoteText: async (path, text, expected, on) => {
      await verifyCore();
      const check = () => { cx.check(); world.checkPeer(on); };
      check();
      await writeText(ctx.host, path, text, expected, check, on);
      check();
    },
    writeTextFile: (path, text, expected) => {
      cx.check();
      return writeText(ctx.host, path, text, expected, cx.check);
    },
    appHome: () => cache.home,
    notify: (title, body) => {
      cx.check();
      ctx.notify(String(title?.title ?? title), title?.body ?? body);
    },
    nextCommand: () =>
      new Promise((resolve) => {
        if (commands.length) resolve(commands.shift());
        else resolveCommand = resolve;
      }),
    watchFolder: cache.watchFolder,
    pickFolder: (options) => ctx.host.pickDirectory(
      JSON.stringify([name, options?.prompt ?? '']), placement.panelWindow?.child ?? undefined,
    ),
    run: (cmd, { id, ...size } = {}) => {
      if (closing) return;
      if (placement.tree?.update(cmd, id, size)) return;
      const node = id === 'main' ? layout : layout.children.find((child) => child.id === id);
      cx.check();
      const open = placement.closing ? placement.openSibling : openChild;
      if (cmd === 'mod.open') return open(size.name, {});
      if (cmd === 'layout.show' && id === 'files-git-panel' && name !== 'files-git')
        return open('files-git', {});
      if (id === 'panel' && cmd === 'layout.show' && child) return;
      if (cmd === 'tab.rename' && !size.name)
        return open('prompt', {
          title: 'Rename tab',
          value: spaces()
            .flatMap((s) => s.tabs)
            .find((t) => t.id === id)?.name,
          command: { name: cmd, args: { id } },
        });
      if (cmd === 'files-git.collapse') return placement.dock?.current?.expand(false);
      if (cmd === 'layout.select') {
        if (size.child === 'workspace-view')
          return placement.close ? placement.close() : placement.dock?.current?.close();
        const target = { files: 'files', changes: 'changes' }[size.child];
        if (target) return open(target, {});
      }
      if (!cmd.startsWith('layout.')) {
        try {
          return Promise.resolve(dispatch(ctx.api, world, cmd, { id, ...size }, peek)).catch(cx.error);
        } catch (e) {
          return cx.error(e);
        }
      }
      if (!node || !['layout.resize', 'layout.show', 'layout.hide'].includes(cmd))
        return cx.error(Error('Unsupported action: ' + cmd));
      if (cmd === 'layout.resize') node.size = size;
      else if (node === layout) placement.dock?.current?.expand(cmd === 'layout.hide');
      else if (cmd === 'layout.hide') {
        if (placement.close) placement.close();
        else placement.dock?.current?.close();
      }
      cx.notify();
    },
    openOverlay: ({ mod, props }) => {
      if (closing || cx.stopped) return;
      if (placement.closing) return placement.openSibling(mod, props);
      return openChild(mod, props);
    },
  };
  const icon = panelIcons(h, cx, asset);
  const ui = controls(ctx, cx, icon, libraries(ctx), () => placement.panelWindow?.child?.document ?? document);

  const View = await create({
    peerId: world.peerId,
    imageUrl: path => cache.urls.get(cache.home + '/' + path) ?? placement.parentImages?.get(path),
    ctx,
    props,
    actions: api,
    preview: {
      show,
      error: (error) => cx.error(error),
      close() {
        dialog = null;
        cx.notify();
      },
    },
    ui,
    storage,
    crypto: { randomUUID: () => crypto.randomUUID() },
    fs: cache.fs,
  });
  cx.check();
  if (typeof View !== 'function') throw Error('Expected a default View class in main.js');
  const view = new View();
  view.init?.(props, cx);
  // Files & Git already keys shared drafts by machine and absolute path.
  const follows = name === 'files-git';
  if (follows) retainCards(view.obsidian);
  preserveDrafts(view, follows ? root : JSON.stringify([root, tab, machine]), cx, world.peerId);
  return {
    replaced: world.replaced,
    settingsChanged(markdownMode) {
      if (!cx.stopped) cx.invoke(() => view.settingsChanged?.(cx, markdownMode));
    },
    follow() {
      if (cx.stopped) return;
      if (follows) cx.invoke(() => view.workspace?.tick?.(cx));
      cx.notify();
    },
    close() {
      if (closing) return;
      closing = true;
      cx.invoke(() => view.close?.(cx));
    },
    dirty: () =>
      view.drafts instanceof Map &&
      [...view.drafts.values()].some((doc) => doc.saving || view.editor?.dirty?.(doc)),
    command(name) {
      cx.check();
      if (!resolveCommand) {
        if (commands.length >= 32) throw Error('Mod command queue is full');
        commands.push(name);
        return;
      }
      resolveCommand(name);
      resolveCommand = null;
    },
    render: () => {
      return h(
        ctx.React.Fragment,
        null,
        view.render(cx),
        dialog,
        child?.instance &&
          h(
            'div',
            {
              role: 'dialog',
              key: child.id,
              style: {
                position: placement.tree ? 'fixed' : 'absolute',
                inset: placement.tree ? '8%' : 0,
                outline: 'none',
                ...(placement.tree && {
                  borderRadius: 8,
                  border: '1px solid var(--plug-border)',
                  boxShadow: '0 12px 42px var(--plug-shadow)',
                }),
                background: 'var(--plug-background)',
                zIndex: 20,
                overflow: 'auto',
              },
              tabIndex: -1,
              ref: focusDialog,
              onKeyDown: (e) => {
                if (e.key === 'Escape' && !e.defaultPrevented) {
                  e.stopPropagation();
                  closeChild();
                }
              },
            },
            child.instance.render(),
          ),
      );
    },
  };
}
