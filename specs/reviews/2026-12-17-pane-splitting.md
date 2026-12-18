# Spec review — pane splitting and Electron resizing — 2026-12-17

- **Reviewer** Codex
- **Commit reviewed** Working tree based on d11df94
- **Scope** [Default Layout](../experience.md), [shared tree](../herdr-core.md), [Layout API](../mods.md) and [terminal viewport](../terminal-viewport.md)

## Summary

Split and close exposed problems in local geometry, focus and scroll restoration. A separate fit delay affected both split panes and Electron window changes during continuous output. All findings below were addressed directly. No outstanding blocker within this scope.

## Checks performed

- [x] Checked D-026, D-036 and D-039/D-040 against shared tree ownership and Layout behavior.
- [x] Checked cross-spec references, mod boundaries, evidence and open questions.
- [x] Checked behavior with unit tests and isolated Electron runs using disposable homes and separate core endpoints.

## Findings

### F-01 — Local overrides followed the wrong node

- **Major** in `app/src/renderer/src/app/store.ts`. A shared split bypassing local action bookkeeping changed an unrelated sibling from about 636 to 539 CSS pixels. A local swap could also disappear after collapse.
- **Resolution** Reconcile wrappers and promotions when applying shared snapshots. Transfer local operations and weights once via `pane-slots.ts`. Preserve later focus choices when replies arrive out of order.

### F-02 — DOM moves lost scrollback

- **Major** in `layouts/default.js` and `TerminalPane.tsx`. Swapping moved a scroll container in Chromium. A reader went from scrollTop 906 to zero and a live pane finished 4,356 pixels above bottom.
- **Resolution** Keep slots stable by position. Run attachment and cleanup in the layout phase, retaining the emulator and viewport by address. Check both terminals independently across swap, split, zoom, window resize and collapse.

### F-03 — Late initialization stole keyboard focus

- **Major** in `ghostty-surface.ts`. WTerm 0.6.1 calls input.focus during initialization (`@wterm/dom/dist/wterm.js`, line 446). Delaying a background pane reproduced focus loss.
- **Resolution** Make the new surface inert during initialization only. Restore focus through the manager with the current active address after remounts.

### F-04 — Continuous redraw could defer a resize indefinitely

- **Major** in `terminal-manager.ts`. A TUI redrawing every 40 ms kept restarting a 150 ms shrink timer through scroll restoration. The fit was still pending after ten seconds.
- **Resolution** Skip redundant scheduled fits while geometry is pending, including callbacks queued before the timer began. Keep actual resize observations authoritative. Verify child-reported dimensions with the TUI running.

### F-05 — Small panes clipped columns and controls

- **Major** in the terminal manager and default Layout. At 940 × 600 a six-pane arrangement sent 10 × 5 to a terminal with room for 7 × 5. Header actions overflowed even at the larger window size.
- **Resolution** Separate shrink delay from the settled grid minimum. Use a compact header. Compare grids with measured content boxes and check all four button bounds.

### F-06 — Divider moves published intermediate geometry

- **Major** in the default Layout and store. A burst of 60 moves produced 120 local updates. The drag also lacked cancellation handling and used the whole parent for adjacent-pair movement.
- **Resolution** Batch both weights per frame, use the adjacent extent, suppress unchanged writes and release listeners on cancellation. Only the focused pane needs sibling corner observations. The same synthetic burst now publishes one update. This measures writes, not rendering latency.

### F-07 — Tree edits repeatedly cloned descendants

- **Minor** in `app/src/main/doc-tree.ts`. A deep edit copied whole subtrees repeatedly.
- **Resolution** Share unchanged branches and copy edited paths. In Node 26.13.1, 75 timed deepest-leaf split/remove pairs after ten warmups gave median times of 0.041, 0.643 and 3.999 ms at depths 4, 24 and 64 before the change and 0.005, 0.010 and 0.008 ms afterward. These are in-memory timings only.

## Questions added or updated

None. F-01 through F-07 required no owner decision.

## Fact corrections

The binary split and clamp reference in [herdr notes](../research/herdr-notes.md) remains applicable. Plug-specific DOM and initialization observations are recorded above. The shared mutation test calls the isolated core through the bridge, bypassing local action handling. It does not exercise a second desktop process.

## Resolution log

F-01 through F-07 fixed in this working tree. Regression coverage lives in `app/tests/pane-slots.test.ts` and `app/scripts/split-stress.mjs`. From `app/`, build and run `npm.cmd run test:splits` with `PLUG_BACKGROUND_TEST=1`. The default runs 100 alternating right/down split-close pairs plus the targeted scenarios. The quick mode is for diagnosis only.

### Verification

Three consecutive full runs passed on Windows. Reports are under `app/.runs/<id>/split-stress.json`. Times include readiness polling.

| Run | Cycles | Median split / close (ms) | DOM nodes before / after GC sampling |
| --- | ---: | ---: | ---: |
| plug-split-mxrb8axr-p9x70 | 100 | 187.5 / 58 | 453 / 452 |
| plug-split-mxrb92dj-r4mka | 100 | 186 / 58 | 454 / 452 |
| plug-split-mxrb9tmy-9fpq9 | 100 | 186.5 / 60 | 454 / 566 |

All runs returned to two terminal records, two attached streams, two surfaces, zero pending entries, zero stored weights and zero retry or settle timers. Listeners went from 278 to 276. Post-GC node samples varied from 452 to 568. This short test cannot exclude a native or long-term leak.

All six panes showed content for 33 sampled divider drag frames per run. Across five window sizes from 940 x 600 to 1200 x 760 the history marker stayed within one pixel and the five live panes within five pixels of bottom. Screenshots are in `app/results/splits-940.png` and `splits-1200.png`.

Build and typecheck passed. npm scripts passed for test:unit (42), test:contract (6), test:qa (69), test:viewport (56), test:resize (18) and test:kitty (pixel and glyph checks). The Electron runs used background windows and scripted input. Physical window drags across mixed-DPI displays, remote SSH and a concurrent herdr-app desktop remain unverified.
