# AGENTS.md — plug

Canonical instructions for every agent (and human) working in this repository. Read this before touching anything.

## Agent responsibility

The agent doing the work owns documentation and status through handoff. Assume no later human maintenance pass. Follow the read order below, then apply the [spec lifecycle](specs/README.md#spec-lifecycle) on every task.

1. **Before editing**, inspect `git status --short` and the [delivery register](specs/roadmap.md#delivery-register). Identify affected spec numbers, current evidence, open blockers and the next acceptance check. Reconcile stale entries you discover in scope.
2. **While working**, update the owning spec, register row and linked tracker with the code. Follow the [file placement rules](specs/README.md#where-changes-belong). Re-read shared files before edits and preserve concurrent work. Another agent's changes cannot count as your documentation.
3. **Before handing off or finishing**, run `npm.cmd --prefix app run check:specs` from the repository root. Fix drift, report the affected IDs, state, checks and gaps, and leave an actionable next step for incomplete work. Apply the verification rules below. Do not hand documentation cleanup to the owner.

## What we are building

A Windows-first Electron client of **herdr-core**, targeting **herdr-app desktop** interoperability. Ghostty/libghostty, kitty images and cross-machine SSH; normal UI is runtime-loaded. The external harness edits mod files, and the app loads changes live. Consider cross-OS portability without imposing a non-Windows release gate.

The Electron implementation lives in `app/`. See the [roadmap](specs/roadmap.md) for delivery status.

## Read order

1. Follow the [numbered spec index](specs/README.md): read 01–03, then the affected area.
2. Check [accepted decisions](specs/decisions.md) and [open questions](specs/open-questions.md). If the work depends on an open answer, stop and ask; do not assume it.
3. For bundled UI, follow the [bundled UI style guide](specs/experience.md#bundled-ui-style-guide).
4. Reuse the [verified reference notes](specs/research/herdr-notes.md) before re-researching a reference.

## Non-negotiable rules

### Specification first

- Specs are the source of truth. A behavior change updates the relevant spec **in the same change** as the code.
- Decisions made by the owner go into `specs/decisions.md` (`D-nnn`; immutable once accepted — supersede with a new entry, never rewrite history). Undecided questions stay in `specs/open-questions.md` (`OQ-nnn`) with a proposed default.
- Never silently answer an OQ by implementing an assumption. If research can resolve it (source, docs, experiment), record evidence and bring a proposal to the owner.
- Distinguish facts from proposals. Specs mark accepted rules **Accepted** and recommendations **Proposed**.
- One source of truth per rule: put it in one spec and link to it. Do not duplicate.
- The owner's words in conversation are decisions, not suggestions. Capture them in decisions/specs; the owner should never have to repeat themselves.

### Accepted boundary principles

These come from decisions the owner has made (see `decisions.md`). They are binding; the detailed kernel charter is still open (OQ-010).

- **herdr-core owns terminals.** Share terminals, Spaces and pane arrangements with **herdr-app desktop**, not the TUI (D-026). A terminal closed elsewhere disappears here; never keep a private authoritative copy of core state.
- **The terminal subsystem is in the kernel** and is the stable seed: a mod failure must never take terminals down. How the terminal is *displayed and arranged* is up to the Layout.
- **Normal product UI is a mod**: Layout, Plugin, Theme. Minimal recovery UI is kernel-owned. Bundled and user mods share a format and loader and can be disabled/enabled. Customize Layouts by deriving a copy or extension, not by overwriting the source.
- **Mods are trusted code**: no approval prompts, no sandbox requirement, no marketplace in the bundled app. Plugins may use subprocesses, HTTP, files and HTML with no artificial capability limits. The boundary is about stability and organization, not security.
- **The harness is external**; "the app builds itself" means the harness edits files the app loads. Do not add a built-in agent, model, or special self-modification API.
- **Spaces follow herdr's structure and logic**: Machines → Spaces → Tabs → Panes (terminals), horizontal/vertical splits, a directory per Space.
- **Harness parity is day one**: all herdr-supported harnesses, detection, status, integrations, notifications, session restoration.
- **A reliable default, not a feature pile.** ADEs and multiplexers ship bloated — too many features or too few. A cross-machine multiplexer is only worth using if it ships a reliable herdr-parity default and lets the developer make it theirs: add what they want, when they want. The default bundle is the floor; the kernel never absorbs a feature just because it is common.

### Reference material is read-only

- Read, never modify: `C:\Code\herdr`, `C:\Code\.herdr-src`, `C:\Code\herdr-app` (bare clone of the owner's herdr-app home — inspect with `git --git-dir=C:\Code\herdr-app show HEAD:<path>`). Do not check out, commit, or "fix" anything there.
- `C:\Code\multiagent` — the owner's earlier Electron app (React / Tailwind / electron-vite). Reference for settings UI, command palette, theme tokens/styling and detached windows; reuse styling where it makes sense. It is not extensible from the ground up. Read-only; never modify.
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
- Do not commit local harness scratch (`.dsh-*`, `dsh-window.png` are ignored). Do not delete them either.
- Prefer editing existing docs over adding near-duplicates. Add a spec only for a real new area and link it from `specs/README.md`.
- Keep `specs/open-questions.md` and `specs/decisions.md` exhaustive for anything decided or raised in conversation.

