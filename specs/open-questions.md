# Open questions

What the owner has not decided yet. When an OQ is answered: record the answer as a new `D-nnn` in [decisions.md](decisions.md), and mark the OQ **Resolved — see D-nnn**. Do not delete the OQ text.

A question's **Proposed default** is a recommendation for the owner to react to, not a decision. Agents must not implement a proposed default until it is accepted.

## Blocking list

- **Kernel seed (do not commit kernel/mod-loader architecture until answered):** OQ-001, OQ-002, OQ-006, OQ-010, OQ-014, OQ-031, OQ-T01, OQ-T02.
- **Default bundle (needed before building that part):** OQ-003, OQ-004, OQ-005, OQ-007, OQ-008, OQ-009, OQ-011, OQ-012, OQ-013, OQ-019, OQ-020, OQ-021, OQ-022, OQ-023, OQ-024, OQ-025, OQ-026, OQ-027, OQ-035.

---

## herdr-core and sharing

### OQ-001 — App identity and shared terminals in herdr-core
**Status:** Open · blocks kernel seed and shared terminals
**Question:** What is the "app name" in herdr-core, and exactly how do this app and herdr create/list the same terminals so both show the same spaces, terminals and layouts? Which terminals count as "from herdr" (this app, herdr TUI, herdr-app, `hc` CLI)?
**Why it matters:** D-002 requires interchangeable clients and filters out terminals with a different app name. The 0.1.23 API has no `app name`/workspace concept — it has terminal `labels`, terminal `identity` (TERM_PROGRAM, fixed at start), opaque `doc.*` documents and client `hello`. Guessing wrong means not sharing terminals at all.
**Proposed default:** Reuse exactly the mechanism the herdr clients already use; adopt their identity value and visibility rule rather than inventing a new one. Research herdr TUI source and herdr-app source/behavior before designing.
**Evidence:** `research/herdr-notes.md` — herdr-core §, herdr TUI §, herdr-app §.

### OQ-002 — Where shared Spaces / Tabs / arrangement / active Layout live
**Status:** Open · blocks kernel seed and persistence
**Question:** herdr-app, herdr TUI and this app must show the same spaces, tabs, terminals and layouts. Where is that state stored and how is it synced? herdr-core has no workspace API. Candidates: herdr-core `doc.*` documents, a shared file/app-home convention, or another herdr service.
**Why it matters:** Determines what the kernel needs (a client for a shared state store?) and what bundled mods own. The app must not create a second authoritative store (D-002). Layout persistence (D-014) must land in the same place as the shared arrangement or conflict with herdr.
**Proposed default:** Same source herdr clients use; expose it to mods as kernel/harness state; persist only Layout selection and app-local preferences locally if they are not part of the shared state.

