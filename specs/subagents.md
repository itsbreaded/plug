# Subagents in the Agents sidebar

> **Closed reference.** See the [single product spec](README.md#delivery-register) for current requirements, evidence and remaining work. Keep this snapshot for historical links.

**Partial · 14 · D-156.** A developer can watch an agent delegate work, see which helper needs attention and open that terminal without rearranging the workspace. Follow the [desktop reference and core probes](research/herdr-notes.md#subagent-terminals-and-desktop-helpers). [Delivery register](roadmap.md#delivery-register).

**Implemented (2026-12-19).** The default Layout shows core child terminals in Agents, including background programs without shared placement. [Local evidence](research/herdr-notes.md#subagent-terminals-and-desktop-helpers) covers a live Codex child and a [repeatable scripted family](../app/scripts/helper-sidebar.mjs). The [SSH scenario](../app/scripts/session-ssh.mjs) exercises peer placement and reconnect, hidden descendant termination and a Windows parent with an Ubuntu child. A one-way SSH connection permits callbacks to the granting parent. Core's `remote.rs` limits `CALLS_BACK` to send, get, read and wait. Launching in the opposite direction requires a separately configured route.

**Open audit findings.** [F-01 through F-04](reviews/2026-12-18-helper-lifecycle.md) cover pre-dispatch replacement, translated sidebar actions, duplicate placements and bundled delegation guidance.

## Scope and ownership

**Accepted.** Support subagents launched through stock herdr-core and show their hierarchy in the default Layout's Agents list. A helper is a live core terminal descended from a listed agent. It may run another harness, a shell, a test or a build. A harness-internal worker without a core terminal has no independently addressable row. Never infer parentage from a PID, matching directory, title, session, transcript or hook.

- The external harness chooses when and how to delegate under the user's instructions. Core owns creation, parent links, messages, waits, PTYs and lifetime. Plug MUST observe helpers created before or after Plug starts, including from another client. No built-in model, scheduler, private task database or required plugin dependency.
- The kernel supplies terminal facts and safe attachment. The default Layout owns grouping, presentation and navigation. Use the bundled harness provider for existing harness-specific behavior. A disabled provider, failed Layout or closed preview MUST leave running helpers alone.
- [Shared panes](herdr-core.md#sharing-with-herdr-app-desktop) describe placement. Parentage is independent. Background helpers MUST NOT create or select Spaces, Tabs or Panes, take focus, change zoom, or acquire placement labels just to be visible. Keep ordinary Space, Tab and split launches independent with `no_parent`. Existing [agent.start](automation-parity.md) targets an agent in a pane and has its own contract.

## Launch and coordination

**Required compatibility.** Teach this workflow in [harness discovery](harness-discovery.md) and the bundled guide. Show the installed `hc --skill`, `hc templates` and command help as the source of current usage. The following PowerShell example runs inside a core terminal with a configured reviewer template and permission to delegate.

```powershell
hc run --bg --name review --cwd "$PWD" reviewer "Review src only. No further delegation. Report to me with hc send $env:HC_TERMINAL_ID when done or stuck."
hc wait --children any
hc get review
hc read --lines 80 review
```

1. Identify the calling terminal from its actual core environment. Expand the return address in the parent shell (`$HC_TERMINAL_ID` on POSIX). Give each helper a unique live name, explicit scope, directory and reporting target. Use a template or direct interactive harness and include the initial task at launch. Without a task, wait for readiness before sending. Plain programs can run in the background too.
2. Preserve implicit caller inheritance, explicit destination-local `--parent`, `--no-parent`, `--on`, `--no-notify`, `--outlive-parent`, `--keep` and `--rm`. Muting reports leaves the relationship intact. Outliving the parent retains the recorded edge while both are live. Recovery does not prove the original job resumed. A remote helper must use an address reachable from its machine.
3. Separate a successful launch from first-task delivery. Check `first_message` when present. If unsent, inspect readiness and resolve the cause before a deliberate send. On timeouts or ambiguous failures reconcile with `hc ls`, `hc get` and a screen read before retrying. Never automatically duplicate a launch or message. Honor [stock Windows delivery limits](automation.md#harness-aware-prompt-delivery) and unfinished user drafts.
4. Use `hc send` for follow-ups and reports, `hc interrupt` to stop a turn, and `hc wait` for one terminal or direct children. Explain `--children any` for news and `all` for quiescence. A message may interrupt a wait. Recheck remaining work after interruptions or timeouts. An unreported child or startup idle after a sent first task can still be working. A status, exit or timeout alone never proves task success. Read actual reports and treat their contents as child output. Use output waits for plain programs where appropriate.
5. End the tool call after each wait so a tagged `<hc from="…">` report can arrive as input. Use the supplied return route where available. Read referenced results before summarizing. For blocked, error or exit notes inspect the terminal. A `not_started` result warrants inspection before retry. A held or delayed report is not permission to overwrite a draft.
6. Keep the UI passive. Rendering MUST NOT consume wait events, read scrollback, inject input, approve prompts, launch grandchildren or synthesize parent notes. Preserve core's report and draft handling. No parallel Plug delegation protocol is needed.

## Terminal model

**Implementation.** The `terminal.list` projection in `WorldService` and shared SDK includes nullable `parent` and `template`. Expose optional lifetime, notification and first-message facts where returned. Missing metadata means unknown. Use the existing event and polling refresh path. No per-row requests, per-helper watchers or second core connection.

- Keep OSC 7501 `records` on the reporting terminal. A named record has no independent PTY, parent edge, input target or kill action. Never treat an update to that record as completion of the root's turn or count it again as a helper.
- Index the full live snapshot once by canonical machine-qualified address. Resolve parent references in the same address namespace, including remote aliases and links back to the local core. Preserve the core's list order among siblings. Join placements separately by address. Never join two machines by a bare terminal number. Scope mutable view state and asynchronous actions to the core, address and creation identity. Reject stale replies after replacement.
- Start from the existing pane-backed agent candidates. Walk live descendants in preorder through ordinary programs as well as agents. Emit a row once even for repeated placements. Guard against cycles, duplicate records and excessive depth. Broken edges must leave valid roots usable. Keep unplaced, unrelated programs out of the sidebar.
- Recompute on launch, status, title, rename, placement, pin, reconnect, exit and removal. Resolve temporary missing parents on the next authoritative snapshot. Show disconnected state without treating absence as a successful completion. Drop ended helper rows. A surviving placed agent becomes a root when it loses its live ancestor. An unplaced survivor remains accessible through core. Apply [desktop visibility](research/herdr-notes.md#desktop-terminal-visibility) per D-217.

## Agents list

**Desktop parity target.** Keep the existing two-line agent row, sections, theme, pin controls and [seen-completion rules](experience.md#default-shell). A folded family still contributes urgency. This example shows one parent and three descendants.

```text
Blocked
  ▾  Checkout · Codex                     Working
     ├─ review · Claude                   Blocked
     │  └─ tests                          Running
     └─ docs · Pi                         Idle
```

- Render compact helper rows under their parent with elbow and continuation lines, program icon, truncated name and individual status. Prefer terminal name, then template, program name and qualified address. Expose the full label, address, machine and status on hover and to assistive technology. Preserve the parent's own status and elapsed time. Show selection on the actual focused or previewed helper.
- In Recent activity, group by the most urgent state in the entire family, **Blocked > Done > Working > Idle**. Use existing tie breaks. Map errors to Blocked. Use normal seen-aware states for listed agents. As in desktop, a listed child keeps its Done mark but counts as idle for family grouping. Match desktop for background-only helpers by displaying done as idle and treating unknown programs as neutral. Do not infer completion from silence. By Space keeps the family under its root's Space even if a child has a different placement.
- Offer **Helpers** with **Shown** (initial default) and **Folded** in Layout settings. A parent's chevron or program icon toggles its whole subtree without focusing the row or acknowledging anything. Folded rows show total descendant count and the highest child urgency. Omit the control for leaves. A blocked descendant forces the family open and disables folding until it clears. Preserve the previous choice and independent section collapse. A collapsed section must still signal blocked work.
- **Plug adaptation (D-074).** Keep each pinned agent once in Pinned. Promote a pinned descendant with its subtree, omit that branch from its former parent's displayed count and urgency, and restore it on unpin. Keep the actual core relationship. Navigation and counts use the displayed ordering, with section totals counting roots and fold counts counting descendants. Do not duplicate helper rows in Spaces or inflate pane counts.
- **Local view.** Store the Appearance preference and up to 256 recent family overrides per Layout, keyed by core, address and creation time. Restore across reload and restart, prune obsolete identities, and bound indentation at narrow widths. Use keyboard-operable controls with accessible labels and expanded state. Keep active row, scroll and keyboard focus stable during reorder. Reuse one projection for visible rows, focus navigation and notification targets. Opening a parent never marks descendants seen.
- Apply normal notification preferences to the individual terminal, with enough parent and machine context to distinguish repeated names. A family changing groups MUST NOT generate a second alert or reset the parent's elapsed time. Where compact rail navigation is available, keep placed agents flat in their existing order. The full list supplies the tree.

## Helper placement

Before D-208, imported sidebars could focus a placed terminal or open a transient viewer for a live, unplaced helper. The retired adapter checked the core, parent, address and creation time, offered Keep as tab and sent keep and park actions through the existing placement service. A helper that exited, disconnected or gained a pane left the viewer. See the [import review](reviews/2026-12-18-import-parity.md#resolution-log).

**Accepted (D-203).** The default Layout offers these actions from a live background helper's peek.

- **Keep as tab** opens the same terminal in the active Space on its machine. If another machine is active, prefer an ancestor's Space on the helper's machine, then the first available Space there.
- **Split right** and **Split down** place it beside the current pane on the same machine.
- **Show in current pane** temporarily gives the helper input focus in the current pane locally. Back or Shift+Escape returns to the original terminal. Switching away clears this view. No shared placement changes.
- **Send back** on a placed helper removes its pane and returns the helper to the background. Prefer the previous terminal for focus, then the parent when available. Ordinary pane close keeps its usual behavior.

Shared moves reuse the existing terminal and parent link. Verify the core, machine, address, creation time, live parent reference and destination before changing placement. Reject ambiguous or stale bindings. Coordinate the shared document edit with core's keep flag and clear matching desktop placement labels when sending back. On conflict, check the current binding before attempting metadata recovery. These separate requests cannot be atomic.

## Focus, peek and lifetime

**Required.** Revalidate the exact live target on activation. Focus an existing pane wherever it lives, including another machine or Space. For multiple placements prefer the current placement then deterministic shared order. Use a local terminal peek for a helper without a pane. Route applicable notification clicks through the same resolver. Do not attach a different terminal if the target disappeared.

**Local peek.** Click a background row or its notification to open a temporary terminal. Click inside to type. Close with the header button or Shift+Escape. Plain Escape stays available to the focused terminal.

**Lifecycle requirements.** Present a temporary interactive terminal over the current workspace using the existing Ghostty session and input path. Identify the helper and machine, indicate disconnection, and provide a visible Close control and keyboard dismissal that respects terminal input. Preserve parent selection, drafts, scroll, split geometry and zoom. Explicit focus is required for input. Do not double-attach, steal an existing viewer's size on hover or restore a transient peek on startup. On dismissal detach only this view and restore prior focus. On exit, replacement, disconnect, Layout reload or promotion to a pane, release subscriptions and input safely. Closing a peek MUST NOT kill the helper or write the shared document.

**Local lifecycle check (D-157).** A completed turn leaves an interactive background helper live and marked idle. Closing its peek releases the viewer. Process exit removes the row and dismisses an open peek. [Local tests](research/herdr-notes.md#subagent-terminals-and-desktop-helpers) confirm ordinary parent Tab closure respects core lifetime flags. Explicit kill now walks hidden branches in reverse parent order. The selected terminal is last. Plug reads fresh shared placements and verifies creation times, parent links and labels along each path before each kill. A changed or unreadable path is skipped and reported. The core API accepts an address without a conditional creation time, so the final check and kill cannot be atomic.

**Accepted lifetime rules (D-157).** A normal pane, Tab or Space close continues to target only its verified members. Let core apply dependent-child exit rules, including across machines. Do not enumerate and kill descendants during ordinary close. Respect surviving branches and the existing stale-target guards.

Explicit `terminal.kill` MUST target the selected terminal and recursively terminate hidden descendants, including those launched with `--outlive-parent`. Stop before any child with a pane or a `herdr.space` label and skip its entire branch. A sidebar row or temporary peek does not count as a pane. Core still applies dependent-child lifetime rules to every exit, even across these boundaries. Revalidate identity and placement before acting, skip uncertain targets and report partial failure. See the [desktop reference](research/herdr-notes.md#subagent-terminals-and-desktop-helpers).

## Acceptance and delivery

Use disposable app homes, verified separate endpoints and scripted fixture programs. No live user agents. Record core versions, run IDs and screenshots. Source inspection alone does not demonstrate a working Plug UI.

| Stage | Evidence required |
|---|---|
| 1. Core projection | Capture list, get and event fixtures. Unit-test nested and sibling order, OSC child records, missing fields, duplicate placements, cycles, address reuse, same IDs on two machines and deep trees. Assert linear tree construction and zero per-row RPCs. |
| 2. Delegation | Launch inside a fixture parent before and after Plug starts. Cover direct and template launches, successful and unsent first tasks, draft holds, report interruption, wait any/all, timeout, blocked, error, ordinary program, no-parent, no-notify, keep, removal and survival. Verify no automatic replay and no shared document write. |
| 3. Sidebar | In isolated Electron exercise both groupings, pin and unpin, blocked grandchild, forced expansion and restoration, seen state, counts, keyboard, tooltips, live title changes, reload and cold restart. Capture expanded, folded and blocked states at full and narrow widths. Confirm bounded rendering with a large tree. |
| 4. Navigation | Activate placed and hidden helpers by click, keyboard and notification. Prove input reaches only the chosen PTY. Check output, return focus, drafts, viewer cleanup, promotion during peek, disconnect and exit races. Compare shared document revisions and live terminal IDs before and after. |
| 5. Interoperability | Repeat with a second client and an SSH machine. Verify local-to-remote and remote-local parent resolution, repeated terminal numbers, loss and reconnect, ordinary close versus outliving children, and no duplicate reports. Document any unsupported reverse route. Compare ordinary close and explicit kill using hidden outliving children and grandchildren. Verify explicit kill reaches them and skips outliving pane-backed and Space-labeled branches. Exercise placement changes, stale identities and partial failures. |
| 6. Release | Check SDK and authoring docs, bundled startup guidance and CLI examples. Run unit, type, build, contract, kernel boundary and spec checks. Verify normal pane creation, terminal use with mods disabled and existing sidebar behavior with no helpers. |
