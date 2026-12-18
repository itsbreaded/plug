# Spec index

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
| 06 | [Storage and restore](storage-and-restore.md) | Persistence, layout restore, and harness session restore |
| 07 | [Default experience](experience.md) | Bundled layout, menus, keybindings, settings, notifications |
| 08 | [Terminal selection and copy](terminal-selection.md) | Selection, clipboard, scrollback gestures, copy mode |
| 09 | [Terminal viewport](terminal-viewport.md) | Pane focus, Tab/Space return, cold load, reconnect viewport |
| 13 | [Windows distribution and updates](distribution.md) | GitHub builds, installer releases and desktop updates |

## Planning and governance

| Document | Use it for |
|---|---|
| [Roadmap](roadmap.md) | Delivery sequence, implemented foundations, remaining gates |
| [Decisions](decisions.md) | Binding decisions (`D-nnn`); supersede rather than rewrite |
| [Open questions](open-questions.md) | Unsettled choices (`OQ-nnn`, `OQ-Tnn`), proposed defaults, resolved-question history |
| [Reviews](reviews/README.md) · [Template](reviews/TEMPLATE.md) | Review workflow and findings |

## Research and verification, oldest first

1. [Herdr reference notes](research/herdr-notes.md) — herdr-core, herdr TUI, herdr-app desktop home, and MultiAgent source evidence.
2. [Windows terminal spike](research/windows-terminal-spike.md) — terminal engine and image workflow experiments.
3. [Plug app verification](research/plug-app-verification.md) — implementation evidence, test results, and gaps for D-024–D-030.
4. [Windows session recovery fixture](research/windows-session-recovery.md) — native OSC 7577 coverage and remaining placement checks.

Research records what was observed at the time; it does not override later accepted decisions.

## Conventions

- **Accepted** is binding. **Proposed** is a recommendation. **Open** needs a decision. **Deferred** is deliberately postponed. **Implemented** describes delivery, not acceptance or verification.
- Keep decision and question IDs stable. On resolution, record the decision and link to it from the question; retain the question for history.
- Use **MUST**, **SHOULD**, and **MAY** for requirements. Give each rule one home and link to it from related specs.
- Update user-visible behavior specs with the code change; decisions and documentation-only cleanup may ship separately.
- Record reference facts and verification evidence separately from requirements. See [AGENTS.md](../AGENTS.md) for repository rules.
