# Plug

Plug is a Windows-first terminal workspace built on **herdr-core**. It draws heavily from Herdr's model for managing terminals, SSH-connected machines, Spaces and coding agents. Plug and herdr-app desktop can work with the same live terminals and Space arrangements through herdr-core.

Plug builds on those ideas with Electron's Chromium renderer. A Layout can replace the application shell, Plugins can add tools and workflows, and Themes can change the appearance. These mods are ordinary files that Plug reloads as you or a coding agent edits them. The terminal stays available if a mod fails.

## Get Plug

Download the Windows x64 installer from [GitHub Releases](https://github.com/itsbreaded/plug/releases). Plug uses herdr-core for terminal sessions. See the [app guide](app/README.md) for local development, portable builds and core setup.

## Product vision

The goal is a dependable everyday workspace for terminals and agents across machines. The bundled experience follows Herdr's terminal and multiplexer behavior, with Ghostty rendering and Kitty images. The Chromium renderer gives developers room to add familiar web-based interfaces or build a different Layout around the same terminals. Your tooling can extend the workspace while you work in it.

See the [product spec](specs/product.md) and [delivery roadmap](specs/roadmap.md) for current scope and verification.

## Read first

Agents follow the [repository instructions](AGENTS.md#agent-responsibility) and keep the [delivery register](specs/roadmap.md#delivery-register) current.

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
