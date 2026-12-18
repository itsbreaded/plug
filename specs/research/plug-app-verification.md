# Plug app verification (2026-12-16)

## Harness Support popup

2026-12-17, D-124 (07, 11). A DOM observer in settings-check.mjs recorded the open dialog growing from 300 to 490 CSS pixels in plug-settings-mxsda679-n1tk9. With startup coverage read once per plugin activation, plug-settings-mxsdau1k-jjv5o recorded one height through display of manual guidance. Checked the preview at 1280 and 680 px. In the isolated Windows portable run plug-guidance-mxsdbcth-0mv0b, startup-guidance.mjs clicked the plugin info button and found Claude Code and manual guidance together on the first open mutation. The measurements cover layout changes, not GPU frame timing.

## Long recovery lists

2026-12-17, D-120. Isolated recovery-list.mjs run plug-recovery-list-mxscpi6j-unooo exercised the recovery list component with 253 synthetic panes, a long plugin description and an unbroken folder name at 1280 × 800 and 440 × 540. All rows rendered together. Checked all four status labels, compact row height, the final row, fixed header, no horizontal overflow and dismissal. The settings-check.mjs run plug-settings-mxscplfn-b53vj also verified the bundled report with a disposable terminal.

## Settings refresh stability

2026-12-17, D-118. Before the fix, machines-check.mjs observed Refresh unmounting a host that was present in both scans. Isolated run plug-app-mxschkqb-jzbd4 passed the real config change and checked a deliberately delayed scan, stable focus and form position, a failed scan with retained rows and a successful retry to an empty list. Captured 650 and 1280 px views. The remote update fixture passed. In settings-check.mjs run plug-settings-mxsci02o-dacsc a paused plugin activation kept its active revision text and Reload focus until the replacement was ready. Diagnostics already replaces results on success.

## Plugin information

2026-12-17, D-116. Isolated settings-check.mjs run plug-settings-mxsbwg7e-ez4kx verified all row icons, an enabled fixture with settings, the same popup from the settings header, a saved field after dismissal, disabled static information, Escape focus return, search, live theme change and both bundled reports. Captured 1280 and 680 px. Packaged startup-guidance.mjs run plug-guidance-mxsbw6kc-owkyx reached the exact introduction from the info icon and passed all 26 request checks. This replaces the older gear route for read-only reports.

## Harness notification titles

2026-12-17, D-107. Isolated app/scripts/sidebar-notifications.mjs run plug-sidebar-mxsatv66-hr9m2 showed “Codex finished” alone at 1120 and 620 px and verified click-to-focus and dismissal. Tests in terminal-notes.test.ts cover done, blocked, error, exit, missing app, aliases and remote routing. Windows receives the same title and empty body. Native banners and Windows activation remain unverified because background tests suppress OS notifications.

## Startup guidance

2026-12-17, Windows, hc 0.1.23. Built with `npm.cmd --prefix app run build` and scripts/build-portable.mjs in a private packaging directory. Ran `node app/scripts/startup-guidance.mjs <portable folder> <Claude directory> <Copilot directory> <OpenCode directory>`. Local npm Pi and Codex were on PATH. The other binaries came from temporary unpacking of @anthropic-ai/claude-code-win32-x64@2.1.352, @github/copilot-win32-x64@1.0.128 and opencode-windows-x64@1.19.6 with npm pack --ignore-scripts. The ordinary PATH had only VS Code's Copilot shim, no working Claude CLI and no OpenCode. No global installs.

Run plug-guidance-mxsajfsr-zl007, core b6e847c59728d60ec2a869c5a41ae31e, captured 26 loopback requests in disposable profiles. The fixture checked the Settings → Plugins → Harness Support gear, exact preview, 27 integration rows and screenshots at 1280 and 680 px. Launch columns count introductions in the actual first task request, excluding OpenCode title generation. Resume checked prior user text on both routes except OMP (direct only). All launches were local through the packaged app. PowerShell ran without profiles.

| Harness | Direct | PowerShell | Explicit resume | Evidence and limits |
|---|---|---|---|---|
| Pi 1.10.0 npm | 1 | 1 | 0 | Print and interactive initial tasks (interactive with project resources disabled), existing AGENTS.md and extension marker, explicit custom append passed through. |
| Claude Code 2.1.352 | 1 | 1 | 1 retained | Print mode, existing CLAUDE.md and SessionStart hook marker. Plug supplied no second append. |
| Copilot CLI 1.0.128 | 1 | 1 | 0 | Standalone print mode, offline custom provider, existing instruction directory remained active. |
| OpenCode 1.19.6 | 1 | 1 | 0 | run mode with an existing instruction file. The CLI adds a missing schema field itself. Fixture includes it up front for byte comparison. |
| Codex 0.178.0 | 0 | 0 | 0 | Native exec and npm shell exec, resume --last. Existing global and developer instructions survived. Untrusted hook marker absent. Separate -c probe replaced the developer instruction. Interactive startup remains manual. |
| OMP 19.7.0 | 1 | 1 | at most 1 | Packaged harness-discovery-check.mjs, plug-discovery-mxsajl1w-gt7mi. Custom append preserved. |

