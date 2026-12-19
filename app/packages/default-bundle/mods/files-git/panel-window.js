// The session and its models stay in Panel. Only the rendered controls move.
export function usePanelWindow(ctx, host, target, view) {
  const { useLayoutEffect, useRef, useState } = ctx.React;
  const [child, setChild] = useState(null);
  const current = useRef(null);
  const pending = useRef([]);

  useLayoutEffect(() => () => {
    const popup = current.current;
    current.current = null;
    if (popup) {
      target.dock.current?.setDetached?.(null, false);
      popup.close();
    }
  }, []);

  useLayoutEffect(() => {
    const dock = target.dock.current;
    function send(action) {
      if (view) view.command(action);
      else if (target.spaceKey) pending.current.push(action);
    }
    function focus() {
      current.current?.focus();
      send('focus');
    }
    function attach(restore = true) {
      const popup = current.current;
      if (!popup) return;
      current.current = null;
      dock.setDetached(null, restore);
      setChild(null);
      if (!popup.closed) popup.close();
    }
    function detach() {
      if (current.current) return focus();
      if (!dock?.setDetached) throw Error('This layout cannot detach panels');
      const popup = ctx.openWindow({ title: 'Files & Git', width: 960, height: 760 });
      const doc = popup.document;
      doc.body.style.cssText = 'margin:0;height:100vh;overflow:hidden;background:var(--plug-background);color:var(--plug-foreground)';
      doc.body.style.fontFamily = 'var(--plug-font-ui)';
      doc.body.style.userSelect = 'none';
      current.current = popup;
      popup.addEventListener('pagehide', () => {
        if (current.current === popup && !ctx.signal.aborted) host.current?.('dock');
      }, { once: true });
      dock.setDetached(() => host.current?.('focus'));
      setChild(popup);
    }
    function command(action) {
      if (action === 'detach') return detach();
      if (action === 'dock') return current.current ? attach() : focus();
      if (action === 'toggle') {
        if (current.current) return attach(false);
        return dock?.close();
      }
      if (action === 'focus') return focus();
      if (action === 'expand' && child) return focus();
      child?.focus();
      send(action);
    }
    host.current = command;
    if (view) for (const action of pending.current.splice(0)) send(action);
    return () => { if (host.current === command) host.current = null; };
  });
  target.panelWindow = {
    child, detachable: !!target.dock.current?.setDetached, command: action => host.current?.(action),
  };
  return child;
}
