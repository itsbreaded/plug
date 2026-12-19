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
