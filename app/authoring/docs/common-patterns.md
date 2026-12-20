# Common Plugin patterns

Each folder in `.plug/examples/` is a runnable standalone Plugin. Copy a whole example to a fresh folder under `mods/` with its manifest last. Check for duplicate IDs first. They work without a service account.

## Authenticated data

See `.plug/examples/service/main.js`. Keep preferences in `ctx.getSetting(key, fallback)` and `await ctx.setSetting(key, value)`. Reads prefer a stored value, then an explicit fallback, then the declared default. Declarative controls appear under Settings → Plugins. For passwords consider a custom `settings.plugin` form, using `await ctx.secrets.set(name, token)`. Use a masked input, clear it after saving, and avoid echoing tokens in logs, errors or archives. `has` checks presence. `get` may reject if decryption fails. Delete with `await ctx.secrets.delete(name)`. Report unavailable encryption and avoid plaintext fallback.

```js
const token = await ctx.secrets.get('account');
if (!token || ctx.signal.aborted) return;
const response = await ctx.host.request({
  url: 'https://example.invalid/items', redirect: 'error',
  signal: ctx.signal, timeoutMs: 8000,
  headers: { Authorization: 'Bearer ' + token },
});
if (ctx.signal.aborted || response.status !== 200) return;
const items = JSON.parse(response.body);
```

Replace the example origin with an authorized service. Validate response shape. The default HTTP timeout is 60 seconds including the body. A command can pass its own `ctx.signal`. For a component, create an `AbortController` inside the effect, pass `controller.signal` and return `() => controller.abort()`. Handle rejection, discard stale results and pause work when hidden. Retirement also cancels requests.

## Changing preferences and tools

The service example reads the account on startup. Its `ctx.onSettingsChange` listener invalidates the previous result when the account changes. Switching accounts while a request runs makes the old completion stale. Enabling automatic refresh starts a request. Edits clear the old result immediately and wait for typing to stop. Disabling it cancels automatic work and leaves manual refresh available.

After a successful refresh, try opening **Sample report** in Default. The dashboard and report share a snapshot. The example calls `ctx.views.refreshItems()` after updating that snapshot. Its pure `items(ctx)` supplies a stable ID and the current label as detail. Saving data alone does not refresh a tool list. Keep the list in memory and use stable per-resource IDs for multiple reports.

## Terminal summaries

See `.plug/templates/plugin/service.example.ts`. Subscribe to the selected address in a React effect and return the unsubscribe function. Refresh once on mount and when the address changes. Output events carry only address and instance ID. Use `ctx.terminal.read(address, { area: 'screen' })` and trim unused rows before taking the last ten lines. A short read from the bottom of a new terminal can return only blank rows. A burst may cause one update and replay may produce another. A line can span updates. Avoid treating this as a log of commands or forwarding terminal text to another service without authorization.

## Persistent data and panels

For a single view, use `createPanelWindow` from `ui/panel-window.js` as shown in the installed examples. Call its `activate` from the plugin's activation, supply `restoreOnStartup`, and call `useWindow(ctx, dock)` in the panel component. Pass the body to `frame` for the shared compact toolbar or use `child`, `hidden` and `movePanel` with a custom toolbar. Give independent views their own `placementKey` and `storageKey`.

For a detachable side dock, keep one mounted panel and use `ctx.useDetachedWindow` with `ctx.createPortal` to render its content in the child. Register focus and visibility through `placement.dock.setDetached` when available. To test, edit a draft, detach, hide and reopen from the launcher, then dock again. Check that the draft and selection survive and that only one window opens.

`ctx.storage.get()` reads the whole document. `set(value)` replaces it. A nonempty key gives independent JSON with `get(key)` and `set(value, key)`. Missing data returns undefined. Use stable keys, validate old records and coordinate writers of the same entry. All settings and JSON storage are readable on disk.

See `.plug/examples/restorable-panel/`. An open right panel can request reopening via a pure synchronous `restoreOnStartup(ctx, itemId?)`. Load state in activate. Remember open separately from detached. Restore the dock first and pop out after mount when supported. Keep a useful dock if the window fails. The Layout owns dock width. Plug restores normal position and size on an available display. Supply first-use dimensions and a stable `placementKey` for each independent window. The window hook owns one child, portals move content and `setDetached` coordinates the launcher. Hide preserves a session. Native close and explicit dock are separate actions. Parent state preserves drafts while toggling visibility or moving through a portal. Persist separately for unmount, reload and restart. For multiple items use a per-item record and include the item ID when checking restore. Commands receive a copy of the context and may have a request-specific signal. The examples key per-activation state by the shared storage object. See `.plug/references/files-git/` for the production implementation.
