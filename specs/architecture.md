# Architecture

**Status:** Accepted shape and principles (from `decisions.md`); the kernel charter and several boundaries are **Proposed** pending the open questions named.

## Shape

```text
herdr-core (external)                        harness (external)
  terminals, machines, events,                 a CLI in a terminal;
  status reports, files, docs                  edits mod files on disk
        │                                            │
        │ connection (carried by the kernel)         │ files
        ▼                                            ▼
┌──────────────────────── KERNEL (compiled in) ────────────────────────┐
│ herdr connection · terminal subsystem · mod loader · storage ·        │
│ events/status · key/command dispatch · windows · recovery · broker    │
└───────────────────────────────────────────────────────────────────────┘
        │ loads at runtime (file-based)                │ hosts OS windows
        ▼                                              ▼
   MODS: Layout, Plugins, Themes            main window + detached windows
   (bundled defaults + user mods, same format)
```

The harness is not inside the app. The app does not host a model or agent; "the app builds itself" means the harness edits files the loader watches (D-001, D-013, D-017).

## Layers

| Layer | Lives in | Owns |
|---|---|---|
| **herdr-core** (external) | `hc` / its background core | Terminals, their lifetimes, machines, status reports (OSC 7501), events, templates, files, opaque documents. Draws nothing. Source of truth (D-002). |
| **Kernel** | compiled into the app | The stable mechanisms listed below. No product features. |
| **Bundled mods** | app's defaults directory (files) | The out-of-the-box product: default Layout, spaces/tabs/panes UI, agent UI, settings UI, notifications behavior, machine management, harness support layer, themes… (D-007). Editable, disableable. |
| **User mods** | user's app-home mod directories | Same format and loader as bundled mods (D-007). |
| **Harness** | a terminal | Whatever the owner runs (OMP, Pi, Claude Code, …). Has ordinary file and PC-control access. |

## Accepted boundary rules (binding)

- **herdr-core is the source of truth** for terminals and shared state. The app shares the herdr app identity so both show the same terminals, spaces and layouts; terminals created under a different app name are not shown; closing a terminal elsewhere removes it here (D-002). Mechanism to verify: OQ-001, OQ-002.
- **The terminal subsystem is in the kernel and is the stable seed.** Mods must not be required for terminals to work, and a mod failure must not take the terminal subsystem down (D-003).
- **How the terminal is displayed is up to the Layout**; the terminal is not owned or drawn by mods (D-003, D-004).
- **Everything else is a mod**: Layout (whole-app shell), Plugin (builds on the Layout), Theme (applies to Layout, inherited by plugins). Bundled and user mods use the same format and loader from different directories; bundled mods can be disabled/enabled like user mods (D-007).
- **Mods are trusted code** with no capability limits: no approval prompts, no sandbox product requirement, no marketplace in the bundled app. The boundary is stability and organization, not security (D-008).
- **Live reload** is expected: a harness edit appears in the running app (D-013).
- **Layout persistence and session restoration are bundled policy**, not kernel policy; the kernel may provide the storage mechanism (D-014, tentative).
- **Harness parity is day one**: all supported harnesses, detection, status, integrations, notifications, session restoration (D-010).

## Kernel charter — Proposed (OQ-010)

Test for membership: *what must work with zero mods loaded, plus what every Layout needs to remain stable.*

The kernel owns, and only owns:

