import { runGit } from './git.js';
import { forms, formCss, layerCss, searchPicker } from '../generated/bundled-ui.js';

const styles = `@scope ([data-worktree]) {
  ${formCss} ${layerCss}
  .plug-btn[role=option] { width:100%; white-space:normal; overflow-wrap:anywhere; text-align:left; justify-content:flex-start; }
  .plug-btn[aria-selected=true] { background:var(--plug-selected); border-color:var(--plug-accent); }
}`;

const targets = new WeakMap();
export const worktreesSetting = 'worktrees.enabled';
const worktreesEnabled = (ctx) => ctx.getSetting(worktreesSetting) === true;

async function invoke(ctx, id, args, signal) {
  const result = await ctx.api.invokeCommand('worktree.' + id, args, signal);
  if (result?.error) throw new Error(result.error);
  return result;
}

export function source(entry) {
  for (const terminal of entry.terminals) {
    const cwd = terminal.raw?.foreground?.cwd || terminal.cwd;
    if (terminal.state === 'live' && cwd) return cwd;
  }
  return entry.space.folder;
}

export async function provideMenu(ctx, target, placement, signal) {
  if (target !== 'space' || !worktreesEnabled(ctx) || !ctx.views.slots().includes('workspace.overlay')) return [];
  const entry = ctx.api.listSpaces().find((item) => item.key === placement.spaceKey && item.machine === placement.machine);
  if (!entry) return [];
  const repo = source(entry);
  if (!repo) return [{ title: 'Space directory unavailable' }];
  try {
    const { worktrees } = await invoke(ctx, 'list', { repo, ...(entry.machine ? { machine: entry.machine } : {}) }, signal);
    if (signal.aborted || !worktreesEnabled(ctx)) return [];
    return ['new', 'open'].map((mode) => ({
      title: mode === 'new' ? 'New worktree' : 'Open worktree',
      run() {
        if (!worktreesEnabled(ctx) || !ctx.api.listSpaces().some((item) => item.key === entry.key)) return;
        targets.set(ctx, { entry: { key: entry.key, machine: entry.machine }, mode, repo, worktrees });
        ctx.views.openOverlay('checkout');
      },
    }));
  } catch (error) {
    if (signal.aborted || !worktreesEnabled(ctx) || error.message === 'not_repository') return [];
    return [{ title: error.message === 'git_unavailable' ? 'Git unavailable on this machine' : 'Could not inspect Git worktrees' }];
  }
}

export const checkout = {
  slot: 'workspace.overlay', unframed: true,
  render(ctx) {
    const { Button } = forms(ctx.React);
    const target = targets.get(ctx);
    const enabled = worktreesEnabled(ctx);
    if (enabled && target) return ctx.React.createElement(SpaceWorktree, { ctx, target });
    return ctx.html`<div data-worktree=""><style>${styles}</style><div className="plug-overlay center"><section className="plug-modal narrow" role="dialog">
      <p>${enabled ? 'Choose a worktree action from a Space menu.' : 'Worktrees are disabled in Files & Git settings.'}</p>
      <${Button} data-plug-overlay-focus onClick=${ctx.views.closeOverlay}>Close<//>
    </section></div></div>`;
  },
};

