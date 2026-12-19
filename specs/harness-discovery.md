# Harness self-discovery

> **Closed reference.** See the [single product spec](README.md#delivery-register) for current requirements, evidence and remaining work. Keep this snapshot for historical links.

On Unix the manual instructions show how to invoke the packaged binary. Use "$PLUG_CLI" --skill in a newly launched local terminal. Preserve the core login PATH when none is supplied. Automatic Windows harness shims remain Windows-specific.

For delegated work, cover the [stock hc launch and reporting workflow](subagents.md#launch-and-coordination) in harness guidance (D-156).

**Accepted · D-066 · Day one.** Uses the [external automation API](automation.md). See the [delivery register](roadmap.md#delivery-register) for current coverage. A developer opens a fresh agent in Plug and asks “Add a collapsible Git panel to this workspace.” The agent can discover where it is, how to inspect the running app, where to put a user mod and how to verify the change. The developer never needs to mention Plug or teach the agent its CLI.

The bundled Plug Startup Instructions plugin selects startup arguments or instructions in the launcher process. The shared Node console launcher (D-072) starts the harness with inherited terminal handles. See [platform dependencies](../app/README.md#languages-and-platform-dependencies).

**Accepted · D-105, D-116.** The info icon for Plug Startup Instructions in Settings → Plugins opens Startup guidance through the plugin.info slot. Explain timing and capabilities, preview the exact text, show versions and launch routes, and give manual steps. Read the startup report once per plugin activation for the popup and palette so the [popup opens at its final size](experience.md) (D-124). The palette report and CLI integration list use the same provider inventory. Coverage describes tested builds and paths, not an installation scan. Follow the [ongoing parity rule](herdr-core.md#harness-support-day-one-d-010).

**Verified increment.** [Packaged Windows tests](research/plug-app-verification.md#startup-guidance) cover OMP, npm Pi, Claude Code, standalone Copilot CLI and OpenCode on fresh direct and PowerShell launches. The launcher skips explicit resumes. Codex stays manual because overriding developer instructions loses existing content and hooks require trust. For every unverified route, ask the agent to run `plug --skill` locally or share the output.

The display name is **Plug Startup Instructions** (D-129). Existing settings and automation use the stable plugin ID `harness-support`. The plugin description leads with the automatic introduction, gives examples of what agents learn, and states that the Agents list and progress icons also work with the plugin disabled.

## Startup contract

**Accepted.** The [bundled harness provider](herdr-core.md#harness-support-day-one-d-010) owns harness-specific guidance independently of Layout. Use each compatible harness's native session context mechanism before the first user task. Keep the introduction short and load details on demand. Example when the CLI is reachable:

> You're running inside Plug. Run `plug --skill` to learn how to inspect this workspace, manage terminals and extend Plug with live-loaded mods. Use `plug context` to identify your pane and `plug capabilities` to see what's available here.

- Cover direct harness launches and agents started from an ordinary shell inside Plug. Process detection after startup alone cannot establish that the model received guidance. Verify each launch path separately.
- Supply one introduction per fresh context. On resume, avoid duplicating retained guidance. Reattachment, focus changes and provider reload must never submit input, restart a harness or trigger another recovery. Follow [session restoration](storage-and-restore.md#session-restoration).
- Preserve existing instructions, hooks and user prompts. No edits to global instruction files, repositories or shell profiles. Never type into a PTY, simulate a user turn or grant permissions. Discovery itself performs no installs or mutations.
- For each [supported harness](research/herdr-notes.md), record the version, native mechanism, launch paths, resume behavior, evidence and fallback. An inherited environment alone counts as fallback. If automatic context is unavailable, expose the manual command and reason in harness integration status and diagnostics. Keep launch usable. Do not claim automatic support without evidence.

## CLI and environment

**Accepted interface.** Extend the [automation contract](automation.md#targeting-and-state) and its generated help. New local Plug terminals inherit `PLUG=1` and `PLUG_CLI` alongside the existing caller IDs and home selection. Make the packaged CLI callable from the terminal without a global installation. Use the actual invocation in guidance. Treat environment values as hints. Resolve identity and availability afresh.

| Entry point | What the agent learns |
|---|---|
| `plug --skill` | Compact usage guide with caller targeting, background split, inspection, waits, error recovery and links to the commands below. Prefer [`plug agent prompt`](automation.md#harness-aware-prompt-delivery) over `hc send` when available for the target. Include the risks of destructive commands and uncertain mutation outcomes. |
| `plug context` | Current app instance, machine, Space, Tab, pane and terminal identity. Distinguish the caller from the focused pane. Report missing or stale context explicitly. |
| `plug capabilities` | Available operations, providers, effects and reasons for unavailable features in this instance. |
| `plug command list` and `plug api schema --live` | Current owner-qualified commands and their typed contracts, including changes after reload. |
| `plug mod guide` | Active Layout, relevant user mod directories, public SDK, templates and [authoring workflow](../app/MODDING.md). Explain [optional plugin storage](../app/MODDING.md#plugin-data-and-credentials) per D-154. Show how to add a plugin, derive a Layout, inspect reload results and recover from an error. Preserve bundled sources. |
| `plug doctor` | Bounded, read-only diagnostics for CLI resolution, connection, caller verification, provider status and startup guidance. Omit secrets, raw environment, prompts and terminal output. |

Reuse the same descriptors, command registry and [protocol](automation.md#connection-and-protocol). Keep static guidance available offline and label live information unavailable when disconnected. With mods disabled, the CLI still explains built-ins and reports missing providers. Never imply that a remote shell can call back into the local app. Follow the existing remote boundary and report the local machine-targeting alternative.

## Proposed implementation sequence

1. Extend the shipped CLI guide and environment first. Resolve `PLUG_CLI` to the packaged executable and scope any PATH change to the child process tree. Test installation paths containing spaces and Unicode.
2. Verify a native context path end to end with one compatible harness, including ordinary shell launch. Use a disposable harness home and a captured model request or equivalent native context trace. Record the mechanism and limitations in [research](research/herdr-notes.md) before expanding across the inventory. Prefer session-scoped additions. Respect D-065 where integration hooks already exist.
3. Complete the per-harness coverage record. Surface unsupported paths through the bundled provider. Share the existing integration lifecycle, including cleanup and coexistence tests.

## Acceptance checks

Use the [isolated packaged automation suite](automation.md#delivery-and-verification). Record commands, versions, observed results and remaining gaps in [verification](research/plug-app-verification.md).

- Start with no Plug instructions in the fixture repository or user home. Demonstrate that the model receives the introduction before the first task, with the user's text unchanged. Distinguish fixture evidence from a real harness run. Compare instruction files and existing hooks before and after.
- Ask “Split this pane and start a test runner” without naming Plug. Move focus elsewhere before execution. Verify the split targets the original caller, preserves user focus and reports the new terminal. Repeat with a stale caller and expect no mutation.
- Ask for a small panel without CLI hints. Verify a user plugin loads, its advertised command appears in live discovery and removal retires it. Break the fixture plugin and verify diagnostics and terminal continuity. Capture full and narrow views for UI changes.
- Exercise resume, reattach, provider reload, unsupported harness, zero mods, stale home, unavailable endpoint and remote launch. Verify no duplicate guidance, unsolicited input, cross-home fallback or leaked local endpoint. A failed discovery path must leave the terminal usable.
