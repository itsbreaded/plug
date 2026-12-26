# Mod authoring

Start with the [profile workflow](authoring/docs/authoring.md). Run `plug mod guide --json` for versioned references, examples and writable paths. Use unique IDs and copy bundled sources before editing. Plug updates replace installed files.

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
- **Broken saves keep the previous working version**. A theme JSON error keeps the previous theme
  applied and shows a toast; a layout import or factory error keeps the old layout running with an
  error banner when possible, and a layout runtime crash falls back to the kernel recovery shell with
  a working terminal. Plugin import, activation and manifest errors keep the previous instance
  when available. Panel crashes are caught by their error boundary. See [diagnostics](#diagnostics-and-reload).
- **Runtime boundary**: mods are renderer ESM loaded from the local loopback module server
  using per-launch URLs. Resolve assets relative to `import.meta.url`. Plugins run as trusted
  renderer code with brokered access to local files, processes and network services. Install only
  code you trust. Keep tokens out of served mod assets and plaintext settings.

Bundled Layouts and Plugins follow the [UI conventions](authoring/docs/layout-api.md). Use it when adding controls, menus, panels or settings.

## Port a Herdr customization

Point your coding agent at [import-herdr-mod](skills/import-herdr-mod/SKILL.md) and supply the desktop source directory. The agent stages native files and tests behavior in isolation. Existing user imports remain yours. The experimental compatibility plugin has been retired.

## Layout mods

Use `api.setLayoutState(key, jsonValue)` for persistent workspace preferences. Read them from `api.useView().layoutState?.[layoutId]?.[key]`. Each Layout gets its own keys in the local view. Use stable IDs for references and check that referenced items still exist when restoring.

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
- hooks: `useKernelState()`, `useWorld()`, `useTerminalTitle(address)` for live text between world snapshots, `useSettings()`, `useView()`, `useTheme()`, `useMods()`,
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
- extension placement: export `pluginSlots` as an array of supported names, and use
  `getPluginViews(slot)`, `renderPluginPanels(slot, placement?, view?)`, `getPluginOverlay()`
  and `getPluginMenu(target, placement)` to host contributions. A view reference carries
  `pluginId` and `contributionId`. A placement can include `placementId`, `machine`,
  `spaceKey`, `tabKey`, `paneId`, `address` and `active`.

Terminal panes must be rendered through `TerminalPane` (the kernel owns the surface lifecycle and
reparents existing emulators across layout remounts). Avoid recreating terminal emulators on layout
reloads; use `api.dispatchAction` / kernel actions for Space/tab/pane mutations and local view for
focus/zoom/weights/swaps.

Layouts and plugins can read optional `TerminalInfo.presentation` in world snapshots. It contains the current local `title`, `displayAgent`, `stateLabels` and `tokens` from [pane metadata](AUTOMATION.md#temporary-pane-metadata). Any field can disappear when a report expires or clears. Keep process identity, status and action targeting tied to the native terminal. A renderer snapshot includes local presentation separately from core data.

Use `TerminalInfo.parent` as the core-provided parent address and `template` as an optional label.
To support [per-pane right clicks](AUTOMATION.md#pane-right-clicks), provide a synchronous `Component.paneInput(target, rightClick)` on the returned Layout component. Return true if the setting was applied. Plug checks the placement and passes `plug`, `pane` or `default`. Check `api.terminalMouseTracking(address)` at press time. For a child gesture, leave mouse encoding and release to the terminal surface. For a Layout menu, stop the press during capture. Prevent the matching browser context menu even if the release lands elsewhere.

For a temporary preview of a live unplaced terminal, render `TerminalPane` with `transient` set to
true. The kernel releases the viewer on unmount unless a placement takes over in the same render.
Leave this flag off on normal panes. Use the core identity and creation time to recheck delayed actions.

### Desktop Layouts

Keep `layouts/desk.js` as the entry and put its helpers and assets in `layouts/desk/`. Import `./desk/lib/label.js` normally. A save anywhere in that tree versions the whole graph. Side effects belong in React effects with cleanup so failed imports leave the working Layout intact.

- Await `api.assetUrl(new URL('./desk/icon.svg', import.meta.url), controller.signal)` for an image, font or sound. Abort the controller on cleanup to stop fetches and revoke object URLs. Pause audio and remove registered FontFace objects. See the [Layout walkthrough](authoring/docs/layout-api.md).
- Call `api.useLayoutAppearance({ theme: 'graphite-aqua', fontFamily: 'DeskMono', fontSize: 22.857, background: '#102237', foreground: '#bae9f5', cursor: '#ffba50', backgroundOpacity: 0 })` once in the root component. All fields are optional. Load and register custom fonts first. Opacity ranges from 0 to 1 and affects default cells. Explicit user theme and font settings win independently. Switching away releases the suggestion.
- Set `terminalBackground` in a Theme or `api.useLayoutAppearance`. Use `{ kind: 'gradient', from: '#7256db', to: '#157a88', opacity: 0.05 }`, `{ kind: 'image', path: '/absolute/local/wallpaper.png', fit: 'cover', opacity: 0.05 }` or `{ kind: 'plain' }`. Fit accepts `app` (default for new images), `span`, `cover`, `contain`, `stretch` or `tile`. Wrap a positioned split tree in `api.TerminalBackgroundGroup` for one `span` image. Wrap the surrounding shell in another group with `scope="app"` for one app-wide image. Keep intermediate surfaces transparent when the shared backdrop is present. Ungrouped terminals use Cover for either shared mode. Artwork opacity ranges from 0 to 1. Images must be PNG or JPEG up to 32 MiB. [Appearance settings](authoring/docs/theme-api.md) override these defaults.
- When `settings.followTerminalBackground` is enabled, the active image or gradient supplies colors and the selected Theme provides fallback colors. Layouts can call `api.previewTerminalBackgrounds(backgrounds)` with `{ all: background }` for the whole client and clear it with `undefined` on cleanup.
- Register `api.useLayoutCommand('desktop', toggle, 'ctrl-shift-f9')`. Rebind with `{"layout:desk":{"ctrl-shift-f8":"desktop"}}` in keys.json. Set a chord to an empty string to suppress it. Terminal and global bindings take precedence. Editors and focused descendants of `data-plug-keys-local` keep their own keys.
- Unmount hidden Panes and keep hidden IDs by `tabKey`. Observe `api.useKernelState().paneFocusRequest` for explicit navigation, including repeated selection. Use `api.focusTerminalAddress(address)` for attention. Pass `renderStatus({kind, message, exitCode})` to TerminalPane for error, missing or finished UI. Return null for the built-in presentation.

For a custom Settings page, read `api.notificationSound(event)` for `done`, `blocked`, `error` or `exit`, list `api.notificationSounds`, preview a choice with `api.previewNotificationSound(name)` and persist it with `api.setSettings({ sounds: { events: { [event]: name } } })`. System plays the system beep without posting a notification.

Use `api.notificationDisplays()` to list connected displays and `api.testNotification()` for a sample desktop card. Read `settings.notifications` for delivery preferences. A partial write such as `api.setSettings({ notifications: { events: { done: { desktop: false } } } })` preserves the in-app switch and other events. Plugin event keys come from `api.getPluginNotifications()`. Display preferences do not filter the plugin subscription stream.

## Plugin mods

In the default Layout, the first line of `description` is the summary in the Plugins list. Use additional paragraphs for details, separated by `\n` in JSON. The info icon opens the full text even while the plugin is disabled. An enabled plugin can add a `plugin.info` panel for read-only details such as live status. For explicit navigation to an existing pane, recheck the target, then call the optional `placement.dismiss()` to leave Settings before focusing it. Keep the information usable in Layouts that omit this callback. Reserve `settings` fields and the `settings.plugin` panel for editable controls. The settings header offers the same information popup.

Start from `packages/mod-template/`. Plug offers [optional storage](#plugin-data-and-credentials)
for settings, data and credentials. A plugin is a folder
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

An explicit `id` must be a nonblank string. Omit it to use the directory name.
An invalid ID keeps an already running plugin under its previous identity and appears in Diagnostics.

`main.js` default-exports an object with any of `activate`, `start`, `title`, `description`,
`commands`, `palette`, `panels`, `menus` and `settings`.

- `commands`: `{ [commandId]: { title, run(ctx) } }`. A command can set `enabledBySetting` to a plugin boolean setting key. It is available from the palette, menus, shortcuts and automation when that setting is true. Dynamic menu providers can read the same setting with `ctx.getSetting`. `run` receives the plugin context plus any
  palette args in `ctx.args`, including primitive values. Menu commands also receive
  `ctx.placement`. To bind a key to a plugin command, use
  `plugin:<encoded-owner>:<encoded-command>` in `keys.json`. For example, `plugin:my%2Fplugin:refresh`
  targets `refresh` in `my/plugin`.
- `palette`: palette entries (`title`, `command`, optional `args`, `words`) or equivalent entries in
  `mod.json`.
- `panels`: `{ contributionId: { slot, title, render(ctx, placement) } }`. The key doubles as
  the slot when `slot` is omitted. Use `ctx.React` and `ctx.html` for the host React instance.
  Panels render inside an error boundary.
- `menus`: `[{ target: 'pane' | 'tab', title, command, args? }]`. The default Layout opens these
  context menus from pane headers and tab chrome. Commands are resolved within the contributor.
- `settings`: fields `{ key, label, type: string|number|boolean|select|textarea, default, options?, group?, description? }`.
  The default Layout groups fields by group and shows the description below the label.
  Values are stored in `settings.json` under `pluginSettings[<id>]`; the default layout renders
  them on the plugin’s page in Settings → Plugins, opened by its gear. Use a panel in the
  `settings.plugin` slot for a custom editor that owns validation and persistence. It can use the same
  `ctx.getSetting` and `ctx.setSetting` methods as declarative fields. Reads resolve the stored field, explicit fallback,
  or declaration default in that order. Defaults are available during activation.

Plugin `ctx` provides: `{ pluginId, api, React, html, secrets, storage: { get(key?), set(value, key?) }, getSetting(key,
fallback), setSetting(key, value), notifications, notify(title, body?, tone?) }`. See
[the SDK](packages/plug-sdk/src/index.ts) for the typed interface.

### Plugin notifications

Declare each event once with a stable ID and a user-facing label. The default Layout lists
active events under Settings → Notifications with the plugin name, sound selector and Preview.
Each plugin has its own saved choices. The initial sound is Chime unless a legacy shared
choice applies. Use a regular boolean plugin setting if users should be able to turn off
the event itself. Silent mutes the sound and still delivers the notification.

```js
export default {
  title: 'Review',
  notifications: [{ id: 'ready', label: 'Review ready' }],
  activate(ctx) {
    return ctx.notifications.subscribe(note => {
      if (note.source === 'terminal' && note.event === 'done') {
        console.log('Agent finished', note.terminalAddress);
      }
    });
  },
  commands: {
    'review.ready': {
      title: 'Announce review',
      async run(ctx) {
        await ctx.notifications.send({
          event: 'ready', title: 'Review ready', body: 'Open the results',
          tone: 'success', terminalAddress: ctx.api.getActiveAddress() ?? undefined,
        });
      },
    },
  },
};
```

Sending an undeclared event rejects. Plug shows a themed toast in the app or,
when unfocused or minimized, on the desktop with the selected sound. The optional
`terminalAddress` makes clicks follow a live terminal across pane moves. Supply
`terminalCreatedMs` from the original snapshot for delayed work. Otherwise Plug
uses the terminal present at delivery. Plug records the core and peer IDs in
`terminalOrigin` and checks them again before focusing. A disconnected machine,
unavailable layout, closed terminal or reused address prevents focus. The visual `tone`
is one of `info`, `success`, `warning` or `error`.

Subscribers receive new deliveries from terminals (`done`, `blocked`, `error`, `exit`),
plugins (`pluginId` and local `event`) and automation (`show`). Filter by source
before sending a follow-up because subscriptions include your own events. Call the
returned function to unsubscribe early. Unload also removes listeners. The original
`ctx.notify(title, body?, tone?)` remains a local toast outside this stream.
Custom Layouts can pass each `api.getPluginNotifications()` entry's `key` to
`api.notificationSound(key)` and use it under `sounds.events`.

### Advertised automation commands

Give a plugin command an `automation` descriptor to expose it to `plug command list` and `plug command invoke`. Declare its description, effects, target (`space`, `tab`, `pane` or `null`), input and output schemas. The broker validates arguments and the JSON result. Use the command's `ctx.args` and resolved `ctx.placement`, and observe `ctx.signal` when awaiting work. A command can retire during reload. See the [template command](packages/mod-template/main.js) for a complete example and the [CLI guide](AUTOMATION.md) for invocation.

### Optional plugins

Set `"enabledByDefault": false` in mod.json to require an explicit opt-in even on existing profiles.
Layouts use `api.isPluginDisabled(id)` for effective state and `api.toggleMod('plugin', id)` to change it.
Keep individual feature switches in plugin settings. Stop feature timers and subscriptions when a switch
turns off and retire the whole suite on unload. See [Jira](packages/default-bundle/mods/jira/main.js).

### Hosted views

| Default slot | Placement |
|---|---|
| `space.inline` | Beside each Space name, with a badge helper and custom rendering |
| `sidebar.extra` / `status.right` | Sidebar and status row |
| `agents.header` | Compact, shrinkable indicators between the Agents label and its sort or filter control in Default. The collapsed sidebar unmounts them. |
| `workspace.bottom` | Collapsible region below the workspace |
| `workspace.right` | Top-right button opening a resizable dock beside the active terminal |
| `workspace.tab` | Top-right button opening a full-workspace local view |
| `workspace.overlay` | Dialog opened by `ctx.views.openOverlay(contributionId)` and closed by Escape or `ctx.views.closeOverlay()` |
| `settings.plugin` | Editable plugin preferences |
| `plugin.info` | Additional information below the plugin description |
| `terminal.decoration` | Pointer-transparent layer next to each terminal; placement carries the address and pane ID |
| `agent.activity` | One display-only provider per contribution. Render a component that publishes observations in an effect and returns no UI. |

CLI open and focus target `data-plug-pane-focus` in a mounted tab or dock, falling back to the panel container and preserving focus inside. Toolbar clicks and `ctx.views.openWorkspace` reveal a tool without this guarantee. Focus an editor explicitly on user request. Avoid stealing focus on passive restore.

To support both `ctx.views.openWorkspace` and [plugin pane automation](AUTOMATION.md#plugin-panes), a Layout can expose `Component.workspacePane` while mounted. Provide synchronous `open(view, placement)` and `close()` methods and publish `current` after each render. An open panel supplies `{ view, paneId, placement, element }` with a unique ID per opening and a focusable container. Keep the ID when expanding a dock. If offering detachable panels, implement `isDetached(view)` so main-window automation can refuse a detached target before changing visibility or focus. Clear `current` on dismissal and remove the provider on unmount. Plug checks the declared slot and requested item before opening.

Set `searchIcon` on a `workspace.right` panel to request a button beside Settings. The default Layout shows each recognized icon in the Search bar (for example `file` and `clock`). Tools with missing or unknown icons stay in the toolbar. Give each tool a distinct title for keyboard and screen reader users.

Use the [detached view helpers](#detached-views) for native windows with Plug's live theme and title bar. Render into `child.document.body` as usual. Use the available body height for full-height panels and set `child.document.title` to update the caption.

A plugin command can call `ctx.views.openWorkspace(contributionId, itemId?)` to reveal its own right panel. It returns false if the Layout lacks the slot or workspace provider, an overlay is open, the item is missing, or the caller is inactive. The default Layout provides `placement.dock.setDetached`. Pass a focus callback to retain the mounted panel while its UI renders in a child window. To let the launcher toggle a detached window, pass `setDetached(focus, true, { visible, toggle })` whenever visibility changes. Pass null to dock again, or null and false when disposing the detached view. The plugin decides when to restore the dock.

A `workspace.right` panel can supply a pure synchronous `items(ctx)` function returning
`{id, title, detail?}` entries for separate buttons. Use stable IDs unique within the panel. Keep the list in memory. After an asynchronous change, call `ctx.views.refreshItems()` to invalidate the Layout's view list. Calls queued together for this Plugin are batched. The Layout reads the latest items on render. Avoid side effects and refresh calls inside `items` or render. A storage write alone does not trigger a render. Default preserves the selected item through renames and reordering and releases removed items. Layout authors can subscribe with `api.useKernelState()` and re-read views when `pluginRevision` changes.
During render, `placement.itemId` identifies the selected entry. Omit `items` for a single tool.
The default Layout supplies `placement.dock` with `expanded`, `expand(boolean)` and `close()`.

**Side dock design.** Offer **Detach** and **Dock** for every side dock plugin when supported. Offer **Expand** and **Restore** only when extra workspace helps the task, such as comparing files side by side. Skip them for compact forms and lists. Use `PanelToolbar` and `PanelButton` from `panelControls(React)` for the complete Files & Git treatment. Keep the shared spacing, transparent backgrounds and interaction states. The default header includes Expand at wide sizes. For a compact tool like Scheduler, set `unframed: true` and supply your own header with Detach and Close. Keep a way to dock the detached window. See [shared controls](#shared-bundled-ui).

Remember where the user left each panel. Save visibility separately from docked or detached mode, load both in `activate` and use `restoreOnStartup`. Hidden or closed panels stay closed. `ctx.useDetachedWindow` restores normal position and size automatically. Use a stable `placementKey` per distinct window within a plugin. Test moving, resizing, docking, closing and restarting, including after removing a monitor.
Set `keepMounted: true` on a `workspace.right` contribution to retain its session in the default Layout after first use. Check `placement.dock.hidden` to pause background work while the dock is hidden. A detached window may still be visible. Release resources on unmount.

An unframed panel can call `placement.dock.header(extraControls)` to include the standard
header with its own controls. Switching tools or closing the dock unmounts ordinary panels. Default retains opted-in panels until removal, Layout change or reload.

In `agent.activity`, call `placement.publishAgentActivity?.(rows)` with [AgentActivityObservation](packages/plug-sdk/src/index.ts) records. Call the returned cleanup before replacing the batch and on unmount. Stop sampling on abort. The default Layout matches each observation to a live core, peer, terminal, creation time and process. Set `foregroundPid` to the core-reported leader PID or `null` when absent to invalidate a hint when the foreground changes. The first matching observation supplies idle, working or blocked status until the terminal reports its own status. The Layout never writes these hints to the shared world or uses them for input or recovery.

Run background checks in plugin activation so Layout changes cannot stop them or start duplicate timers. Harness Support shares the latest observations with each mounted panel and stops sampling on plugin retirement.

A provider can call `ctx.notifications.observeActivity(row, attention)` on changed observations with an explicit foreground PID or null. Pass false on initial sampling, then true only for a visible blocker. Plug checks the live process identity and uses the existing blocked event for a background transition. A provider should keep ordinary custom events on `ctx.notifications.send`. Include `terminalCreatedMs` alongside `terminalAddress` to prevent a stale click from selecting an unrelated terminal.

`ctx.views.slots()` lists what the active Layout advertises. Use a different slot or offer a
command when a Layout lacks a region. The Layout owns tab selection, region sizing, docking
and dialog presentation. Plugin views do not change the shared terminal document. Cell-anchored
geometry is a separate contract.

### Interactive HTML previews

Mount `ctx.views.html.Preview` in a plugin view with a stable `documentId`, an `html` string and an optional accessible `title`. Prepare relative assets in the owning plugin. The component renders a sandboxed document with inline JavaScript and styles, data images and data fonts. It blocks ordinary network loads and exposes no host API to the document. Changing the HTML replaces the frame and attempts to restore vertical scroll for the same document.

Use `ctx.views.html.observe` to extend existing and future previews. The callback runs once per loaded document. Filter by owner and treat the document ID as opaque. This example reads selections from Files & Git.

```js
const stop = ctx.views.html.observe(view => {
  if (view.owner !== 'files-git') return;
  view.listen(message => {
    if (typeof message?.selection === 'string') {
      console.log(view.documentId, message.selection);
    }
  });
  view.attach(`
    document.addEventListener('mouseup', () => {
      send({ selection: getSelection().toString().slice(0, 2000) });
    }, { signal });
  `);
});
```

An attached script runs inside the page with `send(value)`, `onMessage(callback)` and an abort `signal`. Register cleanup for any overlays. Both `attach` and `listen` return removal functions. Calling `stop()` or unloading the plugin detaches all its subscriptions. The host-side `view.signal` also aborts on replacement or close.

Use `view.send(value)` for public display data. All scripts in the frame can observe the resulting `plug-message` event through `event.detail`. The page can call `window.plugPreview.send(value)` after `plug-ready`. Incoming values must serialize as JSON within 65,536 characters. Validate every message as untrusted page input. Keep credentials, host operations and authorization decisions outside the frame.

### Temporary layout previews

Call `ctx.views.previewLayout(create, theme?)` from a running plugin. The factory receives the Layout API and a close function and returns a React component. Include an exit control that calls close. Optional theme tokens are validated and applied to the preview. Only one preview can run in a window. Closing, unloading the owner, selecting another Layout or a render error ends it. The saved Layout remains installed and selected. Preview runs trusted code against the real workspace. It does not roll back actions taken in the preview.

### Pane headers

The default Layout exposes `pane.header` after the directory label. Placement includes the pane ID, machine, address, cwd when known, Space and Tab keys and active state. Keep content compact, allow shrinking and preserve dragging. The Layout owns the directory and header controls.

### Space row contributions

The default Layout also supplies `spaceLabel` and the connected Space's `terminals` in Tab and Pane order. For a passive label just before the badges, set `data-plug-end` and use an automatic left margin. Give passive text pointer-events none so clicks still select the Space.

Use `space.inline` for one or more independent panels per row. A compatible Layout calls
`api.renderPluginPanels('space.inline', placement)` with a stable `placementId`, `spaceKey`,
`machine`, `space`, `active` and a `badge` function. Treat the Space snapshot as read-only.
The default Layout keeps clicks, double clicks and pointer presses inside the contribution
from selecting, renaming or dragging the row. Supply keyboard-accessible controls.

```js
export default {
  panels: {
    count: {
      slot: 'space.inline',
      render(ctx, { space, badge }) {
        return space.tabs.length > 1
          ? badge({ label: String(space.tabs.length), tooltip: 'Tabs', tone: 'accent' })
          : null;
      },
    },
    custom: {
      slot: 'space.inline',
      render(ctx, { space }) {
        return ctx.React.createElement('button', {
          type: 'button', onClick: () => ctx.notify(space.name, space.folder),
        }, 'Info');
      },
    },
  },
};
```

The default Layout aligns badges to the right of the row. Badge tones are `accent`, `working`, `warning` and `done`. Supply `onClick` for a button.
Use `ctx.host.openExternal(url)` for HTTPS links in the system browser.
Keep network and Git work outside render. Subscribe to cached results with
`ctx.React.useSyncExternalStore`. Layouts without this slot mount no row views.
Check `ctx.views.slots()` when explaining missing UI in settings.

### Space menu actions

For a static action use `menus` with target `space`. For conditional actions export
`provideMenu(ctx, target, placement, signal)` on the default plugin object. Return an
array of { title, run } entries or a promise. A title without a callback is disabled.
Check the target and slots before querying. Use placement.machine and placement.spaceKey
to find the clicked Space in ctx.api.listSpaces(). Each entry includes its terminals in
Tab and Pane order. Pass the discovery signal to ctx.api.invokeCommand(id, args, signal)
for your own advertised command. A dynamic menu item can provide an `items` array to open a submenu. Each leaf can supply its own `run` callback. The signal ends with the menu, so subsequent actions
use their own lifetime. Recheck the Space before acting.

Use ctx.views.openOverlay(id) for a workspace.overlay panel. Set unframed to true
when the plugin supplies its own dialog, focus target, dismissal and accessible label.
Mark one focusable destination with `data-plug-overlay-focus` inside `.plug-overlay`.
The default Layout supplies this for framed dialogs. [Plugin pane focus](AUTOMATION.md#plugin-panes)
preserves focus inside the overlay and returns unavailable if it cannot focus a target.
Plug dismisses an overlay on an unhandled Escape. Call
`event.preventDefault()` when dismissing a nested picker or clearing an editor
selection. Leave composition keys, native modal dialogs and automatic popovers to the browser.
A plugin can outlive many openings of a panel. Before acting on a delayed reply,
check that the same panel is still mounted and owns the request.

The [worktree example](packages/default-bundle/mods/files-git/worktrees/menu.js) uses
ctx.api.userHome(), ctx.api.appHome(), selectSpace(key) and spaceNew({ machine, folder }).

Use `ctx.api.locatePane(address)` to resolve a placed terminal. It returns null for an
unplaced terminal. Pass the returned Space key, Tab ID and Pane ID to
`ctx.api.focusPane(spaceKey, tabId, paneId)` or `ctx.api.toggleZoom(spaceKey, tabId, paneId)`.
For an unplaced live terminal, render `ctx.api.TerminalPreview` with an `address` prop
inside a sized, positioned container. Unmounting releases the viewer and leaves the
terminal running. Check the live terminal identity again before offering actions.

A bundled provider may bind a named offline contract through automation.method and
optionally select an output field with automation.resultKey. Duplicate bindings are unavailable.

### Plugin services

`ctx.packageDir` is the absolute directory for a loaded plugin's packaged assets and executables. Check for an absent path in synthetic contexts. Use the plugin host for process lifetime and streams. The [Scheduler](AUTOMATION.md#scheduler-cli) runs its short-lived controller this way. Its installed worker has a separate OS-managed lifetime.

Use `activate(ctx)` to prepare and validate a candidate while the previous instance remains live.
Use `start(ctx)` for exclusive timers, watchers or workers. Either hook may return a cleanup
function. Register `ctx.onCleanup(fn)` before awaiting work that can fail. Cleanup may be async
and can await active jobs. The signal aborts first. Persist state before retirement and check
`ctx.signal` before applying delayed results. Managed writes already accepted finish at their
owner. New calls from retired instances are rejected. Write integration jobs to tolerate retries.
Set `cleanupTimeoutMs` on the module to change its five-second cleanup deadline.
Failed or timed-out cleanup blocks takeover. After a failed `start`, Plug verifies cleanup
and attempts one restart of the previous working revision. Set `rollbackOnStartFailure: false`
to opt out. A failed rollback leaves the service stopped and available for manual retry.

```js
export default {
  start(ctx) {
    let timer;
    let job;
    const schedule = () => {
      timer = setTimeout(() => {
        job = inspect().finally(() => {
          if (!ctx.signal.aborted) schedule();
        });
      }, 60_000);
    };
    async function inspect() {
      const path = ctx.getSetting('planPath');
      if (!path) return;
      try {
        const text = await ctx.host.readText(path);
        if (!ctx.signal.aborted && text.includes('REVIEW')) ctx.notify('Review requested', path);
      } catch (error) {
        if (!ctx.signal.aborted) ctx.notify('Plan read failed', String(error), 'error');
      }
    }
    ctx.onCleanup(async () => {
      clearTimeout(timer);
      await job;
    });
    schedule();
  },
  settings: [{ key: 'planPath', label: 'Local plan path', type: 'string' }],
};
```

- `await ctx.host.pickDirectory('project-folder')` opens a native folder picker and returns the local path or `null` on cancellation. For a detached view, pass its window as the second argument, as in `ctx.host.pickDirectory('project-folder', child)`. The dialog belongs to that window. If the owner closes, the request returns `null`. Use a stable purpose string per control so each remembers its own folder across sessions and windows. Omitting it uses the plugin's default history. If the previous folder is missing or its availability check exceeds 1.5 seconds, the dialog starts at home. Only confirming another selection replaces the remembered path.
- `ctx.api.appHome()` returns the active Plug profile directory when available. Use it for profile-specific files.
- `ctx.api.isIsolated()` returns true in isolated profiles. Skip background network checks there.
- `await ctx.host.readTextIfExists(path)` returns UTF-8 text or `null` for a missing file. Other read errors reject the call.
- `ctx.host.readText(path)` and `writeText(path, text)` use UTF-8 on the Plug host. Use absolute
  paths. Writes create or replace file contents. A remote Space does not change the host.
- `await ctx.host.request({url, headers: {Authorization: 'Bearer ' + token}})` returns
  `{status, headers, body}`. Check the status before parsing JSON. Optional `method` and string
  `body` support updates. Set `redirect: 'error'` to reject redirects. HTTP(S) runs outside browser CORS rules.
  Optional `timeoutMs` covers the response through the final body read (1 to 2147483647 ms, default 60000).
  Pass `signal: ctx.signal` from a command or a dedicated AbortController's signal from a panel.
  Aborting rejects the request with the signal's reason and stops the host fetch. A pre-aborted signal skips the request.
  A timeout rejects with a timed-out error. Other requests continue. Plugin retirement cancels them all.
  Cancellation cannot undo writes already accepted by a server.
- `await ctx.host.run('git', ['diff'], folder)` returns `{code, stdout, stderr}` at exit. Use `@plug/cli` as the executable name to run the CLI bundled with this desktop.
- For local JavaScript helpers, use `ctx.host.run('@plug/node', ['-e', script], undefined, 5000)` or `ctx.host.spawn('@plug/node', ['-e', script])` for streams. Both use the desktop's embedded Node.js runtime. A literal `node` still selects the system executable. Remote commands use the remote machine's tools.
  An optional fourth argument is a positive integer timeout in milliseconds. Expiry
  terminates the direct child and rejects the call. Omit it for no deadline.
  Arguments are literal. No shell or interactive stdin. Launch errors reject. File reads,
  HTTP responses and each process output stream are limited to 8 MiB. Unloading aborts
  outstanding calls and requests termination of the direct child. Descendants may survive.
- `await ctx.host.spawn(file, argv, {cwd})` starts a shell-free child. Consume the single
  `child.output` async iterable to receive ordered `{stream, bytes}` events. Read concurrently
  with writes so output backpressure cannot hold up the child. Await each `child.write(bytes)`
  before the next one. `child.end()` closes stdin, `child.cancel()` terminates the direct child,
  and `child.completed` resolves with `{code, signal}` after process and stdio closure. A slow reader
  pauses the streams. A write accepts up to 256 KiB; send larger input in chunks. Use a streaming
  `TextDecoder` per stream when converting bytes to text. Unload and renderer teardown cancel children.
- `ctx.api.getState().world` supplies terminal status. Return the unsubscribe function from
  `ctx.api.bridge.onWorld(callback)` for a service that watches changes. After confirming
  the target address, use `ctx.api.bridge.sendInput(address, new TextEncoder().encode(text))`
  to send annotations to an attached terminal. For insertion without submission, check
  `ctx.api.bridge.acceptsBracketedPaste(address)` before wrapping sanitized text in bracketed paste
  markers. Otherwise escape line breaks and remove control characters. Never append Enter.
  `ctx.api.bridge.writeClipboardText(text)` writes through the app clipboard and returns an ok flag.
- Services run while Plug is open. Timers may be throttled. Persist due times in `ctx.storage`
  and handle missed runs and duplicate attempts in the mod.

### Terminal reads

Use the full address returned by the active context or terminal list.
`ctx.terminal.selection(address)` returns selection text with `owns`, `pending` and `available`
flags for an initialized mounted surface. `ctx.terminal.read(address, {area, start, count})`
reads `screen` (live grid), `retained` (local history followed by the live grid), or `viewport`
(rows at the current scroll offset). Offsets are zero-based within the selected area. The
default reads the last available rows, capped at 256 rows and 256 Ki UTF-16 code units.
Results include address, emulator instance ID, buffer kind, total rows, history rows and
truncation. Rows are physical and carry `wrapsToNext`. History can be evicted between calls;
alternate screens have no history of their own. A missing surface or unavailable viewport
returns `status: 'unavailable'` with a reason.

For output-driven UI, subscribe before reading the initial snapshot.

```js
const stop = ctx.terminal.onOutput(address, event => {
  const snapshot = ctx.terminal.read(event.address, { count: 10 });
  if (snapshot.status === 'ready' && snapshot.instanceId === event.instanceId) show(snapshot.rows);
});
ctx.onCleanup(stop);
```

This follows one address without attaching a new stream. Output is coalesced over short windows after
successful writes, including replay. Events carry only the address and surface instance ID. Recheck
identity when the same address gets a new surface. Scrolling and selection alone do not trigger events.
To follow focus, unsubscribe when the address changes and subscribe to the next one.
Use a React effect cleanup for mounted consumers. Plugin retirement stops subscriptions automatically.

### Plugin data and credentials

Plugins may manage their own storage or use Plug's built-in services. Keep the plugin ID
stable across updates. For example, a plugin can save a preference and a progress marker.

```js
const interval = ctx.getSetting('minutes', 15);
await ctx.setSetting('minutes', interval);
const state = await ctx.storage.get();
await ctx.storage.set({ ...state, lastCheck: Date.now() });
```

Setting writes update one field. `ctx.onSettingsChange(keys => { … })` returns an unsubscribe function.
It reports changed stored keys for this Plugin after successful writes from the Layout or Plugin, including
removals. Read initial values and resolve defaults with `ctx.getSetting`. Ignore keys that do not affect your work.
There is no initial event. Repeating an unchanged value, writing storage or saving a secret does not count.
As with terminal output, callbacks run asynchronously. Stopping a subscription suppresses queued delivery.
Check for cancellation after awaits in callbacks that already started.

A storage write without a key replaces the entire JSON document.
Both are readable on disk. Keep passwords, API tokens and other credentials out of
these stores, logs and archives. If encryption is unavailable, report the error
and avoid saving a plaintext fallback.

`await ctx.storage.set(value, key)` and `await ctx.storage.get(key)` use a separate JSON file per plugin and nonempty string key in `data/plugin-entries-v1/`. This lets caches and user edits persist independently. A missing entry returns `undefined`.

Without a key, `ctx.storage` stores JSON values in `data/plugins-v1/` by exact plugin ID. Earlier
`data/<plugin>.json` files are preserved. Settings → About shows candidate owners if a
legacy filename matches an installed plugin. After identifying the actual owner, close
Plug. This legacy migration requires a matching source checkout. From its `app/` run
`node scripts/recover-plugin-data.mjs "<absolute app home>" "<plugin ID>" "<legacy filename>"`.
The recovery command keeps the original and refuses to replace different current data.

Use `await ctx.secrets.set(name, token)` for credentials and
`await ctx.secrets.get(name)` when constructing an authenticated request. `has(name)`
checks whether an entry exists, and `delete(name)` verifies and removes it. A missing
credential returns undefined; provider and ciphertext errors reject. Plug uses Electron
OS-backed encryption on Windows and macOS. Linux requires a supported system keyring. Presence alone does not establish decryptability. The ciphertext directory `secrets-v1/` is
app-local; carry only code and assets in package archives.

### Restoring view state across restarts

Give persistent views a stable contribution ID and a [keyed entry](#plugin-data-and-credentials)
for placement. Save whether the user left the view open, its last docked or detached mode,
and any dimensions the plugin owns. Load and validate those values in `activate`. Older
records may lack fields, so supply defaults while preserving valid saved values. Write
when the user opens, closes, hides, docks, or detaches the view. Keep writes to the same
entry under one owner, and keep cleanup focused on releasing resources so a shutdown or
reload preserves the user's last choice.

For a `workspace.right` panel, provide a synchronous `restoreOnStartup(ctx, itemId?)`
callback that returns true when the loaded state calls for reopening. The default Layout
honors the first request once, before a workspace tool has been chosen. A custom Layout
can honor the same boolean on its `getPluginViews('workspace.right')` results. Open in the
dock first and let the mounted panel restore detachment through `placement.dock.setDetached`
and `ctx.useDetachedWindow`. Keep the dock usable if the Layout or window host cannot
detach. Keep the saved mode when the user closes the panel so the next manual open uses it.

Test real restarts with the view open in each supported mode, hidden, and explicitly
closed. Also test an older profile, a failed pop-out, and a disabled plugin. The bundled
[Files & Git placement code](packages/default-bundle/mods/files-git/panel-placement.js)
and [window code](packages/default-bundle/mods/files-git/panel-window.js) show the storage and window lifecycle.

### Package dependencies

The [starter](packages/mod-template/) imports a relative helper from its entry. A change
to a watched package file reloads that package as one module graph. Saving identical
content keeps the current generation. Publish browser ESM with
`main.js` at the package root and keep emitted chunks and assets within the package. Bundle
npm dependencies during authoring with your browser bundler, resolve asset URLs against
`import.meta.url`, and put runtime React calls through `ctx.React`. Use `@plug/sdk` as a
type-only import. Zip the built directory with `mod.json` and its runtime files. The loader
does not install packages or resolve bare npm imports.

Keep plugins independently installable. Bundle shared source at build time. For a live
provider, use an advertised command or a documented contribution slot. Treat private
storage, implementation files and DOM structure as internal. A missing provider or
slot should leave the rest of the Layout usable. Release subscriptions on unload and
ignore late results from a retired provider. Treat a renamed slot or a changed public
payload as a compatibility change and test existing consumers before shipping.

For example, with esbuild available in the authoring project, run
`esbuild src/main.ts --bundle --platform=browser --format=esm --splitting --outdir=dist --entry-names=main`.
Copy `mod.json` and unbundled static assets into `dist/`, then install the contents as one mod
folder. Change the starter's `greeting.js` to check live updates before adding a bundler.

### Bundled plugin development

Bundled plugins are maintained in the Plug source repository. Maintainers can change the kernel, SDK and Layouts alongside the plugin. User plugins target the API their installed version of Plug provides. Both kinds of plugin use the same public runtime contracts.

1. Identify the capability the feature needs. Check the SDK, host services, shared UI library and Layout slots for an existing fit.
2. When a missing capability would give plugins a useful, reusable operation, add it to the public API in the same change and use it in the bundled plugin. Keep shared mechanisms in the host or Layout and feature policy in the plugin. Avoid private imports and plugin ID checks.
3. Update the SDK or Layout contract, authoring guide and relevant tests. Verify the bundled workflow and exercise the new capability from a user plugin. Check failure and cleanup. For runtime dependencies, test the packaged app on a machine or PATH without development tools.

For example, [Agent Usage](#hosted-views) uses the [embedded runtime](#plugin-services) for local reads. Any plugin can run a JavaScript helper. Only Agent Usage knows how to interpret provider limits.

### Shared bundled UI

For custom file and folder browsers, use `isPickerBase` and `listPickerBase` from [drives.js](bundled-ui/drives.js) through the generated bundle. Supply the target working directory, command runner and root listing callback.

Plug ships the [bundled-ui](bundled-ui/) source beside this guide. Bundled Layouts and plugins use this library for new and changed controls. User mods can opt in. Look for an existing component or interaction in the library and the bundled consumers first. If a feature already does it better, extract the reusable part here and update the equivalent callers. Keep feature commands, data and specialized visuals with their owner.

**Bundled mod design baseline.** Use Files & Git as the visual reference for equivalent panel controls. Reuse the complete shared component, including spacing, theme colors, hover, keyboard focus, selection, disabled states and tooltips. If a pattern only exists inside a plugin, extract it into the library and migrate both consumers. Check the rendered result beside Files & Git in a narrow dock and a detached window, with plain and image themes. Include a regression check for the visible behavior.

For panel headers include `formCss` and import `panelControls` from the package’s generated UI module. Use only the actions the panel supports. The toolbar keeps 26 px square targets in a 34 px row with 4 px gaps and 8 px side padding. Leave the row borderless and the buttons transparent at rest. Close uses the danger hover style. Use ordinary raised buttons for separate form actions.

```js
const { PanelToolbar, PanelButton } = panelControls(ctx.React);
const h = ctx.React.createElement;
return h(PanelToolbar, null,
  h('strong', { style: { flex: 1 } }, 'Tasks'),
  h(PanelButton, { action: 'refresh', onClick: refresh }),
  h(PanelButton, { action: 'detach', onClick: detach }),
  h(PanelButton, { action: 'close', onClick: close }));
```

In a bundled package, add the required exports to `scripts/build-bundled-ui.mjs` and import the local `generated/bundled-ui.js` at runtime. Exercise the consumer with other plugins disabled and with a Layout that supplies no control styles. Include keyboard, theme, reload and narrow-width checks. A plugin with no controls needs no UI entry.

For your own mod, copy the modules you need into your package or bundle named imports from them during authoring. They have no kernel imports. Use the host's React instance and keep the emitted files under your own plugin or Layout. For example, copy [forms.js](bundled-ui/forms.js) into `mods/tasks/ui/` and use this panel in `main.js`.

```js
import { forms, formCss } from './ui/forms.js';

function Tasks({ ctx, save }) {
  const { React, html } = ctx;
  const { Field, Button } = forms(React);
  const [query, setQuery] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try { await save(query); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return html`<form data-tasks="" onSubmit=${submit}>
    <style>${'@scope ([data-tasks]) {' + formCss + '}'}</style>
    <${Field} aria-label="Task" value=${query} required aria-invalid=${!!error}
      onChange=${e => setQuery(e.target.value)} />
    <${Button} type="submit" variant="primary" pending=${busy}>Save<//>
    ${error && html`<span role="alert" style=${{color:'var(--plug-danger)'}}>${error}</span>`}
  </form>`;
}

export default { panels: { 'settings.plugin': {
  render: ctx => ctx.React.createElement(Tasks, { ctx, save: value => ctx.setSetting('task', value) }),
} } };
```

Mount the scoped style inside each rendered root, including popovers or detached portals. React removes it with the root. Layouts can concatenate the exported CSS into their own stylesheet. Use `--plug-foreground`, `--plug-accent`, `--plug-selected`, `--plug-danger`, `--plug-warning` and `--plug-done` for live colors. For translucent fills use `color-mix(in srgb, var(--plug-danger) 13%, transparent)`. Native `title` uses the host tooltip service. Omit it when tooltips are disabled and keep the accessible name.

| Module | Inputs, behavior and example |
| --- | --- |
| [Forms](bundled-ui/forms.js) | `forms(React)` returns stable native components. Field and Select forward refs, validation, values and events. SettingsRow is a label. For a switch use `h(SettingsRow, null, 'Notify', h('input', { type:'checkbox', checked, onChange }))`, with `h = React.createElement`. For choices use `h(Select, { value, onChange }, options)` with keyed option elements. Buttons default to type button, consume activation keys within lists and accept disabled, pending, aria-pressed and primary, ghost, danger, small or compact variants. Supply an aria-label for icon buttons. The bare variant keeps native button behavior for a custom label. Use `SegmentedControl` with `label`, `value`, `onChange` and `options` containing values and labels for mutually exclusive choices. |
| [Panel controls](bundled-ui/panel-icons.js) | Use `PanelToolbar` and `PanelButton` from `panelControls(React)`. Choose `refresh`, `detach`, `dock`, `expand`, `restore` or `close`. Each action includes its icon, accessible label and tooltip. Override `label` for task-specific wording. Set `tooltip: false` to honor a tooltip preference. Reserve `panelIcon` for standalone artwork. |
| [Layers](bundled-ui/layers.js) | Include layerCss. Get Dialog, Menu, MenuItem and Dropdown from `layers(React)`. Use `h(Dropdown, { label, icon, triggerClass }, items)` for anchored action menus with MenuItem children. It handles placement, selected-item focus, navigation and dismissal. Render `h(Dialog, { ref, onCancel, 'aria-label':'Actions' }, items)`. Call showModal in a layout effect and close on cleanup. For a menu use `h(MenuItem, { type:'button', onClick }, label)` and call `menuKey(event)` on the container for arrows, Home and End. Keep nested Escape local, close the innermost layer and focus its connected trigger. Use the trigger's ownerDocument for listeners and positioning. For caller-controlled menus, mount `ActionMenu` with MenuItem children, `label`, `anchor`, `place(menu, anchor)` returning a cleanup function and `onDismiss`. The caller handles outside presses and selection. Use a trigger element or pointer coordinates for the anchor. |
| [Search](bundled-ui/navigation.js) | Compare and the Layout font chooser use `searchPicker({ items, query, text: row => row.name, index, move, choose, close })`. Render matches with stable keys and spread `picker.option(i)` onto each option. Keep focus on a labelled combobox with aria-controls and aria-activedescendant. Use `onKeyDown: picker.onKeyDown` for composition-aware keyboard handling or pass normalized keys to `picker.key(name)`. Omit query and text for pre-ranked items. Set wrap to false to clamp. Reset the index on input, scroll in move and handle an undefined choice for free text. Use `pickerStyle(theme, { left, top, width })` with a popover surface. |
| [Navigation](bundled-ui/navigation.js) | Keep forms.js alongside navigation.js. Bind `const { Toolbar, Breadcrumb, ScrollStrip } = navigation(React)` once per view and include formCss and navigationCss. Use `h(Toolbar, { label:'File actions' }, buttons)` for a wrapping group with native tab order. `h(Breadcrumb, { path:['src','view'], fallback:'Outline', onClick })` opens a caller-owned navigator. `treeKey(key, { rows, cursor, id, parent, expanded, selectable, move, open })` handles arrows and Enter. Pass functions returning stable IDs, parent IDs and expansion state (undefined for leaves). Use `treeFocus(prefix, cursor)` for container and item attributes. For overflowing buttons, pass a label and active key to ScrollStrip and mark the current button with aria-current. Open receives a row. Move receives an ID and original scroll index, skipping nonselectable rows. |
| [Command palette](bundled-ui/palette.js) | Bind `const Palette = commandPalette(api)` once in a Layout. Include layerCss and paletteCss. Render `h(Palette, { items:api.getPaletteItems(), query, setQuery, text:item => item.title, placeholder:'Search commands' })`. Omit text to provide already ranked items. The Layout supplies the query state. |
| [Resize](bundled-ui/resize.js) | On pointer down call `trackResize(event, active, { move, commit, cancel })` with a stable ref. Run `active.current?.()` on cleanup and when regions change. On a focusable separator set aria-orientation and call `resizeKey(event, delta => step(delta))`. The caller owns bounds and persistence. For a collapsible sidebar include `sidebarCss` and bind `const Sidebar = resizableSidebar(React)` once. Pass `collapsed`, `expandedWidth`, `render(showRail)` and `commit(closed, pixels)`. Preserve the saved width when closed. Set `available` to reserve room for adjacent content. |
| [Optional viewport](bundled-ui/viewport.js) | Supply host-bound TanStack useVirtualizer to `viewport(React, libraries, (fn, key, e) => fn(key, e))`. Bind once. Use `h(VirtualList, { ref, count, height:24, rowKey:i => rows[i].id, build:({start,end}) => rows.slice(start,end).map(renderRow), onItemClick })`. Render fixed-height elements. For a search field use `pickerInput(id, selected, items.length)` and `PickerList` with the same id, label, items, selected index, height, rowKey, render and choose callbacks. An optional selectable predicate skips group headings for pointer selection. Create one `const list = target()` per list and pass `ref: attach(list)`. The ref replays queued `list.focus()` and `list.scroll_to_item(index)` on mount and clears the element on unmount. Include dividerCss and call `split(id, 220, list, detail)` for a draggable, keyboard-resizable list in pixels. For a collapsible list, pass a fifth argument with `rail` (the restore control), `collapsed` and `onCollapse(closed)`. The split stores the expanded width separately. |

Keep feature data and loading, empty and error messages in the caller. Cancel requests and ignore superseded responses on query changes, unmount or plugin shutdown. Use the host React for optional libraries too. Editors, workers and diagram engines stay in their viewer packages.

In a Plug checkout run `npm.cmd --prefix app run build:ui` after editing the library. The build entries in `scripts/build-bundled-ui.mjs` select each consumer's exports and publish changed files atomically. Normal build and development startup include this step. When deriving either bundled Layout, copy the entry file and its matching directory. For example, copy both `layouts/default.js` and `layouts/default/`, rename both to your ID and change every `./default/` import to point to your directory, including the notification page and the generated UI. Test the result with a second Layout and with other plugins disabled.

### External plugins

The [CLI](AUTOMATION.md) can link a trusted, standalone plugin folder outside the Plug profile and bundled packages. It needs a valid `mod.json` and `main.js`. Give it a unique ID. Links use the regular user plugin loader and file watcher. Source changes take effect without copying files. Relative imports and assets must stay inside the folder.

Each profile stores one registration per ID in `plugin-links`. An existing registration, duplicate ID or overlapping linked folder prevents linking. An explicit saved enable preference conflicts with a new `--disabled` registration. Disable before unlinking if you want to keep the plugin off. Unlink by the original ID even if the folder has moved. Safe mode skips external registrations.

### Terminal link handlers

To handle `pane.link.activate`, declare handlers on the plugin module. Give each handler a unique ID, a JavaScript regular expression without the global or sticky flag, and the name of an advertised pane command.

```js
linkHandlers: [
  { id: 'docs', pattern: /^https:[/][/]docs[.]example[.]org[/]/, command: 'openDocs' }
]
```

The command receives `{ url, handlerId }` in `ctx.args` and the originating pane in `ctx.placement`. The command's input schema must accept those fields. Plug tests enabled plugins in ID order and handlers in declaration order. Only the first available match runs. An error ends dispatch. Ctrl-click (Command-click on macOS) still opens the local browser directly.

### Diagnostics and reload

If Chromium cannot fetch a plugin entry, Plug retries that URL once with a fresh query
after 150 ms. Removing or replacing the plugin cancels the pending retry. Errors in
module code or activation still require a corrected package or manual reload.

Use Settings → Plugins → Reload to retry one package, or call `await api.reloadPlugin(id)`
from a Layout. The response reports readiness, failure, disable, removal or supersession.
Settings → About can filter plugin errors by ID or path and load recent lifecycle events.
`logs/plug.log` records bounded lifecycle messages with plugin ID, source, revision, stage
and outcome. A mod may log a short non-sensitive message with `ctx.log(message)`.
Missing assets identify the requested package file when the module loader can attribute it.

### Compact panel defaults

For a compact right dock, copy the complete restorable-panel example including its `ui/` folder. Use `createPanelWindow` with `keepMounted: true` and `unframed: true` for a single toolbar. In Default, a recognized `searchIcon` such as `file` puts the launcher beside Search. Keep a useful title for Layouts that list tools by name. Mark the primary focus target with `data-plug-pane-focus`.

Use [the shared panel helper](bundled-ui/panel-window.js) for a single view. Its `frame` renders a scoped toolbar, native title when detached and a dock-only Close action. Keep independent panels on distinct storage and placement keys. Follow [the plugin checklist](authoring/docs/plugin-api.md#before-shipping-a-new-plugin) for settings, selection, machine-scoped pickers and panel-relative dialogs. A native modal alone centers on the window. Anchor a panel confirmation to the invoking surface, focus Cancel for destructive actions and restore focus when it closes.

### Detached views

Support **Span app** in every new right dock and workspace tab. Put `data-plug-backdrop=""` on the panel root and use `var(--plug-panel-chrome, var(--plug-detached-chrome, var(--plug-chrome)))` for its background. Keep large inner surfaces transparent so the Layout’s single image shows through. Keep forms, menus and dialogs legible. Test plain and image backgrounds while docked, expanded and narrow.

**Design recommendation.** For every plugin that opens in the side dock (`workspace.right`), offer **Detach** to move the panel into its own window and **Dock** to bring it back. Preserve selection, drafts and running work across both moves. Keep the dock usable if the Layout lacks `placement.dock.setDetached` or the window fails to open. See the [panel example](authoring/docs/common-patterns.md#persistent-data-and-panels).

With **Span app → Include detached windows** on, Plug paints the image behind the title bar and your view. For a translucent outer panel, use `background: var(--plug-detached-chrome, var(--plug-chrome))`. Keep any content that needs a solid surface opaque.

Use `ctx.useDetachedWindow({ title, width, height, onNativeClose })` in a React panel. It owns one window per hook. Calling `open()` again reveals and focuses the existing window. Use `setVisible(false)` to hide it and `setVisible(true)` to restore it. The hook reports `visible` as false while hidden or minimized. The hook clears `child` on close and closes the window on unmount. In `onNativeClose`, choose whether to reveal the dock or keep the panel hidden. Calling `close()` yourself skips that callback.

`ctx.useDetachedWindow` uses the key `panel` by default. Set `placementKey` to a stable string for each independent window, or `false` for a temporary one. `ctx.openWindow` opts in with a string key. Plug stores normal bounds per profile, plugin and key in device-independent pixels and fits them to an available display on restore. Supply first-use dimensions. Both APIs still accept `onResize({ width, height })` for content that responds to size changes. See [Restoring view state across restarts](#restoring-view-state-across-restarts) for visibility and docking.

Keep state in the mounted panel and move the content through a portal.

```js
export default {
  panels: {
    'sidebar.extra': {
      render(ctx) {
        const { React, html } = ctx;
        const [draft, setDraft] = React.useState('');
        const { child, open, close } = ctx.useDetachedWindow({ title: 'Review', width: 700, height: 500 });
        const editor = html`<textarea value=${draft} onChange=${e => setDraft(e.target.value)} />`;
        return child
          ? ctx.createPortal(html`<div><button onClick=${close}>Dock</button>${editor}</div>`, child.document.body)
          : html`<div><button onClick=${open}>Pop out</button>${editor}</div>`;
      },
    },
  },
};
```

For services or multiple independent windows use `ctx.openWindow({ title, width, height })`. Each call returns a new Window. All windows close when the owning plugin unloads.

Both APIs supply the same title bar, tooltips, theme variables, native color scheme, scrollbars, typography and form defaults. Layout styles stay in the main document. Include plugin styles with your content. For a shadow root, create any constructed stylesheet with its own `ownerDocument.defaultView.CSSStyleSheet`. Chromium forbids sharing one across documents.

## Theme mods

Optional `workingIndicator` selects `spinner` (default) or `pulse` for both tabs and Agents. Both use `working` for color. `shadow` and `scrim` are optional colors for drop shadows and modal backdrops. `colorScheme` optionally sets `light` or `dark` for native controls.

`themes/<id>.json` must be a JSON object with these color strings: `background`, `foreground`,
`muted`, `dim`, `border`, `chrome`, `surface`, `raised`, `hover`, `selected`, `accent`, `working`,
`blocked`, `done`, `danger`, `warning`, and
`ansi` (first 16 color strings are used). Optional `selectionBg` colors terminal selections. See the [token reference](authoring/docs/theme-api.md). `scrollbar`/`scrollbarHover` are optional (derived from
foreground when omitted) and drive the global overlay scrollbars. Terminal scrollbars derive their
colors from the current terminal foreground. `resize`/`resizeHover` are optional (derived from border/accent) and drive the thin
1px sidebar and pane resize indicators. Optional
`name` is shown as the theme title. Invalid JSON or missing/invalid tokens are rejected without
replacing the currently applied theme. The kernel fallback theme is built in for zero-mod boot.

## Live edit workflow

Follow the [testing and recovery workflow](authoring/docs/testing-recovery.md) in a disposable environment. Use Settings > Appearance to open the Theme and Layout folders. Settings > Plugins opens the user Plugin folder. Save a user copy and watch for live changes.

## Current limits

General key-action registration and automatic quarantine after repeated crashes remain open.
The renderer cache can retain old ESM generations until restart. A synchronous infinite loop
can still hang the shared renderer.

### Local folder selection

Layouts can call `api.pickDirectory(purpose, signal?)` for a local folder. Abort the signal on dismissal to discard a pending result. The native dialog can remain open until the user closes it. Use a stable purpose per control so the dialog remembers the last confirmed folder independently. Cancellation returns `null`. Remote paths belong to the selected machine.

### Explicit terminal termination

Capture the selected terminal's `address` and `created_ms`, the world's `coreId` and, for SSH, the machine's `raw.id` as `peerId` before offering termination. Pass these fields together to the `terminal.kill` action. A stale or incomplete selection is rejected. Never retry with a refreshed identity without a new selection. Closing a preview should only hide the preview.
