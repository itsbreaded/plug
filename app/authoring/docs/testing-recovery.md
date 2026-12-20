# Test, diagnose and recover

Open PowerShell at the profile root and pin both the executable and the profile. Each CLI invocation otherwise uses PLUG_HOME or the default home, regardless of the current directory.

```powershell
$plugProfile = (Get-Location).Path
$plugCommand = (Get-Content -Raw -Encoding utf8 -LiteralPath .plug/manifest.json | ConvertFrom-Json).cli
function Invoke-ProfilePlug { & $plugCommand --app-home $plugProfile @args }
$guide = Invoke-ProfilePlug mod guide --json | ConvertFrom-Json
if ($LASTEXITCODE -or $guide.result.mods -ne (Join-Path $plugProfile 'mods')) { throw 'Wrong profile' }
$guide.result.live
```

For other shells, pass --app-home with the absolute profile on every call. Use a live instance of that profile for the following checks. Exit 3 on a live-only operation usually means Plug isn't running for that profile.

For an isolated pass use a disposable OS account or VM with its own Plug home and independent herdr-core. Verify the endpoint is separate before touching terminals. The desktop's `--app-home` test flag requires an isolation manifest. Simply changing `PLUG_HOME` or opening another window does not isolate the core. Keep staging files outside watched folders until ready. Use synthetic secrets and test data. Never test against personal terminals or services.

For the service example in Default, refresh and open Sample report. Change Sample account from the Plugin's settings gear. With automatic refresh off, the old account's report should disappear until you refresh. For network integrations, use a local test endpoint, abort a pending request, time out a slow response and check a sibling request still succeeds. For an output subscriber use a disposable terminal, send a known marker, change the target and unload the Plugin. Check that old listeners stop.

1. Check `Invoke-ProfilePlug ui inspect --json` and `Invoke-ProfilePlug plugin list --json`. Default hosts the sample panels. In that Layout, select a Theme or Layout from Appearance. Enable a Plugin in Settings → Plugins. A successful file copy alone does not establish activation.
2. For the starter, run `Invoke-ProfilePlug command invoke --owner hello-plugin --command hello-plugin.greet --args null --json`. Edit greeting.js, check the visible change and invoke again. A saved Greeting overrides the default. Use `Invoke-ProfilePlug plugin log list --owner hello-plugin --json` or Settings → About for diagnostics. Redact private data before sharing.
3. Exercise the visible result, cancellation, disable/enable and a real restart. With the panel example, quit while docked and while detached. Check automatic reopening, then hide or close and verify it stays closed. Move the window and quit immediately. Check its position after restart. Test a refused popup and a missing slot in Terminals, then choose Default again. Select draft text, detach, hide, reopen and dock. Check text, selection, focus and scroll in both documents. Change settings rapidly during a pending request. Test a rejected write, stale completion and switching automatic work off. See [Before shipping a new plugin](plugin-api.md#before-shipping-a-new-plugin).
4. In an isolated copy break and repair a helper. An import or activation failure can retain the working revision. A failed start may roll back. Settings → Plugins → Reload retries one package. Removing a Plugin folder unloads it. Unlink external Plugins with `Invoke-ProfilePlug plugin unlink --owner <id>`. Keep saved data unless deletion was requested.
5. A Layout render crash opens kernel recovery. Try Use default layout, Open user layouts, Reload mods or Copy diagnostics. Repair invalid Theme JSON or rejected colors in the user copy. If stuck, quit Plug and launch the desktop executable with `--safe-mode` in the same environment. This skips all mods and their watchers. Move the bad user package outside watched directories, quit and restart normally. If it shadows a bundled ID, moving it reveals the original.
