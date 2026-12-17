# Open questions

Track undecided questions and preserve resolved questions as history. When an accepted decision answers an OQ, cite its `D-nnn` in [decisions.md](decisions.md) and mark the OQ **Resolved**; use **Resolved in part** only for the portion the decision settles. Implementation and verification are evidence, not decisions. Do not delete or renumber OQs.

A **Proposed default** is not authorization to implement it. Under resolved entries, proposals and original dependencies are historical.

---

## herdr-core and sharing

### OQ-001 — App identity and shared terminals in herdr-core
**Status:** Resolved — see D-026 and the [desktop sharing mechanism](herdr-core.md#sharing-with-herdr-app-desktop). Raw CLI label adoption and finished-terminal visibility remain under OQ-017.
**Question:** How does herdr-app desktop scope terminals, and how can plug match that visibility rule (D-020)? Which `hc` CLI terminals, if any, are visible in that scope?
**Why it matters:** D-002 requires interchangeable clients and filters out terminals with a different app name. The 0.1.23 API has no `app name`/workspace concept — it has terminal `labels`, terminal `identity` (TERM_PROGRAM, fixed at start), opaque `doc.*` documents and client `hello`. Guessing wrong means not sharing terminals at all.
**Proposed default:** Verify and reuse the desktop visibility mechanism where possible. Use an isolated herdr-app desktop instance and core for the proof.
**Evidence:** [Reference research](research/herdr-notes.md) and [isolated desktop parity](research/plug-app-verification.md#shared-app-name-semantics-implemented-d-026).

### OQ-002 — Where shared Spaces / Tabs / arrangement / active Layout live
**Status:** Resolved — see D-026 and the [shared/local state split](herdr-core.md#sharing-with-herdr-app-desktop). D-036 adds app-local directional moves.
**Question:** Where does herdr-app desktop store and synchronize Spaces, Tabs and pane arrangements (D-020)? Verify what is shared separately from the selection of an app-specific Layout mod.
**Why it matters:** Determines what the kernel needs (a client for a shared state store?) and what bundled mods own. The app must not create a second authoritative store (D-002). Layout persistence (D-014) must land in the same place as the shared arrangement or conflict with herdr.
**Proposed default:** Same source herdr clients use; expose it to mods as kernel/harness state; persist only Layout selection and app-local preferences locally if they are not part of the shared state.

### OQ-003 — Machines: app-owned SSH config vs herdr-core machine registry
**Status:** Open · blocks machines feature
**Question:** herdr-core has its own machine registry (`machine.add/list/connect/rename/rm`, targets, sessions, `via`). D-012 says actual machines live in an app-owned SSH-config-format file, with suggestions from the system SSH config. Which is authoritative, and how do add/remove/edit/rename/dedupe sync between the file, the UI and herdr-core?
**Why it matters:** Machines drive Spaces, SSH/ProxyJump, terminal addresses and remote core updates. Two registries would drift.
**Proposed default:** The app-owned file is the editable source of truth for the Machines section; it syncs into herdr-core's registry (which owns live connection state). System `~/.ssh/config` hosts are read-only suggestions. Dedupe on resolved host:port/user target, so renaming an alias keeps one machine.
**Evidence:** herdr-core `machine.*` facts in the [reference research](research/herdr-notes.md).

### OQ-004 — Can a Space span machines?
**Status:** Open · blocks the Spaces data model
**Question:** D-005 hierarchy is Machines → Spaces → Tabs → Panes. Does a Space belong to exactly one machine, or can one Space contain terminals on several machines?
**Proposed default:** One Machine per Space (hierarchy literal); cross-machine work is separate Spaces under the same sidebar. Confirm because mixed Spaces would change the data model and sidebar.

### OQ-005 — Harness support layer: ownership and port shape
**Status:** Open · blocks day-1 harness parity (and boundary)
**Question:** herdr's harness layer (detection manifests for ~20+ harnesses, integration installers writing hooks into harness configs, session identity/resume, blocked rules) lives in the herdr TUI, not herdr-core. Where does it live here — bundled core plugin or kernel — and how much is ported directly from herdr's source/config? How do integrations report without colliding with herdr TUI installs?
**Why it matters:** D-010 makes it day one. It is policy/business logic (belongs in a bundled mod by the boundary rule) but every Layout needs it, and it may need kernel events/storage. Kernel API design depends on it.
**Proposed default:** A bundled **harness support** plugin using kernel events/storage and herdr-core reports; port herdr's detection rules and integration installer behavior, sharing integration files where safe. Kernel only carries raw OSC 7501/status and events.

### OQ-015 — Remote herdr-core version display and update UX
**Status:** Open · blocks machines UI
**Question:** How should the app show the herdr-core version on each machine and update it remotely (D-012)? When is an update offered/required, what does it do to running terminals, and what happens on failure/incompatibility?
**Why it matters:** Remote cores may be older than the app's protocol expectations; updating a core can affect the owner's running work.
**Proposed default:** Machines section shows each machine's core version (from core `server.status` via the machine); explicit "Update core" action runs the machine's `hc update` (via core's machine execution) after explaining that terminals keep running; never silent auto-update; show failures.

### OQ-016 — herdr-core version / protocol support policy
**Status:** Open · blocks connection design
**Question:** Which herdr-core protocol generations does the app support? What happens when core is missing, incompatible, or updated independently (`hc update`)? Does the app install/update the local core or expect the user's `hc`?
**Proposed default:** Support protocol generation 1 (the schema's current generation) with a version check and a clear compatibility error; do not silently manage the local core in v1; record minimum supported version in one place.

### OQ-017 — Which terminals are visible (filtering details)
**Status:** Open · refines D-002
**Question:** Beyond "same app name", which terminals appear — this app's, herdr TUI's, herdr-app's, `hc run` from a shell? Are other terminals hidden always, or optionally shown? How are finished terminals treated?
**Proposed default:** Exactly the identity rule established in OQ-001; no settings toggle in v1; finished terminals show per herdr behavior (until removed).

### OQ-018 — Compatibility with herdr's `herdr-plugin.toml` plugins
**Status:** Deferred
**Question:** We are not using herdr's plugin format. Do we promise any compatibility (installer, manifest reading, running them in panes)?
**Proposed default:** No compatibility promise; they already run as ordinary terminal programs. Revisit only if the owner wants a bridge.

---

## Kernel and boundaries

### OQ-006 — Kernel storage service
**Status:** Open beyond the shared/local split set by D-026. D-028/D-029 do not settle the durable per-mod storage contract.
**Implementation evidence:** JSON settings/keys/view/log files and per-plugin storage (`data/<plugin>.json`) exist under the Plug app home; data survives disable/reload. See [app-home layout](../app/README.md#app-home-layout) and [storage proposal](storage-and-restore.md). Export/reset/remove semantics remain undecided.
**Question:** Should the kernel ship a durable per-mod storage service (key/value + files), and with what semantics (disable/remove keeps data, zip excludes state, reset, kernel's own settings namespace)? Or do mods own their files? Where do data and settings live?
**Why it matters:** D-014 says the kernel *may* provide native storage (owner tentative). Layout persistence, session bookkeeping, settings, keybinds and plugin state all need somewhere to live; ad-hoc per-mod files make portability and recovery harder. If shared Spaces state must live in herdr-core documents (OQ-002), this service may wrap that.
**Proposed default:** Yes — private durable per-mod store (key/value + folder) with the semantics in `storage-and-restore.md`; kernel never interprets contents; kernel settings use the same mechanism.

### OQ-007 — Bundled edits vs. app updates
**Status:** Open · blocks update design and "which folder is mine"
**Question:** The owner will mostly work on the bundled part, and bundled mods are editable/disableable like user mods (D-007, D-016). But shipped files in herdr-app are replaced on start/update, and a user edit to the bundled folder would be lost on an app update. Where do the owner's/harness's edits to bundled content live, and what is the update/override rule?
**Why it matters:** Determines the folder layout, update process, and whether "editing bundled defaults" is safe. Affects conflict-free upgrades and session/layout persistence.
**Direction accepted — D-022:** Layout customization derives a new Layout; it does not overwrite the source. Non-Layout mod update rules remain open.
**Proposed default:** Independent copy with source provenance first; see [mods.md](mods.md#layout) for the inheritance decisions still needed.

### OQ-008 — Default look and visual target
**Status:** Open for any broader visual target beyond the accepted v1 shell/sidebar and settings choices (D-032, D-034, D-037, D-039, D-040).
**Original question:** What should the default bundled Layout look like? The owner's reference screenshot had not arrived. Candidate: herdr-app's default (sheet chrome with Spaces + Agents sidebars, sheets/tabs/pane headers) restyled with our tokens; or herdr TUI's look; or MultiAgent's look.
**Original proposed default:** Start from herdr-app's default layout structure (Spaces/Agents/sheet) because the owner wants the same spaces/terminal model and it is a proven mod layout; apply our token-based Theme and reuse MultiAgent settings/palette styling where fitting. Confirm with the reference screenshot (OQ-035).

### OQ-009 — Mod package format
**Status:** Resolved for v1 — see D-029 and the [v1 package formats](mods.md#v1-package-formats-d-029). The full dependency and layout contract remains open (OQ-028, OQ-030).
**Question:** What is the on-disk format of a mod? Mirror herdr-app's conventions (`layouts/<name>.json`, `mods/<name>/mod.json` + JS entry, `themes/<name>.json`, `settings.json`, `keys.json`) or design a new unified format? What does a manifest contain (id, kind, title, entry, contributions, settings schema, view/detachable declarations, dependencies)?
**Why it matters:** Everything else hangs off it: loader, live reload, management UI, portability, authoring by the harness.
**Proposed default:** Keep herdr-app's concepts and folder familiar (layout JSON + mod JS + theme JSON) but make a real manifest; unify app settings/keys under the app home; allow full plugin capabilities and detached-window declarations. Decide before writing the loader.

### OQ-010 — Ratify the kernel charter
**Status:** Open · full charter not ratified; the accepted terminal, runtime and recovery boundaries apply to v1.
**Question:** [Architecture](architecture.md#kernel-charter--proposed-oq-010) proposes the kernel-owned list and the "kernel must not own" list, plus the mechanism-vs-policy split. Confirm, remove, or add items. Grey areas: harness layer (OQ-005), machine management, default keymap, event/status ownership. The original terminal drawing/hosting question is covered by D-003/D-025.
**Why it matters:** This is the boundary the owner wants strict from the beginning. The exact list determines what a mod can replace and what is stable.
**Proposed default:** As written in `architecture.md`. Normal product UI is mod-owned; minimal kernel recovery UI is the accepted exception (D-021).

### OQ-011 — Layout scope and references to plugins
**Status:** Open · v1 format and initial slots are set by D-029; the Layout/Plugin relationship is not.
**Question:** What can a Layout reference and bundle? Does a Layout declare named regions that plugins mount into? Does it reference installed plugins by name, carry its own plugin files, or both? What happens when a referenced plugin is missing or disabled? Can the same plugin appear in multiple Layouts?
**Proposed default:** Layout declares regions (stable ids) and mounts installed plugins/views by name with props; a layout may also come with bundled plugin files; a missing plugin renders an empty/placeholder region rather than failing the layout; plugins are installed independently and reusable across layouts.

### OQ-012 — Session restoration semantics (after restart)
**Status:** Open · blocks session restore
**Question:** Confirm the after-restart behavior: should harness sessions be relaunched automatically using their resume info, in their old panes? What about terminals that are not harnesses, terminals with no resume info, and remote machines? Does `keep`/OSC 7577 cover it? Is restoration independent of the active Layout? Auto or prompted?
**Why it matters:** D-014 makes it bundled, but the owner did not answer the detailed scenarios. herdr-core `keep` recovers with OSC 7577 resume command or a shell; integrations supply resume info.
**Proposed default:** As `storage-and-restore.md`: reattach when core is alive; after core/machine restart auto-resume harnesses with resume info in their old spots; other terminals come back as empty shells in place; ordinary exits never resurrect; closed terminals stay closed; remote live cores reattach; independent of Layout; auto, no prompt.

### OQ-013 — Recovery: safe mode, error surfacing, auto-disable
**Status:** Resolved in part — see D-021/D-028 and [recovery behavior](architecture.md#recovery). Auto-disable after repeated crashes is not implemented or decided.
**Question:** When a mod breaks the shell or keeps crashing, what should happen? Always boot a fallback UI with a working terminal? Auto-disable after N crashes? Show errors where the harness can read them? A `--safe-mode` flag? What does "reset" do?
**Proposed default:** Kernel boots regardless; fallback boot surface = one working terminal + error summary + disable/reset actions; errors also written to readable logs; repeated failures auto-disable the mod (state visible); `--safe-mode` loads kernel + fallback only. Details in `architecture.md` Recovery.

### OQ-014 — Live reload semantics
**Status:** Resolved in part — D-028 settles watched directories, live reload and failure handling for v1; see [runtime loading](architecture.md#runtime-loading-and-live-reload). Plugin state preservation and ordering across multiple edits are not settled.
**Question:** What reloads when files change — a file, a whole mod, a layout? Does state survive (UI state in storage, not memory)? How are errors in the changed code handled? Watch directories continuously? Debounce? Is a restart ever needed (e.g., loader change)?
**Proposed default:** Watch mod directories; on save reload the affected mod/layout; preserve stored state, not in-memory; capture errors and keep the previous working version if the new code fails to load; no approval, no restart for mod files.

### OQ-031 — Terminal engine swap boundary
**Status:** Resolved in part — D-003/D-025 settle kernel ownership of the surface and v1 engine choice. Whether and how to support future engine swaps remains open.
**Question:** D-004 allows swapping Ghostty for xterm later. Is that an ordinary plugin, a kernel-level configurable engine, or an official alternate build? Who owns the "terminal surface" contract?
**Proposed default:** Kernel-level engine swap behind a versioned terminal-surface contract (configured, not a user-dropped plugin); Ghostty is the only engine in v1. Keeps the stable seed stable.

### OQ-032 — Fallback / safe-mode UI content
**Status:** Resolved in part — D-021/D-028 settle the kernel fallback with a terminal, diagnostics and disable/reset actions.
**Still open:** Which terminal to attach, what to show when core is unavailable, and the scope of any additional reset actions (OQ-013).

### OQ-033 — Working name, app id, package ids
**Status:** Open for final naming/package policy. D-033 sets the Plug branding and Windows AppUserModelId; D-038 specifies separate dev and packaged ids.
**Question:** Keep `plug`? Final product name, Electron app id, package names, repo name.
**Proposed default:** Use `plug` internally until a name is chosen; do not bake identifiers into user-visible content yet.

### OQ-034 — Platform targets and priority
**Status:** Resolved — see D-023.
**Original question:** Which OS targets the first release, and how should the project handle cross-OS support?

### OQ-035 — Missing reference screenshot and visual assets
**Status:** Open for any additional visual references; no accepted decision closes the original request. D-032/D-033 record the accepted sidebar and branding work; the [UI polish evidence](research/plug-app-verification.md#ui-qa-and-polish-follow-up-2026-12-16-morning) records use of an owner reference image.
**Original question:** The owner referred to an attached screenshot of the vision; it did not arrive at the time (the only image then identified was a DSH window capture). Resend it and any other visual references.
**Why it matters:** The wider default Layout/Theme target is tracked in OQ-008.

---

## Mods and experience

### OQ-019 — Keybind model and default keymap
**Status:** Open · blocks keybind UI/default bundle
**Question:** Adopt herdr-app's `keys.json` model (sections `global`, `terminal`, `mod:<name>`, `layout:<name>`; key → action string; `send:` for terminal bytes) and mirror its defaults? Add herdr/tmux prefix keys? Which actions must exist day one?
**Proposed default:** Adopt the herdr-app model and action names where they exist (`space.*`, `tab.*`, `pane.*`, `agent.*`, `layout.switch`, `mod.open`, `app.palette`, `app.settings`, `terminal.copy/paste/search`), use its default keymap as the starting point, and allow user overrides in `keys.json` edited through the settings UI.

### OQ-020 — Settings structure and scope
**Status:** Open · blocks settings UI
**Question:** What settings exist, where, and at what scope (global vs per-machine vs per-Space)? Is there one settings file plus mod-declared schemas? Which settings are kernel-owned (rendered by the settings plugin) versus plugin-owned?
**Proposed default:** Sections and contents in `experience.md`; global scope in v1; kernel store + schema registry; settings plugin renders; mods declare their own schema; herdr-app's settings (zoom, sounds, font ligatures, line height/cell width/scroll speed, contrast, appearance) as a starting set.

### OQ-021 — Notification behavior details
**Status:** Open · blocks notifications feature
**Question:** Beyond in-app + OS, click-to-focus and done/blocked events (D-011): notification history? Sound per event? Per-client seen/done semantics like herdr? What should happen when the window is minimized/unfocused — sound still plays? OS notification while app runs in background? Is a tray icon in scope?
**Proposed default:** OS notification + in-app toast + history list; sounds configurable; click focuses the pane; herdr-style per-client done state; app must be running for notifications; tray/background native behavior open because it affects app lifecycle (OQ-022).

### OQ-022 — Multi-window, instances, and app-closed behavior
**Status:** Open · blocks window/lifecycle design
**Question:** One main window plus detached windows only, or multiple main windows? Multiple app instances against one herdr-core? What happens when the main window closes — app quits (terminals persist in herdr-core) or keeps running in the background/tray for notifications?
**Proposed default:** Single main window + detached windows under one app instance; closing the main window quits the UI (terminals persist in herdr-core); no tray in v1 unless OQ-021 requires it.

### OQ-023 — Space working-directory policy
**Status:** Open · blocks Space creation UX
**Question:** D-005 says Spaces follow herdr's logic and have a chosen directory. herdr's config has `new_cwd` (`follow` default that inherits from source pane/workspace, `home`, `current`, fixed path) and explicit `--cwd` wins. Confirm we implement the same rules/defaults? Where is a Space's directory shown/edited? What happens when it no longer exists?
**Proposed default:** Mirror herdr's `new_cwd` policy and defaults exactly; a Space has a default directory used by new panes/tabs; explicit cwd overrides; missing directory handling follows herdr's behavior (to verify in research).

### OQ-024 — Theme format, inheritance, terminal palette
**Status:** Resolved in part — D-007 sets default inheritance; D-024/D-029 set v1 JSON tokens and CSS custom properties; D-037 covers live terminal retheming. Overrides, density/layout changes and whether UI colors should follow the terminal palette remain open.
**Question:** Token-based themes (herdr-app JSON themes, MultiAgent's semantic token model) or arbitrary CSS? Are themes inherited by plugins by default with per-plugin overrides? Can themes change density/layout, or style only? Should the UI palette optionally follow the Ghostty terminal theme?
**Proposed default:** Token-based semantic themes (colors, radius, shadows, typography, density scales) applied to Layout and inherited by plugins; plugins may consume tokens but not hardcode; an option to follow the terminal palette; no structural changes.

### OQ-025 — Detached-window model
**Status:** Open · blocks window/plugin API
**Question:** Which surfaces can detach — any plugin view/panel? How does a view detach (plugin declares it detachable, or the Layout/user can pop any panel out)? How is state shared between docked and detached? What happens on layout switch, plugin reload, or main-window close?
**Proposed default:** Any plugin view can be hosted docked or in a detached window through the kernel window host; state lives in the plugin/kernel store, not in the window; the user can detach a plugin panel via its chrome or a command; closing the main window closes all; plugin reload updates all instances.

### OQ-026 — Mod manager UI
**Status:** Resolved in part — D-007 sets the manager categories and enable/disable requirement; D-034 sets v1 settings navigation. The full management feature set remains open.
**Question:** What does the Layout / Theme / Plugin manager show and allow (list, enable/disable, errors, reload, open folder, add/remove, bundled vs user, switching layout/theme)? How closely to follow herdr-app's management/settings?
**Proposed default:** In the settings Mods section, grouped by Layout / Theme / Plugin: source badge (bundled/user), title/description, enable toggle (bundled too), error indicator with details, reload button, open-folder button, add (or drop-in instructions) and remove for user mods; switch Layout and select Theme from the same area.

### OQ-027 — Plugin API surface
**Status:** Open for the full SDK. D-029 sets the v1 broker and contribution shape; see [current authoring API](../app/MODDING.md).
**Question:** What exactly can a plugin call? Confirm the grouped surface: terminals (host surface, read/send/status), spaces/tabs/panes (read/act), agents/status, machines, notifications, commands/palette, keybindings, settings, storage, theme, windows/detached, events, direct process/HTTP/files/herdr-core access.
**Proposed default:** Broad public API covering those groups; no capability gates; direct Node-like capabilities allowed (D-008); typed SDK generated from one schema; everything goes through the kernel broker for stability/lifecycle, not for permission checks.

### OQ-028 — Plugin dependency and import model
**Status:** Open · blocks how mods are built/loaded
**Question:** May a mod import another mod's code? Bundle its own dependencies? Use npm packages? herdr-app mods are self-contained (own folder only; copy shared engines; no cross-mod imports). The owner wants arbitrary code (subprocess, HTTP).
**Proposed default:** Each mod is self-contained in its folder; bundled dependencies allowed; no imports from other mods; shared code is copied or published as a package the mod bundles. (Review with whatever runtime is chosen — OQ-T10.)

### OQ-029 — Naming, precedence, collisions, enable state
**Status:** Open for the full naming/precedence policy; the current loader behavior is described in [Mods](mods.md#v1-package-formats-d-029).
**Question:** How are mod ids/names determined (directory name?), what happens when user and bundled mods share an id (user overrides? both loaded?), are prefixes required (herdr-app requires custom mods to be prefixed), and where does enable/disable state live?
**Proposed default:** Id = directory name; user mod with the same id overrides bundled (with a visible indicator); enable state stored in kernel settings keyed by id; no required prefix, but docs recommend a namespace prefix.

### OQ-030 — Layout contract and plugin coupling
**Status:** Open for the stable Layout/Plugin contract; D-029 documents the initial panel slots.
**Question:** What is the stable contract between Layouts and plugins (region/node ids, shared state keys)? Can plugins read/modify other plugins' state? How do layout changes avoid breaking plugins (herdr-app requires handling absent nodes and treats ids/shared keys as stable)?
**Proposed default:** Layouts expose named regions with stable ids; plugins mount into regions and must degrade when absent; cross-mod shared state via an explicit kernel API with namespaced keys; changing a contract id is a breaking change with a check.

### OQ-036 — MultiAgent styling reuse scope
**Status:** Open · non-blocking
**Question:** Which MultiAgent UI should be reused/adapted: theme token model and values (`src/renderer/src/styles/theme.ts`), SettingsPanel components/patterns, CommandPalette, shared overlay/menu styles, `.ui-control` form styling, detached-window chrome?
**Proposed default:** Reuse the token approach and settings/palette patterns as the visual base for the default bundle where the stack allows; port, don't fork-and-drag code blindly; no runtime dependency on MultiAgent. D-019.

### OQ-037 — Terminal clipboard defaults
**Status:** Open · blocks enabling automatic clipboard behavior by default, not repair of manual selection/copy.
**Question:** Should Plug write to the OS clipboard on mouse selection or terminal OSC 52 requests, or paste on a middle click without opt-in?
**Proposed default:** Separate opt-in settings, all off by default; preserve existing explicit copy/paste. Herdr defaults copy-on-select on, but desktop selection need not overwrite the existing clipboard. See [terminal selection](terminal-selection.md) for gesture, stream and clipboard constraints.

---

## Technical questions

Some v1 choices are accepted below; any remaining choices are open or deferred. Do not choose silently.

### OQ-T01 — Electron stack and tooling
**Status:** Resolved — see D-024 (pinned stack).
**Question:** Electron version, TypeScript, React vs other UI layer, Tailwind/design tokens, bundler (electron-vite candidate), package manager, tests (Vitest + Playwright?), packaging (electron-builder), auto-update (electron-updater).
**Candidate from MultiAgent (reference, not a decision):** Electron 42, electron-vite 5, React 19, Tailwind 4, TypeScript 7, Zustand, Vitest + Playwright, electron-builder, electron-updater, Node 24, better-sqlite3.
**Depends on:** OQ-T02.

### OQ-T02 — Windows terminal engine selection
**Status:** Resolved — see D-025 (Ghostty/libghostty + U=1 resolver; herdr-core patch out of scope).
**Question:** Which adapter reliably displays images pasted into OMP locally and over SSH while meeting Windows terminal input and performance requirements?
**Why it matters:** A direct Kitty demo does not prove OMP attachment thumbnails, remote clipboard delivery or correct placement through ConPTY.
**Historical proposed approach:** Use the [Windows terminal spike](research/windows-terminal-spike.md). Compare swappable adapters on one isolated host and record results before choosing. D-004 remains binding unless superseded.
**Evidence:** The [2026-12-15 spike](research/windows-terminal-spike.md) found that direct Kitty worked in both pinned candidates, but both initially failed OMP `U=1`. The Ghostty-backed adapter with the `U=1` / `U+10EEEE` resolver passed stock-OMP thumbnails and sent transcript pixels, scroll, live resize/move, IME, selection, mouse and DPI checks; xterm.js still failed transcript rendering. The Phase 1 foundation passed isolated tests including `U=1` fixture pixels. The [app continuation](research/plug-app-verification.md) verified the remote workflow with an isolated core and disposable stock OMP 19.7. The experimental OSC 5522 core patch is historical evidence only; D-025 rejects it and D-027 specifies the supported clipboard path.

### OQ-T03 — Process model and isolation
**Status:** Resolved in part — D-029 puts runtime JS in the renderer behind the broker, never in Electron main. Dedicated process isolation, detached windows and hang containment remain open; see [architecture](architecture.md#trust-and-isolation).
**Question:** Where does kernel code run (main process, utility processes)? Where do mods run so a broken mod cannot crash the kernel/terminal? How are renderers, detached windows, terminal surfaces and the IPC broker arranged? Is mod code in the main process ever allowed (proposed: never)?
**Depends on:** OQ-010, OQ-T02.

### OQ-T04 — herdr-core client strategy
**Status:** Open for transport and client policy beyond the shared-document mechanism (D-026).
**Implementation evidence:** Direct framed Windows named pipe, protocol generation 1, hello/core-id, reconnect and credit after consumption are in v1; see [implemented kernel](../app/README.md#what-is-implemented) and [verification](research/plug-app-verification.md).
**Question:** Transport (Unix socket / Windows named pipe / `hc connect`), framed vs plain mode, protocol generation negotiation, reconnect/backpressure, subscription fan-out to multiple windows, terminal stream multiplexing, terminal identity/labels for OQ-001.

### OQ-T05 — Storage implementation
**Status:** Resolved in part — D-026 settles the shared document versus app-local view split. The general storage implementation and lifecycle contract are not settled by D-028/D-029; see implementation evidence under OQ-006.
**Question:** Local files vs herdr-core `doc.*` documents (or both); atomic writes; watching; per-mod directories; settings/keymap files; how shared Spaces state (OQ-002) is read/written. Depends on OQ-002, OQ-006.

### OQ-T06 — Live reload implementation
**Status:** Resolved in part — D-028/D-029 settle watched/debounced reload, v1 ESM runtime and failure handling. Unloading and plugin state lifecycle remain open; see [implemented workflow](../app/MODDING.md#live-edit-workflow).
**Question:** File watching, module unloading/reloading (JS module caches are sticky), view lifecycle across reloads, error isolation, debouncing, preserving plugin state. Depends on OQ-014, OQ-T01, OQ-T03.

### OQ-T07 — Testing, CI, boundary enforcement and isolated environments
**Status:** Open for the full CI, boundary enforcement and end-to-end test design. D-024 selects Vitest.
**Implementation evidence:** See [app commands](../app/README.md#commands-and-checks) and [verification](research/plug-app-verification.md) for isolated core refusal, boundary checks, CUA/CDP flows, live reload/recovery, OMP local/remote, desktop parity and portable launch.
**Question:** Unit/contract tests, kernel import allowlist, generated API contract checks, zero-mod boot test, mod-crash test, Electron e2e (Playwright), visual checks at full/narrow widths, and an isolated herdr-core/app-home test environment that never touches the owner's live terminals/spaces.
**Reference:** herdr-app uses an isolated `HERDR_APP_HOME` and still shares herdr-core; MultiAgent has `scripts/check-test-desktop-safety.mjs` and Playwright e2e — read for patterns.

### OQ-T08 — Observability and error reporting for the owner and harness
**Status:** Resolved in part — D-021/D-028 require diagnostics and surfaced mod failures; the full observability contract remains open.
**Implementation evidence:** v1 writes JSON lines to `<appHome>/logs/plug.log` and surfaces diagnostics in Settings → About and `window.__plug.diagnostics()`; there is no crash-report service. See [app verification](research/plug-app-verification.md).
**Question:** What logs/error records exist, where they are written, and how the harness can read them (file location/format) to diagnose a mod it just wrote. Kernel log vs per-mod log; crash reports; reload results.

### OQ-T09 — Packaging, distribution, auto-update
**Status:** Resolved in part — see D-030 (unsigned portable folder + build/start; no installer/signing/auto-update).
**Question:** How the app is built and shipped (Windows first), code signing, auto-update mechanism, how herdr-core is expected to be installed/updated alongside it (OQ-016), and how the app's bundled defaults update without clobbering user edits (OQ-007).

### OQ-T10 — Plugin runtime, language and SDK
**Status:** Resolved for v1 — see D-029 and [mod authoring](../app/MODDING.md) for the renderer ESM broker, `@plug/sdk` types and current contributions. Broader APIs, dependencies and process isolation remain under OQ-027, OQ-028 and OQ-T03.
**Question:** Plugin language/runtime (JS/TS modules in a utility process? renderer? Node-compatible APIs?), module format, how subprocesses/HTTP/files are exposed, how the public API typings and docs are generated and shipped, and how the harness discovers the plugin API (files in the app home/repo — the harness reads files, not web docs). Depends on OQ-009, OQ-027, OQ-028, OQ-T03.
