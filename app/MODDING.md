# Mod authoring

Plug has three mod kinds, loaded the same way from the bundled and user directories:

| Kind | Location | Shape |
|---|---|---|
| Layout | `layouts/<id>.js` | ESM; `export default function createLayout(api) { return Component }`; optional `export const title/description/css` |
| Plugin | `mods/<id>/mod.json` + `mods/<id>/main.js` | ESM default export object (`config`-style in `main.js`) |
| Theme | `themes/<id>.json` | Color tokens object validated by the kernel |

Bundled mods live in `app/packages/default-bundle/`; user mods live in the Plug app home
(`~/.config/plug/` in production, `<run>/app-home/` in isolated runs). A user file with the same id
as a bundled file overrides it. The loader watches bundled and user `layouts/`, `mods/`, `themes/`
with chokidar (90 ms debounce).

- **No restart, no approval**: saving a valid theme, layout or plugin updates the running isolated
  app live. Theme tokens apply immediately; layout modules are re-imported and remounted while the
  kernel's `TerminalManager` reparents the existing live Ghostty surfaces (emulator instance ids stay
  the same). Plugin modules are re-imported and their commands/panels/settings re-register.
- **Broken saves keep the previous working version**: a theme JSON error keeps the previous theme
  applied and shows a toast; a layout import or render error keeps the old layout running with an
  error banner when possible, and a layout runtime crash falls back to the kernel recovery shell with
  a working terminal; a plugin import error keeps the previous module if one was loaded; a plugin
  panel crash is caught by its error boundary. Errors appear in Settings → About & Diagnostics, in
  toasts/banners, and in `logs/plug.log`.
- **Runtime boundary**: mods are renderer ESM loaded from the local loopback module server
  (`http://127.0.0.1:<port>/modules/<bundled|user>/...`). They never run in Electron main. They reach
  kernel capabilities through the broker API passed by the kernel; they have no Node, pipe or
  arbitrary filesystem APIs. Inspect `layouts/default.js` and `packages/mod-template/` for working
examples.

## Layout mods

`layouts/<id>.js` exports a factory receiving the layout API and returning a React component:

```js
export const title = 'My Layout';
export const description = 'Optional subtitle shown in settings.';
export const css = `.my-shell { display:flex; flex:1; }`;

export default function createLayout(api) {
  const { React, html, TerminalPane } = api;
  function MyLayout() {
    const world = api.useWorld();
    const active = api.getActiveContext();
    return html`<div className="my-shell">
      ${active.address
        ? html`<${TerminalPane} address=${active.address} active=${true} />`
        : html`<div>No terminal selected</div>`}
    </div>`;
  }
  return MyLayout;
}
```

`css` (if present) is inserted into the document as the active layout stylesheet (kernel shell styles
remain as a baseline). The token variables `--plug-background`, `--plug-foreground`, `--plug-muted`,
`--plug-dim`, `--plug-border`, `--plug-chrome`, `--plug-surface`, `--plug-raised`, `--plug-hover`,
`--plug-selected`, `--plug-accent`, `--plug-working`, `--plug-blocked`, `--plug-done`,
`--plug-danger`, `--plug-warning`, `--plug-ansi-0..15` are always available from the active theme.

Key layout API surface:

- `React`, `html` (htm bound to `React.createElement`), `h`, `TerminalPane`
- hooks: `useKernelState()`, `useWorld()`, `useSettings()`, `useView()`, `useTheme()`, `useMods()`,
  `useOverlay()`, `useToasts()`
- active context: `getActiveContext()` → `{ spaceEntry, tabEntry, pane, machine, address }`,
  `getActiveAddress()`, `helpers` (`listSpaces`, `listTabs`, `listPanes`, `paneAddress`,
  `terminalForAddress`, `findPaneByAddress`, `statusTone`, `shortPath`)
- actions: `action(name, args)`, `dispatchAction("name:arg")`, `spaceNew(opts)`,
  `tabNew(spaceKey, machine, opts)`, `renameSpace`, `renameTab`, `addMachine`, `removeMachine`,
  `selectSpace`, `selectTab`, `focusPane`, `toggleZoom`, `setWeight`, `movePane(tabKey, sourcePaneId, targetPaneId, direction)`
  (`up`/`down`/`left`/`right` directional split or `center` swap, stored as local view layout ops), `focusTerminalAddress`
- state/UI: `setSettings(patch)`, `setKeys(keys)`, `toggleMod('plugin',id)`, `refreshMods`,
  `openOverlay(name|null)`, `notify({title,body,tone})`, `dismissToast(id)`, `writeClipboardText`
- extension points: `getPaletteItems()`, `getPluginPalette()`, `renderPluginPanels(slot)`,
  `getEnabledLayouts()`, `getEnabledThemes()`, `getPluginSettingsSchemas()`,
  `getPluginSetting`, `setPluginSetting`, `getDiagnosticsSummary()`, `openFolder(kind)`

Terminal panes must be rendered through `TerminalPane` (the kernel owns the surface lifecycle and
reparents existing emulators across layout remounts). Avoid recreating terminal emulators on layout
reloads; use `api.dispatchAction` / kernel actions for Space/tab/pane mutations and local view for
focus/zoom/weights/swaps.

## Plugin mods

