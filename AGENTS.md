# AGENTS.md — plug

Canonical instructions for every agent (and human) working in this repository. Read this before touching anything.

## What we are building

An Electron desktop client of **herdr-core** (the terminal runtime): terminal-first (Ghostty / libghostty, kitty images), cross-machine (SSH), where every piece of UI is a runtime-loaded mod — **Layout** (whole-app shell), **Plugin** (builds on a layout), **Theme** (applies to layout, inherited by plugins). herdr-core is the source of truth for terminals and shared state. The coding harness runs in an ordinary terminal, is not part of the app, and edits mod files with normal file access; the app loads the changes live.

The repo is currently **specs-only**: no application code, no chosen stack.

## Read order

1. [specs/README.md](specs/README.md) — how the spec system works.
2. [specs/glossary.md](specs/glossary.md) — vocabulary (Space, Machine, Mod, Layout, …).
3. [specs/product.md](specs/product.md) — what we are building and why.
4. [specs/architecture.md](specs/architecture.md) — the kernel / mod boundary.
5. The spec for your area: `mods.md`, `herdr-core.md`, `experience.md`, `storage-and-restore.md`, `roadmap.md`.
6. [specs/open-questions.md](specs/open-questions.md) — if your task depends on an open question, stop and ask; do not assume an answer.
7. [specs/decisions.md](specs/decisions.md) — accepted decisions are binding.
8. [specs/research/herdr-notes.md](specs/research/herdr-notes.md) — verified facts about the references. Reuse; do not re-research.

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

- **herdr-core is the source of truth** for terminals and shared state. The app and the existing herdr clients use the same app identity so they show the same spaces, terminals and layouts. A terminal closed elsewhere disappears here. Never keep a private authoritative copy of core state.
- **The terminal subsystem is in the kernel** and is the stable seed: a mod failure must never take terminals down. How the terminal is *displayed and arranged* is up to the Layout.
- **Everything else is a mod**, file-based and loaded/reloaded at runtime. Layout, Plugin, Theme. Bundled defaults and user mods use the same format and loader from different directories; bundled mods can be disabled/enabled like user mods.
- **Mods are trusted code**: no approval prompts, no sandbox requirement, no marketplace in the bundled app. Plugins may use subprocesses, HTTP, files and HTML with no artificial capability limits. The boundary is about stability and organization, not security.
- **The harness is external**; "the app builds itself" means the harness edits files the app loads. Do not add a built-in agent, model, or special self-modification API.
- **Spaces follow herdr's structure and logic**: Machines → Spaces → Tabs → Panes (terminals), horizontal/vertical splits, a directory per Space.
- **Harness parity is day one**: all herdr-supported harnesses, detection, status, integrations, notifications, session restoration.
- **A reliable default, not a feature pile.** ADEs and multiplexers ship bloated — too many features or too few. A cross-machine multiplexer is only worth using if it ships a reliable herdr-parity default and lets the developer make it theirs: add what they want, when they want. The default bundle is the floor; the kernel never absorbs a feature just because it is common.

### Reference material is read-only

- Read, never modify: `C:\Code\herdr`, `C:\Code\.herdr-src`, `C:\Code\herdr-app` (bare clone of the owner's herdr-app home — inspect with `git --git-dir=C:\Code\herdr-app show HEAD:<path>`). Do not check out, commit, or "fix" anything there.
- `C:\Code\multiagent` — the owner's earlier Electron app (React / Tailwind / electron-vite). Reference for settings UI, command palette, theme tokens/styling and detached windows; reuse styling where it makes sense. It is not extensible from the ground up. Read-only; never modify.
- `hc` is installed; confirm API facts with `hc --help`, `hc schema` and record them in `specs/research/`.
- **Never drive, type into, or close the owner's live herdr terminals, spaces or layouts.** Testing that needs herdr-core must use an isolated environment (to be documented once the stack is chosen). Isolated test windows still share herdr-core: never type into or close real terminals/panes/tabs/spaces from them.
- Use `specs/research/herdr-notes.md` before re-deriving anything about the references.

### Verification and Done

- Done means: relevant specs updated; decisions/OQs current; checks actually run and results reported. "Should work" is not done.
- When code exists: unit/contract tests, the kernel-boundary check, and an isolated in-app run for UI changes (exercise the reported symptom after the last edit; screenshots at full and narrow widths where visual).
- Never claim a result you did not observe. State the commands you ran and what happened.
- Record non-obvious discoveries in `specs/research/` or the relevant spec in the same change.

### Review passes

Another agent may review the specs. Reviewers follow [specs/reviews/README.md](specs/reviews/README.md): they write findings to `specs/reviews/YYYY-MM-DD-<scope>.md` using the template, verify claims against the references, add/raise OQs, and **never silently change accepted decisions**. Findings are then worked out as normal small changes referencing their `F-nn` IDs. A Blocker finding pauses work that depends on that part of the spec.

### Changes

- Small, focused commits; one concern per change. Do not mix spec moves, refactors and features.
- Do not commit local harness scratch (`.dsh-*`, `dsh-window.png` are ignored). Do not delete them either.
- Prefer editing existing docs over adding near-duplicates. Add a spec only for a real new area and link it from `specs/README.md`.
- Keep `specs/open-questions.md` and `specs/decisions.md` exhaustive for anything decided or raised in conversation.

## Current phase

1. Finish the product specs, run a review pass with another agent and work out its findings (`specs/reviews/README.md`), then close the blocking OQs (shared app identity/spaces in herdr-core, kernel charter, storage, restore semantics, bundled update semantics, mod formats, default look).
2. Choose the technical foundation (Electron stack, Ghostty embedding, process model) — tracked as deferred technical OQs; do not choose silently.
3. Kernel seed: herdr-core connection + real terminal surface + mod loading/live reload + fallback boot.
4. Default bundled experience to herdr parity.

## Placement guide

| Topic | File |
|---|---|
| Product behavior, defaults, day-1 scope, non-goals | `specs/product.md`, `specs/experience.md` |
| Kernel/mod boundary, kernel charter, recovery, trust | `specs/architecture.md` |
| Layout/Plugin/Theme format, surfaces, detached windows, management | `specs/mods.md` |
| herdr-core integration, app identity, machines, versions | `specs/herdr-core.md` |
| Persistence, storage service, session restore | `specs/storage-and-restore.md` |
| Verified reference facts | `specs/research/herdr-notes.md` |
| Spec review passes and their findings | `specs/reviews/README.md` |
| Undecided / accepted | `specs/open-questions.md` / `specs/decisions.md` |
| Phase order | `specs/roadmap.md` |
