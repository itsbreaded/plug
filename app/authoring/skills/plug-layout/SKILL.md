---
name: plug-layout
description: Create or derive Plug Layouts, arrange terminal panes or host Plugin slots and workspace tools.
---

# Plug layout authoring

Preserve the shared Span app image behind hosted panels. Keep the host transparent for panels marked data-plug-backdrop and supply translucent --plug-panel-chrome while the image is active. Check the fallback with artwork off.

Work from the Plug profile root. Read .plug/docs/authoring.md for version and discovery. Read .plug/docs/layout-api.md and the LayoutApi type. Start from .plug/templates/layout or derive a copy of the selected bundled Layout. Rename the entry and helper directory and rewrite imports. Preserve kernel TerminalPane ownership. Check exit to Default, missing providers, reload and focus.

Use .plug/docs/testing-recovery.md for checks appropriate to the task. Treat examples as options. Adapt to the user's goals and keep unrelated profile files intact.
