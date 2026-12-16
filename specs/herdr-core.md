# herdr-core integration

**Status:** requirements Accepted; mechanism and several policies open. Verified facts are in [research/herdr-notes.md](research/herdr-notes.md) — do not re-derive them.

## Accepted requirements

- **Source of truth (D-002):** herdr-core owns terminals and shared state. The app mirrors it from events and never keeps a private authoritative copy.
- **Same app identity (D-002):** terminals are created through herdr-core under the same app identity as the herdr app, so both clients show the **same spaces, terminals and layouts**. The owner will use them interchangeably.
- **Visibility (D-002):** terminals created from herdr must appear here. Terminals created by something with a different app name must not. If a terminal is closed from another client, it is gone from herdr-core and must close here.
- **Machines (D-012):** SSH including ProxyJump, cross-machine from day one; show the herdr-core version installed on each machine and update it remotely; a Machines section in the settings/menu.
- **Harness parity (D-010):** every harness herdr supports, with the same integrations — detection, status, notifications, session resume — is a day-one must-have. The app parses OSC 7501 status the way herdr does; herdr's detection/integrations layer is the parity target.
- **Spaces (D-005):** same structure and logic as herdr: Machines → Spaces → Tabs → Panes; a Space has a directory chosen; splits horizontal/vertical.
- **Restoration (D-014):** session restoration and layout persistence are bundled features, using herdr-core state.

## What herdr-core actually provides (verified, `hc 0.1.23`)

Summary; full detail and sources in research notes.

