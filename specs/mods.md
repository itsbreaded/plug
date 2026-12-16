# Mods

**Status:** the model and kinds are Accepted (D-007); the file formats, API surface and management details are Proposed/open.

A **mod** is anything loaded at runtime from files. There are three kinds, and the bundled settings manager groups them that way:

| Kind | Role | Accepted requirement |
|---|---|---|
| **Layout** | The application shell. Can completely change the entire app layout. Swappable at runtime. | D-007; D-017 |
| **Plugin** | Builds on top of the active Layout: panels, views, commands, services. | D-007, D-008, D-009 |
| **Theme** | Applies to the Layout and is inherited by plugins by default. | D-007; OQ-024 |

Bundled defaults and user mods are the same thing in different directories, loaded by the same loader; bundled mods can be disabled/enabled like user mods (D-007). The default Layout is a bundled mod and can be modified, disabled or replaced (D-007).

## Layout

A Layout defines the app chrome — the shell. Changing it can change everything visible in the app; layouts are switchable at runtime and can come from bundled defaults or user mods (D-007, from the owner: "the entire layout could be switched … Layout: capable of completely changing the layout of the entire application").

- **Not** the per-Space pane arrangement (which panes, splits, ratios, active tab): that is persisted state owned by the bundled Spaces UI and a Layout just displays it.
- It likely declares **named regions/nodes** that plugins mount into, and a **layout contract** of stable ids and shared keys (herdr-app has this: `sidebar`, `sidebar-lists`, `spaces`, `agents`, `tabs`, `main`, `workspace-view`, …). Plugins couple to those ids and must degrade when a node is absent (research notes). Whether we mirror herdr-app's JSON layout format is OQ-009; the contract is OQ-030.
- A Layout may reference plugins/views (herdr-app layouts mount mod names with props), bundle its own plugin content, or expect installed plugins. How references resolve and what happens when a referenced plugin is missing is OQ-011.
- Layout persistence (last used layout, per-Space arrangement) is a bundled feature, stored in kernel storage (D-014; storage open OQ-006); if Spaces/layout state is shared with herdr clients it must come from the shared source (OQ-002).
- Restoring sessions/terminals must not depend on which Layout is active (proposed; OQ-012).

## Plugin

Plugins build on a Layout. **All of these contributions are allowed** (from the owner: "yes, all of those are allowed"):

- full shell — that is a Layout, not a plugin
- side panel, bottom panel, custom tab view
- modal / overlay
- command palette commands
- keybind actions
- settings page
- status-bar item
- terminal decoration (badge/button/overlay associated with a terminal)
- in-app notifications / sounds
- background service with no UI
- theme — its own kind, separate from Plugin

Plugins are not limited to display. They may use any code, including (accepted, D-008):

- subprocesses and long-running processes (a plugin may be an entire client)
- HTTP clients, authentication (e.g., fetch Jira data), secrets handling
- rendering HTML
- taking annotations and sending them to an agent through herdr-core (plannotator-style)
- file access, herdr-core access, terminal read/send/status

There is no capability allowlist and no approval prompt (D-008). Plugins may use **detached windows**: a view offered in the Layout must also be able to pop out into its own window (e.g., a file/git explorer as a side panel or a detached window) (D-009). Model is OQ-025.

Open: which kernel/mod API a plugin uses for each capability (OQ-027); whether a plugin may import code from another plugin or only its own folder + bundled dependencies (OQ-028); how a plugin's state survives reloads (OQ-014); how errors are reported (OQ-013).

## Theme

A Theme applies to the Layout and is inherited by plugins by default (D-007). Bundled default theme(s) plus user themes, runtime-switchable, managed in the mod manager. herdr-app stores themes as JSON (`themes/<name>.json`). Format, token model, override precedence per plugin, whether themes can change density/structure, and whether the UI follows the Ghostty terminal palette are open (OQ-024). Styling may borrow the semantic-token approach (and some values) from MultiAgent where it fits (D-018, research notes).

