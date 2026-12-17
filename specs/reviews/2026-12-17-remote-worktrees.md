# Remote Space worktree review — 2026-12-17

- **Reviewer:** Codex
- **Commit reviewed:** Working tree based on d11df94
- **Scope:** D-078, specs 10 and 12, Git provider, sidebar, automation dispatch and sidebar fixture

## Summary

Both specs remain Partial. No blocker or owner decision. The recorded same-host run covers the happy path. Fix F-01 and F-02 before repeating the sidebar checks on a separate SSH host. F-04 concerns the separate automation surface.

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

## Questions and fact corrections

None. The original verification note identifies the same-host and CLI coverage limits.

## Resolution log

F-01 through F-04 open for the implementing agent.
