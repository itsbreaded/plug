---
name: plug
description: Operate a running Plug desktop instance from a shell and extend it with live-loaded user mods. Use when working with Plug Spaces, Tabs, Panes, terminal output, or advertised mod commands.
---

# Operate Plug

Use `plug` for the desktop and `hc --skill` for core terminal commands. Run `plug doctor --json` and `plug context --json` first. Confirm the intended machine and pane before changing anything. A new local terminal in development or a packaged build has PLUG_CLI and PLUG_HOME set for its own instance.

## Work with spaces and tabs

Inspect `plug session snapshot --json` first. Reuse the intended space when it exists. For a requested new space and tab in PowerShell, use the IDs from each result.

```powershell
$space = plug space create --name Demo --cwd "$PWD" --json | ConvertFrom-Json
if ($LASTEXITCODE) { throw $space.error.message }
plug tab create --space $space.result.spaceId --name Tests --cwd "$PWD" --json
```

A new space already includes a tab and terminal. Use `plug pane split --help` for split options. Ask before closing work you did not start.

## Delegate inside a core terminal

Only delegate when authorized. Run `hc --skill` and `hc templates` first. Capture the parent's HC_TERMINAL_ID before launch. In PowerShell, interpolate the parent address into the task in the parent shell. Use an interactive child so Plug can display its progress. Codex requires `--no-daemon` even in templates.

```powershell
$parent = $env:HC_TERMINAL_ID
if (!$parent) { throw 'No parent core terminal' }
hc run --bg --name review --cwd "$PWD" codex --no-daemon "Review src only. No edits or delegation. Report findings or blockers with hc send $parent"
hc read --lines 60 review
```

Check the first task actually arrived. Report trust or policy blockers instead of claiming an empty review. Use `hc wait review` for status and `hc read --lines 100 review` for output. Verify the reply and identity before ending only your own finished helper with `hc kill review`. Closing a preview only hides it.

## Discover the running app

On Linux and macOS use `"$PLUG_CLI"` in place of `plug` in a new local Plug terminal. For example, run `"$PLUG_CLI" doctor --json`.

The Windows portable distribution puts the console CLI at `bin\plug.exe`. Use its full path if `plug` is unavailable in your shell. Select an app home with `--app-home` or `PLUG_HOME`. The CLI connects only to the selected running instance.

For Codex, launch `codex --no-daemon` in the intended pane. A shared server can inherit its own pane's identity for every client. In a shared session, treat caller identity as unverified even when `plug doctor` finds a live pane. Confirm the intended target separately and use explicit IDs.

Run `plug context --json` to distinguish your calling pane from the selected pane. Use `plug capabilities --json` or `plug api schema --live --json` to discover available operations. `plug session snapshot --json` shows machine freshness, the shared tree, and local selection. Prefer opaque IDs returned by Plug. Use `--current` for the calling terminal and `--focused` when you intend to follow the user's selection. From the local CLI, use `--machine <registered-name>` to target a remote machine. `plug doctor --json` checks discovery and provider status.

```powershell
$split = plug pane split --current --direction right --json -- npm.cmd test | ConvertFrom-Json
if ($LASTEXITCODE) { throw $split.error.message }
plug pane read --pane $split.result.paneId --lines 40
plug pane wait-for-output --pane $split.result.paneId --match 'tests passed' --timeout-ms 20000
```

Create and split preserve focus by default. `pane.run` acknowledges delivery. Observe output or program status for the process outcome. `pane.send_text` inserts a single line without submitting it. `pane.send_input` writes explicit base64 bytes. Both can target a background pane without focusing it. Neither checks agent identity or protects a draft.

Use `plug pane process-info --pane <id> --json` to inspect the launcher and any reported foreground leader. PIDs belong to the target machine. A missing foreground report leaves the running program unknown. Arguments can include private values, so avoid sharing them in logs.

Use `plug agent wait --pane <id> --until done --until blocked --until error --timeout-ms 20000 --json` after `plug agent list` shows a fresh `osc7501` report. A `screen` result is a visual estimate. Use `plug agent explain --pane <id>` to see the matching rule. You can inspect a detected agent with `plug agent read --pane <id>` without changing focus. Use `plug agent focus --pane <id>` to switch to it. Never use that estimate as authority for input or recovery. Check the returned state before treating work as complete. The current state can satisfy the wait immediately. A state report alone cannot confirm that a particular request ran or identify a conversation.

For another agent's prompt, prefer `plug agent prompt --pane <id> --session-id <session> --text <text> --json` when live capabilities show it is available. Get the session identity from `plug agent get`. If guarded delivery is unavailable, report the reason and preserve the recipient's draft. After an uncertain delivery, inspect the target before deciding what to do. A submitted prompt and an observed turn start are separate outcomes.

Reorder Tabs with `plug tab move --tab <source-id> --peer <target-id> --position before` or `after`. Both Tabs must belong to the same Space. Check `plug tab list --space <space-id>` afterward.

Close removes shared structure and ends its terminal programs. Resolve the intended IDs before using it. On `outcome_unknown` or `partial_effect`, inspect current state and confirmed effects before issuing another mutation. A failed split may already have launched its program. Resnapshot after a broken event stream.

Use `plug mod guide --json` for paths to the selected app home, writable directories, versioned SDK, schemas and starters. Open that profile as your project. Start with `AGENTS.md` and `.plug/docs/authoring.md`. The local plug-plugin, plug-layout and plug-theme skills suggest patterns. `plug mod repair --json` refreshes missing files and lists preserved edits. Derive a copy to customize a bundled Layout. Find advertised commands with `plug command list --json`. Invoke them with `plug command invoke --owner <plugin> --command <id> --args <json>`. Plugins may use Plug's optional `ctx.getSetting` and `ctx.setSetting` for preferences, `ctx.storage` for JSON and `ctx.secrets` for encrypted tokens and passwords. Keep secrets out of JSON and logs. Follow [the authoring guide](../../MODDING.md) for plugin format, lifecycle and recovery.
