# plug

> Working name. Final product name, app id and package ids are open (OQ-033).

A desktop command center for coding agents: an **Electron client of herdr-core** with a stable, kernel-owned terminal subsystem and **every piece of UI loaded at runtime as a mod** (Layout, Plugin, Theme).

## Status

**Specification phase — no application code yet.** The boundary between the kernel and mods is being settled before anything is built. Start at [specs/README.md](specs/README.md).

## The idea

- The terminal is the seed: Ghostty / libghostty (with kitty image support), herdr-core terminals, cross-machine SSH. It works even when every mod is broken.
- Everything else is a mod: whole-app shells (**Layouts**), **Plugins** that build on a layout, **Themes** inherited by both. Bundled defaults ship in the same file format and load through the same path as user mods.
- Mods are drop-in files in a directory, loaded live. The harness running in a terminal is an ordinary external program with file access; when it edits mod files, the app changes. No approval prompts, no marketplace in the bundled app, no rebuild.
- herdr-core is the source of truth for terminals and shared state. The app and the existing herdr clients share the same terminals, spaces and layouts.

The existing herdr TUI is the reference for terminal, multiplexer, agent and notification behavior. The existing herdr-app is the reference for runtime-loaded layouts/mods/themes (`C:\Code\herdr-app` is a read-only clone of its home). MultiAgent (`C:\Code\multiagent`) is the owner's earlier Electron app; its settings menu, command palette and styling are references to reuse where it makes sense.

The default bundle is a reliable herdr-parity floor, not a feature pile. Customization by the developer — adding what they want, when they want — is the point.

## Read first

- [AGENTS.md](AGENTS.md) — how work is done in this repo (for humans and agents).
- [specs/README.md](specs/README.md) — the spec system and index.
- [specs/product.md](specs/product.md) — what we are building and why.
- [specs/architecture.md](specs/architecture.md) — the kernel / bundled / user boundary.
- [specs/open-questions.md](specs/open-questions.md) — what is still undecided.
- [specs/decisions.md](specs/decisions.md) — what has been decided.

## Reference material (read-only, never modify)

| What | Where |
|---|---|
| herdr TUI source (behavior reference; herdr-core is its runtime) | `C:\Code\herdr` |
| herdr-app home (bare clone of `~/.config/herdr-app`): layouts, mods, themes, keys, docs | `C:\Code\herdr-app` — use `git --git-dir=C:\Code\herdr-app show HEAD:<path>` |
| MultiAgent — owner's earlier Electron app; settings, command palette, styling, detached windows | `C:\Code\multiagent` |
| herdr-core CLI (`hc`, 0.1.23 at time of writing) | `hc --help`, `hc schema` |

## Repository layout

| Path | Purpose |
|---|---|
| `specs/` | Product, architecture and behavior specs; decisions; open questions; research notes; roadmap |
| `AGENTS.md` | Canonical instructions for changing this repo |

Source directories will be added once the technical foundation is chosen. No application code exists yet.
