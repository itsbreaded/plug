# Plug Windows terminal-engine spike

> **Out of scope (2026-12-16):** the experimental herdr-core OSC 5522 patch described below is **rejected and is not part of the recommended path**. herdr-core is never patched or forked (D-025). herdr-app 0.1.23 already sends images through stock herdr-core without OSC 5522; Plug uses the herdr-app clipboard/image mechanism (local empty bracketed-paste cue; remote `terminal.put` temp-file path paste), verified locally and over SSH in `specs/research/plug-app-verification.md`. The patch text is kept only as historical spike evidence.

Runnable, isolated Electron test host for comparing a pinned xterm.js adapter and a pinned
Ghostty-backed (`@wterm/dom` + `@wterm/ghostty`) adapter against one real herdr-core terminal and
stock OMP on native Windows. This is a spike host, not the production shell, packaging, mod loader or
renderer picker.

## Safety / isolation

Every invocation creates a fresh `.runs/plug-spike-<id>/` and refuses to start a live host unless:

- app home is `<run-dir>/app-home` (Electron user data/cache also inside it), not the user home;
- `HC_SOCKET` is a dedicated `\\.\pipe\plug-spike-<id>` pipe (never the default `-default.sock` pipe);
- `HC_SESSION=plug-spike-<id>` and `XDG_*/HOME/APPDATA` are inside the run dir;
- a framed `hello` on that pipe returns the core id recorded in the isolated state dir, written into
  `isolation.json` and re-verified by the Electron main process before connecting;
- the host only attaches to the terminal it created; each run stops only its own isolated core.

The owner's default herdr-core and its terminals/Spaces/layouts are never attached to, typed into,
closed or modified. Reference repos are not modified. OMP runs with isolated agent state
(`PI_CODING_AGENT_DIR` inside the run dir, `OMP_SKIP_SETUP=1`) and a local mock OpenAI-compatible
provider on `127.0.0.1`; the synthetic clipboard image is written to the Windows clipboard only during
the explicit paste test and the previous clipboard is saved/restored.

## Commands

```sh
cd spike/windows-terminal-engine
npm ci
node scripts/generate-fixtures.mjs
node runner.mjs verify
node runner.mjs replay --engines=xterm,ghostty
node runner.mjs omp --engines=xterm,ghostty
node runner.mjs measure --engines=xterm,ghostty
```

- `verify` — creates an isolated run/core, verifies the dedicated endpoint and state, stops it.
- `replay` — feeds identical `fixtures/*.bin` to both adapters (ordinary Kitty, `U=1` placeholders,
  deletion, text/cursor, reply routing), then tests a real herdr-core terminal: surface resize/move
  without recreating the emulator, fresh reattach, and a 1.5× DPI check.
- `omp` — stock OMP 19.7.0 through the isolated core: capability detection, explicit focused paste
  of a generated screenshot, composer/transcript pixel checks, scroll, resize, move, fresh reattach.
  Includes an OSC 5522 diagnostic and a forced-direct-Kitty diagnostic (diagnostics are not pass).
- `measure` — same small workload: p95 input-to-paint, output backlog, memory.
- `osc5522` — with a patched core (`--hc-bin=...`; see `patches/README.md`), runs stock OMP using the
  OSC 5522 clipboard path and verifies explicit-only focused paste, no core EPERM, thumbnail/transcript
  pixels and model image bytes.

Results are written to `results/replay.json`, `results/omp.json`, `results/measure.json`,
`results/osc5522.json`; per-run screenshots/logs are under `.runs/`. Observed pass/fail matrix and recommendations:
[`../../specs/research/windows-terminal-spike.md`](../../specs/research/windows-terminal-spike.md).

## Layout

- `src/main.cjs` — isolated Electron main process, framed herdr-core client, IPC, OSC 5522 tap,
  clipboard handling (Electron 45 async `ClipboardItem` API), static file server.
- `src/core-client.cjs` — minimal framed JSON-RPC client (`hello {framed:true}`, channel 0 JSON,
  DATA/CREDIT/RESIZE/FOCUS/FACTS/AUTOMATIC_INPUT frames).
- `src/osc5522.cjs` — passive OSC 5522/mode tap; the host only serves bytes after an explicit paste
  to the focused terminal.
- `src/adapters/xterm-adapter.js` — pinned xterm.js + addon-image; routes automatic replies separately
  from human input via `coreService.triggerDataEvent(data, wasUserInput)`.
- `src/adapters/ghostty-adapter.js` — pinned `@wterm/dom` + `@wterm/ghostty`; routes replies separately
  from human input by wrapping the user-input path; resolves `U=1` virtual placements and `U+10EEEE`
  placeholder cells in a canvas overlay (`kitty-virtual.js`, `placeholder-diacritics.js`), with local
  wheel scrolling when mouse tracking is off.
- `src/renderer.js` / `src/renderer.html` — shared font, viewport, clipboard, lifecycle, test hooks.
- `scripts/` — fixture generator, isolation/CDP helper, replay/OMP/measurement drivers.
- `fixtures/` — deterministic byte fixtures + generated screenshot PNG (including `mouse-enable.bin`
  and `osc52.bin`).
- `patches/herdr-core-osc5522.patch` + `patches/README.md` — minimal herdr-core 0.1.23 fix for the
  screen-injected OSC 5522 `EPERM`, build steps and verification command.

Final observed results and the updated engine recommendation:
[`../../specs/research/windows-terminal-spike.md`](../../specs/research/windows-terminal-spike.md).