1. **App lifecycle and windows** — single-instance handling, the main window, hosting detached windows, routing native menus/shortcuts/tray events (if any). It does not decide what menu items exist or what chrome looks like.
2. **herdr-core connection** — attach/detach/reconnect, protocol negotiation, subscriptions, event fan-out, backpressure, terminal addressing (local and remote machines). It never interprets Spaces, Tabs or Layouts.
3. **Terminal subsystem** — the stable seed: terminal service (attach streams, input encoding, scrollback, VT/emulation via libghostty, selection/clipboard semantics, kitty images) and the rendering surface that mods host. See below.
4. **Mod loader/runtime** — discovery, manifest validation, load order, enable/disable, live reload, error capture/quarantine, safe mode, and the broker that exposes the public API to mods. Same loader for bundled and user mods.
5. **Event/status bus** — herdr-core events plus terminal status from core (OSC 7501) plus machine connection state, fanned out to the app. It does not compute harness detection policy.
6. **Command and key dispatch** — key capture, action registry, keymap store, dispatch to mod actions; settings store (not the UI).
7. **Storage service** — per-mod private durable storage and the kernel's own settings/keybinds store (Proposed, OQ-006).
8. **Settings schema registry** — the kernel's settings and mod-declared settings schemas so a settings UI can be rendered and validated.
9. **Public API surface / broker** — the only door between mods and the kernel (OQ-027).
10. **Recovery** — boot without mods, fallback window with a usable terminal, mod error reporting, safe mode (OQ-013, OQ-032).
11. **Observability** — logs and error records readable by the owner and the harness (OQ-T08).
12. **App update mechanism** — if the app self-updates (OQ-T09).

The kernel does **not** own (proposed): any product UI; Spaces/Tabs/Panes arrangement and state; Layout (shell) definitions or persistence; session restoration policy; harness detection/integration/resume policy; default keymaps; notification policy or presentation (only event delivery and the OS-notification primitive); SSH config, machine suggestions, dedupe, machine UI, remote core version/update; the mod manager UI; themes; file/git explorer, Jira, annotation surfaces, etc.

Grey areas still to settle in OQ-010: where the harness support layer lives (kernel vs bundled core plugin) — see OQ-005; whether machine management is a bundled plugin using kernel/hc APIs; whether the default keymap is bundled configuration.

## Mechanism vs policy — Proposed split

| Concern | Kernel mechanism | Policy owner (bundled mod unless noted) | Question |
|---|---|---|---|
| Terminal stream, drawing, images | herdr-core client + terminal subsystem | — (kernel) | D-003/OQ-031 |
| Where/how a terminal appears | Surface hosting | Layout / space arrangement | D-003 |
| Spaces, Tabs, pane arrangement | None; state comes from the shared source | Bundled Spaces/Layout mod | OQ-002 |
| Harness state | Raw OSC 7501/events from core | Detection, integrations, resume, Agents UI | OQ-005 |
| Notifications | Event delivery + OS notification primitive | When/what to notify, click target, sounds, settings | OQ-021 |
| Storage | Per-mod durable store | What to store: layout persistence, settings, session restore | OQ-006, D-014 |
| Keys | Capture + dispatch + action registry | Default keymap, keybind editor | OQ-019 |
| Machines | herdr-core machine APIs | SSH config file, suggestions, dedupe, UI, version/update flow | OQ-003, OQ-015 |
| Settings | Schema registry + store | Settings UI, defaults | OQ-020 |
| Mods | Loader/live reload/errors | Manager UI | OQ-026 |
| App shell, chrome, look | Windows, surface hosting | Layout mod + theme | OQ-008, OQ-009 |

**The rule:** *mechanism in the kernel, policy in bundled mods.* The kernel never learns what a Space, Layout, Session or agent UI is. If a kernel change needs to know one of those, it belongs in a mod.

## Trust and isolation

- **Accepted:** mods are trusted local code with no approvals and no artificial capability limits (D-008). Subprocesses, HTTP/auth, files, HTML, herdr-core access are all fair game for plugins.
- **Proposed (OQ-T03):** no runtime-loaded code executes in the Electron main process. Mod code runs in renderers/utility processes and reaches the kernel through the broker. This is **crash containment, not a security sandbox** — a trusted plugin can still do anything the user can. It exists so a broken/hanging mod cannot take down the kernel, the herdr connection, or the terminal subsystem.
- **Proposed:** a broken or slow mod is quarantined; terminals and other mods keep working. Exact behavior in OQ-013.
- **Accepted:** the terminal subsystem survives mod failures; the app must always be able to show a working terminal (see Recovery).

## Terminal subsystem

