# Storage and restoration

**Status:** Accepted: layout persistence and harness session restoration are bundled features (D-014); the kernel may provide storage (owner tentative). Everything about the storage service and restore semantics below is **Proposed** until the open questions are answered.

## Two kinds of state

1. **Shared, authoritative state** — terminals, machines, agent status, shared Spaces/Tabs/layouts. This belongs to herdr-core (or wherever OQ-002 establishes that clients share it) and is mirrored from events. The app MUST NOT keep a private authoritative copy (D-002).
2. **App/mod state** — settings, keybindings, the persisted Layout/arrangement, per-mod data, notification seen-state, harness resume bookkeeping. This is stored by the app's storage mechanism, with policy owned by bundled mods.

## Kernel storage service — Proposed (OQ-006)

The owner's instinct ("the kernel may even ship some kind of native storage that plugins can utilize") is recorded and recommended. Proposed shape, product-level:

- The kernel gives each mod a **private durable data area** keyed by mod id: a small key/value store plus a folder for files.
- The mod owns its format and migrations; the kernel never interprets the contents.
- It survives app restarts and app updates. Same mechanism serves the kernel's own settings/keybinds namespace and the bundled mods (layout persistence, session bookkeeping, settings).
- It is **not shipped in a zip**: code is portable, personal state is not (Proposed). A zip can carry static defaults/assets, not user state.
- Disabling a mod keeps its data. Removing a mod keeps it by default (or offers keep/delete — open). A reset/wipe action exists so a broken state can be cleared when an agent corrupts it.
- Mods cannot read each other's data (shared state goes through an explicit mod-to-mod mechanism, if any). A plugin that needs a database (e.g. SQLite) puts the file in its own folder.
- The kernel is not a general database; no schema knowledge of layout/session/etc.

Open (OQ-006): whether this exists in v1, the exact API, whether anything is shared with herdr clients, and whether kernel storage is local files or herdr-core `doc.*` documents (OQ-002 may force a shared mechanism for the Spaces/Layout data).

## What is persisted (proposed owners)

| Data | Owner (bundled mod unless noted) | Notes |
|---|---|---|
| App settings, kernel settings | Kernel store / settings plugin | Schema in kernel; UI in settings plugin |
| Keybindings | Kernel keymap store | Defaults from bundled files |
| Current Layout, Spaces/Tabs, pane arrangement, pane sizes, names, active tab | Spaces/Layout plugin | If shared with herdr clients, comes from the shared source (OQ-002), not a copy |
| Session bookkeeping (harness session identity, resume info, which terminal belongs to which pane) | Harness/session plugin | Works with herdr-core `keep` / OSC 7577 resume info |
| Mod state (UI state, caches, plugin data) | Each mod | Via storage service |
| Notification seen/done state | Notifications plugin | herdr keeps per-client "seen" state; to be matched |
| Window geometry / detached windows | Kernel | Implementation detail |

## Session restoration — cases and open semantics

Three distinct events must not be conflated:

1. **App closes / reopens while herdr-core still runs.** Terminals never stopped. The app restores the persisted arrangement and reattaches. Nothing is relaunched. (Terminals are owned by herdr-core, not the app.)
2. **Computer or herdr-core restarts.** Processes are gone. herdr-core `keep` terminals recover using their **OSC 7577 resume command** where a program reported one, otherwise a fresh shell; ordinary exits and kills are final and not resurrected. Harness integrations provide session identity and resume commands. The app's bundled behavior relaunches/attaches harness sessions in their former places.
3. **A terminal is closed by the user (here or elsewhere).** It is gone; never resurrected. herdr-core is the source of truth.

Principles (proposed):

- Restoration is **independent of the Layout**: swapping the shell must not lose session restoration; the new Layout displays the restored terminals.
- Remote machines: if the remote herdr-core is still running, its terminals are alive and simply reattach; only dead remote sessions would be resumed. (Verify against OQ-001/OQ-002 mechanism.)
- Non-harness programs are not auto-rerun with guessed commands; they come back as empty shells in their old spots (proposed).
- Auto and silent, no prompt (proposed); depends on handling partially restored layouts.

Open (OQ-012, blocking for the restore feature):

- Confirm the proposed after-restart behavior: auto-resume harness sessions with resume info in their old panes; other terminals as empty shells in place; closed terminals stay closed.
- What happens with no resume information; whether `keep` is always used for harness terminals; how herdr TUI's resume behavior maps onto herdr-core's `keep`/OSC 7577.
- Whether restoration is independent of the active Layout (recommended yes).
- Remote machine behavior after local reboot vs remote core restart.

## Layering

Kernel: storage mechanism and herdr-core connection/terminal creation. Bundled mods: what to store, when to restore, what to relaunch. The kernel never knows what a Space, Layout or Session is (see architecture.md).

## Open questions

OQ-002 (shared state location), OQ-006 (storage service), OQ-007 (bundled edits vs updates and where state lives), OQ-012 (restore semantics), OQ-013 (recovery from corrupted state).
