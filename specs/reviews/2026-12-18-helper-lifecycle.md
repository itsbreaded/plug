# Spec review of hc helper lifecycle, 2026-12-18

- **Reviewer** Codex audit subagent with independent checks by the parent
- **Commit reviewed** `1f8e8bf`
- **Scope** [Spec 14](../subagents.md), D-156 and D-157, default and translated Layouts, terminal selection and launch guidance

## Summary

The local default sidebar and lifecycle checks passed. Two major and two minor findings remain open. Prioritize the stale kill target before adding more callers. No owner decision or specification blocker identified.

## Checks performed

- [x] Decisions, cross-spec requirements and delivery status
- [x] Kernel and Layout ownership, reference sources and [probe evidence](../research/herdr-notes.md#subagent-terminals-and-desktop-helpers)
- [x] Reproduction paths, testability and remaining coverage

## Findings

### F-01 Stale kill can target a replacement

- **Severity** Major
- **Where** `app/src/main/world-service.ts:1446-1468`
- **Finding** The action accepts an address. Its identity check starts after dispatch. An earlier selection can already refer to a different terminal by then.
- **Evidence** A mock replaced peer/t1 created at 100 with peer/t1 created at 200 before dispatch. Passing the old selection still issued a kill for the replacement. Existing tests cover replacement during the walk.
- **Proposed resolution** Carry the selected core, machine identity where available and creation time from the caller. Reject mismatches before planning or pruning. Keep the per-call guards and add a regression asserting zero destructive calls.
- **Needs owner decision** No

### F-02 Imported helper clicks fail

- **Severity** Major
- **Where** `app/packages/default-bundle/mods/mod-compat/desktop.js:117-186`, `view.js:434-439`, `importer.js:145-148`
- **Finding** The installed desktop sidebar dispatches `pane.focus` or `terminal.peek` with a terminal address. The compatibility dispatcher rejects both forms.
- **Evidence** Both calls threw unsupported-action errors in independent dispatch probes. The importer copies that dispatcher into editable plugins. The default Layout has its own working handler.
- **Proposed resolution** Route both commands and helper notifications through a shared live-target resolver. Exercise both placements in preview and fresh imports. Preserve already customized packages.
- **Needs owner decision** No

### F-03 Duplicate placement can switch Spaces

- **Severity** Minor
- **Where** `app/src/renderer/src/app/world-utils.ts:118-151`, `store.ts:479,2272`
- **Finding** Focus and notification clicks can select an earlier pane even when the current pane already shows the terminal.
- **Evidence** A two-Space fixture returned the first placement. The resolver receives no current selection.
- **Proposed resolution** Prefer the current matching placement, then fall back to shared order. Test both entry points.
- **Needs owner decision** No

### F-04 Missing delegation guidance

- **Severity** Minor
- **Where** `app/skills/plug/SKILL.md:14-25`, [launch and coordination](../subagents.md#launch-and-coordination)
- **Finding** The guide explains pane splits and prompting but omits the core workflow for independently visible children.
- **Evidence** Only a native prompt test includes the Codex `--no-daemon` option. The installed `hc --skill` requires it for Codex commands to run inside hc.
- **Proposed resolution** Document template discovery, interactive background launch, parent routing, first-task verification and reply collection. Include a discovery test.
- **Needs owner decision** No

## Questions added or updated

None.

## Fact corrections

The TUI and desktop roles are distinguished in the [reference notes](../research/herdr-notes.md#subagent-terminals-and-desktop-helpers).

## Resolution log

F-02 sidebar clicks now route to an existing pane or a transient helper preview. See [import navigation checks](2026-12-18-import-parity.md#resolution-log). Notification routing and separate preview-mode helper checks remain open. F-01, F-03 and F-04 remain open.
