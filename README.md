# plug

Agents start with [AGENTS.md](AGENTS.md#agent-responsibility). Every task includes keeping the [delivery register](specs/roadmap.md#delivery-register) and its evidence current.

> Working name. Final product name, app id and package ids are open (OQ-033).

A Windows-first, customizable alternative to **herdr-app desktop**: an Electron client of herdr-core with a stable terminal and a runtime-loaded UI (Layout, Plugin, Theme). The kernel owns minimal recovery UI.

## Status

The Windows Electron app lives in `app/`. Start with the [numbered spec index](specs/README.md) for requirements or the [roadmap](specs/roadmap.md) for delivery status.

## The idea

- The terminal is the seed: Ghostty / libghostty (with kitty image support), herdr-core terminals, cross-machine SSH. It works even when every mod is broken.
- Everything else is a mod: whole-app shells (**Layouts**), **Plugins** that build on a layout, **Themes** inherited by both. Bundled defaults ship in the same file format and load through the same path as user mods.
- Mods are drop-in files in a directory, loaded live. The harness running in a terminal is an ordinary external program with file access; when it edits mod files, the app changes. No approval prompts, no marketplace in the bundled app, no rebuild.
- herdr-core owns terminals. Plug and herdr-app desktop share terminals and Space arrangements through herdr-core; local view preferences stay separate (D-026).

The existing herdr TUI is the reference for terminal, multiplexer, agent and notification behavior. The existing herdr-app is the reference for runtime-loaded layouts/mods/themes (`C:\Code\herdr-app` is a read-only clone of its home). MultiAgent (`C:\Code\multiagent`) is the owner's earlier Electron app; its settings menu, command palette and styling are references to reuse where it makes sense.

The default bundle is a reliable herdr-parity floor, not a feature pile. Customization by the developer — adding what they want, when they want — is the point.

## Read first

- [Repository instructions](AGENTS.md) — how to work in this repo.
- [Spec index](specs/README.md) — reading order, decisions, open questions, and verification evidence.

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
| `app/` | Electron app, bundled mods, build tooling, and tests |
| `specs/` | Product, architecture and behavior specs; decisions; open questions; research notes; roadmap |
| `AGENTS.md` | Canonical instructions for changing this repo |
