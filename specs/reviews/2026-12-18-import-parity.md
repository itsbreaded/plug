# Imported plugin behavior review, 2026-12-18

- **Reviewers** Codex and independent import audit agent
- **Commit reviewed** b7bb0ac
- **Scope** Spec 05, generated plugin templates in app/packages/default-bundle/mods/mod-compat, supplied desktop mods and herdr.d.ts.

## Summary

Files & Git now keeps its instance across navigation. Other fixed layout panels still lose state. The highest priorities are draft recovery and avoiding unintended view resets. See the [resolution log](#resolution-log) for the follow-up implementation and remaining verification.

## Checks performed

- [x] Compared D-179, D-184 and D-185 with the templates and [desktop evidence](../research/herdr-notes.md#editable-import-exercise).
- [x] Checked plugin ownership, prior helper findings and [delivery status](../roadmap.md#delivery-register).
- [x] Exercised generated modules with synthetic data. No live credentials, processes on peers or user terminals were used.

## Findings

### F-01 Fixed panels reset during navigation

- **Severity** Major
- **Where** panel.js:60-99 and main.js:20-106, multiagent-jira/main.js:99,135-140,377-386 and changes/main.js:94-104,145-150.
- **Evidence** Changing only the address replaces the placement dependency for Jira and Changes. Cleanup disposes the old view. The generated Jira change handler stored a synthetic reply, then fresh initialization produced an empty draft map. Changes intentionally clears its commit text on directory or machine change. Plug can also clear it between panes in the same directory.
- **Proposed resolution** Keep persistent layout slots alive and update workspace context separately. Preserve per-pane and overlay identity. Test same-directory pane switching with an unfinished commit and a Jira reply, including a return from another Space.
- **Needs owner decision** No.

### F-02 Missing files hide Obsidian drafts

- **Severity** Major
- **Where** herdr.d.ts:26-29, view.js:378-389, app/src/main/plugin-host.ts:185-194 and multiagent-git/obsidian.js:553-587.
- **Evidence** Local open rejects missing paths. The generated vault returned zero draft cards on simulated ENOENT and one on the desktop null result. An unsaved draft can disappear from the list after an external delete or rename. This does not prove deletion of the buffer.
- **Proposed resolution** Translate confirmed missing paths to null in the adapter. Keep permission and transport errors distinct. Test local and peer rename, denial and recovery.
- **Needs owner decision** No.

### F-03 New tab cannot identify installed agents

- **Severity** Major
- **Where** desktop.js:81-88, new-menu/main.js:69-103 and herdr.d.ts:34-38.
- **Evidence** A synthetic running agent yielded no installed choices. The adapter infers availability from running terminals, omits installed and truncates launch arguments. Empty results leave the checking label visible.
- **Proposed resolution** Use per-machine discovery and the full launch recipe. Check installed but idle, unavailable and empty states.
- **Needs owner decision** No.

### F-04 Imported command palette entries disappear

- **Severity** Major
- **Where** importer.js:130-131, panel.js:32-56, view.js:403-406,602-607 and multiagent-tabs/mod.json:10-35.
- **Evidence** The generated plugin exports panels only. Even though guests wait on nextCommand, desktop palette entries such as Open Explorer and Next repository have no corresponding imported command registration.
- **Proposed resolution** Translate palette entries to plugin commands and route them to the intended live copy. Test a hidden Files & Git panel and a shortcut arriving before the listener starts.
- **Needs owner decision** No.

### F-05 Local Git timeouts disappear

- **Severity** Major
- **Where** view.js:356-376, app/src/main/plugin-host.ts:214-229, multiagent-git/git.js:105-107 and herdr.d.ts:11-14.
- **Evidence** A synthetic fetch with a 300000 ms timeout reached host.run with only executable, arguments and directory. A stalled local process can keep the view busy.
- **Proposed resolution** Use cancellable local execution with the desktop default and cap. Test cancellation and recovery with a disposable slow command.
- **Needs owner decision** No.

### F-06 Shared state does not notify readers

- **Severity** Major
- **Where** herdr.d.ts:530-533, view.js:138,350-355 and multiagent-tabs/main.js:273.
- **Evidence** setShared wrote storage and requested zero redraws. The desktop invalidates every view. Sibling badges can remain stale until an unrelated redraw. Separate imports also use different storage prefixes.
- **Proposed resolution** Invalidate sibling subscribers on changed values and test the Jira badge without polling. Keep cross-package sharing separate from this fix under [OQ-028](../open-questions.md#oq-028--plugin-dependency-and-import-model).
- **Needs owner decision** No for sibling updates.

### F-07 Inactive windows keep polling

- **Severity** Minor
- **Where** view.js:320-324 and multiagent-git/context.js:121,171.
- **Evidence** The adapter always reports visible and active. Files & Git uses those flags to skip scans. This is source evidence, without a measured performance impact.
- **Proposed resolution** Reflect actual visibility and focus. Verify polling pauses and resumes while pending reads still finish.
- **Needs owner decision** No.

### F-08 Unsupported navigation actions

- **Severity** Major
- **Where** desktop.js:137-186, multiagent-tabs/main.js:239, sheet-tabs/main.js:287 and agents/main.js:170,202,320,364.
- **Evidence** Direct dispatch rejected tab.move, focus of another pane, terminal.peek and terminal.keep. The latter cases overlap [helper review F-02](2026-12-18-helper-lifecycle.md#f-02-imported-helper-clicks-fail).
- **Proposed resolution** Resolve machine-qualified destinations and test tab dragging, focus and helper placement against disposable documents. Reuse the existing helper review for duplicate cases.
- **Needs owner decision** No.

## Questions added or updated

No new product decisions. The review covers existing behavior and leaves OQ-028 open.

## Fact corrections

The [research record](../research/herdr-notes.md#editable-import-exercise) distinguishes the generated module probes from UI testing.

## Resolution log

Implemented in the follow-up to 7037b8e. See [module probes](../research/herdr-notes.md#editable-import-exercise) and the [isolated import exercise](../../app/scripts/mod-import.mjs).

- F-01. Persistent slots update in place. Tests distinguish pane-bound headers. A synthetic Jira reply survived navigation. Live Jira posting remains outside this check.
- F-02. Local missing text and verified peer file absence map to null. Denied access rejects. The generated vault probe recovered the missing draft card.
- F-03. Discovery returns complete launch recipes and availability, caches per core and machine, and retries failures. Checked the New Tab menu and simulated peer results.
- F-04. Generated plugins expose manifest commands for mounted views. Open Explorer revealed a hidden panel. External desktop keybindings are not imported.
- F-05. Local execution now forwards deadlines. The host test stopped a stalled process. The adapter also supplies the default deadline to peer execution.
- F-06. Shared writes redraw subscribers within an import. Separate user packages retain independent namespaces.
- F-07. Visibility and focus come from the guest window document. Tests cover hidden state and listener cleanup. Minimized-window performance remains unmeasured.
- F-08. Checked tab dragging and helper placement in a fresh import. Unit tests cover machine routing, missing targets and preservation of desktop fields. See [helper review](2026-12-18-helper-lifecycle.md#resolution-log) for remaining notification work.
