# Plug app verification (2026-12-16)

## Plugin notifications

2026-12-18, D-166 (05, 07). Offscreen Electron run plug-plugin-notes-mxsogs1a-dpzda with a disposable core passed [plugin-notifications.mjs](../../app/scripts/plugin-notifications.mjs). Two plugins shared a local event ID, received deliveries, and kept separate sound choices. A simulated agent completion reached a subscriber. A plugin toast focused the requested pane. Search, disable, stale sender rejection, listener removal and preference restoration passed. Screenshots at 1280 and 620 px show both plugin controls. Contract plug-contract-mxsogs7m-8nmx6 and plugin host plug-plugin-host-mxsogs8y-2chdw passed. Offscreen mode suppresses native delivery. Outstanding Windows check: send a targeted plugin event with Plug unfocused, confirm a single chosen sound, then click the Windows notification and verify pane focus.

## Portable test configuration

**Unchanged scope (04)** 2026-12-18. Removed developer-specific paths, anonymized historical examples and made SSH fixtures take an explicit test target. Local isolation refusal, both missing-target refusals and the contract checks passed. Terminal identity, placement and the delivery state are unchanged. No remote host was contacted.

## Live terminal titles

2026-12-18, D-155 (04, 05, 07), Windows working tree based on bf0c239 with concurrent command palette changes. `hc schema` lists title changes in events.subscribe. In an isolated four-second probe, `hc events --json` delivered 46 title events while the pane header, Agents row and palette showed about five changes each. Plug ignored title events and sampled the list every 800 ms.

After the change, `node app/scripts/terminal-title.mjs` used a disposable core and offscreen Electron with a Codex-labelled fixture emitting numbered OSC titles every 80 ms. In plug-title-rate-mxsl7a0q-odswl each surface showed 22 distinct values in two seconds at 1300 px and 23 at 940 px, always increasing. Screenshots are in the run's screens directory. The fixture measures delivery and rendering of title text, not real model generation. The terminal title unit test covers split UTF-8, duplicate suppression, remote routing, clearing, a concurrent poll and isolation from workspace broadcasts.

Build, typecheck, 152 unit tests, contract including kernel boundaries, palette.mjs and sidebar-notifications.mjs passed. Title-only events update mounted labels. Search indexing and tooltips still use regular snapshots.

## Space agent counts

2026-12-17, D-146 (07). Isolated Electron run plug-jira-mxsjg0s1-xporq verified transparent count backgrounds on active and inactive Spaces at 220 and 420 px sidebar widths. The counts stayed beside their Space names and Jira badges remained right aligned.

## Title bar menu dismissal

2026-12-17, spec 07. The regression check detected that the title-bar strip remained a native Electron drag region while a Tab context menu was open. In offscreen Electron, sidebar-notifications.mjs run plug-sidebar-mxsjam5j-eb86b verified that a click within that strip closes the Tab menu, an open Space Color submenu with its parent, and the Agents sort popover. It checked restoration of the drag region and menu dismissal when the window loses focus.

## Space row close

2026-12-17, D-144 (05, 07, 12). Isolated run plug-sidebar-mxsj29d6-5gzok found no direct Space row buttons and closed an inactive Space through its context menu and confirmation while retaining the active checkout. Run plug-jira-mxsj2esv-gqrl4 checked right-aligned badges with the inline Close control removed at 420 and 220 px sidebar widths. The first badge now takes the remaining margin.

## Jira and Space rows

2026-12-17, D-151 (05, 07). Before the fix, enabling Ticket statuses increased both rows from 30 to 31 px and moved the second row down 1 px. Isolated Electron run plug-jira-mxskbcp5-nhsyv compared row tops, heights and name positions with statuses on, off and restored at 220 and 420 px sidebar widths. Both rows stayed aligned with 19 px badges.

2026-12-17, D-143 (05). Isolated Electron run plug-jira-mxsiywby-58l1m captured Dev Testing and Main Development on inactive and selected rows at 420 and 220 px sidebar widths (1280 and 680 px windows). With synthetic agent counts the test measured a 7 px gap after the name, 19 px badge height and at most 8 px from the right row edge. Both sample statuses fit while long names truncate. The click and tooltip checks still pass. Build, typecheck, all 132 unit tests and the kernel contract passed.

