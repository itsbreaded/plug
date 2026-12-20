# Plugin mod template

Support **Span app** in every new right dock and workspace tab. Put `data-plug-backdrop=""` on the panel root and use `var(--plug-panel-chrome, var(--plug-detached-chrome, var(--plug-chrome)))` for its background. Keep large inner surfaces transparent so the Layout’s single image shows through. Keep forms, menus and dialogs legible. Test plain and image backgrounds while docked, expanded and narrow.

Offer **Detach** and **Dock** for every side dock plugin when supported. Offer **Expand** and **Restore** only when extra workspace helps the task, such as comparing files side by side. Skip them for compact forms and lists. Use `PanelToolbar` and `PanelButton` from `panelControls(React)` for the complete Files & Git treatment. Keep the shared spacing, transparent backgrounds and interaction states. See `.plug/examples/restorable-panel/main.js` for an example that keeps a draft intact.

Remember where the user left each panel. Save visibility separately from docked or detached mode, load both in `activate` and use `restoreOnStartup`. Hidden or closed panels stay closed. `ctx.useDetachedWindow` restores normal position and size automatically. Use a stable `placementKey` per distinct window within a plugin. Test moving, resizing, docking, closing and restarting, including after removing a monitor.

For a compact right dock, copy the complete restorable-panel example including its `ui/` folder. Use `createPanelWindow` with `keepMounted: true` and `unframed: true` for a single toolbar. In Default, a recognized `searchIcon` such as `file` puts the launcher beside Search. Keep a useful title for Layouts that list tools by name. Mark the primary focus target with `data-plug-pane-focus`.

Copy `mod.json`, `main.js` and `greeting.js` into a new `mods/hello-plugin/` under the selected profile. Use `plug mod guide --json` to find it. Give copies a unique manifest ID and update command references in both files. Keep the helper beside the entry. The optional typed service example needs compilation into browser ESM before loading.
For a separate typed example, use a new directory with its own `{"id":"terminal-summary","title":"Terminal summary"}` manifest. With esbuild available, run `esbuild service.example.ts --bundle --platform=browser --format=esm --outfile=main.js` there before adding the manifest. Its workspace.bottom panel shows up to ten screen rows ending at the last nonblank row on mount and uses `ctx.terminal.onOutput` to refresh after output. The JavaScript greeting needs no build tools.

No kernel edits are needed: the watcher discovers the folder, the renderer loads `main.js` through
the broker API, and the plugin's command, panel and settings appear automatically.

- `mod.json` — id, title, palette entries
- `main.js` — default export with `commands`, `panels`, `settings`, optional `palette`

Plug offers optional persistent storage
scoped to your plugin ID. Keep that ID stable across updates.

- Use `ctx.getSetting(key, fallback)` and `await ctx.setSetting(key, value)` for preferences. `ctx.onSettingsChange` reports changed keys. The profile service example also refreshes its tool list with `ctx.views.refreshItems()`.
- Use `await ctx.storage.get()` and `await ctx.storage.set(value)` for one JSON document. Use `get(key)` and `set(value, key)` on that storage for independent entries.
- Use `await ctx.secrets.set(name, value)` and `await ctx.secrets.get(name)` for
  OS-encrypted tokens and passwords. Keep credentials out of settings, JSON and logs.

You can also supply your own storage. If your plugin hosts a persistent panel, follow Restoring view state across restarts for visibility, docking and window size. See the authoring guide in `.plug/MODDING.md` at the profile root for the full API.
