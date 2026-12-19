---
name: import-herdr-mod
description: Port a Herdr desktop mod, layout with dependencies, or theme to editable native Plug user files. Use for AI-assisted migration and behavioral comparison, including replacing a legacy compatibility import.
---

# Port a Herdr desktop customization to Plug

Work as the external coding agent. Read [Plug mod authoring](../../MODDING.md) and inspect the [bundled examples](../../packages/default-bundle/) beside this skill. Use the API version shipped with the target Plug installation. The directory two levels above this file is the app root, distinct from the writable user profile.

## Establish the reference

1. Locate the requested source in the supplied Herdr desktop profile. Check the manifest, entry point, layout configuration and referenced assets. Resolve sibling imports, helper views, commands, shared storage keys, themes, fonts and subprocess dependencies. For a layout, trace each visible control to its provider. Identify optional or missing dependencies before promising coverage.
2. Treat the source as read-only. Inspect executable code before running it. Do not copy credentials, machine-specific paths, sessions or unrelated settings. Use synthetic data for destructive actions and network integrations.
3. Record a small parity checklist in the task notes. For each user action, identify its state owner, observable outcome and evidence from source or an isolated reference run. Distinguish behavior supplied by the mod from Herdr host behavior. Label assumptions and unverified branches. Keep requested improvements separate from parity fixes.

## Build native files

Stage outside watched directories. Use the selected Plug user home (normally `~/.config/plug`). Check all target IDs, file paths and bundled names, including case-insensitive collisions. Stop before publishing any files on conflict. Report the paths and preserve customizations. Only replace an existing target when the user specifically authorizes that change.

- **Plugin** — start from the [manifest and module example](../../packages/mod-template/) in `mods/<id>/`. Preserve the human title, icons and action names. Keep useful domain logic and assets. Rewrite desktop imports, GPUI views and host calls against Plug's documented React, commands, settings, storage and host APIs. Use stable contribution IDs. A right-side tool uses `workspace.right`. Confirm the target Layout renders its slot. Use the settings controls and pickers supplied by Plug where possible.
- **Layout** — implement `layouts/<id>.js` using the Layout API. Map dependent plugins to native contributions. Preserve core terminal identities, focus, split geometry, tab overflow, resize handles and window-control hit areas. Keep user UI preferences separate from authoritative core state.
- **Theme** — write `themes/<id>.json`. Map background, foreground, cursor, selection and the ordered ANSI palette. Compare a bundled theme for required UI and status tokens. Document any inferred colors. Check contrast, focus and hover in real controls and terminal text.

Keep the port self-contained. Avoid dependencies on Herdr source paths, the retired loader, or monkey patches to application code. If an API is missing, describe the specific gap and propose a reusable surface separately. Never silently substitute mock behavior.

Track state by its actual lifetime. For example, a file may be identified by machine and path while selection belongs to a tab. Trace discovery, pending reads, rendering, refresh and disposal separately. Preserve the source's cancellation and cache policy. A result finishing offscreen must not steal focus or replace a newer selection. Clean up timers, subscriptions, object URLs and processes on unload.

## Verify before delivery

- Test logic and failure cases with fixtures. Run the staged files in an isolated Plug profile using a verified separate core endpoint. In a checkout use the isolated runner at `app/scripts/lib-run.mjs` if present, with `PLUG_BACKGROUND_TEST=1` and audio muted. Installed copies may lack test scripts. Use a matching checkout or a disposable test environment for live verification. A new window or app home alone does not isolate core. Never drive personal terminals or workspaces.
- Exercise the checklist at wide and narrow widths. Include reload, disable, reopen, missing dependencies and error recovery where relevant. For navigation, switch during each asynchronous phase, return both before and after completion and check focus, duplicate work and stale results. For machine-aware behavior, test matching paths on separate peers when available. For a layout, exercise each dependency through its actual button or shortcut.
- Compare observed outcomes against the reference. Fix the port and rerun failures. If blocked, leave unverified work staged and explain the missing check. Do not claim parity from a successful mount.
- Recheck collisions immediately before publishing. Copy only verified outputs within the requested scope, dependencies first. Use exclusive creation to protect existing files. Report installed or staged paths, how to enable and remove them, tests run, differences and remaining limits. Leave original sources and unrelated profile files untouched.
