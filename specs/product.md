# Product

## One line

A desktop command center for coding agents: an Electron client of herdr-core with a stable, kernel-owned Ghostty terminal and **every piece of UI loaded at runtime as a mod**, so its developer can shape it around their work without waiting for upstream features.

## Why this exists

Agent development environments and terminal multiplexers keep shipping bloated or incomplete: too many features, or not enough, and the ones that exist are fixed by someone else's roadmap. The only cross-machine terminal multiplexer worth using is one that ships **a reliable default** and lets the developer customize it — adding what they want, when they want.

So the default bundle is the floor, not the ceiling. Everything above the stable terminal default is a mod: editable files loaded live, authored by the developer or by the harness running in a terminal.

This is the owner's own environment first. It is not a marketplace play: a good mod can be zipped and sent to someone, and a marketplace could be built later as a mod, but none ships.

## References

| Reference | What we take from it |
|---|---|
| herdr TUI (`C:\Code\herdr`) | Terminal, multiplexer, Spaces/Tabs/Panes, harness support, status, notifications, session restore behavior. Behavior parity target. |
| herdr-core (installed `hc`) | The runtime and source of truth: terminals, machines, events, status reports, files, documents. |
| herdr-app (`C:\Code\herdr-app`, bare clone of the owner's app home) | Runtime-loaded Layouts, Plugins, Themes; layout contract; mod rules; settings/keys files; shipped-vs-user file discipline. Not forked. |
| MultiAgent (`C:\Code\multiagent`) | The owner's earlier Electron app: similar idea, but not extensible from the ground up. Reuse styling and patterns for the settings menu, command palette, theme tokens and detached windows where it makes sense. |

## The owner and the loop

Primary user: the owner, a single developer using this as their daily cross-machine command center for agents and terminals. They mostly work on the **bundled** experience (the default bundle), but bundled mods are edited, disabled and swapped exactly like user mods.

The loop (D-013, D-017):

1. The owner asks the harness in a terminal for a feature — a Jira panel, a file/git explorer, a plannotator-style annotation surface, a new layout.
2. The harness edits the app's mod files with ordinary file access (and may use PC-control tooling).
3. The app notices and reloads the changed mod; the feature appears while the app is still running.
4. Owner and harness iterate until it works as expected. No approval step: the owner already approved by asking for it.

The harness is **not part of the app**. It is a program launched inside a terminal (OMP, Pi, Claude Code, …). "The app builds itself" is shorthand for "the harness edits files the app loads at runtime" — there is no built-in agent, no model, and no special self-modification API (D-001, D-017).

## Principles

All are **Accepted** unless marked otherwise.

1. **herdr-core is the source of truth** for terminals and shared state. The app and existing herdr clients share the same app identity, so both show the same terminals, spaces and layouts. If a terminal is closed from another client, it disappears here (D-002).
2. **Terminal-first, and the terminal is the stable seed.** The terminal subsystem lives in the kernel and must keep working no matter what a mod does; how terminals are displayed and arranged is up to the Layout (D-003).
3. **Everything else is a mod.** Layout, Plugin, Theme; file-based; loaded and reloaded at runtime; bundled and user mods are the same thing in different directories (D-007).
4. **A reliable default, not a feature pile.** Ship herdr-parity behavior as the default bundle; let the developer add what they want, when they want. The kernel never absorbs a feature just because it is common (D-018).
5. **Trusted local code, no approval flow.** Mods can use subprocesses, HTTP/auth, files, HTML, herdr-core. The boundary is stability and organization, not security (D-008).
6. **Files are the interface.** Mods are plain files in known directories; changes load live; errors are visible to the developer and the harness. The harness's own file and PC-control tools are the authoring environment (D-013, D-017).
7. **Personal first, portable second.** Mods are drop-in directories; zip them to share. No marketplace ships in the bundled app (D-016).
8. **Spaces follow herdr's structure and logic**: Machines → Spaces → Tabs → Panes; horizontal/vertical splits; a directory per Space (D-005; OQ-023).
9. **Harness parity is day one**: all herdr-supported harnesses, detection, status, integrations, notifications and session restoration (D-010).
10. **Reuse what already works.** Follow herdr behavior for terminal/multiplexer/agent details and herdr-app's loading model where it fits; reuse MultiAgent's styling for settings/palette. Improve where our requirements clearly exceed them: real live reload, arbitrary plugin capability, detached windows, structured errors (D-019; proposals in `mods.md`, `architecture.md`).

## Day-one scope (Accepted)

**Terminal and multiplexer** — herdr-level parity: Ghostty/libghostty with kitty image support; splits horizontally and vertically; tabs; spaces with directories; zoom, rename, copy/paste, selection, search/copy mode, mouse and keyboard, configurable keybindings, persistent settings. Section detail in [experience.md](experience.md).

**Runtime-loaded UI** — swappable Layouts; Plugins; Themes; the default bundle shipped as mods; drop-in user mods; live reload.

**Bundled default experience** — a default Layout resembling herdr's, a **Spaces** sidebar (Machines → Spaces → Tabs → Panes) and an **Agents** sidebar, settings UI, keybind handling, themes, command palette.

**Harness support** — every harness herdr supports, same integrations: detection, status (idle/working/done/blocked), sidebar rollups, notifications, session resume. Day one.

**Notifications** — in-app and OS notifications; clicking one focuses the pane that triggered it; settings for this. Day one.

**Machines** — SSH including ProxyJump; suggestions from the system's `~/.ssh/config`; the actual list lives in an app-owned config file in the same format; add/remove; dedupe by address when an alias changes; show the herdr-core version installed on each machine and update it remotely; a Machines section in settings/menu. Day one.

**Persistence** — layout/spaces arrangement persistence and session restoration; bundled features, with kernel storage likely (D-014). Details in [storage-and-restore.md](storage-and-restore.md).

**Mod management** — the bundled settings UI lists and manages mods with Layout / Theme / Plugin categories, enable/disable including bundled mods.

**herdr-core sharing** — this app and herdr share the same terminals, spaces and layouts via the same app identity; terminals from other app names are not shown; herdr-core remains the source of truth (D-002). Mechanism to verify: OQ-001, OQ-002.

## Non-goals

- **Not a built-in agent or model.** The harness is external; the app does not host or wrap it.
- **No permission/approval system, no sandbox as a product requirement.** Mods are trusted code; protection is about not crashing and recovering.
- **No marketplace in the bundled app.** Someone may build one as a mod later.
- **Not a fork of herdr or herdr-app**, and not a replacement for the herdr TUI — another client of the same runtime. No compatibility promise for herdr's `herdr-plugin.toml` plugins (they already run as terminal programs; OQ-018).
- **No feature accretion in the kernel.** A feature that can be a bundled mod is a bundled mod.
- **No hosted service/monetization work** now.

## Success

The demo that says this is real: terminal + harness running; the owner asks for a panel; the harness writes the mod; the panel appears in the running app; owner and harness iterate; no restart, no approval step. Plus: app and herdr show the same terminals/spaces, a terminal closed in one closes in the other, and the default bundle gives herdr-parity terminal/agent behavior on day one.

## Open product input

- The owner's reference screenshot did not arrive (OQ-035); the visual target for the default Layout is open (OQ-008).
- All undecided product questions are in [open-questions.md](open-questions.md).
