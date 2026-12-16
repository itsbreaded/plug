# Roadmap (draft)

**Draft, proposed order — not a commitment.** Phases are gated by open questions; do not skip a gate because a later phase looks fun. Technical choices (OQ-T01…T10) are deliberately not made yet.

## Phase 0 — Spec lock (current)

- Answer the blocking OQs enough to freeze the kernel charter and mod model: OQ-001, OQ-002, OQ-006, OQ-008, OQ-009, OQ-010, OQ-011, OQ-012, OQ-013, OQ-014, OQ-031 (plus product inputs OQ-035).
- Record the answers in `decisions.md`; update specs; keep the OQ register current.

**Exit:** the kernel charter and mod/loader contract are accepted; the owner's visual reference is in hand.

## Phase 1 — Risk spike (time-boxed)

Prove the two assumptions the architecture rests on, without building the product:

- A real herdr-core terminal rendered in Electron with Ghostty/libghostty quality (OQ-T02) — the highest technical risk.
- Shared identity / shared spaces with herdr (OQ-001, OQ-002) — the requirement the owner cares most about.
- A trivial file change picked up live (no approval, no restart).

**Exit:** a demo shows a real herdr-core terminal in Electron, the same terminal visible in herdr, and a mod file edit appearing live. If Ghostty embedding fails the quality bar, stop and reconsider the terminal plan before anything else.

## Phase 2 — Kernel seed

- Implement the accepted kernel charter (OQ-010): herdr connection/client, terminal subsystem, storage (OQ-006), event/status pipeline, key/command dispatch, mod loader with live reload (OQ-014), public API broker, recovery/fallback (OQ-013/OQ-032), logs.
- Boundary enforcement in CI from the first commit (OQ-T07): import rules, zero-mod boot test, mod-crash test, contract tests for herdr-core events.
- A sample Layout/Plugin/Theme loaded live; a "delete all mods → working terminal" test passes.

**Exit:** the app boots to a working terminal with zero mods; a sample mod can be added/edited live; a crashing mod does not take down the terminal.

## Phase 3 — Default bundled experience (herdr parity)

Ship the default bundle as mods:

- Default Layout, Spaces sidebar (Machines → Spaces → Tabs → Panes), Agents sidebar; splits, tabs, spaces, zoom, rename; copy/paste/search; keybinds and settings persistence.
- Settings UI with mod manager (Layout / Theme / Plugin), keybind editor, notifications, machines, integrations; themes; command palette.
- Machines: SSH + ProxyJump, suggestions from system SSH config, app-owned config, dedupe, remote core version/update.
- Harness layer: all herdr-supported harnesses, detection, status, integrations, notifications, session restore; layout persistence and session restoration (OQ-012).
- Notifications: OS + in-app, click focuses triggering pane.

**Exit:** the owner can replace herdr's default experience with this app on day one: same terminals/spaces, same harness support and notifications, plus editable mods.

## Phase 4 — Beyond parity

- Detached windows for plugin views (OQ-025).
- Improve on the references where our requirements clearly exceed them: real live reload, full plugin capabilities, structured error reporting, mod API docs/examples the harness can read from files.
- Portable mods (zip), plugin authoring docs, isolated test homes, packaging/auto-update (OQ-T09).
- Only then consider extras (file/git explorer, Jira, annotation tools) as mods — not in the kernel, not forced into the default bundle.
