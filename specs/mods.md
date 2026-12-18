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

**Implemented (D-155).** Layouts can use `api.useTerminalTitle(address)` in a label component for live title text. It returns a string or null and follows [core events](herdr-core.md#harness-support-day-one-d-010) between regular world snapshots.

**Implemented (D-141).** A Layout can store a JSON preference with `setLayoutState(key, value)` and read it at `useView().layoutState?.[layoutId]?.[key]`. The active Layout ID scopes the data in [the local view](storage-and-restore.md#workspace-restore). The Layout owns its keys and defaults.

A Layout defines the app shell, not the per-Space pane arrangement. It hosts kernel-owned terminal surfaces and presents the [shared Space tree and app-local view](herdr-core.md#sharing-with-herdr-app-desktop).

Layouts can apply adjacent slot weights together with `setWeights(tabKey, weightsByNodeId)` in one local view update. The single-node `setWeight(tabKey, nodeId, weight)` remains supported.

- **Accepted (D-022):** derive a Layout without overwriting its source. **Proposed (OQ-007/OQ-011):** start with an independent copy under a new id and record its source id/version. Source updates never rewrite derivatives. If inheritance is added, define base version selection, overrides, missing-base behavior and upgrades first. Neither approach may duplicate or replace Spaces, Tabs or running terminals.
- **Implemented in v1 (D-029, D-055):** Layouts advertise supported slots and menu targets, provide placement context, and choose how to present contributions. The default Layout supports `pane.header`, `space.inline`, `sidebar.extra`, `status.right`, `workspace.bottom`, `workspace.tab`, `workspace.overlay`, `terminal.decoration`, and the `space`, `pane` and `tab` menus. Plugin tabs are local views and leave the active terminal viewport mounted; menu actions carry the originating placement. Decorative layers are inert and pointer transparent. Context menus attach to pane headers and tab chrome, leaving terminal mouse routing intact. The broader shared Layout contract remains open (OQ-030).
- See [Storage and restore](storage-and-restore.md) for persistence and the proposal to make restoration independent of the active Layout (OQ-012).

## Plugin

### Space row contributions

**Accepted (D-136).** Ship both structured badges and arbitrary plugin-rendered inline UI in the first release of this extension point. The Layout places contributions and supplies Space and Machine context. Plugins can use Layout styling for a badge or control their own content, styling and interactions. A plugin author must be able to use either path without editing a compatible Layout.

**Implemented.** Both paths use the existing panel lifecycle through [space.inline](../app/MODDING.md#space-row-contributions). The Layout passes a themed badge helper alongside Space context. A failing row panel reports through plugin diagnostics without filling each row with error text.

**Verification.** Mount both kinds together in the default Layout using independent plugins. Exercise narrow rows, keyboard focus, drag, rename, selection and close. Switch to a Layout without the placement, reload a failing contributor and disable it. Verify other contributions and terminals keep working. Document the public API and any remaining limits in the authoring guide. OQ-030 covers the broader contract.

### Jira pilot

**Accepted (D-137).** Bundle Jira disabled by default, including on upgrade for a user who has never enabled it. Plug controls the whole plugin. A plugin can organize a suite of features and owns their individual settings and lifetimes. Disabling the suite stops all features and preserves their preferences.

- Provide dedicated Jira settings with a shared Jira Cloud REST v3 connection (site URL, email and API token). Store the token through Plug's plugin secrets API. Only offer to reuse a blank token field when this profile has an entry for the saved account. Put **Ticket statuses** first among feature toggles. Turning it off removes badges and stops status refreshes independently of the suite.
- The manifest flag [enabledByDefault](../app/MODDING.md#optional-plugins) defaults to true. Explicit disable wins over an opt-in in `enabledPlugins`. Both the manager and automation use the same effective state.
- **Accepted (D-148).** Match the first eligible ticket key in the Space name, then Tab names in order, case-insensitively. Respect configured project prefixes. Jira never inspects repositories, runs Git locally or remotely, or caches branch information. [Git reporting](experience.md#git-information-in-spaces-and-panes) is independent. Share Jira lookups across duplicate keys, update on name changes and refresh every 15 minutes by default. Offer 5, 15, 30 and 60 minutes.
- Match the herdr sidebar (D-143). Preserve [Space row height](experience.md#default-shell) when ticket statuses change (D-151). Keep the agent count beside the Space name and align compact status badges to the right edge, including on the selected Space. Use the raised surface, a 9.5 px label and a 112 px cap. Use the Theme's amber warning tone for in-progress categories, done for completed tickets and accent otherwise. Hover shows the key and summary, falling back to status. Clicking opens the HTTPS issue link without selecting the Space. Request only status and summary for matched issues. Exclude issue views, mentions and unrelated synchronization.
- In herdr, multiagent-jira/api-refresh.js publishes status data and multiagent-space-list/spaces.js repeats key matching to render it. Keep matching and Jira knowledge entirely inside the Plug plugin. Verify with synthetic Spaces and mock Jira responses, including rename, failed authentication, late responses and disable/re-enable.

### Plugin settings pages

**Accepted (D-094, D-116).** The default Layout owns the plugin list and navigation to each available editor. A plugin can contribute either or both of the following:

- Declare `settings` fields for standard controls. Plug renders the fields and saves their values by plugin ID and field key. The plugin owns the labels, defaults, and how values affect its behavior.
- Supply a panel in the `settings.plugin` slot for a custom editor. The plugin owns how that editor validates and saves its values. It can use the same scoped `ctx.getSetting` and `ctx.setSetting` API or its own storage. Plug hosts the panel inside the existing error boundary and retires it with the plugin generation.

Clicking a gear shows only the selected plugin’s contributions. Only enabled plugins contributing controls show a gear. Opening settings leaves the plugin’s enabled state under the user’s control.

**Accepted (D-116).** Use the first line of a plugin description as its summary and show all paragraphs in the themed information dialog. Resolve optional read-only `plugin.info` panels by plugin ID through the existing panel lifecycle. Disabled plugins retain static information without running code. See [Settings](experience.md#settings).

Plugins build on a Layout (D-009). Allowed contributions include panels and tab views, modals/overlays, palette commands, key actions, settings pages, status items, terminal decorations, notifications/sounds and background services. The full shell and theme are separate mod kinds. This permission is not a claim that every surface has a v1 API.

Plugins are not limited to display. They may use any code, including (accepted, D-008):

- subprocesses and long-running processes (a plugin may be an entire client)
- HTTP clients, authentication (e.g., fetch Jira data), secrets handling
- rendering HTML
- taking annotations and sending them to an agent through herdr-core (plannotator-style)
- file access, herdr-core access, terminal read/send/status

**Accepted (D-048, D-049)** Plugins can activate independently of mounted panels, use local text files, HTTP and subprocesses, and control [detached windows](architecture.md#windows).

**Implemented (D-055)** Runtime imports and activation run independently of Layout startup. A change to watched file paths or contents gives the plugin a new directory URL generation. Repeated filesystem notifications and saves of identical content preserve the generation, including failed generations. Relative imports and assets within the package follow that generation, and unrelated plugins retain their instance and panel state. The loader serves current files to late requests, so generations are module cache identities. A failed import or activation and an invalid existing manifest or missing entry retain the last working instance. An explicit manifest `id` must be a nonblank string. Only an omitted `id` defaults to the package directory name. Removing the manifest, disabling the plugin, or changing to a different valid ID removes the prior instance. Attempts at a failed generation are suppressed until the package changes, is re-enabled or is deliberately retried.

**Accepted (D-056)** `activate(ctx)` can prepare candidate state while the previous instance is still live. Put exclusive work in `start(ctx)`, after the predecessor has been aborted and its cleanup has finished. The broker rejects new managed operations from retired contexts and removes their subscriptions. Cleanup can await draining work and close resources. Persist state while the instance is live. Failed or timed-out cleanup blocks the next start and produces a diagnostic. The outgoing mod can set `cleanupTimeoutMs` (default 5000). A later successful cleanup permits a deliberate retry or a new relevant edit. If `start` fails after takeover, its cleanup must succeed before Plug restarts the previous working revision once. `rollbackOnStartFailure: false` opts out. If the rollback fails, Plug leaves the service stopped and surfaces the error with a manual retry. Service delivery and retry idempotency belong to the mod.

**Implemented (D-055)** Palette entries and menus dispatch within their contributing owner. Keymaps accept `plugin:<encoded-owner>:<encoded-command>`, with each segment encoded using `encodeURIComponent`. Built-in actions have priority in unqualified bindings. A unique unqualified plugin command still works; duplicates produce an ambiguity report. Settings resolve a stored own field, explicit fallback, declaration default, then undefined, including during candidate activation. See [kernel storage](storage-and-restore.md#kernel-storage) for persistence.

**Implemented (D-055)** The SDK provides read-only access to initialized Ghostty surfaces by full terminal address. Reads describe the selected physical row range in the live grid, retained buffer or current viewport, with wrap metadata and local history only. Selection returns ownership and availability without moving focus, writing clipboard data or issuing core stream operations. The host also offers shell-free streaming subprocesses with lifecycle cleanup. The settings manager shows active and failed revisions and can retry one plugin. Lifecycle and scanner diagnostics are recorded in the app-home log. See [the guide](../app/MODDING.md) for contracts and examples.

**Accepted (D-154).** Plugins may use [Plug storage](storage-and-restore.md#kernel-storage) or manage their own. Explain preferences, JSON data and encrypted credentials in plugin creation guides.

## Theme

**Accepted (D-104).** Optional appearance tokens control the working indicator, shadow and backdrop colors, and native control color scheme. Themes that omit these tokens retain the default appearance.

A Theme applies to the Layout and is inherited by plugins by default (D-007). v1 uses JSON tokens and CSS custom properties (D-024, D-029); theme changes also reach live terminals without replacing their emulators (D-037). Override precedence, density/structure changes and whether the UI should optionally follow the terminal palette remain open (OQ-024). See [theme authoring](../app/MODDING.md#theme-mods) for current tokens.

## v1 package formats (D-029)

**Accepted (D-149).** Keep each plugin self-contained as a package. See [OQ-028](open-questions.md#oq-028--plugin-dependency-and-import-model) for shared code and runtime dependencies.

Paths are relative to either the [bundled directory](../app/packages/default-bundle) or the Plug app home:

| Kind | Path | Format |
|---|---|---|
| Layout | `layouts/<id>.js` | ESM default `createLayout(api)` export; optional `css`, `title`, `description` exports |
| Plugin | `mods/<id>/mod.json` + `main.js` | JSON manifest and ESM default contribution object (`activate`, `start`, `commands`, `palette`, `panels`, `menus`, `settings`) |
| Theme | `themes/<id>.json` | JSON tokens |

See [authoring examples](../app/MODDING.md) and the [plugin starter](../app/packages/mod-template). D-031 removed Quick Notes. The [default bundle](../app/packages/default-bundle/mods/) now includes plugins such as Git (D-084, D-138). Mods are portable drop-in files/folders that can be zipped to share (D-008, D-016); the broader archive/state-export and update rules are not settled (OQ-006, OQ-007). In the current loader a user mod with the same id overrides the bundled mod; the full naming, collision and enable-state policy remains open (OQ-029).

## Loading, live reload and errors

See [Architecture: runtime loading](architecture.md#runtime-loading-and-live-reload) and [recovery](architecture.md#recovery) for accepted reload and error behavior.

## Management UI

Apply the [bundled settings rule](architecture.md#bundled-settings) (D-093) to controls shipped by any bundled mod, including fields generated from a schema. User-authored mods may expose specialist controls.

**Accepted (D-088).** Appearance lists discovered Layouts and Themes. The folder button beside each selector opens the corresponding user directory. Adding or removing a layouts/*.js or themes/*.json file updates the choices live. Removing a user override reveals the bundled file with that ID. When a selection disappears, show the effective fallback (default Layout or dark Theme when available). Keep the saved ID so restoring the file restores that selection. Safe mode and error recovery still apply.

Only Plugins have enable/disable state. Ignore old Layout and Theme entries in disabledMods, including bare IDs, when building choices or loading files. Selecting a Layout or Theme must preserve disabled Plugins with matching IDs. Recovery can select the default Layout or open the folder. See [verification](research/plug-app-verification.md#appearance-file-discovery).

**Proposed (OQ-026).** Additional Plugin management actions, descriptions and per-file diagnostics remain open.

See [reference notes](research/herdr-notes.md) for herdr-app's declarative layouts, in-process UI API, shipped-file replacement and reload limitations. These are not Plug format or runtime requirements. Remaining decisions are in [open questions](open-questions.md#mods-and-experience).

### Feature settings for plugin suites

A plugin can offer multiple features under a single enable switch (D-138). The plugin declares its own feature settings and gates its contributions. A command with `enabledBySetting` is discoverable and callable while its plugin-owned boolean setting is true. Dynamic providers check the same setting before offering their own UI. Git retains the `git-worktrees` plugin ID so existing settings, overrides, shortcuts and automation keep working.

### Space menu contributions

**Accepted (D-084).** The Layout owns the popup, anchor, focus and built-in actions. Plugins own their optional actions, discovery, dialogs and effects. The default Layout supports static menus and asynchronous contributions. Dynamic providers can return nested `items` to use the Layout's [cascading menus](experience.md#context-menus) (D-139). Pass the clicked machine and Space key. Show the built-in items immediately and append results from each enabled provider independently. Ignore late results after dismissal, retargeting or retirement. An absent or disabled provider contributes nothing, including no error row. Disabling the owner also retires its open dialog.

The [Git information features](experience.md#git-information-in-spaces-and-panes) share reads within Git. The Layout supplies pane and Space context and keeps header controls usable. The Worktrees feature of the [Git plugin](../app/packages/default-bundle/mods/git-worktrees/menu.js) owns repository discovery, checkout selection, creation, recovery and Space reuse or launch. The Layout and runtime services must not name the provider or implement its workflow. See the [plugin guide](../app/MODDING.md#space-menu-actions) and [verification](research/plug-app-verification.md#worktree-plugin-boundary).

The local host API exposes `realpath` for absolute filesystem paths. The Git provider uses it for [local worktree removal checks](automation.md).
