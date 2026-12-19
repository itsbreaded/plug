# herdr-core integration

> **Closed reference.** See the [single product spec](README.md#delivery-register) for current requirements, evidence and remaining work. Keep this snapshot for historical links.

Unix desktop connections follow [core socket precedence](research/herdr-notes.md#unix-core-discovery). Isolated runs require a private owned directory and socket plus the same identity checks as Windows.

**Status:** Integration requirements and the desktop sharing mechanism are **Accepted** (D-002, D-020, D-026). Harness provider ownership is accepted under D-065. Other integration choices remain open. See [reference research](research/herdr-notes.md) and [implementation verification](research/plug-app-verification.md).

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

**Tab order.** A `tab.move` action identifies a machine, Space, source Tab, target Tab and before/after position. Resolve both IDs on every document retry and reject stale targets. Preserve unknown desktop fields and terminal bindings when reordering the raw Tab array. See the [structure tests](../app/tests/automation-structure.test.ts).

See [subagent terminals](subagents.md#terminal-model) for how core parent links relate to pane placement (D-156). For [explicit placement](subagents.md#helper-placement) (D-203), core `terminal.keep` controls recovery while the shared document records the pane. Parent lifetime flags remain unchanged. Only explicit Plug `terminal.kill` performs the [hidden descendant walk](subagents.md#focus-peek-and-lifetime) under D-157. Structural close and launch rollback continue to use single-target core calls.

**Accepted (D-141).** When a successful terminal list no longer contains a bound terminal, quietly omit that pane from the displayed tree. Promote surviving siblings into collapsed slots and normalize the remaining sizes. Omit Tabs and Spaces emptied by removal. Preserve deliberately empty Spaces, mod panes and pending remote launches. Do not write this projection to the shared document. For explicit close, bind the displayed descendants and any omitted bindings at selection. Reject changes before the first write and on retry. Recheck missing terminals against a fresh list and exclude them from cleanup. Report failed kills without repeating the removal. See [workspace restore](storage-and-restore.md#workspace-restore).

**Accepted and verified (D-026; OQ-001/OQ-002):** Plug and herdr-app desktop read/write the core's `herdr-app` document (`doc.get` / `doc.set`) for the Spaces → Tabs → Panes tree and use `terminal.list` for live terminals. Structural creation/close updates shared state and propagates across clients. The document, not terminal `identity` (TERM_PROGRAM), provides the desktop scope. Plug must not create a second authoritative tree.

Each client keeps its own app home. Plug records active Space/tab/pane focus, zoom, splitter weights and local pane operations (moves/swaps, D-036) in `view.json`. These actions never rewrite the shared document or herdr-app's local files. Layout mod selection, theme, settings and keybindings are also app-local. Structural splits and tabs that create terminals update the shared document; moving an existing pane locally does not.

On shared snapshot changes, transfer local slot weights and move/swap references to the new wrapper when a pane splits and to the promoted child when a split collapses. Apply this once regardless of which client requested the change. Only discard a missing tab's geometry after a successful connected snapshot for its machine. A delayed split response must respect a newer focus selection.

Space order is the order of entries in each machine's shared `herdr-app` document (D-060). A reorder moves one existing raw entry relative to another in the same document, preserving every other field. Resolve both IDs on each version-conflict retry.

**Current limit (OQ-017):** herdr-app can adopt raw `hc` terminals by `herdr.space` / `herdr.tab` labels; Plug does not yet adopt labeled terminals outside the document. Finished-terminal visibility rules remain open. When core reports that a terminal finished before Plug could attach, Plug leaves the pane detached without retrying that attach or logging an IPC exception. See [isolated parity evidence](research/plug-app-verification.md#shared-app-name-semantics-implemented-d-026).

## Machines

**Accepted (D-012, D-083).** herdr-core owns saved machines and connections. Plug reads the current user's OpenSSH config (~/.ssh/config in the platform home) for suggestions only. Add by alias so SSH keeps its login, keys and ProxyJump. Keep manual targets and optional sessions available. Rename and remove through core.

Offer each unsaved address once. Match saved SSH targets and literal Host aliases by case-insensitive HostName and effective port (default 22), independent of display name and login. Exclude command connectors from SSH matching. Keep all saved rows visible. Refresh discovery when opening Machines, on registry changes and on request. Static discovery supports Include, Host patterns and %h. It skips Match sections and performs no DNS lookup or shell execution.

Show the local and last reported remote hc versions. Offer Update only for a known remote version older than the running local version. On click, use [Herdr desktop's command](research/herdr-notes.md#desktop-machine-updates), report progress and failure, then refresh from core. Refuse a mismatched local CLI. Accept the expected version with or without the `hc ` prefix and display the prefix once. Treat an unexpected installer version as unconfirmed unless the same peer reconnects on the expected version. Never force a downgrade or initiate a background install.

After an installer error, briefly poll machine.list without repeating the installation. Report a verified version only when the same saved name and core ID are connected at the requested version. Otherwise show an unconfirmed result with the diagnostic and advise checking the version before retrying. A later dashboard refresh failure must not override a known installer result.

See [verification](research/plug-app-verification.md#machines-settings). Cross-machine Spaces (OQ-004) and compatibility policy (OQ-016) remain open.

## Harness support (day one, D-010)

**Implemented (D-155).** Consume `title` events from the existing `events.subscribe` stream by qualified terminal address, including an empty string to clear the title. Merge changes received during a list refresh into the resulting snapshot. Deliver a [title update](mods.md#layout) without a full workspace broadcast or agent notification. Regular polling reconciles missed changes. See [timing checks](research/plug-app-verification.md#live-terminal-titles).

**Accepted · D-105.** Track herdr-core changes across integrations and session restoration. Review [the harness inventory](research/herdr-notes.md#startup-mechanisms-and-parity-inventory) alongside each compatibility update, including agents unavailable locally. Reuse core-supported behavior, preserve working integrations and test fresh launch, reporting and recovery separately. Record gaps and fallbacks until each path is verified.

herdr-core reports only what programs send via OSC 7501. The rest of "same harnesses, same integrations" is herdr's layer, living in the herdr TUI, not core:

- Screen/process detection manifests for supported harnesses (bundled TOMLs plus remote manifest updates), state rules for `idle` / `working` / `blocked` (blocked only on matching prompts), `unknown` fallback.
- Per-harness integration hooks that report session identity/state and resume commands. The supported harness inventory is in the [reference research](research/herdr-notes.md).
- Some harnesses report state themselves (no install needed); others are detected by screen/process.
- State rollups (pane → tab → space), per-client "done" badges, notifications on done/blocked, jump-to-blocked, agent naming, `wait`/`send` over the socket.

This parity layer must be ported or reimplemented. Plug already displays OSC 7501 reports and recognizes some agent commands; that does not establish full parity. Bundled Plug Startup Instructions and Session Restoration have separate responsibilities under D-065 and D-096. Integrations share compatible manifests and installers and preserve existing hooks where coexistence is unverified.

See [storage and restore](storage-and-restore.md) for bundled restoration semantics (D-014, D-061); [open questions](open-questions.md) also tracks working-directory policy (OQ-023) and the deferred herdr TUI plugin compatibility question (OQ-018).
