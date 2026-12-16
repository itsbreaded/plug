# Specs

The app is specified before it is built. This directory is the source of truth for **what** we are building, **how its parts relate**, and **what is still undecided**. No implementation code exists yet.

## Read order

1. [glossary.md](glossary.md) — vocabulary.
2. [product.md](product.md) — what and why.
3. [architecture.md](architecture.md) — kernel / mod boundary.
4. The area spec you need.
5. [decisions.md](decisions.md) (binding) and [open-questions.md](open-questions.md) (undecided).

## Index

| File | What it holds |
|---|---|
| [glossary.md](glossary.md) | Kernel, Mod, Layout, Plugin, Theme, Space, Machine, Tab, Pane, Terminal, Harness, Agent, … |
| [product.md](product.md) | Vision, positioning, owner, the loop, principles, day-1 scope, non-goals |
| [architecture.md](architecture.md) | Kernel / bundled / user boundary; kernel charter (proposed); mechanism vs policy; trust; terminal subsystem; live reload; isolation; recovery; boundary enforcement |
| [mods.md](mods.md) | Layout / Plugin / Theme; package format; surfaces; detached windows; management UI; herdr-app comparison |
| [herdr-core.md](herdr-core.md) | Source of truth; shared app identity; harness support; machines/SSH; versions/updates |
| [experience.md](experience.md) | Default bundled experience: Spaces/Agents sidebars, terminal/multiplexer, keybinds, settings, notifications, themes |
| [storage-and-restore.md](storage-and-restore.md) | Storage service (proposed); layout/settings persistence; session restoration |
| [decisions.md](decisions.md) | Accepted decisions, IDs `D-nnn`. Immutable; supersede, never rewrite. |
| [open-questions.md](open-questions.md) | Undecided questions, IDs `OQ-nnn` (technical deferred: `OQ-Tnn`), with proposed defaults and what they block |
| [roadmap.md](roadmap.md) | Proposed phase order (draft) |
| [research/herdr-notes.md](research/herdr-notes.md) | Verified facts about herdr-core, herdr TUI, herdr-app and MultiAgent, with sources |
| [reviews/](reviews/README.md) | Review passes by another agent: findings and their resolution |

## Status vocabulary

- **Accepted** — confirmed by the owner; binding until superseded.
- **Proposed** — recommendation; not binding. Lives in a spec or an OQ with a proposed default.
- **Open** — needs a decision; tracked in `open-questions.md`.
- **Deferred** — deliberately decided later (mostly technical).

## Conventions

- IDs: `D-nnn` for decisions, `OQ-nnn` for open questions, `OQ-Tnn` for deferred technical questions. Never reused or renumbered.
- When the owner answers an OQ, the answer moves to `decisions.md` and the OQ is marked resolved with a pointer. The OQ text stays for history.
- RFC 2119 **MUST / SHOULD / MAY**.
- One normative home per rule: `product.md` owns scope; `architecture.md` owns boundaries; `mods.md` owns the mod model; `herdr-core.md` owns core integration; `experience.md` owns default UX; `storage-and-restore.md` owns persistence and restoration.
- Spec changes ship with the code they describe; decision-only updates may ship alone.
- Each open question states the question, why it matters / what it blocks, and a proposed default where possible.
- Specs never assert an unverified fact about herdr-core / herdr / herdr-app. Evidence belongs in `research/`.

## Source of truth for this repo's own rules

[AGENTS.md](../AGENTS.md) says how work is done here. If a spec and AGENTS.md disagree, stop and raise it rather than picking one.
