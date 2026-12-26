# AGENTS.md — plug

Canonical instructions for every agent (and human) working in this repository. Read this before touching anything.

## Agent responsibility

Use the [single product spec](specs/README.md#delivery-register) throughout the task. Keep accepted behavior, evidence and outstanding work together. The former numbered documents and roadmap are closed references.

### AI development guide

1. **Define done before editing.** Check `git status --short`, the relevant area and decisions. Turn each user request into an observable result. Include prior constraints from conversation. Trace the existing entry point, state owner, effect and cleanup. Identify a check that would fail today.
2. **Finish the whole path.** Exercise the real entry point through the user-visible result. Cover failure, cancellation and re-entry where relevant. For persistence, restart. For async work, leave mid-load and return. For shared state, verify a second observer. For deletion or replacement, test stale targets and rollback. For retirement, search for remaining callers, settings, shipped files, docs and tests.
3. **Fix engineering defects you find (D-247).** Treat engineering issues discovered during Plug work as in scope, including pre-existing issues and unreliable tests. Reproduce, fix and verify them in the same task. Recording a finding alone is insufficient. If a fix requires a feature change, an unresolved product decision or missing access, follow the owner guidance below and continue independent fixes. Re-read the request and diff after the final edit. Preserve unrelated outstanding checks and distinguish inherited issues from new regressions. A display of status cannot prove recovery. A mock cannot prove a live remote interaction.
4. **Update once.** Revise the affected row in [the product spec](specs/README.md) with what passed, what failed, what remains and the next concrete check. Keep one home for each requirement. Never split off a feature spec, duplicate backlog or task diary. Keep the row focused on current results. Link detailed checks under the matching [evidence heading](specs/README.md#evidence-by-area) when they add reproducible information.
5. **Report honestly.** Run `npm.cmd --prefix app run check:specs` and the product checks below. State the user outcome, scope tested, any missing behavior or unrun check and why. If blocked, name the dependency and next action. Do not claim completion from a green suite that missed the scenario, or silently defer a requested outcome.

### When to involve the owner

The owner sets product direction and feature behavior. Agents own engineering choices within that direction (D-216).

- First check the conversation, accepted decisions, current code and relevant reference behavior. When asked to match Herdr, establish which client owns the behavior and verify it. Do not ask the owner to research it or confirm an established answer.
- Choose implementation details yourself. This includes API wiring, dependency boundaries, code generation, test strategy and file organization. Use the simplest approach consistent with the product, test it and record material tradeoffs in the owning area. A historical open question alone does not require a user decision.
- Ask when viable options would change what users can do, what happens to their data, compatibility promises or release scope and the existing direction does not settle the choice. Explain the visible difference and recommend a default. Ask only what blocks the next decision. Avoid questionnaires about internals.
- If access or explicit approval is required, ask for that specific prerequisite and explain why. Continue independent work. Keep the existing rules for new languages, external actions and protected live environments.

## What we are building

A Windows-first Electron client of **herdr-core**, targeting **herdr-app desktop** interoperability. Ghostty/libghostty, kitty images and cross-machine SSH; normal UI is runtime-loaded. The external harness edits mod files, and the app loads changes live. Consider cross-OS portability without imposing a non-Windows release gate.

The Electron implementation lives in `app/`. See the [product spec](specs/README.md) for delivery status.

## Read order

1. Read the [product contract and delivery register](specs/README.md), then any relevant evidence.
2. Check [accepted decisions](specs/decisions.md) and [open questions](specs/open-questions.md). Apply [When to involve the owner](#when-to-involve-the-owner) before escalating any open item.
3. For bundled UI, follow the [bundled UI style guide](specs/experience.md#bundled-ui-style-guide).
4. Reuse the [verified reference notes](specs/research/herdr-notes.md) before re-researching a reference.

## Non-negotiable rules

### Specification first

- Specs are the source of truth. A behavior change updates the relevant spec **in the same change** as the code.
- Follow the [spec-writing guidance](specs/README.md#where-changes-belong). Include applicable project guidelines and explicitly require the shared UI library and style guide for bundled UI.
- Decisions made by the owner go into `specs/decisions.md` (`D-nnn`; immutable once accepted — supersede with a new entry, never rewrite history). Unresolved product choices stay in `specs/open-questions.md` (`OQ-nnn`) with a proposed default.
- Resolve engineering questions from evidence and record the rationale. For a mixed question, separate the product choice from its implementation. Never treat a proposed product default as approval.
- Distinguish facts from proposals. Specs mark accepted rules **Accepted** and recommendations **Proposed**.
- One source of truth per rule: put it in one spec and link to it. Do not duplicate.
- The owner's words in conversation are decisions, not suggestions. Capture them in decisions/specs; the owner should never have to repeat themselves.

### Bundled plugin development

Only maintainers create bundled plugins. When building or changing one, review the public plugin API for missing capabilities. If a reusable addition would materially expand what plugins can do, extend the API and the kernel as needed in the same change, then use it in the bundled plugin (D-386). Follow the [bundled plugin development guide](app/MODDING.md#bundled-plugin-development) for boundaries, documentation and verification. User plugin authors work against the installed API.

### Accepted boundary principles

These come from decisions the owner has made (see `decisions.md`). They are binding. D-218 and D-219 settle the v1 kernel and plugin boundaries.

- **herdr-core owns terminals.** Share terminals, Spaces and pane arrangements with **herdr-app desktop**, not the TUI (D-026). A terminal closed elsewhere disappears here; never keep a private authoritative copy of core state.
- **The terminal subsystem is in the kernel** and is the stable seed: a mod failure must never take terminals down. How the terminal is *displayed and arranged* is up to the Layout.
- **Normal product UI is a mod**: Layout, Plugin, Theme. Minimal recovery UI is kernel-owned. Bundled and user mods share a format and loader and can be disabled/enabled. Customize Layouts by deriving a copy or extension, not by overwriting the source.
- **Mods are trusted code**: no approval prompts, no sandbox requirement, no marketplace in the bundled app. Plugins may use subprocesses, HTTP, files and HTML with no artificial capability limits. The boundary is about stability and organization, not security.
- **The harness is external**; "the app builds itself" means the harness edits files the app loads. Do not add a built-in agent, model, or special self-modification API.
- **Spaces follow herdr's structure and logic**: Machines → Spaces → Tabs → Panes (terminals), horizontal/vertical splits, a directory per Space.
- For the next release, verify detection, status, integrations, notifications and recovery end to end with Codex first and Claude Code second (D-225). Preserve existing support for other assistants and test shared behavior when affected. Additional harness coverage does not block this release.
- **A reliable default, not a feature pile.** ADEs and multiplexers ship bloated — too many features or too few. A cross-machine multiplexer is only worth using if it ships a reliable herdr-parity default and lets the developer make it theirs: add what they want, when they want. The default bundle is the floor; the kernel never absorbs a feature just because it is common.

### Reference material is read-only

- Keep external reference checkouts read-only, including Herdr, herdr-core and any herdr-app configuration snapshot. Inspect supplied revisions without checking out files or changing the source.
- MultiAgent is a read-only design reference for settings, command palette, theme tokens and detached windows. Use the verified research notes when reference sources are unavailable.
- `hc` is installed; confirm API facts with `hc --help`, `hc schema` and record them in `specs/research/`.
- **Never drive, type into, or close the owner's live herdr terminals, spaces or layouts.** For tests that need herdr-core, use a disposable app home and verify the core endpoint is separate. A separate app home or window alone does not isolate core state.

### Verification and Done

- Done means: relevant specs updated; decisions/OQs current; checks actually run and results reported. "Should work" is not done.
- When code exists: unit/contract tests, the kernel-boundary check, and an isolated in-app run for UI changes (exercise the reported symptom after the last edit; screenshots at full and narrow widths where visual).
- Never claim a result you did not observe. State the commands you ran and what happened.
- Record non-obvious discoveries in `specs/research/` or the relevant spec in the same change.
- A documentation check alone cannot verify product behavior.

### Review passes

Use the [Plug cleanup audit](.agents/skills/plug-cleanup-audit/SKILL.md) for dead code, fragmented logic and leftovers from feature changes. Invoke it with `$plug-cleanup-audit` or follow the linked workflow directly.

Another agent may review the specs. Reviewers follow [specs/reviews/README.md](specs/reviews/README.md): they write findings to `specs/reviews/YYYY-MM-DD-<scope>.md` using the template, verify claims against the references, add/raise OQs, and **never silently change accepted decisions**. Findings are then worked out as normal small changes referencing their `F-nn` IDs. A Blocker finding pauses work that depends on that part of the spec.

### Changes

- Get the owner's approval before adding a programming or scripting language to project-owned source, build tooling, or tests. Record approved additions in the decision register.

- **Commit completed work before handoff** unless the owner explicitly asks to leave it uncommitted. Group by feature or fix. Include its tests, spec, delivery status and evidence together. Separate independent changes, mechanical moves and unrelated refactors. Give each commit a descriptive subject.
- Compare against the starting worktree and index. Stage only your paths or hunks, including new files. Inspect the staged diff and run the relevant checks before committing. Preserve other agents' staged and unstaged work. Never sweep the checkout into a commit, discard others' edits or push without authorization.
- Verify each commit with `git show --stat` and recheck `git status --short`. Report commit IDs and any work of yours left uncommitted. If overlapping edits prevent safe isolation, commit the independent parts and identify the exact remaining overlap.
- Use `prepareRun()` from [the isolated runner](app/scripts/lib-run.mjs) for disposable tests. Let it clean up profiles, caches and logs. Keep temporary scripts, build output and worktrees out of the checkout or remove your own scratch before handoff. Do not create new `.dsh-*` files. Do not commit or delete local harness scratch (`.dsh-*` and `dsh-window.png` are ignored).
- Extend the single product spec in place. Keep historical references stable.
- Keep `specs/open-questions.md` and `specs/decisions.md` current for product decisions and genuinely unresolved choices.

