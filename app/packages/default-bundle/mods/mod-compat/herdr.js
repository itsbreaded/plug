import { workspace } from './workspace.js';
import { imageCache, writeText } from './files.js';
import { controls } from './gpui.js';
import { loadGraph } from './modules.js';

// A Plug workspace tab unmounts when the user returns to a terminal. Keep only
// draft text and its original comparison basis, never the previous view or host.
const suspended = new Map();
export function preserveDrafts(view, key, cx) {
  if (!(view.drafts instanceof Map)) return;
  const cleanup = cx.cleanup;
  cx.cleanup = () => {
    const drafts = suspended.get(key) ?? new Map();
    for (const [id, doc] of view.drafts) {
      if (!doc.editable || !doc.editor) continue;
      const value = doc.editor.value();
      if (value === doc.savedValue) continue;
      const { original, savedValue, crlf, bom } = doc;
      drafts.set(id, { value, original, savedValue, crlf, bom });
    }
    if (drafts.size) suspended.set(key, drafts);
    cleanup?.();
  };
  const notify = cx.notify;
  cx.notify = () => {
    if (cx.stopped) return;
    const drafts = suspended.get(key);
    if (drafts)
      for (const [id, draft] of drafts) {
        const doc = view.drafts.get(id);
        if (!doc?.editable || !doc.editor || doc.loading) continue;
        drafts.delete(id);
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
      if (!stopped) report(e.message || String(e));
    },
    spawn(fn) {
      schedule(0, () => fn(cx));
    },
    timer: {
      every: (ms, fn) => schedule(ms, () => fn(cx), true),
      after: (ms, fn) => schedule(ms, () => fn(cx)),
    },
    sleep: (ms) => new Promise((resolve) => schedule(ms, resolve)),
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

function palette(t) {
  return {
    ...t,
    canvas: t.background,
    popover: t.raised,
    ansi1: t.danger,
    ansi2: t.done,
    ansi3: t.warning,
    ansi4: t.accent,
    ansi5: t.working,
    solid: t.accent,
    solid_foreground: t.background,
  };
}

export async function herdr(ctx, cx, root, folder, placement) {
  const read = async (path) => {
    cx.check();
    const source = await ctx.host.readText(root + '/' + path);
    cx.check();
    return source;
  };
  const files = new Map([['mod.json', await read('mod.json')]]);
  const manifest = JSON.parse(files.get('mod.json'));
  if (manifest.title != null && typeof manifest.title !== 'string')
    throw Error('Expected a text title in mod.json');
  const prefix = 'compat:' + root + ':';
  const storage = {
    getItem: (k) => localStorage.getItem(prefix + k),
    setItem: (k, v) => {
      cx.check();
      localStorage.setItem(prefix + k, v);
    },
  };
  const unsupported = (name) => () => {
    throw Error('Unsupported in herdr adapter: ' + name);
  };
  const { tab, machine, spaces, panes, focused, agents } = workspace(ctx.api, placement, folder);
  async function verifyCore() {
    cx.check();
    const result = await ctx.host.run('hc', ['server', 'status', '--json']);
    const expected = ctx.api.getState().world.coreId;
    if (!expected || result.code || JSON.parse(result.stdout).core?.id !== expected)
      throw Error('hc and Plug must use the same core to access remote files');
    cx.check();
  }
  if (machine) await verifyCore();
  if (folder && !/^(?:[A-Za-z]:[\\/]|[\\/]{2}|\/)/.test(folder))
    throw Error('Choose an absolute local working directory.');
  const cache = await imageCache(ctx, cx);
  cx.check();
  let dialog, resolveCommand;
  const layout = { id: 'main', children: [{ id: 'multiagent-git-panel', hidden: false }] };
  const h = ctx.React.createElement;
  function show(prompt, content, resolve) {
    if (dialog) throw Error('Close the current dialog first');
    function close(value) {
      dialog = null;
      cx.notify();
      resolve?.(value);
    }
    dialog = h(
      'form',
      {
        role: 'dialog',
        style: {
          position: 'absolute',
          inset: '8%',
          zIndex: 10,
          overflow: 'auto',
          padding: 16,
          background: 'var(--plug-background)',
          border: '1px solid var(--plug-border)',
        },
        onSubmit: (e) => {
          e.preventDefault();
          close(e.target.elements.path?.value?.trim());
        },
        onKeyDown: (e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            close();
          }
        },
      },
      h('button', { type: 'button', className: 'plug-btn', onClick: () => close() }, 'Close'),
      h('p', null, prompt),
      content,
    );
    cx.notify();
  }
  function image(path) {
    const src = cache.urls.get(cache.home + '/' + path);
    return src
      ? h('img', { src, alt: 'Preview', style: { width: '100%', height: '100%', objectFit: 'contain' } })
      : 'Image unavailable';
  }
  const api = {
    checking: () => false,
    window: () => ({
      active: true,
      visible: true,
      platform: navigator.platform.startsWith('Win') ? 'windows' : 'linux',
    }),
    layout: () => layout,
    spaces,
    panes,
    focused,
    agents,
    machines: () => ctx.api.getState().world.machines,
    settings: () => ({ zoom: 1, font_family: 'monospace' }),
    theme: () => palette(ctx.api.getState().theme),
    shared: (key) => JSON.parse(storage.getItem('shared:' + key) || 'null'),
    setShared: (key, value) => storage.setItem('shared:' + key, JSON.stringify(value ?? null)),
    exec: async (file, args, { cwd: dir, on, stdin, input, timeout } = {}) => {
      cx.check();
      if (stdin != null || input != null) throw Error('Process input unsupported');
      if (on || machine || file === 'hc') await verifyCore();
      if (on) {
        if (on !== machine) throw Error('Unexpected remote machine');
        const argsForHost = ['exec', '--on', on];
        if (dir) argsForHost.push('--cwd', dir);
        if (timeout) argsForHost.push('--timeout', String(Math.min(600, Math.ceil(timeout / 1000))));
        const result = await ctx.host.run('hc', [...argsForHost, '--', file, ...args]);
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
      return ctx.host.run(file, args, dir);
    },
    readTextFile: async (path, options) => {
      cx.check();
      if (options?.on) {
        if (options.on !== machine) throw Error('Unexpected remote machine');
        await verifyCore();
        const res = await ctx.host.run('hc', ['file', 'read', '--on', options.on, '--', path]);
        if (res.code) throw Error(res.stderr || 'Remote file read failed');
        return res.stdout;
      }
      return ctx.host.readText(path);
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
        resolveCommand = resolve;
      }),
    watchFolder: cache.watchFolder,
    pickFolder: ({ prompt } = {}) =>
      new Promise((resolve) =>
        show(
          prompt,
          h(
            'div',
            null,
            h('input', {
              autoFocus: true,
              required: true,
              name: 'path',
              placeholder: 'Absolute folder path',
              className: 'plug-input',
              style: { width: '80%' },
            }),
            h('button', { className: 'plug-btn' }, 'Choose'),
          ),
          resolve,
        ),
      ),
    run: (cmd, { id, ...size } = {}) => {
      const node = id === 'main' ? layout : layout.children.find((child) => child.id === id);
      if (!node || !['layout.resize', 'layout.show', 'layout.hide'].includes(cmd))
        return cx.error(Error('Unsupported action: ' + cmd));
      if (cmd === 'layout.resize') node.size = size;
      else node.hidden = cmd === 'layout.hide';
      cx.notify();
    },
    openOverlay: ({ mod, props }) => {
      if (mod === 'multiagent-git-notes') {
        const text = props.notes.map((n) => n.file + ':' + n.startLine + ' — ' + n.text).join('\n');
        return show(
          'Review notes',
          h(
            'div',
            null,
            h('pre', { style: { whiteSpace: 'pre-wrap', userSelect: 'text' } }, text),
            h(
              'button',
              {
                className: 'plug-btn',
                type: 'button',
                onClick: () => cx.write_to_clipboard(text).catch(cx.error),
              },
              'Copy notes',
            ),
          ),
        );
      }
      if (mod !== 'multiagent-git-image') return unsupported(mod)();
      show(props.name, h('div', { style: { width: props.width, height: props.height } }, image(props.path)));
    },
  };
  const icons = new Map();
  function icon(path) {
    const file = path.split('/').pop();
    if (!icons.has(path)) {
      const fallback = {
        'git-compare.svg': '⇄',
        'chevron-left.svg': '‹',
        'file.svg': '▯',
        'file-text.svg': '▤',
        'files.svg': '▤',
        'x.svg': '×',
        'chevron-down.svg': '⌄',
        'chevron-right.svg': '›',
        'folder.svg': '▰',
        'plus.svg': '+',
        'minus.svg': '−',
        'zoom.svg': '□',
        'spinner.svg': '…',
        'git-branch.svg': '⑂',
      };
      icons.set(path, fallback[file] || '·');
      if (/^mods\/[\w-]+\/[\w-]+\.svg$/.test(path)) {
        ctx.host
          .readText(root.slice(0, root.lastIndexOf('/')) + path.slice(4))
          .then((svg) => {
            const url = 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
            icons.set(
              path,
              ctx.React.createElement('span', {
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
  const ui = controls(ctx.React, cx, icon, image);

  const View = await loadGraph(
    async (file) => {
      const source = await read(file);
      files.set(file, source);
      return source;
    },
    {
      herdr: api,
      // The desktop browser extension starts terminals and controls a native split.
      // Supply a passive preview here without creating terminals behind Plug's Layout.
      adapt(file, exports) {
        if (file !== 'browser-preview.js' || !exports.browserPreviewMethods) return exports;
        return {
          ...exports,
          browserPreviewMethods: {
            openBrowserPreview(doc) {
              if (doc.conflict || this.dirty(doc))
                return cx.error(Error('Resolve conflicts and save before previewing.'));
              if (typeof doc.original !== 'string') return cx.error(Error('Wait for the HTML file to load.'));
              show(
                'Static HTML preview · Scripts and external resources disabled',
                h('iframe', {
                  sandbox: '',
                  title: 'Static HTML preview',
                  style: { border: 0, width: '100%', height: '80%', background: 'white' },
                  srcDoc:
                    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'\">" +
                    doc.original,
                }),
              );
            },
            closeBrowserPreview() {
              dialog = null;
              cx.notify();
            },
          },
        };
      },
      'gpui-kit': ui.kit,
      'gpui-base': ui.base,
      storage,
      crypto: { randomUUID: () => crypto.randomUUID() },
      'fs/promises': cache.fs,
    },
  );
  cx.check();
  if (typeof View !== 'function') throw Error('Expected a default View class in main.js');
  const view = new View();
  view.init?.({}, cx);
  preserveDrafts(view, JSON.stringify([root, tab, machine]), cx);
  return {
    title: manifest.title,
    files,
    dirty: () =>
      view.drafts instanceof Map &&
      [...view.drafts.values()].some((doc) => doc.saving || view.editor?.dirty?.(doc)),
    command(name) {
      cx.check();
      if (!resolveCommand) throw Error('Mod is not waiting for a command');
      resolveCommand(name);
      resolveCommand = null;
    },
    render: () => {
      if (layout.children[0].hidden)
        return h(
          'button',
          { className: 'plug-btn', onClick: () => api.run('layout.show', { id: 'multiagent-git-panel' }) },
          'Reopen Files & Git',
        );
      return h(ctx.React.Fragment, null, ui.render(view.render(cx)), dialog);
    },
  };
}
