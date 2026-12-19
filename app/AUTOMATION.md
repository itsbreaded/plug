# Plug automation

Build the portable distribution with `npm.cmd run build` and `npm.cmd run portable`. Launch `dist\Plug-win32-x64\Plug.exe` and run `dist\Plug-win32-x64\bin\plug.exe` from a separate console. Add the distribution's `bin` directory to the console's `PATH` to use the short command.

```powershell
$plug = '.\dist\Plug-win32-x64\bin\plug.exe'
& $plug api schema --json
& $plug api schema --live --json
$space = & $plug space create --cwd $PWD.Path --name Demo --json | ConvertFrom-Json
if ($LASTEXITCODE) { throw $space.error.message }
$job = & $plug pane split --pane $space.result.paneId --direction right --ratio 0.65 --json -- npm.cmd test | ConvertFrom-Json
if ($LASTEXITCODE) { throw $job.error.message }
& $plug pane read --pane $job.result.paneId --lines 50
& $plug pane focus --pane $job.result.paneId
```

`--app-home` takes precedence over `PLUG_HOME`. The default is `~/.config/plug`. A missing or stale record returns exit 3. Use `--current` in a Plug-created local terminal to target its originating pane. Use `--focused` for the selected UI target. Close requires a selector. Pass `--machine local` for the local core or use the registered machine name.

```powershell
& $plug events subscribe --family pane --json
& $plug pane wait-for-output --pane $job.result.paneId --match 'tests passed' --timeout-ms 20000
@{ paneId = $job.result.paneId; source = 'core'; lines = 20 } |
    ConvertTo-Json -Compress | & $plug api call pane.read --stdin --json
```

### Pane names

Run `plug pane rename --pane <id> --name "Build output"` to set a name shared with Herdr desktop. Pass an empty name to clear it and show the program's live title again. The default Layout also offers **Rename** on the pane header's context menu. `pane.get` and `pane.list` include `name` when set. This changes the shared pane block only. It leaves the terminal and agent identity intact.

### Pane right clicks

