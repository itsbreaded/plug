# Plugin mod template

Copy this folder to `~/.config/plug/mods/hello-plugin/` (or
`packages/default-bundle/mods/hello-plugin/` for a bundled plugin) and edit `mod.json`/`main.js`.
No kernel edits are needed: the watcher discovers the folder, the renderer loads `main.js` through
the broker API, and the plugin's command, panel and settings appear automatically.

- `mod.json` — id, title, palette entries
- `main.js` — default export with `commands`, `panels`, `settings`, optional `palette`

Plug offers [optional persistent storage](../../MODDING.md#plugin-data-and-credentials)
scoped to your plugin ID. Keep that ID stable across updates.

- Use `ctx.getSetting(key, fallback)` and `await ctx.setSetting(key, value)` for preferences.
- Use `await ctx.storage.get()` and `await ctx.storage.set(value)` for one JSON document.
- Use `await ctx.secrets.set(name, value)` and `await ctx.secrets.get(name)` for
  OS-encrypted tokens and passwords. Keep credentials out of settings, JSON and logs.

You can also supply your own storage. If your plugin hosts a persistent panel, follow [Restoring view state across restarts](../../MODDING.md#restoring-view-state-across-restarts) for visibility, docking and window size. See the [authoring guide](../../MODDING.md) for the full API.