- **Accepted:** in the kernel; Ghostty/libghostty with kitty image support (D-003, D-004). The terminal is the seed that exists before any mod loads.
- The Layout decides placement, size, focus, visibility and framing; the kernel owns the emulator/renderer state and draws the terminal contents. Layouts do not instantiate their own emulators.
- **Proposed (OQ-031):** swapping the engine (e.g., xterm) later is a kernel-level engine replacement behind a versioned terminal-surface contract, configured rather than dropped in as an ordinary plugin. The boundary should make it possible; v1 ships Ghostty.
- **Risk:** embedding a Ghostty-quality terminal in Electron (native rendering surface vs. web rendering, IME, accessibility, images, performance) is the highest technical unknown in the project. Prove it in a spike before building on it (OQ-T02).

## Runtime loading and live reload

- **Accepted:** mods are files loaded at runtime; the harness's edits show up live without approval or restart (D-013). Bundled and user mods share one loader (D-007).
- **Proposed (OQ-014):** the loader watches mod directories, validates changed manifests, swaps a mod in place (or reloads its views), preserves unrelated state, surfaces failures, and never requires a restart to pick up a file change. herdr-app currently needs a layout switch or restart to see added/renamed mod folders — we intend to do better (research notes).
- Open details: reload granularity (file vs mod vs layout), preserving plugin state across reloads, partial failures, ordering when several files change at once.

## Persistence and restoration

See [storage-and-restore.md](storage-and-restore.md). Kernel mechanism (proposed), bundled policy: Layout persistence (arrangement, tabs, pane sizes, names) and session restoration (re-attaching to live herdr-core terminals after app close; relaunching harnesses with resume commands after a machine/core restart). Restoration must be independent of which Layout is active.

Shared Spaces/Layout state with herdr clients is subject to OQ-002 — the app must not create a second authoritative store.

## Windows

- **Accepted:** the app has a main window; plugin views can also detach into their own OS windows (e.g., a file/git explorer shown docked *or* popped out) (D-009).
- **Proposed (OQ-025, OQ-022):** one main window with any number of detached windows, all under one kernel process model with shared state; whether multiple main windows/instances are allowed is open.

## Recovery — Proposed (OQ-013, OQ-032)

- The app always starts the kernel, even if every mod is broken.
- A fallback/safe surface offers at least one usable terminal, a summary of mod errors, and a way to disable or reset a mod (and the saved Layout) without editing files.
- Errors are recorded where the owner and the harness can read them; repeated crash loops can auto-disable the offending mod (to confirm).
- `--safe-mode` (or equivalent) loads the kernel and fallback only. Exact UI open.

## Enforcing the boundary once code exists

Prose will not hold the line. When code lands, the boundary MUST be machine-checked:

- The kernel package cannot import mod/SDK code; mods cannot import kernel internals — only the public API types.
- The public API/broker surface is generated from one schema and versioned.
- CI: import allowlist; kernel build with mods deleted; boot-with-zero-mods test; mod crash/error test proving the terminal survives; contract tests for herdr-core events (a terminal closed elsewhere disappears).
- Mod-touching PRs state which spec/decision they implement and whether the kernel changed; kernel changes need a justification against the membership test.

## Relationship to the references

- From **herdr-app**: the file-based model (layouts, mods, themes in an app home), a layout contract with stable ids/shared keys, shipped files that are replaced on update, self-contained mods, an isolated test home. We keep those ideas; we exceed herdr-app with real live reload, full plugin capabilities (subprocesses, HTTP), detached windows, and structured error reporting (see `mods.md`).
- From **MultiAgent**: settings/palette styling and theme tokens to reuse where sensible (D-018, OQ-036); its architecture is not the model to copy because it is not extensible from the ground up.
- From **herdr**: terminal/multiplexer/agent/notification behavior; not its plugin format (herdr plugins are executable workflow packages with terminal panes only — see research notes).

## Open questions

See [open-questions.md](open-questions.md). Boundary-critical: OQ-001, OQ-002, OQ-005, OQ-006, OQ-010, OQ-011, OQ-013, OQ-014, OQ-031, OQ-T02, OQ-T03.
