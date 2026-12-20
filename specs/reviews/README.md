# Spec reviews

Review passes by another agent (or a human) after the initial specs and after major spec changes. The goal is to find gaps, contradictions, unverified claims and bad boundaries **before** they become code or decisions.

## Ground rules

- Reviews do **not** silently change [accepted decisions](../decisions.md). If a review disagrees with an accepted decision, raise a new OQ or propose a superseding decision to the owner.
- Verify factual claims about herdr-core / herdr / herdr-app / MultiAgent against the sources recorded in [research notes](../research/herdr-notes.md), or correct them with evidence there. Never modify the reference repositories.
- Review findings are written down, not just discussed. Findings are worked out in small changes, each referencing its finding ID.
- If a finding needs a product answer, it goes to the owner via [open questions](../open-questions.md) with a proposed default; do not pick one.
- Keep IDs stable: `F-nn` for findings (within a review file), `OQ-nnn` / `D-nnn` for the global registers.

## How to review

1. Read [AGENTS.md](../../AGENTS.md), then every file under [specs/](../README.md).
2. Check, at minimum:
   - **UI requirements:** verify that feature specs reference applicable project guidelines and that bundled UI specs require the shared UI library and style guide under the [spec-writing guidance](../README.md#where-changes-belong).
   - **Accuracy:** every accepted decision is captured faithfully in `decisions.md` and in the specs that depend on it; no owner statement was dropped or changed.
   - **Consistency:** specs do not contradict each other or AGENTS.md; IDs referenced (`D-…`, `OQ-…`) exist and are used consistently; no duplicated normative rule with a second home.
   - **Boundary:** the kernel/mod split follows the accepted rules and the mechanism-vs-policy rule; proposed items are marked Proposed; nothing in the kernel charter knows what a Space, Layout or Session is.
   - **Facts vs. proposals:** anything claimed about the references is backed by `research/herdr-notes.md` or marked as unverified/assumption.
   - **Gaps:** missing owner input, unanswered blocking OQs, features with no owner in the layer map, restore/storage windows where two components both claim authority, places where the harness/developer workflow would break.
   - **Testability:** is each Accepted requirement stated so a future test could prove it?
   - **Links:** relative links resolve; file references exist.
3. For factual questions, try to resolve with the sources first (`hc --help`, `hc schema`, read-only reference repos, public docs). Record evidence in `specs/research/herdr-notes.md`.
4. Write the review file `specs/reviews/YYYY-MM-DD-<scope>.md` using [TEMPLATE.md](TEMPLATE.md). One finding per issue; state severity, location, evidence and proposed resolution. Distinguish "fix directly" from "needs owner decision".
5. Work out the findings:
   - Spec corrections that do not change accepted decisions: apply in a small commit referencing `F-nn`.
   - Questions for the owner: add/update OQs, with proposed defaults.
   - Decisions the owner makes: add `D-nnn` to `decisions.md`, mark any resolved OQs, update specs that referenced them.
   - Update the review file's resolution log with what was done (commit/decision/OQ) as findings are closed.
   - Apply the [spec lifecycle](../README.md#spec-lifecycle) to affected [delivery rows](../README.md#delivery-register). Link open blockers and reconcile earlier summaries with the resolution log. A fixed finding closes only its own scope.

## Findings that block

A `Blocker` finding means later work that depends on that part of the spec should pause until it is resolved. The review file's summary should name blockers explicitly.

## Reference review files

Add review files here as they happen. `specs/README.md` does not need a new row per review; the `reviews/` folder is the index. Keep the folder flat: one file per review pass.
