# Glossary

> **Closed reference.** See the [single product spec](README.md#delivery-register) for current requirements, evidence and remaining work. Keep this snapshot for historical links.

Terms as used in this project. Where existing clients use a different word, it is noted.

## The app

**App / Plug** — this Electron client. The current Windows app IDs are `com.plug.desktop` (packaged) and `com.plug.desktop.dev` (development), per D-033/D-038; final naming and other identifiers remain tracked in OQ-033.

**Kernel** — the stable, compiled-in part of the app, including the terminal subsystem and minimal recovery UI. See the [kernel charter](architecture.md#kernel-charter--proposed-oq-010) (OQ-010).

**Mod** — anything loaded into the app at runtime from files. Three kinds: Layout, Plugin, Theme. The mod manager groups them as Layout / Theme / Plugin (D-007).

**Layout (mod)** — the runtime-switchable application shell, distinct from a **Space's pane arrangement**. Plug Layouts use ESM in v1 (D-029); see [mods](mods.md).

**Plugin (mod)** — a mod that extends the active Layout with views, actions, or services. See [plugin requirements and API](mods.md#plugin).

**Theme (mod)** — JSON appearance tokens applied to the Layout and inherited by plugins by default (D-007, D-029). Extensions to the token and inheritance model are open (OQ-024).

**Bundled mod / default mod** — a mod shipped with the app in its defaults directory. Uses the same format, loader and [management rules](mods.md#management-ui) as user mods (D-007, D-088).

**User mod** — a mod dropped into the user's mods directory. Portable as a zip. Same format as bundled mods; only the directory differs.

**Detached window** — an OS window hosting a plugin view outside the Layout; see [windowing](architecture.md#windows).

**Live reload** — the running app picks up changed mod files without restart (D-013, D-028); see [mods](mods.md).

## herdr and references

**herdr-core / hc** — the external terminal runtime (`hc` CLI plus background core). Owns terminals, their continued existence, machines, templates, status reports, events, files and opaque documents. Draws nothing. **Source of truth** for terminals and shared state (D-002).

**herdr (TUI)** — the terminal workspace manager, built on herdr-core. Reference for terminal, multiplexer, agent and notification behavior. It calls a top-level container a "workspace"; this app's UI calls it a **Space**.

**herdr-app** — the existing native desktop client of herdr-core. Its home `~/.config/herdr-app` defines layouts, mods, themes, settings and keys. Reference for the runtime-loaded UI model. **Read-only reference, not forked.** (OQ-008 covers how closely to follow its look.)

**MultiAgent** — the owner's earlier Electron app. Read-only visual and interaction reference, not a runtime dependency (D-019).

**Harness** — an external coding-agent program (OMP, Pi, Claude Code, Codex, …) run inside a terminal. The app does not host the harness or the model.

**Agent** — a terminal running a recognized harness, with a reported or detected state.

**Status** — the program-reported state via OSC 7501 (`idle`, `working`, `done`, `blocked`, `error`; blocked kinds permission/question/auth), plus herdr-style detection for supported harnesses that do not self-report. herdr-core stores the 7501 reports; herdr's screen/process detection manifests and integrations are not in core.

**Integration** — herdr's per-harness installer that writes hooks into the harness's own config so it reports session identity/state to herdr and can be resumed. Not in herdr-core; part of the harness parity layer to port (OQ-005).

**Session restoration** — bringing an agent session back, distinct from reattaching to a still-running terminal. See [storage and restoration](storage-and-restore.md#session-restoration).

**Space** — the top-level container for work on a machine. Has a directory, owns Tabs; Tabs hold Panes (terminals). Same structure and logic as herdr's workspace (D-005). UI hierarchy: Machines → Spaces → Tabs → Panes.

**Machine** — the local host or an SSH-connected host. See [machine management](herdr-core.md#machines) (D-012).

**Tab** — an arrangement of panes inside a Space.

**Pane** — a viewport on one terminal, tiled within a Tab (horizontal/vertical splits, BSP like herdr).

**Terminal** — a program running in herdr-core with a stable address (`t7`, or `machine/t7`), displayed in a pane.

**App identity / "app name"** — shorthand for the desktop sharing scope, not a herdr-core app-name field. Plug and herdr-app desktop share the `herdr-app` document and resolve live terminals through herdr-core (D-026).

**Space arrangement / pane arrangement** — per-Space tiling state, not a Layout mod. The structural tree is shared; ratios, focus and local rearrangements belong to each app's view. See [state ownership](storage-and-restore.md#state-ownership).

**Layout contract** — stable names/ids through which a Layout and mods find each other (node ids, shared keys). herdr-app has one; ours is open (OQ-030).

**Bundle / default bundle** — the set of bundled mods that ships the out-of-the-box experience.

**App home** — the app's own directory for settings, keys, mods and local state, separate from herdr-core's and herdr-app's homes. See [Plug's app-home layout](../app/README.md#app-home-layout).
