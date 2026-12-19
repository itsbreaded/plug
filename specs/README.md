# Spec index

Agents follow [AGENTS.md](../AGENTS.md#agent-responsibility) from discovery through handoff. Apply the [lifecycle](#spec-lifecycle) and [file placement rules](#where-changes-belong) without waiting for a documentation request.

These specs define Plug's scope, contracts, and intended behavior. For delivery status and remaining work, see the [roadmap](roadmap.md); for binding choices and unresolved tradeoffs, use the registers below.

## Numbered reading order

Start with 01–03, then read the area you are changing. Numbers order the index by dependency, not delivery status; file paths stay stable.

| No. | Spec | Owns |
|---|---|---|
| 01 | [Glossary](glossary.md) | Shared vocabulary: Kernel, Mod, Machine, Space, Tab, Pane, Terminal, Harness |
| 02 | [Product](product.md) | Goals, scope, owner workflow, non-goals |
| 03 | [Architecture](architecture.md) | Kernel boundary, terminal subsystem, trust, recovery |
| 04 | [herdr-core integration](herdr-core.md) | Terminal and Space interoperability, machines, SSH, harness integration |
| 05 | [Mods](mods.md) | Layout, Plugin, and Theme contracts and lifecycle |
| 06 | [Storage and restore](storage-and-restore.md) | Persistence, layout restore, [automatic recovery and hibernation](storage-and-restore.md#session-restoration) |
| 07 | [Default experience](experience.md) | Bundled layout, menus, keybindings, settings, notifications |
| 08 | [Terminal selection and copy](terminal-selection.md) | Selection, clipboard, scrollback gestures, copy mode |
| 09 | [Terminal viewport](terminal-viewport.md) | Pane focus, Tab/Space return, cold load, reconnect viewport |
| 10 | [External automation](automation.md) | CLI, local API, caller targeting, Herdr parity, mod commands and delivery tests |
| 11 | [Harness self-discovery](harness-discovery.md) | How agents learn about Plug at startup and discover live commands and mod authoring |
| 12 | [Space creation and sidebar actions](space-actions.md) | Directory inheritance, one-click creation, Space menus, colors and worktrees |
| 13 | [Desktop distribution and updates](distribution.md) | GitHub builds, installer releases and desktop updates |
| 14 | [Subagents](subagents.md) | Core child terminals, delegation, nested Agents rows, helper focus, peek and lifetime |

## Planning and governance

| Document | Use it for |
|---|---|
| [Roadmap](roadmap.md#delivery-register) | Current delivery state, evidence and next work for every numbered spec |
| [Files & Git migration](files-git.md) | Optional user plugin migration and acceptance plan for spec 05 |
| [Automation parity](automation-parity.md) | Operation-level coverage and exceptions for spec 10 |
| [Decisions](decisions.md) | Binding decisions (`D-nnn`); supersede rather than rewrite |
| [Open questions](open-questions.md) | Unsettled choices (`OQ-nnn`, `OQ-Tnn`), proposed defaults, resolved-question history |
| [Reviews](reviews/README.md) · [Template](reviews/TEMPLATE.md) | Review workflow and findings |

## Research and verification, oldest first

1. [Herdr reference notes](research/herdr-notes.md) — herdr-core, herdr TUI, herdr-app desktop home, and MultiAgent source evidence.
2. [Windows terminal spike](research/windows-terminal-spike.md) — terminal engine and image workflow experiments.
3. [Plug app verification](research/plug-app-verification.md) — dated implementation evidence, test results and limitations across releases.
4. [Windows session recovery fixture](research/windows-session-recovery.md) — native OSC 7577 coverage and remaining placement checks.

## Spec lifecycle

**Accepted (D-071).** The [delivery register](roadmap.md#delivery-register) owns current progress. This index owns stable numbers and reading order. Each spec owns its requirements and acceptance criteria. A decision accepts a requirement. Only evidence verifies delivery. A verified refusal of an unavailable feature still leaves a delivery gap.

| State | When to use it |
|---|---|
| Reference | A standing definition or design guide with no completion milestone. Track its deliverable requirements in the relevant feature rows. |
| Proposed | The scope awaits a decision. Link the question or proposal. |
| Planned | Accepted work has no implementation yet. Identify the first check or task. |
| In progress | Work has begun. Identify the current slice and next checkpoint. |
| Partial | Some behavior works. Link the evidence and name the remaining accepted scope. |
| Blocked | No further progress on this scope until a named issue is resolved. Link the blocker and state what unblocks it. |
| Verifying | The implementation exists and acceptance checks remain. List the outstanding checks. |
| Verified | All accepted scope passed the required checks after the last relevant change. Link dated evidence. |
| Deferred | Work is deliberately postponed. Record the reason and trigger for revisiting it. |
| Superseded | The scope has a replacement. Link the successor and retain the old number and history. |

1. **Create.** Extend the owning spec first. For a new area add a unique number and stable file to this index and a matching register row in the same change. Link the decision or question, define observable acceptance criteria and name dependencies. Supporting inventories belong under their parent spec.
2. **Start and evolve.** Read the row, current decisions, relevant questions and unresolved review findings. Update the row when work starts or scope changes. For mixed work, keep the parent Partial and identify the active or blocked slice in the next-work column or a linked checklist. Only pause dependent work. Preserve prior evidence and immutable decisions.
3. **Hand off.** Update the review date, completed scope, evidence and next concrete step, including any failed or skipped checks. Reconcile dependent specs, parity tables, review resolution logs and OQs. Update only affected rows. A new date means someone reviewed the row against evidence.
4. **Close.** Apply [Verification and Done](../AGENTS.md#verification-and-done). Record the tested revision or working tree, date, environment, commands, outcomes and limitations. Link them from the register. Resolve applicable blockers before marking Verified. Keep later proposals separate from the verified scope. An active feature may remain Verified while unrelated optional work is proposed.
5. **Reopen or retire.** A regression, invalidated evidence or newly accepted scope moves the affected work out of Verified immediately. Record what changed and the next test. Retain historical results. For a replacement, link old and new specs both ways, redirect dependencies and never reuse an ID.

At each review and before release, compare the rows against actual implementation, remaining gaps and evidence. Check decisions and blockers even when the automated checks pass.

## Where changes belong

| Change | Agent updates |
|---|---|
| User-visible behavior or contract | Owning numbered spec at the root of `specs/`, its register row, relevant acceptance tests and user guides. Keep related specs linked. |
| New feature area | Add one numbered spec, a matching delivery row and links from affected areas. Keep existing IDs and filenames stable. |
| Decision, question or change of direction | Append the owner decision in [decisions.md](decisions.md), update affected contracts, and resolve or narrow the question in [open-questions.md](open-questions.md). Preserve prior decisions. |
| Evidence or review | Append dated observations to the relevant [research record](#research-and-verification-oldest-first) or spec. Put reviews under `specs/reviews/YYYY-MM-DD-<scope>.md` using the template. Link new research records here. |
| Detailed coverage | Update the parent spec's linked checklist, such as [automation parity](automation-parity.md). Register supporting documents under Planning and governance. Avoid parallel status lists in the app or repository root. |
| Agent instructions | Maintain [AGENTS.md](../AGENTS.md) as the entry point. Keep other onboarding files as links to the canonical rules. |

## Change checks

Run `npm.cmd --prefix app run check:specs` before handoff. It checks the working tree against HEAD, including new files. For work spanning commits set `SPEC_BASE` to the commit before the work began. [GitHub Actions](../.github/workflows/specs.yml) uses the pull request base or previous main revision. The check runs in the unit suite too.

- For product code changes, update the affected numbered spec and its roadmap row. The test checks for a matching pair. It cannot infer every affected area, so agents must check each one against their own diff.
- The [lifecycle test](../app/tests/spec-lifecycle.test.ts) maps dedicated files to their owning numbers. Update its routes when moving or adding dedicated entry points. Shared services can affect multiple areas. Review their actual callers.
- When the contract or delivery row genuinely remains accurate, record why in that change's verification or review entry. Use a line such as `**Unchanged scope (09)** Replaced a test helper. The viewport contract and delivery state are unchanged. The isolated viewport suite passed.` Use the actual ID and outcome. This avoids cosmetic edits. Update whichever records did change.
- Read failures as work to complete. Do not bypass checks by editing dates, dropping rows or moving a feature to governance. If evidence is missing, correct the state and identify what remains.

Research records what was observed at the time; it does not override later accepted decisions.

## Conventions

- **Accepted** is binding. **Proposed** is a recommendation. **Open** needs a decision. **Deferred** is deliberately postponed. **Implemented** describes delivery, not acceptance or verification.
- Keep decision and question IDs stable. On resolution, record the decision and link to it from the question; retain the question for history.
- Use **MUST**, **SHOULD**, and **MAY** for requirements. Give each rule one home and link to it from related specs.
- Update user-visible behavior specs with the code change; decisions and documentation-only cleanup may ship separately.
- Record reference facts and verification evidence separately from requirements. See [AGENTS.md](../AGENTS.md) for repository rules.
