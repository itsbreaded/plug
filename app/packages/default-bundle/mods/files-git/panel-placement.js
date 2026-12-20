const placements = new WeakMap();
const key = 'panel-placement';

export function panelPlacement(ctx) {
  return placements.get(ctx);
}

// Load before the first launch so a late read can't move a panel the user just docked.
export async function loadPanelPlacement(ctx) {
  const saved = await ctx.storage.get(key).catch(error => ctx.log('Cannot load panel placement: ' + error));
  const dimension = (value, fallback) => Number.isSafeInteger(value) && value > 0 ? value : fallback;
  const listSize = value => Number.isSafeInteger(value) && value >= 0;
  let state = {
    open: saved?.open === true,
    detached: saved?.detached === true,
    width: dimension(saved?.width, 1280),
    height: dimension(saved?.height, 900),
    lists: Object.fromEntries(Object.entries(saved?.lists ?? {}).filter(([, width]) => listSize(width))),
  };
  let timer;
  function save() {
    clearTimeout(timer);
    timer = undefined;
    if (!ctx.signal.aborted)
      void ctx.storage.set(state, key).catch(error => ctx.log('Cannot save panel placement: ' + error));
  }
  placements.set(ctx, {
    get open() { return state.open; },
    get detached() { return state.detached; },
    listWidth(id, fallback) { return state.lists[id] ?? fallback; },
    resizeList(id, width) {
      if (!listSize(width) || state.lists[id] === width) return;
      state = { ...state, lists: { ...state.lists, [id]: width } };
      save();
    },
    options() {
      return {
        width: Math.min(state.width, screen.availWidth),
        height: Math.min(state.height, screen.availHeight),
        onResize({ width, height }) {
          if (!state.detached || width <= 0 || height <= 0 || (width === state.width && height === state.height)) return;
          state = { ...state, width, height };
          clearTimeout(timer);
          timer = setTimeout(save, 120);
        },
      };
    },
    remember({ open, detached = state.detached }) {
      if (state.open === open && state.detached === detached && !timer) return;
      state = { ...state, open, detached };
      save();
    },
  });
  window.addEventListener('pagehide', () => { if (timer) save(); }, { signal: ctx.signal });
}
