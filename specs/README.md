# Plug product spec

This is the **only active product spec**. Start here for accepted behavior, evidence and remaining work. The 14 area numbers are stable references. Their linked documents and the [old roadmap](roadmap.md) are closed snapshots. They preserve detailed acceptance examples, historical decisions and test records. Earlier accepted requirements still apply unless superseded. Closing a document does not complete its outstanding work.

## Product contract

Plug is a Windows-first Electron client for herdr-core. Share desktop Machines, Spaces, Tabs and terminal Panes with Herdr desktop. Core owns terminals and shared arrangements. Keep focus, appearance and local presentation in Plug. Never resurrect a terminal removed elsewhere from private state.

Keep the terminal engine and minimal recovery in the kernel. Normal UI belongs in replaceable Layouts, Plugins and Themes. Trusted user and bundled packages use the same loader. Keep user customizations separate from shipped files. External agents edit those files. Keep the default usable without optional integrations.

Keep shared document operations, connection management, event delivery, dispatch, storage and recovery usable without a Layout. The Layout and plugins supply the controls, default shortcuts and feature policy. Enforce the [package contract](../app/MODDING.md#package-dependencies) with the [source check](../app/tests/package-boundary.test.ts). It checks literal imports in authored source. The offline CLI imports static provider descriptions without activating the provider. Plugins still run as trusted code.

## Delivery register

**Current scope on main.** Architecture, core integration, the default experience, terminal viewport, harness discovery, Space creation and subagents passed their stated checks. Three areas have implementation or coverage gaps (05, 06, 10). Desktop distribution (13) still needs a platform check. Terminal replay has a confirmed defect (08). The counts describe coverage and cannot estimate time to completion.

For Codex and Claude Code, Plug shows live activity and returns to the original local or SSH pane when the user opens a completion notification. After a Windows core restart the user still chooses the conversation. A process ID alone cannot tell which chat is active. The [remaining scope decisions](open-questions.md#next-release-scope) concern recovery and automation.

Read the **[code audit](reviews/2026-12-19-delivery.md)** for reproduction steps and test limits. Helper identity checks now cover replacement and reconnection (14). Link replay still loses target and wrap metadata before rendering (08). Conversation recovery still has open checks (06). The automation inventory includes explicit capability gaps (10).

The audit records findings at the original revision. Follow F-01 in [helper ownership](#placement-and-ownership), F-02 in [replay constraints](#replay-constraints), F-03 in [session recovery](#06-session-recovery) and F-04 in [automation](#10-external-automation) and [harness discovery](#11-harness-discovery). F-05 covers [notification routing](#notification-routing) and the [shipped helper guide](../app/skills/plug/SKILL.md). F-06 spans the [kernel boundary](#03-kernel-boundary), [Layout port](#layout-port-and-editor-checks) and [remote checks](#browse-and-remote-checkout). F-07 covers [destination choices](#space-choices-and-worktree-safety) and [SSH and Jira controls](#plugin-actions-and-sidebar-focus).

| ID | Area history | State | Reviewed | Required behavior and current evidence | Next acceptance check |
|---|---|---|---|---|---|
| 01 | [Glossary](glossary.md) | Reference | 2026-12-19 | Use Machine, Space, Tab, Pane, terminal, Layout, Plugin and Theme consistently. A pane is a placement, a terminal is a process managed by core. | Maintain vocabulary here. |
| 02 | [Product](product.md) | Reference | 2026-12-20 | Deliver reliable desktop parity with optional customization. For the next release, test Codex first and Claude Code second (D-225). Preserve support for other assistants without requiring each to pass a separate release check. The Windows portable [tour](../README.md#make-the-terminal-your-own) shows After Hours across split panes, staged and unstaged changes, Explorer with a Markdown preview and a GIF of all six sliders (D-310). Isolated capture `plug-showcase-mxvglcp2-of7tv`, gallery and link checks passed. | Recapture when the featured controls or layouts change. |
| 03 | [Architecture](architecture.md) | Verified | 2026-12-22 | [Disposable runs](#disposable-test-and-development-runs) cleaned up on success and failure. Requested screenshots rotate by test prefix. Repeated development launches left the checkout size unchanged after warmup. Protect terminals from plugin failures and retain recovery without mods. Contract and zero-plugin checks passed. Isolated [live reload](../app/scripts/mods-live.mjs) kept the selected colors after malformed JSON and invalid tokens, applied the repair and preserved the terminal through Layout recovery. The public Layout and Plugin SDK now types workspace hosting and JSON command arguments. SDK types define panel metadata and support a [window owner for folder pickers](#files--git-panel-commands-and-settings) (D-255). The plugin clipboard writer and terminal paste-mode query support [review feedback](#reviewing-agent-work-in-files--git). Detached windows share title bars, control styles, themed scrollbars, visibility controls and normal size reporting (D-237, D-240, D-242, D-253). Stale window requests were rejected. [Evidence](#03-kernel-boundary). | Repeat the contract, live reload and zero-plugin tests on boundary changes. |
| 04 | [herdr-core integration](herdr-core.md) | Verified | 2026-12-22 | A connected peer reporting an incomplete terminal list could permanently change Spaces since `383aa92`. [Files & Git](../app/scripts/files-git-peer.mjs) keeps the selected machine visible while unavailable and restores the picker path. Fallback requires three distinct successful polls spanning 30 seconds if terminal filtering hid a Space or pane, or three seconds if the Space disappeared from the document. Failed reads and disconnects reset the count. Isolated peer checks cover a real disconnect, simulated omissions through 29.999 seconds and repeated events from one poll. Check prolonged congestion on the affected machine next. Missing peer data selected the first available Space in `7aac321`, v0.1.13 and v0.1.14. [Desktop visibility](../app/scripts/terminal-visibility.mjs) now verifies that the unavailable Space keeps its selection without an input target. Reconnection restores the same pane unless the user clicks a notification or navigates elsewhere (D-367). [Ctrl+Delete](#terminal-shortcuts) removed one word in direct and wrapped Codex and Claude Code sessions. [Multiline navigation](#terminal-shortcuts) reached both ends of Codex and Claude Code drafts through direct and wrapped launches at two widths. PowerShell launches of both `codex` and `codex.cmd` passed. Late credit for closed or replaced streams is ignored. Share terminal placement, names, ordering and external closes with Herdr desktop. [Labeled terminals](herdr-core.md) can suggest initial display names without replacing user renames. Local and SSH checks passed for Codex and Claude Code (D-225), including hidden child processes that report their own status, reconnects during a turn and notification focus. Core and peer identity guard reports, viewers and agent actions. All 25 integrations passed the report fixture. [Evidence](#04-core-and-desktop). | Repeat the [native checks](#native-delivery-and-placement) after a core or assistant upgrade. Conversation recovery has a [separate identity requirement](#06-session-recovery). |
| 05 | [Mods](mods.md) | Partial | 2026-12-22 | [Drive selection](#drive-selection) above Windows roots applies to Files & Git and Scheduler (D-369). [Files & Git peer test](../app/scripts/files-git-peer.mjs) verified that a restored picker retains the browsed drive instead of resetting to the pane directory after the sidebar renders a missing machine. At 680 and 1280 pixels during an isolated disconnect, the selected peer remained in the sidebar and Files & Git showed its waiting message and close button. [Scheduler](#scheduler-plugin) handles brief Windows file locks without replaying a transaction. [Focus border checks](../app/scripts/workspace-tools.mjs) verified the right edge after hiding a retained dock at wide and narrow widths (D-175). A single terminal also passed after closing Files & Git. [Shared file icons](#shared-bundled-ui-and-files--git) loaded in Explorer and in docked and detached Source Control (D-349). [Scheduler](#scheduler-plugin) ships shared controls and standalone Go workers (D-317, D-319–323). The header counts enabled jobs only (D-332). Jobs use a single display name and one log per job (D-333–335). Once schedules require a future time at save (D-336). The editor keeps Schedule open (D-340) and shows the next run automatically with relative and local times (D-337). A late worker wake keeps the scheduled run (D-338). After downtime, catch up once by default (D-343). Service checks the installed build before offering Update (D-339). Scheduled Codex checks verify unattended replies and **Open in terminal** for both existing panes and unplaced live sessions (D-341). Each **Persistent terminal** run gets its own [Scheduler tab](#runs-and-herdr) without switching focus (D-344). Direct creation and editing, session drafts, execution mode icons (D-330–331), Action text alignment, local and SSH folder, script and prompt selection, harness discovery, detaching, redocking and panel-centered confirmations and shared artwork passed [panel checks](#scheduler-acceptance). Windows portable and Linux SSH checks covered execution, reconnect and history. Windows boot task registration and a scheduled file write passed. An isolated Windows worker opened Notepad. Next check Desktop from the installed boot task and a graphical Linux session. Pre-login background execution remains unverified. [Profile authoring](#profile-authoring) shares the compact panel helper across Scheduler and both runnable panel examples. [Shared window placement](#plugin-window-placement) restores Scheduler and Files & Git after restart (D-342). [Authoring guidance](../app/MODDING.md#hosted-views) recommends detachable side docks and expansion where useful (D-324, D-326). [Shared panel controls](#shared-bundled-ui-and-files--git) passed rendered toolbar checks for Files & Git and Scheduler (D-327). Load self-contained packages, isolate failures and preserve edits. [Source Control](#files--git-panel-commands-and-settings) restored an open diff and then the list after Back to Changes with the same file still changed (D-328). Cancelling a plugin process or host request rejects the pending call without Electron handler errors. Host HTTP timeouts follow the same path. [Plugin updates and cancellation](#plugin-updates-and-cancellation) passed on Windows portable and extracted installer builds for independent HTTP deadlines, preference changes, terminal writes and dynamic tool refresh (D-291). [Explorer](../app/scripts/bundled-ui.mjs), [Source Control](../app/scripts/files-git.mjs) and [Obsidian](../app/scripts/files-git-notes.mjs) check for borderless toolbar rows (D-294). Explorer displayed the root, refreshed a nested folder and collapsed all levels (D-304). It combined file actions and title, with directories inline at 1280 px and below at 680 px. Source Control gained 30 px for changes and wide Obsidian placed editor actions beside the file picker. Switching between Git and plain folders kept eight controls in place, including the star beside the path (D-295). [Detached title-bar checks](../app/scripts/bundled-ui.mjs) cover bookmark and branch menus, a native popover and drag restoration (D-296). The [directory menu](../app/scripts/files-git.mjs) showed only Close directory for an eligible folder, and Escape cleared the target before a right-click elsewhere (D-297). The [list divider](../app/scripts/files-git.mjs) tracked threshold reversals in Explorer and matched the [main sidebar](../app/scripts/sidebar-drag.mjs) at both limits. Both directions animated with the editor mounted. Reduced motion skipped the transition. The final width survived detaching and restarting. Detached Source Control restored its list beside the same diff (D-303, D-305). [Files & Git](../app/scripts/files-git.mjs) passed keyboard and pointer checks for shared menus, Source Control modes and an overflowing directory strip, including closing an ordinary folder without deleting it (D-299, D-300). [Plugin windows](../app/scripts/plugin-host.mjs) opened at 120% and tracked zoom shortcuts from both windows, including keypad input, reset and Settings. Detached Files & Git retained the Monaco draft through zoom and reset (D-301). [Title-bar presses](../app/scripts/bundled-ui.mjs) closed Settings and the palette in both layouts, plus panel settings in the main and detached windows. Dragging resumed after dismissal (D-302). [Files & Git](../app/scripts/bundled-ui.mjs) showed Span app artwork through Monaco in docked, narrow and detached windows. [Split diffs](../app/scripts/files-git-review.mjs) kept both panes and gutters transparent. Selection and scroll survived live theme changes (D-307). Table rows stayed opaque. Live image and opacity changes, switching placement and disabling the option passed (D-293). Shared menus passed Agent sorting, tab and tool overflow and helper placement checks (D-287). The [profile authoring kit](#profile-authoring) includes tested starters for all three mod kinds (D-286). PNG copy completed silently. Windows [refresh checks](#files--git-panel-commands-and-settings) covered Git lock churn and opening an image diff directly from Explorer. [Plugin dialog checks](#layout-slots-and-external-links) passed for nested Escape, text composition and keyboard focus. Reopening the worktree chooser discarded a delayed Git reply. The broker, a disposable Layout port, local editing and SSH saves passed. Invalid manifest IDs retained the running plugin, its URL and stored value in the [reload audit](../app/scripts/mod-audit.mjs). Files & Git defaults on (D-238). Its panel matched the Spaces sidebar across live theme changes (D-245). [Shared controls and theme alignment](#shared-bundled-ui-and-files--git) passed in independent bundled packages (D-248). Both Layouts share the palette. Session Restoration rendered with no Layout CSS. Files & Git shared its focus and scroll ref and kept Compare open through IME Escape. Native settings, migration, restart, repeated Markdown detachment and [live scrollbar theme changes](#input-and-panel-contracts) passed. All three local folder pickers returned focus to the detached panel (D-255). Toggling preserved scroll, editor, draft and detached window identity. Windows restart restored open docked and detached views and kept hidden or closed views closed (D-279). Close and restart preserved the last mode, dock width, window size and list divider after keyboard and pointer resizing (D-239, D-242, D-253). The [Markdown picker](../app/scripts/files-git-notes.mjs) showed “Choose a file” for an empty selection, “Filter files” at both widths and matching ticket filenames after switching Spaces (D-309). [Panel commands, themed window controls, detachment and settings](#files--git-panel-commands-and-settings) passed in isolated Electron. Ctrl+F keeps focus while typing in source, previews and diffs. Escape returns focus so Ctrl+F reopens Find (D-234). Local and SSH [code navigation and repository search](#files--git-panel-commands-and-settings) passed (D-243). Saved diff notes and their sharing dialog are retired. Packaged review verified both widths with legacy data present (D-312). [Review navigation](#reviewing-agent-work-in-files--git) kept both arrows stationary and revealed offscreen files in a 352-file tree. Go to File revealed a nested Explorer file and returned to a root file (D-244, D-306). The mod includes Markdown (D-230), grouped branch search (D-231) and Compare from Working Tree by default. The [branch checks](../app/scripts/files-git-branches.mjs) cover unstaged edits and explicitly selecting HEAD for a common-ancestor comparison (D-232, D-308). [Compare and SSH picker checks](#branch-operations) passed at both widths (D-241). Branch actions recheck fetch and push URLs. Selected staging passed for new regular text files. [Local watching and adaptive peer refresh](#files--git-refresh) passed in isolated Electron. Windows retried transient sharing failures. Windows and SSH preserved both the competing edit and draft at replacement. An explicit retry after moving the other version aside passed. [Evidence](#05-mods-and-plugin-delivery). The placement, search and file-action checks passed after making quit asynchronous, targeting each filter directly and creating files from the root menu. [HTML rendering](#html-rendering-in-files--git) passed local checks for HTML drafts, Git previews, the Markdown picker and an independent extension (D-313–D-316). The [media fixture](../app/scripts/files-git-media.mjs) verified one browser launch request per click from the editor and working diff (D-318). [Scheduler retention tests](../app/scheduler/retention_test.go) verified settings across restart, scoped output and history removal, active job protection and stale or failed cleanup (D-356, D-357). [Scheduler navigation](../app/scripts/scheduler.mjs) checked inline job controls, restored list position and Run now without leaving Jobs (D-359, D-363). Nested Jobs, History and All Machines passed expansion, collapse and sizing checks at both widths (D-361, D-362). History kept Cancel run beside the active status even with a wrapped title (D-366). It retained all three views across two isolated Machines and found a removed job beyond 30 newer runs through the History filter (D-355, D-358). [Desktop tracking](#scheduler-acceptance) passed isolated Windows task and restart checks (D-365). [Run context](#scheduler-acceptance) passed agent fixtures and isolated manual scripts on two updated Windows peers (D-364). [Scheduler guide checks](#scheduler-acceptance) verified install, update, rollback and guide-only repair with local notes (D-360). [Windows startup and updates](#scheduler-acceptance) passed panel, failed boot install recovery, delayed sign-in startup and isolated peer replacement checks (D-353, D-354). | Repeat guide repair, retention controls and non-elevated boot worker updates across Windows SSH sign-out and sign-in. Verify pre-login execution and installer rollback on disposable Windows and Linux hosts. See [Scheduler checks](#scheduler-acceptance). Repeat HTML previews over SSH and test interrupted staging. Repeat adaptive refresh over SSH with a disposable Linux host. Repeat the independent Layout and detached theme checks on control or packaging changes. Retest docking, draft retention and palette focus on window host changes. Repeat the save collision and recovery tests on file transport changes. Pull accepts fast-forwards only. File actions and saves require Node on the target. Creating and renaming files require hard links. Use whole-file staging for binary content, symlink additions and deletions, and unresolved conflicts. |
| 06 | [Storage and restore](storage-and-restore.md) | Partial | 2026-12-22 | The [development profile preference](#disposable-test-and-development-runs) survives scratch cleanup. Both shared and isolated credential restart checks passed. Preserve placement and recover eligible conversations once without reviving intentional exits. Pi and OMP restored distinct conversations. Codex and Claude Code reopened shells on Windows. The standalone [Claude recovery check](../app/scripts/claude-recovery.mjs) preserves the picker scenario after D-233. [Upstream Windows limits](research/windows-session-recovery.md#codex-and-claude-code-evidence) prevent relying on native resume reports for Codex and Claude Code. The recovery panel groups results by machine. Windows portable checks confirmed that only commands on PATH get individual switches. With Claude Code removed, a leftover Plug hook offered only Remove and disappeared after cleanup (D-311). Its Settings and information views bundle [shared controls](#shared-bundled-ui-and-files--git) independently of Layout CSS. Windows users can install experimental agent hooks and PowerShell integration with the bundled CLI (D-274). The packaged recovery CLI verified PATH discovery, configuration changes and resume arguments with simulated agents. Codex hook repair replaces legacy quoting that exited with code 1 in PowerShell. Codex and Claude offer manual selection when a matching shell is available. [Evidence](#06-session-recovery). | Verify live harness recovery and implement Hibernate/Wake. Verify exact pane, cwd, arguments and no duplicates after abrupt shutdown on a disposable Windows VM and remote peer. |
| 07 | [Default experience](experience.md) | Verified | 2026-12-21 | [Close tab](#terminal-shortcuts) stayed unbound by default. Ctrl+Shift+W reached the terminal and Settings accepted an explicit binding. [Delete word forward](#terminal-shortcuts) appears under Terminal and defaults to Ctrl+Delete. [Key Bindings](#terminal-shortcuts) lists all four Home and End actions under Terminal. The isolated Settings check reproduced the Other bindings fallback before the fix and passed after it. [Plugin settings checks](../app/scripts/plugin-updates.mjs) show descriptions on all five built-in field types at 680 and 1280 px and verify recovery from a simulated rejected save. Provide a themed, keyboard-accessible shell, Search, settings, sidebar and independent tool overflow. On Windows, Appearance → General → Window border defaults on and follows the OS independently of Plug themes (D-347). [Main and detached windows](../app/scripts/bundled-ui.mjs) switched together and kept the OS setting through theme and hue changes. [Restart](../app/scripts/background-check.mjs) retained Off. [Profile tests](../app/tests/mod-surface.test.ts) ignore the retired theme key. At 650 and 1280 px the switch fit the shared settings row. Sampling the left edge over white on Windows 11 confirmed that the [native outline](../app/tests/window-border.test.ts) disappeared and returned when toggled. Repeat the pixel check on Electron upgrades. Isolated development startup passed without SVG property or [WTerm map warnings](#terminal-shortcuts). The [sidebar check](../app/scripts/sidebar-drag.mjs) verified transparent Search, keyboard activation and [Search row dragging](#07-default-experience) at 940 and 1400 px. With one sidebar selection rule, labels, counts and status text resisted selection while Space dragging and keyboard navigation passed (D-287). At 940 and 1140 px, [selected Spaces and Agents](../app/scripts/sidebar-notifications.mjs) shared the Settings highlight and left accent with aligned labels (D-284). Search matched those rows while the palette was open and returned to idle on Escape (D-285). [Rename checks](../app/scripts/sidebar-notifications.mjs) verified preselected generated and custom names, unchanged saves, cancellation, reopening and inactive tabs (D-288). Panel checks passed. Settings removed and restored [Copy when selected](#terminal-shortcuts). [Notification checks](#notification-routing) verified silent diagnostics and the scope of the master switch. The [focus preview](../app/scripts/pane-focus.mjs) alternated every two seconds, restarted after a repeat click and paused offscreen, with None and with reduced motion (D-270). The [background check](../app/scripts/background-check.mjs) verified artwork behind the header with the terminal grid below it (D-256). At 650 and 1280 px, gradients covered the header. The portable app loaded all ten wallpapers with Match background on, restored the selection after restart and switched back to a custom file. The gallery fit at 440, 650 and 1280 px (D-277). [Include detached windows](experience.md#themes-and-look) stayed below three equal placement choices at each width, survived restart and hid for Span panes (D-293). New images defaulted to Span app. At 650 and 1280 px, Span app and Span panes each drew one image across three terminals. Switching through Cover preserved all terminal instances and Span app survived restart (D-281). Theme & background showed the matching source, return theme and adjustment target (D-265, D-271). The separate Background group previewed all three placements and remembered Tile after switching back to Each pane. Search found Background under its old name and located Image placement (D-282). Follow theme restored the manual theme and adjustments and fit both widths (D-268). Inherited gradients, invalid and transparent image fallback, replacement and restart passed (D-266). Clicking locked Match background highlighted Gradient and Image. Space replayed the hint with reduced motion and settings stayed unchanged (D-269). Darker grays in Modern Dark passed before-and-after checks at 750 and 1280 px and live theme switching (D-258). The [Simple and Advanced selector](experience.md#themes-and-look) fit the expanded Mode row at 1400 and 720 px. Both the new name and the previous name opened the setting in Search (D-264). Background and Accent controls fit side by side at 650, 720 and 1400 px. Independent saturation changes survived restart. Reset all cleared six values and retained the Simple hue (D-259, D-261, D-263, D-267). Live hue changes preserved status colors, Space swatches and terminal text while updating backgrounds and accents (D-262). [Shared UI checks](#shared-bundled-ui-and-files--git) covered both Layouts, Settings search and cancelling a split drag. The [theme check](../app/scripts/layout-theme.mjs) captures screenshots on a clean checkout. The default Layout uses the reduced icon set (D-226). SSH Customize preserves manual drafts (F-07). [Plug desktop popups](#notification-routing) replace OS delivery (D-246). [Notification preferences](experience.md#notification-preferences) passed placement, preview, restart, privacy, grouping, timer and per-event checks (D-250). Minimized delivery, live theme changes, stale clicks and restoring the original pane passed. Notification names and duplicate suppression follow the original terminal. Agent alerts use the theme's blocked, danger and done colors. Cua Driver verified notification focus locally and over SSH. [Evidence](#07-default-experience). | Verify live Windows Do Not Disturb transitions and fullscreen suppression with a foreground app on a second monitor. Shortcut extensions remain OQ-019. |
| 08 | [Terminal selection and copy](terminal-selection.md) | Defect | 2026-12-20 | Text paste follows the target pane’s bracketed paste mode. Local and peer prompts received exact input through both shortcuts. Explicit copies succeeded silently and rejected clipboard writes showed an error. [Ctrl+C](#terminal-shortcuts) copied a local selection silently in Codex and reached the child after clearing it. The [clipboard fixture](../app/scripts/fullscreen-copy.mjs) confirmed that keyboard-only OSC 52 is blocked in regular scroll mode. Selection stayed in the starting pane during sideways drags, wheel scrolling and at the oldest row. The [review feedback fixture](#reviewing-agent-work-in-files--git) verified terminal insertion without Enter. Local and peer tests rejected stale links and retired replaced surfaces. Core replay loses OSC 8 targets and wrap metadata on both screens. Do not infer targets from labels. [Evidence](#08-selection-and-links). | Verify a core that emits per-cell OSC 8 links in VT replay. Run node scripts/terminal-links.mjs --require-replay from app on both screens (--primary), including --remote. Further drag-through-history extensions and copy mode remain proposals. |
| 09 | [Terminal viewport](terminal-viewport.md) | Verified | 2026-12-22 | The [local OMP image check](../app/scripts/omp-local.mjs) uses a 540 px viewport so the transcript scrolls even when the saved window is tall. Image paste, scrolling and reattachment passed. [Remote fullscreen reopen](#grid-sizing-and-history) restored the footer to row 53 from a 46-row peer grid. Preserve history position and the live bottom across focus, selection, resizing and Space return. [Zoom and window growth](#09-terminal-viewport) kept the visible paragraph and restored its offset in a terminal and Codex (D-280). Background output follows the live bottom without flashing the scrollbar (D-254). Shift-drag held the viewport at both widths. [Home and End shortcuts](#terminal-shortcuts) passed in isolated Electron (D-348). Ctrl+End returned to live output in `test:viewport`. Ctrl+Home reached the oldest retained row in primary scrollback and the first response in fullscreen Codex on a linked peer (D-257). The [split stress test](../app/scripts/split-stress.mjs) retained the same row after 100 cycles and each divider clamp (mxv1yq87-vtd9r). Its 1,200 output markers fit at eight columns so reflow stays within the 2,000-row limit. Two long Codex panes stayed pinned through vertical, horizontal and corner drags. A history reader retained the same message and pixel offset when Codex redrew paragraphs at a new width. Viewer size negotiation depends on core capabilities. [Evidence](#09-terminal-viewport). | Repeat geometry and child grid checks if viewer code changes. |
| 10 | [External automation](automation.md) | Partial | 2026-12-22 | The automation fixture uses the [shared results directory](#disposable-test-and-development-runs) for screenshots. Expose caller-aware CLI and API operations with explicit capability failures. [Profile discovery and repair](#profile-authoring) work offline and live. Default refuses pane automation for a detached tool before changing focus. The packaged launcher dispatched [plug recovery](#06-session-recovery) without a running desktop. The [Windows CLI audit](#cli-command-coverage) exercised all 106 advertised methods, including peer transfers, input, subscriptions and plugin providers. All four toast positions passed after waiting for the slide animation before measuring. Muted [notification requests](#automation-notifications) returned disabled in the renderer. Delayed agent reports lose freshness when the target or report changes. The CLI lists 25 integrations. [Live checks](#native-delivery-and-placement) matched agent.get to hc get on both machines while guarded prompts remained unavailable. Worktree commands now come from Files & Git. Local and peer lifecycle checks passed. Hook management is retired (D-233). Seven gaps remain beyond five explicit exclusions. Two additional commands refuse agent prompts and keystrokes before writing. [Evidence](#10-external-automation). | Repeat the CLI audit on other platforms and after inventory changes. Implement remaining gaps in the [102-operation API inventory](../app/src/shared/automation-parity.json), starting with [managed agent launch](research/herdr-notes.md#space-block-movement-and-agent-startup). Never silently downgrade guarded input. |
| 11 | [Harness self-discovery](harness-discovery.md) | Verified | 2026-12-19 | Profile-local [mod skills](#profile-authoring) work from the active home (D-286). D-233 replaces automatic instructions with `plug --skill` and `hc --skill`. Dev, shared-profile dev and portable Windows terminals created a Space and Tab using the guide. Codex and Claude Code resolved the guide, pane and terminal on direct and PowerShell launches. Existing instructions stayed intact. [Evidence](#11-harness-discovery). | Repeat the CLI checks from the shell and both assistants after launcher, packaging or version changes. Track conversation recovery in 06. |
| 12 | [Space creation and sidebar actions](space-actions.md) | Verified | 2026-12-19 | Files & Git supplies the worktree menu. The shared picker filtered and opened a checkout from the keyboard at 650 px. [Focus and delayed replies](#layout-slots-and-external-links) passed in the portable build. The shared menu and form controls passed keyboard navigation and worktree creation, opening and stale branch checks in the [sidebar suite](../app/scripts/sidebar-notifications.mjs). Local and peer creation passed with the merged plugin. Use the target pane directory and machine for creation, recheck placement and preserve Space colors. Independent drafts, late answers, Browse failure and retry, [random Space colors](#12-space-creation) without consecutive repeats, restart and checkout safety passed. The active junction check passed 15 concurrent trials with a tracked nested folder. The Windows picker, cancellation, creation at the selected path and reopening after restart passed. [Evidence](#12-space-creation). | Repeat native folder selection after picker changes. |
| 13 | [Desktop distribution and updates](distribution.md) | Verifying | 2026-12-22 | Ship versioned desktop builds, bundled skills and recoverable updates. Compare [offline authoring resources](#profile-authoring) including SDK declarations in packaged builds. Preparing v0.1.17 with a 30-second buffer for incomplete terminal lists, a visible offline machine and Files & Git picker recovery. Isolated peer and desktop checks passed. Verify hosted builds and the Windows upgrade from v0.1.16. v0.1.16 shipped with Windows drive selection, peer focus recovery, a three-second buffer for incomplete remote polls, Windows Scheduler file replacement retries and test screenshot cleanup. All 486 unit tests, hosted builds, five download checks and the Windows upgrade from v0.1.14 passed. The [v0.1.15 build](https://github.com/itsbreaded/plug/actions/runs/51182695987) failed before publication when Windows denied replacement of Scheduler state during TestJobNames. The original tag remains on `c0e9275`. v0.1.14 shipped with tracked Desktop jobs, remote worker updates, Scheduler controls, file icons and terminal shortcuts. Local spec, type, 485 unit, build, isolated contract, structure, Scheduler and portable checks passed. The [gallery](../README.md) was refreshed from a disposable portable session. Hosted builds, five public assets and the Windows upgrade from v0.1.13 passed. v0.1.13 includes Scheduler, interactive HTML previews and Windows window-control fixes. Local spec, type, 478 unit, build, isolated contract, boundary and Windows portable packaging checks passed. Hosted Windows x64, Ubuntu x64 and Apple Silicon builds passed. Windows upgraded from v0.1.12 through Search and relaunched in the same app home. All five public release assets passed digest verification. v0.1.12 shipped with per-pane bracketed paste and fixes for plugin cancellation and late terminal credit. The hosted Windows public-feed upgrade from v0.1.11 passed via Search with same-home relaunch and bundled-file verification. All five release assets passed digest checks. The Windows portable build loaded the [shared controls](#shared-bundled-ui-and-files--git) and matched the bundled packages and authoring source byte for byte. The Windows portable build passed offline skill lookup and live CLI checks without harness executables. The installed Ubuntu public upgrade retained the profile and reconnected the CLI. Apple Silicon verification remains open. [Evidence](#13-desktop-distribution). | Verify installed macOS public-feed upgrade and Keychain on an Apple Silicon host. |
| 14 | [Subagents](subagents.md) | Verified | 2026-12-19 | Show real helper families and preserve independent children. The [helper sidebar](../app/scripts/helper-sidebar.mjs) passed with the shared placement dropdown (D-287). [Temporary helper shortcuts](#terminal-shortcuts) passed with default and reassigned bindings. Placement, preview, independent survival and stale target refusal passed with isolated cores and an SSH peer. [Evidence](#14-subagents). | A reverse launch requires its own route. |

## Spec lifecycle

**Accepted (D-211).** One row per area contains the contract, evidence and next acceptance check. Update that row in the same change as the behavior. Keep the row short enough to compare with adjacent areas. Replace superseded summaries. Put necessary reproduction steps, test limits and detailed results under the matching heading in [Evidence by area](#evidence-by-area). Avoid appending a running test log to the table.

- **Defect** means an incorrect path was traced or reproduced. **Partial** means a required path is missing. **Verifying** means the implementation exists and named checks remain. **Decision** means a choice is open. **Verified** requires passing evidence for the stated scope. **Reference** is vocabulary or a standing principle.
- Use the most consequential outstanding state. Keep each remaining check when closing a subset. Replace a gap with its observed result, a linked decision retiring it, or an explicit blocker and the condition for retry. Avoid a second backlog.
- Before handoff, compare every requested outcome with its actual result. Follow the [AI development guide](../AGENTS.md#agent-responsibility). A class, menu option, mock, refusal, passing documentation check or test of another path cannot establish end-to-end success.

## Where changes belong

**Accepted (D-319).** When writing or revising a feature spec, link the applicable [project guidelines](../AGENTS.md). For bundled Layouts and plugins with UI, explicitly require the [shared UI library](../app/MODDING.md#shared-bundled-ui) and [bundled UI style guide](experience.md#bundled-ui-style-guide). Name the controls to reuse or extend and include a check for their use in the feature.

Edit this document in place. Expand a row or add a section here for a new capability. Do not create a separate feature spec, roadmap, plan or completion report. Preserve the old filenames for inbound links. The [UI reference](experience.md#bundled-ui-style-guide) remains useful for examples. Prefer themed controls, keyboard access and scoped pickers for discoverable choices. Keep each folder picker's last confirmed location independent.

## Planning and governance

- [Decisions](decisions.md) preserve owner choices. Append superseding decisions. [Open questions](open-questions.md) hold unresolved product choices and their proposed defaults. Follow [the escalation guide](../AGENTS.md#when-to-involve-the-owner) for engineering decisions.
- [Dated reviews](reviews/README.md) and research hold reproducible evidence when needed. Record the disposition here. Existing detailed comparisons such as [automation parity](automation-parity.md) are historical evidence. The [Files & Git comparison](files-git.md) belongs to area 05.
- [Archived delivery register](roadmap.md#delivery-register) preserves the pre-consolidation evidence links.

## Change checks

Run `npm.cmd --prefix app run check:specs` from the root. Set `SPEC_BASE` to the revision before a multi-commit change. CI uses the pull request base or previous main revision. Dedicated checks for helper peers, harness reports, directory history, Files & Git and portable builds require evidence in their own areas. Checks require meaningful changes to the affected row, retain history and reject new standalone product specs. For an internal change with no contract or status impact, record the actual check and unchanged outcome in that row. Dates alone do not count.

## Evidence by area

The delivery register above owns current status and remaining checks. The sections below preserve test conditions, limitations and implementation details. References to older builds describe what those builds did.

### 03 Kernel boundary

#### Disposable test and development runs

**Accepted (D-352).** The [runner](../app/scripts/lib-run.mjs) owns a fresh temporary directory for the lifetime of each test or development script, including app and core restarts. Remove it on exit, including failure. On the next launch in the same location, retry interrupted cleanup only for recorded directories whose identity still matches and whose processes have exited. Leave concurrent runs, unmarked directories, Git worktrees and installed profiles alone. When screenshots are requested, keep only the latest nonempty capture per test prefix in each run location. Preserve its run ID for gallery review. Disable Vitest's persistent module and result caches. Keep named reports and the reusable test window position in the user cache. See [development and test paths](../app/README.md#safety-isolated-runs-for-tests-and-development).

**Verification.** [Process tests](../app/tests/run-cleanup.test.ts) cover normal exit, failure, forced termination, concurrency, directory replacement, links and screenshot retention. Two Windows scheduler runs with retention enabled left only the second capture and no empty peer folders. On Windows, two root development launches shared a disposable installed profile and a third used `--isolated`. All three left the same file count and byte size after warmup. The [contract and refusal checks](../app/runner.mjs) also left no run directories. Recovery and automation tests passed after blocking reconnects or stopping the local core first. Otherwise a reconnect could restart the peer and leave a shell holding the test directory open. Repeat these checks after changing shutdown order.

The [live reload check](../app/scripts/mods-live.mjs) edits a disposable copy of the bundle. Editing the checkout triggered a Layout reload during F12 navigation in another isolated app home. The live check and [navigation check](../app/scripts/files-git-explore.mjs) passed concurrently with unchanged checkout timestamps.

#### Input and panel contracts

**Accepted (D-237).** The window host supplies a draggable title bar to every detached plugin window. Follow the active theme's top bar color, typography and window controls as the theme changes. Keep the plugin title and send controls only to the originating window.

**Accepted (D-240).** Both [plugin window APIs](../app/MODDING.md#detached-views) inherit live theme variables, native color scheme, typography, control defaults, tooltips and the same scrollbar treatment. Share the document styles and hover and scroll behavior without importing Layout rules. Panel windows refocus on repeated open and close on unmount. Standalone windows retain independent lifetimes under the plugin.

Isolated Electron run mxuvxzcj-0bvro verified a standalone plugin's controls and scrollbar reveal and idle timeout, repeated panel opens, programmatic close and native close. Files & Git run mxuvxzci-asbwe verified the 11 px Source Control scrollbar, thumb color against the main theme, scroll feedback and live color scheme at 1280 px light and 680 px dark. Run mxuvxzcy-sj2tg checked repeated Markdown detach and dock.

Isolated Windows runs of `test:plugins` and `scripts/files-git.mjs` checked title changes, the Plug icon, themed tooltips, maximize, restore, close and stale window rejection. An isolated minimize event identified the child. Files & Git matched the main bar in both themes, with screenshots at 1280 and 680 px in `mxuuifme-5rys4`. See [Files & Git placement](#files--git-panel-commands-and-settings) for current close behavior.

[Right-click routing](../app/MODDING.md#layout-mods) keeps menu policy in the Layout. The kernel exposes the terminal's current tracking state. [Contract and broker checks](reviews/2026-12-19-delivery.md) passed. The SDK defines panel metadata once. The [agent.activity slot](../app/MODDING.md) lets a provider supply temporary status without mutating the shared world.

It can bind hints to the core-reported foreground PID. Type checking requires all public fields at both adapters.

#### Package checks and recovery

Source checks cover bundled imports and default slot compatibility. Type checking, build, 216 unit tests and the runtime contract passed. Windows test:live and test:zero retained a working terminal through reload, broken packages and recovery without plugins. The SDK and preload carry [notification observations](../app/MODDING.md#layout-mods) separately from shared terminal status.

Typecheck, contract, live reload and zero-plugin runs passed with that bridge.

### 04 Core and desktop

[Credit tests](../app/tests/world-service-viewport.test.ts) cover late acknowledgements after stream close, channel replacement and disconnect. Active streams still enforce pending byte limits. The [Electron fixture](../app/scripts/mod-surfaces.mjs) verifies detached credit through the preload bridge.

#### Detection rules and overrides

[Detection tests](../app/tests/harness-detection.test.ts) include Qwen npm cli-entry.js and cli.js alongside the legacy dist path. Harness Support evaluates [22 bundled manifests](../app/packages/default-bundle/mods/harness-support/detection.json) converted from Herdr fc0f99a5 src/detect/manifests under Apache-2.0. [Rule checks](../app/tests/harness-detection.test.ts) cover aliases, live prompts, priorities and transcript suppression.

[Screen fallback](../app/AUTOMATION.md#screen-detection) supports CLI and Layout status for direct launches and foreground leaders with loaded surfaces. Plug consumes core's foreground events (herdr-core foreground.rs and events.rs) alongside terminal list polling. A null event clears the process and retains the last working directory. [Local and SSH tests](../app/tests/world-service-viewport.test.ts) cover a process that starts and exits during one refresh, including rejection of a malformed PID. Windows probes mxu9y129-cf7z4 and mxu9yeld-1f459 found hc 0.1.23 reporting a shell child via foreground.name, pid and argv. Following Herdr fc0f99a5 src/detect/mod.rs, inspect wrapper entry points and skip inline evaluation.

Load [local detection overrides](../app/AUTOMATION.md#screen-detection) from the active profile's agent-detection directory.

#### Manifest validation

Follow Herdr fc0f99a5 src/detect/manifest.rs for per-agent fallback and complexity limits. Preserve known executable mappings. The [worker build](../app/scripts/build-detection.mjs) compiles [the detector](../app/packages/harness-detection/detection.mjs) outside the runtime package and embeds the TOML parser and rregex 1.13.5 (WebAssembly, regex 1.13.1 as pinned by Herdr fc0f99a5).

[Matcher tests](../app/tests/harness-detection.test.ts) exercise Rust Unicode classes, scoped flags, extended mode, line endings, region delimiters and unsupported expressions. All 22 converted manifests passed the TOML round trip.

#### Catalog updates

[Detection updates](../app/AUTOMATION.md#screen-detection) follow Herdr's src/detect/manifest_update.rs and src/app/mod.rs startup and half-hour checks. The live catalog validator accepted all 22 files including Codex. [Update tests](../app/tests/manifest-updates.test.ts) cover offline retry, rejected revisions, isolated profiles and override priority.

#### Foreground recognition

[Foreground recognition](research/herdr-notes.md#foreground-agent-recognition) covers package launchers, versioned Muse, Cline and OpenCode aliases and interactive Letta filtering. OMP uses Herdr's idle fallback without a manifest. An assistant hidden behind a launcher can identify itself by reporting to core. When core only identifies the launcher, Plug checks a known entry point and otherwise leaves the process unknown. Arguments passed to unrelated scripts cannot create Agents rows.

Windows npm Claude Code 2.1.30 showed no native status in run mxuyh6e3-uh851. Matching the package's exact cli.js entry restored detection. Animated titles and screen updates interrupted 8 of 500 readings in mxuyjr3c-aahu4. Rechecking one changed frame on the same surface gave 500 working readings followed by idle in both mxuym3c3-xltt8 and mxuzcfr4-kspiw. [Tests](../app/tests/harness-detection.test.ts) reject replaced surfaces and processes, further changes, cancellation and superseding native reports.

#### Desktop ordering and names

During a shared reorder keep the active Space and Tab by identity even before the first explicit selection. [Desktop parity](../app/scripts/parity.mjs) mxuixbrd-92az0 reproduced a change of active pane. Run mxuiyzqg-gikih verified moves in both directions with Herdr desktop 0.1.21, stable Plug focus and unchanged pane bindings. Isolated run mxuzl89a-ztzmb passed all 12 checks, including shared titles, pane transfer, private view persistence and closing from either desktop. Isolated Herdr desktop 0.1.21 run mxu71jh4-zl6dj verified pane.rename sets the shared block title and clearing omits the field.

hc get labels and name did not change. Desktop ls did not expose the block title.

#### Labels and reconnects

In isolated probe mxu96rvi-yc17b the same desktop saw Plug's pane but rejected space.report_metadata, workspace.report_metadata and pane.report_metadata as unknown commands. Herdr TUI fc0f99a5 handles token expiry and source sequences in src/app/api/workspaces.rs and panes.rs. A permanent rename cannot preserve those semantics. [Reconnect tests](../app/tests/world-service-viewport.test.ts) require a fresh terminal list and placement before exposing live state.

Reports received during the read belong to the new snapshot. Use the reported terminal PID as an additional replacement check for agent operations (10). If CLOSE arrives with the attach reply, reject the dead channel and discard its buffered bytes. Tests cover a fresh retry, a simultaneous healthy pane and an early status channel close.

#### Program reports and aliases

The [OSC 7501 fixture](../app/scripts/harness-reports.mjs) verified working, done, notification focus and idle for the current 25 integrations. Nine aliases including claude-code, claude_code, codex-cli and openai-codex kept the program icon and integration count while agent.list preserved the reported name. Settings run mxuun8r3-8m81h verified the explanation of screen estimates and optional herdr.dev updates at 680 and 1280 px.

Packaged discovery run mxuggih8-mdxn6 verified the inventory and OMP startup and resume. [Unit coverage](../app/tests/agent-integrations.test.ts) includes every bundled detection alias. Packaged Pi and OMP reported working and done before and after recovery and idle on restart.

#### Codex ownership

Prioritize Codex (D-224). A reviewed SessionStart fixture matched distinct Codex IDs to the exact terminal, pane and working directory with --no-daemon (11). OSC 7501 alone still has no session identity. Windows runs mxu7pu3x-f7qxt and mxu7pu3c-k4s61 verified one live Codex report during work and zero after shell fallback for direct and PowerShell launches. Agent reports include terminal creation time and turn count.

Disconnected or unverified terminals cannot provide fresh reports. Reports left session IDs unknown and guarded prompts disabled.

#### Native delivery and placement

[Packaged Windows and Ubuntu checks](../app/scripts/harness-status.mjs) used hc 0.1.23, Codex 0.179.0 and Claude Code 2.1.353 with fresh profiles and loopback model replies. Each ran directly and behind Node. Local run mxuzkz6q-bzrfu, direct SSH mxuzdn31-vdhqs and ProxyJump mxuzn91x-jsaw6 verified idle, working, done, the Agents panel and keyboard focus after activating the notification. Matched local and remote terminal numbers tested machine selection. Removing and reconnecting the SSH peer during a turn withdrew its live reports, restored the same processes and produced one alert per completion. Opening it acknowledged Done locally. Neither assistant supplied a conversation ID through OSC 7501.

Build the portable client and set `PLUG_TEST_CODEX_EXE` and `PLUG_TEST_CLAUDE_EXE` to the Windows binaries. Run `npm.cmd --prefix app run test:harness-status`. Append `-- --ssh` with `PLUG_TEST_SSH_TARGET` set to a disposable Linux test alias, `PLUG_TEST_SSH_CONFIG` to the pinned SSH config and `PLUG_TEST_SSH_BIN` to the guest directory containing both binaries. The guest needs Node, Git, ~/.local/bin/hc and loopback port forwarding. The fixture uses a separate core session and removes its remote test directory.

The [native Codex fixture](../app/scripts/codex-prompt-native.mjs) verified idle, working, done and background notification focus in packaged Plug with Windows Codex 0.179.0. Direct and npm launches each sent the exact single-line prompt once to the local model stub. Follow [desktop placement](research/herdr-notes.md#desktop-terminal-visibility) for live labeled terminals.

The [visibility check](../app/scripts/terminal-visibility.mjs) mxuzkyvp-4msbf verified restart, peer placement and exit. Same-process Codex switches can skip SessionStart. UserPromptSubmit identified the correct thread on the next prompt (11).

#### Monitoring and upgrades

Harness Support runs a single scan loop even without a Layout panel (D-065). Disabling it stops sampling even if the alias store is unreadable. It checks the manifest visible blocker flag for background attention alerts (07). Codex 0.179.0 [direct and PowerShell lifecycle runs](../app/scripts/codex-prompt-native.mjs) both returned to the reporting pane from the in-app Done alert after the screen alert changes.

[Windows to Ubuntu via ProxyJump](../app/scripts/session-ssh.mjs) mxubjraz-cekfj updated hc 0.1.22 to 0.1.23 through Settings, verified the version message, peer identity and live PID, and cleared the offer.

### 05 Mods and plugin delivery

#### Plugin window placement

**Accepted (D-342).** Follow the [bundled panel guidance](experience.md#bundled-ui-style-guide). The shared detached window hook remembers normal position and size per profile, plugin and placement key. The host fits restored bounds into an available work area. Keep the Layout’s existing startup rule of one requested right panel. Scheduler tracks visibility separately from the preferred docked or detached mode. A closed or hidden tool waits for manual reopen.

[Windows restart checks](../app/scripts/files-git-placement.mjs) (`plug-files-git-placement-mxwc9z1k-rql98`) restored Files & Git at (64, 72) with size 812 × 584 and Scheduler at (124, 96) with size 650 × 542 after a move immediately before quit. Verified hide, reopen and return to dock. [Work area tests](../app/tests/panel-bounds.test.ts) cover a left-hand display and a missing monitor. Physical monitor removal remains untested.

#### Drive selection

**Accepted (D-369).** In custom pickers, going up from a Windows drive or UNC share root shows **Drives** for the selected machine. Choose a drive to list its root. The drive list itself cannot be pinned or submitted as a folder. Keep Unix navigation bounded at `/`. Local native dialogs retain their system drive browser. Use the [shared UI library](#shared-bundled-ui-and-files--git) and [style guide](experience.md#bundled-ui-style-guide) for bundled controls.

Files & Git uses the same folder browser in the dock, detached window, directory strip and Markdown settings. Scheduler uses one browser for remote working folders and script and prompt files. Both request logical drives in the target user session without probing each drive. [Files & Git](../app/scripts/files-git-peer.mjs) reached Drives by keyboard on an isolated Windows peer, then reopened a drive by mouse. [Scheduler](../app/scripts/scheduler.mjs) navigated from a remote working folder and a local script picker. The drive list could not be submitted. Both pickers were checked at 680 and 1280 px.

#### Scheduler plugin

A Windows reader holding `state.json` open for 80 ms reproduced the access denial. [The replacement test](../app/scheduler/store_windows_test.go) passed four times alongside TestJobNames. Windows retries the final rename for up to 630 ms of backoff. A persistent lock returns the write error and leaves the previous state intact. Linux retains a single rename.

**Accepted (D-048, D-317).** A lightweight background scheduler on each target runs scripts, commands and prompted AI harness sessions independently of Plug. Install and manage it locally or over SSH on connected Machines with herdr-core. Remote hosts need no Plug installation. File-based jobs are designed for external AI authoring. Give people complete management, history and outcome inspection in a polished plugin UI.

**Accepted first-release behavior.** Windows and Linux must run jobs unattended after reboot before interactive sign-in. AI jobs default to unattended execution with a final result. Each job can opt into a **Persistent terminal**. Catch up once after downtime by default (D-343). Jobs that explicitly select Skip retain that choice. Defer Plug notifications, job chains, templates and copying jobs across Machines.

**Accepted UI requirements (D-251, D-319).** Follow the [project guidelines](../AGENTS.md) and [bundled UI style guide](experience.md#bundled-ui-style-guide). Use the [shared UI library](../app/MODDING.md#shared-bundled-ui) for the Machine picker, job actions, form controls and menus. Add missing reusable controls there. Keep scheduling rules, job data and run-specific views in the plugin.

**Accepted placement (D-320).** Open Scheduler from its own accessible icon in the default Layout’s top-left Search bar alongside Files & Git. Keep Search and Settings available. The [default Layout](../app/packages/default-bundle/layouts/default.js) accepts multiple [search icons](../app/MODDING.md#hosted-views). Unsupported icons remain in the toolbar.

**Accepted (D-355, D-358).** Keep the current Scheduler view (Jobs, History or Service) when switching Machines. Default History to all jobs. Filter by job before pagination, include deleted jobs with retained history and reset the filter when switching Machines. Clear the previous Machine's job, log and confirmation. Selecting a specific job from All Machines opens that job. An absent service still shows installation controls. Follow the [bundled UI style guide](experience.md#bundled-ui-style-guide) and use shared controls.

**Implemented (D-321).** The [bundled plugin](../app/packages/default-bundle/mods/scheduler/main.js) runs the [Go controller](../app/scheduler/main.go) from its package directory. Use the [CLI guide](../app/AUTOMATION.md#scheduler-cli) and [job schema](../app/scheduler/job.schema.json) to automate it. [OQ-049](open-questions.md#oq-049--scheduler-scope) tracks compatibility, schedules and retention. The design below includes proposed defaults. See [acceptance](#scheduler-acceptance) for test limits.

##### Service and remote management

Ship one standalone console executable per supported target with a background mode and a short-lived CLI. Use the target's service manager for startup and restart. One worker owns each account's job directory under an exclusive lock. Keep timing, execution and history on that Machine. Closing Plug, disabling the plugin or losing SSH leaves schedules intact. Release client subscriptions on unload. No Electron, separately installed development runtime, central coordinator or listening TCP port required. Prefer files and user-local IPC for control. A CLI works directly over SSH and needs no port forwarding.

**Accepted (D-353).** Offer Windows **At boot** (default, S4U with administrator registration and batch logon rights) and **At sign-in** (account-specific logon trigger with an interactive token) locally and over SSH. Show the installed mode. Preserve it on update and treat existing installations as boot tasks. Change modes by uninstalling and reinstalling. **Accepted (D-354).** Windows updates must reuse the registered task locally and over SSH. Grant the job account read and execute access on new boot tasks. Only local boot task management outside updates requests same-account elevation. If Windows registers a new sign-in task but cannot start it, keep the registration, report the startup error and verify status after sign-in. Linux uses a systemd user service with lingering. Job operations, isolated roots and remote calls do not request elevation. S4U does not provide network credentials. Check access to the working directory, credentials and that user's core endpoint in the actual service context. If boot registration needs elevated rights, report that prerequisite without silently switching to login startup. Test standalone batch work even when core starts late.

**Accepted (D-360).** Install and refresh the [embedded agent guide](../app/scheduler/agent-guide.md) in the target Scheduler home for local and remote workers. Publish the managed section of `AGENTS.md` on a committed install or update, including a new sign-in task waiting for login. Preserve text outside the markers. Keep the file with retained data on uninstall. A missing or changed managed section on an otherwise current installation offers **Update** to repair just that file without restarting, uploading a worker or changing startup registration. If boundaries are ambiguous or the path cannot be read safely, leave it alone and report the comparison as unavailable. Use the shared Service controls and [bundled UI style guide](experience.md#bundled-ui-style-guide).

**Accepted (D-339, D-360).** Service shows **Up to date** when the installed worker and managed guide match Plug’s bundled release for that platform, including stopped services. Only a verified difference offers **Update**. An absent installation offers **Install**. A failed comparison shows **Version unavailable**. Keep Start, Stop and Uninstall independent. Check the installed executable against the bundled SHA-256 manifest on Service open, refresh and after service changes. While open, recheck once per minute. Perform remote hashing on the target without uploading a worker.

1. Select a connected Machine. Probe identity, OS, architecture, account, writable data root, startup support, core reachability and scheduler version. Distinguish absent, stopped, incompatible, unreachable and permission denied. Show the install location, account and startup behavior before changes.
2. Stage a matching versioned artifact over authenticated SSH, verify its digest against the release manifest on target, then register and start it. Recheck worker identity, protocol version and next wake time. An existing compatible install can be adopted without rewriting jobs. Report missing prerequisites and an actionable repair. Never fall back to local execution.
3. Require active work to finish before service changes. Stage updates alongside the current version and save the previous executable during replacement. Restore the previous version on failed health check. Refuse incompatible data changes before replacing anything. Stop prevents dispatch. Uninstall removes startup registration and binaries, retaining jobs and history. Show the retained path.
4. Use [bounded core calls](research/herdr-notes.md#scheduler-integration) for status and CLI control. Send JSON over stdin and use binary file transfer for deployment. Clean up abandoned staging files. Bind writes to the installation ID and expected revision. After disconnect reconcile by request ID before retrying. Never replay a launch against a reused Machine name.

##### Authoring and schedule semantics

One UTF-8 JSON file per job under `jobs/<id>.json`. Keep optional prompt and script files beside the definitions in separate directories. Keep worker state, run records and logs outside the watched tree. Publish a versioned JSON Schema with examples and a CLI help command usable without Plug.

**Accepted (D-333).** Use the exact display name as `id`, CLI argument and filename stem. Preserve spaces, case and Unicode. Reject clashes per machine, including case variants. The form and JSON share one value.

**Implemented.** Use portable filenames of up to 128 UTF-8 bytes. The display name lives in `id` alone (D-334). Rename moves the definition and log and updates history and schedule state under the worker lock. Show the ID change before save. Reject stale revisions, active renames and conflicts with existing filenames or retained destination logs. Recover interrupted renames before the next transaction. Update older workers before creating or renaming jobs. See the [CLI guide](../app/AUTOMATION.md#scheduler-cli) for `--from`.

```json
{
  "version": 1,
  "id": "Review overnight changes",
  "missed": "latest",
  "enabled": true,
  "schedule": { "cron": "0 8 * * 1-5", "zone": "America/Chicago" },
  "cwd": "/home/dev/project",
  "action": { "type": "harness", "program": "codex", "promptFile": "prompts/review.md", "mode": "batch" },
  "timeoutSeconds": 1800
}
```

- Resolve paths on target, prompt files relative to the data root and executable paths in the service account's environment. Preview the resolved directory, executable, account and prompt source. Check availability under that account. Reference secrets by environment name and keep values out of job files, CLI arguments and metadata.
- A command supplies an executable and argument array. A script supplies an interpreter, file and arguments. Shell syntax requires an explicit shell. A harness takes one inline prompt or prompt file, a launch recipe and a mode. Support Codex first and Claude Code second. Preserve multi-line text literally, never interpolate it into a shell command. Surface missing credentials or permission requests without granting broader access automatically.
- **Accepted (D-336).** Once requires a valid instant strictly after the target clock at submission. Reject past or missing times on validate, preview, create, edit and resume, including paused definitions. Keep the editor open and preserve the saved definition on failure. Reject nonexistent local times during daylight saving changes. Expire stale times and disable save as the chosen time passes. Reuse the validated instant as the worker’s due time. Existing elapsed jobs remain readable for history, missed-run handling, manual runs and rescheduling.
- **Accepted (D-338).** Lateness alone never skips a run. After a delayed check, dispatch the latest due occurrence once, keep the original due time and preserve overlap handling. Apply skip or catch-up if the occurrence was already overdue at worker startup or fell in a check interval with detected system sleep. If sleep counters are unavailable, dispatch late work normally. Start the next timer against the original deadline so processing time does not add to the wait.
- Support a one-time timestamp with offset, fixed elapsed intervals anchored to a start instant and five-field cron with an explicit IANA zone. Show the next five occurrences in target and viewer time. Skip nonexistent local times and fire once at the first repeated wall time. With `"missed": "latest"` or the field omitted, run only the latest missed instant, record older ones as skipped and preserve the regular cadence. Record overlaps as skipped. Default to one active run per job, no automatic retry and a bounded machine-wide concurrency limit. A manual run goes through the same validation and overlap rules without moving the next scheduled time.
- Validate before replacing files atomically. Reject unknown versions, invalid fields and duplicate IDs with file and field diagnostics. Watch external edits and reconcile on startup and periodically. Suspend affected schedules on invalid input, resume on a valid repair and show the error to both clients. Removal stops future dispatch. Freeze the effective definition and prompt at launch so changes never alter active work.
- Provide JSON output, stable error codes and nonzero failure exits for service control, schema, validate, preview, list, show, apply, pause, resume, remove, run, cancel, history and logs. Example agent workflow runs `scheduler validate draft.json`, `scheduler preview draft.json`, then `scheduler apply draft.json --if-absent --json`. Return the installed revision and next occurrence. Require the observed revision for updates and deletes. On conflict, preserve the draft and return the current revision for comparison.

For example, a script action can use `{"type":"script","interpreter":"bash","file":"scripts/report.sh","args":["--daily"]}`. The equivalent direct command shape is `{"type":"command","program":"git","args":["status","--short"]}`. An agent can run `scheduler run "Review overnight changes" --request-id review-42 --json`, retain the returned run ID, then use `scheduler logs <run-id> --json` and `scheduler history "Review overnight changes" --json` after reconnecting.

##### Runs and Herdr

Persist an occurrence claim before launch keyed by job and due instant, or by manual request ID. Serialize dispatch with edits. Sleep until the next due time or a change. After restart reconcile claims against surviving processes or core terminals. If launch or completion is uncertain, mark the run unknown and offer inspection before a new attempt. A crash between claim and process creation can lose a run. Do not promise exactly-once execution.

**Accepted (D-330).** Commands and scripts default to Background. Desktop targets the scheduler account’s signed-in graphical session on the selected Machine. Use separate icons and labels in the shared segmented control. Keep AI session choices independent.

**Accepted (D-365).** Desktop and Background use the same process tracking, bounded streaming log, exit codes, cancellation, timeout and overlap rules. A Windows InteractiveToken task or transient Linux user service starts a helper in the signed-in session. The helper owns the process until exit and cancels it if the worker disappears. Track the process Plug starts, including when it hands work to an existing app and exits. Fail if no desktop is available. Report a lost helper without a confirmed result as unknown. Never retry as Background. The editor distinguishes workers advertising `trackedDesktop` from older workers that only report `launched`.

**Accepted (D-364).** Supply background and desktop commands and scripts with `PLUG_SCHEDULER_TRIGGER` (`manual`, `schedule` or `catch-up`), `PLUG_SCHEDULER_JOB_ID` and `PLUG_SCHEDULER_RUN_ID`. Prepend the trigger to batch and interactive agent prompts and hash the delivered prompt. Manual guidance tells the agent to perform the work without changing the job, advancing its schedule or counting a scheduled occurrence. Scheduled and catch-up prompts retain their scheduling instructions. This is guidance for trusted agents. Wrappers launching agents must pass on the context and guard their own mutations. See the [installed guide](../app/scheduler/agent-guide.md).

Run background jobs directly on target and capture stdout, stderr and exit status. For interactive AI, create a dedicated parentless core terminal with job and run labels. Store the core identity and terminal address. Offer **Open in terminal** in Plug only while the terminal is live and ownership is verified. On click, focus the existing pane and keep the run selected in history. Use an inline preview with **Back to run** only while the session has no pane. **Accepted (D-344).** Group interactive runs in a Scheduler Space per installation. Give each live run its own tab titled with job name and target-local start time. Preserve the active pane, existing tab names and unrelated Spaces. For older verified live sessions outside the workspace, offer **Add to Scheduler Space** in history without launching another job. Never send the same prompt twice after reconnect. If core is unavailable, explain which actions are blocked and continue independent jobs.

**Accepted (D-341).** A verified interactive harness report of `done` completes the scheduled turn as succeeded and `error` as failed. Save a bounded terminal snapshot, leave the session available for follow-up and keep the process exit code unset. Verify this path and unattended final replies with real scheduled AI sessions. On Windows upgrade, an older worker’s active interactive run can be reconciled only with matching core, installation, run and first turn plus explicit completion evidence. An acknowledged idle turn requires the same run’s logged done-to-idle transition.

Show running, waiting for input, succeeded, failed, timed out, canceled, skipped and unknown separately. A terminal opening, going idle or disappearing proves no task outcome. Show harness reports separately from process exit. Persist a batch result with the final reply or an explicit failure reason. Treat missing expected output as incomplete even on exit zero. Cancel only the verified run, request graceful interruption and confirm termination before reporting cancellation. Preserve uncertain status if control is lost.

**Accepted (D-335).** Keep one `logs/<display name>.log` per job. Append timestamped JSON lines with run IDs, process output, final replies and outcomes. Filter and page by run ID for history. The Codex CLI needs a temporary reply path, which the worker removes after reading it. Compact expired runs from idle logs and keep newer runs intact. Keep one history index in `state.json`.

Index history by installation, job and run ID. Include trigger, definition revision, prompt digest, due/start/end times, duration, outcome reason, exit code, terminal link and bounded output. Keep deleted jobs' runs discoverable. Page logs, mark truncation and distinguish expired output from an empty result. Disclose that programs can print sensitive data.

**Accepted (D-356, D-357).** Provide retention settings and log management through the shared controls in Service. Follow the [bundled UI style guide](experience.md#bundled-ui-style-guide). [Current implementation](../app/scheduler/retention.go) preserves the previous defaults of 30 days of history, 7 days of output and 100 MiB of finished logs per Machine. Apply saved limits on worker wake, startup, hourly and after completion. Remove oldest finished output first and protect files in use. Count all recorded finished output, including removed jobs and runs beyond the current page. Clear output removes replies and log text while keeping history. Clear history removes finished records and their output. Both actions target one job or all idle jobs, including removed jobs. Confirm the scope and check installation and revision before acting. Each action uses a distinct revision. Preserve history if output cleanup fails. See [CLI usage](../app/AUTOMATION.md#scheduler-cli).

##### Managing jobs in Plug

**Accepted (D-322, D-323, D-325, D-331, D-340).** Use the [job name](#authoring-and-schedule-semantics) as the single display field. Create and edit in a single form with direct save. Schedule is required. Always show its summary and controls together without a disclosure toggle. Upcoming runs and Run options can still collapse. Validate the submitted definition on the target before applying it. Keep manual paths alongside the local directory picker and remote folder browser. Offer supported harnesses resolved by the target controller. Flag a missing program in existing jobs and preserve the choice until explicitly changed. Use modal confirmations with Cancel focused and Escape to dismiss. Center dialogs within Scheduler and keep service controls stationary. Replace Expand with Detach in the Scheduler header. Dock returns the same session with its selected machine, draft and expanded schedule. The launcher toggles the detached window. Follow the [shared backdrop guidance](../app/MODDING.md#hosted-views) used by Files & Git.

**Accepted (D-337).** Show the next run automatically in Form and JSON, including the time remaining and full local date, time and zone. Label paused schedules “If enabled”. Recurring schedules can expand to show up to five upcoming occurrences. Recalculate after schedule changes and as time passes, even with the action incomplete. Use the local calculator while editing. Validate on the selected target at save and report errors in the editor. Keep CLI preview available.

**Accepted (D-329).** Open the selected machine’s file browser from **Use a prompt file** and **Browse** beside script and prompt paths. Start at the current file’s parent or the job’s working directory. Allow navigation, filtering and direct path entry. A selection stores the absolute target path. Cancel preserves the inline prompt or current file. File listings return names only. Older SSH workers need **Service → Update** to list files.

**Implemented.** Presets cover weekdays, daily, weekly, once and intervals. Custom cron stays editable. Save checks paths and executable resolution on the target. The startup account’s environment may differ from the controller’s. Update older remote workers for folder browsing and discovery. Windows workers installed before support for the npm Codex `bin` directory need an update to launch that executable.

**Accepted (D-332).** The header counts valid, enabled jobs on the selected machine regardless of list filters. Paused jobs remain available to inspect, run manually and resume.

A compact cross-machine list shows service health and last contact, job name, Machine, schedule, next run and last outcome. Filter by Machine, state and text. Show stale data with its timestamp and disable disconnected writes. Empty states lead to installation or creating a job.

**Accepted (D-361, D-362, D-366).** Use a rotating chevron for each Scheduler disclosure. Indent its contents beside an accent line on a lightly tinted background. Repeat this treatment for nested details in Jobs, History and the editor. Keep the job name and outcome on the run header. Align the compact Cancel run button beside the active status, separate from the expansion control. In All Machines, show each nonempty job list expanded under its Machine with a count and an independent collapse control. Keep Manage visible. Search includes displayed job outcomes and reveals matches inside collapsed groups.

**Accepted (D-359, D-363).** Use full-width Jobs rows with the [shared controls](../app/bundled-ui/forms.js) and [bundled UI style guide](experience.md#bundled-ui-style-guide). Show schedule, next run, outcome, scheduling switch, History, Run now and Edit together. A running job offers confirmed cancellation. Run now keeps the Jobs view, filters, expanded details and list position while the row updates. Select History on a job to see its runs. Expand the name for action, directory, definition and confirmed removal. Keep filters and scroll position on return. Pair the form with editable JSON, field diagnostics and upcoming runs. List changed drafts by name under Jobs for this machine and session. Keep draft leaves the editor. Confirm discard. Opening a clean editor creates no list entry. Preserve unrelated drafts while creating, editing or switching Machines. Keep stale drafts readable and block writes against changed installations or revisions. Offer run now, pause/resume, cancel active run and remove with the target and consequences visible. Show active work separately from future scheduling. Run detail opens a streaming, searchable log, final result and any verified terminal. Explain skipped runs inline. Provide keyboard actions, text alongside status colors, themed controls and a single-column drill-down at narrow widths with selection and scroll restored on return.

##### Scheduler acceptance

**Interactive visibility, 2026-12-20.** Older jobs set only Scheduler labels. [Live Codex verification](../app/scripts/scheduler-live.mjs) (`plug-scheduler-live-mxwhmvq1-j2xm8`) verified the visible reply in the inline preview and in the original tab at 940 and 1280 px after clicking **Open in terminal**, added an unplaced session from history without a second launch, ran the same job again, and verified two distinct named tabs in one Scheduler Space, unchanged active pane and stable tab IDs after restart. [Desktop visibility](../app/scripts/terminal-visibility.mjs) (`plug-adopt-mxwgq8rn-ry8ko`) checked local and connected peer placement. [Name tests](../app/tests/doc-tree.test.ts) preserve user renames. Live scheduled AI on a remote peer remains unverified.

**Downtime defaults, 2026-12-20.** [Recovery tests](../app/scheduler/scheduler_test.go) covered omitted, latest and skip policies through a second restart without duplicate work. The [panel](../app/scripts/scheduler.mjs) verified the enabled default, switching it off and on, and the saved JSON in source and portable runs. Updated the Windows boot task and verified unchanged job revisions and run IDs.

**Live Codex, 2026-12-20.** From `app`, `node scripts/scheduler-live.mjs` uses the signed-in Codex account for two scheduled turns and one manual repeat in a disposable worker and core. [The live check](../app/scripts/scheduler-live.mjs) (`plug-scheduler-live-mxwbdbu6-ch7hk`) verified the computed answer 5891 in the unattended final reply and interactive snapshot. Both rows showed succeeded in Plug. The interactive run retained its terminal link without a process exit code. The installed Windows worker update recovered an earlier verified first turn, retained its answer, job revisions and run IDs, and left the terminal live. The recorded end is the recovery time. [Fixtures](../app/scheduler/harness_test.go) cover Claude Code. Live Claude Code remains unverified because it is unavailable locally. Check a live Claude turn when installed. An idle report alone cannot establish completion if another reader acknowledged done before polling.

**Required Schedule, 2026-12-20.** The [isolated panel](../app/scripts/scheduler.mjs) (`plug-scheduler-mxwa9hiw-384os`) verified that Frequency is visible outside any disclosure in New job and Edit job at 680 and 1280 px.

**Service build checks, 2026-12-20.** The [isolated Windows panel](../app/scripts/scheduler.mjs) (`plug-scheduler-mxwa3wo9-hp0m8`) showed Install when absent, Version unavailable for a missing executable, Up to date for matching running and stopped copies, and Update after the executable changed. Checked at 680 and 1280 px, including the portable build (`plug-scheduler-mxwa4sv0-wrg7v`). The local Windows update changed the comparison from different to current and retained the installation, job revisions and run IDs. The [Linux SSH check](../app/scripts/scheduler-ssh.mjs) (`plug-sc-ssh-mxwa3e9y-shwov`) verified Up to date and cleanup. Windows SSH checksum parsing has [unit coverage](../app/scheduler/build_test.go). Live Windows SSH verification remains open.

**Late dispatch, 2026-12-20.** [Worker timing tests](../app/scheduler/timing_test.go) reproduced false skips at 5.181 and 8.367 seconds before the fix. Both delays and 90 seconds now produce a single scheduled launch. The live lock test holds the state lock past the old cutoff and checks the recorded start. The worker samples after acquiring the lock. Sleep detection compares elapsed and awake counters on [Windows](https://learn.microsoft.com/en-us/windows/win32/api/realtimeapiset/nf-realtimeapiset-queryunbiasedinterrupttimeprecise) and [Linux](https://man7.org/linux/man-pages/man3/clock_gettime.3.html). Counter tests simulate suspension. The [Linux SSH fixture](../app/scripts/scheduler-ssh.mjs) delayed a temporary worker with a state lock and verified a single scheduled run 8.560 seconds late. Physical sleep and resume remain untested.

**Automatic run times, 2026-12-20.** [Isolated editor checks](../app/scripts/scheduler.mjs) (`plug-scheduler-mxw9cfod-51s2z`) displayed a date 31 days away and updated it to one hour away. The checks expanded five recurring times at 1280 and 680 px, validated automatic expiry and confirmed a nonexistent executable blocked save with an inline error. A separate Windows desktop helper timed out once and succeeded in isolation. The fixture now waits for the script’s output before starting additional controllers.

**Once validation, 2026-12-20.** [Windows](../app/scripts/scheduler.mjs) (`plug-scheduler-mxw8hxnb-78hqo`) checked past and empty input, JSON, automatic expiry, corrected preview and switching to Weekly at 1280 and 680 px. [Go tests](../app/scheduler/scheduler_test.go) cover exact equality, a future instant, rejected create and edit, retained data and elapsed resume. [Linux SSH](../app/scripts/scheduler-ssh.mjs) (`plug-sc-ssh-mxw8hnko-4znbz`) checked rejection after the original job fired, rescheduling and cleanup.

**Per-job logs, 2026-12-20.** [Windows](../app/scripts/scheduler.mjs) (`plug-scheduler-mxw8a0hf-ux42n`) checked two runs in one file after rename, separate output and restart-safe history. [Linux SSH](../app/scripts/scheduler-ssh.mjs) (`plug-sc-ssh-mxw89ist-4pp96`) verified output after worker restart and job rename, with cleanup. [Log tests](../app/scheduler/logs_test.go) cover live reads, paging, isolated replies, quota, active writers and incomplete lines after interruption.

**Name checks, 2026-12-20.** [Windows source and portable](../app/scripts/scheduler.mjs) (`plug-scheduler-mxw6kmvp-d9yvl`, `plug-scheduler-mxw6ks5z-wc6bz`) verified exact Unicode filenames, duplicate feedback, rename and history. [Linux SSH](../app/scripts/scheduler-ssh.mjs) (`plug-sc-ssh-mxw6jd9q-zmjvi`) verified remote rename, history continuity, collision rejection and cleanup. [Store tests](../app/scheduler/names_test.go) cover stale revisions, case-only changes, portable filename rules and recovery after interrupted publication.

**Execution and editor checks, 2026-12-20.** The [Windows fixture](../app/scripts/scheduler.mjs) (`plug-scheduler-mxw67zg2-4jh2u`, portable panel `plug-scheduler-mxw69t0c-76rdh`) exercised direct saves, draft recovery, discard cancellation, conflicts and mode label spacing in the dock and detached window at 1280 and 680 px host widths. A desktop script received literal arguments in its working directory. A separate isolated worker opened a visible uniquely titled Notepad window. Windows denied registration of a disposable S4U task. Repeat with administrator access to test the boot worker. [Go tests](../app/scheduler/desktop_test.go) check mode validation, cancellation, expiry and duplicate claims. The [Linux SSH fixture](../app/scripts/scheduler-ssh.mjs) (`plug-sc-ssh-mxw6a3hp-dszbu`) verified a scheduled script through disconnect, explicit Desktop failure on a TTY-only account and cleanup. The same fixture (`plug-scheduler-mxw6di6o-kthry`) verified the header changed from one job to zero on pause and back to one on resume at both widths.

**Editor checks, 2026-12-20.** [Isolated Windows and portable panels](../app/scripts/scheduler.mjs) (`plug-scheduler-mxw42rbc-wa7ln`, `plug-scheduler-mxw42nlu-3tiql`) covered form creation, Unicode rename under the earlier ID policy, weekly scheduling, validation, Codex-only selection, preview, confirmation position, Escape, re-entry and Span app artwork at 1280 and 680 px. Local browse and cancel used the real host bridge with a simulated OS response in the source run. An isolated worker launched `codex --version` (0.179.0). The [SSH check](../app/scripts/scheduler-ssh.mjs) (`plug-sc-ssh-mxw42qqe-bct28`) selected a remote folder and verified cleanup. The [portable authoring check](../app/scripts/authoring-check.mjs) verified the backdrop instructions in a fresh profile.

**Window checks, 2026-12-20.** The [Scheduler fixture](../app/scripts/scheduler.mjs) checks Install alignment in a 1440 px window and a detached 680 px window without confirming installation. It checks Update alignment at 1280 and 680 px, launcher hide and show, native close and reopening, and moving a draft at Schedule and Review. At both widths it measures the left edge of the Action text against its heading, working directory and Edit button. Test the same lifecycle after window host changes.

**Picker checks, 2026-12-20.** [Windows](../app/scripts/scheduler.mjs) verified script and prompt selection, preview, cancel and reopening at 1280 and 680 px. [Linux SSH](../app/scripts/scheduler-ssh.mjs) selected a nested script and a prompt with spaces, checked the remote draft and verified cleanup. [Controller tests](../app/scheduler/scheduler_test.go) cover installation checks, separate file and folder listings and target-relative file resolution. A delayed stdin close reproduced the controller exiting before the host finished sending a request. The Windows fixture checks that the controller now waits for end of input.

**Verified in isolation, 2026-12-20.** `npm.cmd --prefix app run test:scheduler` and the [portable panel run](../app/scripts/scheduler.mjs) (`plug-scheduler-mxvoajub-a83u7`) covered Search bar entry, JSON creation, form review, a real output file, logs, pause/resume, concurrent edit rejection, removal with history, disabling during execution and re-entry at 1280 and 680 px. [Go tests](../app/scheduler/scheduler_test.go) include invalid definitions, stale identity, duplicate requests, time changes, missed runs, interrupted claims, overlapping runs, timeout, cancellation and bounded output. [Service tests](../app/scheduler/service_test.go) exercise a real worker with simulated registration and rollback. A startup race with a concurrent status probe now has a regression check.

**Remote evidence.** A [Windows peer](../app/scripts/scheduler-peer.mjs) and [Linux SSH host](../app/scripts/scheduler-ssh.mjs) executed jobs while disconnected. The Linux check used separate core identities, verified transferred bytes, rejected boot registration outside the account home and ran the binary under a transient systemd unit. After reconnect, history and output matched a single script effect through restart. The panel opened the remote log. Cleanup stopped the test unit and isolated cores and removed the remote test data. The Linux Go suite ran on that host. [Codex and Claude fixtures](../app/scheduler/harness_test.go) tested literal prompt delivery and final replies, including real isolated Windows core terminals for interactive mode. No authenticated model runs.

**Resource sample.** [Windows load check](../app/scripts/scheduler-load.mjs) `plug-sc-load-mxvnug07-tk0k9` observed 9.0, 10.3 and 15.8 MB working sets at 0, 100 and 1,000 background jobs. Process CPU time did not increase over the two-second idle samples. A one-time command wrote its result 55, 56 and 342 ms after due time. The x64 executables are about 4.4 MB on Windows and 4.1 MB on Linux.

**Expanded Scheduler content (D-361, D-362).** The [panel test](../app/scripts/scheduler.mjs) opens a run among repeated jobs and expands its Run details. It repeats the check for a job and its Definition. At 1280 and 680 px, both levels showed distinct accent lines and fit without horizontal scrolling. Screenshots also showed upcoming runs nested in the editor. All Machines grouped one local and two peer jobs. Collapsing the local group left peer jobs visible. Searching for Paused found both peer jobs and searching by name revealed the collapsed local job and opened it on selection. Repeat after shared button or theme changes.

**Jobs controls (D-359, D-363, D-366).** The [Windows panel test](../app/scripts/scheduler.mjs) exercises ten rows, checks History, Run now, confirmed cancellation, direct Edit with a different job expanded, keyboard switching and list position. Run now kept an expanded job visible through success. Selecting History showed its output, and a second job was started from Jobs. After dismissing cancellation there, the test opened History and confirmed cancellation. At 1280 and 680 px, Cancel run aligned with Running above the log. Cancellation removed the button and left the details open. The [status test](../app/scheduler/scheduler_test.go) checks that a newer skipped run outside the active run's page cannot hide a cancellation target. Repeat the [opt-in SSH test](../app/scripts/scheduler-ssh.mjs) on an authorized Linux peer.

**Log management (D-356, D-357).** The [panel test](../app/scripts/scheduler.mjs) saves different local and peer settings, checks the saved limits from another controller, cancels and confirms cleanup for a removed job and checks output separately from history. The [worker tests](../app/scheduler/retention_test.go) include records beyond the first page, active shared logs and a failed file operation followed by retry. Repeat with a real SSH peer.

**Desktop tracking (D-365).** The [Windows test](../app/scripts/scheduler.mjs) verified live stdout and stderr, duplicate rejection, exit zero, cancellation, cleanup and editor wording at 1280 and 680 px. [Helper tests](../app/scheduler/desktop_test.go) cover the launch deadline, one-time claim, truncation and worker loss. A disposable Windows worker recorded exit 27, timed out a process, reported unknown after helper termination and recovered cancellation after a worker kill and restart. Child processes and temporary tasks were gone in all four cases. Repeat on a signed-in Linux desktop and after Windows sign-out.

**Run context (D-364).** [Process tests](../app/scheduler/scheduler_test.go) checked all triggers through background execution and the desktop helper. [Harness fixtures](../app/scheduler/harness_test.go) checked Codex and Claude Code batch prompts and isolated interactive manual prompts. Two Windows peers updated over SSH with their boot installations, job revisions and next runs intact. Each installed binary ran a disposable manual script that verified all three variables and an unchanged next run. A private reporting wrapper passed seven isolated cases with model and scheduler calls intercepted. Repeat with a live agent and verify the next scheduled report before relying on external effects.

**Agent guide (D-360).** [Guide tests](../app/scheduler/guide_test.go) cover the example, local instructions, stale identities, idempotence and damaged markers. [Replacement tests](../app/scheduler/service_test.go) check that failed updates preserve the previous guide. The [panel test](../app/scripts/scheduler.mjs) exercised cancellation and guide-only repair at 1280 and 680 px and on a second isolated Windows core. A disposable Windows sign-in task installed the guide, restored changed instructions and retained a local note through worker replacement on the session peer. The example ran in a temporary Git checkout and returned the expected file in the log. Repeat over live SSH with [the Linux fixture](../app/scripts/scheduler-ssh.mjs).

**Windows worker updates (D-354).** [Replacement tests](../app/scheduler/service_test.go) forbid a second Windows registration, cover stopped and running workers, denied stop, blocked backup and rollback with subsequent job execution. A disposable Windows session peer installed a sign-in task, replaced its worker with a distinct verified build and retained its installation ID. A scheduled file write and history passed through disconnect and reconnect. Verify a fresh elevated boot registration and non-elevated SSH update across reboot. An older task may grant the account read access only and require a local permission change.

**Windows startup choices (D-353).** The [panel test](../app/scripts/scheduler.mjs) checked default boot, sign-in confirmation and cancellation at wide and narrow sizes with shared controls. [Task tests](../app/scheduler/task_windows_test.go) cover account binding, failed startup, stale requests, update and uninstall. A temporary Go build with the profile pinned to a disposable directory registered a real sign-in task, started, updated, stopped, restarted and uninstalled it. Repeating installation through two isolated Windows cores with the session peer transport verified a job ran while disconnected and history returned after reconnect. Actual SSH policy and a new Windows login remain untested.

**Windows boot retry.** Windows recorded task creation, launch, termination and deletion during a failed install. An older installer left an ID that made Plug try to start the deleted task. Backing up state and clearing only that ID allowed local reinstallation. Both the boot task and worker reported running. The [regression test](../app/scheduler/task_windows_test.go) verifies that rollback clears the ID, preserves history and rejects stale starts. Plug treats a legacy boot installation as absent only after confirming a missing task, no worker or replacement backup and no active installation. Windows now allows 30 seconds for readiness. A disposable Windows session peer with an orphaned ID and a nine-second worker delay passed sign-in installation, replacement, disconnected job execution and uninstall. Repeat delayed startup with an elevated boot installation across reboot.

**Windows installation.** Reproduced `schtasks` XML error (1,40) with the original installer. The [registration test](../app/scheduler/task_windows_test.go) checks the UTF-16LE byte order mark, matching declaration, escaped Unicode paths, trigger, action and cleanup. With the corrected bytes, the non-elevated CLI reached access denial. The local panel controller requested Windows approval and registered a least-privilege S4U boot task. Task Scheduler launched the installed worker and one-time job `install-check-836e15e0` wrote its expected file once and exited zero. Removed the verification job and output. The run remains in history.

**Remaining coverage.** Check Linux persistent registration and verify both platforms after reboot before interactive sign-in. Other unverified paths include service-account credentials, end-to-end interrupted upgrades, interactive recovery across core replacement, forced worker crashes with surviving children, alternate Layout styling and wakeup counts. Compare future runs with these acceptance scenarios.

1. On disposable Windows and Linux SSH hosts with isolated core and no Plug, install twice, schedule a script, disconnect and close Plug. Verify a single expected output file change and matching history after reconnect. Reboot and verify a fresh scheduled result timestamped before first interactive sign-in. Test both missed-run policies across several due times. Fail an upgrade and verify the previous worker executes the next occurrence. Uninstall and check retained files.
2. Create through CLI, edit externally, observe in two clients and race a stale UI save. Exercise malformed input, repair, deletion during a run, duplicate requests, worker crash, clock changes, overlap, timeout, cancellation, log limits and reused Machine names. Confirm actual effects and no duplicate launches.
3. Run command, script, Codex and Claude Code fixtures locally and remotely. Verify literal prompts, nonzero exits, blocked input and final replies. Reopen a real isolated core session after SSH loss. Replace its target and prove stale cancel cannot reach the replacement. Test core outage during an independent job.
4. At 1280 and 680 px exercise installation, editor, history and keyboard navigation. Open Scheduler and Files & Git independently from the Search bar by mouse and keyboard. Disable and re-enable Scheduler and check that only its icon disappears and returns once. Verify the picker, menus and editor controls use shared components and remain themed with other plugins disabled and no Layout control styles. Leave mid-load and return. Disable and reload the plugin during a run. Measure artifact size, idle memory, CPU, wakeups and dispatch delay with 0, 100 and 1,000 jobs before setting resource budgets.

#### Profile authoring

**Plugin authoring audit, 2026-12-20.** The example inherited Expand, used an unstyled Detach button and lost native editor state across portal changes. The [shared controller](../app/bundled-ui/panel-window.js) now supports both [installed examples](../app/authoring/docs/common-patterns.md) and Scheduler. The [portable check](../app/scripts/authoring-check.mjs) (`plug-authoring-mxwel5vs-d2hei`) verified compact toolbars in both examples, refused detach, selection direction, focus and scroll after detach and dock, launcher visibility, restart and automatic refresh on settings changes. The [settings fixture](../app/scripts/plugin-updates.mjs) (`plug-plugin-updates-mxwedjmi-qny03`) verified all five field descriptions and a rejected write. Use the [preflight checklist](../app/authoring/docs/plugin-api.md#before-shipping-a-new-plugin) for new plugins.

**Accepted (D-286).** Open the selected profile in an external harness. Plug provisions AGENTS.md, a CLAUDE.md pointer and three project skills under .agents and .claude. The [profile guide](../app/authoring/docs/authoring.md) maps common needs to optional services, runnable starters, examples, editor schemas and a type-only SDK. Keep installed files replaceable, user mods independent and private history out of the kit. Settings > Plugins opens this folder. Use the selected build's CLI with an explicit home for discovery and repair. No global hooks.

[Provisioning tests](../app/tests/authoring.test.ts) check offline links and type resolution outside the checkout, custom instructions, linked skills, missing files and replacement of unchanged resources. On Windows, the [packaged walkthrough](../app/scripts/authoring-check.mjs) passed in fresh homes on separate cores for portable (mxvbq6nx-x60xs) and the extracted NSIS payload (mxvbr0kh-4kdqm). It checked discovery at 1280 and 680 pixels, the folder request, live greeting edits, the service dashboard, Theme selection, the Layout asset and workspace provider, docked and detached restarts, hidden state and live and offline repair. [Mod surface checks](../app/scripts/mod-surfaces.mjs) cover credentials, reload and tool access including overflow. The walkthrough intercepts the Explorer request. Repeat from a clean Windows install before release and check Explorer and skill discovery in Codex and Claude Code. [Bundle verification](../app/scripts/check-bundled-mods.mjs) includes the root guides, declarations, templates and generated kit. Electron Builder filters declarations from ordinary application files, so copy the complete generated kit via extraResources.

The [kit builder](../app/scripts/build-authoring.mjs) records every resource and its digest in out/authoring/manifest.json in the application. [Provisioning](../app/src/main/authoring.ts) records the corresponding profile paths, version, SDK fingerprint, CLI, installed source and conflicts in .plug/manifest.json. These are the offline paths relative to the selected profile.

| Source under app/ | Profile destination | How to find or use it |
| --- | --- | --- |
| authoring/*.md.in and authoring/skills/ | AGENTS.md, CLAUDE.md, .agents/skills/, .claude/skills/ and .plug/skills/ | Open the profile as a project. The three skills also work as plain Markdown. |
| authoring/docs/, MODDING.md, AUTOMATION.md and skills/ | .plug/docs/, .plug/MODDING.md, .plug/AUTOMATION.md and .plug/skills/ | Follow the profile instructions to quick starts, API guides, testing and recovery. Resolve links within the kit. |
| packages/plug-sdk/src/index.ts and pinned React, React DOM and csstype declarations and licenses | .plug/sdk/index.d.ts, types/ and tsconfig.json under .plug/sdk/ | Use the SDK entry in mod guide and extend the local config for optional TypeScript checks. |
| packages/mod-template/ and authoring/templates/ | .plug/templates/plugin/, layout/ and theme/ under .plug/templates/ | Copy the selected starter and its relative dependencies to the corresponding watched folder. |
| authoring/schemas/, src/shared/automation.ts and automation-parity.json | .plug/schemas/ | Use the Theme, manifest, command and settings schemas for editors and the generated method contracts for automation. |
| authoring/examples/, bundled-ui/ and packages/default-bundle/ | .plug/examples/, .plug/bundled-ui/ and .plug/references/ | Run the service or restorable panel. Follow common patterns for local source excerpts and the manifest's bundled path for full installed examples. |

Three author reviews exposed the need to pin the target profile, distinguish pane focus from revealing a detached tool, and accept null command inputs. The [Plugin update APIs](#plugin-updates-and-cancellation) address the four remaining requests.

#### Plugin updates and cancellation

Windows [mod surfaces](../app/scripts/mod-surfaces.mjs) mxviekqv-z9ecp verified cancellation during a pending read and completion, successful streaming, and child removal on plugin reload. The plugin still receives both rejections. Electron logged no process or credit handler errors.

The [host request check](../app/scripts/plugin-updates.mjs) reproduced Electron handler errors on cancellation and timeout. Dev run mxvjhuuh-j6gny and portable run mxvjk7pj-u0lhs verified that callers still receive those errors, sibling requests complete and Electron no longer reports handler failures.

**Accepted (D-291).** Plugins can cancel a single HTTP request with an AbortSignal and set a positive integer timeout in milliseconds. Keep the 60-second default. Cover connect and body reads. Retirement cancels outstanding work. A cancelled request must leave sibling requests usable.

- ctx.onSettingsChange reports changed stored keys for this Plugin after an accepted write from Settings or code. Ignore unrelated and unchanged values. Read the current values with getSetting.
- ctx.terminal.onOutput follows one address. Coalesce notifications after successful writes, identify the surface and leave text access to terminal.read. Avoid extra attachments, polling, raw data copies and synchronous Plugin work on the terminal write path.
- ctx.views.refreshItems asks subscribed Layouts to read workspace.right items again. Batch repeated calls in one turn. Preserve selection and mounted state by item ID, release removed items and ignore obsolete generations.
- Subscriptions return an idempotent unsubscribe function. Stop queued callbacks on unsubscribe or retirement and isolate callback failures. Ship types, offline guidance and runnable examples in the profile kit.

The [Plugin walkthrough](../app/scripts/plugin-updates.mjs) passed against Windows portable (mxvcjlhe-s21ut) and the extracted NSIS payload (mxvckdts-y0zxs). A loopback HTTP server observed disconnects after cancellation, timeout and reload. Pre-aborted requests never reached it. The Settings checkbox and Plugin writes notified scoped observers despite a failing listener. Reordered and renamed tools retained an open draft at 1280 and 680 pixels, then disappeared on removal. A separate core supplied real output to the compiled profile TypeScript example across observer reload. A new shell can have blank rows below the prompt, so the summary trims trailing blanks before taking ten lines.

[Profile checks](../app/scripts/authoring-check.mjs) verified the dashboard removes the old account's report and publishes a refreshed one in both builds. [Host tests](../app/tests/plugin-host.test.ts) cover invalid timeouts and stalled headers and bodies. Repeat both walkthroughs with the installed executable on the next clean Windows install.

#### Data recovery and plugin storage

[Legacy data scan regression](../app/tests/mod-surface.test.ts) reproduced packaged startup failure mxuh0czl-vogpl. A missing data directory means no legacy hints. Other scan errors appear in diagnostics while valid plugins remain available. The next write recreates missing directories. Explicit recovery still requires verified files. [Workspace providers and overlay focus targets](../app/MODDING.md) are shared between initial presentation and explicit keyboard focus.

Plugins can keep caches separate from edits with named storage entries, skip isolated network checks and reject HTTP redirects. Restart tests preserve the default data and separate entries across owners.

#### Host reads and plugin lifecycle

Plugins can read the active app home and [optional text files](../app/MODDING.md) without treating missing files as failures. Empty files stay distinct from absent files. Host tests cover missing files and directory errors. Plugin lifecycle and boundary run mxucfbjj-o7hsj passed. The static provider registry supplies offline integration method descriptions. Only the enabled Harness Support provider runs the Codex configuration helper (10).

#### Layout slots and external links

The default Layout offers [plugin.info navigation](../app/MODDING.md) through an optional dismissal callback. Session Restoration keeps its text when this callback is absent. [External plugin links](../app/MODDING.md#external-plugins) are profile-local. The loader tests cover restart, invalid records, source identity changes, duplicate IDs and path confinement.

[Broker tests](reviews/2026-12-19-delivery.md) passed.

The focused control handles Escape first. Plug dismisses the overlay only on an unhandled Escape outside text composition, native dialogs and automatic popovers. In the [plugin fixture](../app/scripts/mod-surfaces.mjs) a composing editor kept its draft, the plugin consumed its own Escape, suggestions closed without dismissing the editor and a nested modal returned focus to it. A final Escape closed the overlay with the original terminal intact. Portable run mxv60qpa-oc8k9 passed. Cua Driver checked click and focus on an isolated Windows desktop (mxv5sxnt-4a52u). Electron sent the keys.

In the [worktree chooser](../app/scripts/sidebar-notifications.mjs), Enter previewed the checkout and focus returned to Create. While Git was busy the dialog held focus and ignored Escape. After dismissal and reopening, releasing a held Git result left the current Space and new chooser intact. Keyboard selection still worked at 650 px (mxv60qpu-poomh). Both scripts accept the portable executable path as their first argument.

#### Native migration and packaging

Use the [external migration skill](../app/skills/import-herdr-mod/SKILL.md) for editable native ports. The bundled importer is retired. The original port (D-212, D-213) ships as the [Files & Git plugin](../app/packages/default-bundle/mods/files-git/). See [activation and migration](#files--git-panel-commands-and-settings) for current defaults (D-238). The active profile was re-keyed locally. Old view preferences migrate on activation. The earlier override removal passed in mxu2b3q1-qdzsm.

#### Reviewing agent work in Files & Git

**Accepted (D-312).** Retire saved diff review notes and their sharing dialog. Existing profile data stays on disk. Files & Git skips the retired key when importing preferences.

**Accepted (D-306).** Keep the previous and next file controls in place across filename lengths, loading and list boundaries. Disable unavailable directions. When a file opens from outside the list, expand the necessary groups and folders, move the tree cursor and scroll the row into view. Preserve manual scrolling during background refreshes. [Isolated navigation checks](../app/scripts/files-git.mjs) cover detached Source Control and expanded Explorer.

**Accepted (D-244).** Keep Explorer, Source Control and Markdown in their existing locations. Prioritize reading, reviewing and directing changes. Keep manual editing, save, undo, multicursor, formatting on request, partial staging, branch operations, SSH, cached drafts and detached windows. Avoid permanent extra panels and redundant implementations.

| Milestone | User-visible result and acceptance check |
| --- | --- |
| 1. Reading | Use Monaco sticky scroll, subtle guides, bracket colors, symbol breadcrumbs and an on-demand outline. Navigate Markdown headings. Mark working changes in the gutter. Keep the minimap, automatic suggestions, parameter popups and automatic formatting off. Reduce refactoring and editing clutter in menus and toolbars. Retain useful diagnostics without unsupported project warnings. Check narrow and wide layouts. |
| 2. Feedback | Copy a file or selection reference and copy selected code with its location. Insert these into the active terminal without submitting. Check exact ranges, cancellation, stale targets and absence of automatic submission. |
| 3. Review | Reflect external changes while retaining position and protecting unsaved drafts. Move between changes across files, ignore whitespace on demand, collapse unchanged regions and track reviewed files and progress per changeset. Invalidate stale marks. Check file rewrites, revisions, boundaries, staging and conflicts. |
| 4. History | Show file-specific history, on-demand blame and checkpoint comparisons. Offer base, current and incoming views for unresolved text conflicts. Keep history and comparison inspection read-only. Check a real repository and stale or missing versions. |
| 5. Discovery | Support case, whole-word and regex searches and path filters. Find workspace symbols, definitions and references beyond immediate imports. Retrace file visits. Keep the index scoped to the active workspace and bound background work. Verify local and SSH results, stale queries and re-entry. |

**Verification and bounds.** Repeat with `npm.cmd --prefix app run test:files-git` and the separate SSH check below. The [reading fixture](../app/scripts/files-git-reading.mjs) uses a disposable Git repository, core and raw terminal.

1. Reading passed at 1280 and 680 px (mxuybbft-j9egi). Scrolling kept the enclosing function visible. The command picker offered line blame and heading selection scrolled Markdown preview. The [exploration fixture](../app/scripts/files-git-explore.mjs) checks the outline and gutter. The JS and TS worker suppresses missing-module diagnostics because the bounded index cannot establish package availability.
2. Feedback passed with a real terminal receiving lines 52-53 without Enter. Packaged review mxvl25xx-hd2ql verified that legacy notes remain stored, the deleted-file diff exposes no note action at 1280 and 680 px, and conflict review still works. Reading mxvl1qv0-2jhlk and Markdown mxvl1qv1-518qx passed. Source and diff context menus share reference and selection actions. Plug checks the destination terminal and core again before writing. Bracketed paste preserves line breaks. Other terminals receive literal `\n` and expanded tabs. Above 128 KiB use Copy. Unit checks cover a replaced destination and control characters.
3. Review passed after external writes with the same editor, scroll and selection. Next and previous file kept progress. Ignore spaces changed a whitespace-only Monaco diff from one change to zero and back without changing Git. Session marks belong to a group and revision pair. Working files are checked together for metadata changes on refresh and the loaded diff includes conflict versions in its content check. Rewriting both the open file and a previously marked file while another was open cleared their marks.
4. History passed with a scoped Git log, return to all files and line blame. In Compare, Set checkpoint records saved files including non-ignored untracked files. Since compares against that snapshot. A temporary index and an unreferenced Git commit leave HEAD, branches, staging and stashes alone. The handle lasts for the session. Git can retain the objects until garbage collection. Replacing a checkpoint while comparing refreshed the baseline. Resolve conflicts before capture. [Review checks](../app/scripts/files-git-review.mjs) cover comparing both sides against the base.
5. Discovery passed for an externally renamed symbol with the picker open, references from another file, extended regex, whole word, case and include/exclude patterns. Git searches saved files. Back and forward retraced ordinary file visits and definition jumps within a view (50 entries). The SSH check (mxuya2t4-ql48u) exercised symbols in a closed file, text search and navigation.

#### Shared bundled UI and Files & Git

**File and harness icons (D-349).** Follow the [project guidelines](../AGENTS.md) and [bundled UI style guide](experience.md#bundled-ui-style-guide). Use the [shared icon library](../app/bundled-ui/icons.js) for harness marks and Files & Git file rows. Match filenames before extensions, preserve folder icons and use a generic document for unknown files. The [isolated Electron check](../app/scripts/files-git.mjs) decoded TypeScript icons at 1280 and 680 px and after detaching, plus JavaScript and JSON in Explorer. Repeat these checks when changing asset delivery.

**Panel controls (D-326, D-327).** Follow the [side dock recommendation](experience.md#bundled-ui-style-guide). The default Layout, Files & Git and Scheduler use [shared controls](../app/bundled-ui/panel-icons.js). Both plugin fixtures run the [same rendered toolbar assertions](../app/scripts/check-panel-toolbar.mjs) for row height, spacing, padding, button dimensions, transparent resting colors, accessible names and Close styling. The [bundled UI check](../app/scripts/bundled-ui.mjs) exercises Expand, Restore, Detach and Dock in Files & Git. The [Scheduler check](../app/scripts/scheduler.mjs) verifies Detach and Dock with no Expand control. Repeat at wide and narrow widths when changing panel controls.

**Accepted (D-307).** Monaco source and diff views show the themed panel through the editor and line-number gutter. Span app artwork shows through the panel, including in detached windows when enabled. Keep sticky lines and popups readable over code, retain selection and diff highlights and hide any terminal covered by an expanded panel.

**Accepted (D-303, D-305).** The main app, Explorer and Source Control render the same [ResizableSidebar component](../app/bundled-ui/resize.js) with their own contents and saved widths. Show the rail below 120 px during a drag. On release or toggle, ease the width over 180 ms unless reduced motion is enabled. Use a 44 px rail and a 190–460 px expanded range, limited by the available width after reserving 96 px for the editor. Drag back out to set a new width or use the chevron to restore the saved expanded width. Keep the list and editor mounted.

**Accepted (D-299, D-300).** Use the [shared controls](../app/MODDING.md#shared-bundled-ui) for directory actions, menus, segmented choices and virtual pickers. Keep Add visible beside the scrolling directory strip. Arrow keys, Home and End move focus. Enter or Space selects a directory. Right-click or Shift+F10 opens Close directory with the usual protections for open panes, pins, drafts and the last folder.

**Accepted (D-296).** Detached captions accept outside clicks while menus are open. Native popovers and menus with `role="menu"` inherit this behavior. Custom popups can mark their mounted dismissal surface with `data-plug-outside-dismiss` and listen for outside presses on their own document. The plugin owns its menu state.

**Accepted (D-248).** A user who moves from Spaces or Settings into Files & Git should recognize the controls and know how to operate them. A mod author should be able to reuse a good Files & Git picker without installing Files & Git or rebuilding its keyboard handling. Preserve the existing workflows, compact layout, shortcuts, saved choices, drafts and review tools. Apply the [bundled UI style guide](experience.md#bundled-ui-style-guide) in the dock, expanded view and detached windows.

**Verified in isolated Electron.** The [authoring library](../app/MODDING.md#shared-bundled-ui) produces separate local modules for the default and Terminals Layouts, Files & Git, Jira and Session Restoration. Harness Support has no standalone controls to bundle. The [cross-plugin check](../app/scripts/bundled-ui.mjs) compares field height, padding, radius, typography, foreground, background and border, with 1280 and 680 px screenshots of Settings, Jira, docked and detached tables in light, dark and custom colors. It exercises focus, Escape, keyboard selection, primary hover and disabled actions, expansion, detached column dragging, hue preview, short hex and RGB, and a Git alert with only ANSI changed. Jira remains editable with its draft intact through Files & Git reload and disable in a Layout without default CSS. Portable run mxv611wt-k12l3 also verified that the Terminals palette left Down, Enter and Escape to the input method during composition. Run with the portable executable path as the first argument to repeat against packaged assets.

[Files & Git](../app/scripts/files-git.mjs) exercised keyboard staging, split resize by keyboard and pointer, panel focus, review detachment, draft retention, reload and restart. The [review suite](../app/scripts/files-git-review.mjs) checked selection and scroll across diff hue changes and [Markdown](../app/scripts/files-git-notes.mjs) checked live code, diagram background, text and line colors, sanitization and repeated detachment. Source kept its draft, selection, scroll and undo across custom hue and theme changes. The [media suite](../app/scripts/files-git-media.mjs) exercised column resizing and image controls at both widths. Toolbars keep a compact 26 px action to leave room for content. Git rows keep their status letters and grouped search. Diagrams retain categorical marks and images retain their pixels. The [boundary check](../app/tests/package-boundary.test.ts) includes shared source and generated consumer modules.

**Bundled UI rule (D-218, D-219, D-248, D-251).** All new and changed bundled Layouts and Plugins use the [shared library](../app/bundled-ui/) for equivalent controls, states and interactions. Check both Layouts and the bundled plugins before adding a control. When a feature has the better implementation, extract it and migrate equivalent callers together. Keep genuinely specialized behavior local and explain the difference in review. Themes supply semantic tokens. Bundle only the controls and scoped styles each consumer uses into its own package using the [package contract](../app/MODDING.md#package-dependencies). Use host React and the owning document for focus, popups and styles. Keep Layout CSS selectors, another mod's files and private state out of the runtime dependencies. Keep product controls out of the kernel. An independent Layout or user mod can opt into the same source without adopting the default Layout.

| Responsibility | What to reuse | What stays local |
| --- | --- | --- |
| Host and Layout | Consume live theme, typography, native color scheme, tooltips, scrollbars, panel placement, window controls, commands and settings registration through existing APIs. | Layout owns placement and surrounding chrome. The plugin supplies contributions, settings schema and actions. |
| Common controls | Share buttons, icon actions, fields, choices, settings rows, menus, dialogs and split handles. Own spacing, accessible names, focus, keyboard activation, disabled and pending states in each control. | Callers provide labels, values, validation, commands and contextual shortcuts. |
| Controls from Files & Git | Extract searchable pickers, virtual lists and trees, breadcrumbs and compact toolbars where another view needs the behavior. Preserve list position, keyboard navigation, loading, empty and error states. | Callers provide stable row IDs, data, icons, matching rules and async cancellation. Git refs, repository paths, SSH access and vaults stay in their feature. |
| Specialized content | Give editors, diffs, Markdown, tables and media the same themed frame, actions and focus behavior. Isolate any reusable viewer behind an optional import. | Keep Monaco, syntax grammars, diagram rendering, Git operations and draft ownership out of the common controls. Preserve document colors, image pixels and recognizable file icons. |

Development and portable runs (mxv23fte-ljlqv and mxv257mm-rdwh6) checked Settings and information panels without Layout CSS, ignored secondary pointers, cancelled sidebar drags on blur and pointer cancellation, switched Layout mid-drag and created a tab in Terminals with Down and Enter. [Settings search](../app/scripts/settings-check.mjs) and [Open worktree](../app/scripts/sidebar-notifications.mjs) use the same picker as the palette. [Sidebar resize](../app/scripts/sidebar-drag.mjs) passed pointer and keyboard collapse, expansion and width adjustment. Derived Layouts copy their full module directory and rewrite every local import. The default Layout owns search ranking, live pane titles, split weights and terminal geometry. The Terminals Layout retains its compact tab strip and footer. The [starter plugin](../app/packages/mod-template/main.js) supplies its own themed panel.

**Alignment checks**

| Original finding before alignment | Regression check |
| --- | --- |
| Table filter and image actions use Layout classes. Panel settings and toolbar actions have local styles. | The same field or action has matching dimensions, focus, hover, pressed, selected, disabled and error behavior with or without Layout CSS. Escape closes the innermost popup and restores its trigger. Preserve local editor keys and panel tooltip preferences. |
| Git alerts and destructive actions use terminal ANSI colors. Some hover fills append hex digits. The added-line marker requests an undefined `--plug-success`. | Use `danger`, `warning`, `done` and `accent` by meaning. Keep status letters and icons. Derive translucent fills with valid CSS for every supported color format. Changing only the terminal ANSI palette must leave UI alerts unchanged. |
| Split handles use the border color. Some popups use fixed black shadows. | Use the shared resize and resize-hover colors, a thin visible line with a larger hit area, and theme shadow and scrim values. Check dragging, keyboard resize and focus. |
| Source accepts only six-digit hex. Diff passes raw colors to the same Monaco theme. Both map few editor colors. | Normalize supported theme colors consistently. Map editor and gutter backgrounds, text, selection, focus, Find matches, widgets, diagnostics and diff markers. Keep syntax readable. Change theme or hue with an unsaved edit and an open diff without resetting selection, undo or scroll. |
| Markdown chooses syntax mode from one foreground channel. Mermaid has a white backdrop. | Follow the host color scheme when supplied and derive a readable fallback from the surface. Update code, diagram text, lines and background together. Preserve preview position and diagram sanitization. |

**Regression checks for bundled controls**

1. Use the same field in the Files & Git table filter and Jira settings. Use the same button component for image toolbar actions and Jira form actions, retaining icon and text variants. Compare against Plug Settings. Check the shared searchable picker in Files & Git and the Layout font picker. Retain feature-specific search and selection. Document each extracted control's inputs, events, focus behavior and example usage in the authoring guide.
2. For each control change, exercise mouse and keyboard use, cancellation, stale async results, hide and reopen, detach and return. Check draft, focus, selection and scroll retention. Record any deliberate visual difference and the user need it serves here.
3. Compare computed styles and screenshots at 1280 and 680 px in light, dark and a custom theme with distinct ANSI and UI colors, short hex and RGB values. Change theme and hue live with both windows open. Cover the alignment checks above in isolated Electron and add regression tests for each failure.
4. Build and load the consumers independently. Disable and reload Files & Git while using the second consumer. Verify it still works, with no leaked handlers or styles, missing chunks or editor downloads. Check a Layout without default styles, run package boundaries and unit tests, and repeat against packaged assets. Mark alignment verified only with evidence for both consumers.

#### Files & Git refresh

**Accepted (D-304).** Explorer names the active directory above the tree. Refresh rereads it and expanded folders. Collapse All clears nested expansion and returns to the top without closing the editor. The search icon opens Go to File. Right-click the root for file actions.

**Accepted (D-260).** Keep Explorer and Source Control current while visible. Locally watch working files, the Git index, HEAD and refs, including linked worktrees. Group bursts, check for missed changes every minute and fall back to periodic scans if watching fails. Remote reads use the existing peer connection. Poll every 2.5 seconds while an agent in the Space is working and every 15 seconds by default when idle. Preserve saved `refreshSeconds` values as the remote idle interval. Use no remote watcher or additional remote dependencies.

Windows reports a change on the .git directory when Git briefly creates index.lock. Ignoring that directory timestamp stops recurring refreshes while retaining index and ref changes. The [media check](../app/scripts/files-git-media.mjs) opened Source Control from Explorer before its first visible refresh and displayed both index and working images (mxv9djh2-1wshk).

Refresh immediately when an agent finishes, the panel reopens or its window regains focus. Stop background refresh while hidden. Keep changes arriving during a scan pending, protect drafts and release local watches on hide, directory change and unload.

**Verified locally and with a connected peer.** [Refresh tests](../app/tests/files-git-refresh.test.ts) cover linked worktree files, index, HEAD and shared refs, the 60-second safety check, eight-second fallback, hidden and inactive windows, concurrent agents and saved intervals. [Windows Electron](../app/scripts/files-git.mjs) mxv60h6m-cb0xt observed external create, stage, unstage and delete with the remote setting at 30 seconds, and preserved that setting across restart. A refresh during [detached Markdown navigation](../app/scripts/files-git-notes.mjs) cancelled the link request. Keeping it alive when the source and text are unchanged passed repeated detach and return in mxv62fe2-7e6by.

[Two isolated cores](../app/scripts/files-git-peer.mjs) mxv60h6i-gxz0h showed new files during a Codex-style working report and on completion, retained drafts across reconnect and rejected a replaced peer. The interval includes transport time. Scans run one at a time and the result appears after the read completes. No authorized SSH target was configured. Repeat the working and completion check on a disposable SSH machine to measure network latency.

#### Files & Git panel commands and settings

**Accepted (D-245).** Use the active theme's `chrome` color for the Files & Git panel, matching Spaces. Idle toolbar controls let the underlying surface show through. In isolated Electron, `node app/scripts/files-git.mjs` compared computed backgrounds with Source Control open at 1280 px in light mode and 680 px in dark mode (mxuykk6n-ssrft).

**Accepted (D-238).** One bundled plugin owns the file browser, editor, Markdown, Source Control, Space and pane Git reports, worktree menu and automation. Enable it by default. Settings > Plugins > Files & Git groups the controls and shares saved values with the panel. Keep existing Files & Git choices and copy missing settings from the old Git plugin and panel storage. A previously disabled Git provider starts with its reports and worktrees off. Leave the old values available for rollback.

Isolated Electron checks covered the native settings at 1280 and 680 px and switching off worktrees independently (mxuv617o-7ehjw), reports on two cores (mxuv1f16-kcczd), local and peer worktree creation (mxuv618d-8knr8), panel and native refresh interval changes and restart (mxuvdn9z-zqgww). Unit tests cover migration and precedence.

**Accepted (D-235, D-236).** Support detaching the entire Files & Git panel using Plug's [child windows](architecture.md#windows). Add only these seven commands to Plug's command palette under the **Files & Git** prefix. Keep the existing HTML preview commands.

| Command | Expected result |
| --- | --- |
| Toggle Files & Git | Show the hidden panel or hide the visible panel. |
| Focus Files & Git | Reveal the panel if needed and move keyboard focus to it. |
| Toggle Expanded View | Expand the docked panel or restore its previous size. |
| Detach Window | Move the panel into a separate native window. |
| Dock Window | Return the detached panel to the main window. |
| Open Settings | Show the same Files & Git settings available from the gear. |
| Refresh | Refresh the current Files & Git view. |

**Accepted (D-236).** Follow Plug's [bundled UI style guide](experience.md#bundled-ui-style-guide) in the settings panel. Match Plug Settings typography, spacing, labels, hints and controls. Inherit the active theme for surfaces, text, borders, selection, hover and keyboard focus. Apply theme changes while settings are open in either window. Keep the existing choices, defaults and saved values. Keep the Markdown cards folder scoped to its machine and directory management scoped to its Space.

**Bundled layout.** Use compact labeled rows with dropdowns for remote idle refresh and file and folder limits. Show units with the values. Use a two-way choice for the default diff (Hunks or Full file). Group the cards folder path with Choose or Change and Clear. Give long paths room to wrap. Stack labels above controls in narrow panels.

Construct Markdown stylesheets in the document that owns each preview. Chromium rejects sharing constructed stylesheets between windows. Electron run mxuvgtxa-8ryu6 exercised two detach cycles with diagrams, styled headings, linked notes, Back, dock and native close, followed by search and theme changes.

**Accepted (D-239).** The default Layout retains one mounted session after first open. Hiding the dock keeps its dimensions, excludes it from interaction and suspends visibility-dependent polling. Disable or reload releases it. Existing checks for a replaced machine still invalidate stale content.

Electron run mxuvhgf4-11yjv hid and reopened the sidebar tool with a 4,800 px Source Control scroll offset. The same rows filled the viewport with no gap. The same Monaco editor and dirty text survived a second toggle, followed by undo, redo, save, disable and reload. Collapsing the hidden viewport to zero had caused the virtual list to render its first rows at the retained scroll offset.

**Accepted (D-255).** Open native directory pickers over the Files & Git window that launched them. After confirmation or cancellation, return focus there. Keep the [history for each control](#directory-picker-lifetime) across window changes. If the owner disappears, discard the request and leave history intact.

Windows run `mxv4m6au-5ebqy` used Cua Driver with the real Select Folder dialog. Cancel on the directory path and Add directory, then confirmation in Markdown settings, all returned focus to the detached child. The main window never gained focus during these actions. [Files & Git checks](../app/scripts/files-git.mjs) also verified the native owner passed to the dialog in both modes. [Host tests](../app/tests/plugin-host.test.ts) cover stale windows and late responses.

**Accepted (D-242, D-253).** The launcher and palette Toggle hide and show the same detached window. Focus reveals it. Close hides the dock or closes the child while retaining the session. Only Dock and Detach change the preferred mode. Reopen in that mode on demand, including after restarting Plug. Keep unsaved drafts in the running session only.

**Accepted (D-279).** Restore Files & Git on startup when the user left it open. Reopen it in the dock or in its own window according to the saved mode. Start closed when the user hid or closed it, or when older saved data has no visibility field. A failed pop-out leaves a usable dock and retains the preferred mode for the next open.

**Accepted (D-328).** Back to Changes and Escape from a working diff remember the list for that tab, machine and directory. Hiding or restarting with the diff still open preserves the file selection. The [placement test](../app/scripts/files-git-placement.mjs) reproduced the stale diff on restart and passed after clearing the saved file and group on Back (mxw55x4d-ow8hm, including Escape and hide/reopen).

The Layout saves dock width. Files & Git uses [keyed plugin storage](../app/MODDING.md#restoring-view-state-across-restarts) for visibility, mode, normal window dimensions and file list widths. Plugins can declare a `workspace.right` startup request through `restoreOnStartup`. The default Layout considers the first request before a tool has been chosen. The first detached Files & Git window requests 1280 × 900. Limit opening dimensions to the available screen without overwriting a larger preference. Record divider changes only on user input. Read the saved width once per split mount so a rerender during a drag cannot reset the starting size. The editor check moves the pointer onto the separator after keyboard resizing before dragging it.

The [placement check](../app/scripts/files-git-placement.mjs) mxva46p6-etuta closed Plug through the main window and waited for Electron's quit event before each restart. The same repository file appeared automatically in the restored 496 px dock and 812 × 584 window, with captures at 1280 and 680 px. A hidden window, a closed window, a hidden dock and an older profile stayed closed on startup. A disabled plugin kept its saved placement and launched no view. Maximizing preserved the normal size. A refused pop-out left the dock usable and the next launch retried. The fixture reaps an offscreen process if it lingers after quit. [Editor checks](../app/scripts/files-git.mjs) retained window identity and unsaved text on toggle, reopened the draft detached after title-bar Close and restored the resized Explorer list in the child and after restart. The [Markdown check](../app/scripts/files-git-notes.mjs) reopened the same preview after native close. Each child needs a unique Monaco window ID so pending frames in a closed window cannot stall the next editor.

Isolated Electron run `mxutgdrq-tsv3f` exercised all seven commands from the palette, focus from closed, a detached Git diff, refresh with a dirty buffer, typing and undo in a second child, toolbar docking, native close, disable and restart. Settings opened from the gear and palette. Checked light and dark at 1280 and 680 px, live child theme changes, a long folder path, cancellation and persistence of the folder and refresh interval. The picker test substituted the native dialog response. Repeat with `npm run test:files-git`.

#### Files & Git search and editor

**Accepted (D-234).** Ctrl+F and the Find button use Monaco in source editors, including split Markdown. Keep one search across both sides of a Git diff. The shared bar also searches rendered Markdown, tables and fallback text. Enter advances, Shift+Enter goes back and Escape closes Find.

Isolated Electron checks in `npm run test:files-git` type queries character by character. The review and source checks repeat Ctrl+F after Escape without a click. Source runs at 1280 and 680 px showed Monaco highlighting. Markdown found embedded text, the table revealed a virtual row, a diff wrapped in both directions and the mixed-ending textarea kept focus when matches disappeared.

**Code exploration (D-243).** In source editors use Ctrl+G for a line, Ctrl+Shift+O for document symbols, F12 for a definition, Shift+F12 for references and the editor context menu for Peek. Availability follows the active Monaco language provider. Alt+Left and Alt+Right retrace cross-file definition jumps while the editor has focus. Ctrl+Shift+F or Text in Go to File searches saved Git working tree files, including non-ignored untracked files. Show the first 100 matching lines and open the selected match at its line and column. Ctrl+F stays local to the current document.

Workspace symbol search and JS/TS navigation share a snapshot of up to 256 saved JS/TS files (1.5 MiB total) from the first 30,000 repository paths, skipping node_modules, generated and dist. A new search or editor mount refreshes the snapshot after a file revision change. On mount the worker also resolves up to 20 direct relative imports outside the snapshot (384 KiB total) and prefers open drafts for navigation. Node reads regular files on the workspace machine, skipping links and files over 128 KiB. Reopen the editor to refresh its dependencies. Package resolution, tsconfig aliases, exhaustive project references and external language servers are outside this scope.

Isolated Electron run mxuxbw4y-idfs4 exercised an imported TS definition with spaces in its path, return to the caller, symbols, line navigation, references, the menu and repository search at 1280 and 680 px. SSH run mxuxdkvl-665mk verified Git text search, a JS definition, back and forward on a separate Linux machine. Repeat with `node scripts/files-git-explore.mjs` and `npm run test:files-git:ssh` from app.

Dev and build package Monaco locally. Run npm run test:files-git from app. Windows run mxu2m4nu-koa2y verified deferred loading, Search, Explorer, draft and undo across file switches, redo, Unicode BOM/CRLF save, read-only mixed endings, Find, sandboxed HTML preview and restart.

#### Source Control performance

D-214 Source Control now renders fixed-height rows on scroll and resize. With 352 unpushed files, Windows run mxu2smgd-nc57e reproduced a 221 px gap and scroll drift. Run mxu2x4p6-168dq showed zero gap at 1280 and 680 px and after a 4800 px jump, 46 initial children instead of 361, and passed final row, collapse, stage/unstage, diff and History checks. Independent Git reads overlap while status still follows the index fingerprint.

#### Layout port and editor checks

Disposable Terminals Layout port mxu2xwy1-1vj2w used native bar and pane plugins and a graphite theme. Verified Space and Tab switching, menus, splits, focus, zoom, close, disable and re-enable, refresh and restart at 1280 and 680 px. Native controls differ visually from GPUI. At 92d87e5 packaged Paper Light run mxu3ju0r-4otnd passed Monaco draft retention across Spaces, file switching, undo, redo, save, Find, HTML preview and restart.

Inspected 1280 and 680 px in mxu3j7ac-xgncz.

#### Bundled view engines

D-215 verified the eight [Files & Git milestones](files-git.md#migration-and-acceptance-plan) in portable Windows Plug. React replaces the desktop UI runtime. Build and dev package libraries locally and check lazy view imports. Run npm run test:files-git after build. In mxu3xgy5-1yw4e, TanStack Virtual mounted 45 children initially and left zero gap at 1280 and 680 px and after a 4800 px scroll.

Monaco passed folding, multicursor edits, suggestions, JS/TS/JSON diagnostics, save, undo, Find, binary and oversized guards. Fuse, keyboard traversal, panel resizing, both themes, terminal input during loading, missing artwork, disable, reload and restart passed.

#### Performance comparisons

Compared with the isolated d54cc80 rollback mxu3s03g-lufle, startup including core was 569 vs 2522 ms, Source 234 vs 241 ms, first review 290 vs 126 ms, first editor 367 vs 625 ms, four keys 130 vs 128 ms and mean warm switch 345 vs 340 ms. Renderer heap after eight switches was 22 vs 17 MiB. These are single runs.

#### Selected changes and previews

[Git review](../app/scripts/files-git-review.mjs) mxumtvc7-rxjni verified selected lines and whole hunks for untracked regular text files. Inspected the controls at 1280 and 680 px and clicked Stage Lines at 680 px. Git supplies a no-index patch and applies the selected content to the index. A quoted path with a space, CRLF working bytes, LF attributes and a missing final newline passed. A newly ignored path or changed patch stopped staging. Keep whole-file staging for undecodable input. Portable Windows run mxumvfz2-ja8uj repeated the selection and draft checks. Portable branch run mxumv49j-7slhz repeated the destination checks below.

Run mxuk1s8y-nn6jd verified selected lines and hunks for staged additions and working tree deletions of regular files. Removing the final line drops the index entry and leaves the working tree untouched. Partial unstaging preserved executable mode and a newer draft. The narrow UI test staged only the first deleted line.

Git mxu3vujh-yt7q1 verified Monaco and jsdiff, partial staging, byte preservation, conflicts and disk comparison. Notes mxu3wyxa-fj2z4 verified unified, Shiki, Mermaid, KaTeX, Obsidian and split preview. Media mxu3vuk6-rp29c verified sandboxed Chromium, DOMPurify, Panzoom, Papa Parse and TanStack Table. Actions mxu3wg0u-jo7ql verified create, rename, delete and permission failures.

Two Windows cores in mxu3w9c0-hsimy retained independent drafts and selections through disconnect and delayed reads.

#### Loading and failure isolation

The loader retries a failed entry fetch once. Windows mxu51wes-hlcto forced a connection reset, saw exactly two requests and loaded the plugin. A thrown module error ran once. The [broker fixture](../app/scripts/plugin-host.mjs) preserved the terminal when switching to a Layout without the overlay slot, restored the panel on return and removed it on unload.

#### HTML rendering in Files & Git

**Accepted (D-313).** Make rendered HTML available for a selected HTML file in Explorer, Source Control and Markdown. Keep a path to future selection and annotation integrations. Annotations, storage, sharing and agent handoff are outside the initial scope.

**Implementation.** [Files & Git](../app/packages/default-bundle/mods/files-git/views/files-git/browser-preview.js) prepares the document and its direct dependencies. The [shared renderer](../app/src/renderer/src/app/html-views.ts) loads it in an opaque sandbox. See [the plugin API](../app/MODDING.md#interactive-html-previews) for document lifetimes, script attachment and messaging.

**Accepted (D-314).** Open HTML in Preview in Explorer and Markdown. Source Control opens Diff with Preview available per side. Refresh the active preview automatically for unsaved edits and external file changes, preserving scroll where possible. Keep a dirty editor on its draft if disk changes underneath it. Preserve existing save conflict handling.

**Accepted (D-315).** Run document JavaScript automatically whenever Files & Git renders HTML, including after live refresh. No confirmation or separate activation step. Opening Source or Diff alone does not run scripts. Keep page code isolated from Plug and the host machine.

Offer the shared renderer as an optional convenience for trusted plugins (D-008). Plugins can build their own views or extend another plugin’s existing preview. Files & Git must expose its open preview so an integration can work on the same document without a second picker or renderer.

**Accepted architecture (D-316).** Apply the [bundled UI style guide](experience.md#bundled-ui-style-guide) to Plug’s preview controls. Preserve the HTML document’s own styling. Follow the [shared UI reuse and packaging rules](../app/MODDING.md#shared-bundled-ui) across all three modes.

| Owner | Responsibility |
| --- | --- |
| [Shared UI library](../app/bundled-ui/) | Reuse existing controls and interactions first, including segmented choices and toolbar buttons. Add missing reusable controls, loading states and error displays here. Keep them independent of Git and the kernel. |
| Plug API and SDK | Provide the rendering lifecycle, isolated JavaScript execution, messaging and interfaces for attaching and removing extensions. Keep feature UI and policy in plugins. |
| Files & Git | Compose the shared controls, expose the active preview and handle commands, file selection, Git revisions, drafts, asset reads, refresh and preview preferences. |
| Future annotation plugin | Own annotation interactions, anchors, comments and persistence. Use the public preview interface without importing Files & Git internals. |

**Shared UI.** [Files & Git controls](../app/packages/default-bundle/mods/files-git/react-controls.js) use the generated [forms](../app/bundled-ui/forms.js) for the Source and Preview switch and Git toolbar buttons. Repeat keyboard, theme and reload checks with a Layout that supplies no control styles.

**Controls.** Offer an inline, keyboard-accessible Preview control for `.html` and `.htm`, case insensitive. Use the same viewer docked and detached. Keep explicit browser launch separate. Opening a preview never saves, stages or opens an external browser.

**Accepted (D-318).** Open in browser launches the saved local HTML file immediately, without a confirmation dialog or a second click. Keep the working-file checks. The media fixture intercepted the OS launch command and verified the target path in both views.

| Selection | First view and return path |
| --- | --- |
| Explorer, including Go to File | Open in Preview. Source returns to the same editor, caret, scroll and undo history. A search hit with a line target opens Source at that line. |
| Markdown | Include HTML in the folder picker on local and SSH machines. Open in Preview with Source available. Keep Markdown creation, ticket matching, wiki links and Markdown preferences unchanged. |
| Source Control, including history and Compare | Keep Diff first. Offer Preview for each existing HTML side using its actual comparison label. Return to the same hunk, selection and split or unified view. Keep conflicts in the resolver. |

**Document handling ([OQ-048](open-questions.md#oq-048--interactive-html-in-plugins)).** Use one viewer across modes. Route preview and close commands to the active selection in the invoking window.

- Identify each snapshot by machine, repository or folder, side, path and content version. Use the editor buffer for an unsaved edit and label it Draft. Git Working Tree means disk. Use [previewSide](../app/packages/default-bundle/mods/files-git/views/files-git/diff-data.js) for index, commit, upstream and comparison endpoints, including old paths on renames. Read the complete file, never patch text. Omit absent sides. A missing revision, binary file or truncated read must leave Source or Diff usable with a reason.
- Resolve relative scripts, stylesheets and images beneath the HTML directory from that same snapshot. Pin commit IDs and invalidate an index read if staging changes mid-load. Never substitute working files for missing Git assets. Keep path checks and asset limits. Allow inline and snapshot-local scripts. Block external navigation and form submission. External resource policy remains open (OQ-048). Show a partial preview with a warning for missing assets.
- Clear old content on selection changes. Cancel outstanding work on replacement or disposal and reject late results. Refresh the active snapshot on edits or file changes without resetting the editor. Revalidate after hiding, changing Spaces or moving windows. Release frame resources and listeners on close.

**Extension model.** Separate plugin-supplied code that works with the rendered DOM from scripts supplied by the file. [Plannotator’s viewer](https://github.com/backnotprop/plannotator/blob/e3d3256d5b44798c8a7fb594e37ba37bb1cce6fe/packages/ui/components/html-viewer/HtmlViewer.tsx) demonstrates the in-frame script and message approach. Each document load owns a message port. Replacing or closing the preview revokes the prior connection.

- Give the owning plugin a mounted view, snapshot replacement, scoped asset delivery, bidirectional structured messages, readiness, errors and disposal. Let the plugin supply a bundled script for DOM work. Keep Git, comments and feedback workflows out of the renderer. Publish preview availability, replacement and closure through a stable plugin interface. Allow independent extensions to attach to an already open view and to future views. Scope subscriptions to the view and document version. Dispose of each extension’s overlays and listeners on disable or reload without closing the preview.
- Treat all frame messages as untrusted, including events that page scripts can imitate. Validate sender, active document generation, payload type and size. Never forward arbitrary Plug calls. Enforce resource and navigation restrictions outside page code. Test attempts to reach preload APIs, local services, other frames and files outside the snapshot. Check a stalled script can be stopped without disrupting terminals.
- **Extension evidence.** [Media fixture](../app/scripts/files-git-media.mjs) loaded a second plugin, attached it to an existing view, selected text and highlighted it through a round trip. It observed the detached and redocked document and the replacement after a disk edit, including restoration of a 300 px scroll offset. Saved anchors and reattachment after ambiguous edits remain outside this release.

**Local evidence.** [Explorer](../app/scripts/files-git.mjs) rendered an unsaved edit without writing disk and preserved undo. [Markdown](../app/scripts/files-git-notes.mjs) opened an uppercase HTM file without changing ticket matching. The media fixture checked inline and relative JavaScript, CSS, images, blocked parent access, rapid Source switching and distinct index and working scripts. Captures cover 1280 and 680 px.

**Limits and next checks.** Direct relative scripts, linked stylesheets and images resolve beneath the document directory. Nested module imports and CSS asset paths are not bundled. External loads remain disabled pending OQ-048. Repeat with a disposable SSH machine, a staging change during asset reads, reversed Compare, hostile navigation and a stalled script. A sandboxed frame alone does not establish process isolation.

#### Markdown and editor behavior

D-230 Windows mxuon0gp-3a2mb verified the Markdown tooltip and accessible name, card preview at 1280 and 680 px and Space switching. Keep the original internal mode key for saved tabs.

D-220 New Markdown cards open in Preview independently of Explorer. Windows mxu4tdsh-dqcwl verified automatic preview after a Space switch, manual Source and Preview switching and unchanged Explorer preferences at 1280 and 680 px. D-221 Windows mxu4uh4x-jhlfn verified the settings cogwheel at 1280 px and the existing More menu at 680 px. Run mxu5h1ot-jwnvl verified zero Source gaps at 1280 and 680 px, keyboard navigation, stale Quick Open suppression, Find disposal and no buffer reads on unchanged renders.

Mean warm switch was 126.5 ms in this run. The build excludes generated engine bundles from the source import check and Node reads bundled modules as ESM.

#### Remote save integrity

[Peer save test](../app/scripts/files-git-peer.mjs) mxujov7k-qi7q2 reproduced an overwrite after preflight. Run mxujw6av-ux2cu preserved both the same-length external edit and the draft at 1280 and 680 px. Serialize writes per destination. Check transfer completeness and compare current file bytes on the destination before replacement. [Save tests](../app/tests/files-git.test.ts) cover interrupted input, missing Node and overlapping writes.

[An independent writer](../app/scripts/files-git-save-race.mjs) changed the file at the final rename. Packaged Windows mxupmiuk-fxoi6 and Ubuntu SSH mxupo2jh-gclzx lost that edit. Windows mxur0ar7-cieeu, direct SSH mxur0arf-1czso and ProxyJump mxur0aqz-py0p4 preserved the edit on disk and the draft in the editor at 680 and 1280 px. After moving the conflicting version aside, a fresh Save recreated the original path and left the other copy intact. Both SSH runs checked Unicode BOM and CRLF.

Windows retries a denied or busy rename for up to 375 ms before publication. The [save tests](../app/tests/files-git.test.ts) verified both a successful retry and preservation of a late edit. Isolated Electron mxv5vwr3-43pku passed Save, conflict and explicit recovery after an earlier EPERM.

For replacement, move the prior entry into a private sibling directory, verify identity and bytes, publish without replacing a new occupant and verify the displaced file again. The path can be briefly absent. Tests cover rollback, collision during rollback, interruption, an open handle writing during publication and Windows File.Move with simulated hard-link refusal. Other platforms require hard links. Changes through an old handle after the last verification remain outside this guard.

If an interrupted save leaves `<path>.plug-save`, first confirm no save is running. Compare the destination with any `original` and `draft` entries and recover needed versions before moving that directory aside. A retry never reuses it. If `draft` is a hard link to the saved path, keep a separate copy of any needed bytes before removing the extra link.

#### Review controls and SSH staging

Windows mxu5imag-5yhh7 verified peer identity on alias replacement, disconnect, delayed reads, independent drafts and streamed saves. Windows mxu5ie08-70jxi verified linked path guards, collisions and stale file protection. D-222 keeps the layout switch in the themed comparison toolbar. Offer context controls only when there are lines to fold. Notes use the selection or the first changed line, including the old side of deletions.

Windows mxu5j7c1-k1z7c verified deleted files open at the top at 1280 and 680 px, fold counts, notes, discard cancellation, changed files, conflicts and draft comparison. [Separate-host SSH](../app/scripts/files-git-ssh.mjs) mxu5ezz3-tkfij and ProxyJump mxubc27e-8rj19 verified Unicode BOM/CRLF save, quoted-path selected-line staging and whole-file stage and unstage.

#### Branch operations

**Accepted (D-308).** For a new repository view, Compare starts with Working Tree in From and leaves Into empty. Working Tree compares directly with the selected destination. Select HEAD to compare committed changes from the current branch, using the common ancestor by default.

**Accepted (D-241).** Anchor From and Into options below their fields without moving controls or files. Share the themed popup treatment with branch switching, Go to File and Bookmarks. Local folders use the native chooser. SSH Pin, Add directory and Markdown folder selection in the panel and Plug Settings share a folder browser with a typed path, suggestions, keyboard navigation and cancellation. Allow known paths while a listing is pending.

Windows run mxuwf2jw-juwjj checked unchanged control and result bounds, Escape, outside dismissal and filtered keyboard selection with 125 extra branches. Run mxuweeda-76pym checked Directories and Bookmarks over Explorer and Go to File. Separate Linux SSH run mxuweeci-ite3d checked the folder picker at 1280 and 680 px, parent and child navigation, names with spaces, cancellation, and Markdown folder changes from both the panel and Plug Settings. The picker rendered fewer than 40 children for 66 folders. SSH save, staging and recovery checks passed.

D-232 Windows mxup3eru-vp7o9 verified From and Into at 1280 and 680 px. With independent commits on work and master, only the proposed addition appeared on the modified side. Swap reversed the result. Direct and Working Tree included both changes. Reopening Compare refreshed the current branch even when its commit stayed the same, fixing the stale summary in mxup2orb-2qfuw.

D-231 Windows mxuouqoo-ov3wy checked the branch picker at 1280 and 680 px. Fetch kept the panel height stable and restored search focus. With 125 extra branches the virtual list rendered fewer than 40 children, reached the final result, reset on filtering and switched via arrow keys and Enter. Escape cancelled creation. The same run checked draft protection and remote operations below.

D-223 opens branch search, creation from HEAD, local switching, remote tracking, Fetch, fast-forward Pull, Push and first publication from the existing branch badge. Show the destination before publishing. Windows [branch tests](../app/scripts/files-git-branches.mjs) mxump6rv-lbh2a verified these operations against two disposable bare remotes at 1280 and 680 px, including divergent history, stale HEAD, missing remotes and protection of unsaved drafts. Run mxumokmy-ovp6o published to the wrong disposable repository after an external push URL edit. The fixed run refused both a changed push URL during publication and a changed fetch URL during pull. Git configuration can still change after the final check.

### 06 Session recovery

#### Ownership and recovery requirements

**Experimental recovery (D-274).** The bundled [Session Restoration plugin](../app/packages/default-bundle/mods/session-restoration/main.js) owns [plug recovery](../app/AUTOMATION.md#experimental-session-recovery). It runs without the desktop or any other client's mod. On Windows, review agent hooks and PowerShell profiles individually. The CLI checks the reviewed revision, backs up existing files, changes only its own registrations and verifies the result. The default remains native recovery and manual guidance. Settings explain Pi and OMP registration, the limits for Codex, Claude Code, Hermes and other agents, and the distinction between hints and account-wide hooks.

The [portable settings check](../app/scripts/recovery-list.mjs) covered 440 and 1280 px, Codex, Claude Code and both PowerShell profile targets in a disposable home. The [CLI check](../app/scripts/recovery-cli.mjs) used real kept terminals, a separate Windows core, redirected profile loading and simulated agent events and commands. Dev mxvlb6fx-b6nt1 and portable mxvl85ne-vktnq reproduced the old PowerShell parser error and verified repair and capture through the generated commands. In native Codex 0.179.0 run mxvlaz1g-8kc3n, the old hook reported exit code 1 and left no recovery record. The repaired hook recorded the conversation without a failure notice. Run mxvjk7p4-jr9gt verified agent discovery without running their launchers, stale review rejection, partial repair, preservation of unrelated hooks, separate IDs after restart, repeated profile loading, explicit exit and Esc cancellation. These checks verify native capture and simulated relaunch. Live hook review, switching chats, actual transcript recovery, Hermes profiles, redirected Windows Documents and recovery over SSH still need independent checks. A missed end event may leave a stale ID. The [native restart test](../app/scripts/session-recovery.mjs) also passed including peer disconnect and loss.

#### Restart results

Packaged Pi and OMP runs mxu7pvqu-2f1vz and mxu7pvr0-8miu0 verified that process names retired even when each conversation resumed. The [isolated reporter suite](../app/scripts/session-recovery.mjs) verified original pane IDs, one resume, intentional exits, fallback shells and peer recovery. The [packaged native recovery test](research/windows-session-recovery.md#packaged-conversations) restored two conversations in the same folder for each of Pi and OMP, retaining their separate transcripts, IDs and original panes.

Keep status alone cannot verify conversation registration. [Codex restart checks](research/windows-session-recovery.md#codex-terminal-fallback) retained the exact pane and folder. Windows core reopened PowerShell without the conversation on both launch paths.

#### Recovery by machine

Group the Session Restoration list by machine and show its connected core version when known. Suppress stale reports and picker actions when placement is unavailable. Distinguish a disconnected machine from a layout still loading. The panel explains what Enabled covers and why Hibernate and Wake remain unavailable. Windows hc 0.1.23 exposes terminal.keep, kill, interrupt and input but no operation to confirm suppression of relaunch or reserve an idle shell for the original session. Never use kill or ordinary input as substitutes.

[Panel runs](../app/scripts/recovery-list.mjs) mxum2vff-r2bhu and mxum2vfe-bh3oa verified 253 rows across two simulated machines, the live local version, the expanded explanation and both storage failure cases at 1280 and 440 px.

#### Local observations

[Session Restoration](../app/packages/default-bundle/mods/session-restoration/main.js) flags a changed process running a shell with no current report as **Check pane** when that kept terminal previously reported an agent. Its local cache holds up to 512 core, peer, terminal, creation time and process ID records with an optional known agent identifier.

**Settings > Plugins > Session Restoration** keeps D-227 defaults and stored opt-outs. Reopening settings or refreshing integrations checks Plug’s PATH for Codex, Claude Code, Pi, OMP and Hermes without starting them (D-311). Only present commands have individual switches. Other agents remains available. Windows checks hook files separately. Recognized Plug registrations for missing agents permit removal only. The CLI rechecks availability before changes and skips automatic resume for missing agents. Windows portable `mxvixu4f-y58aq` covered a Claude settings file without a command, adding and removing a command, removing a leftover hook, and preserving unrelated Hermes profile settings and hooks at 440 and 1280 px. Packaged CLI `mxviy3bp-f4ihf` passed isolated restart and cancellation with simulated commands. Other agents includes older records without an identifier. Disabling a group clears its hints, including disconnected peers, stops tracking new reports and withdraws Check pane and picker guidance. Re-enabling tracks fresh reports. The terminal's keep status and herdr-core's own recovery are independent. Packaged run mxuo4iy5-ojwu7 verified switching Codex off and on while Claude Code stayed enabled at 440 and 1280 px. [Tests](../app/tests/session-restoration.test.ts) cover aliases, saved records, disconnected peers and stale actions for all switches.

No commands, arguments or transcripts are stored. Recognize Codex, codex-cli and openai-codex native reports for the same manual guidance. When storage fails or the saved format is unknown, preserve the file, keep tracking new observations in memory and show the limitation in Session Restoration. [Recovery list tests](../app/scripts/recovery-list.mjs) mxuhceob-o3d3k and mxuhcinj-acipp verified write failure with the panel open and unreadable storage at startup at 440 and 1280 px.

#### Exit and retirement handling

A fresh report or observed agent exit clears the warning. Keep observations across incomplete process snapshots, missing creation times and failed machine document reads. Explicit exits and disabled keep still clear their matching hints. Submit each change to the ordered storage bridge before retirement can block writes. Recovery list runs mxukg0fr-8rgnj and mxukg807-wylo2 verified an empty hint file after a simulated report, exit and service abort before the first write acknowledgement.

Both used the real storage bridge and preserved unreadable plugin data.

#### Manual recovery in an available shell

While another process is in the foreground, display In use and suppress navigation and resume instructions. Offer `codex --no-daemon resume` for Codex or [`claude --resume`](research/windows-session-recovery.md#manual-claude-picker) for Claude and Claude Code reports only for a matching shell leader with known launch arguments. A dedicated client avoids the shared-server attribution problem in 11.

[Manual picker verification](research/windows-session-recovery.md#manual-codex-picker) covers two chats in one folder. Windows Codex 0.179.0 reruns mxuhcbiy-luc1v (direct) and mxuhcbiy-ooqkc (PowerShell) recovered the selected transcript through the picker after core restored only a shell. See [recovery checks](../app/tests/session-restoration.test.ts). These observations never authorize automatic launch.

#### Limits of hook evidence

With the reviewed hook fixture in 11, a separate explicit Codex resume by the captured ID restored only the requested first transcript after core restart. Hook stdout was captured and both original terminals still fell back to shells. Never resume from the last SessionStart alone. Returning to a loaded chat can leave its fork as the last reported ID (11). A prompt hook cannot invalidate the old association at switch time.

SessionEnd fires for multiple loaded chats on exit (11), so its order cannot identify the last active chat. The [Codex switch test](research/windows-session-recovery.md#codex-switch-identity) also rules out terminal titles as exact identifiers. Keep manual recovery until ownership and immediate invalidation are proven.

### 07 Default experience

**Accepted (D-346).** In the default Layout, a click opens the command palette or activates the selected Search row button. Dragging five screen pixels moves the main window and suppresses the click. Include the logo and collapsed Search button. The isolated [sidebar test](../app/scripts/sidebar-drag.mjs) verified visible Windows movement, slight click jitter, pointer capture loss and repeated use of Search, Scheduler, Files & Git and Settings. Run with PLUG_BACKGROUND_TEST=0 to check actual position. Offscreen runs verify activation only.

#### Plugin panels and settings

Apply temporary [pane metadata](../app/AUTOMATION.md#temporary-pane-metadata) to Agents panel labels and token filters without changing native status, focus targets or group membership. Packaged run mxug74y7-m717v verified live titles, display names and state labels at 1240 and 730 px, restoration on clear and filter updates on token expiry, reapplication and removal.

Session Restoration shows the manual picker command on a separate selectable line (06). [Plugin panel run](../app/scripts/mod-surfaces.mjs) mxudjqlb-uhil1 verified tab and dock selection, expansion, stale item dismissal and terminal continuity with 1280 and 730 px emulated viewports.

Dock resize and overflow passed in mxudk18a-ribfo and workspace restart in mxudka1g-p299c. [Settings run](../app/scripts/settings-check.mjs) mxucmsrw-0cexd verified the detection update switch and activation from a controlled feed.

#### Agent state and terminal input

Screen estimates feed Agents, pane and tab indicators and working Space marks. [Identity checks](../app/tests/agent-families.test.ts) cover foreground leader, process, terminal, core and peer changes. Native reports take precedence. Check pane in Session Restoration revalidates the terminal, shell process and placement before leaving Settings and focusing that pane.

It sends no input. The [right-click fixture](../app/scripts/terminal-right-click.mjs) checked menu placement at 720 and 1280 pixels without selecting an inactive pane.

#### Startup instructions and naming

Settings run mxuragwm-xlttd verified Agent Detection settings at 680 and 1280 px, retained detection updates and no startup guidance search result.

Offer Rename on pane headers. Show the shared title in pane headers, Search and agent rows until cleared, including under a local layout override. [Desktop parity](../app/scripts/parity.mjs) mxu77ulq-uunn3 verified the header menu, initial value, round-trip clear and unchanged terminal surface at 1280 and 940 px.

#### Plugin actions and sidebar focus

Plugin menu actions still worked in mxu786km-ms2n5. The packaged reload test adds a keyboard shortcut on disk, opens the palette, removes the binding and verifies it no longer fires. [Pin failure preserved focus](../app/scripts/sidebar-notifications.mjs) and [Jira prefixes survived restart](../app/scripts/jira-prefixes.mjs).

[Machine settings](../app/scripts/machines-check.mjs) reproduced a manual name and session carrying into another SSH alias. Customize fixes the target to the chosen alias and starts with empty overrides. A failed connection retains edits. Cancel or successful submission restores the prior manual draft. Quick Add uses only the alias. Run mxukxdn8-p6inf checked the submitted arguments for all three paths with a simulated connection and inspected the form at 650 and 1280 px.

#### Attention alerts

Harness Support alerts once when an observed background agent enters a visible blocker. Initial observations and unchanged prompts are silent. D-250 applies focused-pane preferences to delivery, including splits in the same tab. A matching blocked report after an alert does not repeat it. Estimated idle alone cannot prove completion. [Transition tests](../app/tests/terminal-notes.test.ts) cover silent initial detection, repeated prompts, native takeover and changed process identity.

#### Notification routing

**Accepted (D-276).** Successful clipboard writes are silent, including terminal selections, diagnostics and Files & Git images. Report failures so the user knows the clipboard did not update.

Settings covers completion, attention, agent errors, terminal exit and declared plugin events. Unclassified automation messages follow the master and in-app switches without a separate event switch. Manual previews are explicit tests. No other automatic desktop or sound route was found.

Local feedback bypasses both switches (D-250). This includes key binding saves, Space renames, machine changes, plugin reloads, mod rescans, terminal reattachment or a missing pane, directory changes and Agent integrations help. Local errors cover settings, commands, layouts, themes, plugins, Spaces, tabs, terminal actions, agent controls, sound previews and clipboard failures. Direct plugin messages also bypass the switches, including Files & Git path, branch, folder, editor, link, insertion and preview errors and Jira ticket errors. With notifications disabled, automation was rejected while key binding, rescan and plugin messages remained visible (mxv94qs9-zhrqd). Isolated Settings and recovery diagnostics, terminal shortcuts and PNG copy passed without success messages.

Agent errors stay in Needs You with an Error label and the theme's danger color. Requests for approval use blocked. Other warning notifications retain the warning color. [Theme checks](../app/scripts/layout-theme.mjs) mxuzn8s2-n34nu verified live colors, hover and keyboard focus at 1240 and 720 px. [Plugin notifications](../app/scripts/plugin-notifications.mjs) mxuzcx9b-w8bh0 and [desktop delivery](../app/scripts/desktop-notifications.mjs) mxuzk6z5-5g1pb passed.

On an isolated Windows desktop, Cua Driver runs mxuzokwy-g8pht and mxuzpm0b-4nif2 activated eight actual completion buttons across Windows and SSH. Codex and Claude Code each returned keyboard focus to the correct terminal from both inside the app and the minimized desktop popup. Switching between Cyberpunk and Paper Light with a card visible updated its surface, icon and text.

[Preferences](../app/scripts/notification-preferences.mjs) mxv20ivo-pyslb verified the dark 1280 px and light 620 px settings pages, search into collapsed Behavior, independent switches after restart, grouping, stack limit, hover pause, persistent attention and dismissal. [Plugin delivery](../app/scripts/plugin-notifications.mjs) mxv1zy8g-qmjol checked live theme changes and subscriptions. The [report fixture](../app/scripts/harness-reports.mjs) passed completion and click-to-focus for all 25 advertised harnesses.

[Desktop notifications](../app/scripts/desktop-notifications.mjs) mxv1za10-lzlal verified minimized delivery, resizing, expiry, stale targets, both focused-pane settings, plugin desktop mute and a private compact test card at the upper left of the primary display. Clicking one alert restored Plug, dismissed alerts for that pane and moved the unrelated card inside. The test uses scripted clicks and muted sound.

[Windows suppression](../app/src/main/notification-state.ts) reads [NotificationMode](https://learn.microsoft.com/en-us/uwp/api/windows.ui.notifications.toastnotificationmode) on supported systems, falling back to [shell state](https://learn.microsoft.com/en-us/windows/win32/shell/notification-area) for quiet time and presentation mode on older systems. The fallback cannot identify every Do Not Disturb rule. Windows build 26300 returned unrestricted. [Tests](../app/tests/notification-preferences.test.ts) simulated suppression and secondary work areas. The test window did not take foreground, so a probe supplied its handle directly and measured fullscreen true at 2560×1440 and false after resize. Live Do Not Disturb switching and automatic foreground selection across displays remain unchecked.

[Replacement tests](../app/tests/terminal-notes.test.ts) reproduced a stale Codex name and dropped completions when an alias moved to another peer. A change of peer ID or terminal creation time resets the remembered name and alert state. On a live refresh Plug discards earlier buffered updates for replaced terminals when the list returns. Later reports wait for the new placement. A fresh connection keeps its own reports.

[Stale plugin notification clicks](../app/scripts/plugin-notifications.mjs) preserved selection. Terminal and plugin notifications bind the address to the live core, peer and creation time on delivery. Honor an explicit creation time from the sender. Recheck identity and layout availability before native or in-app activation. [Target checks](../app/tests/terminal-notes.test.ts) cover address reuse, replaced peers and cores, unavailable layouts and exits.

Plugin run mxukmmxj-1audl verified address-only capture. Sidebar run mxuko8kt-p0trz used a plugin notification to select a remote sibling. Pane focus mxuknahw-jsgsw clicked a delivered notification and verified the focus effect. After core restart, Pi and OMP each finished twice without taking focus. Clicking each in-app notification selected the correct recovered pane and dismissed the alert (11).

### 08 Selection and links

[Terminal paste](../app/scripts/terminal-paste.mjs) reproduced unwanted `ESC[200~` and `ESC[201~` around plain prompt input. Windows runs `plug-paste-mxvi2plm-j1cfl` and `plug-paste-mxvi2te8-k9qg5` checked raw child bytes from Ctrl+V and Ctrl+Shift+V on isolated local and peer cores before, during and after DEC mode 2004. Only enabled programs received markers. Image delivery remains separate (D-027).

#### Terminal shortcuts

**Accepted (D-091, D-348).** Show built-in terminal actions under **Settings > Key Bindings > Terminal**, even when unassigned. Scope controls where a shortcut works. The category controls where users find the action.

When adding a bundled shortcut, wire dispatch, set the default scope and chord in [keys.json](../app/packages/default-bundle/keys.json), then check the label and group in the [default Layout](../app/packages/default-bundle/layouts/default.js). `shortcutActions` builds Terminal from the `terminal.*` entries in `ACTION_LABELS` in display order. Other built-in groups have explicit lists. An unregistered action appears under Other bindings only while bound. Extend [settings-check.mjs](../app/scripts/settings-check.mjs) to assert the rendered group and exercise the shortcut in its target context.

**Accepted (D-351).** Leave **Close tab** unassigned by default to avoid accidental closures while splitting panes. Keep it available under **Settings > Key Bindings > Tabs** and preserve user assignments. Repeat the [Settings](../app/scripts/settings-check.mjs) and [terminal input](../app/scripts/terminal-selection.mjs) checks after changing tab shortcuts.

**Accepted (D-350).** Ctrl+Delete runs **Delete word forward** in the terminal. Send Meta+D once to let the active line editor delete from the cursor to the end of the next word. The editor defines word boundaries and may assign another meaning to Meta+D. Removing or moving the binding restores normal key delivery. Repeat [the input checks](../app/scripts/harness-status.mjs) after editor upgrades. Codex and Claude Code both preserved the text on either side of the deleted word.

**Accepted (D-348).** Ctrl+Home scrolls to the oldest retained row and Ctrl+End resumes following live output. Forward both keys unchanged on the alternate screen. Ctrl+Shift+Home and Ctrl+Shift+End return to live input and move to its beginning and end. The default Layout handles multiline input when a live terminal reports Codex or Claude Code through core and bracketed paste is active. Use the reported application for this shortcut. A foreground process may be a launcher and cannot establish or rule out the editor on its own. Other applications receive plain Home and End and define their own movement across lines.

**Verification.** Plain Home and End stopped at hard newlines. [Codex's editor](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/tui/src/bottom_pane/textarea.rs) crosses a line at a time with Ctrl+A or Ctrl+E. Claude Code also needs a backward or forward word motion (Alt+B or Alt+F). Plug bounds each gesture to 256 steps in one write. Longer prompts may need another press. With `PLUG_TEST_CODEX_EXE` and `PLUG_TEST_CLAUDE_EXE` set, `node app/scripts/harness-status.mjs --input-edges` inserted markers at both ends of a three-line draft at 1280 and 680 px in Codex 0.179.0 and Claude Code 2.1.354, both directly and behind Node (plug-status-mxxs6dqq-t54pj). Wait for the foreground snapshot as well as the idle report to exercise the wrapper. In a disposable PowerShell session, `codex.cmd --no-daemon` reproduced line-only Home before the fix. Repeat with that command and `codex --no-daemon` after editor upgrades. The observed leaders were cmd.exe and node.exe respectively. The isolated `terminal-selection.mjs --keys-only` check verified all four sequences in a fullscreen child.

**Accepted (D-275, D-278).** Settings > Key Bindings controls terminal shortcuts. Bind Copy when selected (terminal.copy_when_selected) to Ctrl+C by default. Copy only a Plug selection in the target terminal. Otherwise deliver the key normally, including to an application that owns its own selection. Removing or reassigning the binding restores Ctrl+C pass-through with a selection. Keep Copy on Ctrl+Shift+C and Ctrl+Insert. Escape clears a selection and Shift+Escape returns from a temporary helper by default. These actions pass through when they have no target. Removing or reassigning shortcuts must also disable the corresponding browser shortcuts in the terminal renderer. Preserve mouse copy on selection and normal editing in other controls.

In regular scroll mode with mouse tracking off, the child received Ctrl+C and emitted OSC 52. The clipboard writer was never called. A mouse-reporting drag in the same run allowed one response (mxv9cm4k-fr1vp). This isolates the clipboard policy. In contrast, Codex CLI 0.179.0 with --no-alt-screen and --no-daemon sent no OSC 52 request. In a disposable Windows profile with mouse reporting off, dragging over word in the prompt sent that exact selection to the Plug clipboard writer on release. The child received no mouse input. Before D-278, Ctrl+C sent byte 03 once and cleared the draft (mxv9jxih-unvtw). With the new default, Ctrl+C sent the selected word to the clipboard writer and left the draft intact. After Escape cleared the selection, Ctrl+C reached Codex once and cleared the draft (mxv9xaac-6nz4j). Shift+Left reached the terminal four times without a visible selection in a separate run (mxv9jj3v-eh38c). No model request was submitted.

The [raw child fixture](../app/scripts/terminal-selection.mjs) failed on selected Ctrl+C before the change. It now verifies silent conditional copy, pass-through without a selection, remapping to Ctrl+X and unbinding. The full selection run passed (mxv9x8qo-511v9). [Settings](../app/scripts/settings-check.mjs) removed and restored the binding and checked Key Bindings at 1280 and 680 px (mxv9xgu9-onlam). [Helper tests](../app/scripts/helper-sidebar.mjs) verified Shift+Escape and reassignment to F8 (mxv8sypo-oy6zh).

The [WTerm integration](../app/scripts/wterm-input.ts) removes the pinned renderer's browser shortcuts before bundling and during development. The Vite development server adds a version query to the input module. Both paths passed the [encoder check](../app/tests/key-bindings.test.ts). WTerm 0.6.1 omits the TypeScript referenced by its DOM and core maps. The dev loader skips those references when the source is absent. An isolated npm run dev loaded 28 WTerm resources without missing-source or React SVG warnings (mxv9fnf6-t1qts). Recheck these hooks when updating WTerm. macOS bindings remain in the platform keymap and need a native Mac check.

#### Mouse and selection routing

**Accepted (D-249).** A native terminal drag keeps its anchor, highlight, selected text and scroll input in the starting pane. Clamp the moving end to that pane even over other terminals, headers and the sidebar. Releasing over a neighboring terminal copies only the original pane's text. Releasing over the sidebar cancels automatic copy. Restore ordinary wheel routing on release or cancellation.

Before the fix, a horizontal drag selected 5,312 characters across two panes. All 41 [selection checks](../app/scripts/terminal-selection.mjs) passed in isolated Windows Electron (mxuzs1zx-8ps2b). At 1200 and 940 px the fixture crossed both directions without vertical motion, wheeled over the neighbor, checked the clipboard and normal scrolling after release, then dragged past row zero into the sidebar. Stacked pane checks also kept the other viewport fixed. All 57 viewport and 23 resize checks passed (mxuzr5tf-41wpr, mxuzr5t7-fkvgh).

Packaged run mxu8rq4t-em08m verified one SGR right press and release after a Tab switch. Release over the sidebar opened no extra menu. The next independent sidebar click worked. Ctrl, Shift and disabled tracking routed to the pane menu without sending bytes.

#### Stream evidence

A reused terminal address previously kept its old viewer and screen. [Viewer tests](../app/tests/world-service-viewport.test.ts) cover open and pending attachments and disappearance between polls. On replacement, retire the old stream and discard the old surface even when hidden. Virtual graphics use a cache key containing core, peer, address and creation time. Legacy entries expire under the cache limit. The link fixture simulates identity changes on active and hidden surfaces.

The link fixture reproduced resolution of a previous URL after a new channel attached with its first frame held back. Resolve and activate only after that stream writes to the surface. A modified press and release must belong to the same stream and mount. Both screens passed on local and two-core Windows runs, including activation after repaint. Installed hc 0.1.23 still failed the strict replay check below. Upstream HEAD was unchanged at 8789776.

[Selection passed but labeled OSC 8 links failed after reattach and restart](reviews/2026-12-19-delivery.md). The [stream probe](../app/scripts/terminal-links.mjs) captures data before renderer parsing. Windows hc 0.1.23 omits the OSC 8 target and replaces soft wraps with CRLF on replay. Both screens reproduced this on fresh attach, restart and a two-core reconnect (--peer).

Plain URLs still worked.

#### Live links and modified clicks

Live local alternate and peer primary screens passed region checks for plain and wrapped URLs. The same live grid supplies plugin activation targets including OSC 8 destinations. Modified clicks still open the local browser once under D-161. Local alternate and peer primary runs of terminal-links.mjs searched the selected text and resolved a word motion between selection reads.

Focus, selection text and a fixture clipboard stayed unchanged.

#### Replay constraints

Herdr vendor patch 0006 clears history while retaining the wrapped cursor line without touching parser state. Plug lacks that primitive. Do not substitute terminal input. Never infer destinations from labels or join hard lines.

#### Core builds and remote checks

A disposable build of core 0a7e36a with the pinned Windows ConPTY pair and size_control (09) preserved wrapped URLs on both screens across reattach, restart and a two-core reconnect. The strict check still failed on labeled OSC 8 destinations. Pinned Ghostty 1e5cdb8 src/terminal/formatter.zig:1472 emits cell links only for HTML. The cursor hyperlink option at line 626 cannot restore a closed span.

Windows to Ubuntu over ProxyJump with hc 0.1.23 reproduced missing targets and soft wraps on both screens after reattach, restart and SSH removal and reconnection. Plain URL activation passed. Windows source build 8789776 still lost OSC 8 targets on both screens after reattach and restart, including peer reconnect, in all four strict replay runs.

### 09 Terminal viewport

The viewport, selection and resize suites default to offscreen Electron with a private clipboard and window state per run. Concurrent visible runs previously replaced each other's clipboard contents and competed for focus. The selection fixture checks initial isolation and replacement of text and PNG data. Set `PLUG_BACKGROUND_TEST=0` for a separate visible run with the native clipboard.

#### Grid sizing and history

[Windows viewport evidence](terminal-viewport.md#retained-pane-return-on-2026-12-18) covers these paths. Require size_control in both hello and attach. Apply grid changes in stream order before subsequent output. Keep the leading viewport height aligned with its confirmed grid. Send preferred dimensions without taking control and leave mode 2048 reports to core.

Legacy clients retain their existing resize path.

**Remote fullscreen reopen.** Keep the remote grid for primary-screen transcripts. Once replay or live output enters the alternate screen, release the startup size and fit the pane through the normal resize path. Two reported panes kept 46 rows when Plug requested 53. Before the fix, the [isolated restart test](../app/scripts/fullscreen-reopen.mjs) left a fullscreen footer at row 29 of 43. With a second Windows viewer holding 89 columns and 46 rows, the reopened pane redrew at 79 columns and 53 rows with the footer on the last row. Run again with `--primary` to check that the old grid stays until the child switches screens. Both passed over a linked disposable core. Confirm with fullscreen Claude Code on a disposable SSH host when available.

**Ctrl+Home (D-257).** `test:viewport` reached the oldest primary-screen row and held it through new output (plug-qa-mxvmg4cy-e09au). `node app/scripts/terminal-selection.mjs --keys-only` confirmed that a fullscreen child received Ctrl+Home. In Codex 0.179.0, repeat from partway through a long response on a separately linked disposable core. Fullscreen reached the first response row and primary scrollback with `--no-alt-screen` reached offset zero. Both stayed there after settling (plug-home-mxvmg455-k5h4n, loopback transport). Check native Claude Code and an SSH peer separately.

**Background output.** In `npm.cmd --prefix app run test:viewport`, eight lines moved an unfocused pane 144 px and revealed its scrollbar with the pointer in another pane (mxv493cz-2m6gr). Only focused terminals now start the 800 ms reveal timer. The same output advanced 144 px with the thumb transparent (58 checks passed, mxv4co5x-fxyjz). Electron screenshots at 940 and 1200 px showed the thumb only while hovering the inactive pane. It disappeared on exit even after more output. `test:qa` checked the focused terminal still reveals the thumb and fades back to idle.

**Maximize and restore (D-280).** With two Codex panes and the reader 2.5 rows above the bottom, pane zoom jumped from message 1587 to 1101. When lines unwrap, a retained paragraph can move from scrollback into the live grid. Search both regions after a synchronized redraw and keep tracking the matched cell even if the viewport cannot put it at the top. Restore the original offset when space allows. A new scroll supersedes that position. Run `npm.cmd --prefix app run test:resize -- --replay --zoom` with the Codex fixture below to check pane zoom, window growth, restore and live follow in both fixtures. The combined history, live, TUI, replay and zoom run passed 42 checks (mxvaj9i5-ekvhh), including a continuation line 940 rows back that previously shifted one row on restore. All 59 viewport checks passed (mxvaj9r6-3im6c).

**Horizontal resizing.** With fixed height, Codex changed the line breaks inside a retained paragraph. Exact row matching dropped a reader from message 1504 to the oldest row, 8 px from the top (mxv169jb-if0n1). Keep the original anchor text through successive width changes. Prefer exact rows, then match across changed whitespace and line breaks, preserving blank separators and the original pixel offset. Up to 12 rows of context distinguish repeated continuation lines. A new reading position owns its own context.

Run `npm.cmd --prefix app run test:resize -- --horizontal` with the native Codex fixture described below. The full `--codex` run includes both 45-second width sweeps. At 850 px high, 4,805 resize requests with both panes live and 4,250 with one reading history preserved the live bottom and message 1504 at 14 px (mxv1bqre-ttvrz). Both panes stayed at 43 rows. All six modes passed in the combined run (mxv1etb3-vq50c), including 8,460 horizontal resize requests. All 26 default resize checks passed (mxv1ey4d-ze3t1), including restoring the correct paragraphs after two identical continuation rows merged into wider lines and split again.

A separate long-line test hit the 2,000-row limit during reflow (mxv1fexy-7vnr7). A single shrink from 98 to 39 columns also reached that limit before Codex redrew the same text. In a 60-second repeat, message 1552 held its offset and the live pane remained pinned through 1,777 observations each. Both settled at 964 rows (mxv1i0po-jagb4). Text actually removed from history cannot be restored from an anchor alone.

**Corner reversals during redraw.** With two live Codex prompts, reversing width and height independently for 40 seconds left both panes 5 px from the top and 17,216 px from the bottom (mxv0jf4x-lp901). Chromium can clamp the scroller at a temporary height and restore the original host height before the next observer callback. The two-pane reversal check in `test:resize -- --replay` reproduced a 155 px gap in both panes. On legacy streams, commit the scrolling element's height at fit time so intermediate layouts cannot move it. During synchronized output, wait for the new rows before positioning the input at the incoming cursor. This keeps the hidden input from extending the old frame's scroll range. All 25 resize checks passed, including tab return at both widths (mxv0pdkr-xldlf). The native test below passed 12,998 window changes, including 4,101 over 45 seconds of independent reversals (mxv0p6dx-f6pay). A separate 75-second run with longer lines and irregular turns stayed pinned across 2,149 observations per pane (mxv0px5v-1cu0k). Reflow temporarily expanded history to 1,745 rows at narrow widths. Both panes settled at 957 rows.

**Sustained window resizing.** In a 30-second vertical drag with two real Codex processes (mxuzx81p-6iijv), repeated child repaints inflated scrollback from 964 rows to the 2,000-row limit. Both panes reached the top, including one that started at the live prompt. A browser scroll event could report an intermediate clamp after another height change and silently switch live output to reading history. Keep the live pin across that event, deferred grid changes and synchronized redraws. For legacy streams with history, resize locally and send the latest grid to the child after 120 ms of quiet. Negotiated streams retain their ordered grid updates.

With `PLUG_TEST_CODEX_EXE` pointing to a local Codex executable, run `npm.cmd --prefix app run test:resize -- --codex`. The isolated test uses two Codex 0.179.0 processes with a loopback model and 1,600 numbered paragraphs per reply. It checks the live bottom in both panes, then the visible message and pixel offset in one reader alongside a live pane. It also checks peak scrollback and the settled grid. In a 60-second vertical run (mxv06atc-k6o6h), 8,497 size requests produced 2,619 observed grid changes per pane. Both stayed pinned and history peaked at 978 rows. A second 60-second test with larger height jumps and redraw pauses passed all 2,004 samples per pane (mxv0a5df-vjahv). The combined regression (mxv0a1kq-7ukn3) passed 30 seconds each of vertical, corner and mixed reader/live resizing. History peaked at 978, 981 and 986 rows respectively. Message 1311 held its 28 px offset.

**Vertical resize during history replay.** In isolated Windows Electron with two Codex 0.179.0 processes using `--no-alt-screen` and long local fixture replies, a synchronized erase of saved lines reset both tracked rows to zero during resize (mxuy4gc4-jax2z). Use the same text recovery as for horizontal resizing, falling back to the nearest three-row match if later output changed. Blank context alone cannot identify a row. Missing content keeps the normal eviction fallback. A new scroll takes precedence.

After the fix, 360 window height changes with 24 redraws per pane held rows 462 and 751 across 291 observations per pane (mxuy9uj0-mrcjm). Fullscreen Codex owned its scrolling and returned to the same message in both panes (mxuy7suv-vfcgh). The [resize checks](../app/scripts/resize-stress.mjs) cover growth and shrink while the live frame is held. Run `npm.cmd --prefix app run test:resize -- --replay` to hold a redraw across a resize, replace history with a shorter suffix and verify both visible lines, offsets and return to live output.

**Selection and focus.** At 1200×650 and 940×650, dragging from the first full history row moved the viewport from 1296 to 1285 px before the fix. Ignore Chromium's selection autoscroll inside the terminal. Dragging past the edge still scrolls. The [viewport suite](../app/scripts/qa-ui.mjs) checks selected text, unchanged scroll position, child mouse counts and scrolling beyond the top. Wait for the child's focus report before testing a redundant click. With delivery deliberately held for 350 ms, both widths passed the single-report and drag checks (mxuz80rg-8s5gr).

Concurrent Windows runs passed all 57 viewport (mxuz7hbh-vjhvj), 35 selection (mxuz7hbf-txv6e) and 23 resize checks (mxuz7hbe-pepgq). All 57 viewport checks also passed in a visible window (mxuz8pjn-7k7de).

#### Viewer and ConPTY checks

[Two viewers](../app/scripts/size-control.mjs) on source 0a7e36a passed silent resizing, focus handoff and one child report per geometry in mxub3h7l-i7pzi. Installed hc also reports 0.1.23 but lacks this feature. Use the pinned conpty.dll and OpenConsole.exe from scripts/fetch-conpty.ps1 for Windows tests. System ConPTY repainted rows on resize and lost history even without negotiation.

All 21 resize checks passed with the pinned pair in mxub1aqf-9nsjr. Selection passed in mxub20h7-vttog. Legacy selection and resize passed in mxub5iy4-ld4ez and mxub61xs-cp205. All 56 viewport checks passed in mxub48kc-2gj80 after waiting for rendered history before scrolling in the repeated-row fixture.

### 10 External automation

The [102-operation inventory](../app/src/shared/automation-parity.json) marks twelve operations unavailable. D-064 exempts three infrastructure operations and D-233 retires two hook operations. The seven remaining gaps cover an attached TUI surface, starting an agent in an existing shell, clearing a pane, reporting agent status and session identity, clearing reporting authority and releasing an agent.

Two additional commands, `agent.prompt` and `agent.send_keys`, are exposed but [refuse before writing](../app/src/main/automation-dispatch.ts). Ordinary pane input works, including in background Tabs. It cannot verify the selected conversation or [protect an unsent draft](https://github.com/herdrdev/herdr-core/issues/208) at delivery. Keep these operations distinct. Agent waits and aliases require native reports. Screen estimates support inspection and focus.

#### CLI command coverage

The [packaged Windows suite](../app/scripts/automation-check.mjs) compares results against the CLI schema and records outcomes by command. Run mxvjk7x0-c3bhn passed 75 checks across offline discovery, live and safe-mode dispatch, mutations, readback and stale targets on disposable profiles and two core endpoints. It recorded success for 104 methods and verified that both guarded agent input methods refuse delivery. PowerShell verified bare help, all 106 help entries, command help and the skill. [Right-click run mxvjk7p6-y6mgv](../app/scripts/terminal-right-click.mjs) verified menu and terminal routing with pointer events at 1280 and 720 px. The peer in this audit used a separate local core. Repeat on Unix packages and over real SSH.

#### Automation notifications

[Notification requests](../app/AUTOMATION.md#showing-a-notification) require renderer acknowledgement. Keep existing alerts and modal dialogs intact. Accept at most one request a second and forward only accepted requests to subscribers. A disabled route returns `disabled` without notifying subscribers or starting the rate limit. Opt-in completion and attention sounds follow the [desktop popup path](#notification-routing). Offscreen tests suppress desktop delivery and audio.

Herdr TUI fc0f99a5 src/app/api.rs checks busy before its one-second limit and sanitizes to 80 and 240 Unicode characters. Its headless/notifications.rs forwards semantic sound requests. Plug uses the existing four corner choices and reports a missing renderer through its unavailable error. [Packaged checks](../app/scripts/automation-check.mjs) mxum8te4-pq0ay exercised all four corners, wrapping, invalid requests, refusal reasons and subscriber counts at 1280 and 440 px.

#### Launcher inventory

The CLI lists agent integrations, live report counts and local recovery evidence. It no longer advertises launchers or hook installers.

#### Clearing a pane

Herdr TUI fc0f99a5 src/pane.rs and src/pane/terminal.rs clear the authoritative emulator under its write lock. The tests preserve wrapped input and unfinished VT sequences, leave alternate screens and their primary history alone, and forbid input to the child. Windows hc 0.1.23 exposes no clear operation in hc schema. Keep pane.clear unavailable until stock core can perform this operation across viewers. A local erase would reappear on reattach.

#### Background input

For pane.send_text and pane.send_input reuse the mounted stream or attach a temporary one without changing the grid. Recheck placement after attaching, write once and release the channel. [Core delivery tests](../app/tests/core-delivery.test.ts) cover late replies, cancellation, closure and rebinding. [Packaged run](../app/scripts/automation-check.mjs) mxuir8rn-ugl9s verified exact bytes in local and peer tabs with unchanged grid, unavailable viewport and unchanged focus.

Core can transfer viewer leadership on input. This does not reserve an idle shell.

#### Manifest publication

Windows hc 0.1.23 can report a direct process before its foreground identity. Probe mxuhzbi2-u60m0 saw the same PID first without a foreground record and then as its own leader. The manifest fixture (packaged run mxui0h7p-om06c) waits for that sample to avoid an identity change mid-request. Product identity checks still reject changes. A catalog scan can precede plugin startup.

Publish runtime provider changes from the same active commands as command.list, including withdrawal, settings changes and rollback. Packaged run mxufexfd-bhp6d verified withdrawal and restoration across reload, failed startup, disable and reactivation, plus command filtering on settings reload.

#### Waits and reconnects

Bind output waits to the original pane, core, peer and terminal creation time. Reject stale matches. Packaged run mxufmdf1-caqew checked core and visible text and closure. [Output wait tests](../app/tests/automation-dispatch.test.ts) cover registration races, cleanup, replacement and retryable disconnection, including core errors before snapshot refresh. [Packaged reconnect check](../app/scripts/automation-reconnect.mjs) mxujkg68-1656b observed both placements when a second Plug client transferred a pane while its peer was offline.

Local absence resolved during the interruption, unqualified absence timed out and the old placement was confirmed absent on reconnect. Retain public rows for comparison across unreadable documents on the same core and peer. Never infer closure from disconnection. Re-evaluate presence on each snapshot, including recovery to an empty document, and confirm absence only across readable machines in scope.

#### Subscriptions and window focus

[Pane subscriptions](../app/AUTOMATION.md) identify saved focus and native reports by machine, Space, Tab and pane. Snapshots include effective local geometry and public terminal bindings. [Focused surface](../app/AUTOMATION.md#plugin-panes) distinguishes a mounted plugin, terminal or Layout control from the selected shared pane. Report window focus separately and leave the surface null after blur.

Packaged mxuf50u5-sytam passed 62 checks covering terminal focus, plugin tab, dock, zoom, overlay controls, blur and plugin retirement. The renderer reports document focus without activating the OS window. Packaged mxuezejb-szjgn passed 61 checks including a filtered focus change, a native working-to-error transition and a local pane swap matching Layout export.

#### Event ordering and slow readers

[Event tests](../app/tests/automation-dispatch.test.ts) cover repeated IDs across machines, multiple bindings, report clear, same-timestamp changes and disconnection. They verify that subscription setup retains queued changes during renderer selection, rejects overflow, reports Space and Tab order and pixel sizing, deduplicates unchanged snapshots and identifies remote disconnects.

[Packaged automation](../app/scripts/automation-check.mjs) mxuekbsh-1jhub passed 58 checks including a Tab-filtered subscription receiving a move from a second client. [Slow-reader tests](../app/tests/automation-stream.test.ts) reproduced Windows disconnection after a small burst and a partial JSON frame. Count up to 256 events or 1 MiB per subscriber through transport acknowledgement.

On overflow cancel observation and finish the in-flight write before reporting events_lost if writable.

#### Transport and plugin panes

Windows named pipes and Ubuntu Unix sockets passed ordered bursts, paused readers at both limits, sustained load and blocked CLI output with an independent ping. Ubuntu ran the same bundled cases under Node 22.16.0 with node:test and a prebuilt CLI. Packaged Windows run mxuet44h-1b86t passed all 58 automation checks after the transport changes. [Plugin pane commands](../app/AUTOMATION.md#plugin-panes) follow Herdr fc0f99a5 src/app/api/plugins/mod.rs by targeting an existing pane for focus and close.

Packaged run mxudb42h-9wlh5 verified keyboard focus, preserved the active control, rejected stale IDs after reopening, retired IDs on disable and reported unavailable slots in recovery. Packaged run mxudinlu-l15py targeted the Layout's local tab, right dock and zoomed dock by contribution and optional item ID, checked stale targets and preserved shared pane selection.

Herdr's terminal-backed popup and split placements remain unavailable. See src/app/api/plugins/panes.rs. Local tools never create a shared terminal.

#### Client surfaces

client_shell.surface.set remains unavailable. Herdr src/api/server.rs rejects ordinary requests. src/server/headless/surface_interest.rs binds screen delivery, geometry control and a projection revision to a persistent TUI connection. Plug CLI requests have no such connection. [Packaged run mxug1mbg-rbiu0](../app/scripts/automation-check.mjs) compared live and offline inventories and checked CLI and wire errors for seven missing operations and three D-064 exceptions.

Herdr fc0f99a5 src/server/headless/endpoint_requests.rs and tests/surface_interest.rs bind client_shell.surface.set to a negotiated attached viewer, its input, geometry and projection revision. Plug's automation connection has no viewer. Retain the explicit capability gap.

#### Notice dismissal

[Notice dismissal](../app/AUTOMATION.md#dismissing-plugin-notices) routes to one enabled plugin. Herdr fc0f99a5 src/app/api.rs checks version for release notes and version plus ID for product announcements. The provider owns the current notice, stale rejection and seen state. A disposable plugin verified both dismissals, stale and repeated requests, absent and competing providers, and visible notices at 1240 and 540 px.

Plug ships no notice feed.

#### Detection lifecycle

Manifest list and reload use the enabled Harness Support plugin. A controlled executable with Codex-style output verified working, a blocker while another Space was focused, provider disable and re-enable, native OSC takeover and removal. Captures at 1240 and 730 px showed a single blocked row and matching pane and tab indicators. A PowerShell fixture ran a cmd shim and a Node script in turn.

The CLI and sidebar dropped both agents on shell return despite retained prompt text.

#### Space and pane metadata

[Space metadata](../app/AUTOMATION.md#temporary-space-metadata) follows Herdr TUI src/metadata_tokens.rs and src/app/api_helpers.rs. Keep expiring tokens and per-source sequence numbers in the Plug instance. Run mxug1mbg-rbiu0 verified updates across CLI clients, expired one key independently, ignored a stale sequence and confirmed the shared document stayed unchanged.

[Pane metadata](../app/AUTOMATION.md#temporary-pane-metadata) follows Herdr fc0f99a5 src/app/api/panes.rs and src/terminal/metadata.rs. The packaged check verified temporary fields across a pane swap and cleared them without changing the shared arrangement. Use a shared sequence per source for tokens and presentation and retain the most recent visible field across sources.

[Dispatcher tests](../app/tests/automation-dispatch.test.ts) cover movement, expiry, replacement, native agent changes and late reports. Renderer snapshots expose [local presentation](../app/MODDING.md) separately from native status. Desktop propagation (04) and hook-source ownership remain unavailable.

#### Input routing

[Pane input routing](../app/AUTOMATION.md#pane-right-clicks) follows Herdr src/app/api/panes.rs and src/client/shell/mouse.rs for configured right clicks. The default Layout keeps unconfigured terminal behavior. Other Layouts opt in. Packaged automation mxu8rzzd-3xql0 verified that recovery mode reports routing unavailable and rejects the request.

#### Codex integration

[Integration coverage](../app/AUTOMATION.md#harness-coverage) distinguishes a disconnected machine from zero reports. Packaged automation checks verified both retired methods are unavailable and the hooks file remains absent. Unit coverage excludes finished terminals and keeps Windows test results local.

#### Agent aliases

Agent aliases follow Herdr src/app/agents.rs and src/terminal/state.rs. The Agent Detection plugin stores profile-local names independently of shared pane titles. Require a fresh report and bind each name to the core, peer, terminal, creation time, PID and harness. [Provider tests](../app/tests/agent-names.test.ts) cover collisions, clearing, reload, stale owners and storage failure.

Packaged Windows run mxu7fe8n-5hbmj resolved named reads, focus and waits, refused mixed selectors, retained the alias across provider disable and enable, and rejected lookup after close. A process can host multiple conversations. Names cannot authorize input or recovery.

#### Pane names and copy queries

[Pane naming](../app/AUTOMATION.md#pane-names) uses the shared block title (04). The packaged CLI set and cleared a name under a local layout override without changing focus or terminal binding. Recheck the binding on conflict. [Copy queries](../app/AUTOMATION.md#retained-text-queries) follow Herdr src/app/api/panes.rs and src/pane/terminal.rs. Packaged Windows run mxu6x8kt-cu3tc verified a wrapped search, continuation, punctuation motion, unchanged viewport and stale revisions.

[Grid tests](../app/tests/retained-text.test.ts) cover all ten motions, smart case, graphemes and a 1024-result window over 3000 matches. Pane clear still needs a parser-safe terminal primitive (08).

#### Editing scrollback

Follow Herdr src/app/api/panes.rs and custom_commands.rs for [editing scrollback](../app/AUTOMATION.md). Only export the focused pane's retained buffer, joining confirmed wraps. Use a local editor process and remove the private copy on exit. If startup fails, await cleanup before returning the error. The [delayed unlink test](../app/tests/scrollback-editor.test.ts) reproduced two competing removals after spawn failure and verifies a single cleanup.

Plug has no TUI editor overlay. Core replay limitations in 08 also apply here. Windows packaged run mxu6rtpn-huw9r exported over 300 rows to a test editor while scrolled up, preserved a live wrapped line and viewport, refused a different pane and removed the temporary directory on exit.

#### Agent views and plugin history

[Agent views](../app/AUTOMATION.md#agent-views) follow Herdr src/app/api/agent_view.rs and src/agent_view_eval.rs. Plug filters families in the active Layout and uses core status time for ordering. The packaged test covers source ownership, invalid replacement, panel reset and plugin retirement. [Audit](reviews/2026-12-19-delivery.md) confirms unavailable guarded input and missing methods.

Plugin logs follow Herdr src/app/api/plugins/mod.rs and runtime.rs with one record per command and a 200-entry bound. The [history tests](../app/tests/plugin-history.test.ts) check eviction, owner filtering and retirement. The packaged plugin link/unlink test registered a disabled folder, enabled it, reloaded a nested edit, ran cleanup on reload and unlink and verified both files remained intact.

A stale endpoint after a crash returns instance_unavailable and offline diagnostics still work.

#### Tab moves and pane transfers

The [packaged CLI](../app/scripts/automation-check.mjs) exercises title set and clear, theme and shortcut reload, plugin activation, action discovery and invocation, overlay dismissal and source preservation. It moved Tabs in both directions. A second packaged process with a separate profile observed both changes with identical pane and terminal bindings. Keep same-Tab pane moves local under D-036.

Use [pane.transfer](../app/AUTOMATION.md#move-a-live-pane-between-tabs) for a shared move within one machine to an existing Tab, new Tab or new Space. Preserve pane identity and terminal process. Recheck source and destination after conflicts, reject zoomed Tabs, and remove emptied source Tabs and Spaces in the same document write. [Desktop parity](../app/scripts/parity.mjs) mxujbqop-kuhla verified all three destinations with one live process and background focus.

[Packaged peer checks](../app/scripts/automation-check.mjs) mxujb4ej-g0fbt verified explicit focus, zoom refusal, a down split and detachment to a new Tab. [Transfer tests](../app/tests/automation-structure.test.ts) reject terminal replacement and rebinding on conflict.

#### Space moves and concurrent edits

For a single Space move, return target_gone if either endpoint disappears and moved=false for a valid no-op. [Conflict tests](../app/tests/automation-structure.test.ts) verify both missing endpoints and preservation of newer desktop fields after retry. Packaged run mxuiztxf-uzwe6 covered the CLI and 04 covers desktop ordering. Two packaged clients verified nonadjacent Space moves in caller order before a target and at the end, with focus and bindings preserved.

The conflict fixture retained concurrent inserts and desktop fields.

#### Processes and link activation

The packaged pane process-info command verified local and peer launch arguments and reads launch facts and the foreground leader where available. Core does not expose complete process groups. [Packaged run](../app/scripts/automation-check.mjs) mxucy949-btmcy verified foreground Codex shims, OMP package fallback, stale blocker suppression and row removal on shell return.

The [activation API](../app/MODDING.md#terminal-link-handlers) follows Herdr src/app/api/plugins/mod.rs. Try enabled plugins in ID order and their handlers in declaration order. Invoke the first matching advertised pane command with the URL and originating pane. Packaged checks cover precedence, disable, hidden panes, stale revisions, no match and unchanged focus.

#### Visible links and agent waits

The [visible link resolver](../app/AUTOMATION.md) follows Herdr viewport_link_regions in crates/ghostty-vt/src/lib.rs. Only plain URLs return inclusive display-cell ranges. The packaged CLI checks scrolling into retained history and back, unchanged focus and stale revision and viewport rejection. Agent waits reached live state and timed out cleanly. [Codex lifecycle checks](research/windows-session-recovery.md#codex-terminal-fallback) verify the first report before waiting because the composer can paint earlier.

Direct and PowerShell runs mxu7vsb9-idho0 and mxu7vsb9-o8yen each verified two live Codex reports in one folder, zero after fallback, and separate Check pane targets at 440 pixels after reviewing both 440 and 1280. Both shell PIDs remained unchanged. Agent waits return native errors by default.

#### Target identity and conversation changes

[Targeting tests](../app/tests/automation-dispatch.test.ts) guard wait, focus, get, explain and read against reused addresses and peer replacement. Native OSC 7501 reports carry the local core ID and the remote peer ID where applicable. A delayed report from a replaced core or peer cannot authorize a command, even with matching pane, PID and creation time. Listing marks superseded reports stale. Wait checks the reported turn and timestamp as well as the state so a previous idle result cannot satisfy a newer turn. Agent aliases identify terminal instances. The Codex switch test in 11 confirms that one instance can serve multiple chats without reporting every transition. The disposable per-prompt observer in 11 supplies no atomic input guard.

The provider sets agent get's session ID to null for OSC 7501. [Independent checks](research/windows-session-recovery.md#codex-switch-identity) in mxue7mbx-jofml and mxue7mbx-vniyp found no full next-session ID in the underlying status or default title after /fork, /resume and /new.

#### Layouts and remote agents

[Automation](../app/scripts/automation-check.mjs) exercises the same estimated blocker through agent get, the Agents pane and notification focus across Spaces. A Layout without agent panels reproduced a missed alert. Packaged run mxuan9xy-we06k verified the alert before switching back to the default Layout at 1240 and 730 px, clicking to focus and reloading the provider.

The [portable CLI over SSH](../app/scripts/session-ssh.mjs) listed, created and opened a Linux worktree with a space in its path.

#### Screen estimates

For agents detected from the screen, allow agent.read and agent.focus by pane alongside get and explain. Bind detection to the live placement, core, peer, terminal creation time, process and foreground PID. Invalidate the estimate on native takeover. Keep waits, names and input independent of screen estimates. Packaged run mxuc56f3-blicb read recent output without switching Spaces, focused the detected pane, verified visible output and refused wait and rename.

Unit tests reject replaced peers and processes and discard a read on native takeover.

#### Manifest and hook checks

The manifest list and reload operations expose per-agent override status, cached versions, last check and failures. Packaged run mxud4yga-yy0x0 applied a Rust class intersection in both an override and cached Codex rules and rejected a lookahead. Packaged run mxucr7xa-min52 verified cache fallback and override priority. Packaged run mxucdcpd-se9ft verified a live Codex override, unchanged rules for the other 21 agents, fallback on an invalid regex, and restoration after deletion.

The Codex hook now checks foreground arguments through pane.process_info.

#### Recovery advice and upstream delivery

The [manual picker fixture](research/windows-session-recovery.md#manual-codex-picker) checks the displayed command and conversation history after restart. [Packaged Codex runs](../app/scripts/codex-prompt-native.mjs) mxumlnsl-4x4ux (direct) and mxumlnt4-xyuja (PowerShell) verified manual recovery advice disappeared during a foreground Node task, remained available for the adjacent shell and returned after exit on both launch paths (06).

Even a verified caller can be a shared server acting for another pane (11). [Codex delivery tests](research/herdr-notes.md#upstream-prompt-delivery-tracker) passed 6/6 on core source 8789776 and 0/6 on installed core. Both report 0.1.23 and lack conversation and draft guards.

### 11 Harness discovery

**Accepted (D-233).** The [desktop skill](../app/skills/plug/SKILL.md) is read on demand. No automatic prompts, launch interception or agent profile edits. New local Windows terminals get `plug` on PATH and PLUG_CLI. Use `"$PLUG_CLI" --skill` on Unix to preserve the login PATH. Existing shells keep their original environment.

After build and portable, run [plug-skill.mjs](../app/scripts/plug-skill.mjs). Windows runs mxurg3k0-n73to, mxurg5b2-zkh22 and mxurg6bz-x296w checked CLI resolution, verified caller, space and tab creation and the new terminal in the desktop for isolated dev, shared-profile dev and portable builds. [Discovery tests](../app/scripts/harness-discovery-check.mjs) passed offline lookup, OMP direct and shell requests, resume, custom instructions, terminal input, background splits and stale caller refusal. [Claude recovery](../app/scripts/claude-recovery.mjs) takes an isolated Claude binary directory and remains separate.

The [Windows CLI check](../app/scripts/plug-skill-probe.cjs) runs inside disposable harness profiles against the packaged CLI. It checks `PLUG_HOME`, `PLUG_CLI`, guide content and the caller returned by `plug context` against both pane and terminal IDs. Only test fixtures supply hooks. A loopback server checks that existing instructions remain and the guide stays out of the prompt. Run [Codex](../app/scripts/codex-prompt-native.mjs) with `--lifecycle --turns` and again with `--shell` using `PLUG_TEST_CODEX_EXE`. Run [Claude Code](../app/scripts/claude-recovery.mjs) with the isolated binary directory. Codex 0.179.0 (mxurtq28-g626i, mxuruqgh-hrqdk) and Claude Code 2.1.352 and 2.1.353 (mxurt1gv-h9gwa, mxurtdra-lzb5m) resolved distinct callers from the same folder.

**Historical evidence before D-233.** The launcher and hook checks below describe retired behavior.

#### CLI guidance and Claude versions

The shipped skill distinguishes background PTY input from guarded conversation delivery (10). The [shipped skill](../app/skills/plug/SKILL.md) distinguishes native reports required by agent wait from visual estimates. [Interactive Claude tests](research/windows-session-recovery.md#manual-claude-picker) verified direct and PowerShell reporting, shell fallback and manual selection on 2.1.352 and 2.1.353.

Packaged runs mxukcr7y-frr2e and mxukcr7z-vk8uj confirmed one introduction on fresh launches of both versions alongside the user instructions and hook. The resumed conversation contained no duplicate. The settings preview lists both versions.

#### Gemini startup risk

Gemini 0.74.1 passed six Windows headless probes. SessionStart caused an unsolicited model request on empty stdin. BeforeAgent runs per prompt. Packaged Windows integration.list reports the risk and keeps guidance manual.

#### Kilo and Qwen launchers

Seven local startup definitions existed. [Kilo Code 7.10.0](research/herdr-notes.md#startup-mechanisms-and-parity-inventory) accepts launch-local instructions on Windows. Packaged kilo run tests mxuh3gf2-kj077 (standalone) and mxuh4cdo-2z99r (npm entry point) verified direct and PowerShell prompts, existing project and config instructions, --continue and explicit inline configuration at 1280 and 680 px.

Qwen Code 0.30.6 passed direct and PowerShell print requests, resume and custom append on Windows in mxue1u6m-o0xsf with a local model stub. Both home and project instructions reached the model.

#### Pi and OMP checks

The [packaged OMP check](../app/scripts/harness-discovery-check.mjs) passed with 19.7.0 and an offline fixture for direct and shell startup, resume, caller targeting and preserved instructions. The recovery fixture verified one copy of Plug guidance in fresh Pi 1.10.0 and OMP 19.7.0 interactive requests. The same script with --recovery pi (mxuaowo3-jyg8d) and --recovery omp (mxuaowo6-otgrk) also verified completion focus after recovery (07).

Remote startup remains manual.

#### Windows Codex startup

**Release checks (D-225).** Runs mxupgc4t-dbt45 and mxuph2q6-xcbnm kept the actual managed hook installed through core restart and manual selection of the older chat in the same directory. Captured loopback model requests included the existing developer and user instructions and one introduction before and after resume. The other chat's prompt stayed out. Uninstall preserved a foreign hook. Direct and shell `--hooks` runs mxupeat4-1gksc and mxupfblx-p9ici also passed explicit resume and fork checks. Shared-server runs mxupgerx-jclnx and mxupgumz-7f9bx supplied no guidance.

Runs mxupdxcc-8vsos (2.1.353) and mxupea2h-52gi7 (2.1.352) verified the startup panel, direct and PowerShell prompts, existing hook output, manual selection after restart, preserved history and no duplicate introduction. Fixture instruction and configuration files remained unchanged.

Windows packaged runs mxu8gt7q-pvmcy and mxu8gt7t-q4tjm with --lifecycle --managed verified UI and CLI setup, Codex review, one introduction per fresh session and repeated removal preserving a later foreign entry. Use --shell for the npm path. These operations do not register recovery.

#### Conversation switches

Run test:prompt:native -- --lifecycle --hooks with PLUG_TEST_CODEX_EXE, then add --shell. Packaged 0.179.0 runs mxua1cud-ulscq and mxua1cue-tt15j used a disposable [review fixture](../app/scripts/lib-codex-hooks.mjs) to verify one introduction alongside existing instructions, exact prompt text, distinct IDs in the same folder and no duplicate guidance on explicit resume.

Captured model requests kept one introduction through /fork, /resume and /new. The fork inherited history, returning to the original excluded fork messages and the new chat started clean. SessionStart reported fork and startup but skipped the return to the loaded original. Without hooks mxu86cyi-1yc9i and mxu86cyh-s8w51 verified the default manual path. Replacing --hooks with --turns (mxu935pn-9xgws and mxu935pn-x1yni) verified UserPromptSubmit reported the original ID on return.

All four runs closed the test Space and reopened the exact fork by ID with only its own branch history.

#### Titles and session end events

The [--title-probe runs](research/windows-session-recovery.md#codex-switch-identity) observed six truncated session IDs before the next prompt across both launch paths. The [--ends fixture](../app/scripts/codex-prompt-native.mjs) pairs UserPromptSubmit with SessionEnd. Packaged runs mxuagrbn-ko2oi and mxuagrbn-5b8eq passed through the direct executable and PowerShell codex.cmd respectively, including explicit resume.

The latter launch path also passed --hooks in mxuagtlc-um1u6. No loaded session ended during /fork, /resume or /new. On /exit all three distinct IDs arrived with reason other, including the two inactive chats. Only the fixture observed session IDs. The shipped script stores none.

#### Shared servers and caller identity

Launcher version means tested guidance only. The shipped guide covers interactive hc delegation, shared Tab movement, process inspection and the limits of agent waits, including first-report timing and explicit errors. Codex 0.179.0 [shared-server checks](../app/scripts/codex-prompt-native.mjs) use --lifecycle --shared and optionally --inherited. Two clients connected to the same private Windows socket.

Both received the server's pane IDs in mxubtkwc-lebmf and the hook wrongly supplied guidance twice. Require a local dedicated codex.exe or codex.cmd foreground launch with --no-daemon.

#### Dedicated client checks

Skip guidance on missing evidence, server commands and remote clients. Both shared cases (mxubxw0m-7y9m3 and mxubxw0l-6suvy) withheld guidance from both model requests. Dedicated --hooks runs mxubxw0m-bfa4h and mxubxw0m-tynep retained one introduction on startup and /new, including after a PowerShell resume with a multiword prompt. The packaged --skill covers read and focus for screen estimates and warns against relying on shared caller IDs.

### 12 Space creation

**Accepted (D-272).** The default Layout picks a random sidebar swatch for each new Space. Exclude the last Space's current color and the preceding row on the same machine. Keep existing marks on upgrade and preserve choices across rename, reorder and restart. Manual choices may repeat.

[Color tests](../app/tests/space-colors.test.ts) covered each eligible swatch, legacy colors, manual overrides, reordering, batch creation and machine switches. [Workspace restore](../app/scripts/workspace-restore.mjs) mxv7rsdv-7a2rc verified the displayed color across restart and six further creations without consecutive repeats at 1280 and 680 px. The [sidebar suite](../app/scripts/sidebar-notifications.mjs) mxv7r4ms-lya82 exercised manual selection and rename.

#### Directory picker lifetime

On an isolated Windows desktop, background Cua run mxuqq0mf-kap26 opened Search > New space in folder and used the real Select Folder dialog. Windows returned the selected subfolder. Browse reopened there. Navigating up and canceling preserved both the form and saved history. Create space opened PowerShell in that subfolder. After restarting Plug, the Windows address bar still showed the confirmed location. The first run exposed a missing Desktop directory in the disposable profile. With that fixture corrected, mxuqv2ol-01i16 opened without a shell warning and confirmed a folder. After restart, Browse fell back to home while the folder was missing. Cancel preserved the selection and the next Browse returned there once the folder was restored.

[Directory history](../app/scripts/directory-history.mjs) mxuqlwg5-f9kc6 exercised New Space at 440 and 1280 px with a delayed substitute for the Windows dialog. Prevent duplicate Browse requests, path or machine changes and creation during selection. Closing the form discards late answers. Keep the draft and confirmed history on failure and cancellation. Retry, independent histories, restart and fallback after deletion passed. [Host checks](../app/tests/plugin-host.test.ts) verified a stalled folder check falls back to home after 1.5 seconds without erasing the previous selection.

Background Cua mxuqdm43-5xaps reproduced an internal IPC error in Search > New space in folder. Run mxuqk34a-sbpn7 verified recovery guidance after a simulated failure. The typed folder stayed in the form and the new Space and PowerShell prompt used that exact path. The Windows shell dialog was disabled in these runs.

#### Space choices and worktree safety

[Space color survived restart](reviews/2026-12-19-delivery.md). The [two-core fixture](../app/scripts/sidebar-notifications.mjs) verified per-machine drafts, invalid path refusal, branch selection and explicit creation, peer checkout and an unfocused remote split. The [junction test](../app/tests/worktree-provider.test.ts) intermittently refused removal as unavailable. Two full test runs captured Windows `ENOENT` while resolving `alias\sub`, an empty directory outside the Git tree. The fixture now checks out a tracked file in that directory and verifies the junction resolves before testing removal. All 15 parallel trials returned conflict for active folders and unavailable for an unreadable folder. Neither case dispatched removal.

Packaged automation mxuhy1ob-c3k5d passed. Sidebar mxuqjg8d-71rba verified stale checkout refusal and reopening the same checkout on its peer. Unresolved active paths prevent removal.

#### Removal revalidation

A separate regression test reproduced removal after a Space entered the checkout during junction resolution. Recheck the latest local Space, terminal and foreground folders before dispatching Git. Resolve newly observed paths once and refuse on further changes, disconnection, a replaced core or unreadable placement. This cannot lock out external changes after dispatch.

#### Browse and remote checkout

The [Browse test](../app/scripts/directory-history.mjs) verified per-purpose Electron default paths, cancellation, restart and fallback after deletion with only the OS modal replaced. The [SSH checkout](../app/scripts/session-ssh.mjs) opened a new Space with a live Ubuntu terminal in the exact worktree directory. Reopening it from the Space menu reused the terminal without duplication.

### 13 Desktop distribution

[v0.1.16](https://github.com/itsbreaded/plug/releases/tag/v0.1.16) shipped from `a37e17852ef2e84c952c63295cb93e9434abbafc`. The [Desktop release workflow](https://github.com/itsbreaded/plug/actions/runs/51191596744) built Windows x64, Linux x64 and Apple Silicon. Windows upgraded from v0.1.14 through Search and relaunched with the same profile. All 589 bundled files across seven groups matched the source. The Windows installer, blockmap, latest.yml, Debian package and Mac ZIP matched their GitHub digests. The installer size and SHA-512 matched latest.yml. The installed macOS public upgrade and real Keychain prompts remain open.

[v0.1.14](https://github.com/itsbreaded/plug/releases/tag/v0.1.14) shipped from `c33072b848bf401e02a04a6fcdbbcd140c9b34e5`. The [Desktop release workflow](https://github.com/itsbreaded/plug/actions/runs/51178013985) built Windows x64, Linux x64 and Apple Silicon. Windows upgraded from v0.1.13 through Search and relaunched with the same profile. All 587 bundled files across seven groups matched the source. The Windows installer, blockmap, latest.yml, Debian package and Mac ZIP matched their GitHub digests. The installer size and SHA-512 matched latest.yml. The installed macOS public upgrade and real Keychain prompts remain open.

[v0.1.13](https://github.com/itsbreaded/plug/releases/tag/v0.1.13) shipped from `972939b2536ff1b5d6bdf74378fd2371452ec91f`. The [Desktop release workflow](https://github.com/itsbreaded/plug/actions/runs/50895334329) built all three targets and upgraded Windows from v0.1.12 through Search using the public feed. Plug relaunched in the same app home after verifying 442 bundled files across seven groups. The installer, blockmap, latest.yml, Debian package and Mac ZIP matched GitHub digests. The installer also matched the size and SHA-512 in latest.yml. The Windows portable Files & Git media check passed JavaScript execution, isolation, independent plugin extension and Git-side previews. The installed macOS public-feed upgrade and real Keychain prompts remain open.

#### Packaging and installed upgrades

[v0.1.12](https://github.com/itsbreaded/plug/releases/tag/v0.1.12) shipped from `43305da9630578b0f416f7658a33a4b363ca400c`. Local spec, type, 472 unit, build, contract and boundary checks passed, along with isolated local and peer paste and plugin surface checks. The [release workflow](https://github.com/itsbreaded/plug/actions/runs/50596033431) built Windows x64, Ubuntu x64 and Apple Silicon packages. Hosted Windows installed v0.1.12 over v0.1.11 from Search via the public feed, verified 423 bundled files across seven groups, and relaunched with the same app home. The installer, blockmap, latest.yml, Debian package and Mac ZIP matched GitHub digests. The installer size and SHA-512 matched latest.yml. Installed macOS public-feed upgrade and Keychain remain open.

[v0.1.11](https://github.com/itsbreaded/plug/releases/tag/v0.1.11) shipped from `60ae66193be229706d391edbc4179b02d0362163` after the isolated Markdown picker and Windows portable gallery checks, 472 unit tests, type, build, contract, structure and spec checks passed. The [release workflow](https://github.com/itsbreaded/plug/actions/runs/50591337051) built Windows x64, Ubuntu x64 and macOS arm64 packages. The hosted Windows check installed v0.1.11 over v0.1.10 from Search via the public feed, verified all seven bundled file groups and observed relaunch with the same home. The installer, blockmap, latest.yml, Debian package and Mac ZIP matched GitHub digests. The installer size and SHA-512 matched latest.yml.

The isolated Windows portable gallery loaded the shared bundled controls and captured the local and peer workspace tour. [v0.1.10](https://github.com/itsbreaded/plug/releases/tag/v0.1.10) shipped from `72da8bfb6778e7c5501bfead7f66fb8eb4f5ebaa`. All five asset digests passed and the installer matched latest.yml. The [tagged workflow](https://github.com/itsbreaded/plug/actions/runs/50558484560) installed from v0.1.9 and stopped at the bundle comparison because the verifier checkout lacked generated files. Both verification workflows now generate the expected files before comparison. The [standalone hosted verification](https://github.com/itsbreaded/plug/actions/runs/50559170338) clicked the Search bar update button, installed v0.1.10 from the public feed over v0.1.9, verified 311 bundled files and preserved user mod files, and observed relaunch with the same home. The published tag and assets stayed on the original shipped commit. The installed Apple Silicon public-feed upgrade and real Keychain remain open.

[Windows and Unix evidence](distribution.md#desktop-v019) covers specific release paths. The portable builder now checks the exact Electron version in Node mode so the runtime probe cannot open the default desktop profile. [Ubuntu public upgrade](research/plug-app-verification.md#linux-public-update-and-authorization) mxuhll8v-gpdsv verified interactive PolicyKit text authorization, installed 0.1.8 to 0.1.9, profile retention and CLI reconnection after adding the missing libatomic1 dependency.

The Debian build now declares CLI, audio and graphics runtime libraries.

#### Test prerequisites

Check test dependencies before starting a disposable core. Ubuntu mxuhrdmx-qmw3v failed on missing Electron without leaving a socket or core state. With dependencies installed, mxuhtk5g-shhcw passed packaged shell reattachment.

### 14 Subagents

#### Placement and ownership

[Placement, peek and exit passed](reviews/2026-12-19-delivery.md). Bind peek, placement, park and explicit kill to the core, terminal birth and peer identity. Prefer the current matching pane. A reused alias reached terminal.keep before the fix. The replacement fixture now refuses before writing. Core mutations remain address-based after preflight.

#### Replacement and reconnection

The [two-core transport check](../app/scripts/helper-peer.mjs) passed peek dismissal, offline refusal, reconnect, placement and return with the same PID, stale peer rejection and targeted kill. A third isolated core reused the peer alias and terminal IDs. The stale kill was refused even with the replacement birth time and the new helper stayed live. The sidebar test verified that a labeled branch gains a placement and survives an ancestor kill with its children.

#### SSH lifecycle

[SSH run](../app/scripts/session-ssh.mjs) mxubjraz-cekfj verified peek, disconnect refusal, reconnect, tab placement, return to the previous terminal, PID preservation and targeted kill. Explicit SSH kill reached the hidden child and grandchild while preserving a Space-labeled sibling and its child. Run mxubnk2i-yvglh verified a Windows caller, Ubuntu child, reverse parent lookup by PID and ordinary tab close.

The child ended and its independent descendant survived without a stale helper row.

## Research and verification, oldest first

1. [Herdr reference notes](research/herdr-notes.md) — herdr-core, herdr TUI, herdr-app desktop home, and MultiAgent source evidence.
2. [Windows terminal spike](research/windows-terminal-spike.md) — terminal engine and image workflow experiments.
3. [Plug app verification](research/plug-app-verification.md) — dated implementation evidence, test results and limitations across releases.
4. [Windows session recovery fixture](research/windows-session-recovery.md) — native OSC 7577 coverage and remaining placement checks.
