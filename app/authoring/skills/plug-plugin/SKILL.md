---
name: plug-plugin
description: Create, debug or extend Plug Plugins, including services, settings, commands, panels and persistent detached windows.
---

# Plug plugin authoring

For a user plugin, target the installed API. For a bundled plugin in the Plug source repository, follow AGENTS.md and “Bundled plugin development” in app/MODDING.md. Maintainers must extend the public API when a missing capability would materially benefit plugins, including kernel changes where needed.

Follow the panel background instructions in .plug/docs/plugin-api.md. New hosted panels must support the shared Span app image with data-plug-backdrop and --plug-panel-chrome. Check both plain and image themes.

Offer **Detach** and **Dock** for every side dock plugin when supported. Offer **Expand** and **Restore** only when extra workspace helps the task, such as comparing files side by side. Skip them for compact forms and lists. Use `PanelToolbar` and `PanelButton` from `panelControls(React)` for the complete Files & Git treatment. Keep the shared spacing, transparent backgrounds and interaction states. See .plug/bundled-ui/panel-icons.js and .plug/examples/restorable-panel/main.js. Preserve drafts and selection when moving the panel.

Remember where the user left each panel. Save visibility separately from docked or detached mode, load both in `activate` and use `restoreOnStartup`. Hidden or closed panels stay closed. `ctx.useDetachedWindow` restores normal position and size automatically. Use a stable `placementKey` per distinct window within a plugin. Test moving, resizing, docking, closing and restarting, including after removing a monitor.

For a compact right dock, copy the complete restorable-panel example including its `ui/` folder. Use `createPanelWindow` with `keepMounted: true` and `unframed: true` for a single toolbar. In Default, a recognized `searchIcon` such as `file` puts the launcher beside Search. Keep a useful title for Layouts that list tools by name. Mark the primary focus target with `data-plug-pane-focus`.

Work from the Plug profile root. Read .plug/docs/authoring.md for version and discovery. Check .plug/docs/plugin-api.md and .plug/docs/common-patterns.md. Inspect the installed PluginContext and PluginModule before assuming a capability is missing. Start a new package from .plug/templates/plugin or the closest runnable example. Prefer stable IDs, feature detection and cleanup before awaiting. Check reload, disable and restart. For settings or API access use synthetic values in tests.

For dashboards see .plug/examples/service/main.js for ctx.onSettingsChange and ctx.views.refreshItems. Pass signal and timeoutMs to ctx.host.request for cancellable work. For a live terminal summary see ctx.terminal.onOutput in .plug/templates/plugin/service.example.ts. Read only the rows the feature needs.

Check “Before shipping a new plugin” in .plug/docs/plugin-api.md for settings, dialogs, pickers and keyboard behavior. Use .plug/docs/testing-recovery.md for checks appropriate to the task. Treat examples as options. Adapt to the user's goals and keep unrelated profile files intact.
