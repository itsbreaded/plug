# Spec review — External automation — 2026-12-17

- **Reviewer** Codex
- **Commit reviewed** Working tree
- **Scope** [Automation](../automation.md), [parity tracker](../automation-parity.md) and OQ-038 through OQ-040 plus OQ-005

## Summary

At review time OQ-038 gated implementation and F-01 blocked automated close. See the [resolution log](#resolution-log) for the subsequent decisions and fixes. D-010 still requires harness parity for release.

## Checks performed

- [x] Compared the proposals with D-010, D-026, D-036, D-055 through D-057 and D-060.
- [x] Checked ownership, gaps and fault tests against the referenced WorldService paths.
- [x] Compared all 102 operation names with the pinned Herdr schema using PowerShell Compare-Object. No differences. Checked hc help and schema.
- [ ] Runtime fault injection and packaged verification remain implementation work.

## Findings

### F-01 — A failed close attempt can supply the terminal for a later kill

- **Severity** Blocker for automated close
- **Where** `app/src/main/world-service.ts` lines 585–615 and 914–977, automation shared structure
- **Finding** Pane, Tab and Space close retain cleanup IDs outside the retry callback.
- **Evidence** If another client moves the target and the first write conflicts, a retry can return unchanged for the missing target. The handler then kills terminals captured before the conflict. A retry can also collect newly added descendants.
- **Proposed resolution** Bind the original membership including terminal identities before retrying. Return cleanup IDs only from the acknowledged removal. On a miss or changed membership, return a structured failure without killing anything. Inject both races and assert zero kills and survival of the moved terminal. Cover the shared UI path too.
- **Needs owner decision** No. This implements the proposed close contract.

### F-02 — Split can run a command even when the structural change fails

- **Severity** Major
- **Where** `app/src/main/world-service.ts` lines 840–880, automation targeting and state
- **Finding** The initial pane lookup rejects missing panes, but another client can change the target after lookup. A failed split may still have run arbitrary argv.
- **Evidence** The split path calls runTerminal between the initial lookup and splitPaneNode. Killing the child cannot undo a command that already ran. The commit callback checks pane ID without comparing its original terminal binding.
- **Proposed resolution** Revalidate ancestry and terminal binding on each commit attempt. Test a stale initial selector with a command that writes a marker and expect no launch. For a second test, wait for the marker and replace the target before commit. Report the launch even after successful cleanup and advise against automatic retry. Test lost acknowledgement separately.
- **Needs owner decision** No.

### F-03 — Separate existing Space ordering from outstanding parity evidence

- **Severity** Minor
- **Where** OQ-040 and tracker rows for workspace.move, workspace.move_block and tab.move
- **Finding** The approval summary predates the current Space ordering evidence.
- **Evidence** D-060, [desktop ordering notes](../research/herdr-notes.md#plug-automation-characterization) and WorldService.actionSpaceMove cover within-machine single-Space movement.
- **Proposed resolution** Reuse that path. Keep CLI and desktop round-trip verification pending and test block moves and Tab moves separately.
- **Needs owner decision** No new question. OQ-040 still covers exceptions.

## Questions added or updated

None. Existing questions cover the choices. For OQ-039, specify whether validated settings, theme, Layout and child-window actions are included. The current proposed default omits them. For OQ-005, test install twice, provider reload and uninstall against fixture configs containing existing hooks. Preserve unrelated edits.

## Fact corrections

None to the reference notes. The tracker measures inventory coverage only.

## Resolution log

- D-062 through D-065 record the owner-delegated decisions after review.
- F-01 and F-02 were addressed in the shared action path. The [fault tests](../../app/tests/automation-structure.test.ts) cover lost commit acknowledgements, rebound split targets and close retries with moved or added panes.
- F-03 reuses the D-060 move path. The packaged test verifies the resulting CLI order and unchanged terminal bindings. Desktop round-trip evidence is still tracked separately.
