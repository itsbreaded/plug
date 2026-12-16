# Glossary

Terms as used in this project. Where existing clients use a different word, it is noted.

## The app

**App / plug** — the new Electron application. `plug` is a working name only; final name and ids are open (OQ-033).

**Kernel** — the stable, compiled-in part of the app. Mechanism only: loading mods, the herdr-core connection, the terminal subsystem, storage, events, key dispatch, recovery. Exact charter proposed in `architecture.md` (OQ-010).

**Mod** — anything loaded into the app at runtime from files. Three kinds: Layout, Plugin, Theme. The mod manager groups them as Layout / Theme / Plugin (D-007).

**Layout (mod)** — a mod that can define or completely change the application chrome (the shell). Layouts are switchable at runtime. `herdr-app` uses declarative JSON layouts. Our format is open (OQ-010). Not to be confused with a **space's pane arrangement**.

**Plugin (mod)** — a mod that builds on top of the active Layout: panels, views, overlays, commands, key actions, settings pages, status items, terminal decorations, notifications, background services. Plugins may run arbitrary code (subprocesses, HTTP, auth, HTML) and open detached windows (D-008, D-009). No capability allowlist.

**Theme (mod)** — a mod that changes appearance for the Layout and is inherited by plugins by default. Format and inheritance rules are open (OQ-024).

**Bundled mod / default mod** — a mod shipped with the app in its defaults directory. Same format and loader as user mods; can be enabled/disabled like user mods (D-007).

**User mod** — a mod dropped into the user's mods directory. Portable as a zip. Same format as bundled mods; only the directory differs.

**Detached window** — an OS window opened by a plugin view (for example a file/git explorer popped out of the sidebar). A plugin must be able to offer a view both docked in the Layout and detached (D-009).

**Live reload** — a mod file change takes effect in the running app without restarting it (D-013; semantics open, OQ-014).

## herdr and references

**herdr-core / hc** — the external terminal runtime (`hc` CLI plus background core). Owns terminals, their continued existence, machines, templates, status reports, events, files and opaque documents. Draws nothing. **Source of truth** for terminals and shared state (D-002).

**herdr (TUI)** — the terminal workspace manager in `C:\Code\herdr`, built on herdr-core. Reference for terminal, multiplexer, agent and notification behavior. It calls a top-level container a "workspace"; this app's UI calls it a **Space**.

**herdr-app** — the existing native desktop client of herdr-core. Its home `~/.config/herdr-app` (bare clone at `C:\Code\herdr-app`) defines layouts, mods, themes, settings and keys. Reference for the runtime-loaded UI model. **Read-only reference, not forked.** (OQ-008 covers how closely to follow its look.)

**MultiAgent** — the owner's earlier Electron app at `C:\Code\multiagent`. Similar idea, but not extensible from the ground up. Reference for settings UI, command palette, theme tokens/styling, detached windows and Electron patterns; reuse styling where it makes sense (D-018). Read-only reference.

**Harness** — an external coding-agent program (OMP, Pi, Claude Code, Codex, …) run inside a terminal. The app does not host the harness or the model.

**Agent** — a terminal running a recognized harness, with a reported or detected state.

**Status** — the program-reported state via OSC 7501 (`idle`, `working`, `done`, `blocked`, `error`; blocked kinds permission/question/auth), plus herdr-style detection for supported harnesses that do not self-report. herdr-core stores the 7501 reports; herdr's screen/process detection manifests and integrations are not in core.

**Integration** — herdr's per-harness installer that writes hooks into the harness's own config so it reports session identity/state to herdr and can be resumed. Not in herdr-core; part of the harness parity layer to port (OQ-005).

**Session restoration** — bringing an agent session back. If the app closes while herdr-core still runs, the terminal never stopped: only reattach. If the computer or core restarts, processes are gone and the harness must be relaunched with its resume command (herdr-core `keep` terminals can recover using an OSC 7577 resume command, else a fresh shell). Bundled feature, not kernel policy (D-014).

**Space** — the top-level container for work on a machine. Has a directory, owns Tabs; Tabs hold Panes (terminals). Same structure and logic as herdr's workspace (D-005). UI hierarchy: Machines → Spaces → Tabs → Panes.

**Machine** — the local machine or an SSH-connected machine. Managed in an app-owned SSH-config-format file, with suggestions from the user's `~/.ssh/config` (D-012).

**Tab** — an arrangement of panes inside a Space.

**Pane** — a viewport on one terminal, tiled within a Tab (horizontal/vertical splits, BSP like herdr).

**Terminal** — a program running in herdr-core with a stable address (`t7`, or `machine/t7`) — the thing a pane displays. The app and other herdr clients can show the same terminal.

**App identity / "app name"** — the identity under which this app creates and lists terminals in herdr-core, shared with herdr so both show the same terminals, spaces and layouts. Exact mechanism not yet verified (OQ-001).

**Space arrangement / pane arrangement** — the per-Space tiling state (which panes, splits, ratios, active tab). State, not a Layout mod.

**Layout contract** — stable names/ids through which a Layout and mods find each other (node ids, shared keys). herdr-app has one; ours is open (OQ-030).

**Bundle / default bundle** — the set of bundled mods that ships the out-of-the-box experience.

**App home** — the app's own directory holding settings, keys, mods, themes and state. Separate from herdr-core's home. herdr-app uses `HERDR_APP_HOME` to isolate it for testing (research notes).
