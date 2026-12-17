# Remote Space worktree review — 2026-12-17

- **Reviewer:** Codex
- **Commit reviewed:** Working tree based on d11df94
- **Scope:** D-078, specs 10 and 12, Git provider, sidebar, automation dispatch and sidebar fixture

## Summary

Both specs remain Partial. F-01 through F-06 are resolved in the shared working tree. Cross-host SSH remains unverified.

## Checks performed

Checked the accepted behavior, provider boundary, hc schema, test assertions and delivery gaps. Ran the provider against disposable Windows Git with a stand-in for machine.exec. No live terminals, SSH or Electron run in this review.

## Findings

### F-01 — Successful creation reported as target_gone

- **Severity:** Major
- **Where:** `app/packages/default-bundle/mods/git-worktrees/main.js` lines 62–72, 87–104
- **Finding and evidence:** Set plug.worktreeRoot to an absolute Windows directory ending in a backslash. Prepare adds a slash, then Git normalizes the doubled separator. Create returned target_gone even though git worktree list showed the new branch and checkout. A root ending in sub\\.. also failed. A plain root passed. The dialog stays on Create and offers another write.
- **Proposed resolution:** Normalize the destination using target path rules and compare canonical paths on the target. Once add succeeds, preserve the path and offer read-only recovery even if subsequent verification fails. Test all three roots and a dropped post-add lookup. Assert exactly one add.
- **Needs owner decision:** No

### F-02 — Open trusts a stale checkout list

- **Severity:** Major
- **Where:** `app/packages/default-bundle/layouts/default.js` lines 2200–2220, 2241–2244
- **Finding and evidence:** Open checks only that the source Space key still exists. It matches against the menu snapshot and passes the old folder directly to spaceNew. If another client removes the checkout and reuses the directory, Plug can launch a Space in unrelated files. The provider's entry check is bypassed.
- **Proposed resolution:** Revalidate the selected checkout against the source repo on the same machine after selection, then recheck the source and match Spaces against fresh data. Test replacement by an ordinary directory while the chooser is open. Expect no launch or focus change.
- **Needs owner decision:** No

### F-03 — Fixture cannot distinguish local Git from remote Git

- **Severity:** Minor
- **Where:** `app/scripts/sidebar-notifications.mjs` lines 218–250
- **Finding and evidence:** Both cores can read the same absolute repository path and configuration. The remote terminal address proves launch routing. A regression running Git locally could still pass every assertion.
- **Proposed resolution:** Record and assert machine.exec destination and Git arguments for discovery, preview, add and reopen. Fail on local provider execution for this case. Retain separate-host SSH as an outstanding check.
- **Needs owner decision:** No

### F-04 — Named remote worktree CLI methods always fail

- **Severity:** Major for automation, independent of sidebar support
- **Where:** `app/src/main/automation-dispatch.ts` lines 366–369, `app/src/shared/automation.ts` lines 115–118
- **Finding and evidence:** Despite the machine parameter, dispatch rejects every non-null machine before invoking the provider. Remote list, create and open are unavailable through these methods. The parity table's remote evidence comes from sidebar operations.
- **Proposed resolution:** Forward explicit remote machine arguments for supported methods, preserve the local-only remove guard and distinguish provider checks from CLI checks in the tracker. Test each named command against a disposable peer, including disconnected refusal without local fallback.
- **Needs owner decision:** No

### F-05 — Existing branch can silently become a detached checkout

- **Severity:** Major
- **Where:** Git provider main.js worktree.prepare and worktree.create, default.js SpaceWorktree Create handler
- **Finding and evidence:** In disposable Windows Git via a machine.exec stand-in, create a branch and tag both named stale. Preview stale, delete just the branch, then confirm. Prepare returned ref stale and branch null. Git accepted the remaining tag and create returned a detached checkout. The UI compares against the returned checkout, losing the requested branch. The tag could point to different code.
- **Proposed resolution:** Preserve the intended local branch across preview and confirmation. Verify the exact local ref immediately before add and compare the result against the intended branch before opening. On a post-add mismatch show the path for recovery without retrying. Retain arbitrary ref support for explicit CLI calls. Test a same-name tag at a different commit and branch deletion during preview.
- **Needs owner decision:** No

