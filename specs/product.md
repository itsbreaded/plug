# Product

## Public product tour

**Accepted (D-160).** The [README](../README.md) shows shipped features, installation and the actual UI. Use the [README refresh skill](../.agents/skills/plug-readme/SKILL.md) after visible changes. Capture an isolated workspace with fictional activity and review every image and link before publication. Keep reference notes portable and exclude personal paths, hosts, credentials and session identifiers from tracked examples.

**Plugin gallery (2026-12-18).** Run `plug-showcase-mxt4hn3j-4qw7f` captured the five bundled plugins and the empty Mod Compatibility settings in the v0.1.9 portable build. Run `plug-showcase-mxt5038h-y05kt` refreshed the Mod Compatibility settings image with the D-172 folder picker. Run `plug-showcase-mxt7mhkh-2cr52` updated the directory guidance for D-174. The [Files & Git exercise](mods.md#experimental-mod-compatibility) separately verified a supplied package.

**Tour coverage (D-160).** Show local and connected machines together in Spaces. Follow a remote agent into its pane and include screenshots of each bundled plugin in context. Explain which demo inputs are simulated.

**Evidence.** On 2026-12-18 the Windows portable demo rendered six Spaces, five agent rows and three machine groups. Run `plug-showcase-mxsmzxqx-7wz57` connected two disposable peers through `hc connect` on one computer. Selecting a staging agent opened its machine-qualified terminal. The demo used real Git repositories, simulated Jira responses, packaged startup guidance and live recovery status. The gallery check verified nine reviewed PNGs and the repository links. This exercise did not test SSH transport to another host.

## One line

A customizable alternative to **herdr-app desktop**: an Electron client of herdr-core with a stable Ghostty terminal and a normal UI loaded at runtime as mods. The kernel owns the minimal recovery UI (D-021).

## Why this exists

Agent development environments and terminal multiplexers keep shipping bloated or incomplete: too many features, or not enough, and the ones that exist are fixed by someone else's roadmap. The only cross-machine terminal multiplexer worth using is one that ships **a reliable default** and lets the developer customize it — adding what they want, when they want.

So the default bundle is the floor, not the ceiling. Everything above the stable terminal default is a mod: editable files loaded live, authored by the developer or by the harness running in a terminal.

This is the owner's own environment first. It is not a marketplace play: a good mod can be zipped and sent to someone, and a marketplace could be built later as a mod, but none ships.

## References

Match **herdr-app desktop** for interoperability and runtime-loaded UI, and use **herdr TUI** as the behavior and harness parity reference. Reuse **MultiAgent** styling and patterns where they fit (D-019). See [reference evidence](research/herdr-notes.md).

## The owner and the loop

Primary user: the owner, a single developer using this as their daily cross-machine command center for agents and terminals. Windows stability takes priority across the Windows, Linux and macOS desktop releases (D-168).

The owner mostly works on the bundled experience. A Layout is customized by deriving it, leaving the source intact (D-022).

The loop (D-013, D-017):

1. The owner asks the harness in a terminal for a feature — a Jira panel, a file/git explorer, a plannotator-style annotation surface, a new layout.
2. The harness edits the app's mod files with ordinary file access (and may use PC-control tooling).
3. The app notices and reloads the changed mod; the feature appears while the app is still running.
4. Owner and harness iterate until it works as expected. No approval step: the owner already approved by asking for it.

The harness is **not part of the app**. It is a program launched inside a terminal (OMP, Pi, Claude Code, …). "The app builds itself" is shorthand for "the harness edits files the app loads at runtime" — there is no built-in agent, no model, and no special self-modification API (D-001, D-017).

## Principles

All are **Accepted** unless marked otherwise.

- **Full customization is a product requirement (D-136).** Every product surface must expose enough context and control for mods to replace its presentation and behavior. Provide convenient defaults alongside full control. Apply this test to every new feature and track gaps in existing surfaces. See the [Space row pilot](mods.md#space-row-contributions).
- **The terminal is the stable seed.** The Layout controls placement and presentation; the terminal subsystem stays in the kernel and works without mods. See [architecture](architecture.md) for this boundary, recovery, and trusted-code policy.
- **Files are the authoring interface.** Changes load live and failures are visible to the developer and harness. See [mods](mods.md) for the model, supported surfaces, detached windows, and packaging.
- **A reliable default, not a feature pile.** Match herdr for the default experience; do not move a feature into the kernel just because it is common (D-018).

## Day-one scope (Accepted)

This is release scope, not a claim of complete implementation. See the [runnable app](../app/README.md) and [recorded verification](research/plug-app-verification.md) for shipped paths and observed limits.

- **Terminal and multiplexer:** herdr parity and Ghostty/libghostty with Kitty images; see [terminal behavior and settings](experience.md#terminal-and-multiplexer-behavior-herdr-parity-target).
- **Runtime-loaded UI:** swappable Layouts, Plugins and Themes; drop-in user mods, live reload, and management of bundled and user mods. See [mods](mods.md).
- **Bundled experience:** default Layout, Spaces and Agents sidebars, settings and keys, themes, command palette, and in-app and OS notifications. See [default experience](experience.md).
- **Harnesses and machines:** all herdr-supported harnesses and integrations; cross-machine SSH including ProxyJump and remote core version/update management. See [herdr-core integration](herdr-core.md).
- **Persistence:** bundled arrangement persistence and harness session restoration; see [storage and restoration](storage-and-restore.md).
- **Desktop interoperability:** share terminals and the structural Spaces/Tabs/Panes tree with **herdr-app desktop**, not the TUI (D-002, D-020, D-026). The shared document and live terminal list are verified; app-local view and mod choices are not synced.

## Non-goals

- **Not a built-in agent or model.** The harness is external; the app does not host or wrap it.
- **No permission/approval system, no sandbox as a product requirement.** Mods are trusted code; protection is about not crashing and recovering.
- **No marketplace in the bundled app.** Someone may build one as a mod later.
- **Not a fork of herdr or herdr-app**, and not a replacement for the herdr TUI — another client of the same runtime. No compatibility promise for herdr's `herdr-plugin.toml` plugins (they already run as terminal programs; OQ-018).
- **No feature accretion in the kernel.** A feature that can be a bundled mod is a bundled mod.
- **No hosted service/monetization work** now.

## Success

The owner asks a running harness for a panel and can use and iterate on it without restarting or approving a reload. Shared terminals can be created or closed from either desktop client, and the default bundle meets herdr terminal and harness parity.

Remaining product decisions are tracked in [open-questions.md](open-questions.md).
