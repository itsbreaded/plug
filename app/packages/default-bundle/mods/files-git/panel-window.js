import { panelPlacement } from './panel-placement.js';

// The session and its models stay in Panel. Only the rendered controls move.
export function usePanelWindow(ctx, host, target, view, hidden) {
  const { useLayoutEffect, useRef } = ctx.React;
  const placement = panelPlacement(ctx);
  const { child, visible, setVisible, open, close } = ctx.useDetachedWindow({
    title: 'Files & Git', ...placement.options(),
    onNativeClose: () => {
      placement.remember({ open: false });
      target.dock.current?.setDetached(null, false);
    },
  });
  const pending = useRef([]);
  useLayoutEffect(() => {
    if (child) target.dock.current?.setDetached?.(() => host.current?.('focus'), true, {
      visible, toggle: () => host.current?.('toggle'),
    });
  }, [child, visible]);
  useLayoutEffect(() => () => {
    if (target.panelWindow?.child) target.dock.current?.setDetached?.(null, false);
  }, []);
  useLayoutEffect(() => {
    if (target.dock.current && !child) placement.remember({ open: !hidden });
  }, [child, hidden]);

  useLayoutEffect(() => {
    const dock = target.dock.current;
    function send(action) {
      if (view) view.command(action);
      else if (target.spaceKey) pending.current.push(action);
    }
    function focus() {
      if (child) {
        open();
        placement.remember({ open: true });
      }
      send('focus');
    }
    function attach() {
      placement.remember({ open: true, detached: false });
      if (!child) return focus();
      dock.setDetached(null);
      close();
    }
    function detach() {
      if (child) return focus();
      if (!dock?.setDetached) throw Error('This layout cannot detach panels');
      const popup = open();
      placement.remember({ open: true, detached: true });
      popup.document.body.style.overflow = 'hidden';
      popup.document.body.style.userSelect = 'none';
    }
    function command(action) {
      if (action === 'detach') return detach();
      if (action === 'dock') return attach();
      if (action === 'toggle') {
        if (child) {
          placement.remember({ open: !visible });
          return setVisible(!visible);
        }
        return dock?.close();
      }
      if (action === 'focus') return focus();
      if (action === 'expand' && child) return focus();
      if (child) {
        open();
        placement.remember({ open: true });
      }
      send(action);
    }
    command.hidden = hidden && !child;
    host.current = command;
    if (view) for (const action of pending.current.splice(0)) send(action);
    return () => { if (host.current === command) host.current = null; };
  });
  useLayoutEffect(() => {
    if (!hidden && !child && placement.detached && target.dock.current?.setDetached) {
      try { host.current('detach'); }
      catch (error) { ctx.log('Opening Files & Git in the dock: ' + error); }
    }
  }, [hidden]);
  target.panelWindow = {
    child, hidden: child ? !visible : hidden, detachable: !!target.dock.current?.setDetached, command: action => host.current?.(action),
  };
  return child;
}
