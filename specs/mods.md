# Mods

**Status:** The mod model is **Accepted** (D-007). The v1 formats and renderer broker are **Accepted and implemented** (D-029); the full API, layout contract and management behavior remain open.

A **mod** is anything loaded at runtime from files. There are three kinds, and the bundled settings manager groups them that way:

| Kind | Role | Accepted requirement |
|---|---|---|
| **Layout** | The application shell. Can completely change the entire app layout. Swappable at runtime. | D-007; D-017 |
| **Plugin** | Builds on top of the active Layout: panels, views, commands, services. | D-007, D-008, D-009 |
| **Theme** | Applies to the Layout and is inherited by plugins by default. | D-007; OQ-024 |

Bundled defaults and user mods use the same format and loader. See [management](#management-ui) for discovery and Plugin toggles (D-088). Customize a Layout by creating an editable derivative, not by overwriting its source (D-022). A derivative can become the active Layout like any other.

## Layout

A Layout defines the app shell, not the per-Space pane arrangement. It hosts kernel-owned terminal surfaces and presents the [shared Space tree and app-local view](herdr-core.md#sharing-with-herdr-app-desktop).

- **Accepted (D-022):** derive a Layout without overwriting its source. **Proposed (OQ-007/OQ-011):** start with an independent copy under a new id and record its source id/version. Source updates never rewrite derivatives. If inheritance is added, define base version selection, overrides, missing-base behavior and upgrades first. Neither approach may duplicate or replace Spaces, Tabs or running terminals.
- **Implemented in v1 (D-029):** the initial panel slots are `sidebar.extra` and `status.right`. Stable named regions/shared keys, plugin references (installed versus carried by a Layout), and missing-plugin behavior remain open (OQ-011, OQ-030). The [reference notes](research/herdr-notes.md) describe herdr-app's layout contract, not Plug's.
- See [Storage and restore](storage-and-restore.md) for persistence and the proposal to make restoration independent of the active Layout (OQ-012).

## Plugin

**Accepted (D-116).** Use the first line of a plugin description as its summary and show all paragraphs in the themed information dialog. Resolve optional read-only `plugin.info` panels by plugin ID through the existing panel lifecycle. Disabled plugins retain static information without running code. See [Settings](experience.md#settings).

Plugins build on a Layout (D-009). Allowed contributions include panels and tab views, modals/overlays, palette commands, key actions, settings pages, status items, terminal decorations, notifications/sounds and background services. The full shell and theme are separate mod kinds. This permission is not a claim that every surface has a v1 API.

Plugins are not limited to display. They may use any code, including (accepted, D-008):

- subprocesses and long-running processes (a plugin may be an entire client)
- HTTP clients, authentication (e.g., fetch Jira data), secrets handling
- rendering HTML
- taking annotations and sending them to an agent through herdr-core (plannotator-style)
- file access, herdr-core access, terminal read/send/status

The v1 renderer broker does not expose arbitrary filesystem/subprocess APIs, custom key-action registration or detached windows; see [current limits](../app/MODDING.md#current-limits). **Accepted (D-009):** a docked plugin view must be able to pop out into its own OS window. Detachment/state sharing (OQ-025), the full API (OQ-027), imports/dependencies (OQ-028) and reload state (OQ-014) remain open.

## Theme

**Accepted (D-104).** Optional appearance tokens control the working indicator, shadow and backdrop colors, and native control color scheme. Themes that omit these tokens retain the default appearance.

A Theme applies to the Layout and is inherited by plugins by default (D-007). v1 uses JSON tokens and CSS custom properties (D-024, D-029); theme changes also reach live terminals without replacing their emulators (D-037). Override precedence, density/structure changes and whether the UI should optionally follow the terminal palette remain open (OQ-024). See [theme authoring](../app/MODDING.md#theme-mods) for current tokens.

## v1 package formats (D-029)

Paths are relative to either the [bundled directory](../app/packages/default-bundle) or the Plug app home:

| Kind | Path | Format |
|---|---|---|
| Layout | `layouts/<id>.js` | ESM default `createLayout(api)` export; optional `css`, `title`, `description` exports |
| Plugin | `mods/<id>/mod.json` + `main.js` | JSON manifest and ESM default contribution object (`commands`, `palette`, `panels`, `settings`) |
| Theme | `themes/<id>.json` | JSON tokens |

See [authoring examples](../app/MODDING.md) and the [plugin starter](../app/packages/mod-template). The default bundle ships no plugin (D-031). Mods are portable drop-in files/folders that can be zipped to share (D-008, D-016); the broader archive/state-export and update rules are not settled (OQ-006, OQ-007). In the current loader a user mod with the same id overrides the bundled mod; the full naming, collision and enable-state policy remains open (OQ-029).

## Loading, live reload and errors

See [Architecture: runtime loading](architecture.md#runtime-loading-and-live-reload) and [recovery](architecture.md#recovery) for accepted reload and error behavior.

## Management UI

Apply the [bundled settings rule](architecture.md#bundled-settings) (D-093) to controls shipped by any bundled mod, including fields generated from a schema. User-authored mods may expose specialist controls.

**Accepted (D-088).** Appearance lists discovered Layouts and Themes. The folder button beside each selector opens the corresponding user directory. Adding or removing a layouts/*.js or themes/*.json file updates the choices live. Removing a user override reveals the bundled file with that ID. When a selection disappears, show the effective fallback (default Layout or dark Theme when available). Keep the saved ID so restoring the file restores that selection. Safe mode and error recovery still apply.

Only Plugins have enable/disable state. Ignore old Layout and Theme entries in disabledMods, including bare IDs, when building choices or loading files. Selecting a Layout or Theme must preserve disabled Plugins with matching IDs. Recovery can select the default Layout or open the folder. See [verification](research/plug-app-verification.md#appearance-file-discovery).

**Proposed (OQ-026).** Additional Plugin management actions, descriptions and per-file diagnostics remain open.

See [reference notes](research/herdr-notes.md) for herdr-app's declarative layouts, in-process UI API, shipped-file replacement and reload limitations. These are not Plug format or runtime requirements. Remaining decisions are in [open questions](open-questions.md#mods-and-experience).

### Space menu contributions

**Accepted (D-084).** The Layout owns the popup, anchor, focus and built-in actions. Plugins own their optional actions, discovery, dialogs and effects. The default Layout supports static menus and asynchronous contributions on `menu.space`. Pass the clicked machine and Space key. Show the built-in items immediately and append results from each enabled provider independently. Ignore late results after dismissal, retargeting or retirement. An absent or disabled provider contributes nothing, including no error row. Disabling the owner also retires its open dialog.

The [Git Worktrees plugin](../app/packages/default-bundle/mods/git-worktrees/menu.js) owns repository discovery, checkout selection, creation, recovery and Space reuse or launch. The Layout and runtime services must not name the provider or implement its workflow. See the [plugin guide](../app/MODDING.md#space-menu-actions) and [verification](research/plug-app-verification.md#worktree-plugin-boundary).
