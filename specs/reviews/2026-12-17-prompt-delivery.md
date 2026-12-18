# Automation input review — 2026-12-17

- **Reviewer** Codex
- **Commit reviewed** Working tree over d11df94
- **Scope** D-067, CLI delivery, provider admission and native regression coverage

## Summary

The public prompt refuses unsafe sends as specified. Two adjacent input methods can still submit unintended input. Fix these before treating agent input as reliable. Keep the stock core restriction in place.

## Checks performed

- [x] Compared [automation requirements](../automation.md#terminal-and-agent-operations), [provider ownership](../decisions.md), [parity](../automation-parity.md) and [native evidence](../research/herdr-notes.md#windows-prompt-submission-2026-12-17).
- [x] Ran typecheck and 74 unit tests. Exercised the real dispatcher, schema validator and WorldService with a fake core and renderer. Inspected the existing native results without rerunning a live agent.

## Findings

### F-01 — Agent keys can reach a replacement program

- **Severity** Major
- **Where** `app/src/main/automation-dispatch.ts:347-357`, `app/src/main/world-service.ts:749-778`
- **Evidence** The renderer returns a previously fresh OSC report. Replace the agent with a shell on the same terminal before the reply is consumed. The dispatcher still calls `terminal.keys` with Enter and returns delivered. The document recheck only verifies the address. No agent identity is bound to the write.
- **Proposed resolution** Refuse stale and replaced targets. If the transport cannot bind the intended recipient, expose that limitation in capabilities and refuse agent-specific keys. Preserve explicit pane keys. Add a same-address replacement regression with zero writes.
- **Needs owner decision** No

### F-02 — Literal text can submit a command

- **Severity** Major
- **Where** `app/src/shared/automation.ts:69`, `app/src/main/automation-dispatch.ts:370-379`
- **Evidence** The public schema accepts `literal\r`. The dispatcher and service sent hex `6c69746572616c0d` and returned delivered. The last byte is Enter on ordinary terminal input. This violates the no-submit contract. The existing CLI fixture only tries printable text.
- **Proposed resolution** Reject unsafe control bytes including CR and LF before effects when literal insertion cannot be guaranteed. Keep intentional byte sequences in the explicit raw API. Verify with a line-reading fixture.
- **Needs owner decision** No

### F-03 — Multiline corruption passes the native probe

- **Severity** Major for enabling multiline delivery
- **Where** `app/scripts/codex-prompt-native.mjs:93-111`, `app/packages/default-bundle/mods/harness-support/prompt.mjs:23-36`
- **Evidence** The existing Windows Codex 0.178.0 multiline result reports one matching request and `intact: false`. The probe checks integrity only for single lines and hardcodes the sequence outside the policy. The planner accepts multiline input based on bracketed mode alone. The public method currently refuses all stock-core prompts, so this does not corrupt live prompts through that method.
- **Proposed resolution** Require exact payload equality for a passing delivery test. Clearly separate diagnostic runs from acceptance. Test the shared planner and require evidence of multiline preservation before allowing this combination.
- **Needs owner decision** No

## Questions and fact corrections

None. The recorded native limitation remains accurate.

## Resolution log

- **F-01 resolved.** Stock-core `agent.send_keys` is advertised as unavailable and never dispatches terminal keys. A regression covers the replacement shell at the same address. Explicit `pane.send_keys` still reaches its terminal.
- **F-02 resolved.** Literal text validation rejects control characters, including CR and LF. The packaged line reader received only the intended printable line after an explicit raw CR.
- **F-03 resolved.** The native probe executes the shared planner and requires an exact payload match for acceptance. The Windows Codex multiline policy rejects delivery before input. A separate diagnostic reproduced the missing line break and recorded failed acceptance.

Typecheck, 82 unit tests, the portable build, the packaged automation suite, and the kernel boundary contract passed. The native single-line probe passed. The multiline acceptance probe failed at the intended preflight, and the isolated diagnostic completed. See [verification](../research/plug-app-verification.md#prompt-delivery-review-follow-up). No herdr-core changes were made.
