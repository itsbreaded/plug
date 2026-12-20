---
name: plug-plugin
description: Create, debug or extend Plug Plugins, including services, settings, commands, panels and persistent detached windows.
---

# Plug plugin authoring

Work from the Plug profile root. Read .plug/docs/authoring.md for version and discovery. Check .plug/docs/plugin-api.md and .plug/docs/common-patterns.md. Inspect the installed PluginContext and PluginModule before assuming a capability is missing. Start a new package from .plug/templates/plugin or the closest runnable example. Prefer stable IDs, feature detection and cleanup before awaiting. Check reload, disable and restart. For settings or API access use synthetic values in tests.

Use .plug/docs/testing-recovery.md for checks appropriate to the task. Treat examples as options. Adapt to the user's goals and keep unrelated profile files intact.
