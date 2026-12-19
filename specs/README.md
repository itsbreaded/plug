# Plug product spec

This is the **only active product spec**. Start here for accepted behavior, evidence and remaining work. The 14 area numbers are stable references. Their linked documents and the [old roadmap](roadmap.md) are closed snapshots. They preserve detailed acceptance examples, historical decisions and test records. Earlier accepted requirements still apply unless superseded. Closing a document does not complete its outstanding work.

## Product contract

Plug is a Windows-first Electron client for herdr-core. Share desktop Machines, Spaces, Tabs and terminal Panes with Herdr desktop. Core owns terminals and shared arrangements. Keep focus, appearance and local presentation in Plug. Never resurrect a terminal removed elsewhere from private state.

Keep the terminal engine and minimal recovery in the kernel. Normal UI belongs in replaceable Layouts, Plugins and Themes. Trusted user and bundled packages use the same loader. Keep user customizations separate from shipped files. External agents edit those files. Keep the default usable without optional integrations.

## Delivery register

Read the **[code audit](reviews/2026-12-19-delivery.md)** for reproduction steps and test limits. Fix stale destructive targets first (14), then link replay (08). Harness integration, recovery and discovery remain release requirements (04, 06, 11). The automation inventory includes explicit capability gaps (10).

| ID | Area history | State | Reviewed | Required behavior and current evidence | Next acceptance check |
|---|---|---|---|---|---|
| 01 | [Glossary](glossary.md) | Reference | 2026-12-19 | Use Machine, Space, Tab, Pane, terminal, Layout, Plugin and Theme consistently. A pane is a placement, a terminal is a process managed by core. | Maintain vocabulary here. |
| 02 | [Product](product.md) | Reference | 2026-12-19 | Deliver reliable desktop parity with optional customization. Assess release readiness across the whole register, especially D-010 and D-066. | Keep the public tour aligned with shipped behavior. |
| 03 | [Architecture](architecture.md) | Decision | 2026-12-19 | Protect terminals from plugin failures and retain recovery without mods. [Contract and broker checks](reviews/2026-12-19-delivery.md) passed. SDK fields still cross manual adapters. | Ratify remaining enforcement in OQ-010 before treating schema generation and import restrictions as committed scope. |
| 04 | [herdr-core integration](herdr-core.md) | Partial | 2026-12-19 | Share desktop state, follow external closes, connect SSH machines and support all harnesses. [Core and status paths](reviews/2026-12-19-delivery.md) exist. Managed integration coverage is incomplete. | Verify status, notification and session identity per harness and update through ProxyJump. Resolve finished-terminal visibility in OQ-017. |
| 05 | [Mods](mods.md) | Partial | 2026-12-19 | Load self-contained packages, isolate failures and preserve edits. [Broker tests](reviews/2026-12-19-delivery.md) passed. Use the [external migration skill](../app/skills/import-herdr-mod/SKILL.md) for editable native ports. The bundled importer is retired. D-212 and D-213 ship [Files & Git](../app/packages/default-bundle/mods/files-git/) under files-git, off by default. The active profile was re-keyed locally. Old view preferences migrate on activation. The earlier override removal passed in mxu2b3q1-qdzsm. Dev and build package Monaco locally. Run npm run test:files-git from app. Windows run mxu2m4nu-koa2y verified deferred loading, Search, Explorer, draft and undo across file switches, redo, Unicode BOM/CRLF save, read-only mixed endings, Find, sandboxed HTML preview and restart. Inspected 1280 and 680 px. | Port a complete Layout and its dependencies in isolation. Verify Monaco across Spaces and remote files, in-flight documents and images, light themes and packaged builds. Continue with Git diffs and Markdown. Keep OQ-028 and OQ-030 separate from migration defects. |
| 06 | [Storage and restore](storage-and-restore.md) | Partial | 2026-12-19 | Preserve placement and recover eligible conversations once without reviving intentional exits. The [isolated reporter suite](../app/scripts/session-recovery.mjs) verified original pane IDs, one resume, intentional exits, fallback shells and peer recovery. Keep status alone cannot verify conversation registration. | Implement managed recovery and Hibernate/Wake. Verify exact pane, cwd, arguments and no duplicates after abrupt shutdown on a disposable Windows VM and remote peer. |
| 07 | [Default experience](experience.md) | Verifying | 2026-12-19 | Provide a themed, keyboard-accessible shell, Search, settings, sidebar and independent tool overflow. [Pin failure preserved focus](../app/scripts/sidebar-notifications.mjs), SSH Customize prefilled the target and [Jira prefixes survived restart](../app/scripts/jira-prefixes.mjs). | Verify a Windows notification-center click. Shortcut extensions remain OQ-019. |
| 08 | [Terminal selection and copy](terminal-selection.md) | Defect | 2026-12-19 | Keep selection, clipboard and web link behavior through viewer changes. [Selection passed but labeled OSC 8 links failed after reattach and restart](reviews/2026-12-19-delivery.md). | Trace replay and verify labeled and plain links on first paint, reconnect and fresh attach. Drag-through-history extensions and copy mode remain proposals. |
| 09 | [Terminal viewport](terminal-viewport.md) | Verified | 2026-12-18 | Preserve history position and the live bottom across focus, resizing and Space return. [Windows viewport evidence](terminal-viewport.md#retained-pane-return-on-2026-12-18) covers these paths. | Repeat geometry and child grid checks if viewer code changes. |
| 10 | [External automation](automation.md) | Partial | 2026-12-19 | Expose caller-aware CLI and API operations with explicit capability failures. [Audit](reviews/2026-12-19-delivery.md) confirms unavailable guarded input and missing methods. The [packaged CLI](../app/scripts/automation-check.mjs) moved Tabs without changing pane bindings, waited for live agent state and timed out cleanly. Wait guards terminal and harness identity, not conversation changes within one process. | Compare the public schema with the [102-operation API inventory](../app/src/shared/automation-parity.json), starting with agent launch, managed integrations and second-client observation of Tab movement. Verify separate-host worktrees. Never silently downgrade guarded input. |
| 11 | [Harness self-discovery](harness-discovery.md) | Partial | 2026-12-19 | Supply Plug context and native guidance where supported with a manual fallback. [Five local startup definitions](../app/packages/default-bundle/mods/harness-support/startup.json) exist. Remote startup and Codex are manual. The shipped guide covers interactive hc delegation and shared Tab movement. | Verify trusted additive Codex startup and the remaining harness inventory without modifying global or repository instructions. |
| 12 | [Space creation and sidebar actions](space-actions.md) | Verifying | 2026-12-19 | Use the target pane directory and machine for creation, recheck placement and preserve Space colors. [Space color survived restart](reviews/2026-12-19-delivery.md). The [two-core fixture](../app/scripts/sidebar-notifications.mjs) verified per-machine drafts, invalid path refusal, branch selection and explicit creation, peer checkout and an unfocused remote split. | Verify a different-host SSH checkout and local native picker history. |
| 13 | [Desktop distribution and updates](distribution.md) | Verifying | 2026-12-19 | Ship versioned desktop builds, bundled skills and recoverable updates. [Windows and Unix evidence](distribution.md#desktop-v019) covers specific release paths. | Verify Linux interactive authorization, installed Unix public-feed upgrades and macOS Keychain on suitable hosts. |
| 14 | [Subagents](subagents.md) | Verifying | 2026-12-19 | Show real helper families and preserve independent children. [Placement, peek and exit passed](reviews/2026-12-19-delivery.md). Guard explicit kills with the original core, terminal birth and peer identity. Prefer the current matching pane. | Stale requests made zero calls in mocks. Repeat placement, peek and kill across live SSH reconnect and replacement. |

## Spec lifecycle

**Accepted (D-211).** One row per area contains the contract, evidence and next acceptance check. Update that row in the same change as the behavior. Keep the evidence concise. Add detail here only when needed to disambiguate behavior.

- **Defect** means an incorrect path was traced or reproduced. **Partial** means a required path is missing. **Verifying** means the implementation exists and named checks remain. **Decision** means a choice is open. **Verified** requires passing evidence for the stated scope. **Reference** is vocabulary or a standing principle.
- Use the most consequential outstanding state. Keep each remaining check when closing a subset. Replace a gap with its observed result, a linked decision retiring it, or an explicit blocker and the condition for retry. Avoid a second backlog.
- Before handoff, compare every requested outcome with its actual result. Follow the [AI development guide](../AGENTS.md#agent-responsibility). A class, menu option, mock, refusal, passing documentation check or test of another path cannot establish end-to-end success.

## Where changes belong

Edit this document in place. Expand a row or add a section here for a new capability. Do not create a separate feature spec, roadmap, plan or completion report. Preserve the old filenames for inbound links. The [UI reference](experience.md#bundled-ui-style-guide) remains useful for examples. Prefer themed controls, keyboard access and scoped pickers for discoverable choices. Keep each folder picker's last confirmed location independent.

## Planning and governance

- [Decisions](decisions.md) preserve owner choices. Append superseding decisions. [Open questions](open-questions.md) hold unresolved choices and their proposed defaults.
- [Dated reviews](reviews/README.md) and research hold reproducible evidence when needed. Record the disposition here. Existing detailed comparisons such as [automation parity](automation-parity.md) are historical evidence. The [Files & Git comparison](files-git.md) belongs to area 05.
- [Archived delivery register](roadmap.md#delivery-register) preserves the pre-consolidation evidence links.

## Change checks

Run `npm.cmd --prefix app run check:specs` from the root. Set `SPEC_BASE` to the revision before a multi-commit change. CI uses the pull request base or previous main revision. Checks require meaningful changes to the affected row, retain history and reject new standalone product specs. For an internal change with no contract or status impact, record the actual check and unchanged outcome in that row. Dates alone do not count.

## Research and verification, oldest first

1. [Herdr reference notes](research/herdr-notes.md) — herdr-core, herdr TUI, herdr-app desktop home, and MultiAgent source evidence.
2. [Windows terminal spike](research/windows-terminal-spike.md) — terminal engine and image workflow experiments.
3. [Plug app verification](research/plug-app-verification.md) — dated implementation evidence, test results and limitations across releases.
4. [Windows session recovery fixture](research/windows-session-recovery.md) — native OSC 7577 coverage and remaining placement checks.
