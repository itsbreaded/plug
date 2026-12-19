# Architecture

> **Closed reference.** See the [single product spec](README.md#delivery-register) for current requirements, evidence and remaining work. Keep this snapshot for historical links.

**Status:** The boundary rules below are **Accepted**. The v1 implementation is described where decisions settle it; the full kernel charter and mechanism/policy split remain **Proposed** ([OQ-010](open-questions.md#oq-010--ratify-the-kernel-charter)). See [decisions](decisions.md) for binding decisions and [implementation verification](research/plug-app-verification.md) for evidence.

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

This diagram shows the intended boundary, not a checklist of implemented services. For the external harness authoring loop, see [Product](product.md#the-owner-and-the-loop).

## Layers

| Layer | Lives in | Owns |
|---|---|---|
| **herdr-core** (external) | `hc` / its background core | Terminals, their lifetimes, machines, status reports (OSC 7501), events, templates, files, opaque documents. Draws nothing. Source of truth (D-002). |
| **Kernel** | compiled into the app | The stable mechanisms listed below. No product features. |
| **Bundled mods** | app's defaults directory (files) | The out-of-the-box product: default Layout, spaces/tabs/panes UI, agent UI, settings UI, notifications behavior, machine management, harness support layer, themes… (D-007). See [management rules](mods.md#management-ui). |
| **User mods** | user's app-home mod directories | Same format and loader as bundled mods (D-007). |
| **Harness** | a terminal | Whatever the owner runs (OMP, Pi, Claude Code, …). Has ordinary file and PC-control access. |

## Accepted boundary rules (binding)

- **herdr-core owns terminals and shared state.** See the [shared/local split](herdr-core.md#sharing-with-herdr-app-desktop) (D-002, D-020, D-026, D-036).
- **The terminal subsystem is in the kernel and is the stable seed.** Mods must not be required for terminals to work, and a mod failure must not take the terminal subsystem down (D-003).
- **How the terminal is displayed is up to the Layout**; the terminal is not owned or drawn by mods (D-003, D-004).
- **Normal product UI is mod-owned.** Bundled and user mods share a loader; see [Mods](mods.md) for the model and formats (D-007, D-029). The minimal [recovery UI](#recovery) is kernel-owned (D-021).
- **Layout persistence and session restoration are bundled policy**, not kernel policy; the kernel may provide the storage mechanism (D-014, tentative).
- **Harness parity is day one.** Plug Startup Instructions owns startup guidance and exposes agent reports to automation. The Agents UI reads terminal status from core. Session Restoration owns recovery policy. See [Harness support](herdr-core.md#harness-support-day-one-d-010) (D-010, D-065, D-096).

### Bundled settings

**Accepted (D-093).** Every setting shipped with Plug must make sense to someone who knows what they want to change but has no knowledge of how Plug implements it. This applies across the default Layout and all bundled mods, wherever a control appears.

- Offer a sensible default and a control that matches the task. Use plain labels and show the effect of a choice when the result would otherwise be hard to predict.
- Keep configuration syntax, internal identifiers, fallback rules and serialized data behind the control. Users can enter values they know, such as a machine address. Plug handles the technical representation.
- Leave fine-grained implementation choices to user-authored mods. An advanced section in the default bundle is still subject to this rule.

**Review check.** Can someone make the change and understand the result without looking up syntax, editing configuration or knowing an internal name? If that requires expert knowledge, simplify the control or leave the capability to a user mod.

## Kernel charter — Proposed (OQ-010)

Test for membership: *what must work with zero mods loaded, plus what every Layout needs to remain stable.*

The kernel owns, and only owns:

1. **App lifecycle and windows** — single-instance handling, the main window, hosting detached windows, routing native menus/shortcuts/tray events (if any). It does not decide what menu items exist or what chrome looks like.
2. **herdr-core connection** — attach/detach/reconnect, protocol negotiation, subscriptions, event fan-out, backpressure, terminal addressing (local and remote machines). It never interprets Spaces, Tabs or Layouts.
3. **Terminal subsystem** — the stable seed: terminal service (attach streams, input encoding, scrollback, VT/emulation via libghostty, selection/clipboard semantics, kitty images) and the rendering surface that mods host. See below.
4. **Mod loader/runtime** — discovery, manifest validation, load order, Plugin enable/disable, live reload, error capture/quarantine, safe mode, and the broker that exposes the public API to mods. Same loader for bundled and user mods.
5. **Event/status bus** — herdr-core events plus terminal status from core (OSC 7501) plus machine connection state, fanned out to the app. It does not compute harness detection policy.
6. **Command and key dispatch** — key capture, action registry, keymap store, dispatch to mod actions; settings store (not the UI).
7. **Storage service** — per-mod private durable storage and the kernel's own settings/keybinds store (Proposed, OQ-006).
8. **Settings schema registry** — the kernel's settings and mod-declared settings schemas so a settings UI can be rendered and validated.
9. **Public API surface / broker** — the only door between mods and the kernel (OQ-027).
10. **Recovery** — boot without mods, fallback window with a usable terminal, mod error reporting, safe mode (OQ-013, OQ-032).
11. **Observability** — logs and error records readable by the owner and the harness (OQ-T08).
12. **App update mechanism** — if the app self-updates (OQ-T09).

The kernel does **not** own (proposed): any product UI; Spaces/Tabs/Panes arrangement and state; Layout (shell) definitions or persistence; session restoration policy; harness detection/integration/resume policy; default keymaps; notification policy or presentation (only event delivery and the OS-notification primitive); SSH config, machine suggestions, dedupe, machine UI, remote core version/update; the mod manager UI; themes; file/git explorer, Jira, annotation surfaces, etc.

Grey areas still to settle in OQ-010: whether machine management is a bundled plugin using kernel/hc APIs; whether the default keymap is bundled configuration.

## Mechanism vs policy — Proposed split

| Concern | Kernel mechanism | Policy owner (bundled mod unless noted) | Question |
|---|---|---|---|
| Terminal stream, drawing, images | herdr-core client + terminal subsystem | — (kernel) | D-003/OQ-031 |
| Where/how a terminal appears | Surface hosting | Layout / space arrangement | D-003 |
| Spaces, Tabs, pane arrangement | Core document access; the [shared/local state split](herdr-core.md#sharing-with-herdr-app-desktop) is accepted, but v1 kernel actions currently handle Spaces/Tabs/Panes | Bundled Spaces/Layout mod | OQ-010; D-026, D-036 |
| Harness state | Raw OSC 7501/events from core | Agents UI and plugin automation | D-065, D-096 |
| Session restoration | Terminal lifetime and native recovery in core | Session Restoration plugin | D-061, D-096 |
| Notifications | Event delivery + OS notification primitive | When/what to notify, click target, sounds, settings | OQ-021 |
| Storage | Per-mod durable store | What to store: layout persistence, settings, session restore | OQ-006, D-014 |
| Keys | Capture + dispatch + action registry | Default keymap, keybind editor | OQ-019 |
| Machines | herdr-core registry and brokered SSH discovery and hc actions | Machine list, suggestions and update controls | [D-083](herdr-core.md#machines), OQ-010 |
| Settings | Schema registry + store | Settings UI, defaults | OQ-020 |
| Mods | Loader/live reload/errors | Manager UI | OQ-026 |
| App shell, chrome, look | Windows, surface hosting | Layout mod + theme | OQ-008; D-029 |

**Proposed boundary test:** *mechanism in the kernel, policy in bundled mods.* This is a placement rule for the proposed charter, not a description of v1; the current broker exposes kernel actions for Space/tab/pane mutations.

## Trust and isolation

- **Accepted:** mods are trusted local code with no approvals and no artificial capability limits (D-008). Subprocesses, HTTP/auth, files, HTML, herdr-core access are all fair game for plugins.
- **Accepted and implemented for v1 (D-029):** runtime JS executes in the renderer behind the kernel API broker, never in Electron main. The v1 broker does not yet expose all desired plugin capabilities; see [current limits](../app/MODDING.md#current-limits). The boundary is for stability, not a sandbox requirement.
- **Open (OQ-T03, OQ-013):** stronger isolation for hangs or process crashes, and repeat-failure quarantine. The implemented import/render containment is described under [Recovery](#recovery); it does not prove protection from a hung renderer.

## Terminal subsystem

A focused transient terminal owns terminal input and clipboard shortcuts. Suppress structural shortcuts targeting the underlying pane during [helper viewing](subagents.md#helper-placement) (D-203).

**Terminal backgrounds (D-190, D-198).** Panes and the live palette resolve one shared client background. [TerminalPane](../app/src/renderer/src/app/TerminalPane.tsx) layers artwork behind the transparent default cells. Text, explicit cell colors, input and terminal lifetime remain independent. The renderer shares decoded images and object URLs by local file path while mounted and revokes URLs on last release. [Background colors](mods.md#theme) use the shared image decode or gradient stops, including temporary Layout previews (D-201). The renderer validates sampled tokens and applies the saved hue to the result when following the image (D-199). A missing or invalid image leaves the normal terminal surface visible. The bundled Layout owns [configuration](experience.md#settings).

- **Accepted and implemented:** the kernel owns the Ghostty/libghostty terminal surface, including Kitty virtual placements (`U=1` / `U+10EEEE`). xterm.js was rejected for v1; herdr-core is not patched, forked or modified (D-003, D-004, D-025; OQ-T02 resolved).
- **Implemented** When a terminal requests Win32 input mode (DEC 9001) and Kitty keyboard flags are zero, send a plain Escape as a Windows key press and release. Track the request per surface across chunks and pane focus changes. Preserve [selection handling](terminal-selection.md) and other keyboard protocols. See [verification](research/plug-app-verification.md#windows-escape-after-pane-switches).
- **Accepted (D-092)** On mixed-color terminal rows, extend only the final cell background into the unused fraction of a column. Preserve the selected tab, default-colored endings, and cursor size.
  WTerm 0.6.1 fills uniform rows only. The live canvas stops at the grid boundary, so use the final visible cell's resolved background for the remaining pixels. A wide character uses its leading cell. Clear the fill on reused rows and short history lines.
  Verified on the Windows working tree, 2026-12-17. From app/, `node scripts/row-edge.mjs` captured isolated Electron screenshots at 1400 and 940 pixels (100%, plus 110% and 90% respectively). The status tab fixture, default endings, wide and reverse cells and redraw passed. This used a VT fixture, without a live Codex session. Build, typecheck, unit, contract, dim and zoom checks passed.
- **Accepted (D-051)** Faint text (SGR 2) on an explicit background dims only the foreground. A uniform full-width background fills the remaining fraction of a cell at the right edge, including in scrollback. Preserve intentional background changes within a row. WTerm 0.6.1 applies opacity to the whole span and excludes dim cells from its row fill. The surface blends the displayed ink with the background before drawing and leaves the VT data intact. Run `npm run test:dim` in `app/` to verify the pixels.
- Kitty Unicode placeholder graphemes occupy their original cells but render as blanks in the text layer, including in scrollback and when no image pixels cover them. The graphics layer still resolves them as image placement data. The renderer skips retained-cell scans until a possible placeholder lead byte arrives. Pure viewport scrolling moves the existing canvases with their grid. The placement tracker streams control fields across writes and leaves payload decoding to Ghostty. The decoded canvas cache evicts oldest entries to stay within 32 MiB. See [F-04](reviews/2026-12-17-terminal-dom.md#f-04--major--text-scrolling-scheduled-full-retained-grid-scans) for remaining work.
- Plug persists a bounded per-terminal copy of Kitty virtual image data and placement geometry in the app's local profile, keyed to the terminal's creation identity. A cold Plug launch restoring a running terminal, and an emulator replacement within the same process, can render replayed placeholder cells from this cache when the attach stream omits the image payloads. If Plug never received the payload, only the child retransmitting it can restore the image. Cache failures must not block terminal attachment.
- The Layout decides placement, size, focus, visibility and framing through a surface handle. The kernel owns the live emulator and its scrollback and images. Switching or reloading a Layout must not dispose of the emulator or disconnect the terminal.
- **Open (OQ-031):** the future engine-swapping and surface-versioning contract. The spike's fresh-emulator test adapter switch was a comparison tool, not a production feature.

### Windows terminal spike (OQ-T02)

The historical comparison used one isolated host, identical byte fixtures and stock OMP to test Kitty placement, local/SSH image workflows, reattach, input and performance. See [spike methods and results](research/windows-terminal-spike.md) and [app continuation verification](research/plug-app-verification.md). The experimental OSC 5522 core patch is historical evidence only, not the production paste path (D-025, D-027).

## Runtime loading and live reload

**Accepted and implemented (D-013, D-028):** one loader watches bundled and user directories with debounce. Active layouts, themes and plugins reload without restart or approval; active Layout reloads preserve live terminal surfaces. See [Recovery](#recovery) for failure handling, [mod authoring](../app/MODDING.md#live-edit-workflow) for the workflow and [OQ-014](open-questions.md#oq-014--live-reload-semantics) for unsettled state/order semantics.

**Implemented (D-055)** The kernel owns plugin generation tracking, lifecycle handoff, diagnostic records and managed host operations. Layouts own docking, extension placement, menus and local views. Terminal inspection reads the existing renderer surface, while herdr-core remains the runtime owner. See [the plugin contract](mods.md#plugin) for these mechanisms and [storage](storage-and-restore.md#kernel-storage) for credential persistence.

## Persistence and restoration

See [Storage and restore](storage-and-restore.md) for app-local persistence and bundled session policy, and [herdr-core integration](herdr-core.md#sharing-with-herdr-app-desktop) for the authoritative shared tree.

## Windows

- **Accepted requirement (D-009):** the app has a main window and must support docked and detached plugin views. [Plugins](mods.md#plugin) can open native child windows under D-049.
- Under **D-049**, a mod can render directly into a blank child window or use a React portal. It chooses the interaction and state model. Each window belongs to a live plugin instance and ends with it or its parent renderer. A mod can persist state and reopen windows on activation. Multiple main windows and background operation remain open (OQ-022).
- Ordinary launches omit the test kernel global. The host blocks document navigation and arbitrary popups. The renderer contract check requires a connected isolated core and denied file probes. The loopback asset server uses a per-launch URL and serves only files within the canonical layouts, mods and themes trees. Trusted local file access uses the explicit host API.

## Recovery

- **Accepted and implemented (D-021, D-028):** the kernel can boot without mods. Its fallback UI provides a terminal, diagnostics and Layout reset (D-088) without depending on the active Layout.
- `--safe-mode` skips all mods. `--no-bundled-mods` skips bundled mods only; it can be used for zero-mod boot if no user mods are present.
- Invalid theme or Layout saves keep the last working theme/Layout; a Layout render crash falls back to recovery. Plugin import and panel failures are contained and reported.
- **Open (OQ-013, OQ-032):** repeated-crash Plugin auto-disable, terminal selection and behavior when the core is unavailable. See [runnable checks and evidence](research/plug-app-verification.md#initial-continuation-passfail-matrix-observed).

## Enforcing the boundary

The [plugin API](../app/MODDING.md) exposes pane lookup, focus, zoom and transient previews for unplaced live terminals. Plugins own presentation, target selection and command mapping. The kernel retains terminal ownership. Program execution accepts an optional deadline in milliseconds.

**Quiet tests (D-204).** The [shared test launcher](../app/scripts/lib-run.mjs) starts Electron with `--mute-audio` so isolated runs can exercise layout and plugin sounds silently. Normal launches keep their audio settings.

The boundary MUST be machine-checked. [Current checks](../app/README.md#commands-and-checks) cover renderer broker exposure, zero-mod boot, mod failure containment and shared terminal create/close propagation. The following is the full enforcement design, not a claim that all CI and schema tooling exists:

- The kernel package cannot import mod/SDK code; mods cannot import kernel internals — only the public API types.
- The public API/broker surface is generated from one schema and versioned.
- CI: import allowlist; kernel build with mods deleted; boot-with-zero-mods test; mod crash/error test proving the terminal survives; contract tests for herdr-core events (a terminal closed elsewhere disappears).
- Mod-touching PRs state which spec/decision they implement and whether the kernel changed; kernel changes need a justification against the membership test.

## References and open work

See [Product references](product.md#references) for what each reference contributes and [open questions](open-questions.md#kernel-and-boundaries) for the unratified charter and boundary details.
