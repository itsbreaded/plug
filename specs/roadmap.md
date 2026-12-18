# Delivery roadmap

This is a dependency order, not a release commitment. The [decision log](decisions.md) is binding; consult the [open questions](open-questions.md) before changing an unsettled contract. For exact verification scope and gaps, use the linked evidence rather than treating a phase as a parity claim.

## Delivery register

| No. | Spec | State | Reviewed | Evidence | Next acceptance check |
|---|---|---|---|---|---|
| 04 | [herdr-core integration](herdr-core.md) | Partial | 2026-12-17 | [Finished terminal attach](research/plug-app-verification.md#finished-terminal-attach) and [shared desktop tree and terminals](research/plug-app-verification.md#shared-app-name-semantics-implemented-d-026) | Resolve finished-terminal visibility under OQ-017. |
| 13 | [Windows distribution and updates](distribution.md) | Verified | 2026-12-17 | [Local packaging and isolated boot](research/plug-app-verification.md#windows-installer-and-update-feed) · [Hosted v0.1.0 to v0.1.1 update](https://github.com/itsbreaded/plug/actions/runs/50215635656) | Code signing remains open under OQ-T09. |

## 1. Terminal and interoperability foundations

- **Recorded:** The Windows [terminal spike](research/windows-terminal-spike.md) informed the Ghostty engine choice. D-024 and D-025 settle the stack and engine; D-026 settles shared terminal and Space identity; D-027 settles image clipboard delivery.
- **For changes:** Preserve the [herdr-core integration contract](herdr-core.md) and verify affected behavior with disposable homes and a separate core endpoint. Never exercise lifecycle changes against the owner's terminals.

## 2. Kernel seed and runnable app

- [Mixed-color terminal edges](architecture.md#terminal-subsystem) verified on Windows, 2026-12-17 (D-092).

- [Packaged pane rendering](research/plug-app-verification.md#windows-installer-and-update-feed) verified after creating a Space and attaching its shell in a separate core (07). The broader default experience remains in progress.

- **Implemented baseline:** Electron app, terminal subsystem, mod broker/loader, live reload, recovery and portable build (D-024–D-030). See [app verification](research/plug-app-verification.md) for checks and limitations.
- **Remaining contract work:** Resolve the open portions of the [kernel charter](architecture.md) and [storage and restore](storage-and-restore.md) before extending those APIs. Keep zero-mod boot and mod crash containment as regression checks.

## 3. Default experience and parity

- Verified [on-demand terminal font loading](experience.md#settings) under D-127.

- Verified [Agents pin sizing](experience.md#default-shell) under D-125.

- Verified the [Harness Support popup](research/plug-app-verification.md#harness-support-popup) under D-124 (07, 11).

- Verified [Agents row pin hover](experience.md#default-shell) under D-122.

- Verified [pane focus click behavior](experience.md#pane-focus-animation) under D-121.

- **D-120** [Continuous recovery list](research/plug-app-verification.md#long-recovery-lists) verified at two widths (06, 07).

- Verified [interactive pane focus examples](experience.md#pane-focus-animation) under D-119 and D-123.

- **D-118** [Settings refresh stability](research/plug-app-verification.md#settings-refresh-stability) verified in Machines and Plugins (07).

- Verified the [Search bar logo](experience.md#default-shell) under D-117.

- **D-116** [Plugin information](research/plug-app-verification.md#plugin-information) is accessible from the list and editor (05, 07, 11).

- Verified [per-theme full-palette hue adjustment and reset](experience.md#themes-and-look) under D-114 and D-115.

- Verified [one-pixel split pane dividers](experience.md#terminal-and-multiplexer-behavior-herdr-parity-target) under D-113.

- Verified [tab indicator alignment and the shared idle dot](experience.md#default-shell) under D-112.

- Verified [Agents row layout](experience.md#default-shell) under D-111.

- Verified [pane header actions and live status](experience.md#default-shell) under D-108 through D-110.

- **D-107** [Harness notification titles](research/plug-app-verification.md#harness-notification-titles) verified in-app (07).

- Verified [themed hover tooltips](experience.md#themes-and-look) under D-106.

- Audited [default layout theme coverage](experience.md#themes-and-look) under D-104.

- **D-105** [Startup guidance and recovery checks](research/plug-app-verification.md#startup-guidance) cover five Windows launch integrations. Codex and the remaining inventory need verified additive startup routes (04, 06, 11).

- **D-102** [Direct clicks animate by default](research/plug-app-verification.md#pane-focus-animation) in a fresh profile (07).

- **D-101** [Direct-click animation suppression](research/plug-app-verification.md#pane-focus-animation) verified in both states (07).

- **D-098** [Settings search](research/plug-app-verification.md#settings-search) verified for all six page names (07).


- **D-093** [Bundled settings rule](architecture.md#bundled-settings) accepted for 03, 05 and 07. [Terminal font picker](research/plug-app-verification.md#terminal-font-picker) verified on Windows.

- **D-091** [Shortcut editor](research/plug-app-verification.md#shortcut-editor) covers visual editing, persistence and live dispatch (06/07). Additional contexts remain open under OQ-019.

- **D-089** [Settings review](research/plug-app-verification.md#settings-review) covered full and narrow views.

- **D-088** [Appearance file discovery](research/plug-app-verification.md#appearance-file-discovery) passed isolated checks for Layouts, Themes and plugin-only toggles.

- **D-085** [Appearance groups and Trace default](research/plug-app-verification.md#pane-focus-animation) passed isolated checks. Native notification activation still needs a Windows notification-center click.

- **Partial (D-083)** [Machines settings and post-error version checks](research/plug-app-verification.md#machines-settings) passed isolated checks. Verify a real remote update through ProxyJump.

- Use the [default experience spec](experience.md) as the scope checklist. Compare each affected contract with verified evidence; basic terminal use does not establish parity for harnesses, notifications, settings or session restore.
- [Terminal selection and copy](terminal-selection.md): Phase 1 and [fullscreen copy](terminal-selection.md#fullscreen-copy) verified on the Windows clipboard with remote Claude Code and no copy switches (D-081), reconnect pending; drag-through-history and copy-mode work remain proposed.
- [Terminal viewport](terminal-viewport.md): click, header and focus behavior implemented and verified, including mouse-reporting delivery, history anchors across eviction, rapid Tab/Space return and width reflow.

- [Sidebar search and drag-to-collapse](experience.md#default-shell) verified in isolated Electron (D-099).

## 4. Proposals beyond baseline parity

- Detached plugin views and portable mod distribution: see [Mods](mods.md) and its gating questions.
- Signing and adjacent installation policy remain under [OQ-T09](open-questions.md#oq-t09--packaging-distribution-auto-update).
- File/git explorers, Jira, and annotation tools belong in optional mods, not the kernel or required default bundle.
