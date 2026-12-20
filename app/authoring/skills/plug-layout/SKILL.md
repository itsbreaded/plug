---
name: plug-layout
description: Create or derive Plug Layouts, arrange terminal panes or host Plugin slots and workspace tools.
---

# Plug layout authoring

Preserve the shared Span app image behind hosted panels. Keep the host transparent for panels marked data-plug-backdrop and supply translucent --plug-panel-chrome while the image is active. Check the fallback with artwork off.

Offer **Detach** and **Dock** for every side dock plugin when supported. Offer **Expand** and **Restore** only when extra workspace helps the task, such as comparing files side by side. Skip them for compact forms and lists. Use `PanelToolbar` and `PanelButton` from `panelControls(React)` for the complete Files & Git treatment. Keep the shared spacing, transparent backgrounds and interaction states.

Remember where the user left each panel. Save visibility separately from docked or detached mode, load both in `activate` and use `restoreOnStartup`. Hidden or closed panels stay closed. `ctx.useDetachedWindow` restores normal position and size automatically. Use a stable `placementKey` per distinct window within a plugin. Test moving, resizing, docking, closing and restarting, including after removing a monitor.

Work from the Plug profile root. Read .plug/docs/authoring.md for version and discovery. Read .plug/docs/layout-api.md and the LayoutApi type. Start from .plug/templates/layout or derive a copy of the selected bundled Layout. Rename the entry and helper directory and rewrite imports. Preserve kernel TerminalPane ownership. Check exit to Default, missing providers, reload and focus.

Use .plug/docs/testing-recovery.md for checks appropriate to the task. Treat examples as options. Adapt to the user's goals and keep unrelated profile files intact.