function SpaceWorktree({ ctx, target }) {
  const { html, api } = ctx;
  const { Button, Field } = forms(ctx.React);
  const { useState, useEffect } = ctx.React;
  useEffect(() => () => {
    if (targets.get(ctx) === target) targets.delete(ctx);
  }, [ctx, target]);
  const dialog = ctx.React.useRef(null);
  const restoreFocus = ctx.React.useRef(null);
  const current = () => dialog.current?.isConnected && targets.get(ctx) === target && !ctx.signal.aborted;
  const close = () => { if (current()) ctx.views.closeOverlay(); };
  const currentSpace = (key) => api.listSpaces().find((entry) => entry.key === key);
  const worktreeCommand = (id, args) => invoke(ctx, id, args);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const list = ctx.React.useRef(null);
  const [preview, setPreview] = useState(null);
  const [created, setCreated] = useState(null);
  const [busy, setBusy] = useState(false);
  ctx.React.useLayoutEffect(() => {
    const root = dialog.current;
    if (busy) root.focus({ preventScroll: true });
    else if (root.ownerDocument.activeElement === root) {
      const previous = restoreFocus.current;
      const next = root.contains(previous) && !previous.disabled ? previous : root.querySelector('button:not(:disabled)');
      next?.focus({ preventScroll: true });
    }
  }, [busy]);
  const [error, setError] = useState('');
  const [mode, setMode] = useState(target.mode);
  const machine = target.entry.machine;
  const machineArgs = machine ? { machine } : {};
  const [branches, setBranches] = useState([]);
  useEffect(() => {
    if (mode !== 'new') return;
    let active = true;
    runGit(ctx, machine, target.repo, 'for-each-ref', '--format=%(refname:strip=2)', 'refs/heads')
      .then(output => {
        if (!active) return;
        const taken = new Set(target.worktrees.map(tree => tree.branch));
        setBranches(output.split(/\r?\n/).filter(name => name && !taken.has(name)));
      }).catch(() => {}); // Manual names still go through authoritative preparation.
    return () => { active = false; };
  }, [ctx, mode, target, machine]);
  const canonical = (path) => {
    const value = String(path || '');
    const windows = /^(?:[a-z]:[\\/]|\\\\|\/\/)/i.test(target.worktrees[0]?.path);
    return (windows ? value.replaceAll('\\', '/').toLowerCase() : value).replace(/\/+$/, '');
  };
  const checkoutFor = (folder, worktrees) => {
    const path = canonical(folder);
    return worktrees
      .filter((tree) => {
        const root = canonical(tree.path);
        return path === root || path.startsWith(root + '/');
      }).sort((a, b) => b.path.length - a.path.length)[0];
  };
  const verify = () => {
    // A slow Git reply may outlive this opening of the chooser, even when
    // the plugin and source Space are both still present.
    if (!current()) throw new Error('Worktree chooser closed.');
    if (!currentSpace(target.entry.key)) throw new Error('The source Space is no longer available.');
  };
  const open = async (tree) => {
    verify();
    const { worktree, worktrees } = await worktreeCommand('resolve', {
      ...machineArgs, repo: target.repo, path: tree.path,
    });
    if ((tree.branch && tree.branch !== worktree.branch) ||
      (!tree.verificationPending && !tree.branch && (worktree.branch || tree.head !== worktree.head))) {
      throw new Error('The selected worktree changed. Reopen the chooser.');
    }
    verify();
    const match = api.listSpaces().find((space) => space.machine === target.entry.machine &&
      [space.space.folder, source(space)]
        .some((folder) => canonical(checkoutFor(folder, worktrees)?.path) === canonical(worktree.path)));
    if (match) api.selectSpace(match.key);
    else await api.spaceNew({ machine: target.entry.machine, folder: worktree.path });
    close();
  };
  const run = async (operation) => {
    restoreFocus.current = dialog.current.ownerDocument.activeElement;
    setBusy(true);
    setError('');
    try { await operation(); }
    catch (failure) { if (current()) setError(String(failure?.message || failure)); }
    finally { if (current()) setBusy(false); }
  };
  const picking = mode === 'open' && !created;
  const picker = searchPicker({
    items: created ? [created] : target.worktrees, query: picking ? query : '',
    text: tree => (tree.branch || tree.head) + ' ' + tree.path,
    index, wrap: false, close,
    move(next) {
      setIndex(next);
      list.current?.children[next]?.scrollIntoView({ block:'nearest' });
    },
    choose(tree) { if (tree && !busy) void run(() => open(tree)); },
  });
  return html`<div data-worktree=""><style>${styles}</style><div className="plug-overlay center" onMouseDown=${(event) => {
    if (!busy && event.target === event.currentTarget) close();
  }} onKeyDown=${(event) => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
    event.stopPropagation();
    if (!busy) close();
  }}>
    <section ref=${dialog} tabIndex="-1" className="plug-modal narrow" role="dialog" aria-modal="true" aria-busy=${busy} aria-label=${mode === 'new' ? 'New worktree' : 'Open worktree'}>
      <div className="plug-modal-head"><span className="plug-modal-title">${mode === 'new' ? 'New worktree' : 'Open worktree'}</span></div>
      <div className="plug-modal-body">
        ${mode === 'new' && html`<label className="plug-field">Branch
          <span className="plug-hint">Choose a local branch or enter a new name.</span>
          <datalist id="plug-local-branches">${branches.map(name => html`<option key=${name} value=${name} />`)}</datalist>
        </label>`}
        <${Field} list=${mode === 'new' ? 'plug-local-branches' : undefined} autoFocus data-plug-overlay-focus aria-label=${mode === 'new' ? 'Branch' : 'Search worktrees'}
          role=${picking ? 'combobox' : undefined} aria-controls=${picking ? 'plug-worktrees' : undefined}
          aria-expanded=${picking || undefined} aria-activedescendant=${picking && picker.matches[index] ? 'plug-tree-' + index : undefined}
          onKeyDown=${picking && !busy ? picker.onKeyDown : undefined}
          value=${query} disabled=${busy || Boolean(created)} onChange=${(event) => {
            setQuery(event.target.value); setPreview(null); setIndex(0);
          }} />
        ${preview ? html`<p><strong>${preview.branch ? 'Create new branch ' + preview.branch + ' from HEAD' : 'Use existing branch ' + preview.ref}</strong></p>
          <p style=${{overflowWrap:'anywhere'}}>${preview.path}</p>` : null}
        ${mode === 'open' && html`<div id="plug-worktrees" role="listbox" aria-label="Worktrees" ref=${list}>
          ${picker.matches.map((tree, i) => html`<p key=${tree.path}><${Button} disabled=${busy}
            id=${'plug-tree-' + i} ...${picker.option(i)}>${tree.branch || tree.head} \u00b7 ${tree.path}<//></p>`)}
          ${!picker.matches.length && html`<p className="plug-hint">No matching worktrees.</p>`}
        </div>`}
        ${error ? html`<p role="alert">${error}</p>` : null}
      </div>
      <div className="plug-modal-foot">
        <${Button} disabled=${busy} onClick=${close}>Cancel<//>
        ${mode === 'new' ? html`<${Button} variant="primary" disabled=${busy || !query.trim()}
          onClick=${() => void run(async () => {
            verify();
            if (!preview) {
              const home = machine ? null : api.userHome();
              if (!machine && !home) throw new Error('Home directory unavailable');
              setPreview(await worktreeCommand('prepare', {
                ...machineArgs, repo: target.repo, branch: query.trim(), ...(home ? { root: `${home}/.plug/worktrees` } : {}),
              }));
              return;
            }
            const tree = await worktreeCommand('create', {
              ...machineArgs, repo: target.repo, path: preview.path, ...(preview.branch ? { branch: preview.branch } : {}),
              ref: preview.ref, expectedBranch: preview.expectedBranch,
            }).catch((failure) => {
              if (failure.message !== 'worktree_outcome_unknown') throw failure;
              return { path: preview.path, branch: preview.expectedBranch, verificationPending: true };
            });
            setCreated(tree);
            setMode('open');
            if (tree.verificationPending) {
              setError(tree.verificationError === 'branch_changed'
                ? 'Git created a checkout on a different branch or in detached HEAD. Check the destination below.'
                : 'Verify and open the checkout at the path below.');
              return;
            }
            await open(tree);
          })}>${preview ? (preview.branch ? 'Create branch and worktree' : 'Create worktree') : 'Preview destination'}<//>` : null}
      </div>
    </section>
  </div></div>`;
}
