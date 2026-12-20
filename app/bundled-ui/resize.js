export const sidebarCss = `
.plug-resizable-sidebar { position:relative; display:flex; flex-direction:column; flex:none; min-height:0; }
.plug-sidebar-body { display:flex; flex-direction:column; flex:1; min-height:0; overflow:clip; }
.plug-sidebar-resize { position:absolute; top:0; right:-4px; width:8px; height:100%; cursor:col-resize; z-index:5; background:transparent; touch-action:none; -webkit-app-region:no-drag; }
.plug-sidebar-resize::after { content:''; position:absolute; top:0; bottom:0; left:50%; width:1px; background:var(--sidebar-divider,transparent); pointer-events:none; }
.plug-sidebar-resize:is(:hover,:active,:focus-visible)::after { background:var(--plug-resize-hover); }
@media (prefers-reduced-motion: no-preference) {
  .plug-resizable-sidebar:not(.resizing) { transition:width 180ms ease-out; }
}
`;

// Preview the rail during a drag. Only the owner commits the expanded width.
export function resizableSidebar(React) {
  return function ResizableSidebar({
    collapsed = false, expandedWidth, commit, render, className = '', label = 'Resize sidebar',
    collapsible = true, available = Infinity,
  }) {
    const railWidth = collapsible ? 44 : 0;
    const minimum = collapsible ? 190 : 0;
    const maximum = Math.max(railWidth, collapsible ? Math.min(460, available) : available);
    const sidebar = React.useRef(null);
    const active = React.useRef(null);
    const [dragWidth, setDragWidth] = React.useState(null);
    const clamp = value => Math.max(railWidth, Math.min(maximum, value));
    const width = clamp(dragWidth ?? (collapsed ? railWidth : Math.max(minimum, expandedWidth)));
    const isRail = value => railWidth > 0 && value < 120;
    const save = value => {
      if (isRail(value)) return collapsed ? undefined : commit(true);
      return commit(false, clamp(Math.max(minimum, Math.round(value))));
    };
    const start = event => {
      if (event.button !== 0 || active.current) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      active.current = { id: event.pointerId, x: event.clientX, width: sidebar.current.getBoundingClientRect().width };
    };
    const move = event => {
      const drag = active.current;
      if (drag?.id !== event.pointerId) return;
      const delta = event.clientX - drag.x;
      if (Math.abs(delta) >= 4 || dragWidth !== null) setDragWidth(clamp(drag.width + delta));
    };
    const end = async event => {
      const drag = active.current;
      if (drag?.id !== event.pointerId) return;
      // Ignore lost capture while the settings write is in flight.
      active.current = {};
      try {
        const delta = event.clientX - drag.x;
        if (event.type === 'pointerup' && Math.abs(delta) >= 4) await save(clamp(drag.width + delta));
      } catch {
        // The settings API reports failures. Return to the saved width.
      } finally {
        active.current = null;
        setDragWidth(null);
      }
    };
    function keyDown(event) {
      const apply = value => { void save(value)?.catch(() => {}); };
      if (active.current) return;
      if (event.key === 'Enter' && collapsible) apply(collapsed ? Math.max(minimum, expandedWidth) : railWidth);
      else if (event.key === 'Home') apply(railWidth);
      else if (event.key === 'End') apply(maximum);
      else return resizeKey(event, delta => {
        if (collapsed && delta < 0) return;
        const next = collapsed ? minimum : width <= minimum && delta < 0 ? railWidth : width + delta * 24;
        apply(next);
      });
      event.preventDefault();
      event.stopPropagation();
    }
    const showRail = dragWidth === null ? collapsed : isRail(width);
    return React.createElement('aside', {
      ref: sidebar, style: { width },
      className: 'plug-resizable-sidebar ' + className + (dragWidth === null ? '' : ' resizing') + (collapsed ? ' collapsed' : ''),
    },
      React.createElement('div', { className: 'plug-sidebar-body' }, render(showRail)),
      React.createElement('div', {
        className: 'plug-sidebar-resize', title: collapsible ? 'Drag to resize, collapse, or expand the sidebar' : label,
        tabIndex: 0, role: 'separator', 'aria-orientation': 'vertical', 'aria-label': label,
        'aria-valuemin': railWidth, 'aria-valuemax': maximum, 'aria-valuenow': Math.round(width),
        onKeyDown: keyDown, onPointerDown: start, onPointerMove: move, onPointerUp: end,
        onPointerCancel: end, onLostPointerCapture: end,
      }));
  };
}

// The caller owns geometry and persistence. Dispose the active drag on unmount
// or when the pair of regions changes.
export function trackResize(event, active, { move, commit, cancel }) {
  if (event.button !== 0 || active.current) return;
  event.preventDefault();
  const bar = event.currentTarget;
  const host = bar.ownerDocument.defaultView;
  const pointer = event.pointerId;
  const update = e => {
    if (e.pointerId !== pointer) return;
    if (!bar.isConnected) return stop();
    move(e);
  };
  const end = e => {
    if (e.pointerId === pointer) stop(e.type === 'pointerup' && bar.isConnected);
  };
  const abort = () => stop();
  function stop(save = false) {
    host.removeEventListener('pointermove', update);
    host.removeEventListener('pointerup', end);
    host.removeEventListener('pointercancel', end);
    host.removeEventListener('blur', abort);
    bar.classList.remove('dragging');
    active.current = null;
    if (save) commit();
    else cancel();
  }
  active.current = abort;
  bar.classList.add('dragging');
  host.addEventListener('pointermove', update);
  host.addEventListener('pointerup', end);
  host.addEventListener('pointercancel', end);
  host.addEventListener('blur', abort);
}

export function resizeKey(event, move) {
  const vertical = event.currentTarget.getAttribute('aria-orientation') === 'vertical';
  const keys = vertical ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
  const index = keys.indexOf(event.key);
  if (index < 0) return;
  event.stopPropagation();
  event.preventDefault();
  move(index ? 1 : -1);
}
