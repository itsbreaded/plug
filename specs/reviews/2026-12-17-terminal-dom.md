# Spec review — Ghostty scrollback and Electron resizing — 2026-12-17

- **Reviewer** — Codex
- **Commit reviewed** — working tree based on `d11df94`, including pending viewport and graphics work
- **Scope** — [terminal viewport](../terminal-viewport.md), [selection](../terminal-selection.md), renderer, Electron sizing and regression tests

## Summary

The highest impact defect reproduced was a live pane switching to history after a ten-pixel resize. The grid could also exceed the available text area, and text-only scrolling scheduled image work proportional to the entire history. No spec blockers. D-042 through D-044 and D-046 remain in force.

## Checks performed

- [x] Checked the affected decisions, behavior, open questions and terminal ownership against the implementation.
- [x] Compared Plug with installed `@wterm/dom` and `@wterm/ghostty` 0.6.1. All dependency references below are relative to `app/node_modules`.
- [x] Traced attach, scroll, reflow, tab return and image rendering. Exercised disposable Windows Electron sessions and separate core endpoints.
- [x] Checked regression assertions, file references and links in this review.

## Findings

All findings can be addressed within the existing kernel boundary. None needs a new owner decision. Source paths below are relative to `app/`.

### F-01 — Major · A delayed browser scroll disabled live output

**Where** — `src/renderer/terminal/ghostty-surface.ts`, `resize`, `syncReadingAnchorFromScroll` and render hooks.

**Evidence** — In a captured failure the viewport grew from 533 to 543 CSS pixels with 29 rows throughout. Chromium clamped scrollTop from 18,717 to 18,707. Plug still remembered 18,717. On return to 533 the queued scroll event recorded a history offset of 0.556 rows. Subsequent output widened the gap. A final screenshot alone could miss the transition.

**Resolution** — Refresh the live position even when the grid dimensions stay unchanged. Carry follow intent through rendering and reconcile the final range after cursor placement. Check every delivered live resize and intervening frame, including repeated 600 → 610 → 600 content heights and numbered output batches.

### F-02 — Major · Fit used space occupied by padding and scrollbar

**Where** — `src/renderer/src/terminal/terminal-manager.ts`, `measureFit` and `observeContainer`, plus `src/renderer/src/app/kernel.css`.

**Evidence** — With auto-resize disabled, Plug divided the outer host rectangle by rounded cell metrics. The old test expected 94 × 35 where the drawable area fit 91 × 34. Compare `@wterm/dom/dist/wterm.js` method `_measureGridSize`, which subtracts padding, borders and scrollbar space. The library still measures its typography probe with auto-resize off.

**Resolution** — Use the terminal client area less computed padding, reserve the vertical gutter and retain measured cell precision. Observe the font probe after initialization. Allow horizontal wheel panning on oversized preserved grids. Verify content fit at 940 and 1200 CSS pixels. Multi-monitor scaling and physical trackpad behavior remain manual checks.

### F-03 — Major · A clamped history reader could be saved as live

**Where** — Manager `captureViewport` and surface `restoreViewport`.

**Evidence** — When a taller pane temporarily fits the anchored content below the top, the surface keeps a tracked position while the DOM reports zero gap. The manager discarded that position on capture. Restoring a clamped numeric offset also disposed the tracked cell.

**Resolution** — Give the manager an independently disposable copy of the tracked position. Retain it until the range permits restoration. The regression starts two rows above live, grows the window, switches tabs twice, shrinks and compares the original top line and offset.

### F-04 — Major · Text scrolling scheduled full retained-grid scans

**Where** — Surface `scheduleVirtualRender`, `renderVirtualPlaceholders` and `write`.

**Evidence** — The nested loops read every retained cell per scheduled pass. At 2,000 history rows, 40 live rows and 120 columns that is 244,800 cell lookups per pass. This is a work count, not a timing measurement. The Ghostty adapter parses cells in `@wterm/ghostty/dist/ghostty-core.js`.

