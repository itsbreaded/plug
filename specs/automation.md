# External automation

> **Closed reference.** See the [single product spec](README.md#delivery-register) for current requirements, evidence and remaining work. Keep this snapshot for historical links.

Linux and macOS packages carry bin/plug alongside the desktop executable. The CLI uses a short private Unix socket under /tmp and case-sensitive home comparisons.

For background delegation and its relationship to pane-based agent commands, see [subagents](subagents.md#scope-and-ownership) (D-156).

**Accepted scope · D-057.** A script or an agent inside a terminal can inspect and operate Plug, including creating Spaces, Tabs and Panes. Use the [operation tracker](automation-parity.md) to track verification against the [Herdr operation inventory](research/herdr-notes.md#external-automation-inventory). Preserve [desktop sharing](herdr-core.md#sharing-with-herdr-app-desktop), [terminal reliability](architecture.md#terminal-subsystem) and [mod ownership](mods.md). No embedded agent.

**Accepted contract · D-062 through D-065 and D-067.** See the tracker for delivery status. A reference operation needs a tested equivalent, delegation to an existing tool with documented targeting, or an explicit owner-approved exception before claiming parity. Track each suffix in the inventory separately. An unavailable capability is a gap.

## First end-to-end outcome

From a separate PowerShell process against a running isolated Plug, start a project and a test runner without interrupting the user. The examples use proposed syntax. The directory and npm project already exist.

```powershell
$space = plug space create --cwd $PWD.Path --name Demo --json | ConvertFrom-Json
if ($LASTEXITCODE) { throw $space.error.message }
$test = plug pane split --pane $space.result.paneId --direction right --ratio 0.65 --json -- npm.cmd test | ConvertFrom-Json
if ($LASTEXITCODE) { throw $test.error.message }
plug pane read --pane $test.result.paneId --lines 50
plug pane focus --pane $test.result.paneId
```

The original pane gets 65% of the split. Only the last command selects the new pane. Both terminals appear in the desktop tree. The other client keeps its own selection. Inside an originating terminal, `plug pane split --current --direction down` targets that terminal even while the user works elsewhere.

## Implementation boundaries

| Component | Responsibility and existing seam |
|---|---|
| CLI | Ship a console entry point with the portable build. Parse flags, preserve argv after `--`, connect, render results and stream events. No Electron window, second core client or independent document writer. Current `app/src/main/index.ts` parses startup options and handles second-instance activation. Do not use activation for commands. |
| Shared contract | Define typed descriptors in `app/src/shared/` with method, params/result schemas, effects, target kind, availability and handler owner. Generate CLI help, validation, fixtures, protocol schema and agent usage from these. Add narrow renderer request/reply IPC to the existing bridge. |
| Main process | Own endpoint lifetime, validation, deadlines, subscriptions, instance selection and dispatch. Use `app/src/main/world-service.ts` for machine snapshots, terminal addresses and shared mutations. Keep `core-client.ts` and core framing private. The loopback server in `mods-service.ts` serves mod resources. Keep it separate. |
| Renderer | Extract explicit-target handlers from `app/src/renderer/src/app/store.ts`. Use the same handlers for keys, palette, mods and automation. `api.tsx` already exposes selection, activation, focus, zoom, weights, moves, settings and mod operations. Avoid replaying active-pane shortcuts. They can silently return or show a toast without a machine-readable outcome. |
| Mods | Layout reports visible surfaces and implements presentation commands. Plugins contribute domain commands. The broker routes by owner and live generation. Never require a healthy Layout for core inspection or shared creation. See [command ownership](#command-ownership). |

## Connection and protocol

1. Resolve an explicit `--app-home`, then `PLUG_HOME`, then Plug's normal home. Publish a user-private discovery file atomically after listening. Include protocol major, instance nonce, PID and random pipe name. Use a Windows named pipe restricted to the owning user, with a user-private Unix socket equivalent. Verify access restrictions in packaging tests. No TCP listener or automatic SSH forwarding. Never reuse HC_SOCKET, a Herdr socket or test mode.
2. Connect only to the selected running instance. Authenticate the peer through OS access controls and check the instance nonce on hello to reject stale discovery. Remove only the current instance's file at exit. Fail closed on absent, stale or ambiguous discovery. Do not launch the GUI or fall back to another home. Multiple main instances depend on OQ-022.
3. UTF-8 JSON, one object per LF, 1 MiB per frame including LF. Handle fragmented and coalesced reads. Reject oversize frames and close. One outstanding request per connection. First call `hello` with instance and major, returning instance, negotiated version, app version, available providers and schema revision. Major mismatch fails before effects. Additive response fields are allowed. Reject unknown request fields.
4. `plug api schema --json` emits the bundled schema offline. `plug api schema --live --json` includes dynamic commands, events and unavailable reasons. CLI groups map to dotted methods, kebab-case verbs to snake_case and flags to camelCase. `plug api call METHOD --stdin` takes one params object. No arbitrary JS, IPC, renderer state dump or raw core request forwarding.

**Accepted · D-072.** The portable Windows CLI embeds its Node runtime. An Electron subprocess loads the prebuilt Win32 binding and hosts the pipe. It grants access to the current user SID through a protected DACL, rejects remote clients and reserves the first pipe instance before publishing discovery. The helper transports bytes. Main owns the protocol and dispatch. See [packaging dependencies](../app/README.md#languages-and-platform-dependencies).

After hello, for example (identifiers abbreviated):

```json
{"v":1,"id":"7","method":"pane.split","params":{"paneId":"p1","direction":"right","ratio":0.65,"focus":false}}
{"v":1,"id":"7","result":{"machine":null,"spaceId":"s1","tabId":"t1","paneId":"p2","terminal":"a2","containerId":"n1","focused":false}}
```

```json
{"v":1,"id":"8","error":{"code":"target_gone","message":"Pane no longer exists","details":{"paneId":"p2"},"retryable":false}}
```

Exactly one result or error per request, echo the string ID. JSON mode prints the envelope to stdout and diagnostics to stderr. Human output prints IDs on creation. Exit 0 on success, 2 for usage/invalid_params, 3 for unavailable instance or protocol mismatch, 4 for missing, ambiguous or stale target, 5 for conflict or unavailable capability, 6 for timeout/cancel, 1 for other failures including partial or unknown outcomes. Return stable snake_case error codes. Include the failed stage and confirmed effects when known. Scrub secrets from diagnostics.

For `pane.run` and `pane.send_keys`, the automation deadline governs the wait for core's reply. Core can hold a send for an unfinished draft for 60 seconds by default. Allow a longer deadline (for example `--timeout-ms 90000`) to wait through that hold. Preserve a confirmed `blocked` refusal. Treat lost delivery acknowledgements as `outcome_unknown` and inspect before retrying. Ending the wait cannot retract bytes or cancel a send already queued in core.

Default deadline 30 seconds, overridable with positive `--timeout-ms`. Subscriptions stay open until cancelled. Disconnect cancels waits and queued work. After a mutation starts, a lost reply or deadline can mean `outcome_unknown`. Never automatically replay creates, input, prompts or close. Reinspect state first. Request IDs correlate replies only.

## Targeting and state

- `session.snapshot` returns instance, sequence, machines with connectivity and freshness, shared Space/Tab/Pane IDs and tree, qualified terminal addresses, effective local arrangement, selected IDs, zoom and focused surface. Include unavailable sections explicitly. Omit scrollback, process environments and secrets. A disconnected cached tree is stale, never proof of deletion.
- Use opaque IDs from responses. Resolve within the selected machine and supplied ancestors. Reject inconsistent parents and ambiguous IDs. `--machine` selects a registered machine, local is JSON null. Default to the caller's machine inside a pane and local for top-level creation elsewhere. Descendants inherit the resolved parent machine. No machine-spanning inference pending OQ-004.
- Supply `PLUG_PANE_ID`, `PLUG_TAB_ID`, `PLUG_SPACE_ID` and local home discovery to new local terminals. Protect reserved variables against overrides. Resolve the current address against the live tree, treating launch-time ancestors as hints. Never export a local endpoint or credential to remote shells. Local CLI targeting a remote machine is distinct from remote callers connecting back.
- Supply the CLI entry point and discovery context described in [harness self-discovery](harness-discovery.md#cli-and-environment) for new local terminals. The live schema includes provider availability and the bundled parity tracker.
- Explicit ID, `--current` (calling pane), and `--focused` (selected UI target) are mutually exclusive. Require a selector for destructive actions. Otherwise prefer verified caller, then selected target only when caller context is absent. Missing or stale caller with `--current` fails. Never redirect stale IDs to the focused pane. Capture IDs once and revalidate before effects.
- Creation defaults to `focus:false`. Support explicit `--focus` and `--no-focus`. Preserve viewport, zoom and keyboard focus on background operations. A later user selection wins over delayed focus. Return actual `focused` and reason if skipped. Selection does not raise the OS window. Follow [viewport rules](terminal-viewport.md) for explicit focus.

## Operation map

The inventory uses workspace for Space. Methods below use Plug terminology. Provide list/get for each resource with filters by parent, ordered IDs and human labels. Return affected IDs for mutations, including parent IDs, qualified terminal address and actual focus on creation. Check availability before any side effect.

### Shared structure and local presentation

| Methods | Contract |
|---|---|
| `space.create`, `tab.create`, `pane.split` | Optional name where supported, cwd, argv array, string env map and focus. Tab requires a Space, split requires a pane and right/down. Ratio is the old pane fraction, finite 0.1–0.9, default 0.5. Reject invalid input before launch. Use existing cwd inheritance when omitted. |
| `space.rename`, `tab.rename`, `*.close` | Use shared actions. Bind exact descendants and their terminal identities before close. Reject missing or changed targets on retry, including a vanished rename target. After a confirmed rename or move, wait out older polls before reading back the result. Report refresh failure separately from the committed write. Only an acknowledged removal supplies terminal cleanup IDs. Return removed IDs, any collapsed ancestors and terminal cleanup failures. See [F-01](reviews/2026-12-17-automation.md#f-01--a-failed-close-attempt-can-supply-the-terminal-for-a-later-kill). |
| `space.focus`, `tab.focus`, `pane.focus`, `pane.current`, `pane.layout`, `pane.neighbor`, `pane.edges`, `pane.focus_direction` | Read effective geometry including local moves. Direction is left/right/up/down. Return null for no neighbor on queries. Fail directional mutations with no neighbor. Report unavailable geometry for unmounted views. |
| `pane.swap`, `pane.move`, `pane.zoom`, `pane.resize`, `layout.set_split_ratio` | Same-Tab local operations. Target a peer or direction, explicit zoom boolean, signed resize delta or container ID and ratio. Return effective weights. Reuse renderer constraints. Never write the shared document. |
| `layout.export`, `layout.apply` | Versioned Tab arrangement with stable pane leaves, split axes and weights, zoom and selection. Validate one occurrence of every existing leaf in the same Tab, no cycles, unknown nodes or missing terminals. Apply as one local view update or reject without changes. Layout mod selection is separate. |
| `space.move` | Reuse the within-machine single-Space move accepted in D-060. Preserve terminal bindings and raw desktop fields. Verify CLI and desktop round-trip behavior. |
| Space block move, Tab move, cross-Tab Pane move, Pane rename and metadata reports | Parity backlog. Verify each desktop document representation separately. Preserve terminal identity and the local scope of D-036 moves. Expose unsupported forms as unavailable under D-064. |

**Implementation hazards verified in Plug.** `WorldService` actions use `space.new`, `tab.new` and `pane.split`. Map external field names explicitly. Split currently inherits cwd, accepts argv and omits env. Extend it before advertising overrides. `doc-tree.ts` clamps ratios and weights the first child by twice the ratio. Validate at the public edge. The main `actionPaneSwap` writes the shared doc whereas renderer `dispatchAction` appends a local swap to `layoutOps`. Use the renderer path for D-036.

`performDocMutation` retries conflicts up to six attempts. Keep launch outside that retry loop. Reuse the created terminal, preserve unknown document fields and refresh after commit. On definite rejection clean up only the newly launched terminal. On ambiguous commit reread by IDs before compensation. Never kill a possibly committed terminal. Existing `killTerminalQuiet` suppresses failures. Add observable cleanup results before promising successful teardown. Distinguish committed structure with failed focus/cleanup from a failed create. Never roll back an unrelated user's edit.

For split, verify the pane's ancestry and terminal binding on every commit attempt. Report the confirmed program launch even if the document rejects the split and terminal cleanup succeeds. The program may already have run. See [F-02](reviews/2026-12-17-automation.md#f-02--split-can-run-a-command-even-when-the-structural-change-fails).

### Terminal and agent operations

- `pane.read` selects recent core output or visible renderer text. Return source, lines, truncation and address. `hc schema` exposes terminal.read with terminal and lines, without viewport or selection. Read visible text, scroll, clear, edit scrollback, selection, copy motion/search and link resolve/activate through explicit [terminal selection](terminal-selection.md) and surface handlers. Preserve selection on reads. Do not mount or focus hidden panes to satisfy a query. Separate link inspection from opening.
- `pane.send_text` inserts single-line literal text. It rejects CR, LF and other control characters before writing. `pane.send_keys` accepts ordered key names, and `pane.send_input` accepts intentional raw bytes as base64. `pane.run` submits a shell line to an existing target. Acknowledgement means delivered, never process success. Use terminal.keys where compatible. Check exact bytes in an isolated PTY because `hc send` adds Enter. Expose input replacement only for a supported editor. Return unavailable for unsupported process info or input state. Never infer process state from the last painted line.
- `pane.wait_for_output` accepts source, literal match, lines and timeout. Install observation before checking current text. Match across updates. Delegate to terminal.wait only for equivalent semantics. Return matched excerpt or timeout, distinguish closed from disconnected. Bound retained text and unsubscribe on completion.
- Agent list/get/read/explain, view set/clear, focus/rename, start, prompt, keys and wait use [harness support](herdr-core.md#harness-support-day-one-d-010). Report source, freshness, pane and session identity. An idle shell is insufficient proof of completion. Require session identity for delayed prompts and waits, fail on replacement. Route pane agent/session reporting, authority release/clear, manifests and integration list/install/uninstall through the OQ-005 provider. Test against fixture config directories. Never install hooks as a side effect of discovery.
- Worktree preparation, revalidation, list, create, open and remove belong in a Git provider. Resolve repository and machine explicitly, return canonical path, branch and Space ID on open. Named list, create and open forward the explicit remote machine to the provider and reject disconnected targets without running local Git. Explicit CLI creation accepts arbitrary Git refs. Removal is local only and checks dirty state and active users. Compare both lexical and filesystem-resolved paths for the checkout, saved Space folders and live terminals' launch and foreground directories. Refuse removal when filesystem identity is unresolved. Creation can return `verificationPending: true` with its destination when Git acknowledges add and the follow-up verification fails. The provider owns the Space menu workflow (D-084). Its static contracts supply offline CLI help. Live named methods require one enabled command advertising the method. Missing or ambiguous providers return unavailable.

### Harness-aware prompt delivery

**Accepted (D-067).** `plug agent prompt` checks the selected agent and its explicit session ID. The bundled harness provider owns submission behavior. Keep generic pane input unchanged. Direct `hc send` and automatic parent notes bypass this path.

Check the target session, readiness, blocked dialogs and draft safety before delivery. Use live paste mode. For Windows Codex, send a mode-encoded Right Arrow after the paste and before delayed Enter. For GitHub Copilot, send the terminal focus-gained report before pasting without activating a desktop window. See [reference evidence](research/herdr-notes.md#windows-prompt-submission-2026-12-17).

Prefer a verified native capability for the execution endpoint. Recheck the session binding, blocked state and readiness before submitting. Honor the verified submit key and delay from the target's configuration. Do not append Enter after a remapped key. A remote platform or feature without evidence is unavailable.

Verify the sequence with isolated fixtures, including ordinary multiline input, concurrent typing and session replacement. If the available transport cannot protect a draft or bind delivery to the intended session, report the capability unavailable. Distinguish delivery from observed turn start. Never retry uncertain input through another path.

The result distinguishes `delivered` when delivery is acknowledged without a turn observation, `started` when the intended session begins a new turn, `not_started` when a completed observation sees no new turn after confirmed delivery, and `outcome_unknown` when delivery itself is uncertain. An already-working state is insufficient. Preflight refusals report that no input was written. None of these outcomes triggers an automatic resend or another Enter.

**Stock core limitation.** The method reports `unavailable` before writing input on hc 0.1.23. The provider rejects a blocked report separately and surfaces the missing guards in live discovery. The stock send transaction can wait for a draft and check a status word, but only accepts text and a single terminal-configured submit key. Raw viewer input and named keys can produce the planned sequence, but lack a shared draft reservation and session fence. Terminal address, creation time and foreground process alone cannot identify a conversation.

`agent.send_keys` also reports `unavailable` while core cannot bind the write to the intended agent session. A fresh cached report can outlive the process at the same pane address. Explicit `pane.send_keys` targets the terminal. Multiline prompts require positive preservation evidence for the harness and transport in addition to live bracketed mode. The known Windows Codex combination is blocked by the planner. A native diagnostic can record corruption, while delivery acceptance requires exact equality.

**Proposed upstream capability.** A guarded prompt transaction should accept a verifiable session or foreground-generation token, reserve the draft and input queue, encode live paste and named keys, and report distinct preflight, partial, delivered and observed-turn outcomes. The provider would supply the ordered steps. Plug can adopt a stock API with these guarantees when available.

### Prompt delivery cleanup

**Accepted (D-068).** Pause new delivery workarounds. When a relevant herdr-core release ships, check the [upstream tracker](research/herdr-notes.md#upstream-prompt-delivery-tracker) and test the released behavior on isolated endpoints. Check template launches and agents started from ordinary shells separately.

1. Run the [delivery regressions](research/plug-app-verification.md#prompt-delivery-review-follow-up) with native delivery alone. Verify exact single-line and multiline content, one submission, unfocused Copilot and remapped submit keys.
2. Remove the Windows Codex Right Arrow, Copilot focus signal or custom delays wherever core handles them. Never apply both sequences to one send.
3. Reassess `agent.prompt` and `agent.send_keys` independently against the [delivery contract](#harness-aware-prompt-delivery). A fixed Enter alone cannot establish draft safety or session identity. Retain turn verification and regression tests. Update [parity](automation-parity.md) and live capabilities with verified results.

### Command ownership

- `command.list` returns owner, command ID, description, target, input/output schemas, effects and availability. `command.invoke` takes owner, command, args and explicit target. Use [D-055 resolution](mods.md#plugin). Preserve owner qualification, reject ambiguous names and validate arguments and JSON results. Use a fixed `plug command invoke` syntax even if an optional shorthand collides with a built-in.
- Extend the SDK, template and renderer dispatcher together. `runPluginCommand` currently returns a handled boolean. Add a result path and structured errors. Only explicitly advertised commands appear. Bind handlers to a live generation, abort on retirement, reject late results, refresh discovery after reload and honor D-056 rollback. Never reroute in-flight work to another owner. A failed plugin leaves built-ins usable.
- Map plugin list, enable/disable, actions, logs and pane open/focus/close onto the mod catalog, command registry, bounded diagnostics and supported Layout slots. Link/unlink needs a reversible registration mechanism under the mod loader. Never delete source files. Expose notifications, window title set/clear, popup close, client surface changes and announcement dismissals through their owning UI provider. Avoid fabricating TUI surfaces that Plug lacks.
- Map ping and config reload to health and supported reload handlers. Server stop, live handoff and SSH agent registration concern Herdr infrastructure. Report their disposition separately. Never translate them to stopping the shared core, exposing SSH credentials or quitting Plug implicitly.

### Events and consistency

`events.subscribe` accepts method-family and target filters. Register atomically with a snapshot at sequence N, then send changes after N on that connection. Emit a monotonically increasing sequence per instance. Filtered streams may skip numbers. Include committed structure, focus, effective layout, terminal state, connectivity, agent changes and provider availability. Derive changes from observed state including other clients, deduplicate local echoes and avoid raw keystrokes, env and continuous terminal capture.

```json
{"v":1,"id":"sub","event":"pane.created","seq":42,"data":{"machine":null,"spaceId":"s1","tabId":"t1","paneId":"p2"}}
```

`events.wait` returns the first matching future event. A state wait also evaluates the initial snapshot. Buffer at most 256 events or 1 MiB per subscriber, whichever comes first. On overflow terminate with `events_lost` if writable. Any broken stream requires a fresh snapshot. Do not block terminal delivery on subscribers. Core events.subscribe filters documents, labels, terminals and children. Local view and mod events need renderer publishers.

## Additional workflows

**Accepted · D-063.** Machine targeting ships in the first slice. The first release includes live command discovery, semantic UI inspection, validated theme, Layout and settings actions, targeting existing mod-owned child windows, and bounded diagnostics. Recipes, ensure and batch are deferred.

| Workflow | Proposed behavior and test |
|---|---|
| UI inspection and customization | Query visible surfaces, current theme, Layout and overlay by semantic ID. Change theme, settings or Layout through validated existing handlers. Verify no terminal input during theme changes and no secret values in diagnostics. |
| Windows | List and target existing owned child views through D-049. Verify retirement closes a child. Defer independent terminal windows, Tab detachment and background launch to OQ-022. |
| Space recipes | Validate a versioned tree and show a dry run with machine, cwd and argv. Return per-step IDs and residual resources after partial failure. Never delete a pre-existing Space to retry. |
| Ensure and batch | Use caller-supplied stable keys scoped to home and machine. Serialize concurrent ensures and reject differing definitions. Run ordered steps with references to prior results, stop at first failure, report completed steps. Test duplicate submissions and disconnects. No transaction guarantee across processes. |

## Delivery and verification

1. **Characterize now.** Pin the reference revision, create a coverage fixture keyed by all inventory methods, record handler, status, test and any approved exception. Capture current local swap vs shared split, CLI schema and renderer focus behavior. OQ-038 was resolved by D-062.
2. **First slice.** Deliver discovery, hello, offline schema, snapshot, list/get, create/split, focus, read and close. Run the PowerShell example from outside and the caller example from inside a disposable terminal. Verify JSON IDs, argv quoting, Unicode paths, independent user focus and close propagation. Include an agent usage guide with install location, targeting, examples, waits, errors and recovery.
3. **Parity increments.** Add event delivery, geometry and I/O, then mod commands and UI providers. Track worktrees, harness integrations and outstanding movement semantics separately. Do not let a blocked provider prevent independent tests. Update the coverage fixture and schema with every change.
4. **Release evidence.** From `app/` run `npm.cmd run typecheck`, `npm.cmd run test:unit`, `npm.cmd run test:contract` (kernel boundary), `npm.cmd run test:zero` and applicable plugin, split, viewport and portable checks. Add a dedicated automation suite launching the packaged CLI as a separate process. Use [isolation requirements](../AGENTS.md) and `src/main/isolation.ts`. Prove unique app home, control endpoint and separate HC_SOCKET/session before mutations. Test refusal against mismatched fixtures. Never probe the owner's live sessions. Capture full and narrow screenshots for visible changes and record commands and results in [verification](research/plug-app-verification.md).

| Required fault test | Pass condition |
|---|---|
| Malformed, oversized, fragmented and coalesced frames, stale nonce, wrong user or major | Valid requests survive fragmentation. Invalid requests perform no actions. |
| Two machines with colliding IDs, stale caller, target closed after lookup | No fallback to a different machine or active terminal. |
| Concurrent desktop edit, repeated conflict, lost commit acknowledgement, failed kill | No duplicate launch or unrelated deletion. Confirmed and uncertain effects are distinguishable. |
| Close conflicts after a move, missing target, or descendant change | Pane, Tab and Space close return structured failure and issue zero terminal kills through the CLI and shared UI path. |
| Stale split target or replaced terminal binding | A stale initial selector launches nothing. Replacement after a fixture program writes a marker rejects the structural change and reports the confirmed launch and cleanup outcome. |
| Preexisting integration hook and intervening edits | With fixture configs, repeated install and provider reload avoid duplicate hooks. Uninstall preserves preexisting hooks and unrelated edits. |
| Local swaps, resize, zoom, export/apply, background split with later click | Only structural operations change the shared document. Later user intent wins. |
| Slow subscriber, cancellation, reconnect, output arriving during wait registration | No terminal stall, leaked listeners or missed initial match. Resnapshot recovers state. |
| Duplicate plugin commands, reload mid-call, failed activation, zero mods | One intended owner at most, structured failure on retirement, built-in operations still work. |
| Packaged Windows CLI with redirected stdout and nonzero exit | No extra window or logs in JSON. Works without a development server. |