Use `plug pane input set --pane <id> --right-click pane` to forward an unmodified right click to a mouse-reporting terminal program and focus its pane. Modified clicks and clicks without mouse tracking open the pane menu. Use `plug` (or Herdr's `herdr` spelling) to always open the menu. Opening the menu leaves focus on the original pane.

The default Layout keeps this setting locally while the pane is live, including across Tab changes. Use `default` to restore normal terminal handling. Closing the pane, losing the live connection or reloading the Layout clears the setting. The API method is `pane.input.set` with `rightClick` and the usual pane selector.

### Retained text queries

Use `plug pane copy-search` and `plug pane copy-motion` to calculate ranges and cursor positions without moving the viewport, changing selection or writing to the clipboard. Pass `--pane <id>` and a JSON `--cursor` such as `{"row":0,"col":0}`. Rows start at the oldest retained row. Columns are zero-based display cells. To locate a visible row, add its index to `historyRows - offsetFromBottom + start` from a visible read.

- Search requires `--content-revision` from the visible read, `--direction forward` or `backward`, and a literal `--query` of at most 4096 UTF-8 bytes. Uppercase makes the search case-sensitive. Matches can cross confirmed soft wraps. The response includes the exact `total`, up to 1024 inclusive ranges, and zero-based `current` within that window and `currentGlobal` across all matches. Both indices are null without a match. Supply the selected range as JSON with `--previous` to continue past it. Both directions wrap around.
- Motion accepts an optional revision and requires `--motion`. Use `first_non_blank`, `line_end`, `previous_paragraph`, `next_paragraph`, `previous_word_start`, `next_word_start` or `next_word_end`. Substitute `big_word` for `word` to treat punctuation as part of the word. A stale revision requires a fresh read.

Run `plug pane edit-scrollback --pane <id>` to edit a local text copy of the focused pane's retained output. This includes offscreen rows in the current buffer and joins soft wraps. It never writes edits back to the terminal. Even for SSH panes the copy stays on the client. Plug starts `VISUAL`, then falls back to `EDITOR` if unset. Use a command that waits for the file to close, such as `code --wait`. Arguments are passed directly without shell expansion. Windows defaults to Notepad and macOS to `open -W -t`. Other systems require a configured graphical editor. Plug removes the temporary file when the editor process exits. A crash or forced shutdown can leave a copy in the local temporary directory.

### Move a live pane between tabs

`plug pane move` stays within the current local arrangement. Use `plug pane transfer` to change placement for every client on the same machine. The pane keeps its ID, title and terminal. Moving the last pane removes its empty tab. An empty source Space is removed when crossing Spaces.

```powershell
plug pane transfer --pane $pane --destination tab --target-tab-id $tab --direction right --ratio 0.6
plug pane transfer --pane $pane --destination new_tab --target-space-id $space --tab-name Review
plug pane transfer --pane $pane --destination new_space --space-name Review --focus
```

An existing tab takes `right` or `down`. The ratio is the original pane's share. Use `--target-pane-id` to override that tab's selected pane. A new tab defaults to the current Space. A new Space uses the terminal's directory. Unzoom both tabs first. Use `--focus` to request local focus after the move. Check `focused` in the result if selection may have changed concurrently.

Use `plug pane send-text --pane <id> --text <literal>` for a single line without Enter or `plug pane send-input --pane <id> --bytes <base64>` for intentional raw input. If the viewer is absent, Plug opens a temporary stream, checks the pane binding again and closes the stream after writing. This leaves the pane in the background. These commands write directly to the PTY. They cannot guard a particular chat or pending draft.

Use `plug pane read --pane <id> --source visible --json` to get a viewport snapshot. Run `plug pane link resolve --pane <id> --viewport-row <row> --col <column> --content-revision <contentRevision> --offset-from-bottom <offsetFromBottom> --json` to locate a plain web URL without opening it. Rows and columns count display cells from zero. Add the snapshot's `start` to the index in `rows`. Regions include both endpoints and clip to the visible rows. OSC 8 labels have no plain-text regions. If the viewport or revision changed, read again before retrying. An unmounted pane returns `stale_target`. Link queries also return `stale_target` while a replacement stream is waiting for its first frame. Read the viewport again after it paints.

Use `plug pane link activate` with the same flags to offer the URL to a [plugin handler](MODDING.md#terminal-link-handlers). This can invoke a command. Plug returns `{ url, handled }` without launching the browser itself. A labeled OSC 8 link supplies its destination. An unsupported scheme or empty cell yields a null URL. A handler failure ends the request.

JSON output uses a `result` or structured `error` envelope. Exit codes are 0 for success, 2 for bad arguments, 3 for endpoint or protocol failure, 4 for target failure, 5 for conflict or unavailable capability, 6 for timeout or cancellation, and 1 for other failures, including uncertain or partial effects. Inspect a fresh snapshot after uncertain mutations or an interrupted subscription. `pane.run` reports delivery to the terminal. Observe the output or program status for the process outcome.

By default, `plug pane wait-for-output` matches a literal string in recent core output. Add `--source visible` to match the current viewport. A wait ends with `target_gone` if the pane closes or its terminal changes. A lost connection returns retryable `unavailable`. After reconnecting, check the pane and start a new wait.

Use `plug events subscribe --family tab --tab <id> --json` to watch a Tab across clients. The first frame contains a full `session.snapshot`. Apply subsequent matching events in sequence order. The shared structure and sequence are captured before querying the renderer, so local selection can already reflect a queued view change. Gaps between filtered sequence numbers are normal.

The snapshot's `local.root` uses the same effective pane tree as `layout export` for the selected Tab. It is null when the Layout cannot supply an arrangement. A `view.changed` event includes the selection at the time Plug saved the view, including machine, Space, Tab, pane, terminal and zoom. Use `--family view --pane <id>` to watch a specific selection. A save may also reflect resizing or other local changes.

A transfer produces `pane.closed` for the old placement and `pane.created` for the new one. Match the full machine, Space, Tab and pane IDs. The same terminal can keep running. When a peer reconnects, Plug compares its first readable document with the last known placements. Only the final difference is observable. A replacement peer or core requires a fresh snapshot.

`plug events wait --pane <id> --no-present` waits for a readable view of all configured machines before confirming absence. Supply `--machine local` or a peer name to limit the wait to one machine.

The snapshot's `terminals` array has one entry per pane binding, or one without pane IDs for an unbound terminal. Use `--family agent --machine local --pane <id>` for changes to native reports. `agent.changed` and `terminal.state` identify the binding and carry terminal state, harness, report status, timestamp and turn when known. A cleared report has a null harness. `removed: true` means that binding disappeared. Check machine connectivity separately. These events omit screen estimates, command arguments, labels and raw report details.

Use `plug events subscribe --family provider --json` to track plugin commands. After the initial snapshot, query `command list` for the current set. A `provider.changed` event with `source: "catalog"` records a scan. Activation can still fail. A `source: "runtime"` event gives the plugin `owner`, its sorted public command IDs in `commands` and whether any are `available`. Reload can withdraw commands and then restore them, including when the previous version resumes after a failed start. Query `command list --owner <id>` again for current schemas.

Space and Tab rows include a zero-based `index` within their parent. A reorder can change several indices. A `tab.changed` event includes the public pane tree in `root`, including split weights and pixel sizes. Machine connectivity events identify the affected machine (`null` for local). Each subscriber can have up to 256 events or 1 MiB awaiting delivery, whichever comes first. The CLI pauses reading when its output pipe fills. If a subscriber falls behind, Plug stops that subscription and sends `events_lost` when the connection can still drain. Reconnect and take a fresh snapshot after `events_lost` or a broken stream.

For an agent prompt, use `plug agent prompt --pane <id> --session-id <session> --text <text> --json` when live capabilities list guarded prompt delivery. Stock hc 0.1.23 reports this capability as unavailable because it cannot enforce both the draft and session guards for an ordered harness-specific submission.

Use [agent views](#agent-views) to show a temporary subset of agent families in the sidebar.

Use `plug agent rename --pane <id> --name reviewer` to give a reporting process a name in this Plug profile. Names start with a lowercase ASCII letter and contain up to 32 lowercase letters, digits, underscores or hyphens. Names must be unique. Pass an empty name to clear one. These commands leave pane titles and core labels alone.

Use `--agent reviewer` in place of a pane selector for `agent get`, `explain`, `read`, `wait`, `focus` and `rename`. Names survive plugin reload and remain reserved while a configured peer is offline. Plug drops them on observed report loss, process or harness replacement, or machine removal. The terminal PID may identify a parent shell. Names cannot establish conversation identity or authorize input or session restoration.

Use `plug agent wait --pane <id> --timeout-ms 30000` for the current agent to report idle, done, blocked or error. Repeat `--until` to choose states. A reported `error` is a state in the result. An explicit `--until done` still waits for done. Wait for a fresh `osc7501` entry in `plug agent list` before calling `agent wait`. Agent reads, focus and waits check the core, SSH peer, machine, pane, terminal creation time, available process ID and harness. Native reports include `coreId` and `peerId` (null locally). A change in reported turn or timestamp makes an older state stale, even if both states say idle. An in-process conversation switch with the same harness is indistinguishable without a durable session ID.

Use `plug plugin link --path <absolute-directory> --disabled` to register a trusted development plugin in this profile. Use `plug plugin list --json` to check the ID, path and activation status, then `plug plugin enable --owner <id>`. Omit `--disabled` to follow the plugin default and saved preferences. Use `plug plugin unlink --owner <id>` to remove the registration and stop the plugin. Source files and preferences remain in place. See [external plugins](MODDING.md#external-plugins).

Run `plug plugin log list --owner <id> --lines 20` to inspect recent commands and plugin lifecycle events. Omit the owner to include all plugins. The renderer keeps the last 200 entries in memory and returns the latest 50 by default in chronological order. A command keeps its log ID from start through completion, error, cancellation or plugin retirement. A retired command may still have external effects. Arguments, results and diagnostic messages are excluded.

Run `plug server reload-config` after editing `settings.json` or `keys.json`. Plug rereads both files and rescans the plugin, layout and theme catalog. Removed shortcut overrides revert to their defaults.

### Temporary Space metadata

```powershell
& $plug space report-metadata --space $id --source build --token status=passing --seq 42 --ttl-ms 60000
& $plug space get --space $id --json
& $plug space report-metadata --space $id --source build --clear-token status --seq 43
```

Clients connected to the same Plug instance see the current `tokens` in `space list`, `space get` and the `spaces` array of `session snapshot`. Subscribe to `space.metadata_updated` for replacements and expiry. Each event carries the machine, Space ID and complete token map. Treat an absent map as empty. The shared desktop document and terminal labels stay unchanged. The tokens disappear on Space closure or Plug restart.

Use `--machine` for IDs that exist on several machines. Repeat `--token key=value` and `--clear-token key` to patch up to 16 keys at once, with 32 keys per Space. Keys accept up to 32 ASCII letters, digits, hyphens or underscores. Values lose control characters and surrounding whitespace and are limited to 80 Unicode characters. Empty values and JSON null clear a key. The optional lifetime of 1 to 86400000 milliseconds applies only to updated keys. Omitting it removes their previous deadlines.

Each source name accepts up to 80 characters from the key alphabet plus dots and colons. Optional nonnegative sequence numbers up to 9007199254740991 must increase per source. Older and duplicate reports succeed without changing anything. Plug remembers up to 32 sequenced sources per Space, even after their tokens expire. Unsequenced writes leave those counters intact.

### Temporary pane metadata

```powershell
& $plug pane report-metadata --pane $id --source build --title "Build 42" --token stage=test --ttl-ms 60000
& $plug pane get --pane $id --json
& $plug pane report-metadata --pane $id --source build --clear-title --clear-token stage
```

Pane metadata follows the live terminal across placements. Read it through `pane get`, `pane current`, `pane list` and the `panes` array of `session snapshot`. Subscribe to `pane.metadata_updated` for the current fields on each affected pane. A report leaves the permanent pane name, terminal status and shared desktop document unchanged.

The token rules above apply per terminal. Tokens and presentation fields share the source sequence. A presentation report replaces that source's fields unless it includes a clear flag. A clear edits only that source, preserving unrelated fields. Use `--title`, `--display-agent` and `--state-labels` (a JSON object with keys from idle, working, blocked, done and unknown), or the corresponding `--clear-title`, `--clear-display-agent` and `--clear-state-labels`. The newest visible value wins for each field. Presentation expires per source, so an older title can reappear. A token-only update leaves presentation unchanged.

`--agent codex` limits presentation to the native Codex status. Tokens remain visible independently. When the native report disappears, Plug drops the agent's presentation and ignores matching late reports until an agent appears again. A switch between chats with the same native status is indistinguishable. `--applies-to-source` returns `unavailable` because core exposes no hook ownership. The default Agents panel shows the temporary title, display name and label for the current state. The native state still controls grouping and the status icon. Clearing a report restores the previous labels.

### Command discovery

Use `plug command list --json` to discover owner-qualified commands and their input and output contracts. Reload retires a generation's commands and owned windows. The [agent skill](skills/plug/SKILL.md) ships in the portable distribution. Inspect `plug api schema --json` for the [Herdr operation inventory](src/shared/automation-parity.json) under `parity`. An entry with `unavailable` describes a missing operation or an infrastructure exception. Calling it returns exit 5 with `error.details.operation` and `error.details.reason`. For example, `pane clear` reports `terminal_clear_unavailable`. Herdr TUI's `client_shell.surface.set` requires an attached rendering client with its own input and sizing state. Plug returns `shell_surface_unavailable` and leaves window focus and terminal sizing alone. Unknown CLI operations return exit 2. Use `plug api schema --live --json` to check availability of callable methods in the running client.

## Harness coverage

`plug integration list` reports each supported harness on the selected machine. `liveReports` counts live terminals reporting that program and is null when disconnected. Counts include known aliases, so an `agy` report contributes to `antigravity-cli`. Agent commands still use the original reported identity. A zero count says nothing about installation. `versionSource: "tested_launcher"` identifies the primary tested startup release in `version`. The `versions` array lists all supported startup releases for that launcher, including Claude Code 2.1.353 and 2.1.352. Manual guidance returns an empty array. Plug does not run programs to inventory installed versions.

On packaged Windows builds, Gemini stays on manual guidance. The reason `startup_hook_can_send_without_input` refers to a Gemini CLI 0.74.1 probe. A SessionStart hook alone triggered a model request when stdin was empty. Plug installs no Gemini hook. Ask Gemini to run `plug --skill` in a local terminal.

On Windows, `startup_hook_context_ignored` means the tested harness ran the hook but omitted its guidance from the model request. Ask the agent to run `plug --skill` or paste the introduction from Settings.

- In Crush 1.1.0, overriding the coder prompt also removes the default, project and user instructions. Manual guidance stayed in the conversation after resuming by ID.
- In MastraCode 0.52.3, after `/new`, the first prompt can still report the previous thread ID. Use `/resume` inside MastraCode to pick the conversation yourself.

`resume: "preserve_existing_session"` describes how startup guidance treats a resume. It does not confirm recovery. On local Windows, `recoveryTest` records the harness and core versions tested and whether a conversation or only a shell returned. The nested `recoveryTest.versions` array covers only releases tested across a core restart. MastraCode 0.52.3 resumed by explicit thread ID but reopened only a shell after restart. A null result means no published test for that target. No result guarantees that a particular session will resume. When a kept terminal returns to an idle shell, Session Restoration can show `codex --no-daemon resume` or `claude --resume` based on its last native report. Use Check pane and select the intended conversation yourself.

### Screen detection

Use `plug server agent-manifests --json` to inspect the active bundled rule versions and `plug server reload-agent-manifests` to recompile them. A failed reload keeps the previous working rules. The Harness Support plugin ships with Herdr detection rules. To replace one agent's rules, create `agent-detection/<agent>.toml` under the current Plug app home. Use the canonical ID from the manifest listing, for example `agent-detection/codex.toml`. Reload after editing or deleting the file.

```toml
id = "codex"
version = "1.0"

[[rules]]
id = "waiting_for_review"
state = "blocked"
region = "bottom_lines(6)"
contains = ["Waiting for review"]
```

An override replaces the entire rule list. Executable names and aliases stay bound to the bundled agent. The listing shows `sourceKind: "override"` when active. If a local file fails validation, Plug shows a warning and uses the last compatible cached update for that agent, then its bundled rules. Plug runs bundled, cached and local patterns with Rust regex 1.13.1 in the Harness Support worker. It applies Herdr's rule and matcher limits. Use Rust regex syntax, including Unicode classes and scoped flags. Lookaround and backreferences are unsupported. A `line_regex` sees each line without its terminator. A `regex` sees the entire selected region, including its trailing newline when present.

By default Harness Support checks the [Herdr catalog](https://herdr.dev/agent-detection/index.toml) at startup and every 30 minutes for known agents. Requests omit terminal content and reject redirects. Plug validates each file before saving it in this profile. Older versions and changes to an existing cached version are rejected. Failed downloads leave working rules in place. Disable **Check herdr.dev for agent detection updates** in the plugin settings to stop downloads and keep the cache. Isolated profiles skip automatic checks.

Reload reads local files and the cache without contacting Herdr. Look for `sourceKind: "remote"` when cached rules are active. The listing includes `cachedRemoteVersion` even under a local override, plus `lastCheckMs` and `failedAgents` from the last saved catalog check.

Without a native report, `agent list`, `agent get` and `agent explain` can inspect a live pane with a loaded terminal surface. Plug uses the foreground leader reported by the target core. Without that report it checks the original launch arguments. The provider checks up to 100 screen rows and the terminal title. It ignores scrollback, shell command text and session history. It returns the rule ID or fallback reason without the screen text. A known executable can be idle by default. Supported entry points include direct executables, Node, Bun and Python scripts, simple shell scripts, PowerShell files and Windows command shims such as `codex.cmd`. Plug skips inline evaluation and persistent command strings. `foregroundPid` tracks the observed process separately from the terminal PID. A foreground leader can be a wrapper. Plug recognizes package entry points for Pi, OMP, Kimi, Qwen, Letta and Mastracode and Cursor's bundled Windows Node launcher. Letta batch flags and subcommands are excluded for direct and Node/Bun launches. OMP and Mastracode have no bundled screen rules and default to estimated idle until a native report arrives. A child hidden behind an unrecognized leader cannot be identified from core's foreground record.

Use `plug agent read --pane <id>` for recent output without changing focus. Add `--source visible` for the visible terminal surface. Use `plug agent focus --pane <id>` to switch to the detected pane. Both operations recheck its placement, core, peer, terminal creation time, terminal PID and foreground PID. A changed process or a new native report invalidates the estimate. These checks identify a running program and cannot distinguish two conversations inside it.

Rows with `source: "screen"` and `fresh: false` are observations only. They cannot authorize waits, input, agent aliases or recovery. Native reports take precedence. The default Layout shows these estimates in Agents and pane and tab indicators. Hover the agent row to identify an estimate. Disabling Harness Support withdraws the estimates and leaves native reporting intact.

## Plugin panes

Read `local.focusedSurface` in `plug session snapshot --json` or `focused.focusedSurface` in `plug context --json` to identify the active element in the main window. Check the adjacent `windowFocused` flag separately because an inactive window can retain an active element. The selected shared pane remains the target of `--focused` even when a plugin has keyboard focus.

| Kind | Reported identity |
| --- | --- |
| `plugin` | Mounted panel's local pane ID, owner, contribution, placement and optional item ID |
| `terminal` | Qualified terminal address and pane ID when supplied by the Layout |
| `layout` | Layout ID for other controls |
| Null surface | No element has focus inside the document |

Use `plug plugin pane open --owner <plugin> --contribution <id> --json` to open a panel. Omit `--placement` for an overlay. The default Layout also supports these local placements.

| Placement | Plugin slot | Result |
| --- | --- | --- |
| `overlay` | `workspace.overlay` | Dialog above the workspace |
| `tab` | `workspace.tab` | Local tool covering the current tab |
| `right` | `workspace.right` | Resizable dock, full width on narrow windows |
| `zoomed` | `workspace.right` | Dock expanded over the workspace |

Specify `--item-id <id>` for a dynamic dock item. Switching between right and zoomed keeps the current item mounted. Opening a different tab tool or dock replaces the previous workspace tool. Dismiss an overlay before opening or focusing a tool behind it. The result includes a local `paneId`. Repeating open for the current panel returns the same ID.

- `plug plugin pane focus --pane <id>` restores keyboard focus inside the open panel.
- `plug plugin pane close --pane <id>` dismisses that instance.

Closing, replacing or unloading the panel retires its ID. A stale ID returns `target_gone` and leaves the current UI alone. Focus and close also accept `--owner` and `--contribution` together for the current instance, including `--item-id` when applicable. Use the ID when the panel could have reopened. These IDs are local to the window and cannot target shared terminal panes. Opening a panel does not launch a command or create a shared terminal split. Check `plug api schema --live` for Layout support.

## Showing a notification

Run `plug notification show --title "Build finished" --body "Tests passed" --position top-right`. Positions are `top-left`, `top-right`, `bottom-left` and `bottom-right` (default). Plug removes controls, collapses whitespace and limits the title and body to 80 and 240 Unicode characters.

Check `shown` and `reason`. The renderer accepts a toast with `shown`, returns `busy` while a toast or modal dialog occupies the UI, and returns `rate_limited` for another request within one second of acceptance. An unavailable renderer fails the operation. Only accepted requests notify subscribers. This result says nothing about OS delivery.

By default the alert stays in Plug. Use `--sound done` for completion or `--sound request` for attention to request a native alert when Plug is in the background. Each follows the corresponding notification sound preference and master mute. Explicit `--sound none` keeps the default.

## Dismissing plugin notices

A plugin that owns a notice can advertise a command with `automation.target` set to `null` and either of these `automation.method` values. Plug ships no default notice feed. Check the live schema for an enabled provider. Missing or competing providers return `unavailable`.

| Method | Example | Provider check before marking seen |
| --- | --- | --- |
| `release_notes.dismiss` | `plug release-notes dismiss --version 1.2.3` | Match the current notes version or return `{error: "stale_release_notes"}`. |
| `product_announcement.dismiss` | `plug product-announcement dismiss --version 1.2.3 --id onboarding` | Match both version and ID or return `{error: "stale_announcement"}`. |

Use the same dismissal handler as the UI. Check the current notice inside that handler and leave other overlays alone. Return `{dismissed: true}` after success. A stale response exits with code 4.

## Optional Codex guidance on Windows

The portable build includes an optional [SessionStart hook](https://developers.openai.com/codex/hooks/). Start Plug with Node.js on PATH and the intended Codex home. In Search, choose **List harness startup coverage**, check the displayed file and select **Install hook**. In Codex, review the specific command with `/hooks`, then start fresh sessions with `codex --no-daemon`. Tested with Codex CLI 0.179.0. A shared daemon can inherit another terminal's environment.

The equivalent commands are `plug integration install codex` and `plug integration uninstall codex`. The API methods take `{"target":"codex"}`. These local operations use the running Plug client's `CODEX_HOME` or the account's existing `.codex` folder. Other targets are unavailable. A custom home set only in a pane does not select the client's hook file.

Run `plug integration list --json` and inspect `managedStartup` on the Codex row. It reports the file and whether the exact managed entry is present. Only Codex can confirm trust. Installation and removal are repeatable. Removal leaves the configuration file in place, including an empty list when appropriate. Remove the hook before moving Plug or Node.js. A manual hook, an edited managed command, conflicting entries or invalid JSON require review. Plug does not change those files. Avoid simultaneous edits from another program while saving.

For manual setup only, append this entry to the `hooks.SessionStart` array in `hooks.json` instead of installing through Plug. Preserve other entries and substitute your absolute paths. `optionalStartup.script` is relative to the portable installation. The example uses PowerShell quoting.

```json
{
  "matcher": "startup",
  "hooks": [{
    "type": "command",
    "command": "& 'C:/Program Files/nodejs/node.exe' 'C:/Plug/resources/app/packages/default-bundle/mods/harness-support/codex-session-start.mjs'"
  }]
}
```

Review this specific command in Codex with `/hooks`, then start a fresh session. To remove it, delete only that entry. Update the path and review the change if Plug moves. The script checks the calling pane and enabled provider with the adjacent Plug CLI. It adds the short introduction once at startup. It does not store session IDs, register recovery, or send terminal input. Use `plug --skill` when guidance is unavailable.

For recovery, select the intended conversation in Codex. A terminal can host several loaded conversations. In isolated Codex 0.179.0 runs, returning to a loaded conversation skipped SessionStart. UserPromptSubmit identified it only on the next prompt. SessionEnd reported all three loaded conversations together on exit. Hook order cannot identify which conversation to reopen.

## Agent views

In the default Layout, show agents in the current Space with the most urgent first. The view follows Space changes and keeps helpers under their parent.

```sh
plug agent view set --source review --label Review --filter '{"op":"eq","field":"workspace_id","value":{"context":"current_workspace_id"}}' --sort '[{"field":"attention","order":"desc"}]'
plug agent view clear --source review
```

Use the panel's clear button or omit the source on clear to remove any view. A mismatched source leaves the view intact. A source of `plugin:<id>` requires an active plugin and expires with that activation. A Layout switch discards the view. Check `plug api schema --live` for Layout support. The underlying `agent list`, Space counts and shared terminal state stay unchanged.

- Combine `all` or `any` with a nonempty `filters` array, or `not` with a single `filter`. Use `eq` with a `value`, `in` with 1 to 32 `values`, or `exists` with a field alone. Limits are 8 levels and 64 nodes.
- Match `status` (working, blocked, done, idle or unknown), `agent`, `seen`, `state_change_seq`, or a string token field such as `{"token":"team"}` from pane metadata or native status tokens. A local token overrides only its matching key until it expires or clears. Plug maps seen to acknowledged idle state and uses the core status timestamp in milliseconds for sequence comparisons. Missing tokens and timestamps stay absent.
- Match `workspace_id`, `tab_id` or `pane_id` on the active Machine. The first two also accept the matching context value `current_workspace_id` or `current_tab_id`.
- Sort on up to eight fields with optional `order` of `asc` (default) or `desc`. Use the same fields except IDs, plus `attention`, `workspace_order`, `tab_order` and `pane_order`. Missing values sort last. An explicit sort replaces status and pin grouping until cleared.
