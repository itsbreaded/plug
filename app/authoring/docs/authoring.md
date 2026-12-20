# Start at the Plug profile

Open the profile directory itself as the project. The usual path is `~/.config/plug`, including on Windows. Settings → Plugins → Open authoring folder opens the active one. All paths below start at the profile root.

Read `.plug/manifest.json` for this kit's appVersion, SDK fingerprint (apiRevision), absolute cli path, bundled example root and preserved conflicts. A conflict means the local file was left alone. Use the corresponding file under `installed` for the shipped version. `plug --app-home . mod guide --json` returns the selected profile and installed resources. With Plug running, check `result.live` and `result.ui`. A different version or SDK fingerprint means the local kit may be stale. `plug --app-home . mod repair --json` refreshes missing or unchanged managed files. Move an edited managed file to a safe location before asking Plug to regenerate it.

## Quick starts

When adding UI, follow the [panel background instructions](plugin-api.md#common-entry-points). Test with **Span app** artwork enabled and disabled. Start with the complete shared components in `.plug/MODDING.md` under Shared bundled UI. Match equivalent Files & Git controls in appearance and behavior, including their hover and focus states.

1. [Plugin](plugin-api.md) starter — copy `.plug/templates/plugin/{main.js,greeting.js,mod.json}` into a fresh `mods/hello-plugin/`. Copy the manifest last. In Default look for the greeting in the sidebar and run “Hello Plugin: greet” from the palette.
2. [Theme](theme-api.md) — copy `.plug/templates/theme/midnight.json` as `themes/my-colors.json`, change `name` and `accent`, then select it in Appearance.
3. [Layout](layout-api.md) — copy `.plug/templates/layout/starter.js` and its sibling `starter/` into `layouts/`. Select Starter in Appearance → Workspace. Its Default button returns to the full shell.

If an ID or destination exists, choose a new one before copying. A matching user ID overrides a bundled mod. Installed files are replaceable. The user profile survives upgrades. Mods execute as trusted code. Review unfamiliar code before loading it.

## Browse by need

- [Common patterns and runnable examples](common-patterns.md) and [testing and recovery](testing-recovery.md).
- `.plug/MODDING.md` covers the full authoring model. `.plug/AUTOMATION.md` describes the CLI. `.plug/sdk/index.d.ts` is the public type contract. `.plug/schemas/` has editor hints for Theme JSON, Plugin manifests, settings fields and command descriptors, plus the offline CLI methods and inventory.
- Inspect `bundled` from the manifest for the complete Default and Terminals Layouts, Themes, Files & Git, Jira, Harness Support and Session Restoration. Files under `.plug/references/` are excerpts for reading. Use relative imports inside each package and bundle npm dependencies during development. React comes from the host.
- Optional TypeScript projects in `mods/<id>/` can use `{"extends":"../../.plug/sdk/tsconfig.json","include":["*.ts"]}`. Use `import type { PluginModule } from '@plug/sdk'`. Emit browser ESM separately. The editor config checks types only. Do not load TypeScript or import the SDK at runtime.