### OQ-003 — Machines: app-owned SSH config vs herdr-core machine registry
**Status:** Open · blocks machines feature
**Question:** herdr-core has its own machine registry (`machine.add/list/connect/rename/rm`, targets, sessions, `via`). D-012 says actual machines live in an app-owned SSH-config-format file, with suggestions from the system SSH config. Which is authoritative, and how do add/remove/edit/rename/dedupe sync between the file, the UI and herdr-core?
**Why it matters:** Machines drive Spaces, SSH/ProxyJump, terminal addresses and remote core updates. Two registries would drift.
**Proposed default:** The app-owned file is the editable source of truth for the Machines section; it syncs into herdr-core's registry (which owns live connection state). System `~/.ssh/config` hosts are read-only suggestions. Dedupe on resolved host:port/user target, so renaming an alias keeps one machine.
**Evidence:** herdr-core `machine.*` facts in research notes.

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
**Status:** Open · blocks persistence/restore design and the mod API
**Question:** Should the kernel ship a durable per-mod storage service (key/value + files), and with what semantics (disable/remove keeps data, zip excludes state, reset, kernel's own settings namespace)? Or do mods own their files? Where do data and settings live?
**Why it matters:** D-014 says the kernel *may* provide native storage (owner tentative). Layout persistence, session bookkeeping, settings, keybinds and plugin state all need somewhere to live; ad-hoc per-mod files make portability and recovery harder. If shared Spaces state must live in herdr-core documents (OQ-002), this service may wrap that.
**Proposed default:** Yes — private durable per-mod store (key/value + folder) with the semantics in `storage-and-restore.md`; kernel never interprets contents; kernel settings use the same mechanism.

### OQ-007 — Bundled edits vs. app updates
**Status:** Open · blocks update design and "which folder is mine"
**Question:** The owner will mostly work on the bundled part, and bundled mods are editable/disableable like user mods (D-007, D-016). But shipped files in herdr-app are replaced on start/update, and a user edit to the bundled folder would be lost on an app update. Where do the owner's/harness's edits to bundled content live, and what is the update/override rule?
**Why it matters:** Determines the folder layout, update process, and whether "editing bundled defaults" is safe. Affects confflict-free upgrades and session/layout persistence.
**Proposed default:** App repo is the source of the bundled defaults for development; in a released app, bundled defaults are versioned files replaced on update, and any user modification is copied to/loaded from a user overlay directory that wins over bundled; updates never overwrite user overrides. Owner can confirm or choose "edit bundled in place, updates overwrite".

### OQ-008 — Default look and visual target
**Status:** Open · blocks default Layout/Theme
**Question:** What should the default bundled Layout look like? The owner's reference screenshot has not arrived. Candidate: herdr-app's default (sheet chrome with Spaces + Agents sidebars, sheets/tabs/pane headers) restyled with our tokens; or herdr TUI's look; or MultiAgent's look.
**Proposed default:** Start from herdr-app's default layout structure (Spaces/Agents/sheet) because the owner wants the same spaces/terminal model and it is a proven mod layout; apply our token-based Theme and reuse MultiAgent settings/palette styling where fitting. Confirm with the missing screenshot (OQ-035).

### OQ-009 — Mod package format
**Status:** Open · blocks loader and mod manager
**Question:** What is the on-disk format of a mod? Mirror herdr-app's conventions (`layouts/<name>.json`, `mods/<name>/mod.json` + JS entry, `themes/<name>.json`, `settings.json`, `keys.json`) or design a new unified format? What does a manifest contain (id, kind, title, entry, contributions, settings schema, view/detachable declarations, dependencies)?
**Why it matters:** Everything else hangs off it: loader, live reload, management UI, portability, authoring by the harness.
**Proposed default:** Keep herdr-app's concepts and folder familiar (layout JSON + mod JS + theme JSON) but make a real manifest; unify app settings/keys under the app home; allow full plugin capabilities and detached-window declarations. Decide before writing the loader.

### OQ-010 — Ratify the kernel charter
**Status:** Open · blocks kernel implementation
**Question:** `architecture.md` proposes the kernel-owned list and the "kernel must not own" list, plus the mechanism-vs-policy split. Confirm, remove, or add items. Grey areas: harness layer (OQ-005), machine management, default keymap, whether the kernel draws terminal content vs hosting a surface, event/status ownership.
**Why it matters:** This is the boundary the owner wants strict from the beginning. The exact list determines what a mod can replace and what is stable.
**Proposed default:** As written in `architecture.md`: kernel = app lifecycle/windows, herdr-core connection, terminal subsystem, mod loader/live reload, event/status bus, key dispatch, storage, settings/keybind store, public API broker, recovery/fallback, observability, updater. Everything visible is bundled mods.

### OQ-011 — Layout scope and references to plugins
**Status:** Open · blocks Layout/Plugin format
**Question:** What can a Layout reference and bundle? Does a Layout declare named regions that plugins mount into? Does it reference installed plugins by name, carry its own plugin files, or both? What happens when a referenced plugin is missing or disabled? Can the same plugin appear in multiple Layouts?
**Proposed default:** Layout declares regions (stable ids) and mounts installed plugins/views by name with props; a layout may also come with bundled plugin files; a missing plugin renders an empty/placeholder region rather than failing the layout; plugins are installed independently and reusable across layouts.

### OQ-012 — Session restoration semantics (after restart)
**Status:** Open · blocks session restore
**Question:** Confirm the after-restart behavior: should harness sessions be relaunched automatically using their resume info, in their old panes? What about terminals that are not harnesses, terminals with no resume info, and remote machines? Does `keep`/OSC 7577 cover it? Is restoration independent of the active Layout? Auto or prompted?
**Why it matters:** D-014 makes it bundled, but the owner did not answer the detailed scenarios. herdr-core `keep` recovers with OSC 7577 resume command or a shell; integrations supply resume info.
**Proposed default:** As `storage-and-restore.md`: reattach when core is alive; after core/machine restart auto-resume harnesses with resume info in their old spots; other terminals come back as empty shells in place; ordinary exits never resurrect; closed terminals stay closed; remote live cores reattach; independent of Layout; auto, no prompt.

### OQ-013 — Recovery: safe mode, error surfacing, auto-disable
**Status:** Open · blocks loader/recovery design
**Question:** When a mod breaks the shell or keeps crashing, what should happen? Always boot a fallback UI with a working terminal? Auto-disable after N crashes? Show errors where the harness can read them? A `--safe-mode` flag? What does "reset" do?
**Proposed default:** Kernel boots regardless; fallback boot surface = one working terminal + error summary + disable/reset actions; errors also written to readable logs; repeated failures auto-disable the mod (state visible); `--safe-mode` loads kernel + fallback only. Details in `architecture.md` Recovery.

### OQ-014 — Live reload semantics
**Status:** Open · blocks loader
**Question:** What reloads when files change — a file, a whole mod, a layout? Does state survive (UI state in storage, not memory)? How are errors in the changed code handled? Watch directories continuously? Debounce? Is a restart ever needed (e.g., loader change)?
**Proposed default:** Watch mod directories; on save reload the affected mod/layout; preserve stored state, not in-memory; capture errors and keep the previous working version if the new code fails to load; no approval, no restart for mod files.

### OQ-031 — Terminal engine swap boundary
**Status:** Open · architecture detail
**Question:** D-004 allows swapping Ghostty for xterm later. Is that an ordinary plugin, a kernel-level configurable engine, or an official alternate build? Who owns the "terminal surface" contract?
**Proposed default:** Kernel-level engine swap behind a versioned terminal-surface contract (configured, not a user-dropped plugin); Ghostty is the only engine in v1. Keeps the stable seed stable.

### OQ-032 — Fallback / safe-mode UI content
**Status:** Open · blocks recovery UI
**Question:** What exactly does the fallback boot show? One terminal + error list + "disable mod" actions? Is it a bundled Layout or kernel-drawn?
**Proposed default:** Kernel-drawn minimal surface (not a mod) with a working herdr terminal and the error summary/actions, so it survives all mod failures.

### OQ-033 — Working name, app id, package ids
**Status:** Open · low priority
**Question:** Keep `plug`? Final product name, Electron app id, package names, repo name.
**Proposed default:** Use `plug` internally until a name is chosen; do not bake identifiers into user-visible content yet.

### OQ-034 — Platform targets and priority
**Status:** Open
**Question:** Windows first (owner's host), then macOS/Linux? Anything platform-specific in scope day one (WSL, Windows Terminal quirks)?
**Proposed default:** Build Windows-first; keep architecture cross-platform (herdr-core and Ghostty are); macOS/Linux follow without blocking design.

### OQ-035 — Missing reference screenshot and visual assets
**Status:** Open · input needed
**Question:** The owner referred to an attached screenshot of the vision; it did not arrive (the only image in the workspace is a DSH window capture). Resend it and any other visual references.
**Why it matters:** Needed to specify the default Layout/Theme (with OQ-008).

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
**Status:** Open · blocks theme mod
**Question:** Token-based themes (herdr-app JSON themes, MultiAgent's semantic token model) or arbitrary CSS? Are themes inherited by plugins by default with per-plugin overrides? Can themes change density/layout, or style only? Should the UI palette optionally follow the Ghostty terminal theme?
**Proposed default:** Token-based semantic themes (colors, radius, shadows, typography, density scales) applied to Layout and inherited by plugins; plugins may consume tokens but not hardcode; an option to follow the terminal palette; no structural changes.

### OQ-025 — Detached-window model
**Status:** Open · blocks window/plugin API
**Question:** Which surfaces can detach — any plugin view/panel? How does a view detach (plugin declares it detachable, or the Layout/user can pop any panel out)? How is state shared between docked and detached? What happens on layout switch, plugin reload, or main-window close?
**Proposed default:** Any plugin view can be hosted docked or in a detached window through the kernel window host; state lives in the plugin/kernel store, not in the window; the user can detach a plugin panel via its chrome or a command; closing the main window closes all; plugin reload updates all instances.

### OQ-026 — Mod manager UI
**Status:** Open · blocks default bundle
**Question:** What does the Layout / Theme / Plugin manager show and allow (list, enable/disable, errors, reload, open folder, add/remove, bundled vs user, switching layout/theme)? How closely to follow herdr-app's management/settings?
**Proposed default:** In the settings Mods section, grouped by Layout / Theme / Plugin: source badge (bundled/user), title/description, enable toggle (bundled too), error indicator with details, reload button, open-folder button, add (or drop-in instructions) and remove for user mods; switch Layout and select Theme from the same area.

### OQ-027 — Plugin API surface
**Status:** Open · blocks plugin SDK and mod loader API
**Question:** What exactly can a plugin call? Confirm the grouped surface: terminals (host surface, read/send/status), spaces/tabs/panes (read/act), agents/status, machines, notifications, commands/palette, keybindings, settings, storage, theme, windows/detached, events, direct process/HTTP/files/herdr-core access.
**Proposed default:** Broad public API covering those groups; no capability gates; direct Node-like capabilities allowed (D-008); typed SDK generated from one schema; everything goes through the kernel broker for stability/lifecycle, not for permission checks.

### OQ-028 — Plugin dependency and import model
**Status:** Open · blocks how mods are built/loaded
**Question:** May a mod import another mod's code? Bundle its own dependencies? Use npm packages? herdr-app mods are self-contained (own folder only; copy shared engines; no cross-mod imports). The owner wants arbitrary code (subprocess, HTTP).
**Proposed default:** Each mod is self-contained in its folder; bundled dependencies allowed; no imports from other mods; shared code is copied or published as a package the mod bundles. (Review with whatever runtime is chosen — OQ-T10.)

### OQ-029 — Naming, precedence, collisions, enable state
**Status:** Open · blocks loader
**Question:** How are mod ids/names determined (directory name?), what happens when user and bundled mods share an id (user overrides? both loaded?), are prefixes required (herdr-app requires custom mods to be prefixed), and where does enable/disable state live?
**Proposed default:** Id = directory name; user mod with the same id overrides bundled (with a visible indicator); enable state stored in kernel settings keyed by id; no required prefix, but docs recommend a namespace prefix.

### OQ-030 — Layout contract and plugin coupling
**Status:** Open · blocks Layout/Plugin integration
**Question:** What is the stable contract between Layouts and plugins (region/node ids, shared state keys)? Can plugins read/modify other plugins' state? How do layout changes avoid breaking plugins (herdr-app requires handling absent nodes and treats ids/shared keys as stable)?
**Proposed default:** Layouts expose named regions with stable ids; plugins mount into regions and must degrade when absent; cross-mod shared state via an explicit kernel API with namespaced keys; changing a contract id is a breaking change with a check.

### OQ-036 — MultiAgent styling reuse scope
**Status:** Open · non-blocking
**Question:** Which MultiAgent UI should be reused/adapted: theme token model and values (`src/renderer/src/styles/theme.ts`), SettingsPanel components/patterns, CommandPalette, shared overlay/menu styles, `.ui-control` form styling, detached-window chrome?
**Proposed default:** Reuse the token approach and settings/palette patterns as the visual base for the default bundle where the stack allows; port, don't fork-and-drag code blindly; no runtime dependency on MultiAgent. D-019.

---

## Technical (deferred until product boundaries settle)

These are recorded so they are not lost. Do not choose silently; each becomes a decision when made.

### OQ-T01 — Electron stack and tooling
**Question:** Electron version, TypeScript, React vs other UI layer, Tailwind/design tokens, bundler (electron-vite candidate), package manager, tests (Vitest + Playwright?), packaging (electron-builder), auto-update (electron-updater).
**Candidate from MultiAgent (reference, not a decision):** Electron 42, electron-vite 5, React 19, Tailwind 4, TypeScript 7, Zustand, Vitest + Playwright, electron-builder, electron-updater, Node 24, better-sqlite3.
**Depends on:** OQ-T02.

### OQ-T02 — Ghostty embedding in Electron (highest risk)
**Question:** How does libghostty enter Electron — a native surface over/inside the window, a VT engine in a native addon with our own renderer, or another bridge? How are input/IME, accessibility, selection/clipboard, resize, kitty images, fonts/ligatures and performance handled? Does it meet the herdr-level terminal expectation?
**Why it matters:** D-003/D-004 make the terminal the stable seed; if this is slow or wrong, the architecture is wrong. Spike before building.
**Proposed approach:** Time-boxed spike comparing native Ghostty surface embedding vs libghostty-vt + web renderer; pick by measured input latency, image support, IME/accessibility.

### OQ-T03 — Process model and isolation
**Question:** Where does kernel code run (main process, utility processes)? Where do mods run so a broken mod cannot crash the kernel/terminal? How are renderers, detached windows, terminal surfaces and the IPC broker arranged? Is mod code in the main process ever allowed (proposed: never)?
**Depends on:** OQ-010, OQ-T02.

### OQ-T04 — herdr-core client strategy
**Question:** Transport (Unix socket / Windows named pipe / `hc connect`), framed vs plain mode, protocol generation negotiation, reconnect/backpressure, subscription fan-out to multiple windows, terminal stream multiplexing, terminal identity/labels for OQ-001.

### OQ-T05 — Storage implementation
**Question:** Local files vs herdr-core `doc.*` documents (or both); atomic writes; watching; per-mod directories; settings/keymap files; how shared Spaces state (OQ-002) is read/written. Depends on OQ-002, OQ-006.

### OQ-T06 — Live reload implementation
**Question:** File watching, module unloading/reloading (JS module caches are sticky), view lifecycle across reloads, error isolation, debouncing, preserving plugin state. Depends on OQ-014, OQ-T01, OQ-T03.

### OQ-T07 — Testing, CI, boundary enforcement and isolated environments
**Question:** Unit/contract tests, kernel import allowlist, generated API contract checks, zero-mod boot test, mod-crash test, Electron e2e (Playwright), visual checks at full/narrow widths, and an isolated herdr-core/app-home test environment that never touches the owner's live terminals/spaces.
**Reference:** herdr-app uses an isolated `HERDR_APP_HOME` and still shares herdr-core; MultiAgent has `scripts/check-test-desktop-safety.mjs` and Playwright e2e — read for patterns.

### OQ-T08 — Observability and error reporting for the owner and harness
**Question:** What logs/error records exist, where they are written, and how the harness can read them (file location/format) to diagnose a mod it just wrote. Kernel log vs per-mod log; crash reports; reload results.

### OQ-T09 — Packaging, distribution, auto-update
**Question:** How the app is built and shipped (Windows first), code signing, auto-update mechanism, how herdr-core is expected to be installed/updated alongside it (OQ-016), and how the app's bundled defaults update without clobbering user edits (OQ-007).

### OQ-T10 — Plugin runtime, language and SDK
**Question:** Plugin language/runtime (JS/TS modules in a utility process? renderer? Node-compatible APIs?), module format, how subprocesses/HTTP/files are exposed, how the public API typings and docs are generated and shipped, and how the harness discovers the plugin API (files in the app home/repo — the harness reads files, not web docs). Depends on OQ-009, OQ-027, OQ-028, OQ-T03.