2026-12-17, D-136/D-137 (05). [Jira](../../app/packages/default-bundle/mods/jira/main.js) uses the ordinary plugin lifecycle, settings panel, encrypted secrets and broker. The herdr port exposed three gaps. A sidebar panel could not reach individual rows, a disabled list alone could not represent a new opt-in on upgrade, and plugins lacked an HTTPS browser action. The [authoring guide](../../app/MODDING.md#space-row-contributions) documents the shared solutions. Space snapshots lack branch names, so Jira uses the existing local and remote command APIs. A disconnected machine or missing Git falls through to Tabs.

[Isolated Electron test](../../app/scripts/jira.mjs) plug-jira-mxsisfnc-857j0 used a disposable core, existing empty disabled list, synthetic tickets, mock HTTP and captured browser requests. Verified default-off discovery, connection, encrypted secret reuse, independent feature and suite switches, 403 handling, hover text and clicks without Space selection. The second plugin rendered a custom button beside the badge. Its render failure and reload left Jira intact. Switching to a Layout without the slot and back restored both contributions with an attached terminal. Captured sidebar and settings at 1280 and 680 pixels. [Unit tests](../../app/tests/jira.test.ts) cover precedence, remote branch fallback, duplicate keys, refresh, late results and rejected URLs. No real Jira account, external browser or SSH host was exercised.

## Workspace restore

2026-12-17, D-141 (04–07), Windows working tree based on 6d5827e. Shared-profile development previously created a new view and browser storage per launch. The renderer also dropped pending writes on shutdown and erased focus and zoom for machines absent from early snapshots.

From app/, `node scripts/workspace-restore.mjs` passed in offscreen Electron with two disposable cores (plug-restore-view-mxsicghn-4ehz8). Six launches verified a clicked pane in the middle Tab, a final resize immediately before close, pane zoom, sidebar width and collapse, expanded Idle and folded local and peer machines with browser storage cleared. Used `hc kill` and `hc rm` on the fixture endpoint only. Removing a zoomed pane while closed, its sibling while open and the remaining terminals in the Space while closed restored the previous pane, Tab and Space respectively. The survivor filled the workspace without a warning at 1300 and 940 pixels (screens/survivor-*.png).

Build, typecheck, contract including kernel boundaries, sidebar-notifications.mjs and mod-surfaces.mjs passed. Unit coverage distinguishes a missing binding from a terminal without a reported folder, checks promotion and retained mod panes, and tests separate dev and installed views across runtime directories. No live owner profile was launched. A restart also restored the selected plugin tab, sidebar divider and Agents scroll offset. All 128 unit tests passed.

## Context menu scrollbars

2026-12-17, spec 12. Isolated sidebar-notifications.mjs run plug-sidebar-mxsib7av-axoiz verified that the Space menu has zero scrollbar gutter while all items fit. Adding Git actions to an open menu near the bottom makes it scrollable and preserves the anchor, row positions and keyboard focus.

## Flat menus and color swatches

2026-12-17, D-140 (07, 12). Isolated sidebar-notifications.mjs run plug-sidebar-mxsi6n6m-x0fpx verified flat rows in Graphite Aqua and Cyberpunk, a 36 px swatch column with no visible labels, direct selection, and an outline on the chosen swatch. Changing theme hue updated the visible swatches while the menu was open. Captured the default theme at 940 and 620 px and both alternate themes at 620 px. Repeated the isolated sidebar check with only these changes in plug-sidebar-mxsi9gy4-4to16. Build, 126 unit tests and the boundary contract passed in the separate checkout.

## Tab actions and cascading context menus

2026-12-17, D-139 (05, 07, 12). Isolated sidebar-notifications.mjs run plug-sidebar-mxshz7tv-l40i9 verified Rename and Close on inactive Tabs, New Tab using an inactive Tab's live working directory, and a plugin action nested two levels deep. Space Color opened on hover and with Right Arrow. Left Arrow returned focus to Color. The parent menu stayed in place as Git actions loaded and while Color opened. At 620 px wide the submenu flipped left, stayed inside the viewport, and accepted a direct color selection. Saved themed screenshots of the tab menu and both submenu directions.

## Git feature settings

2026-12-17, D-138 (05, 10, 12). The isolated settings-check.mjs run plug-settings-mxshdw13-bpwvu verified the Worktrees setting at 1280 and 680 px. Turning Worktrees off kept Git active and hid its commands from the palette and automation discovery. Direct invocation was unavailable until Worktrees was enabled again. Worktree menu unit tests verified that disabling the feature skips Git discovery and stops stale menu items from opening the dialog. The isolated sidebar-notifications.mjs run plug-sidebar-mxshei6j-514vm verified the base Space menu while Worktrees was disabled and exercised local and remote worktree actions after re-enabling it.

## Search bar application update

2026-12-17, D-135 (07, 13). The isolated settings-check.mjs run plug-settings-mxsguou6-90phn verified the icon in the Search bar and rail, click routing, progress, retry and absence of the update toast at 1280 and 680 px. Updater unit tests used the 6.8.12 interface and verified check-only behavior, download on click, duplicate prevention, retry and the silent install-and-relaunch request. The hosted Windows release check covers the published installer and checks for relaunch on builds with the new button. End-to-end installer verification is pending a hosted release run.

## Credential restart

2026-12-18, D-154 (05, 06, 11). The bundled harness guide, starter README and authoring guide identify the optional storage APIs. Run `node app/scripts/credential-restart.mjs` after building. With a disposable home and verified separate core, plug-credentials-mxskv0iv-laobd reproduced the missing Jira token on the second shared dev launch. Moving userData alone left the wrapped Windows key in sessionData. Persisting both in the private profile fixed it. Run plug-credentials-mxsky0aa-cnuk9 passed four Electron launches. Each profile reused its saved token with the input empty against a simulated Jira endpoint, restored a password, preference and JSON data, and kept both test secrets out of plaintext JSON and logs. The standard profile had no dev token. Jira and mod surface runs plug-jira-mxskyjf1-e3igp and plug-mod-surfaces-mxskywpz-ov6or passed. No real credentials were used.

[Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) uses Windows DPAPI. Other applications running as the same user are within the trust boundary. Previous per-launch credentials are not imported automatically.

## Shared development profile

2026-12-17, D-134 (06). With the checkout-local marker enabled, plain npm run dev from the repository root opened a disposable stand-in for the installed profile and connected to that profile's core. Run plug-dev-mxsgin1a-3nlsr read and updated the shared settings, seeded its private view from the shared view, and preserved the shared view on write. Its Chromium lock and automation endpoint were separate. Closing dev left the shared core running. Run plug-dev-mxsgio4p-sq6hx verified that npm run dev -- --isolated bypasses the marker and starts a distinct core. Both runs exited without cache errors.

## Sidebar drag controls

2026-12-17, D-152 (07). Isolated Electron run plug-sidebar-mxskhxfo-h697v measured equal panel heights and 5 px row insets at 264 and 190 px sidebar widths. Forcing overflow in Spaces kept both row widths equal. Run plug-settings-mxskh30j-bi0s6 verified the removed Appearance control and search result were absent and the sidebar shortcut still worked. A first drag run timed out on expansion. The background rerun of sidebar-drag.mjs passed collapse, expansion and resizing at 1400 and 940 px.

2026-12-17, D-133 (07). The isolated `app/scripts/sidebar-drag.mjs` run checked both sidebar states at 1400 and 940 px with a live terminal. Each header exposes Search and Settings. Dragging collapsed, expanded and resized the sidebar, and reduced motion disabled the width animation.

## Side-by-side development

2026-12-17, spec 06. With installed Plug running, launched `npm run dev` with an offscreen window and checked the Vite renderer over CDP. Run plug-dev-mxsg3s6c-25151 connected to the core ID in its own isolation manifest. Electron exited normally, the wrapper stopped the isolated core, and the installed Plug processes remained alive. The dev console had no Chromium disk or GPU cache errors.

## Plug Startup Instructions name

2026-12-17, D-129 (07, 11). The isolated app run plug-settings-mxsf5zt8-ljlgu passed Settings search, the plugin info dialog, and Escape focus return with the new display name. Captured the dialog at 1280 and 680 px and checked for horizontal overflow. Build, kernel boundary contract and 121 unit tests passed.

## Harness Support description

2026-12-17, spec 11. An isolated Plug window and core rendered the revised startup-instruction description in Settings > Plugins > About Harness Support. Verified the copy and checked for horizontal overflow at 1280 and 680 px in plug-description-mxsf4kye-offnk. Build and kernel boundary contract passed.

## Harness Support popup

2026-12-17, D-124 (07, 11). A DOM observer in settings-check.mjs recorded the open dialog growing from 300 to 490 CSS pixels in plug-settings-mxsda679-n1tk9. With startup coverage read once per plugin activation, plug-settings-mxsdau1k-jjv5o recorded one height through display of manual guidance. Checked the preview at 1280 and 680 px. In the isolated Windows portable run plug-guidance-mxsdbcth-0mv0b, startup-guidance.mjs clicked the plugin info button and found Claude Code and manual guidance together on the first open mutation. The measurements cover layout changes, not GPU frame timing.

## Long recovery lists

2026-12-17, D-120. Isolated recovery-list.mjs run plug-recovery-list-mxscpi6j-unooo exercised the recovery list component with 253 synthetic panes, a long plugin description and an unbroken folder name at 1280 × 800 and 440 × 540. All rows rendered together. Checked all four status labels, compact row height, the final row, fixed header, no horizontal overflow and dismissal. The settings-check.mjs run plug-settings-mxscplfn-b53vj also verified the bundled report with a disposable terminal.

## Settings refresh stability

2026-12-17, D-118. Before the fix, machines-check.mjs observed Refresh unmounting a host that was present in both scans. Isolated run plug-app-mxschkqb-jzbd4 passed the real config change and checked a deliberately delayed scan, stable focus and form position, a failed scan with retained rows and a successful retry to an empty list. Captured 650 and 1280 px views. The remote update fixture passed. In settings-check.mjs run plug-settings-mxsci02o-dacsc a paused plugin activation kept its active revision text and Reload focus until the replacement was ready. Diagnostics already replaces results on success.

## Plugin information

2026-12-17, D-116. Isolated settings-check.mjs run plug-settings-mxsbwg7e-ez4kx verified all row icons, an enabled fixture with settings, the same popup from the settings header, a saved field after dismissal, disabled static information, Escape focus return, search, live theme change and both bundled reports. Captured 1280 and 680 px. Packaged startup-guidance.mjs run plug-guidance-mxsbw6kc-owkyx reached the exact introduction from the info icon and passed all 26 request checks. This replaces the older gear route for read-only reports.

## Harness notification titles

2026-12-17, D-107. Isolated app/scripts/sidebar-notifications.mjs run plug-sidebar-mxsatv66-hr9m2 showed “Codex finished” alone at 1120 and 620 px and verified click-to-focus and dismissal. Tests in terminal-notes.test.ts cover done, blocked, error, exit, missing app, aliases and remote routing. Windows receives the same title and empty body. Native banners and Windows activation remain unverified because background tests suppress OS notifications.

## Startup guidance

2026-12-19. Run `node scripts/startup-guidance.mjs --qwen <isolated node_modules/.bin>` from app after building portable Plug with @qwen-code/qwen-code 0.30.6 installed separately. Run mxue1u6m-o0xsf passed with one introduction on each fresh print request, at most one on --continue with prior messages present, and none with an explicit custom append. The test uses a localhost model stub. Set QWEN_HOME and QWEN_RUNTIME_DIR explicitly before launch. An initial Windows run with HOME and USERPROFILE alone wrote test history and usage to the real profile. The corrected fixture checked both disposable QWEN.md files in the requests and on disk.

2026-12-17, Windows, hc 0.1.23. Built with `npm.cmd --prefix app run build` and scripts/build-portable.mjs in a private packaging directory. Ran `node app/scripts/startup-guidance.mjs <portable folder> <Claude directory> <Copilot directory> <OpenCode directory>`. Local npm Pi and Codex were on PATH. The other binaries came from temporary unpacking of @anthropic-ai/claude-code-win32-x64@2.1.352, @github/copilot-win32-x64@1.0.128 and opencode-windows-x64@1.19.6 with npm pack --ignore-scripts. The ordinary PATH had only VS Code's Copilot shim, no working Claude CLI and no OpenCode. No global installs.

Run plug-guidance-mxsajfsr-zl007, core b6e847c59728d60ec2a869c5a41ae31e, captured 26 loopback requests in disposable profiles. The fixture checked the Settings → Plugins → Harness Support gear, exact preview, 27 integration rows and screenshots at 1280 and 680 px. Launch columns count introductions in the actual first task request, excluding OpenCode title generation. Resume checked prior user text on both routes except OMP (direct only). All launches were local through the packaged app. PowerShell ran without profiles.

| Harness | Direct | PowerShell | Explicit resume | Evidence and limits |
|---|---|---|---|---|
| Pi 1.10.0 npm | 1 | 1 | 0 | Print and interactive initial tasks (interactive with project resources disabled), existing AGENTS.md and extension marker, explicit custom append passed through. |
| Claude Code 2.1.352 | 1 | 1 | 1 retained | Print mode, existing CLAUDE.md and SessionStart hook marker. Plug supplied no second append. |
| Copilot CLI 1.0.128 | 1 | 1 | 0 | Standalone print mode, offline custom provider, existing instruction directory remained active. |
| OpenCode 1.19.6 | 1 | 1 | 0 | run mode with an existing instruction file. The CLI adds a missing schema field itself. Fixture includes it up front for byte comparison. |
| Codex 0.178.0 | 0 | 0 | 0 | Native exec and npm shell exec, resume --last. Existing global and developer instructions survived. Untrusted hook marker absent. Separate -c probe replaced the developer instruction. Interactive startup remains manual. |
| OMP 19.7.0 | 1 | 1 | at most 1 | Packaged harness-discovery-check.mjs, plug-discovery-mxsajl1w-gt7mi. Custom append preserved. |

The tests compared fixture instructions, hooks and configuration after launch. No model services or user tasks were needed. Manual fallback for Codex, other versions, custom launchers, unsupported modes, other shells, remote launches and all [remaining inventory](herdr-notes.md#startup-mechanisms-and-parity-inventory) entries: ask the agent to run `plug --skill` in a local portable pane or share that output. Run remote operations from the local CLI with the machine selected. If a resume lacks context, share the same guide. No automatic claim for in-session switches or retained shells.

`node app/scripts/session-recovery.mjs` passed separately in plug-session-mxsajpoq-ozblm, including stable placement, restart, replacement, shell child and separate core checks. This tests core recovery with reporters. The conversation checks above use explicit harness resumes. Verify real parked-core recovery per harness separately, including exact identity and absence of duplicate input.

## Command palette

2026-12-18, D-153 (07). Run `node scripts/palette.mjs` from `app`. Isolated Electron run plug-palette-mxsky07c-elo4c used two local Spaces with identical synthetic terminal titles. At 1280 and 680 px it distinguished panes by parent, navigated across Spaces by Space, Tab and pane, exercised empty results, Escape, arrows, click and Enter, and captured the results and focused font-size input. The font value and Git Worktrees checkbox stayed unchanged. Theme hue, Diagnostics, the command palette shortcut and the Git field received focus. Settings search reached Notification sounds.

The initial font jump lost focus to the overlay's default focus handler. The renderer now respects focus established inside the overlay. The test checks focus across two animation frames. The Settings and pane-focus suites passed, including contributed commands and New tab. The pane-focus check now targets Notification sounds directly after D-152 removed the neighboring checkbox. Remote SSH was not exercised.

## Settings search

2026-12-17, D-098. Machines previously matched only a layout description on a clean profile. Isolated app/scripts/settings-check.mjs run plug-settings-mxs9hyfw-o9trv verified all six page names, Machines from Key Bindings, Enter navigation, reordered words, mixed case, punctuation, no matches and opening a specific shortcut. Screenshots cover 1280 and 680 px.

## Compact session folders

Superseded by D-096. This record describes the retired browser prototype.

2026-12-17, D-095. In the shared checkout with the in-progress Harness Support plugin, app/scripts/session-folders-ui.mjs (plug-folders-mxs950wr-a7oz5) verified the Cyberpunk theme at 1280, 680 and 440 px, wrapping, validation and clearing a draft when switching harness. The isolated Windows session-history-check.mjs run plug-history-mxs93z84-pefsu verified default and custom folders, remote filtering, removal and unchanged session files.

## Terminal font picker

2026-12-17, D-093. The isolated Windows run plug-settings-mxs91asy-ojbp9 (app/scripts/settings-check.mjs) captured Terminal and the open picker at 1280 and 680 px. Local font enumeration and matching character advances produced 15 fixed-width families. Verified search, Escape, Consolas, preview size, saved settings after reopening, and restoring Cascadia Mono at 14 px. If enumeration fails the picker checks common font names and offers system monospace. Isolated run plug-font-query-mxs926y5-f6l1m disabled local enumeration and verified five available families plus the system choice.

## Shortcut editor

2026-12-17, D-091. Isolated run plug-settings-mxs8kryg-s1joe (app/scripts/settings-check.mjs) captured six pages at 1280 and 680 px plus the narrow conflict warning. Verified no horizontal overflow or JSON editor, Escape cancellation, explicit reassignment, chord search, removal, adding a second shortcut, live sidebar dispatch and confirmed reset. app/tests/key-bindings.test.ts covers storage reopen and recorder normalization. Renderer contract plug-contract-mxs8klgh-lbi7e passed.

## Settings review

D-201. [Background check](../../app/scripts/background-check.mjs) `plug-app-mxtsor35-4xnl7` exercised Plain, Gradient, Image and a Layout gradient with Follow off and on. Plain suppressed inherited artwork. Without artwork only three choices appeared. Switching choices kept draft gradient and fit edits, Revert restored saved values, and leaving Settings discarded a second image. The saved image palette returned on restart. Screenshots cover 650 and 1280 px.

D-199/D-200. `plug-app-mxtshf4w-e52l8` toggled image colors, checked picker and palette visibility, retained the base theme and artwork, and restarted. Screenshots at 650 and 1280 px show the switch with the picker hidden. `plug-settings-mxtshf2e-llz1s` verified search, background above font, and matching preview fonts at 680 and 1280 px.

D-198. `plug-app-mxtsa2hk-jas1n` verified 5% opacity for newly selected images and gradients, removal of the scope selector, inheritance, client-wide live colors and restart at 650 and 1280 px. [Storage tests](../../app/tests/mod-surface.test.ts) cover saved opacity and obsolete keys. This supersedes the scoped behavior in earlier runs.

D-197. [Background check](../../app/scripts/background-check.mjs) `plug-app-mxts4zrq-ybg0a` selected Terminal background, previewed two images, discarded an unsaved change, switched themes and tested an active Space override and corrupt file fallback. Restart restored the derived accent. The user themes directory listing stayed unchanged. Screenshots cover 650 and 1280 px. This replaces the D-194 creation flow below.

D-196. The shared 11 px scrollbar left the font highlight 11 px short of the search field in the original run. With the scrollbar inside the menu inset, `plug-settings-mxtrzceb-nsxsv` measured zero offset on both edges at 1280 and 680 px and after filtering at 680 px.

D-195. Run `plug-settings-mxtrwhxk-y3p5s` checked the section order and compared computed font family and size in both samples before saving and after restoring defaults. Screenshots at 1280 and 680 px show the draft Consolas 15 px in both sections. The image and restart exercise `plug-app-mxtrwhxc-yhpgg` passed.

2026-12-18, D-193/D-194. The isolated [settings run](../../app/scripts/settings-check.mjs) `plug-settings-mxtrjwbh-e30ez` checked Appearance search, font changes, defaults and legacy navigation. [Discovery](../../app/scripts/appearance-discovery.mjs) `plug-appearance-mxtrlzur-v8c3z` verified the seven categories and live theme switching. [Image theme run](../../app/scripts/background-check.mjs) `plug-app-mxtrjt6f-m7sbe` loaded a local PNG, previewed its palette at 650 and 1280 px, checked the new user JSON, switched away and back and restarted with the theme and image. Machine and Space settings survived. No terminal remount was needed. The file input used CDP in a disposable app home.

2026-12-17, D-096. The isolated `node app/scripts/settings-check.mjs` run `plug-settings-mxs9exbf-84k3c` opened Session Restoration independently and verified the recovery status of a kept pane. It confirmed Browse sessions was absent and used the palette entry **List harness startup coverage** without arguments to load the local report. The run captured both settings and coverage views at 1280 and 680 pixels. The separate Windows recovery fixture passed across two disposable core endpoints.
2026-12-17, D-094. In `plug-settings-mxs909ui-otaun`, `node app/scripts/settings-check.mjs` opened a plugin’s settings gear, rendered its custom panel beside its declared field, saved that field, and verified disabled-plugin guidance and keyboard focus return. The test captured 1280 and 680 pixel views with no horizontal overflow. In `plug-history-mxs909tk-9908f`, `node app/scripts/session-history-check.mjs` reached Session folders through the Harness Support gear, captured it at 1280 and 440 pixels, and verified the existing session-browser path.

2026-12-17, D-089. The isolated app/scripts/settings-check.mjs run plug-settings-mxs8bdsv-7wkyu captured each category at 1280 and 680 px in its screens directory. No content area overflowed horizontally. Terminal font sample, wrapping, narrow navigation and About details were visually inspected after adjustments. The Appearance and Machines checks and renderer contract passed.

## Appearance file discovery

2026-12-17, D-088. Run node app/scripts/appearance-discovery.mjs. Isolated run plug-appearance-mxs831vx-rjh94 checked six settings categories, legacy disable flags, live addition and selection of both file types, removal of both active files, effective fallback selections, Plugin toggles and rejection of other toggles. Folder clicks were intercepted at the Layout API to verify userLayouts and userThemes without opening Explorer. The run captured 1280 and 680 px views. Renderer contract, zero-mod recovery and the pane focus regression passed.

## Pane focus animation

2026-12-17, D-102. Isolated pane-focus.mjs run plug-focus-mxs9yku5-3ch5e verified Trace on a fresh direct terminal click after the prior animation finished. Hide direct pane clicks started unchecked at 1280 and 680 px. Checking it suppressed direct animations while navigation continued to animate. The test also verified saved choices, header clicks and None. Supersedes the D-101 default below.

2026-12-17, D-101. Isolated pane-focus.mjs run plug-focus-mxs9wo6i-9dtpr verified that Hide direct pane clicks starts checked, clearing it enables terminal and header animations, None preserves the choice, and checking it again suppresses direct clicks while directional navigation still animates. Both values persisted on disk. Captured Appearance at 1280 and 680 px. This replaces the unchecked default observed under D-090.

2026-12-17, D-090. `node app/scripts/pane-focus.mjs` passed in isolated run `plug-focus-mxs8i3b0-ik4cx`. A fresh profile selected Trace, displayed **Hide direct pane clicks** unchecked, and animated indirect navigation with Trace. The fixture also verified explicit animation selections, direct-click opt-in and None. It captured the settings at 1280 and 680 pixels.

2026-12-17, D-087. Isolated run plug-focus-mxs7sbys-ia7kz verified three Appearance groups, live theme selection, sidebar and sound toggles, zoom increase and reset, and the focus checks below. Inspected Cyberpunk with Trace at 1280 and 680 px in the run’s screens directory. Both widths kept the preview and selector together without horizontal scrolling.

2026-12-17, D-086. Isolated run plug-focus-mxs7pqrj-bj0o2 of app/scripts/pane-focus.mjs checked the unchecked default, saved opt-in, terminal and header clicks with both settings, and suppression under None with the preference retained. Appearance screenshots at 680 and 1280 px are in the run’s screens directory. Build and renderer contract passed.

2026-12-17, D-085. Run node app/scripts/pane-focus.mjs with the built app. Isolated Electron run plug-focus-mxs7j12o-ana3w verified the default, all settings and previews, persisted choice, no effect for None, direct terminal/header presses, directional focus, Agents across tabs, renderer notification activation, a new tab from the palette, repeated address focus, cancellation and Paper Light accent use. Screenshots under app/.runs/plug-focus-mxs7j12o-ana3w/screens cover 680 and 1280 px. An earlier run also checked Cyberpunk. The native Windows notification-center click remains separate. Build, renderer contract and zero-mod recovery passed.

## Worktree plugin boundary

2026-12-17, D-084, Windows working tree. Isolated sidebar run `plug-sidebar-mxs75a97-05jhq` verified the three built-in actions with Git disabled, live re-enable on an open menu, dialog retirement on disable, stable focus during discovery and local and peer checkout flows. Inspected full and 560 px screenshots. Packaged automation run `plug-automation-mxs750gn-9u3ba` checked unavailable live methods and refused list while disabled, re-enable, local and remote worktree operations and zero-mod structural commands. The peer runs on the same Windows host. Cross-host SSH remains open. Build, typecheck, portable packaging, kernel contract, plugin lifecycle, 109 unit tests and seven spec checks passed.

## Machines settings

2026-12-17 follow-up. After an owner-initiated update reported install_failed, read-only hc machine ls showed the affected remote connected on 0.1.23, matching local hc. The underlying exit cause remains unknown. No reinstall was attempted. Tests simulated a transient list error, reconnection, stale version, disconnected target and changed identity. Isolated run plug-app-mxs6ss8j-cmmkj checked the verified message and removal of Update with a simulated reconnect at 1280 px, plus the machine list at 650 px. A disposable real-host test remains open.

2026-12-17, D-083. The [isolated Electron check](../../app/scripts/machines-check.mjs) verified a dedicated pipe and core ID, duplicate aliases, Refresh after changing a disposable config, empty target validation and 1280/650 px screenshots. The simulated remote rows showed Update only for the older build and reported success on click. Run plug-app-mxs6hmjj-3nmqn stored the screenshots under app/.runs. [Unit tests](../../app/tests/machines.test.ts) cover address filtering, version comparison, command selection, failures and registry RPCs with doubles. Build, typecheck and renderer contract passed. No live machines were changed. Next use a disposable older SSH host through ProxyJump, update it, and verify version convergence and terminal survival.

Continuation of the [Windows terminal-engine spike](windows-terminal-spike.md) into the production `app/`: migration to the
chosen stack, default bundle, mod runtime/live edit, local + remote OMP image workflows,
shared-app-name parity with isolated herdr-app, recovery/safe mode, and portable build.

Owner constraints kept: herdr-core is never patched/forked; reference repos read-only; every live
test used a fresh isolated app home + dedicated core pipe/session/state dir + hello/core-id check;
the owner's default core/terminals/Spaces and SSH host default core were not attached to or
modified; OS clipboard was saved/restored by tests; remote tests stopped only their dedicated
`HC_SESSION` and removed their `/tmp/plug-omp-*` temp dir (plus the disposable stock OMP binary).

## Pinned versions and environment observed

| Component | Version / value |
|---|---|
| Host | Windows 10.0.26300 x64 (Git Bash; Node v26.13.1, npm 11.6.4) |
| Electron | 45.7.0 |
| electron-vite / Vite | 6.0.0 / 8.4.4 |
| TypeScript | 7.0.2, `strict: true`, `noUncheckedIndexedAccess`, `noImplicitOverride` |
| React / react-dom | 19.3.1 |
| Vitest / Biome | 5.1.2 / 2.6.11 |
| Ghostty surface | `@wterm/dom` 0.6.1 + `@wterm/ghostty` 0.6.1 + `@wterm/core` 0.6.1 (libghostty-vt WASM) |
| chokidar / htm / pngjs | 6.0.1 / 3.1.1 / 7.0.0 |
| herdr-core `hc` | 0.1.23, protocol generation 1 |
| herdr-app desktop | 0.1.23 installed (isolated window + isolated `HERDR_APP_HOME`) |
| Stock OMP local | 19.7.0 installed |
| Stock OMP remote | SSH host installed 19.3.0; test also downloaded stock 19.7.0 Linux binary into the disposable remote temp dir |
| SSH target | `test-remote` (configured in `~/.ssh/config`; `hc`/`omp` in login-shell `~/.local/bin`) |

Runtime defaults observed in isolated runs: Electron `45.7.0`, core `0.1.23`, protocol
`generation=1`, `automatic_input=true` on terminal attach.

## Initial continuation commands run

```sh
cd app
npm install
npm run typecheck
npm test                     # 4 files / 15 tests passed
npm run lint                 # biome check: 0 errors (warnings remain; see notes)
node runner.mjs verify       # isolation + framed hello/core-id
node runner.mjs refusal      # 4/4 refusal cases -> results/isolation-refusal.json
node runner.mjs contract     # boundary + default layout -> results/contract.json
npm run test:live            # live edit, broken save, layout/plugin crash -> results/mods-live.json
npm run test:zero            # --safe-mode zero-mod boot -> results/zero-mods.json
npm run test:omp-local       # results/omp-local.json
npm run test:omp-remote      # results/omp-remote.json
npm run test:parity          # results/parity.json
npm run test:prod            # results/prod-path.json
npm run test:portable        # results/portable.json
```

`app/results/` and `app/.runs/` are git-ignored; retained reports/screenshots were left there for
inspection. The default-bundle theme/layout files were restored byte-for-byte after live-edit tests
(`git diff`/hash checks); test-only user layouts/plugins were deleted in `finally` blocks.

## Initial continuation pass/fail matrix (observed)

| Area | Check | Result | Evidence |
|---|---|---|---|
| Stack / static | `tsc --noEmit` strict | PASS | clean |
| Stack / unit | Vitest framing/core client handshake, isolation verifier, doc-tree, theme+bundle | PASS | 15/15 tests |
| Isolation | app-home/pipe/session/state checks; hello/core-id; stop isolated core | PASS | `results/isolation-refusal.json`, `runner.mjs verify` |
| Isolation refusal | missing manifest, default-looking pipe, unverified endpoint, core-id mismatch | 4/4 PASS (exit 2 `ISOLATION_REFUSED`) | `results/isolation-refusal.json` |
| Renderer boundary | no Node/require/process/fs; narrow `window.plug`; default layout boots | PASS | `results/contract.json` |
| Terminal / core | real terminal create, attach, first paint, prompt input, command output | PASS | `results/omp-local.json`, `results/parity.json`, `results/cua-session...` |
| CUA GUI core | real Electron window; click New space, fill name, Create space; click terminal, type + Enter -> `CUA_TERMINAL_OK` in terminal | PASS | `results/cua-plug-initial.png`, `cua-plug-space.png`, `cua-plug-terminal.png` |
| CUA GUI shell | hotkey Ctrl+Shift+P opens palette; filter "Paper Light" + Enter switches theme; Ctrl+Shift+E splits pane (two Terminal panes); Settings modal + Machines tab | PASS | `results/cua-plug-light.png`, `cua-plug-split.png`, `cua-plug-settings.png`, `cua-plug-settings-machines.png` |
| CUA live edit | edit bundled `themes/light.json` accent live while app is running; accent updates immediately; restore updates back | PASS | `results/cua-plug-live-edit.png`, `cua-plug-live-edit-restored.png` |
| Live edit bundled | bundled theme JSON live apply/restore; bundled default layout JS live reload with same terminal instanceId/attached marker | PASS | `results/mods-live.json` |
| Broken save | invalid active layout JS keeps previous working layout + error banner + terminal instance/content alive; fixing file reloads live | PASS | `results/mods-live.json` |
| Layout crash | layout component throws at render -> kernel recovery shell; terminal still attached with same instance and output | PASS | `results/mods-live.json` |
| Plugin containment | top-level throw -> plugin error reported, shell + terminal alive; panel render throw -> boundary error, shell + terminal alive | PASS | `results/mods-live.json` |
| Zero mods | `--safe-mode`: recovery shell with no layouts/plugins/themes; create terminal via kernel action; input/echo works inside recovery | PASS | `results/zero-mods.json` |
| OMP local image (Windows, OMP 19.7) | explicit Ctrl+V via real key handler -> composer thumbnail pixels (virtual box), Enter -> mock model saw image (`hasImage`), transcript image pixels, scroll wheel/PageUp, zoom/split live-surface same emulator + resize, fresh reattach new emulator reconstructs image | PASS (7/7 checks) | `results/omp-local.json`, `omp-local-{startup,composer,transcript,split,reattach}.png` |
| OMP remote image (SSH host isolated core + disposable OMP 19.7) | `machine.add` target `test-remote` session `plug-rem-*`; remote space/terminal; Ctrl+V -> `terminal.put` path paste -> composer pixels; Enter -> remote mock model saw image + transcript pixels; scroll; zoom/split same emulator; fresh reattach new emulator reconstructs image | PASS (9/9 checks) | `results/omp-remote.json`, `omp-remote-{startup,composer,transcript,split,reattach}.png` |
| OMP remote installed 19.3 (observed limitation) | same flow with the installed remote OMP executable 19.3.0 | Composer thumbnail PASS, model saw image PASS, transcript inline image FAIL (19.3 renders only a `📷 #1` chip in sent transcript); scroll/move/reattach mechanics PASS but no transcript pixels reconstructed | observed during run; no code change to owner install; remote test uses disposable 19.7 for full acceptance |
| Shared-app parity (data + CLI) | isolated herdr-app desktop connected to same isolated core: herdr-app sees Plug space/terminal; Plug sees herdr-app-created space/terminal and attaches it; close in either app propagates; Plug local pane swap/zoom/weight does not change shared doc or herdr-app `ls`/local files; neither app changed the other's app-home files | PASS (8/8 checks) | `results/parity.json`, `parity-herdr-plugspace.png`, `parity-plug.png`, `parity-plug-herdrspace.png` |
| Shared-app parity (cua-driver GUI) | real isolated herdr-app window (pid identified from spawn, separate from owner's window) shows PlugCuaParity/terminal; cua click "+" creates empty space `plug` -> Plug sidebar shows `plug`; cua click "+" -> Terminal creates second powershell terminal -> Plug Agents shows `t3 running`; cua click tab close X in herdr-app -> Plug Agents drops `t3`, leaving `t1`/`t2` | PASS | `results/cua-parity-herdr-plug.png`, `cua-parity-herdr-after-close-welcome.png`, `cua-parity-herdr-menu.png`, `cua-parity-herdr-created-terminal.png`, `cua-parity-plug-sees-herdr.png` |
| Production launch path | launch built app without `--app-home` using `PLUG_HOME` + isolated `HC_SOCKET`: appHome=PLUG_HOME, isolated=false, connects isolated core id, default layout boots | PASS | `results/prod-path.json` |
| Portable build | `npm run portable` builds `dist/Plug-win32-x64/Plug.exe`; launch with isolated endpoint+PLUG_HOME: boots default layout, connects core, creates terminal, outputs `PORTABLE_OK` | PASS (3/3 checks) | `results/portable.json` |

### Failure layers observed and fixed during the work

- **File URL WASM path:** initial built renderer failed to load `/ghostty-vt.wasm` under `file://`; fixed by resolving `./ghostty-vt.wasm` relative to the renderer document. Dev/HTTP and built app both initialize.
- **Async focus race:** terminal input was ignored because `surface.focus()` ran before async WTerm init completed and no focus frame was sent after attach; `TerminalManager` now stores `focusRequested` and focuses/sends FOCUS after attach. Confirmed `PLUG_SMOKE_OK` echoed.
- **Terminal key handling:** global/terminal chords were skipped when WTerm's hidden `<textarea>` was the event target; changed kernel key catch to treat targets inside `.terminal-surface` as terminal focus (so Ctrl+V paste-image, Ctrl+Shift+E etc. work).
- **U=1 overlay lifecycle:** WTerm rewrites grid children/renders; the virtual placeholder layer could be detached so only fallback glyphs showed. `ensureVirtualLayer()` reattaches the layer before each render; local/remote OMP thumbnails/transcripts now render real pixels (`composerVirtualBoxPixels`, `transcriptVirtualBoxPixels` > 150).
- **Kitty image stability:** `node scripts/kitty-placeholders.mjs` checked an isolated Electron terminal. Initial live output, four fitted width changes (89 → 49 → 77 → 49 → 89 columns), and a child redraw retained the same emulator, visible image pixels, and blank placeholder text. Scrollback kept the glyphs hidden. Replacing the emulator after the image had scrolled into history replayed text but delivered zero image payloads or virtual canvases from a producer that did not retransmit. This is distinct from OMP's redraw behavior and does not establish atomic, flicker-free intermediate frames during resize.
- **Reported OMP resume:** A disposable copy of the reported remote session loaded four image payloads on a new `omp --resume` launch. Its latest retained image placement had a canvas in scrollback, above the live viewport. A subsequent fresh attach to the same running process at its preserved grid replayed two virtual placements but zero image payloads, so both placements were blank. No placeholder glyphs appeared in the sampled frames. This distinguishes a fresh OMP process regenerating graphics from a fresh Plug emulator replaying terminal state.
- **Restoration verification:** After retaining known image payloads across an in-process emulator replacement, the same preserved-grid OMP replay again delivered zero image payloads but rendered both retained placements with no missing-image entries or placeholder glyphs. The one-shot Kitty fixture also verified actual restored pixels in scrollback, without a child redraw.
- **Exact dashboard screenshot on resume:** The earlier probe checked other placements, not this WebP. At a 67-column pane, remote OMP 19.3.0 reproduced the blank screenshot even with the referenced blob copied: the received stream contained the image data but literal blank rows instead of Kitty Unicode anchor cells at the screenshot. With a disposable OMP 19.7.0 binary, the same session and pane rendered the dashboard pixels in a 67×17-cell placement. This is a producer-side omission, distinct from Plug's in-process reattach cache.
- **Installed OMP update:** On 2026-12-16, the standalone remote OMP on `test-remote` was updated from 19.3.0 to the verified release 19.7.0 (backup `~/.local/bin/omp.pre-19.7.0`). The built-in updater failed path resolution, so the downloaded binary was version-checked before atomic replacement. With the installed binary, the exact dashboard probe rendered a 67×17 placement with no missing images. No live terminal was closed or modified; subsequent resumed processes use the installed release.
- **Cold-launch image restore:** Plug logs for the reported resumed session showed a fresh app process attaching with history replay after the image had already been received by the previous process. The prior in-memory cache could not survive that restart. `node scripts/kitty-placeholders.mjs` now restarts the full Plug host against the same retained herdr-core terminal and verifies restored image pixels. `node scripts/replay-omp-resume.mjs <ssh-alias> <session-id> <line> <prompt>` verifies the reported OMP session both initially and after a fresh Plug process start.
- **Cold-launch empty panes:** Live Plug logs showed cold launch attaching `test-remote/t21` and `test-remote/t2r` at herdr-core's detached headless 200×120 grid, while the panes were ~65×47. The old remote startup-geometry rule preserved that 200×120 grid, leaving restored content above a blank tail scrolled into view. `world-service.ts` now treats exactly 200×120 as headless geometry and attaches at pane dimensions (while still preserving other remote grids). The same isolated session probe verified fresh fitting to 67 columns, visible restored image pixels, and no missing image entries after a cold host restart.
- **Short right pane after split cleanup:** Two pane-move/weight defects leave blank workspace at the edge. A shared document can contain a single-child split node with a stale fractional weight (for example 0.93); CSS `flex-grow` below 1 on the only child then fills only that fraction. Also, `detachPaneBlock` retained a split wrapper with zero children after repeated local moves, adding an empty flex slot. `SplitView` normalizes child weights to sum to 1 and local moves now drop empty split containers. An isolated probe with a weighted 0.5 single-child column verified 818px pane height in an 818px workspace; another replaying the reported tree and move-only layout ops measured two 583px panes filling a 1166px workspace with a zero-pixel right gap.
- **Remote mock helper:** SSH command initially encoded newlines as literal `\n` through JSON quoting and stdin heredoc; switched to base64-decoded remote bash scripts and embedded base64 file writes. Remote mock listens only on remote loopback; cleanup kills only its PID and removes its temp dir.
- **Parity test close arg:** closed spaces need `{machine, spaceId}`, not `{id}`; fixed and re-verified 8/8.
- **Remote OMP 19.3 vs 19.7:** no core/app fix can invent transcript graphics if OMP 19.3 only emits a camera chip for a pasted image; the isolated remote test downloads stock 19.7.0 Linux OMP into its disposable temp dir (3.6 s) and passes the full transcript-pixel matrix. The installed remote OMP was untouched.

## Shared-app-name semantics implemented (D-026)

- herdr-app desktop (0.1.23) shares terminals and the Spaces → Tabs → Panes tree through
  herdr-core's `herdr-app` document; verified by starting a fresh isolated herdr-app window against
  the isolated core and reading its `herdr-app ls`/window.
- Plug reads/writes that document via `doc.get`/`doc.set` with CAS retries and lists terminals via
  `terminal.list`; creation adds a live terminal + doc pane; closing removes doc entry + kills the
  terminal. Create/close propagation both directions is verified.
- App-local view (`view.json`): active Space/tab/pane focus, zoom, splitter weights, local pane
  swaps. Splitter resize/zoom/swap are not written to the shared doc and do not alter herdr-app's
  local files or layout. Structural split/tab creation writes the doc because the new terminal must
  belong to a shared Space/tab; this is the herdr-app behavior (the owner's "slight pane move" gap is
  covered by local weights/swaps/zoom). Layout mod selection, theme, settings, keybindings and
  plugin data are app-local in `~/.config/plug`; herdr-app keeps its own `HERDR_APP_HOME`.
- Raw `hc run --label herdr.space=... --label herdr.tab=...` adoption of terminals not present in
  the doc is not implemented in Plug (herdr-app has label-based adoption); Plug shows terminals via
  the shared document + `terminal.list`. This is listed below as unverified/not implemented.

## Cua-driver evidence

Cua-driver CLI was used against exact window pid/window_id targets on the Windows host. Owner's
Herdr window (pid 67548) was never targeted; the isolated herdr-app window (pid 51216) and Plug
window (pid 33212/636) were selected by their spawned PIDs.

- Plug: `New space` click -> modal `CuaDemo` typed via foreground SendInput -> Create space -> CUA
  terminal type `echo CUA_TERMINAL_OK` + Return -> CUA tree shows `Text "CUA_TERMINAL_OK"`; real
  hotkey Ctrl+Shift+P palette, theme switch Paper Light; Ctrl+Shift+E split -> two Terminal panes;
  Settings modal + Machines tab; live-edit accent visible in screenshot; files restored after.
- **Final post-edit rerun (after last code edit, 01:35):** fresh isolated Plug window (pid 36988, core id `6ebb159f…`) driven with cua-driver `run_steps` (named controls, foreground SendInput for terminal text): clicked `New space`, set Name `FinalCua`, clicked `Create space` -> Space + terminal `t1 running` appeared; clicked the terminal edit, typed `echo CUA_FINAL_OK` + Return -> fresh CUA tree showed `CUA_FINAL_OK` and a new prompt. Evidence: `results/cua-final-initial.png`, `cua-final-space-dialog.png`, `cua-final-space.png`, `cua-final-terminal.png`; isolated core stopped and Electron window closed afterwards.
- Parity: isolated herdr-app window screenshot shows PlugCuaParity + powershell; cua click `+`
  created space `plug` visible in Plug; cua click tab `+` -> Terminal created t3 visible in Plug
  Agents; cua click tab close X removed t3 from Plug Agents. Window interactions were done through
  cua-driver click coordinates; no synthetic DOM/app state injection was used to make steps appear
  done. (CDP was used separately for screenshots/state assertions and automated test scripts.)

## Unverified or not implemented in the initial continuation

This list records that run's limits, not current app status.

1. **Owner's live default herdr-core** was never connected to during verification (safety); production
   path was tested with `PLUG_HOME` + isolated `HC_SOCKET`. Default pipe name logic matches herdr-core
   0.1.23 Windows rule `herdr-core-<alphanumeric USERNAME>-<session>.sock`, not exercised live.
2. **Other SSH machines / ProxyJump** (work-laptop/work-vm) and remote herdr-core update UX were not
   exercised; only `test-remote` direct SSH isolated session was tested.
3. **Raw `hc` label-adoption** of terminals with `herdr.space`/`herdr.tab` labels outside the shared
   document is not implemented in Plug (herdr-app adopts them).
4. **Remote installed OMP 19.3.0** does not render inline transcript image pixels in this terminal;
   remote acceptance used a disposable stock 19.7.0 binary in `/tmp/plug-omp-*` (owner install
   untouched). Local installed OMP 19.7.0 passed with the installed binary.
5. **Text copy/paste and selection:** this run verified image paste/clipboard paths and their keyboard
   chords, not separate text/selection edge cases. See [terminal selection](../terminal-selection.md)
   for the later Phase 1 verification and remaining scope.
6. **Auto-disable after N crashes**, crash telemetry, and a full zip/export of plugin state are not
   implemented; errors are contained/logged and manual disable/reset/safe mode work.
7. **Plugin API breadth:** detached windows, arbitrary filesystem/subprocess APIs and custom key
   action registration are not exposed yet; panels currently use `sidebar.extra`/`status.right`.
8. **Existing live terminal surfaces retained their creation colors** in this run. The
   [live retheme follow-up](#unified-top-row-and-live-terminal-retheme-2026-12-16) closed this gap (D-037).
9. **Non-Windows packaging / installer / code signing / auto-update** not implemented; portable
   folder build is Windows-only, unsigned.
10. **Biome:** 0 errors; 29 warnings remain (useOptionalChain/unused/style on ported surface plus
    `!important` overrides needed for WTerm CSS). `npm run lint` exits successfully but is not
    warning-free.

## UI QA and polish follow-up (2026-12-16 morning)

Owner-reported issues fixed and additional QA:

- **Stuck minimal mode:** selecting a layout/theme that was in `disabledMods` left it disabled, so `setSettings({layout:'default'})` stayed on the fallback minimal shell. `Kernel.setSettings` now auto-enables an explicitly selected layout or theme; minimal's **Default shell** button and recovery actions recover without manual config edits.
- **Settings → Layouts, Themes & Mods crash:** an unescaped ``\`.js\```/``\`.json\``` hint inside a JS template literal caused `html(...).js is not a function` and threw the window into recovery. Fixed the hint text (plain words). `npm run test:qa` now opens every Settings tab and asserts no recovery/crash, covering this regression.
- **Bundled Notes plugin removed** (D-031); default bundle ships no plugin, `packages/mod-template/` remains the starter. Docs/tests/hints updated.
- **Sidebar redesign** per owner reference image/herdr: Spaces above (Machine → Space) and Agents below (Blocked/Done/Working/Idle), machine monitor/server icons copied from herdr, per-machine agent count + Add Space + status dot + collapse, per-space colored mark + count + close, pulsing space mark and spinner on working tabs/rows, Done click focuses and clears Done; counts hidden at 0. Agents are terminals with OSC 7501 status or known agent argv (regular shells excluded).
- **Window/top chrome:** frameless custom title bar (IPC minimize/toggle-maximize/close) replaces the OS title bar; removed bottom status bar, shortcut/help menu (key bindings now shown readably in Settings → Keys; `app.help`/palette open it), side-panel/main divider, divider below tabs, and the top-right space label. Kept Spaces/Agents divider.
- **Functional audit fixes:** pane swap now moves whole pane objects (identity/terminal mapping stays correct); failed/crashed layouts retry when fixed/reloaded; terminal errors clear on successful attach and survive fresh reattach; overlays take focus and block keyboard leaks (Settings/New space/Rename suppress shortcuts behind them); minimal layout renders its own palette/settings notice so overlays are never invisible; stale plugin errors clear when plugin disabled; invalid selected theme rolls settings back; palette skips failed plugins; blank new-space folder inherits focused terminal cwd.
- **New QA script:** `app/scripts/qa-ui.mjs` (`npm run test:qa`) runs an isolated app and checks: custom title bar/window maximize toggle, no status bar/top-right label/divider checks, no Notes plugin/shortcut helper, sidebar collapse, palette open/Escape, all Settings tabs + content, Escape close, key bindings in Settings, invalid-theme rollback, layout→minimal overlay close + minimal palette/settings, working/blocked/done→idle agent categories/counts/spinners/pulse, idle expand, machine collapse, pane swap identity, New-space modal shortcut suppression + blank folder cwd inheritance, Settings focus containment. Observed `results/qa-ui.json`: **36/36 checks pass** (including light/dark theme switch and Machines tab validation).
- **Re-verified after redesign:** typecheck, 15 Vitest tests, lint (0 errors), refusal, contract, zero-mod, prod-path, portable, qa-ui, mods-live (including new recovery reload of crashed layout), parity, OMP local and remote image workflows — all pass. Final CUA real-window run opened Settings → Layouts, Themes & Mods → Keys → Appearance without crash and created a Space via the UI (`results/cua-final2-*.png`).

### Branding and icon wiring (2026-12-16 morning)

Moved the supplied cloud-smile logo from `app/assets/logo-concepts/smile/cloud-smile-blue-square-large.png` to `app/resources/icon.png`. Generated `app/resources/icon.ico` (7 sizes: 16/24/32/48/64/128 DIB + 256 PNG) and `app/src/renderer/public/icon.png` (256px) with `npm run icons`. Wired the logo into the custom titlebar, loading/recovery marks, minimal layout, HTML favicon and `BrowserWindow` icon, plus `com.plug.desktop` AppUserModelId. Portable build copies `resources/` into the app payload and stamps `Plug.exe` with icon + Plug version metadata via pinned `rcedit@5.0.2`; PowerShell `VersionInfo` reports ProductName/FileDescription Plug, 0.1.0, and extracted exe icon matches the blue cloud-smile logo (`results/check-exe-icon.png`). QA now asserts the titlebar logo image loads at 256px and favicon is present (37/37 checks pass).

### Settings categories, search and overlay scrollbars (2026-12-16)

- Reworked Settings to match the multiagent reference: left category nav (Appearance, Terminal, Layouts & Themes, Plugins, Machines, Key Bindings, About), right pane with `Settings` header + `ESC to close`, search settings input (cross-section results with navigation), section descriptions and scrollable content; 960px max width / 75vh height.
- Added optional theme tokens `scrollbar`/`scrollbarHover` to SDK/validator/bundled dark+light themes, derived from foreground when omitted; applied to `--plug-scrollbar`/`--plug-scrollbar-hover` at the document root so all child surfaces/overlays inherit them. Terminal surfaces override the tokens from their own foreground.
- Global overlay scrollbar styling: 11px transparent gutter, thumb transparent at rest, low-opacity 6px rounded bar on element hover or `.plug-scrolling` (scroll capture listener adds class for 800ms); themed light/dark values verified.
- Terminal panes: `.wterm` scroll container switched to `overflow-y:auto; overflow-x:hidden`, exposing terminal scrollback scrollbar; scroll top changes via WTerm wheel handling and scroll events reveal `.plug-scrolling`.
- `npm run test:qa` now 43/43 checks pass, including scrollbar theme changes on light/dark switch, terminal scrollback overflow/overflow-y/scroll theming, and scroll reveal class toggling; screenshots `results/qa-settings-categories.png`, `results/qa-terminal-scrollbar.png`.

### Thin resize indicators and theme inheritance (2026-12-16)

Sidebar resize indicator changed from an 8px hover fill to a 1px line (transparent hit area retained); pane splitters changed from 2px/rounded 6px gutter lines to centered 1px lines full-length. Both use `--plug-resize` (rest) and `--plug-resize-hover` (hover/active), with optional theme tokens `resize`/`resizeHover` derived from border/accent. Added `themeCssVariables()` and applied the complete variable set both at `document.documentElement` and inline on `.plug-root`, so every rendered child/modal/terminal inherits the active theme reliably. `npm run test:qa` 45/45 checks pass (including `thinSidebarResizeIndicator`, `thinPaneResizeIndicator`, root resize variable presence and light/dark resize token change).

### Pane drag-and-drop directional split and center swap (2026-12-16)

- Added pane header drag gesture with pointer threshold, floating ghost, source dimming, Escape cancel and `elementsFromPoint` target detection (so floating toasts/overlays do not block drops).
- Drop zones: top/left/right/bottom half overlays labelled Split up/left/right/down; center whole-pane overlay labelled Swap panes. Breadcrumb no; panes only.
- Kernel `movePane(tabKey, source, target, direction)` records ordered `view.layoutOps` operations (move/swap) applied in the default layout after the shared doc tree; pane block IDs/content stay intact, live terminal emulator instanceIds survive remounts, and shared doc/layout is not mutated. Keyboard `pane.swap` now uses the same ordered layoutOps stream; legacy `view.swaps` still applied.
- `npm run test:qa` passes **51/51 checks**, including all five zone overlays/labels/rectangles, drag ghost/source dim, real top-split result with preserved emulator instances and active focus, center swap result with preserved instances, plus the existing settings/search/scrollbars/agents/pane-swap checks. Screenshots: `results/qa-drag-split-up.png`, `results/qa-drag-swap-center.png`.

### Unified top row and live terminal retheme (2026-12-16)

- Removed the effective separate titlebar row: window controls now overlay the top-right of the 38px unified row; sidebar top (`Search or run` with Plug logo as icon, Settings gear, sidebar toggle) and main tab bar share the same row/height like herdr; window drag regions on top bars with interactive controls marked no-drag; minimal layout bar aligned with 136px right padding for window controls.
- Root cause of stale terminal theme: `GhosttySurface` accepted its initial theme at construction and never pushed later updates into running WTerm/Ghostty core or DOM colors. Added `SurfaceTheme.palette`, color parsing, `GhosttySurface.setTheme()` calling `WTerm.setThemeColors` (core defaults + CSS theme vars + palette), updating element background/scrollbar vars and virtual layer; `TerminalManager.applyTheme()` updates every existing record; `Kernel.reconcileTheme()` calls `syncTerminalTheme` on initial load, live switches, hot-reloaded theme files and fallback. Existing emulator instanceIds stay unchanged.
- `npm run test:qa` passes **53/53 checks**, including `unifiedTopRow`, Plug logo in search trigger, and `terminalThemeRethemeLive` (existing terminal background `#0b0f14 → #f6f7f9 → #0b0f14`, cursor `#1f6fd6`, scrollbar var change, same instanceId). Screenshot `results/qa-sidebar-working.png` shows unified row.

### Taskbar icon, window controls and flush terminal area (2026-12-16)

- Taskbar icon: BrowserWindow icon now uses `resources/icon.ico` via `nativeImage` on Windows; dev runs use `com.plug.desktop.dev` AppUserModelId while packaged/portable runs keep `com.plug.desktop`, avoiding Windows grouping under the stale Electron shortcut/icon identity. `WM_GETICON` extraction from a running isolated window returned the 32x32 Plug cloud-smile logo (`results/check-window-icon.png`).
- Window controls input: topbar `-webkit-app-region:drag` no longer covers the control overlay; drag strips `.plug-topbar-drag` / `.plug-minimal-drag` occupy only empty bar space. Real cua-driver background clicks verified Maximize -> Restore button, Restore -> Maximize, and Close actually closing the isolated window.
- Terminal area: removed 6px workspace padding, pane borders/radii, splitter layout width/gaps and persistent splitter divider lines; flex splitters overlay 6px hit zones with zero net layout width and show a 1px accent line only on hover/active. Focused pane gets a 1px `var(--plug-accent)` border via an inset `::after` overlay. Per-pane adjacency/window-edge measurement sets four corner CSS variables: internal edges remain flat 0px, and only a corner whose both incident edges are outer window edges uses the 8px window radius. This keeps shared pane edges straight while window corners remain visibly rounded.
- `npm run test:qa` passes **55/55 checks**, including `terminalAreaFlushWithoutDividers` and `windowCornerFocusRadiusOnly` (zero padding/pane border/radius, pane rects flush to workspace edges and adjacent with no gap, active 1px non-transparent accent border, inactive transparent, splitter rest opacity 0). Screenshot `results/qa-pane-swap.png`.

### Terminal history viewport resume (2026-12-16)

This run covered attach, return and reconnect, not the later [focus-without-scroll regression](../terminal-viewport.md) (D-044).

Returning to a terminal showed unnecessary history and started away from both the live end and the previous viewport. The core was behaving as documented: `terminal.attach` paints the requested history (1000 lines for a cold surface), but viewer-side position and replay budget were wrong. A read-only herdr audit established the reference semantics: one emulator per terminal, viewport is runtime state, output is content-anchored, human input returns to the live end, resize preserves `from_bottom`, and a fresh viewer/repaint uses `history: 0` because it already owns the retained history.

- The first WTerm render after a history paint can settle at `scrollTop=0` (the top of loaded history), and the follow-output state is not stable across the initial render/reflow. Plug now restores a viewport after the first attach paint instead of relying on WTerm's initial follow flag.
- Capturing scroll only in React cleanup is too late: the pane host may already be detached. `TerminalManager` tracks the mounted viewport on scroll events, ignores hidden-pool scroll events, and restores the content-anchored absolute position after a Space/tab remount with the same emulator instance.
- Fresh reattach saves the pane's `from_bottom` rows before replacing the emulator and restores them after the new surface paints. New and app-restored terminals start at the live end. This matches herdr: a restart or fresh attach does not restore a stale viewport.
- Live resize captures `from_bottom` before `WTerm.resize` and restores it afterward, matching herdr's resize behavior and avoiding a jump to the bottom or top.
- Reconnect/retry now requests `history: 0` after the surface has already painted. WTerm keeps its scrollback; the core repaints the current screen. A reconnect no longer appends a second copy of 1000 history lines.
- Observable behavior: new attach lands at the live end; background output while scrolled keeps the reading position; Space/tab switching preserves the emulator and viewport; typing/paste returns to the live end; reconnect preserves the viewport without duplicated history; app restart returns to the live end.

QA: full `npm run test:qa` passes **67/67 checks**, including `terminalAttachFollowsBottom`, `terminalLiveOutputFollowsBottom`, `freshReattachFollowsBottom`, `freshReattachRestoresScroll`, `terminalBackgroundOutputKeepsScroll`, `spaceSwitchPreservesScroll`, `tabSwitchPreservesOldestHistory`, `terminalHumanInputReturnsToBottom`, `spaceSwitchFollowsLiveOutput`, and `terminalReconnectDoesNotDuplicateHistory`. The focused `node scripts/qa-ui.mjs --terminal-viewport` run passes **10/10**.

### Terminal color-scheme capability (2026-12-16)

Lingering light/dark terminal artifacts (old-theme truecolor blocks, typed text) were traced to capability negotiation, not the retheme path: libghostty-vt accepts mode 2031 and emits `CSI ?997;Nn` on theme change, but does not answer the DECRPM capability probe `CSI ?2031$p`. OMP requires that reply before enabling 2031, so it never received live theme notifications even though the emulator colors/palette updated. Herdr-app does not show this because its terminal integration completes that capability handshake; the rendering path was never the difference.

- `GhosttySurface` now scans raw output at the byte level (split-safe) for `CSI ?2031$p`, and emits `CSI ?2031;2$y` (recognized/reset) through the automatic reply channel. The core continues to emit `CSI ?997;2n` when the theme background changes.
- A full-screen TUI that is already running without 2031 (an agent session that started before this build) receives a direct `CSI ?997;Nn` on the next theme change. The fallback is gated to `usingAltScreen()`, so a shell prompt never receives report bytes.
- QA capability probe enables 2031, queries support, switches light/dark, and asserts both the DECRPM reply (`PROBE:1b5b3f323033313b322479`) and the 997 report (`PROBE:1b5b3f3939373b326e`).
- QA fallback probe enters the alternate screen, disables 2031, does not query capability, switches light, and asserts the direct report (`FALLBACK:1b5b3f3939373b326e`).
- `npm run test:qa` passes **57/57 checks**. Existing agent processes no longer need a restart to repaint on the next theme change, though the app itself must be running this build.

### Terminal engine re-evaluation: @wterm vs ghostty-web (2026-12-17)

Owner asked whether to swap the Ghostty surface implementation for `ghostty-web`, then allowed redirecting the choice after research because the terminal primarily serves agentic harnesses. Compared the installed `@wterm/*` 0.6.1 stack against [`ghostty-web` 0.4.0](https://www.npmjs.com/package/ghostty-web/v/0.4.0) ([published source revision](https://github.com/coder/ghostty-web/tree/9e4e126d89ac3537d2b2ebec075849851566de9f)):

- `@wterm/ghostty` 0.6.1 provides the libghostty core: Kitty graphics, tracked positions across reflow/eviction, mouse and focus modes, synchronized output, Kitty keyboard flags, OSC colors and clipboard-write requests, and row-wrap metadata. `@wterm/dom` supplies rendering, input, virtualized history, selection/copy across history with soft-wrap handling, search, `readText`, and accessibility announcements. Plug adds the `U=1`/`U+10EEEE` virtual placement resolver and persistence, viewport restoration, and color-scheme negotiation; herdr-core, not WTerm, sends Plug's child focus reports.
- `ghostty-web` 0.4.0 renders to canvas and exposes indexed buffer reads and mode queries, but no equivalent tracked position or Kitty graphics API. Its DOM handlers do not send mouse protocol or focus reports (alternate-screen wheel events send arrow keys). `selectAll()` selects only a viewport-sized range, starting at `viewportY` as an absolute row even though `viewportY` is a distance from the live end. Drag selection can span history, but copied text inserts a newline between physical rows, including soft wraps; mouseup and double-click auto-copy. `Terminal.write()` scrolls a nonzero `viewportY` back to live on incoming output, and theme changes after `open()` are not fully supported. The WASM adapter forwards some replies (e.g. DSR), but its OSC color handler is a no-op. `init()` uses a shared WASM instance by default; an explicit `Ghostty` instance can be supplied. The input is accessible by name, but the canvas has no equivalent DOM text rows for Plug's viewport/selection QA or accessibility consumers.

The comparison is to npm `latest`, not `next`. [Mouse handling](https://github.com/coder/ghostty-web/pull/106) landed after 0.4.0 and is present in the [November prerelease](https://registry.npmjs.org/ghostty-web/0.4.0-next.25.g835eb27), which still [scrolls to live on writes](https://github.com/coder/ghostty-web/blob/835eb2749f640a139693bb64fd67de3c1b50a598/lib/terminal.ts#L580-L583). [PR #150](https://github.com/coder/ghostty-web/pull/150) proposes keeping the offset by adding the scrollback-length delta on writes. That delta cannot identify a wrapped continuation after reflow or detect eviction when history length stays capped.

For resize, [native Ghostty](https://github.com/ghostty-org/ghostty/blob/main/src/terminal/PageList.zig#L485-L538) separates a tracked viewport pin from its row offset and the live-end state. [xterm.js](https://github.com/xtermjs/xterm.js/blob/master/src/browser/Viewport.ts) separates dimension-driven scroll changes from user scroll and defers viewport sync until synchronized output paints. Plug uses WTerm's tracked cell for the former and applies it in the committed WTerm render for the latter. The separate stale-textarea scroll range issue and the input repositioning workaround are also documented in [WTerm #245](https://github.com/vercel-labs/wterm/issues/245).

Decision D-046 keeps `@wterm` 0.6.1/`@wterm/ghostty`; migration to ghostty-web would drop day-one requirements. The initial WTerm verification ran `npm run build`, `npm run typecheck`, `npm run test:unit` (6 files / 33 tests), `npm run test:viewport` (56/56 checks), and `npm run test:selection` (33/33 checks). The viewport result (`app/results/qa-terminal-viewport.json`) covers the original marker-visibility resize assertion, before the stronger wrap-continuation check in [terminal viewport](../terminal-viewport.md#acceptance). The pinned core was also probed directly: a position in a wrapped continuation moved from column 0 to column 40 when widening from 40 to 80 columns, then returned to the original row and column when narrowed again.

## Live terminal theme switching (2026-12-17)

Run `npm.cmd run test:themes` in `app/` after build with `PLUG_BACKGROUND_TEST=1`. The isolated Electron fixture holds two running Node terminals, one reading history. It checks computed default and ANSI red text, preserved truecolor, the full WTerm palette, cursor, selection, foreground-derived scrollbar tokens, terminal identity and scroll position through all five bundled themes and a hidden-tab switch.

Holding the Dark fetch, selecting Light again and then releasing Dark reproduced a mismatch between the applied theme and the saved setting. A request counter now invalidates the late result even on a cache hit. A unit test also exercises superseded fallback reports, alternate-screen exit and enabling native reports during the delay. Theme conversion takes the RGB channels of four/eight-digit hex and percentage RGB values for WTerm's opaque palette. See [live switching rules](../experience.md#themes-and-look).

### SSH theme verification

From `app/`, `npm.cmd run test:themes:remote` runs the same checks through Plug's SSH machine connection. Use `PLUG_BACKGROUND_TEST=1` for background Electron. Set PLUG_TEST_SSH_TARGET to the test alias. This opt-in test expects a configured Linux SSH host with batch SSH, ~/.local/bin/hc and /usr/bin/node. It creates a random HC_SESSION, checks the session socket in /proc/net/unix and checks the connected machine's session before creating any test terminals. It verifies the remote terminal count, stops the test core on exit and checks that its socket disappeared.

The run on 2026-12-17 passed with hc 0.1.23 and Node 18.19.1. It covered existing ANSI and truecolor output, scrollback, hidden tabs, delayed theme loading, new output after narrowing the window, and a remote alternate-screen Node probe. The probe received the capability reply, enabled native reporting, received the dark report, disabled reporting and received the light fallback. See `app/results/theme-ssh-1200.png` and `app/results/theme-ssh-940.png`. This verifies protocol delivery. A particular application's repaint policy and recovery from network interruptions were outside this test.

### Theme reports after D-052 (2026-12-17)

The earlier fallback tests above describe the superseded behavior. In a disposable local core, the alternate-screen Node probe in `npm run test:themes` received `1b5b3f3939373b326e` after disabling mode 2031 and switching to light. Codex displayed the printable part as prompt input. With the fallback removed, the probe still received the dark report while subscribed. After disabling reports and switching to light it received only the test keystroke (`78`).

### Windows Escape after pane switches

2026-12-17, Windows working tree based on 1b7dd75. [Herdr desktop](https://github.com/herdrdev/herdr-app/blob/v0.1.21/src/terminal.rs) uses [Win32 key events](https://github.com/herdrdev/herdr-app/blob/v0.1.21/src/win32_keys.rs) because ConPTY can combine a lone Escape with the next key as Alt. Plug emitted a single 1b even with mode 9001 enabled. The original stuck dialog did not reproduce reliably in isolation.

Offscreen Electron with disposable hc 0.1.23 and Codex CLI 0.179.0, temporary profile, local fixture provider and tui.fullscreen_transcript enabled. Opened /status, clicked inside the other terminal and back, then pressed Escape once. Session status closed with the Win32 down/up pair in one write, both with direct launch and via PowerShell. The owner also reported success. With PLUG_BACKGROUND_TEST=1, npm run test:selection -- --keys-only checks the split-pane click sequence, wire bytes and raw child Escape in the alternate screen. The contract and kernel boundary checks passed.

### Terminal keyboard focus (2026-12-17)

In offscreen Electron with a disposable core and Codex CLI 0.178.0, Escape closed `/status` normally. Explicitly blurring the textarea with no selection left the document body as key target while the manager still tracked the active terminal. Before the fix Escape left Session status open. After recovery through WTerm, a single Escape returned to the prompt in both cases. The original trigger for focus loss in everyday use remains unknown.

`PLUG_BACKGROUND_TEST=1 npm run test:selection -- --keys-only` (set the environment variable separately in PowerShell) checks the raw child input for Escape and x after blur and verifies that focus transfer to a button ends recovery. This subset skips clipboard access.

## Pre-implementation automation baseline (2026-12-17)

The [parity tracker](../automation-parity.md) matches all 102 operations in order from the pinned Herdr source. The [core launch characterization](herdr-notes.md#plug-automation-characterization) used a separate verified core endpoint.

## Packaged automation increment

On Windows, `npm.cmd run build`, `npm.cmd run portable` and `npm.cmd run test:automation` passed. The test launched the packaged GUI with a verified isolation manifest and invoked the native console launcher in separate processes, including once from a Plug-created terminal. It observed an owner-only protected ACL on both the listening pipe and discovery file, exact argv, stale-target refusal, Tab and Pane events, local layout export/apply, terminal bytes, OSC 7501 attribution, plugin command reload, Git worktree lifecycle, and discovery removal on clean exit. ACL evidence checks the actual Windows descriptors. The suite did not log on as a second account.

From `app/`, `npm.cmd run typecheck` and `npm.cmd run test:unit` passed with 74 tests, including shared close/split conflict fault injection. `test:contract`, `test:zero` and `test:refusal` also passed. The packaged test checked the geometry at 1240px and 730px, used redirected PowerShell JSON, verified two concurrent Tab creations, and exercised a zero-mod app instance. See the [parity tracker](../automation-parity.md) for unverified variants and missing providers.

## Packaged harness discovery

`npm.cmd run test:harness-discovery` passed against the Windows portable build through a path with spaces and a Unicode character. The app, core, harness configuration and model service were disposable. OMP 19.7.0 sent one Plug introduction in the first system context for a direct launch and for a launch from a PowerShell terminal. Both requests preserved the fixture user prompt. An explicit resume retained the earlier conversation without duplicating the guidance. This is captured traffic from the native harness to a local fixture with a fixed response. It does not establish model task performance.

The inherited CLI verified its caller, split that caller after a different Space was selected, preserved the new selection, and rejected an expired caller. Existing hook contents were unchanged. Offline skill and guide discovery worked, and the live integration inventory reported a manual fallback for unverified harnesses. No native startup path outside the tested Windows OMP version was verified in this run.

## Harness-aware prompt delivery

`npm.cmd run test:automation` exercised Win32 ConPTY fixtures through the packaged CLI. The Codex policy produced a bracketed paste, a live application-mode Right Arrow, and delayed Enter. The Copilot policy produced focus gained, paste, and delayed Enter. A plain OpenCode-style fixture preserved both lines of input. A Pi-style fixture configured through a stock core template produced its remapped Ctrl+J without an extra Enter. The public method wrote zero bytes with an unverified session, concurrent draft typing, a busy or unfocused target, and a dialog that opened after a fixture paste. Unit coverage verifies rejection for a replaced reported identity. A second disposable core reached through the stock machine connector exercised remote targeting and refusal without sharing the local CLI credentials or writing prompt bytes.

With `PLUG_TEST_CODEX_EXE` set to the installed Codex CLI 0.178.0 executable, `npm.cmd run test:prompt:native` captured exactly one matching local model request with the complete single-line Unicode prompt after the isolated test sequence. `npm.cmd run test:prompt:native -- --multiline` captured exactly one matching request with a missing line break. The tests used a throwaway Codex home and a local model fixture. Copilot and OpenCode evidence comes from PTY fixtures. The public method returns unavailable on stock hc 0.1.23 because the test sequence cannot reserve a draft or bind delivery to a durable session. See the [specific transport limits and proposal](../automation.md#harness-aware-prompt-delivery).

From `app/`, `npm.cmd run build`, `npm.cmd run typecheck` and `npm.cmd run test:unit` passed (56 unit tests). With `$env:PLUG_BACKGROUND_TEST = '1'`, `npm.cmd run test:contract` passed the renderer boundary checks and `npm.cmd run test:zero` passed recovery boot and terminal I/O. These checks establish the existing app baseline while the external interface decisions are pending.
### Prompt delivery review follow-up

The same-address replacement regression confirms that `agent.send_keys` issues no terminal write. The packaged line-reading fixture refuses literal CR and LF, keeps printable text pending, and submits the original line only after an explicit raw CR. Named Pane keys remain available independently of agent keys.

On Codex CLI 0.178.0, `npm.cmd run test:prompt:native` passed strict equality for the single-line payload and observed one matching request. `npm.cmd run test:prompt:native -- --multiline` exited nonzero at the planner before starting a terminal. `npm.cmd run test:prompt:native -- --multiline --diagnostic` reproduced the missing line break in an isolated session and recorded `acceptancePassed: false`. These runs use the bundled submission planner and keep herdr-core stock.

### Sidebar and notifications (2026-12-17)

Spec 07, D-074. The Agents sort dropdown used Plug colors on the closed control and left the focus ring to Chromium. The replacement uses an icon and a Plug-themed menu. `node app/scripts/sidebar-notifications.mjs` passed in isolated Windows run `plug-sidebar-mxs8cuzg-nxj8o`. It checked the selected choice, arrow-key navigation, selection, Escape, focus restoration, and the live selected color in Graphite Aqua and Cyberpunk. The run captured both themes at 1120 and 620 pixels.

Specs 07 and 12, D-070/D-074/D-075. On Windows with Electron 45.7.0 and stock hc 0.1.23, the isolated sidebar fixture used separate named pipes, distinct core identities and disposable state for two machines. It exercised one-click Space creation with live directory inheritance, the remote machine plus, Space rename, color, confirmation and close, local worktree creation and reopening without a duplicate Space, pinning and unpinning, Space grouping, and a real OSC 7501 status transition through to in-app notification activation. The toast followed live theme changes. The existing terminal theme test and renderer boundary contract also passed.

From the repository root, `npm.cmd --prefix app run build`, `typecheck`, `check:specs`, `test:unit` (89 tests), and the background `test:contract`, `test:themes` and `test:qa` runs passed. The [focused fixture](../../app/scripts/sidebar-notifications.mjs) passed in background run `plug-sidebar-mxrxywf9-n93ir`. It verifies keyboard Space menu navigation and focus restoration, the destination terminal's actual keyboard focus after notification activation, and exact timestamp/icon centering in 1140 px and 940 px windows with 264 px and 190 px sidebars. The run directory contains rest and hover screenshots.

The audit found a mismatch between the terminal event's `address` and the renderer's `terminalAddress`, an unsubscribed native activation channel, hard-coded terminal and recovery wrapper backgrounds, and default styling on native select options. Plug-rendered notifications and the audited surfaces now use the app palette. Native Windows notification chrome uses Windows appearance settings. Windows notification-center activation, cross-machine worktree operations, and the remaining pin persistence and adverse-operation cases in the acceptance checklists remain open.

### Remote Space worktrees

D-078. Installed hc 0.1.23 advertises `machine.exec` with explicit machine routing, argument arrays, base64 output and a bounded runtime. The [isolated sidebar fixture](../../app/scripts/sidebar-notifications.mjs) in run `plug-sidebar-mxrymylq-za8qt` connected a separate Windows core over `machine add --via`. It discovered a remote repository with spaces in its path, used that repository's configured worktree root, created a branch checkout, opened its terminal on the remote core and reused the existing remote Space on Open worktree. The local Space and worktree checks also passed. This fixture uses a same-host core peer. Different-host SSH and remote CLI activation remain unverified.

### Remote worktree review follow-up

[F-01 through F-04](../reviews/2026-12-17-remote-worktrees.md#resolution-log). On Windows with stock hc 0.1.23, `node app/scripts/sidebar-notifications.mjs` passed in run `plug-sidebar-mxs1cjdn-ydjpt`. It covered the three Windows root variants with real Git, refused the stale checkout without changing focus or terminal count, and verified the remote `machine.exec` destination and argv with local Git blocked for the remote case. The run retained full and narrow sidebar screenshots. The post-add failure test verifies the reported recovery path and one add.

`npm.cmd --prefix app run build`, `portable`, `typecheck`, `test:unit` (94 tests), `test:contract` and `test:automation` passed. Packaged automation recorded `remoteWorktreeLifecycle: true` after testing named remote list, create, open, local-only removal and disconnected refusal. Both integration runs used separately identified cores on the same host. Cross-host SSH remains unverified.

### Worktree branch intent and junction checks

[F-05 and F-06](../reviews/2026-12-17-remote-worktrees.md#f-05-and-f-06-implementation). Windows run `plug-sidebar-mxs3xx38-3ka88` deleted an existing branch after its preview while leaving a same-name tag. The dialog refused confirmation before checkout creation and preserved the active Space. Unit coverage used a tag at a different commit, retained explicit arbitrary refs, and checked that a detached post-add result returned recovery data. The Windows junction unit test exercised saved Space paths and live launch and foreground directories, using both real and junction targets. The packaged automation run reported `worktreeJunctionRemovalRefused: true` and `remoteWorktreeLifecycle: true` with remote remove still rejected.

### Space menu first paint

D-077. The [isolated sidebar fixture](../../app/scripts/sidebar-notifications.mjs) held the Git provider's response for a disposable repository in Windows run `plug-sidebar-mxryhq89-5l7of`. There was no popup during the lookup. The first visible menu contained Rename, New worktree, Open worktree, Color and Close, and its labels and bounds remained identical across subsequent frames.

D-082 supersedes that behavior. Windows run `plug-sidebar-mxs5q3ex-3bxgw` held Git discovery while opening the menu near the bottom edge. Rename, Color and Close were immediately visible. After the lookup, the menu appended both worktree actions while retaining the popup node, anchor, width, button bounds and keyboard focus.

### Done acknowledgment on Pane interaction

2026-12-18, D-158 (07). Before the fix, the isolated notification check moved the agent to Idle but both the Pane and Tab still reported Done. They read raw core status independently of the Layout's seen records. Navigation could also reselect the same terminal without another DOM focus event. The Layout now uses its shared completion record for all three surfaces and acknowledges explicit navigation independently of focus animation.

Run `node scripts/sidebar-notifications.mjs` from `app`. Run `plug-sidebar-mxslquqy-z83pu` exercised a local Codex reporter and two Claude Code OSC 7501 reporters on a second disposable core via a local connector. Tab reselection cleared only the focused completion. The other kept the Tab Done until visited. Both core records remained Done. A new turn reappeared, Space and Agents selection acknowledged it, and Working and Blocked retained priority. Captured remote Done and Idle states at 1400 and 940 px. No live harness, owner machine or SSH session was used.

D-076. Herdr's `src/app/api/panes.rs` includes `api_pane_focus_marks_already_focused_done_pane_seen`. Plug keeps acknowledgment per machine-qualified terminal and completion timestamp in the bundled Layout. The isolated Windows sidebar fixture `plug-sidebar-mxry7e8z-lezxn` verified that notification activation clears Done, a second OSC 7501 completion reappears in Done, and a primary pointer press on its already focused terminal moves it to Idle while the core status still reads Done.

### Shared Windows launcher and language audit

Under D-072, Node builds one console launcher for `bin\plug.exe` and `bin\harness\omp.exe`; a prebuilt Win32 binding hosts the pipe. The project source audit found no C# or .NET project files. The packaged app, both console entries and the Win32 binding have native PE headers without a CLR entry. The packaged CLI returned its offline schema with a system-only PATH and an absent .NET SDK path. The [toolchain notes](../../app/README.md#languages-and-platform-dependencies) record the dependencies and the remaining historical artifacts.

On Windows x64 with Node 26.13.1 and stock hc 0.1.23, `npm.cmd run build`, `npm.cmd run portable`, `npm.cmd run test:automation`, `npm.cmd run test:harness-discovery`, `npm.cmd run test:portable` and `npm.cmd run test:contract` passed with a disposable home and verified isolated core endpoints. Automation audited the actual protected owner ACLs on the pipe and discovery file, rejected a duplicate first-instance bind, and sent a complete 512 KiB reply to a paused reader without delaying the second client. The pipe was created with the Win32 remote rejection flag. The checks used one Windows account and did not connect over SMB. Harness discovery verified direct and PowerShell guidance, resume, custom prompt preservation, exact argument forwarding, and inherited stdin and stdout TTY handles. Typecheck and all 82 unit tests passed.

### Local Windows session catalog

The Session folders editor replaces the free-form setting. The isolated history fixture exercises the editor through its machine and harness selectors, checks the default folder and inline guidance, rejects a relative path, adds folders, searches the selected peer, then removes a folder and verifies that default discovery returns. It captures the editor at 1280 and 440 pixels wide.

2026-12-17. On Windows build 26300 with hc 0.1.23, `node app/scripts/session-history-check.mjs` opened the bundled **Browse sessions** command in a disposable Plug profile. It displayed separate Pi and OMP rows with the same ID, extracted the OMP title, filtered to Pi, and ignored a malformed file. A separate core reached through the machine broker returned only records from its configured disposable store. Disconnecting that core cleared the rows and displayed an offline error. Conversation content did not appear in the dialog. The transcript files were byte-for-byte unchanged and no terminals were launched. Screenshots at 1280 and 440 pixels wide were captured under the isolated run's `screens/` directory. Reopen, live focus and Wake have no verified action path yet.

Decision D-046 keeps `@wterm` 0.6.1/`@wterm/ghostty`; migration to ghostty-web would drop day-one requirements. Verification after the choice: `npm run build`, `npm run typecheck`, `npm run test:unit` (6 files / 33 tests), `npm run test:viewport` (56/56 checks), `npm run test:selection` (33/33 checks). During verification the resize path regressed two viewport checks: the pending resize restore used only rows-from-bottom, so width reflow and vertical geometry changes lost the reading line. `GhosttySurface.resize()` now captures the `trackPosition` handle for the top visible row before `WTerm.resize`, restores that committed row through the render's resize-restore path, and falls back to rows-from-bottom only if the tracked row is pruned; the QA real-window resize case now asserts the tracked line stays in view across steps/reflow and the round trip. Results: `app/results/qa-terminal-viewport.json` 56/56, `app/results/terminal-selection.json` 33/33.

## Linux public update and authorization

2026-12-19, disposable Ubuntu 24.04.5 amd64 VM, Xvfb, stock hc 0.1.23. Installed the published [0.1.8 Debian package](https://github.com/itsbreaded/plug/releases/tag/v0.1.8) after matching GitHub's digest. Used a normal packaged launch with the disposable home and verified runtime socket from [the Unix test](../../app/scripts/unix-update.mjs). The installed files, public feed, version and pkexec were unmodified. Registered pkttyagent for the Electron PID in a guest pseudo-terminal. A scripted response selected a temporary VM administrator and supplied its throwaway password for dpkg. PolicyKit confirmed authentication. Removed the test identity after each run. This exercised text authorization, without testing a desktop-specific graphical prompt.

- mxuhjjil-jkljm downloaded and installed [0.1.9](https://github.com/itsbreaded/plug/releases/tag/v0.1.9) from Search. After relaunch, /opt/Plug/bin/plug failed to load libatomic.so.1. The published package omits libatomic1. The VM setup already supplied libgbm1 and libasound2t64 for Electron.
- Installed libatomic1, returned the disposable VM to 0.1.8 and repeated the update. In mxuhll8v-gpdsv the logged sequence was started, available, downloaded, started. The first process (4813) exited normally. Its replacement (5356) preserved the same app home, fixture file and verified socket for core f5d5edae7572588cd4efe3a0c42d3823. Both dpkg and the installed manifest reported 0.1.9 and the installed CLI ping returned connected.

Candidate built with Node 26.13.1 on that VM from 09397c7 and the corrected electron-builder.yml. The [Unix workflow](../../.github/workflows/unix.yml) simulates installation with an empty dpkg status file and recommendations disabled. The public 0.1.8 package selected none of the three libraries. The new package selected libatomic1, libgbm1 and libasound2t64. Installed the local build over 0.1.9 in the VM. Both executables resolved all linked libraries. The CLI printed its skill, the packaged contract passed and [unix-desktop.mjs](../../app/scripts/unix-desktop.mjs) mxuht2pi-9f39n verified discovery, shell CLI, resize and reattachment. This changes future builds only. On machines missing libatomic1, install it before upgrading from the published versions.

## Windows installer and update feed

2026-12-17, Windows x64, Node 26.13.1 and herdr-core 0.1.23. On the D-128 delivery tree, `npm run dist` produced the unsigned NSIS installer, blockmap and `latest.yml`. `node scripts/check-installer.mjs` checked the feed identity, version, and installer SHA-512. TypeScript and 41 unit tests passed. The isolated contract run passed its renderer boundary and Layout checks.

`npm run test:portable -- --installer-build` started the unpacked installer payload against a separate core with a disposable Plug home. The first run found an undefined pane tooltip helper in the committed Layout. The corrected payload loaded the default Layout, opened a Space, attached the terminal and echoed a marker. The public feed and on-exit upgrade are tracked by the GitHub release workflow.

## Finished terminal attach

2026-12-17, Windows x64 with hc 0.1.23. The core's attach error with `data.kind: finished` can arrive before the renderer sees the terminal finish. The packaged portable check waited for a disposable `cmd.exe` command to exit, then requested a live attach to its address over IPC. The response was empty, the application kept running, and the shell in its separate Space remained functional. TypeScript, unit tests, and the isolated renderer contract passed. OQ-017 still owns finished-terminal visibility.


## Update settings and inline machine feedback

2026-12-17, Windows x64. The isolated settings run showed a persistent update notification after ordinary toasts expired, opened Updates on click, displayed download and ready states, and verified that dismissing a notice left Settings closed. Captured Updates at 1280 and 680 pixels. The Machines run intercepted a disposable SSH suggestion’s add request and verified progress and failure in that row, with screenshots at 1280 and 650 pixels. TypeScript, 121 unit tests and the spec check passed.

The restored default Layout opened a Space and attached a shell in the isolated v0.1.4 installer build. GitHub’s [v0.1.4 release run](https://github.com/itsbreaded/plug/actions/runs/50217881074) verified the full upgrade from v0.1.1, checked all 33 bundled files against source, removed an obsolete bundled fixture and preserved the user Layout, Plugin and Theme files.

The [v0.1.5 release run](https://github.com/itsbreaded/plug/actions/runs/50218796432) upgraded the published v0.1.4 on normal exit, verified the new bundled files and retained custom mods, then reopened using the same home.

## Jira ticket sources

2026-12-17, Windows, D-148 working tree over daaafb5. In app, node scripts/jira.mjs passed with mock Jira HTTP and a verified disposable core (plug-jira-mxsjtxs9-bw759). Removing the key from the Space cleared its badge. Renaming a Tab supplied the next ticket and restoring the Space key took precedence. The Jira host recorded no process launches. Settings and sidebar screenshots were captured at 1280 and 680 px. The Jira unit suite passed with local and simulated SSH Spaces, zero command calls, ignored branch metadata, shared status requests, refresh and teardown. This supersedes the earlier branch lookup evidence. No live Jira or SSH connection was used.

## Git reports

2026-12-18, Windows. In isolated run `plug-git-reports-mxta7uaa-68wqm`, [the Git report test](../../app/scripts/git-reports.mjs) kept the two-agent count at the same horizontal position beside `APP-42` before and after repository details appeared with a Jira badge at 320 and 220 px sidebar widths. Previously it moved 27.5 px at 320 px. The [Jira test](../../app/scripts/jira.mjs) also passed with longer Space names at 420 and 220 px (`plug-jira-mxta7vd4-nyez6`).

2026-12-17, Windows, working tree over f9e72ca. [D-147 and D-150](../experience.md#git-information-in-spaces-and-panes) were exercised by node app/scripts/git-reports.mjs in isolated Electron (plug-git-reports-mxskmict-assnk). The Space reported Atlas ahead two and behind one, and the two pane headers reported src on main and checkout on feature/search with opposite counts. The first Space and pane shared one status read. The real Git fixture covered linked checkouts, a live cwd change, no repository, changing to detached HEAD, unset and synced upstreams, ahead only, behind only and divergence. The repeated repository name disappeared while its counts remained.

The script verified independent feature settings, plugin disable and re-enable, pointer drag, full path on hover, branch labels after a swap and placement before a mocked Jira status. Captures at 1400 and 940 px are in the run's screens directory. A second verified disposable core on this Windows host exercised machine.exec. This did not use a separate SSH host or live Jira account. The Git unit tests also simulate unavailable Git, shared reads, navigation during discovery and retiring a pending status read. The status service checks visible directories every 15 seconds with at most four concurrent workers. It uses local tracking refs without fetching.

The background working-motion, settings-check, sidebar-notifications and jira scripts also passed during integration, covering header actions, shortcut recording, Worktrees, row stability and plugin isolation.

## Desktop port Windows regression checks

2026-12-18, Windows x64, Node 26.13.1 and hc 0.1.23. The v0.1.7 candidate passed typecheck, 164 unit checks, build, isolated contract and structure checks, portable build and nine harness-discovery assertions. Refusal, zero-mod recovery, plugin broker, live reload, Kitty pixels and glyphs, credential restart in both profiles and resize stress passed with PLUG_BACKGROUND_TEST=1.

**Unchanged scope (07)** The old split check measured collapsed header buttons under D-109. Focus each group and wait for the actual CSS transition before checking opacity, dimensions and fit. The isolated rerun passed 100 cycles including wide and narrow window checks.

**Unchanged scope (09)** The old theme check sampled after two frames while remount restoration was still scheduled. Wait for the existing scroll restore operation before asserting exact history position. The isolated theme rerun passed. Neither check changes product behavior.
