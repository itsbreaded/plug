# Plug desktop (`app/`)

Working on this code? Read the repository [agent instructions](../AGENTS.md) and [spec lifecycle](../specs/README.md#spec-lifecycle) first. Run `npm.cmd run check:specs` here before handoff.

Plug is a moddable Electron desktop client for **herdr-core** (`hc`). It renders real terminal
sessions with a Ghostty/libghostty-backed surface and shares the `herdr-app` document in herdr-core
with **herdr-app desktop**, so terminals and Spaces created in either app appear in both.

[Download and install](../README.md#get-started) the Windows x64 installer, Linux x64 Debian package or Apple Silicon Mac ZIP. The [Unix workflow](../.github/workflows/unix.yml) shows the native builds and isolated checks. In a new local Plug terminal on Linux or Mac, use `"$PLUG_CLI" doctor --json`.

The Windows portable distribution includes `bin\plug.exe` for scripts and coding agents. See [CLI usage](AUTOMATION.md), the [agent skill](skills/plug/SKILL.md), and the [operation metadata](src/shared/automation-parity.json).

The app is migrated to one stack: TypeScript strict, npm workspaces, electron-vite/Vite, React 19,
CSS custom-property theme tokens, Vitest, Biome, and pinned dependencies.

## Pinned toolchain

Install Go 1.27.5 or newer for desktop builds and development. The [Scheduler](../specs/README.md#scheduler-plugin) builds self-contained Windows and Linux x64 workers. Run `npm run build:scheduler` to rebuild just those binaries. After `npm run build`, `npm run test:scheduler` checks the worker and the isolated desktop panel. On Windows `node scripts/scheduler-peer.mjs` exercises a second disposable core.

| Component | Version |
|---|---|
| Electron | 45.7.0 |
| electron-vite / Vite | 6.0.0 / 8.4.4 |
| TypeScript | 7.0.2 (strict) |
| React / react-dom | 19.3.1 |
| Vitest | 5.1.2 |
| Biome | 2.6.11 |
| Ghostty surface | `@wterm/dom` 0.6.1 + `@wterm/ghostty` 0.6.1 + `@wterm/core` 0.6.1 (libghostty-vt WASM) |
| File watcher / HTML templates | chokidar 6.0.1 / htm 3.1.1 |
| Test PNG decoder | pngjs 7.0.0 |
| Node / npm used for verification | v26.13.1 / 11.6.4 |
| herdr-core (`hc`) used for verification | 0.1.23, protocol generation 1 |
| Host verified | Windows 10.0.26300 x64 |

## Languages and platform dependencies

- TypeScript and TSX implement the app and SDK. JavaScript implements browser-loaded mods, test runners, and build tooling. HTML and CSS define the UI.
- The Windows build uses Node 26 to embed the Plug console CLI. The named-pipe helper runs in bundled Electron and uses the prebuilt `koffi` Win32 x64 binding. Install npm optional dependencies for packaging. The build and portable app have no .NET build or runtime dependency.
- The packaged Ghostty WebAssembly file is an upstream build artifact. The Rust patch under `spike/windows-terminal-engine` is historical experiment material. Neither introduces a Rust build requirement for Plug. PowerShell and Git Bash are used by Windows fixtures and shell examples.

Get owner approval before introducing a new programming or scripting language. See [contributing rules](../AGENTS.md#changes).

## Install, run and build

```sh
cd app
npm install
npm run build          # electron-vite build -> out/
npm start              # launch the built app from app/
npm run dev            # isolated Electron + herdr-core with Vite hot reload
npm run portable       # builds dist/Plug-win32-x64/Plug.exe (no installer)
```

`npm start` is the normal production launch: it uses the app home `~/.config/plug` (or
`PLUG_HOME`) and connects to your default herdr-core endpoint (`HC_SOCKET`, else
`\\.\pipe\herdr-core-<USERNAME>-<HC_SESSION|default>.sock` with herdr-core's alphanumeric username
rule). It does not copy or edit herdr-app's home. For a reproducible portable launch, run
`dist/Plug-win32-x64/Plug.exe` after `npm run portable`; the portable folder carries Electron,
`resources/app`, the built renderer/main/preload, app icon resources (`resources/icon.png`/`icon.ico`), the bundled default bundle and its runtime
Node modules (`chokidar`, `readdirp` and the Win32 binding). It also carries the Node console launcher,
about 96 MiB on Windows x64. The CLI and OMP shim share the executable through a hard link when
the output filesystem supports it. A copy or archive can store both entries separately.

### Windows installer and releases

Install Plug per user with the Windows x64 setup program from [GitHub Releases](https://github.com/itsbreaded/plug/releases). The installed app checks for stable updates in the background. Click the update icon beside Search to download, install, and restart Plug. The install uses the same app home as the portable build. Updates replace the bundled Layouts, Plugins, and Themes and preserve custom files under `~/.config/plug` (or `PLUG_HOME`). Put custom mods and Layout derivatives there. The installer is unsigned.

Use Node 26 and `npm ci` in `app/`. Run `npm run dist` to create the setup program, differential blockmap and `latest.yml` under `app/dist/installer/`. From `app/`, run `node scripts/check-installer.mjs` to verify the manifest and installer hash.

GitHub Actions builds main and pull requests and uploads the installer. Use the [Plug release skill](../.agents/skills/plug-release/SKILL.md) to increment the version, test the pushed commit, publish its tag and verify the public update feed.

### Safety: isolated runs for tests and development

By default, isolated development and live tests use a fresh temporary directory (`%TEMP%/plug-runs/<run-id>/` on Windows) with its own app home,
`HOME`/`XDG*` dirs, core state dir and dedicated named pipe `\\.\pipe\<run-id>` (`HC_SESSION=<run-id>`).
The main process verifies the isolation manifest and core id before connecting, and refuses default
or unverified endpoints (`ISOLATION_REFUSED`, exit 2). Tests never attach to, type into or close the
owner's default core, terminals, Spaces or layouts. The runner stops only the isolated core it
started. Reference repositories remain read-only. Every isolated
launch passes `--window-state` pointing at `~/.cache/plug/test-window-state.json`, so test windows reopen where they were
last dragged even though each run gets a fresh app home (D-045).

```sh
node runner.mjs verify       # start isolated core, verify hello/core-id, stop it
node runner.mjs dev          # isolated core + visible app window (close to stop)
node runner.mjs refusal      # four isolation refusal cases -> results/isolation-refusal.json
node runner.mjs contract     # renderer boundary + default layout boot -> results/contract.json
```

By default, `npm run dev` from the repository root or `app/` starts with a fresh app home and a dedicated herdr-core. It can run alongside installed Plug and stops the dedicated core when Electron closes.

To use your installed Plug profile every time you run `npm run dev` from this checkout, create the local marker from `app/` in PowerShell:

```powershell
New-Item -ItemType File -Path .use-installed-profile -Force | Out-Null
```

Plug then uses your normal app home (or `PLUG_HOME`) and normal core connection. The two windows share Spaces, terminals, settings files, mods, and plugin data. Dev keeps a separate Electron profile and encrypted credentials under `dev-profiles/<checkout-hash>/` in the app home. They survive restarts of this checkout. Re-enter tokens saved in older temporary dev profiles once. Logs and automation endpoints are per launch. The dev view starts from the installed profile's saved view once. Later launches use the persistent dev profile for that checkout for view and window state. Existing `app/.runs/views/<app-home-hash>/` profiles remain readable. Reopening an app loads the latest shared settings and key bindings. Use `npm run dev -- --isolated` for a one-off isolated launch, or remove the marker to restore the default. The ignored `app/.use-installed-profile` file survives cleanup of `.runs`. Older checkouts can move `app/.runs/use-installed-profile` to the new location. Either marker enables the installed profile.

Set `PLUG_TEST_SSH_TARGET` to an authorized test SSH alias for remote tests. For those tests, the local isolated core adds a machine with a dedicated remote `HC_SESSION`
(e.g. `plug-rem-<suffix>`); remote tests use a disposable `/tmp/plug-omp-<suffix>` directory and stop
that remote session afterwards. The remote default core is never touched.

## What is implemented

- **Kernel** (`src/main/`): framed herdr-core client over the named pipe (hello/core-id check,
  JSON-RPC request correlation, DATA / AUTOMATIC_INPUT / CREDIT / RESIZE / FOCUS / FACTS / CLOSE /
  SIZE_CONTROL frames, reconnect), world refresh (`terminal.list`, `machine.*`, shared doc
  `herdr-app` for local + connected machines), action dispatcher (Spaces, tabs, panes, terminals,
  machines, paste), terminal stream ownership with credit-after-consumption and buffered first
  paint, OS clipboard reads only on explicit paste, settings/keys/view/plugin-data JSON storage,
  app log, and a local module server + chokidar watcher for bundled/user mods.
- **Renderer shell** (`src/renderer/`): React kernel context/store, ESM mod loader with broker API,
  theme loader/validator, layout hot-reload with broken-save rollback, plugin registry with error
  boundaries, kernel-owned recovery shell, toasts/banner, global keybinding dispatch, and the
  persistent `TerminalManager` (reparents live Ghostty surfaces across layout changes; never
  recreates an emulator for pane resize/move/zoom/layout reload; fresh reattach is a separate
  palette action `terminal.reattach`).
- **Default bundle** (`packages/default-bundle/`): default layout mod (`layouts/default.js`) with
  Spaces/Agents sidebar, tabs, recursive split panes, local splitter resize, local pane swap, zoom,
  palette, settings (appearance including terminal fonts and live background colors, layouts/themes/mods, plugin settings, machines, keys,
  about/diagnostics), new-space and rename modals, help; `layouts/minimal.js` terminal-only layout
  to demonstrate whole-shell replacement; `themes/dark.json` and `themes/light.json`; bundled
  starter plugin template in `packages/mod-template/`; bundled `settings.json` and `keys.json`.
- **Shared-app-name behavior**: both Plug and herdr-app read/write the `herdr-app` document in
  herdr-core; creating a Space/tab/terminal in either app adds it to that document and the other
  app shows it; closing a terminal/space propagates. Per-app local state stays in each app's own
  home: Plug stores active Space/tab/pane focus, zoom, splitter weights and local pane swaps in
  `~/.config/plug/view.json`; herdr-app keeps its own `HERDR_APP_HOME` view/layout/settings. Local
  splitter resize, zoom and pane swap update only `view.json` and never rewrite the shared doc or
  herdr-app's local files. Structural split/tab creation does update the shared document because it
  creates a terminal that must belong to a Space/tab for both apps.
- **Terminal selection and copy (Phase 1)**: pane activation is separate from terminal input focus;
  WTerm click-to-focus runs after word/line gestures, and late init/attach/store focus work cannot
  steal focus during a pointer selection. Keys route by selection owner even when a native selection
  blurred the textarea. By default Ctrl+C silently copies a terminal selection and otherwise
  reaches the running program. Change **Copy when selected** in Settings > Key Bindings
  to reassign this behavior or remove it to always pass Ctrl+C through.
  Explicit Copy (`Ctrl+Shift+C`, `Ctrl+Insert`, `terminal.copy`) uses WTerm's
  terminal-aware extraction, writes once and only shows a toast if copying fails.
  Select All (`Ctrl+Shift+A`, Cmd+A on macOS, palette command) includes retained
  history and never falls back to a partial copy while pending. The default Escape binding clears a terminal
  selection only when one exists. Use Settings > Key Bindings to reassign or remove these actions.
  The first typed key or IME composition after a blurred selection
  restores input without replay. Outgoing selections clear on pane/tab/Space changes, detach,
  dispose, or child input; a same-pane activation or theme reload preserves them. Themes may define
  `selectionBg` (`--term-selection-bg`) for native and custom highlights, applied live.
  A completed mouse selection copies once on release. Fullscreen applications can send one
  clipboard write after a drag. Hold Shift while dragging to select locally.
  Scrollback drag extensions, copy mode, context menus/links and middle paste remain
  proposed Phase 2/3 work in `specs/terminal-selection.md`.
- **Clipboard/image path**: text copy uses the selection + OS clipboard; local Windows image paste
  sends an empty bracketed paste so stock OMP reads the OS clipboard; remote image paste copies the
  PNG with `terminal.put` to the focused terminal's machine and pastes the returned path (the
  herdr-app mechanism). OSC 5522 core EPERM is not worked around by patching core; the patch path is
  explicitly out of scope and not used. herdr-core is not patched, forked or modified.
- **Recovery/safe mode**: `--safe-mode` skips all mods for a zero-mod kernel boot; recovery shell
  renders a terminal, error summary and layout reset. Broken layout saves keep the previous
  working component running; runtime layout crashes fall back to the kernel recovery shell; plugin
  import/panel failures are contained and reported without killing terminals. `--no-bundled-mods`
  loads only the user mod directories.
- **Terminal engine**: Ghostty/libghostty via `@wterm/dom`+`@wterm/ghostty` with the accepted
  `U=1` / `U+10EEEE` virtual-placement resolver (diacritic index, canvas overlay, pointer-transparent
  layer that reattaches itself if WTerm rewrites the grid). xterm.js remains rejected for the engine
  role (D-004/OQ-T02).

## Commands and checks

```sh
npm run typecheck       # tsc --noEmit (strict)
npm run lint            # biome check . (errors fail; warnings currently include useOptionalChain/unused warnings)
npm run format          # biome format --write .
npm test                # Vitest unit tests (framing/core client, isolation, doc-tree, theme/bundle)
npm run test:refusal    # isolation refusal matrix
npm run test:contract   # renderer boundary + default layout boot
npm run test:qa         # settings tabs, key bindings in settings, theme rollback, layout/minimal flow, agent categories, pane swaps
npm run test:selection  # Phase 1 terminal selection/copy with real pointer input and OS clipboard
npm run test:live       # bundled theme/layout live edit, broken-save rollback, layout crash recovery, plugin crash containment
npm run test:zero       # --safe-mode zero-mod boot + terminal in recovery shell
npm run test:omp-local  # stock OMP 19.7 local Windows image workflow (mock provider, real clipboard)
npm run test:omp-remote # SSH host isolated core + disposable stock OMP 19.7 Linux binary image workflow
npm run test:parity     # isolated herdr-app desktop parity + create/close propagation + local-move isolation
npm run test:prod       # production (non --app-home) launch path with PLUG_HOME + isolated HC_SOCKET
npm run test:portable   # dist/Plug-win32-x64/Plug.exe isolated launch + terminal check
npm run test:all        # build + typecheck + unit + refusal + contract + qa + selection + live + zero + local/remote OMP + parity + prod + portable
```

Reports and selected result images reuse fixed names in `~/.cache/plug/results/`. The runner removes its
temporary profiles, workspaces, logs and screenshots when the script exits, including after a failure.
After an interruption, the next launch under the same parent retries cleanup once the runner, app and
core processes have exited. Shared window state and installed-profile settings live outside those runs.
To keep screenshots for one check in PowerShell, set `$env:PLUG_KEEP_SCREENS='1'` and clear it with
`Remove-Item Env:PLUG_KEEP_SCREENS` afterwards. Gallery captures keep their output in the run's
`screens/` directory automatically. Each test prefix keeps only its latest nonempty capture.
Review gallery images before the next capture replaces them. Empty helper runs leave no directory.
`specs/research/plug-app-verification.md`
records the observed pass/fail matrix, exact commands/versions and remaining unverified items.

## App home layout

Production: `~/.config/plug` (override with `PLUG_HOME`). Isolated: `<run>/app-home`.

```text
settings.json          layout, theme, terminal typography, sidebar, zoom, sounds, disabledMods (plugins only), pluginSettings
keys.json              user key overrides (global + terminal sections; bundled defaults are merged)
view.json              app-local Space/Tab/Pane focus, zoom, splitter weights, moves, swaps and Layout preferences
window-state.json      last main-window bounds and maximized state
layouts/<name>.js      user Layout mods (ESM: export default createLayout(api); optional css/title/description)
mods/<id>/mod.json     user Plugin mods + main.js
themes/<name>.json     user Theme mods (token JSON)
data/plugins-v1/       per-plugin durable JSON via ctx.storage
secrets-v1/            OS-encrypted credentials via ctx.secrets
logs/plug.log          JSON-lines kernel/action/mod log
electron/              Electron userData/cache for this app home
```

Bundled defaults live in `packages/default-bundle/` with the same `layouts/`, `mods/`, `themes/`
shape and are loaded through the same loader. Plugins can use [optional settings, JSON storage and encrypted credentials](MODDING.md#plugin-data-and-credentials). See [MODDING.md](MODDING.md) for the authoring path,
template (`packages/mod-template`).

## Known limits and unverified items

- The owner's live default herdr-core/Spaces/terminals were not connected to during verification;
  production launch was verified with the same code path pointed at an isolated `HC_SOCKET` and a
  throwaway `PLUG_HOME`. The default pipe name computation matches herdr-core's 0.1.23
  `platform/windows.rs` rule (`herdr-core-<alnum USERNAME>-<session>.sock`), but live owner-core
  attach remains intentionally untested.
- Remote verification covered `test-remote` (direct SSH) with an isolated session; other configured
  machines / ProxyJump / remote core update UX were not exercised.
- The installed remote OMP is 19.3.0; it displays a sent-image camera chip without inline transcript
  graphics in this terminal. The remote test downloads the latest stock OMP 19.7.0 Linux binary into
  its disposable remote temp dir (leaving the remote OMP executable untouched) and verifies
  thumbnail, transcript pixels, scroll, live resize/move and fresh reattach; local Windows OMP
  19.7.0 passes the same matrix with the installed binary.
- Plugin API currently exposes React/htm, kernel actions/state hooks, per-plugin storage, settings,
  notifications, palette/commands and the `sidebar.extra`/`status.right` panel slots. [Plugin services](MODDING.md#plugin-services)
  include activation, native child windows, local text files, HTTP and subprocesses. Run
  `npm run test:plugins` after building to exercise the broker with a disposable core.
- No auto-disable after repeated crashes yet: failures are contained/reported and can be disabled
  from recovery or Settings → Mods. `--safe-mode` / `--no-bundled-mods` are available.
- Theme switching updates the shell/chrome immediately and new terminal surfaces use the new
  theme; existing live surfaces keep their creation colors (not dynamically recolored).
- Terminal selection/copy Phase 1 is covered by `npm run test:selection` (real pointer/key input,
  OS clipboard save/restore, light/dark full/narrow screenshots). Phase 2 scrollback drag extensions
  and Phase 3 copy mode/context menu/links/middle paste/OSC 52 remain unimplemented. Text paste and
  image paste, OMP attachment/transcript, scroll, resize/move and fresh reattach remain the other
  verified clipboard workflows.
- Portable build is an unsigned folder, not an installer; no code signing, auto-update or
  non-Windows release packaging was implemented.