## Package shape — Proposed, open (OQ-009)

The `herdr-app` reference uses separate top-level directories in its app home:

```text
layouts/<name>.json (+ .svg)       declarative layout tree
mods/<name>/mod.json + main.js     plugin (a View class); helper files beside it
themes/<name>.json                 theme tokens
settings.json, keys.json           app settings and keymaps
```

We have not chosen our format. Points that are settled regardless:

- A mod is a **directory** (or a zip of one) dropped into a known mods directory; no install step, no marketplace, no approval (D-008, D-016).
- Bundled mods live in the app's defaults directory and user mods in the user's app home; the loader treats them the same and a user can disable either (D-007).
- A mod is self-describing enough for the loader and manager (name, kind, title, entry points, contributions) — format open.
- Portability: code/assets travel in a zip; user state does not (Proposed; OQ-006).
- Naming, precedence and collision rules between bundled and user mods are open (OQ-029). herdr-app uses name prefixes (e.g., `multiagent-`) to avoid clashing with shipped files and overwrites shipped files on start/update; we need an explicit rule.

## Loading, live reload and errors

- **Accepted:** mods load at runtime; harness edits appear live; no restart or approval (D-013).
- The loader is a kernel mechanism; it watches files, validates manifests, loads/reloads mods, records errors, and enforces enable/disable state. Semantics are open (OQ-014).
- **Proposed:** a mod that throws fails visibly (error captured to the console/log and surfaced in-app) without taking down the kernel, terminals, or unrelated mods. Repeated failures may auto-disable the mod (OQ-013).
- herdr-app only picks up added/removed/renamed mod folders after a layout switch or restart (research notes); we want true live reload.

## Management UI — Proposed, open (OQ-026)

The bundled settings UI has a mods section with categories **Layout / Theme / Plugin** (owner: "similar to herdr it'll have layout, theme, plugin"). It should at least:

- list bundled and user mods per category, with descriptions/titles and source (bundled or user dir);
- enable/disable any of them, including bundled mods;
- show load/run errors per mod;
- reload a mod, open its folder, add/remove user mods (or make "drop a folder" the only add path);
- switch Layout / select Theme;
- follow the visual style of the settings UI we reuse from MultiAgent where it fits (D-018).

## What herdr-app does (reference; details in `research/herdr-notes.md`)

- Layouts are declarative JSON trees; mods are JS classes loaded by the app with an in-process UI API (`gpui-kit`) and a `herdr` API (spaces, agents, theme, timers, storage, shared state, commands). Themes are JSON. Keys are action names in `keys.json` (e.g., `space.select:1`, `pane.split:right`, `layout.switch`, `mod.open:picker`, `app.palette`).
- Shipped files (default layouts, shipped mods, generated typings) are replaced on start/update; the owner's rule is never edit them, fork under a prefix instead. We require the bundled default to be *editable* (D-007), so bundled edits vs. updates must be designed (OQ-007).
- Layout ids and shared keys form a contract; mods must not assume a node exists; a mod may import only files in its own folder; no `setTimeout`/`setInterval` (use app timers); polling only while visible; `herdr-app check mods/<name>` validates; tests use an isolated `HERDR_APP_HOME` because the window still shares herdr-core.
- It has no true live reload, no detached windows for these mods (per its mod docs), and its mod API is constrained to the app's UI engine. Our requirements exceed it in plugin capability, live reload, detached windows.

## Open questions

OQ-008 (default look), OQ-009 (package format), OQ-011 (Layout scope/references), OQ-014 (live reload), OQ-024 (themes), OQ-025 (detached windows), OQ-026 (manager UI), OQ-027 (API), OQ-028 (dependencies), OQ-029 (naming/precedence), OQ-030 (layout contract), OQ-036 (MultiAgent styling reuse).