- A background core plus CLI: terminals that persist when the client closes, across app close and `hc update`. Windows is supported.
- OpenRPC schema via `hc schema`, protocol generation 1, over a socket (Unix) / named pipe (Windows) or `hc connect` stdio framing.
- Terminals: run, list, get, send/keys/interrupt/read/wait, resize (via `terminal.*`), file paste (`terminal.put`), templates. A terminal carries `address`, `labels`, `name`, `identity` (TERM_PROGRAM, fixed at start), `cwd`, `argv`, `foreground`, `state`, `status` (the program's own OSC 7501 root record: `state` idle/working/done/blocked/error, `kind`, `app`, `title`, `msg`, `progress`), `records`, `reported`, `keep`, `parent`, `template`, timestamps, exit info.
- Status: herdr-core stores **what the program reports via OSC 7501**; it does not guess from screen text or recognize agent brands. Programs that report support status natively; herdr's integration scripts make the rest report.
- Terminal recovery: `keep` — "Recover a lost terminal in place using its OSC 7577 resume command or a shell. Ordinary exits and kills are final." So OSC 7577 is the core-level resume-command protocol; integrations provide it.
- Machines: `machine.add/list/connect/rename/rm`, `machine.exec`, with targets like `vps`, `can@10.0.0.7`, `can@10.0.0.7:2222`, or a Host from `~/.ssh/config`, optional `session`, `temporary`, and a custom `via` connector. Errors include `hc_missing`, `incompatible`, `unreachable`, `already_added`.
- Events: `events.subscribe` gives a snapshot then ordered `event` notifications (`created`, `lost`, `restarted`, `keep`, `finished`, `removed`, `status`, `turn`, `title`, `labels`, `size`, `doc`), `heartbeat` every 15 s, and `missed` + fresh snapshot if a subscriber falls behind.
- Files: `file.read/write/edit` here or on a machine. `doc.get/doc.set`: opaque JSON documents (≤ 1 MiB), versioned compare-and-set, persisted atomically, optional on a machine, with `doc` events and `*` prefix subscriptions.
- `server.status` reports version, pid, uptime, holders, live/finished counts; `server.restart` and the `hc update` CLI manage core lifetime. Upgrade/restart keeps running terminals (holders).
- **Not found in the 0.1.23 schema:** any workspace, space, tab, layout or app-name concept. Terminals have `labels` and `identity`; there are opaque `doc.*` documents. How "same app name" and shared spaces/layouts are implemented therefore has to be established against herdr's source/clients — OQ-001 and OQ-002 are blocking.

## Sharing terminals, spaces and layouts with herdr

The requirement is clear; the mechanism is not yet verified. Working questions:

- **OQ-001 (blocking):** what is the "app name" in herdr-core, and how do the herdr TUI, herdr-app and this app share the same terminals/visibility? Candidates to investigate: terminal labels, terminal identity, an env/identity convention, client identity in `hello`, or state stored in `doc.*`. Must also answer: which terminals count as "from herdr" (the app's own, herdr TUI, herdr-app, `hc` CLI runs)?
- **OQ-002 (blocking):** where do Spaces, Tabs, pane arrangement and the active Layout live so that herdr-app, herdr TUI and this app show the same state? `herdr-core` has no workspace API, so it is either shared via `doc.*`, a shared file/app-home convention, or the clients talk to another service. Must determine before designing persistence — and must not create a second authoritative store.
- **OQ-017:** visibility details (filtering by identity/labels, CLI-created terminals, finished terminals).

## Machines

Accepted (D-012):

- SSH including ProxyJump; local and remote machines in one app.
- **Suggestions** are prepopulated from the system's `~/.ssh/config`; **actual machines** live in the app's own config file in the same format as `~/.ssh/config`, owned by the app. The two are interchangeable; machines from the system config appear as suggestions until added; add/remove and edit.
- Deduplication by address: if the hostname/alias changes when the user adds it, the address should dedupe (one machine per resolved target, not per alias).
- Show the herdr-core version installed on each machine and update it remotely from the app; a Machines section in the settings/menu.

Open:

- **OQ-003 (blocking for machines):** relationship between the app-owned SSH config file and herdr-core's own machine registry (`machine.add/list/...`). Does the app own the list and push to core, or is core's registry authoritative and the file only a source of suggestions? What syncs add/remove/rename/dedupe? herdr-core machines have names, targets, sessions, `via` connectors and connection state; the app's SSH-config file is standard SSH syntax. Mapping needed.
- **OQ-015:** exact remote version/update UX: which core version is shown (local core, each remote machine's `server.status`), how an update is performed (run `hc update` via `machine.exec`? restart semantics), when it is offered/required, failure handling, compatibility policy.
- **OQ-004:** can a Space span machines (hierarchy suggests a Machine owns Spaces), and how do remote Spaces/files appear? herdr-core addresses terminals as `machine/t7`, so a Space-to-machine relationship must be modelled explicitly.
- **OQ-016:** app policy for herdr-core version/protocol support, missing/incompatible core, and whether the app installs/updates the local core or expects the user's `hc`.

## Harness support (day one, D-010)

herdr-core reports only what programs send via OSC 7501. The rest of "same harnesses, same integrations" is herdr's layer, living in the herdr TUI, not core:

- Screen/process detection manifests for supported harnesses (bundled TOMLs plus remote manifest updates), state rules for `idle` / `working` / `blocked` (blocked only on matching prompts), `unknown` fallback.
- Integrations that install hooks into each harness's own config (Pi, OMP, Claude Code, Codex, Copilot CLI, Devin, Droid, Kimi, OpenCode, Kilo, Hermes, Qoder, Qwen, Letta, Cursor, MastraCode, Antigravity, Grok, …) reporting session identity/state and a resume command, enabling native session resume after a core/machine restart.
- Some harnesses report state themselves (no install needed); others are detected by screen/process.
- State rollups (pane → tab → space), per-client "done" badges, notifications on done/blocked, jump-to-blocked, agent naming, `wait`/`send` over the socket.

This whole layer must be ported or reimplemented for the app (it is not in herdr-core).

- **OQ-005 (blocking for day-1 harness parity, and a boundary decision):** where this layer lives — a bundled core plugin (proposed; it is policy and needs UI) or the kernel — how much is ported directly from herdr's source (detection TOMLs, integration installers, resume commands), and how integration scripts report to our app/herdr-core without conflicting with herdr TUI installs. The owner expects "same integrations" day one.
- **OQ-023:** Space cwd policy details — follow herdr: a Space has a directory; herdr's `new_cwd` policy (`follow`, `home`, `current`, fixed path) determines inheritance for new panes/tabs/spaces; explicit `--cwd` wins. Confirm we implement the same rules and defaults.
- **OQ-018:** herdr's `herdr-plugin.toml` plugins — no compatibility promise; they run as terminal programs anyway. Deferred.

## Session restoration and herdr-core

- If the app closes while the core runs, no process was lost: reattach.
- If the computer/core restarts, herdr-core's kept terminals recover with their OSC 7577 resume command, or a shell. Harness integrations supply the resume command; ordinary exits and kills are not resurrected.
- The app's "harness session restoration" is the bundled behavior that ensures harnesses are launched `keep`-able, integrations report resume info, and restored/lost terminals are matched back into the persisted Layout. Details and open questions: [storage-and-restore.md](storage-and-restore.md) (OQ-012).

## Reference: herdr TUI behavior to stay compatible with

Workspaces (our Spaces) own tabs and panes; tabs are layouts inside a workspace; panes are real terminals with BSP splits; agents are recognized processes with states; the sidebar rolls state up; notifications and a per-client done badge; session restore via integrations; cwd policy; mouse and keyboard both first-class; named sessions; worktrees/templates/machines. Details in `research/herdr-notes.md`.

## Open questions

OQ-001, OQ-002, OQ-003, OQ-004, OQ-005, OQ-015, OQ-016, OQ-017, OQ-018, OQ-023.