The tests compared fixture instructions, hooks and configuration after launch. No model services or user tasks were needed. Manual fallback for Codex, other versions, custom launchers, unsupported modes, other shells, remote launches and all [remaining inventory](herdr-notes.md#startup-mechanisms-and-parity-inventory) entries: ask the agent to run `plug --skill` in a local portable pane or share that output. Run remote operations from the local CLI with the machine selected. If a resume lacks context, share the same guide. No automatic claim for in-session switches or retained shells.

`node app/scripts/session-recovery.mjs` passed separately in plug-session-mxsajpoq-ozblm, including stable placement, restart, replacement, shell child and separate core checks. This tests core recovery with reporters. The conversation checks above use explicit harness resumes. Verify real parked-core recovery per harness separately, including exact identity and absence of duplicate input.

## Settings search

2026-12-17, D-098. Machines previously matched only a layout description on a clean profile. Isolated app/scripts/settings-check.mjs run plug-settings-mxs9hyfw-o9trv verified all six page names, Machines from Key Bindings, Enter navigation, reordered words, mixed case, punctuation, no matches and opening a specific shortcut. Screenshots cover 1280 and 680 px.

## Compact session folders

Superseded by D-096. This record describes the retired browser prototype.

2026-12-17, D-095. In the shared checkout with the in-progress Harness Support plugin, app/scripts/session-folders-ui.mjs (plug-folders-mxs950wr-a7oz5) verified the Cyberpunk theme at 1280, 680 and 440 px, wrapping, validation and clearing a draft when switching harness. The isolated Windows session-history-check.mjs run plug-history-mxs93z84-pefsu verified default and custom folders, remote filtering, removal and unchanged session files.

## Terminal font picker

2026-12-17, D-093. The isolated Windows run plug-settings-mxs91asy-ojbp9 (app/scripts/settings-check.mjs) captured Terminal and the open picker at 1280 and 680 px. Local font enumeration and matching character advances produced 15 fixed-width families. Verified search, Escape, Consolas, preview size, saved settings after reopening, and restoring Cascadia Mono at 14 px. If enumeration fails the picker checks common font names and offers system monospace. Isolated run plug-font-query-mxs926y5-f6l1m disabled local enumeration and verified five available families plus the system choice.

## Shortcut editor

2026-12-17, D-091. Isolated run plug-settings-mxs8kryg-s1joe (app/scripts/settings-check.mjs) captured six pages at 1280 and 680 px plus the narrow conflict warning. Verified no horizontal overflow or JSON editor, Escape cancellation, explicit reassignment, chord search, removal, adding a second shortcut, live sidebar dispatch and confirmed reset. app/tests/key-bindings.test.ts covers storage reopen and recorder normalization. Renderer contract plug-contract-mxs8klgh-lbi7e passed.

## Settings review

2026-12-17, D-089. The isolated app/scripts/settings-check.mjs run plug-settings-mxs8bdsv-7wkyu captured each category at 1280 and 680 px in its screens directory. No content area overflowed horizontally. Terminal font sample, wrapping, narrow navigation and About details were visually inspected after adjustments. The Appearance and Machines checks and renderer contract passed.

## Appearance file discovery

2026-12-17, D-088. Run node app/scripts/appearance-discovery.mjs. Isolated run plug-appearance-mxs831vx-rjh94 checked six settings categories, legacy disable flags, live addition and selection of both file types, removal of both active files, effective fallback selections, Plugin toggles and rejection of other toggles. Folder clicks were intercepted at the Layout API to verify userLayouts and userThemes without opening Explorer. The run captured 1280 and 680 px views. Renderer contract, zero-mod recovery and the pane focus regression passed.

## Pane focus animation

2026-12-17, D-102. Isolated pane-focus.mjs run plug-focus-mxs9yku5-3ch5e verified Trace on a fresh direct terminal click after the prior animation finished. Hide direct pane clicks started unchecked at 1280 and 680 px. Checking it suppressed direct animations while navigation continued to animate. The test also verified saved choices, header clicks and None. Supersedes the D-101 default below.

2026-12-17, D-101. Isolated pane-focus.mjs run plug-focus-mxs9wo6i-9dtpr verified that Hide direct pane clicks starts checked, clearing it enables terminal and header animations, None preserves the choice, and checking it again suppresses direct clicks while directional navigation still animates. Both values persisted on disk. Captured Appearance at 1280 and 680 px. This replaces the unchecked default observed under D-090.

2026-12-17, D-090. `node app/scripts/pane-focus.mjs` passed in isolated run `plug-focus-mxs8i3b0-ik4cx`. A fresh profile selected Trace, displayed **Hide direct pane clicks** unchecked, and animated indirect navigation with Trace. The fixture also verified explicit animation selections, direct-click opt-in and None. It captured the settings at 1280 and 680 pixels.

2026-12-17, D-087. Isolated run plug-focus-mxs7sbys-ia7kz verified three Appearance groups, live theme selection, sidebar and sound toggles, zoom increase and reset, and the focus checks below. Inspected Cyberpunk with Trace at 1280 and 680 px in the run’s screens directory. Both widths kept the preview and selector together without horizontal scrolling.

2026-12-17, D-086. Isolated run plug-focus-mxs7pqrj-bj0o2 of app/scripts/pane-focus.mjs checked the unchecked default, saved opt-in, terminal and header clicks with both settings, and suppression under None with the preference retained. Appearance screenshots at 680 and 1280 px are in the run’s screens directory. Build and renderer contract passed.

2026-12-17, D-085. Run node app/scripts/pane-focus.mjs with the built app. Isolated Electron run plug-focus-mxs7j12o-ana3w verified the default, all settings and previews, persisted choice, no effect for None, direct terminal/header presses, directional focus, Agents across tabs, renderer notification activation, a new tab from the palette, repeated address focus, cancellation and Paper Light accent use. Screenshots under app/.runs/plug-focus-mxs7j12o-ana3w/screens cover 680 and 1280 px. An earlier run also checked Cyberpunk. The native Windows notification-center click remains separate. Build, renderer contract and zero-mod recovery passed.

## Worktree plugin boundary

2026-12-17, D-084, Windows working tree. Isolated sidebar run `plug-sidebar-mxs75a97-05jhq` verified the three built-in actions with Git disabled, live re-enable on an open menu, dialog retirement on disable, stable focus during discovery and local and peer checkout flows. Inspected full and 560 px screenshots. Packaged automation run `plug-automation-mxs750gn-9u3ba` checked unavailable live methods and refused list while disabled, re-enable, local and remote worktree operations and zero-mod structural commands. The peer runs on the same Windows host. Cross-host SSH remains open. Build, typecheck, portable packaging, kernel contract, plugin lifecycle, 109 unit tests and seven spec checks passed.

## Machines settings

2026-12-17 follow-up. After an owner-initiated update reported install_failed, read-only hc machine ls showed the affected remote connected on 0.1.23, matching local hc. The underlying exit cause remains unknown. No reinstall was attempted. Tests simulated a transient list error, reconnection, stale version, disconnected target and changed identity. Isolated run plug-app-mxs6ss8j-cmmkj checked the verified message and removal of Update with a simulated reconnect at 1280 px, plus the machine list at 650 px. A disposable real-host test remains open.

2026-12-17, D-083. The [isolated Electron check](../../app/scripts/machines-check.mjs) verified a dedicated pipe and core ID, duplicate aliases, Refresh after changing a disposable config, empty target validation and 1280/650 px screenshots. The simulated remote rows showed Update only for the older build and reported success on click. Run plug-app-mxs6hmjj-3nmqn stored the screenshots under app/.runs. [Unit tests](../../app/tests/machines.test.ts) cover address filtering, version comparison, command selection, failures and registry RPCs with doubles. Build, typecheck and renderer contract passed. No live machines were changed. Next use a disposable older SSH host through ProxyJump, update it, and verify version convergence and terminal survival.

Continuation of the [Windows terminal-engine spike](windows-terminal-spike.md) into the production `app/`: migration to the
chosen stack, default bundle, mod runtime/live edit, local + remote OMP image workflows,
shared-app-name parity with isolated herdr-app, recovery/safe mode, and portable build.

Owner constraints kept: herdr-core is never patched/forked; reference repos read-only; every live
test used a fresh isolated app home + dedicated core pipe/session/state dir + hello/core-id check;
the owner's default core/terminals/Spaces and home-server default core were not attached to or
modified; OS clipboard was saved/restored by tests; remote tests stopped only their dedicated
`HC_SESSION` and removed their `/tmp/plug-omp-*` temp dir (plus the disposable stock OMP binary).

## Pinned versions and environment observed

| Component | Version / value |
|---|---|
| Host | Windows 10.0.26300 x64 (Git Bash; Node v26.13.1, npm 11.6.4) |
| Electron | 45.7.0 |
| electron-vite / Vite | 6.0.0 / 8.4.4 |
| TypeScript | 7.0.2, `strict: true`, `noUncheckedIndexedAccess`, `noImplicitOverride` |
| React / react-dom | 19.3.1 |
| Vitest / Biome | 5.1.2 / 2.6.11 |
| Ghostty surface | `@wterm/dom` 0.6.1 + `@wterm/ghostty` 0.6.1 + `@wterm/core` 0.6.1 (libghostty-vt WASM) |
| chokidar / htm / pngjs | 6.0.1 / 3.1.1 / 7.0.0 |
| herdr-core `hc` | 0.1.23, protocol generation 1 |
| herdr-app desktop | 0.1.23 installed (isolated window + isolated `HERDR_APP_HOME`) |
| Stock OMP local | 19.7.0 installed (`C:/Users/cdhan/AppData/Local/omp/omp.exe`) |
| Stock OMP remote | home-server installed 19.3.0; test also downloaded stock 19.7.0 Linux binary into the disposable remote temp dir |
| SSH target | `home-server` (configured in `~/.ssh/config`; `hc`/`omp` in login-shell `~/.local/bin`) |

Runtime defaults observed in isolated runs: Electron `45.7.0`, core `0.1.23`, protocol
`generation=1`, `automatic_input=true` on terminal attach.

## Initial continuation commands run

```sh
cd app
npm install
npm run typecheck
npm test                     # 4 files / 15 tests passed
npm run lint                 # biome check: 0 errors (warnings remain; see notes)
node runner.mjs verify       # isolation + framed hello/core-id
node runner.mjs refusal      # 4/4 refusal cases -> results/isolation-refusal.json
node runner.mjs contract     # boundary + default layout -> results/contract.json
npm run test:live            # live edit, broken save, layout/plugin crash -> results/mods-live.json
npm run test:zero            # --safe-mode zero-mod boot -> results/zero-mods.json
npm run test:omp-local       # results/omp-local.json
npm run test:omp-remote      # results/omp-remote.json
npm run test:parity          # results/parity.json
npm run test:prod            # results/prod-path.json
npm run test:portable        # results/portable.json
```

`app/results/` and `app/.runs/` are git-ignored; retained reports/screenshots were left there for
inspection. The default-bundle theme/layout files were restored byte-for-byte after live-edit tests
(`git diff`/hash checks); test-only user layouts/plugins were deleted in `finally` blocks.

## Initial continuation pass/fail matrix (observed)

| Area | Check | Result | Evidence |
|---|---|---|---|
| Stack / static | `tsc --noEmit` strict | PASS | clean |
| Stack / unit | Vitest framing/core client handshake, isolation verifier, doc-tree, theme+bundle | PASS | 15/15 tests |
| Isolation | app-home/pipe/session/state checks; hello/core-id; stop isolated core | PASS | `results/isolation-refusal.json`, `runner.mjs verify` |
| Isolation refusal | missing manifest, default-looking pipe, unverified endpoint, core-id mismatch | 4/4 PASS (exit 2 `ISOLATION_REFUSED`) | `results/isolation-refusal.json` |
| Renderer boundary | no Node/require/process/fs; narrow `window.plug`; default layout boots | PASS | `results/contract.json` |
| Terminal / core | real terminal create, attach, first paint, prompt input, command output | PASS | `results/omp-local.json`, `results/parity.json`, `results/cua-session...` |
| CUA GUI core | real Electron window; click New space, fill name, Create space; click terminal, type + Enter -> `CUA_TERMINAL_OK` in terminal | PASS | `results/cua-plug-initial.png`, `cua-plug-space.png`, `cua-plug-terminal.png` |
| CUA GUI shell | hotkey Ctrl+Shift+P opens palette; filter "Paper Light" + Enter switches theme; Ctrl+Shift+E splits pane (two Terminal panes); Settings modal + Machines tab | PASS | `results/cua-plug-light.png`, `cua-plug-split.png`, `cua-plug-settings.png`, `cua-plug-settings-machines.png` |
| CUA live edit | edit bundled `themes/light.json` accent live while app is running; accent updates immediately; restore updates back | PASS | `results/cua-plug-live-edit.png`, `cua-plug-live-edit-restored.png` |
| Live edit bundled | bundled theme JSON live apply/restore; bundled default layout JS live reload with same terminal instanceId/attached marker | PASS | `results/mods-live.json` |
| Broken save | invalid active layout JS keeps previous working layout + error banner + terminal instance/content alive; fixing file reloads live | PASS | `results/mods-live.json` |
| Layout crash | layout component throws at render -> kernel recovery shell; terminal still attached with same instance and output | PASS | `results/mods-live.json` |
| Plugin containment | top-level throw -> plugin error reported, shell + terminal alive; panel render throw -> boundary error, shell + terminal alive | PASS | `results/mods-live.json` |
| Zero mods | `--safe-mode`: recovery shell with no layouts/plugins/themes; create terminal via kernel action; input/echo works inside recovery | PASS | `results/zero-mods.json` |
| OMP local image (Windows, OMP 19.7) | explicit Ctrl+V via real key handler -> composer thumbnail pixels (virtual box), Enter -> mock model saw image (`hasImage`), transcript image pixels, scroll wheel/PageUp, zoom/split live-surface same emulator + resize, fresh reattach new emulator reconstructs image | PASS (7/7 checks) | `results/omp-local.json`, `omp-local-{startup,composer,transcript,split,reattach}.png` |
| OMP remote image (home-server isolated core + disposable OMP 19.7) | `machine.add` target `home-server` session `plug-rem-*`; remote space/terminal; Ctrl+V -> `terminal.put` path paste -> composer pixels; Enter -> remote mock model saw image + transcript pixels; scroll; zoom/split same emulator; fresh reattach new emulator reconstructs image | PASS (9/9 checks) | `results/omp-remote.json`, `omp-remote-{startup,composer,transcript,split,reattach}.png` |
| OMP remote installed 19.3 (observed limitation) | same flow with installed `/home/chris/.local/bin/omp` 19.3.0 | Composer thumbnail PASS, model saw image PASS, transcript inline image FAIL (19.3 renders only a `📷 #1` chip in sent transcript); scroll/move/reattach mechanics PASS but no transcript pixels reconstructed | observed during run; no code change to owner install; remote test uses disposable 19.7 for full acceptance |
| Shared-app parity (data + CLI) | isolated herdr-app desktop connected to same isolated core: herdr-app sees Plug space/terminal; Plug sees herdr-app-created space/terminal and attaches it; close in either app propagates; Plug local pane swap/zoom/weight does not change shared doc or herdr-app `ls`/local files; neither app changed the other's app-home files | PASS (8/8 checks) | `results/parity.json`, `parity-herdr-plugspace.png`, `parity-plug.png`, `parity-plug-herdrspace.png` |
| Shared-app parity (cua-driver GUI) | real isolated herdr-app window (pid identified from spawn, separate from owner's window) shows PlugCuaParity/terminal; cua click "+" creates empty space `plug` -> Plug sidebar shows `plug`; cua click "+" -> Terminal creates second powershell terminal -> Plug Agents shows `t3 running`; cua click tab close X in herdr-app -> Plug Agents drops `t3`, leaving `t1`/`t2` | PASS | `results/cua-parity-herdr-plug.png`, `cua-parity-herdr-after-close-welcome.png`, `cua-parity-herdr-menu.png`, `cua-parity-herdr-created-terminal.png`, `cua-parity-plug-sees-herdr.png` |
| Production launch path | launch built app without `--app-home` using `PLUG_HOME` + isolated `HC_SOCKET`: appHome=PLUG_HOME, isolated=false, connects isolated core id, default layout boots | PASS | `results/prod-path.json` |
| Portable build | `npm run portable` builds `dist/Plug-win32-x64/Plug.exe`; launch with isolated endpoint+PLUG_HOME: boots default layout, connects core, creates terminal, outputs `PORTABLE_OK` | PASS (3/3 checks) | `results/portable.json` |

### Failure layers observed and fixed during the work

- **File URL WASM path:** initial built renderer failed to load `/ghostty-vt.wasm` under `file://`; fixed by resolving `./ghostty-vt.wasm` relative to the renderer document. Dev/HTTP and built app both initialize.
- **Async focus race:** terminal input was ignored because `surface.focus()` ran before async WTerm init completed and no focus frame was sent after attach; `TerminalManager` now stores `focusRequested` and focuses/sends FOCUS after attach. Confirmed `PLUG_SMOKE_OK` echoed.
- **Terminal key handling:** global/terminal chords were skipped when WTerm's hidden `<textarea>` was the event target; changed kernel key catch to treat targets inside `.terminal-surface` as terminal focus (so Ctrl+V paste-image, Ctrl+Shift+E etc. work).
- **U=1 overlay lifecycle:** WTerm rewrites grid children/renders; the virtual placeholder layer could be detached so only fallback glyphs showed. `ensureVirtualLayer()` reattaches the layer before each render; local/remote OMP thumbnails/transcripts now render real pixels (`composerVirtualBoxPixels`, `transcriptVirtualBoxPixels` > 150).
- **Remote mock helper:** SSH command initially encoded newlines as literal `\n` through JSON quoting and stdin heredoc; switched to base64-decoded remote bash scripts and embedded base64 file writes. Remote mock listens only on remote loopback; cleanup kills only its PID and removes its temp dir.
- **Parity test close arg:** closed spaces need `{machine, spaceId}`, not `{id}`; fixed and re-verified 8/8.
- **Remote OMP 19.3 vs 19.7:** no core/app fix can invent transcript graphics if OMP 19.3 only emits a camera chip for a pasted image; the isolated remote test downloads stock 19.7.0 Linux OMP into its disposable temp dir (3.6 s) and passes the full transcript-pixel matrix. The installed remote OMP was untouched.

## Shared-app-name semantics implemented (D-026)

- herdr-app desktop (0.1.23) shares terminals and the Spaces → Tabs → Panes tree through
  herdr-core's `herdr-app` document; verified by starting a fresh isolated herdr-app window against
  the isolated core and reading its `herdr-app ls`/window.
- Plug reads/writes that document via `doc.get`/`doc.set` with CAS retries and lists terminals via
  `terminal.list`; creation adds a live terminal + doc pane; closing removes doc entry + kills the
  terminal. Create/close propagation both directions is verified.
- App-local view (`view.json`): active Space/tab/pane focus, zoom, splitter weights, local pane
  swaps. Splitter resize/zoom/swap are not written to the shared doc and do not alter herdr-app's
  local files or layout. Structural split/tab creation writes the doc because the new terminal must
  belong to a shared Space/tab; this is the herdr-app behavior (the owner's "slight pane move" gap is
  covered by local weights/swaps/zoom). Layout mod selection, theme, settings, keybindings and
  plugin data are app-local in `~/.config/plug`; herdr-app keeps its own `HERDR_APP_HOME`.
- Raw `hc run --label herdr.space=... --label herdr.tab=...` adoption of terminals not present in
  the doc is not implemented in Plug (herdr-app has label-based adoption); Plug shows terminals via
  the shared document + `terminal.list`. This is listed below as unverified/not implemented.

## Cua-driver evidence

Cua-driver CLI was used against exact window pid/window_id targets on the Windows host. Owner's
Herdr window (pid 67548) was never targeted; the isolated herdr-app window (pid 51216) and Plug
window (pid 33212/636) were selected by their spawned PIDs.

- Plug: `New space` click -> modal `CuaDemo` typed via foreground SendInput -> Create space -> CUA
  terminal type `echo CUA_TERMINAL_OK` + Return -> CUA tree shows `Text "CUA_TERMINAL_OK"`; real
  hotkey Ctrl+Shift+P palette, theme switch Paper Light; Ctrl+Shift+E split -> two Terminal panes;
  Settings modal + Machines tab; live-edit accent visible in screenshot; files restored after.
- **Final post-edit rerun (after last code edit, 01:35):** fresh isolated Plug window (pid 36988, core id `6ebb159f…`) driven with cua-driver `run_steps` (named controls, foreground SendInput for terminal text): clicked `New space`, set Name `FinalCua`, clicked `Create space` -> Space + terminal `t1 running` appeared; clicked the terminal edit, typed `echo CUA_FINAL_OK` + Return -> fresh CUA tree showed `CUA_FINAL_OK` and a new prompt. Evidence: `results/cua-final-initial.png`, `cua-final-space-dialog.png`, `cua-final-space.png`, `cua-final-terminal.png`; isolated core stopped and Electron window closed afterwards.
- Parity: isolated herdr-app window screenshot shows PlugCuaParity + powershell; cua click `+`
  created space `plug` visible in Plug; cua click tab `+` -> Terminal created t3 visible in Plug
  Agents; cua click tab close X removed t3 from Plug Agents. Window interactions were done through
  cua-driver click coordinates; no synthetic DOM/app state injection was used to make steps appear
  done. (CDP was used separately for screenshots/state assertions and automated test scripts.)

## Unverified or not implemented in the initial continuation

This list records that run's limits, not current app status.

1. **Owner's live default herdr-core** was never connected to during verification (safety); production
   path was tested with `PLUG_HOME` + isolated `HC_SOCKET`. Default pipe name logic matches herdr-core
   0.1.23 Windows rule `herdr-core-<alphanumeric USERNAME>-<session>.sock`, not exercised live.
2. **Other SSH machines / ProxyJump** (work-laptop/work-vm) and remote herdr-core update UX were not
   exercised; only `home-server` direct SSH isolated session was tested.
3. **Raw `hc` label-adoption** of terminals with `herdr.space`/`herdr.tab` labels outside the shared
   document is not implemented in Plug (herdr-app adopts them).
4. **Remote installed OMP 19.3.0** does not render inline transcript image pixels in this terminal;
   remote acceptance used a disposable stock 19.7.0 binary in `/tmp/plug-omp-*` (owner install
   untouched). Local installed OMP 19.7.0 passed with the installed binary.
5. **Text copy/paste and selection:** this run verified image paste/clipboard paths and their keyboard
   chords, not separate text/selection edge cases. See [terminal selection](../terminal-selection.md)
   for the later Phase 1 verification and remaining scope.
6. **Auto-disable after N crashes**, crash telemetry, and a full zip/export of plugin state are not
   implemented; errors are contained/logged and manual disable/reset/safe mode work.
7. **Plugin API breadth:** detached windows, arbitrary filesystem/subprocess APIs and custom key
   action registration are not exposed yet; panels currently use `sidebar.extra`/`status.right`.
8. **Existing live terminal surfaces retained their creation colors** in this run. The
   [live retheme follow-up](#unified-top-row-and-live-terminal-retheme-2026-12-16) closed this gap (D-037).
9. **Non-Windows packaging / installer / code signing / auto-update** not implemented; portable
   folder build is Windows-only, unsigned.
10. **Biome:** 0 errors; 29 warnings remain (useOptionalChain/unused/style on ported surface plus
    `!important` overrides needed for WTerm CSS). `npm run lint` exits successfully but is not
    warning-free.

## UI QA and polish follow-up (2026-12-16 morning)

Owner-reported issues fixed and additional QA:

- **Stuck minimal mode:** selecting a layout/theme that was in `disabledMods` left it disabled, so `setSettings({layout:'default'})` stayed on the fallback minimal shell. `Kernel.setSettings` now auto-enables an explicitly selected layout or theme; minimal's **Default shell** button and recovery actions recover without manual config edits.
- **Settings → Layouts, Themes & Mods crash:** an unescaped ``\`.js\```/``\`.json\``` hint inside a JS template literal caused `html(...).js is not a function` and threw the window into recovery. Fixed the hint text (plain words). `npm run test:qa` now opens every Settings tab and asserts no recovery/crash, covering this regression.
- **Bundled Notes plugin removed** (D-031); default bundle ships no plugin, `packages/mod-template/` remains the starter. Docs/tests/hints updated.
- **Sidebar redesign** per owner reference image/herdr: Spaces above (Machine → Space) and Agents below (Blocked/Done/Working/Idle), machine monitor/server icons copied from herdr, per-machine agent count + Add Space + status dot + collapse, per-space colored mark + count + close, pulsing space mark and spinner on working tabs/rows, Done click focuses and clears Done; counts hidden at 0. Agents are terminals with OSC 7501 status or known agent argv (regular shells excluded).
- **Window/top chrome:** frameless custom title bar (IPC minimize/toggle-maximize/close) replaces the OS title bar; removed bottom status bar, shortcut/help menu (key bindings now shown readably in Settings → Keys; `app.help`/palette open it), side-panel/main divider, divider below tabs, and the top-right space label. Kept Spaces/Agents divider.
- **Functional audit fixes:** pane swap now moves whole pane objects (identity/terminal mapping stays correct); failed/crashed layouts retry when fixed/reloaded; terminal errors clear on successful attach and survive fresh reattach; overlays take focus and block keyboard leaks (Settings/New space/Rename suppress shortcuts behind them); minimal layout renders its own palette/settings notice so overlays are never invisible; stale plugin errors clear when plugin disabled; invalid selected theme rolls settings back; palette skips failed plugins; blank new-space folder inherits focused terminal cwd.
- **New QA script:** `app/scripts/qa-ui.mjs` (`npm run test:qa`) runs an isolated app and checks: custom title bar/window maximize toggle, no status bar/top-right label/divider checks, no Notes plugin/shortcut helper, sidebar collapse, palette open/Escape, all Settings tabs + content, Escape close, key bindings in Settings, invalid-theme rollback, layout→minimal overlay close + minimal palette/settings, working/blocked/done→idle agent categories/counts/spinners/pulse, idle expand, machine collapse, pane swap identity, New-space modal shortcut suppression + blank folder cwd inheritance, Settings focus containment. Observed `results/qa-ui.json`: **36/36 checks pass** (including light/dark theme switch and Machines tab validation).
- **Re-verified after redesign:** typecheck, 15 Vitest tests, lint (0 errors), refusal, contract, zero-mod, prod-path, portable, qa-ui, mods-live (including new recovery reload of crashed layout), parity, OMP local and remote image workflows — all pass. Final CUA real-window run opened Settings → Layouts, Themes & Mods → Keys → Appearance without crash and created a Space via the UI (`results/cua-final2-*.png`).

### Branding and icon wiring (2026-12-16 morning)

Moved the supplied cloud-smile logo from `app/assets/logo-concepts/smile/cloud-smile-blue-square-large.png` to `app/resources/icon.png`. Generated `app/resources/icon.ico` (7 sizes: 16/24/32/48/64/128 DIB + 256 PNG) and `app/src/renderer/public/icon.png` (256px) with `npm run icons`. Wired the logo into the custom titlebar, loading/recovery marks, minimal layout, HTML favicon and `BrowserWindow` icon, plus `com.plug.desktop` AppUserModelId. Portable build copies `resources/` into the app payload and stamps `Plug.exe` with icon + Plug version metadata via pinned `rcedit@5.0.2`; PowerShell `VersionInfo` reports ProductName/FileDescription Plug, 0.1.0, and extracted exe icon matches the blue cloud-smile logo (`results/check-exe-icon.png`). QA now asserts the titlebar logo image loads at 256px and favicon is present (37/37 checks pass).

### Settings categories, search and overlay scrollbars (2026-12-16)

- Reworked Settings to match the multiagent reference: left category nav (Appearance, Terminal, Layouts & Themes, Plugins, Machines, Key Bindings, About), right pane with `Settings` header + `ESC to close`, search settings input (cross-section results with navigation), section descriptions and scrollable content; 960px max width / 75vh height.
- Added optional theme tokens `scrollbar`/`scrollbarHover` to SDK/validator/bundled dark+light themes, derived from foreground when omitted; applied to `--plug-scrollbar`/`--plug-scrollbar-hover` at the document root so all child surfaces/overlays inherit them. Terminal surfaces override the tokens from their own foreground.
- Global overlay scrollbar styling: 11px transparent gutter, thumb transparent at rest, low-opacity 6px rounded bar on element hover or `.plug-scrolling` (scroll capture listener adds class for 800ms); themed light/dark values verified.
- Terminal panes: `.wterm` scroll container switched to `overflow-y:auto; overflow-x:hidden`, exposing terminal scrollback scrollbar; scroll top changes via WTerm wheel handling and scroll events reveal `.plug-scrolling`.
- `npm run test:qa` now 43/43 checks pass, including scrollbar theme changes on light/dark switch, terminal scrollback overflow/overflow-y/scroll theming, and scroll reveal class toggling; screenshots `results/qa-settings-categories.png`, `results/qa-terminal-scrollbar.png`.

### Thin resize indicators and theme inheritance (2026-12-16)

Sidebar resize indicator changed from an 8px hover fill to a 1px line (transparent hit area retained); pane splitters changed from 2px/rounded 6px gutter lines to centered 1px lines full-length. Both use `--plug-resize` (rest) and `--plug-resize-hover` (hover/active), with optional theme tokens `resize`/`resizeHover` derived from border/accent. Added `themeCssVariables()` and applied the complete variable set both at `document.documentElement` and inline on `.plug-root`, so every rendered child/modal/terminal inherits the active theme reliably. `npm run test:qa` 45/45 checks pass (including `thinSidebarResizeIndicator`, `thinPaneResizeIndicator`, root resize variable presence and light/dark resize token change).

### Pane drag-and-drop directional split and center swap (2026-12-16)

- Added pane header drag gesture with pointer threshold, floating ghost, source dimming, Escape cancel and `elementsFromPoint` target detection (so floating toasts/overlays do not block drops).
- Drop zones: top/left/right/bottom half overlays labelled Split up/left/right/down; center whole-pane overlay labelled Swap panes. Breadcrumb no; panes only.
- Kernel `movePane(tabKey, source, target, direction)` records ordered `view.layoutOps` operations (move/swap) applied in the default layout after the shared doc tree; pane block IDs/content stay intact, live terminal emulator instanceIds survive remounts, and shared doc/layout is not mutated. Keyboard `pane.swap` now uses the same ordered layoutOps stream; legacy `view.swaps` still applied.
- `npm run test:qa` passes **51/51 checks**, including all five zone overlays/labels/rectangles, drag ghost/source dim, real top-split result with preserved emulator instances and active focus, center swap result with preserved instances, plus the existing settings/search/scrollbars/agents/pane-swap checks. Screenshots: `results/qa-drag-split-up.png`, `results/qa-drag-swap-center.png`.

### Unified top row and live terminal retheme (2026-12-16)

- Removed the effective separate titlebar row: window controls now overlay the top-right of the 38px unified row; sidebar top (`Search or run` with Plug logo as icon, Settings gear, sidebar toggle) and main tab bar share the same row/height like herdr; window drag regions on top bars with interactive controls marked no-drag; minimal layout bar aligned with 136px right padding for window controls.
- Root cause of stale terminal theme: `GhosttySurface` accepted its initial theme at construction and never pushed later updates into running WTerm/Ghostty core or DOM colors. Added `SurfaceTheme.palette`, color parsing, `GhosttySurface.setTheme()` calling `WTerm.setThemeColors` (core defaults + CSS theme vars + palette), updating element background/scrollbar vars and virtual layer; `TerminalManager.applyTheme()` updates every existing record; `Kernel.reconcileTheme()` calls `syncTerminalTheme` on initial load, live switches, hot-reloaded theme files and fallback. Existing emulator instanceIds stay unchanged.
- `npm run test:qa` passes **53/53 checks**, including `unifiedTopRow`, Plug logo in search trigger, and `terminalThemeRethemeLive` (existing terminal background `#0b0f14 → #f6f7f9 → #0b0f14`, cursor `#1f6fd6`, scrollbar var change, same instanceId). Screenshot `results/qa-sidebar-working.png` shows unified row.

### Taskbar icon, window controls and flush terminal area (2026-12-16)

- Taskbar icon: BrowserWindow icon now uses `resources/icon.ico` via `nativeImage` on Windows; dev runs use `com.plug.desktop.dev` AppUserModelId while packaged/portable runs keep `com.plug.desktop`, avoiding Windows grouping under the stale Electron shortcut/icon identity. `WM_GETICON` extraction from a running isolated window returned the 32x32 Plug cloud-smile logo (`results/check-window-icon.png`).
- Window controls input: topbar `-webkit-app-region:drag` no longer covers the control overlay; drag strips `.plug-topbar-drag` / `.plug-minimal-drag` occupy only empty bar space. Real cua-driver background clicks verified Maximize -> Restore button, Restore -> Maximize, and Close actually closing the isolated window.
- Terminal area: removed 6px workspace padding, pane borders/radii, splitter layout width/gaps and persistent splitter divider lines; flex splitters overlay 6px hit zones with zero net layout width and show a 1px accent line only on hover/active. Focused pane gets a 1px `var(--plug-accent)` border via an inset `::after` overlay. Per-pane adjacency/window-edge measurement sets four corner CSS variables: internal edges remain flat 0px, and only a corner whose both incident edges are outer window edges uses the 8px window radius. This keeps shared pane edges straight while window corners remain visibly rounded.
- `npm run test:qa` passes **55/55 checks**, including `terminalAreaFlushWithoutDividers` and `windowCornerFocusRadiusOnly` (zero padding/pane border/radius, pane rects flush to workspace edges and adjacent with no gap, active 1px non-transparent accent border, inactive transparent, splitter rest opacity 0). Screenshot `results/qa-pane-swap.png`.

### Terminal history viewport resume (2026-12-16)

This run covered attach, return and reconnect, not the later [focus-without-scroll regression](../terminal-viewport.md) (D-044).

Returning to a terminal showed unnecessary history and started away from both the live end and the previous viewport. The core was behaving as documented: `terminal.attach` paints the requested history (1000 lines for a cold surface), but viewer-side position and replay budget were wrong. A read-only herdr audit established the reference semantics: one emulator per terminal, viewport is runtime state, output is content-anchored, human input returns to the live end, resize preserves `from_bottom`, and a fresh viewer/repaint uses `history: 0` because it already owns the retained history.

- The first WTerm render after a history paint can settle at `scrollTop=0` (the top of loaded history), and the follow-output state is not stable across the initial render/reflow. Plug now restores a viewport after the first attach paint instead of relying on WTerm's initial follow flag.
- Capturing scroll only in React cleanup is too late: the pane host may already be detached. `TerminalManager` tracks the mounted viewport on scroll events, ignores hidden-pool scroll events, and restores the content-anchored absolute position after a Space/tab remount with the same emulator instance.
- Fresh reattach saves the pane's `from_bottom` rows before replacing the emulator and restores them after the new surface paints. New and app-restored terminals start at the live end. This matches herdr: a restart or fresh attach does not restore a stale viewport.
- Live resize captures `from_bottom` before `WTerm.resize` and restores it afterward, matching herdr's resize behavior and avoiding a jump to the bottom or top.
- Reconnect/retry now requests `history: 0` after the surface has already painted. WTerm keeps its scrollback; the core repaints the current screen. A reconnect no longer appends a second copy of 1000 history lines.
- Observable behavior: new attach lands at the live end; background output while scrolled keeps the reading position; Space/tab switching preserves the emulator and viewport; typing/paste returns to the live end; reconnect preserves the viewport without duplicated history; app restart returns to the live end.

QA: full `npm run test:qa` passes **67/67 checks**, including `terminalAttachFollowsBottom`, `terminalLiveOutputFollowsBottom`, `freshReattachFollowsBottom`, `freshReattachRestoresScroll`, `terminalBackgroundOutputKeepsScroll`, `spaceSwitchPreservesScroll`, `tabSwitchPreservesOldestHistory`, `terminalHumanInputReturnsToBottom`, `spaceSwitchFollowsLiveOutput`, and `terminalReconnectDoesNotDuplicateHistory`. The focused `node scripts/qa-ui.mjs --terminal-viewport` run passes **10/10**.

### Terminal color-scheme capability (2026-12-16)

Lingering light/dark terminal artifacts (old-theme truecolor blocks, typed text) were traced to capability negotiation, not the retheme path: libghostty-vt accepts mode 2031 and emits `CSI ?997;Nn` on theme change, but does not answer the DECRPM capability probe `CSI ?2031$p`. OMP requires that reply before enabling 2031, so it never received live theme notifications even though the emulator colors/palette updated. Herdr-app does not show this because its terminal integration completes that capability handshake; the rendering path was never the difference.

- `GhosttySurface` now scans raw output at the byte level (split-safe) for `CSI ?2031$p`, and emits `CSI ?2031;2$y` (recognized/reset) through the automatic reply channel. The core continues to emit `CSI ?997;2n` when the theme background changes.
- A full-screen TUI that is already running without 2031 (an agent session that started before this build) receives a direct `CSI ?997;Nn` on the next theme change. The fallback is gated to `usingAltScreen()`, so a shell prompt never receives report bytes.
- QA capability probe enables 2031, queries support, switches light/dark, and asserts both the DECRPM reply (`PROBE:1b5b3f323033313b322479`) and the 997 report (`PROBE:1b5b3f3939373b326e`).
- QA fallback probe enters the alternate screen, disables 2031, does not query capability, switches light, and asserts the direct report (`FALLBACK:1b5b3f3939373b326e`).
- `npm run test:qa` passes **57/57 checks**. Existing agent processes no longer need a restart to repaint on the next theme change, though the app itself must be running this build.

### Terminal engine re-evaluation: @wterm vs ghostty-web (2026-12-17)

Owner asked whether to swap the Ghostty surface implementation for `ghostty-web`, then allowed redirecting the choice after research because the terminal primarily serves agentic harnesses. Compared the installed `@wterm/*` 0.6.1 stack against `ghostty-web` 0.4.0 (npm and extracted package source):

- `@wterm/ghostty` 0.6.1 wraps libghostty with the full `TerminalCore`: Kitty graphics + `U=1`/`U+10EEEE` virtual placements, `trackPosition` across reflow/eviction, mouse tracking/encodings (1000/1002/1003 × X10/UTF-8/SGR/urxvt/SGR-pixels), focus events, synchronized output 2026, Kitty keyboard flags, OSC 10/11/12 overrides, OSC 52 write requests, titles/bells, row wrap metadata, gradient/underline rendering, and the DOM/WebGL renderer with virtualized scrollback, selection/copy across history, search, readText and accessibility. Plug already implements selection/copy, viewport anchors, kitty virtual placement persistence, color-scheme negotiation, and mouse/focus routing on this API.
- `ghostty-web` 0.4.0 exposes a smaller xterm-like API over a canvas renderer: no Kitty graphics/virtual placement API, no `trackPosition`, no mouse protocol reporting to the child, no focus-event reporting, `selectAll()` covers only the current viewport, mouseup/dblclick auto-copy, no scrollback-wide selection/readText, and `Terminal.write()` always scrolls a non-bottom `viewportY` to the bottom (so background output moves a history reader). It only has a single shared WASM instance/init path with canvas text, so Plug's DOM-based viewport/selection tests and accessibility text would need replacement.

Decision D-046 keeps `@wterm` 0.6.1/`@wterm/ghostty`; migration to ghostty-web would drop day-one requirements. Verification after the choice: `npm run build`, `npm run typecheck`, `npm run test:unit` (6 files / 33 tests), `npm run test:viewport` (56/56 checks), `npm run test:selection` (33/33 checks). During verification the resize path regressed two viewport checks: the pending resize restore used only rows-from-bottom, so width reflow and vertical geometry changes lost the reading line. `GhosttySurface.resize()` now captures the `trackPosition` handle for the top visible row before `WTerm.resize`, restores that committed row through the render's resize-restore path, and falls back to rows-from-bottom only if the tracked row is pruned; the QA real-window resize case now asserts the tracked line stays in view across steps/reflow and the round trip. Results: `app/results/qa-terminal-viewport.json` 56/56, `app/results/terminal-selection.json` 33/33.

## Windows installer and update feed

2026-12-17, Windows x64, Node 26.13.1 and herdr-core 0.1.23. On the D-128 delivery tree, `npm run dist` produced the unsigned NSIS installer, blockmap and `latest.yml`. `node scripts/check-installer.mjs` checked the feed identity, version, and installer SHA-512. TypeScript and 41 unit tests passed. The isolated contract run passed its renderer boundary and Layout checks.

`npm run test:portable -- --installer-build` started the unpacked installer payload against a separate core with a disposable Plug home. The first run found an undefined pane tooltip helper in the committed Layout. The corrected payload loaded the default Layout, opened a Space, attached the terminal and echoed a marker. The public feed and on-exit upgrade are tracked by the GitHub release workflow.

## Finished terminal attach

2026-12-17, Windows x64 with hc 0.1.23. The core's attach error with `data.kind: finished` can arrive before the renderer sees the terminal finish. The packaged portable check waited for a disposable `cmd.exe` command to exit, then requested a live attach to its address over IPC. The response was empty, the application kept running, and the shell in its separate Space remained functional. TypeScript, unit tests, and the isolated renderer contract passed. OQ-017 still owns finished-terminal visibility.
