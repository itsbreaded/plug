export interface GridSize {
  cols: number;
  rows: number;
}

export interface PreservedGridDecision {
  startupFit: GridSize | null;
  preserved: boolean;
}

/**
 * Decide whether a preserved remote grid should stay pinned against a pane fit.
 * `requestFit` is the pane geometry measured when attach was requested; it stays
 * the basis even if the pane resizes while the attach is awaiting a response, so
 * a later fit can release preservation. An existing fit covers hidden reconnects
 * where no pane is mounted.
 */
export function resolvePreservedGrid(
  meta: { preservedSize: boolean; cols: number; rows: number },
  requested: GridSize,
  requestFit: GridSize | null,
  existingStartupFit: GridSize | null,
): PreservedGridDecision | null {
  if (!meta.preservedSize) return null;
  const basis = requestFit ?? existingStartupFit ?? requested;
  const preserved = meta.cols !== basis.cols || meta.rows !== basis.rows;
  return {
    startupFit: preserved ? basis : null,
    preserved,
  };
}

/** Only an unpainted attach with replay may wait for its first output chunk. */
export function shouldAwaitFirstPaint(alreadyAttached: boolean, receivedPaint: boolean): boolean {
  return !alreadyAttached && !receivedPaint;
}

/**
 * Defer a drastic shrink until the layout settles. A transient tiny host during
 * a remount or window transition must not resize the PTY: a running TUI redraws
 * for only a few rows and stays top-aligned after the pane grows back.
 */
export function shouldDeferFit(previous: GridSize, next: GridSize, settled: boolean, returning = false): boolean {
  if (settled) return false;
  const rowShrink = previous.rows - next.rows;
  const colShrink = previous.cols - next.cols;
  if (rowShrink <= 0 && colShrink <= 0) return false;
  return returning || next.rows < 6 || next.cols <= 10 ||
    (rowShrink >= 8 && next.rows * 3 <= previous.rows * 2) ||
    (colShrink >= 8 && next.cols * 3 <= previous.cols * 2);
}
