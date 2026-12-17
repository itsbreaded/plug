# Plugin mod template

Copy this folder to `~/.config/plug/mods/hello-plugin/` (or
`packages/default-bundle/mods/hello-plugin/` for a bundled plugin) and edit `mod.json`/`main.js`.
No kernel edits are needed: the watcher discovers the folder, the renderer loads `main.js` through
the broker API, and the plugin's command, panel and settings appear automatically.

- `mod.json` — id, title, palette entries
- `main.js` — default export with `commands`, `panels`, `settings`, optional `palette`

See `../MODDING.md` for the full API; this folder is the starter example.