### F-06 — Local removal misses active Spaces reached through a junction

- **Severity:** Major
- **Where:** Git provider main.js resolveCheckout and worktree.remove
- **Finding and evidence:** Created a disposable clean linked checkout and a Windows directory junction to it. With a simulated local Space and live terminal both using the junction as cwd, remove reached git worktree remove for the real path whether invoked with the junction or real path. The test intercepted the destructive command. Using the real path throughout returned conflict. Git resolves the checkout while the active-use guard compares only path strings.
- **Proposed resolution:** Compare filesystem-resolved local identities for the target and active folders, including descendants and both launch and foreground cwd. Preserve lexical checks and refuse ambiguous removal. Test both target spellings and assert no remove command. Keep remote removal disabled.
- **Needs owner decision:** No

## Questions and fact corrections

None. The original verification note identifies the same-host and CLI coverage limits.

## Resolution log

Follow-up review of the working tree at 8cbc6f8 on 2026-12-17 confirmed the four fixes in source and regression fixtures. The targeted worktree-provider, worktree-paths and automation-dispatch suites passed all 16 tests. The two additional provider probes above reproduced F-05 and F-06. No Electron or cross-host run in this pass.

F-01 through F-04 are resolved in the working tree. The Windows sidebar run `plug-sidebar-mxs1cjdn-ydjpt`, packaged automation with `remoteWorktreeLifecycle: true`, and 94 unit tests passed. Both integration runs used separate cores on the same host. Cross-host SSH remains unverified.

| Finding | Fix and regression evidence |
|---|---|
| F-01 | The target path helper normalizes Windows roots, and the provider keeps an acknowledged destination available for read-only recovery. Real Windows Git passed the plain, trailing-backslash and parent-component roots. An injected post-add lookup failure returned the destination with exactly one add. |
| F-02 | The chooser resolves the live checkout root and common Git directory against a fresh list before selecting or launching a Space. Replacing a listed checkout with a plain directory produced `target_gone` and preserved the active Pane and terminal count. |
| F-03 | The peer fixture rejects local provider Git and checks logged `machine.exec` destinations and argument arrays for discovery, preview, add and reopen. It observed one add. |
| F-04 | The packaged CLI passed named remote list, create and open. It rejected remote remove and refused list, create and open after peer removal, with no local checkout created. |

The base checkout does not contain the earlier Git provider, automation dispatcher, affected sidebar UI or their lifecycle specs. The Windows path helper and its standalone tests can be committed independently with this review record. The integration edits share those pre-existing uncommitted files.

### F-05 and F-06 implementation

- **F-05 resolved.** The preview carries the intended branch into creation. An existing branch requires an exact local ref check, and a checkout on a different branch or detached HEAD preserves its path for recovery without opening. The real-Git unit test used a tag at a different commit, observed no add after branch deletion, and verified an explicit CLI-style tag ref still works. The isolated Windows sidebar run `plug-sidebar-mxs3xx38-3ka88` refused creation after deletion while the preview was open.
- **F-06 resolved.** The removal guard compares lexical and filesystem-resolved directory identities. Junction tests cover checkout and junction target spellings and use a saved Space folder, launch cwd and foreground cwd independently. No Git remove ran. The packaged CLI fixture also recorded `worktreeJunctionRemovalRefused: true`. Remote removal still returns unavailable.

Build, typecheck, 98 unit tests, isolated sidebar, kernel-boundary contract, portable packaging and packaged automation passed. The F-06 path helper and its independent tests can be committed here. The provider, host API, sidebar, packaged test fixtures and delivery records overlap the pre-existing unpublished implementation.
