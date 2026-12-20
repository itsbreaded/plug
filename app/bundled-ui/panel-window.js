import { formCss } from './forms.js';
import { panelControls } from './panel-icons.js';

// One controller per panel, one saved preference per plugin activation.
export function createPanelWindow({ storageKey = 'panel-placement', ...options }) {
  const sessions = new WeakMap();
  async function activate(ctx) {
    const saved = await ctx.storage.get(storageKey).catch(error => ctx.log('Cannot load panel placement: ' + error));
    if (ctx.signal.aborted) return;
    let open = saved?.open === true;
    let detached = saved?.detached === true;
    sessions.set(ctx.storage, {
      get open() { return open; },
      get detached() { return detached; },
      save(nextOpen, nextDetached = detached) {
        if (ctx.signal.aborted || (open === nextOpen && detached === nextDetached)) return;
        open = nextOpen;
        detached = nextDetached;
        void ctx.storage.set({ open, detached }, storageKey).catch(error => ctx.log('Cannot save panel placement: ' + error));
      },
    });
  }
  const restoreOnStartup = ctx => sessions.get(ctx.storage)?.open === true;

  function useWindow(ctx, dock, onError = message => ctx.notify(message)) {
    const { React } = ctx;
    const session = sessions.get(ctx.storage);
    const host = React.useRef(dock);
    host.current = dock;
    const { child, visible, open, close, setVisible } = ctx.useDetachedWindow({
      ...options,
      onNativeClose() {
        session.save(false);
        host.current?.setDetached?.(null, false);
      },
    });
    function movePanel() {
      if (!dock?.setDetached) return;
      if (child) {
        session.save(true, false);
        dock.setDetached(null);
        close();
      } else {
        try {
          open();
          session.save(true, true);
        } catch (error) {
          onError('Staying docked. ' + error.message);
        }
      }
    }
    React.useLayoutEffect(() => {
      if (!child) return;
      host.current?.setDetached?.(() => { open(); session.save(true); }, true, {
        visible, toggle() { setVisible(!visible); session.save(!visible); },
      });
    }, [child, visible]);
    React.useLayoutEffect(() => () => {
      if (child && !child.closed) host.current?.setDetached?.(null, false);
    }, [child]);
    React.useLayoutEffect(() => {
      if (child || !dock) return;
      session.save(!dock.hidden);
      if (!dock.hidden && session.detached && dock.setDetached) movePanel();
    }, [child, dock?.hidden]);

    // Compact tools can use the complete frame. Editors with their own
    // toolbar can consume child, hidden and movePanel directly.
    function frame(body, beforeMove) {
      const { PanelToolbar, PanelButton } = panelControls(React);
      const h = React.createElement;
      const content = h('section', { 'data-plug-backdrop':'', 'data-compact-panel':'', style:{
        position:child ? 'relative' : 'absolute', inset:0, height:'100%', display:'flex', flexDirection:'column',
        background:'var(--plug-panel-chrome, var(--plug-detached-chrome, var(--plug-chrome)))',
        color:'var(--plug-foreground)', font:'12px/1.5 var(--plug-font-ui)',
      } },
        h('style', null, '@scope ([data-compact-panel]) {' + formCss + ' * { box-sizing:border-box; min-width:0; } }'),
        h(PanelToolbar, null,
          h('strong', { style:{ flex:1 } }, child ? null : options.title),
          dock?.setDetached && h(PanelButton, { action:child ? 'dock' : 'detach',
            onMouseDown:event => { if (beforeMove) event.preventDefault(); },
            onClick:() => { beforeMove?.(); movePanel(); } }),
          !child && dock && h(PanelButton, { action:'close', onClick:dock.close })),
        h('div', { style:{ padding:12, overflow:'auto' } }, body));
      return child ? ctx.createPortal(content, child.document.body) : content;
    }
    return { child, hidden:child ? !visible : dock?.hidden, movePanel, frame };
  }
  return { activate, restoreOnStartup, useWindow };
}
