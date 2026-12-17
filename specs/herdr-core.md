# herdr-core integration

**Status:** Integration requirements and the desktop sharing mechanism are **Accepted** (D-002, D-020, D-026). Machine, harness and other integration policies remain open. See [reference research](research/herdr-notes.md) and [implementation verification](research/plug-app-verification.md).

## Accepted requirements

- **Source of truth (D-002):** herdr-core owns terminals and shared state. The app mirrors it from events and never keeps a private authoritative copy.
- **Desktop interoperability (D-002, D-020):** Plug and **herdr-app desktop** share the structural Space/tab/pane tree and live terminals. The herdr TUI is a behavior reference, not a shared-state client. See the [shared/local split](#sharing-with-herdr-app-desktop).
- **Visibility (D-002):** terminals in the herdr-app desktop scope must appear here; terminals outside that scope must not. Closing a shared terminal in either client must remove it from both.
- **Harness parity (D-010):** every harness herdr supports, with the same detection, status, integrations, notifications and session resume, is a day-one requirement. Core supplies program reports, not herdr's detection/integration layer.
- **Spaces (D-005):** same structure and logic as herdr: Machines → Spaces → Tabs → Panes; a Space has a directory chosen; splits horizontal/vertical.
- **Restoration (D-014):** session restoration and layout persistence are bundled features, using herdr-core state.

## What herdr-core actually provides (verified, `hc 0.1.23`)

- Owns persistent terminal processes, stream attachment, terminal facts, OSC 7501 reports, remote machines, file operations and versioned opaque JSON documents. It does not draw terminals, recognize harnesses or expose a workspace/app-name API.
- Exposes the protocol-generation-1 schema via `hc schema`. Clients can connect over a Unix socket, Windows named pipe or `hc connect` stdio. Plug's Windows implementation uses the framed named pipe.
- Core updates can keep running terminals. Lost `keep` terminals can use OSC 7577 resume information; ordinary exits and kills are final.

For protocol methods, events and fields, see [reference research](research/herdr-notes.md).

## Sharing with herdr-app desktop

**Accepted and verified (D-026; OQ-001/OQ-002):** Plug and herdr-app desktop read/write the core's `herdr-app` document (`doc.get` / `doc.set`) for the Spaces → Tabs → Panes tree and use `terminal.list` for live terminals. Structural creation/close updates shared state and propagates across clients. The document, not terminal `identity` (TERM_PROGRAM), provides the desktop scope. Plug must not create a second authoritative tree.

Each client keeps its own app home. Plug records active Space/tab/pane focus, zoom, splitter weights and local pane operations (moves/swaps, D-036) in `view.json`. These actions never rewrite the shared document or herdr-app's local files. Layout mod selection, theme, settings and keybindings are also app-local. Structural splits and tabs that create terminals update the shared document; moving an existing pane locally does not.

**Current limit (OQ-017):** herdr-app can adopt raw `hc` terminals by `herdr.space` / `herdr.tab` labels; Plug does not yet adopt labeled terminals outside the document. Finished-terminal and related visibility rules remain open. See [isolated parity evidence](research/plug-app-verification.md#shared-app-name-semantics-implemented-d-026).

## Machines

Accepted (D-012):

- SSH including ProxyJump; local and remote machines in one app.
- **Suggestions** are prepopulated from the system's `~/.ssh/config`; **actual machines** live in the app's own config file in the same format as `~/.ssh/config`, owned by the app. The two are interchangeable; machines from the system config appear as suggestions until added; add/remove and edit.
- Deduplication by address: if the hostname/alias changes when the user adds it, the address should dedupe (one machine per resolved target, not per alias).
- Show the herdr-core version installed on each machine and update it remotely from the app; a Machines section in the settings/menu.

Direct SSH was verified against an isolated core. ProxyJump and remote core update UX were not exercised in the [app verification](research/plug-app-verification.md). Open: SSH-config/core registry sync (OQ-003), whether a Space may span machines (OQ-004), remote update UX (OQ-015) and version/compatibility policy (OQ-016).

## Harness support (day one, D-010)

herdr-core reports only what programs send via OSC 7501. The rest of "same harnesses, same integrations" is herdr's layer, living in the herdr TUI, not core:

- Screen/process detection manifests for supported harnesses (bundled TOMLs plus remote manifest updates), state rules for `idle` / `working` / `blocked` (blocked only on matching prompts), `unknown` fallback.
- Per-harness integration hooks that report session identity/state and resume commands. The supported harness inventory is in the [reference research](research/herdr-notes.md).
- Some harnesses report state themselves (no install needed); others are detected by screen/process.
- State rollups (pane → tab → space), per-client "done" badges, notifications on done/blocked, jump-to-blocked, agent naming, `wait`/`send` over the socket.

This parity layer must be ported or reimplemented. Plug already displays OSC 7501 reports and recognizes some agent commands; that does not establish full parity. Ownership, port scope and coexistence with herdr's integration hooks remain open (OQ-005).

See [storage and restore](storage-and-restore.md) for bundled restoration semantics (D-014, OQ-012); [open questions](open-questions.md) also tracks working-directory policy (OQ-023) and the deferred herdr TUI plugin compatibility question (OQ-018).
