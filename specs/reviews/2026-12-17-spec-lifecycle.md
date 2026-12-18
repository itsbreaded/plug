# Spec lifecycle review — 2026-12-17

- **Reviewer** Codex
- **Commit reviewed** Working tree over d11df94, including concurrent launcher work
- **Scope** Index, roadmap, registers, agent entry points and verification records for specs 01–12

## Summary

The index covered the numbered specs. Delivery status lagged the packaged implementation and some reviews contradicted their resolution logs. No feature implementation is approved by this review.

## Checks performed

Compared requirements, status and recorded evidence. Checked ownership, local links and file placement. Reviewed earlier test results without rerunning every feature suite.

## Findings

### F-01 — Roadmap missed delivered increments

- **Severity** Major
- **Where** [Delivery register](../roadmap.md#delivery-register)
- **Evidence** Packaged automation and harness discovery runs existed while the roadmap still described future work. Selection Phase 1 lists more acceptance cases than its recorded run.
- **Proposed resolution** Track coverage and gaps separately for every spec.
- **Needs owner decision** No

### F-02 — Agents lacked a consistent maintenance check

- **Severity** Major
- **Where** [Agent instructions](../../AGENTS.md#agent-responsibility) and [automation review](2026-12-17-automation.md#resolution-log)
- **Evidence** Onboarding paths disagreed on read order. The automation log still called addressed findings open. No check compared changed product files to the register.
- **Proposed resolution** Give each implementing agent responsibility for lifecycle updates and run change checks before handoff and in CI.
- **Needs owner decision** No

## Questions and fact corrections

None. Existing decisions and verification records supplied the evidence.

## Resolution log

- F-01 addressed by D-071. Specs 10 and 11 remain Partial, including the newly recorded D-072 launcher results. Spec 08 retains its acceptance gap.
- F-02 addressed by D-073. The Windows working tree passed `npm.cmd --prefix app run check:specs`, all 89 unit tests, typecheck and the isolated contract (`plug-contract-mxrx0jkr-tqgrc`). `actionlint .github/workflows/specs.yml` passed locally. Hosted execution remains unverified.
- In a disposable Git repository the check accepted a clean baseline, rejected new automation code without documentation, rejected an unrelated spec 09 note, accepted matching spec 10 evidence, and rejected an unindexed spec. Automatic checks cannot establish the truth of free-text claims or attribute shared files to an individual agent.
