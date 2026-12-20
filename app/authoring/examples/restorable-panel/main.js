const key = 'placement';
const sessions = new WeakMap();

function Panel({ ctx, dock }) {
  const { useState, useLayoutEffect, createElement: h } = ctx.React;
  const session = sessions.get(ctx.storage);
  const [draft, setDraft] = useState('');
  const { child, visible, open, close, setVisible } = ctx.useDetachedWindow({
    title: 'Sample panel',
    width: Math.min(session.state.width, screen.availWidth),
    height: Math.min(session.state.height, screen.availHeight),
    onResize(size) { session.resize(size); },
    onNativeClose() {
      session.save({ open: false });
      dock?.setDetached?.(null, false);
    },
  });
  function detach() {
    try {
      open();
      session.save({ open: true, detached: true });
    } catch {
      ctx.notify('Could not open a window. Staying docked.');
    }
  }
  useLayoutEffect(() => {
    if (child || !dock) return;
    session.save({ open: !dock.hidden });
    if (!dock.hidden && session.state.detached && dock.setDetached) detach();
  }, [dock?.hidden, child]);
  useLayoutEffect(() => {
    if (!child) return;
    dock?.setDetached?.(() => { open(); session.save({ open: true }); }, true, {
      visible, toggle() { setVisible(!visible); session.save({ open: !visible }); },
    });
    return () => dock?.setDetached?.(null, false);
  }, [child, visible]);
  function attach() {
    session.save({ open: true, detached: false });
    dock?.setDetached?.(null);
    close();
  }
  const content = h('section', { 'data-plug-backdrop': '', style: {
    background: 'var(--plug-panel-chrome, var(--plug-detached-chrome, var(--plug-chrome)))', padding: 12 } },
    h('button', { disabled: !dock?.setDetached, onClick: child ? attach : detach }, child ? 'Dock sample' : 'Detach sample'),
    h('textarea', { 'data-plug-pane-focus': '', 'aria-label': 'Session draft', value: draft, onChange: e => setDraft(e.target.value) }));
  return child ? ctx.createPortal(content, child.document.body) : content;
}

export default {
  async activate(ctx) {
    const saved = await ctx.storage.get(key);
    const dimension = (n, fallback) => Number.isSafeInteger(n) && n > 0 ? n : fallback;
    let timer;
    const session = {
      state: {
        open: saved?.open === true, detached: saved?.detached === true,
        width: dimension(saved?.width, 700), height: dimension(saved?.height, 500),
      },
      save(patch) {
        if (ctx.signal.aborted) return;
        clearTimeout(timer);
        session.state = { ...session.state, ...patch };
        void ctx.storage.set(session.state, key).catch(() => {
          if (!ctx.signal.aborted) ctx.notify('Could not save placement');
        });
      },
      resize(size) {
        session.state = { ...session.state, ...size };
        clearTimeout(timer);
        timer = setTimeout(() => session.save({}), 120);
      },
    };
    ctx.onCleanup(() => clearTimeout(timer));
    sessions.set(ctx.storage, session);
  },
  panels: {
    sample: {
      title: 'Sample panel', slot: 'workspace.right', keepMounted: true,
      restoreOnStartup: ctx => sessions.get(ctx.storage).state.open,
      render: (ctx, placement) => ctx.React.createElement(Panel, { ctx, dock: placement.dock }),
    },
  },
};