In the default Layout, the first line of `description` is the summary in the Plugins list. Use additional paragraphs for details, separated by `\n` in JSON. The info icon opens the full text even while the plugin is disabled. An enabled plugin can add a `plugin.info` panel for read-only details such as live status. Reserve `settings` fields and the `settings.plugin` panel for editable controls. The settings header offers the same information popup.

Start from `packages/mod-template/`. A plugin is a folder
with:

`mod.json`:

```json
{
  "id": "hello-plugin",
  "title": "Hello Plugin",
  "version": "1.0.0",
  "description": "Example",
  "palette": [
    { "title": "Hello Plugin: greet", "command": "hello-plugin.greet", "words": "hello example" }
  ]
}
```

`main.js` default-exports an object with any of `title`, `description`, `commands`, `palette`,
`panels`, `settings`:

- `commands`: `{ [commandId]: { title, run(ctx) } }`. `run` receives the plugin context plus any
  palette args. Exceptions are caught and reported as plugin errors.
- `palette`: palette entries (`title`, `command`, optional `args`, `words`) or the same entries in
  `mod.json`.
- `panels`: `{ slot: { render(ctx) { return ReactElement } } }`. The default layout hosts
  `sidebar.extra` and `status.right`; use `ctx.React`/`ctx.html` (htm) inside components. Panels are
  wrapped in an error boundary.
- `settings`: fields `{ key, label, type: string|number|boolean|select|textarea, default, options? }`.
  Values are stored in `settings.json` under `pluginSettings[<id>]`; the default layout renders
  them under Settings → Plugin Settings.

Plugin `ctx` provides: `{ pluginId, api, React, html, storage: { get(), set(value) }, getSetting(key,
fallback), setSetting(key, value), notify(title, body?, tone?) }`. `storage` persists to
`data/<plugin>.json` in the app home; `setSetting` writes through the kernel settings store.

The default bundle intentionally ships no plugin; browser/plugin examples live in `packages/mod-template/`.
To add a bundled plugin without touching the kernel, copy the template into
`app/packages/default-bundle/mods/<id>/`, restart packaging/build or let the watcher pick it up in a
running app; it appears in Settings → Plugins and can be disabled like any user plugin.

## Theme mods

Optional `workingIndicator` selects `spinner` (default) or `pulse` for both tabs and Agents. Both use `working` for color. `shadow` and `scrim` are optional colors for drop shadows and modal backdrops. `colorScheme` optionally sets `light` or `dark` for native controls.

`themes/<id>.json` must be a JSON object with these color strings: `background`, `foreground`,
`muted`, `dim`, `border`, `chrome`, `surface`, `raised`, `hover`, `selected`, `accent`, `working`,
`blocked`, `done`, `danger`, `warning`, `scrollbar`, `scrollbarHover`, `resize`, `resizeHover`, and
`ansi` (array of at least 16 color strings). `scrollbar`/`scrollbarHover` are optional (derived from
foreground when omitted) and drive the global overlay scrollbars and terminal scrollbars across all
child surfaces. `resize`/`resizeHover` are optional (derived from border/accent) and drive the thin
1px sidebar and pane resize indicators. Optional
`name` is shown as the theme title. Invalid JSON or missing/invalid tokens are rejected without
replacing the currently applied theme. The kernel fallback theme is built in for zero-mod boot.

## Live edit workflow

1. Run an isolated app (`node runner.mjs dev`, or `npm run test:live` for an automated pass).
2. Edit a bundled or user theme/layout/plugin file in place. The watcher rescans and pushes a mod
   snapshot to the renderer.
3. Verify the visible UI/terminal updates with no restart; the live terminal keeps its emulator
   instance id and content.
4. Save a broken file to verify the previous working version stays up with an error toast/banner;
   fix or delete the file to recover. `--safe-mode` disables all mods; Settings → Plugins controls individual plugins.

Use the folder buttons in Settings → Appearance to add or remove layout JS and theme JSON files. The selectors update automatically.

## Current limits

This first bundle exposes the common extension points above. Detached plugin windows, arbitrary
filesystem/subprocess APIs from plugin code, custom key-action registration and auto-disable after
repeated crashes are not implemented yet; kernel recovery with terminal/diagnostics/disable actions,
safe mode, error containment and live reload are implemented.

### Space menu actions

For a static action use `menus` with target `space`. For conditional actions export
`provideMenu(ctx, target, placement, signal)` on the default plugin object. Return an
array of { title, run } entries or a promise. A title without a callback is disabled.
Check the target and slots before querying. Use placement.machine and placement.spaceKey
to find the clicked Space in ctx.api.listSpaces(). Each entry includes its terminals in
Tab and Pane order. Pass the discovery signal to ctx.api.invokeCommand(id, args, signal)
for your own advertised command. The signal ends with the menu, so subsequent actions
use their own lifetime. Recheck the Space before acting.

Use ctx.views.openOverlay(id) for a workspace.overlay panel. Set unframed to true
when the plugin supplies its own dialog, focus target, dismissal and accessible label.
The [worktree example](packages/default-bundle/mods/git-worktrees/menu.js) uses
ctx.api.userHome(), selectSpace(key) and spaceNew({ machine, folder }).
A bundled provider may bind a named offline contract through automation.method and
optionally select an output field with automation.resultKey. Duplicate bindings are unavailable.