**Resolution** — Skip the scan until a possible UTF-8 placeholder lead byte arrives. Keep the signal across split writes and replay. Scrolling moves canvases with their parent grid. The test counts actual renderer calls during text-only resizing and scrolling. The image suite checks pixels after reflow, reattach and restart.

**Proposed follow-up** — Once a possible placeholder has arrived, output can still trigger full scans. Profile image-heavy output before adding a dirty-row index. Include eviction, image deletion, split sequences and width reflow in any cache invalidation test.

### F-05 — Major · Resize timing and test assertions hid different failures

**Where** — Manager `fit`, `viewport-geometry.ts`, `scripts/resize-stress.mjs` and `scripts/qa-ui.mjs`.

**Evidence** — The old eight-row threshold treated ordinary window changes like collapsed panes. The stress test expected a constant distance from the bottom at different heights, although the same text stayed at the top. It also requested sizes below Electron's minimum, sampled before ResizeObserver delivery and accepted the first batch's marker for later batches.

**Resolution** — Coalesce rapid history width reflows, apply ordinary height changes immediately and confirm drastic shrinks after settling. Test the actual top line and offset, exact round trips, delivered window dimensions, frame coverage and distinct live output. Keep partial reports separate and reject unknown test selectors.

### F-06 — Major · Continuous output could outrun the cold visibility check

**Where** — Surface `checkColdFirstPaint` and `_finishRender` integration.

**Evidence** — The steady stream test timed out waiting for visibility. Checking on the next animation frame can compare a newly written core with the previous DOM. The precise ordering of that timeout was not captured.

**Resolution** — Also check readiness at render commit after the existing batching budget. Keep matching edge rows and live-end checks. Test both continuous output and a paused two-part replay.

### F-07 — Major · Horizontal scrolling interfered with saved history and remote grid size

**Where** — Surface `onUserWheel`, manager `measureFit`.

**Evidence** — A forced overflow fixture in a 1040 × 710 Electron window produced a 91 × 35 fit before the preserved grid's horizontal scrollbar appeared and 91 × 34 afterwards. This difference can release a preserved grid without any pane change. Dispatching a horizontal wheel event also advanced the vertical gesture counter even though Chromium handled panning.

**Resolution** — Measure the normal pane height without the temporary horizontal scrollbar when comparing a preserved grid. Classify horizontal panning before cancelling a vertical restore. Both assertions failed before the fix. The test uses a DOM spacer to reproduce overflow and checks the subsequent tab round trip.

### F-08 — Major · The placement parser could drop large or fragmented commands

**Where** — `src/renderer/terminal/kitty-virtual.ts`, `KittyVirtualTracker.feed`.

**Evidence** — The former parser concatenated and rescanned the unfinished transmission on every write. Once the buffer exceeded 2 MiB, it discarded everything except the last 64 KiB before parsing. Two tests failed on the old implementation. One placed a small valid command before a large text burst. The other split a synthetic payload over 33 chunks.

**Resolution** — Keep at most 1,024 control bytes and track delimiters across writes. Ghostty still receives the original bytes. Skip plain text between escapes in the placement and theme scanners. Tests cover all split points, bytewise deletion, long bursts and split theme queries.

### F-09 — Minor · Canvas eviction could leave the cache over budget

**Where** — Surface `imageCanvas`.

**Evidence** — Cache insertion evicted only one entry, even if it was smaller than the incoming allocation. With the cache full, replacing a four-byte entry with an eight-byte image leaves four bytes over budget.

**Resolution** — Evict oldest entries until the new image fits. Render oversized images without caching them. The isolated Kitty check exercises the actual insertion method with synthetic byte counts and a real two-pixel canvas. This budget covers the decoded image cache only.

## Questions added or updated

None. These changes implement existing viewport behavior.

## Fact corrections

No reference-product claims changed. The stress fixture now distinguishes a resize request from the actual Electron content size.

## Resolution log

F-01 through F-09 implemented in the working tree. See [verification](../terminal-viewport.md#electron-resize-regression-checks) for scope and remaining limits.
