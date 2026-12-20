# Common Plugin patterns

Each folder in `.plug/examples/` is a runnable standalone Plugin. Copy a whole example to a fresh folder under `mods/` with its manifest last. Check for duplicate IDs first. They work without a service account.

## Authenticated data

See `.plug/examples/service/main.js`. Keep preferences in `ctx.getSetting(key, fallback)` and `await ctx.setSetting(key, value)`. Reads prefer a stored value, then an explicit fallback, then the declared default. Declarative controls appear under Settings → Plugins. For passwords consider a custom `settings.plugin` form, using `await ctx.secrets.set(name, token)`. Use a masked input, clear it after saving, and avoid echoing tokens in logs, errors or archives. `has` checks presence. `get` may reject if decryption fails. Delete with `await ctx.secrets.delete(name)`. Report unavailable encryption and avoid plaintext fallback.

```js
const token = await ctx.secrets.get('account');
if (!token || ctx.signal.aborted) return;
const response = await ctx.host.request({
  url: 'https://example.invalid/items', redirect: 'error',
  headers: { Authorization: 'Bearer ' + token },
});
if (ctx.signal.aborted || response.status !== 200) return;
const items = JSON.parse(response.body);
```

Replace the example origin with an authorized service. Validate response shape. The host request has a 60-second timeout. Plugin retirement cancels it. There is no per-request AbortSignal or settings subscription. Recheck a request generation and the account after awaits. Read settings when work starts or refresh from your custom form after saving. A panel can unmount while the Plugin remains active. Ignore superseded requests and pause unnecessary work when hidden.

## Persistent data and panels

`ctx.storage.get()` reads the whole document. `set(value)` replaces it. A nonempty key gives independent JSON with `get(key)` and `set(value, key)`. Missing data returns undefined. Use stable keys, validate old records and coordinate writers of the same entry. All settings and JSON storage are readable on disk.

See `.plug/examples/restorable-panel/`. An open right panel can request reopening via a pure synchronous `restoreOnStartup(ctx, itemId?)`. Load state in activate. Remember open separately from detached. Restore the dock first and pop out after mount when supported. Keep a useful dock if the window fails. The Layout owns dock width. Save normal window size in device-independent pixels and clamp only the requested size. The window hook owns one child, portals move content and `setDetached` coordinates the launcher. Hide preserves a session. Native close and explicit dock are separate actions. Parent state preserves drafts while toggling visibility or moving through a portal. Persist separately for unmount, reload and restart. For multiple items use a per-item record and include the item ID when checking restore. Commands receive a copy of the context and may have a request-specific signal. The examples key per-activation state by the shared storage object. See `.plug/references/files-git/` for the production implementation.
