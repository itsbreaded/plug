# Default bundled experience

> **Closed reference.** See the [single product spec](README.md#delivery-register) for current requirements, evidence and remaining work. Keep this snapshot for historical links.

The Mac bundle layers Command shortcuts for terminal copy, paste, select all, tab creation and selection, Spaces, palette, zoom and settings before user key overrides, independently of general settings. Control+C remains terminal interrupt without a selection.

**Status:** [Day-one scope](product.md#day-one-scope-accepted) is Accepted; the current bundle implements part of it. Open behavior below is not a claim of support.

## Default shell

**Accepted (D-155).** Pane headers, Agents rows and visible pane results in the command palette display [terminal title changes](herdr-core.md#harness-support-day-one-d-010) as they arrive. Keep explicit agent status labels ahead of the title and use normal name fallbacks when a title clears. An animated title must not change pane identity, reorder Agents or reset the selected palette result.

**Accepted (D-141).** [Workspace restore](storage-and-restore.md#workspace-restore) includes sidebar width and collapse, the Spaces/Agents divider, each machine fold including This computer, grouping and every Agents section, including Pinned and groups by Space. Idle starts folded only until changed. Remember Space colors, acknowledged Done reports, sidebar panel scroll positions and the selected full-workspace plugin view when available. Keep preferences in the [Layout's local view](mods.md#layout) with a fallback to existing browser preferences.

The tested Layout derives the program icon and tooltip from the same terminal classification. Pane headers render for shells and agents.

**Accepted (D-125).** The Agents pin scales to the timestamp slot and the row height. Showing the pin leaves the neighboring title, details, and status in place. The sidebar verification measured timestamp slots from 13.3 to 21 pixels wide at two sidebar widths and confirmed that the neighboring bounds stayed fixed.

**Accepted (D-112).** Idle uses the same filled gray circle in tabs, pane headers, and Agents rows. Tabs keep the status icon vertically centered in a fixed-width slot beside Close, with the title to its left. Verified that the title and indicator keep their positions when switching from Idle to Working.

**Accepted (D-111, D-178).** Agents rows show the remote machine name beside the Space and agent details on the second line, right-aligned beneath the vertically centered timestamp. Local rows omit the machine label. The isolated sidebar test verified alignment and pin behavior at full and narrow widths (320 and 190 pixel sidebars for remote rows).

**Accepted (D-109).** Pane headers blend into the terminal background without a separate border. The status icon sits on the right and uses the same shape and color as Agents. The pane actions expand beside it on header hover or keyboard focus. Verified in isolated Electron at 1400 and 940 pixels with `node app/scripts/working-motion.mjs`. The test checks hidden actions, hover and keyboard reveal, matching idle indicators, event delivery, and synchronized terminal output from a fixture.

- **Accepted (D-103)** Drag the sidebar edge left to collapse it to a rail and drag the rail edge right to expand it. The sidebar tracks the pointer and animates to its resting width on release. Toggle controls also animate. Honor reduced-motion preferences and retain the last expanded width when collapsing. Verified on Windows in isolated Electron at 1400 and 940 pixels with a live terminal. Run `node app/scripts/sidebar-drag.mjs` with `PLUG_BACKGROUND_TEST=1` to check drag, header controls, and reduced motion.

- **Accepted (D-099)** The expanded sidebar header is a full-width **Search** bar with a transparent background at rest (D-287, superseding D-283 and the idle fill in D-285). Sidebar text, including counts and connection states, cannot be selected outside editable fields. Use the shared dropdown for Agent sorting and tab, tool and helper overflow. Keep the controls opaque and the keyboard focus outline visible. Align Search with the list rows and use the Settings highlight while the palette is open (D-285). The Plug icon appears to the left of **Search** (D-117). Verified at 1400 and 940 pixels, including opening the palette from the Search control. Settings sits inside the bar at the right edge. D-133 removes the button in the search bar and its counterpart on the collapsed rail. Drag the edge to collapse or expand. The Toggle sidebar command is available from key bindings and the command palette.

- **Accepted (D-097)** The expanded sidebar shows **Search or run** without a border or inline shortcut label. The command palette key binding remains available. Verified in isolated Electron at 1400 and 940 pixels, including opening the palette by clicking the control.

- **Implemented:** the default Layout and [bundled Themes](#themes-and-look) ship as mods. No Plugin is bundled (D-031); the plugin starter is separate. The normal shell is herdr-like: a unified top row with **Search or run**, Settings, tabs and window controls (D-032/D-037/D-038). There is no bottom status bar or separate help menu; `app.help` opens key bindings in Settings. Remaining visual direction is tracked in OQ-008/OQ-035; decisions already made on the shipped shell stand.
- **Sidebar sizing (D-152).** Split available height equally between Spaces and Agents by default, excluding the divider. Preserve saved splits and panel minimums. Keep both lists aligned with a stable 5 px scrollbar gutter. Selected Spaces and Agents share the Settings selection fill and 2 px left accent. Extend the square highlight to the left edge while keeping text and icons aligned with the headings (D-284).
- **Space row height (D-151).** Keep the default row at 30 px as [Jira badges](mods.md#jira-pilot) appear or disappear. Keep the name and following rows vertically stationary.
- **Spaces:** the data hierarchy is Machines → Spaces → Tabs → Panes (D-005). The default sidebar shows Machines and Spaces; the tab bar and pane area show Tabs and Panes separately. Machine rows show connection status and agent counts, can collapse, and offer Add Space; Space rows show the agent count as plain text beside the name (D-146), pulse when working (D-032) and offer Close through the [context menu](space-actions.md#space-row-menu) (D-144). Rename opens with the displayed Space, Tab or Pane name selected. Saving an unchanged automatic title preserves live updates (D-288). The parity target includes create/rename/close at the Space, Tab and Pane levels, splitting, zoom, move/reorder, and choosing a Space directory (see [creation and sidebar actions](space-actions.md), D-070).
- **Agents:** Blocked/Done/Working/Idle groups, idle collapsed by default, and working spinners on agent rows and tabs.
- **Completion acknowledgment (D-032, D-076, D-158).** Direct interaction or explicit navigation to a live Pane acknowledges its current Done report, even on repeated selection. This includes Space and Tab selection, Agents, notifications, keyboard and palette navigation. Show Idle for that completion in the Pane header, Agents and Tab calculation without changing core state. Track each machine-qualified terminal separately. Another Pane can keep the Tab Done. Error, Blocked and Working take priority over Done. A later completion stays visible until another interaction, even when the Pane is already active. Opening a context menu or toggling a pin leaves the current completion untouched.
- **Harness icons (D-058):** show herdr-app's program marks in Agents rows, tabs and pane headers alongside the status indicators. Prefer the core-reported app identity, then match the launch command and known aliases. A tab uses the first reporting agent, then the first recognized harness, then the first terminal in pane order. Harnesses without a dedicated desktop mark use herdr-app's generic agent glyph. Plain shells and other commands use the shell and program glyphs, respectively.
- **Terminal ID on hover (D-059):** pane headers and Agents rows show the herdr-core terminal ID in their tooltips, qualified with the machine name for remote terminals. A pane header and its Agents row show the same terminal details (D-110). The pane header tooltip sits close to the pointer. Verified at two window widths.
- **Space reordering (D-060):** drag a Space row to a new position in its machine's list. An insertion line uses the active Theme's accent and appears only when dropping would change the order. Dropping elsewhere or pressing Escape cancels the drag. The [shared Space order](herdr-core.md#sharing-with-herdr-app-desktop) preserves the selected Space, Tabs and terminals.
- **Command palette and settings:** part of the default Layout; reuse MultiAgent patterns where they fit (D-019, OQ-036). See [mods](mods.md) for management requirements, [architecture](architecture.md#recovery) for recovery, and [storage](storage-and-restore.md) for persistence and restoration.

### Context menus

**Accepted (D-139).** Right-click a Tab, or press Shift+F10 on a focused Tab, to open Rename, New Tab and Close in the active Theme. The menu acts on the clicked Tab. New Tab inherits from the pane last focused in that Tab and selects the new Tab. Rename and Close can target inactive Tabs.

Nested context actions open a separate menu beside their parent. Hover, click, or press Right Arrow to open one. Open to the right when space permits and flip left near the right edge. Up and Down navigate each level. Left Arrow or Escape returns from a child menu to its parent. Escape at the top level, clicking outside, and leaving the window dismiss the menu. Clicking the title bar dismisses the full menu before window dragging becomes available again. Space Color uses this pattern with a compact column of swatches. An outline marks the selected swatch and each swatch has an accessible label. Swatch colors follow the active ANSI palette and stay fixed when using Theme adjustments. D-140 gives each menu a single themed surface with flat, borderless rows. Hover, keyboard focus and open branches use the theme highlight. Destructive actions use the theme danger color. Menus reserve scrollbar space only when their contents overflow.

### Git information in Spaces and panes

**Accepted (D-147).** Extend the bundled Git plugin. Show the repository name on the Space row. In each pane header show the current directory's final component followed by the current branch. Omit unavailable Git information. Only show nonzero ahead or behind counts for a configured upstream.

**Accepted (D-150, [OQ-042](open-questions.md#oq-042--git-information-in-spaces)).** Show nonzero upstream counts beside each branch as well as on the Space row. Keep the program icon and title, then show e.g. `src · feature/search` before the status and actions. Keep the full path and terminal identity on hover. Outside Git show just the directory in that location. For detached HEAD show a short commit ID. Preserve filesystem roots. Truncate long labels before crowding out controls.

Use the first live pane with a working directory in shared Tab and Pane order, falling back to the Space folder. Right-align the shared repository name (including for linked worktrees) and optional `↑2 ↓1` before Jira. Keep the agent count beside the Space name as Git details load. Reserve space for the pair and truncate long names before the count. Skip a repository name that repeats the Space label. Keep counts visible independently. Use local tracking refs on the owning machine without fetching.

Give Git separate Space and pane settings, on by default and independent of Worktrees. Keep directory formatting in the Layout. Use the existing Space slot and expose a generic pane slot for custom components. Share Git reads across surfaces, refresh on directory changes and periodically while visible, and discard stale results after navigation or disable.

**Acceptance.** Exercise two panes in different checkouts, branch changes, linked worktrees, missing Git, detached HEAD, absent and synced upstream, ahead, behind and diverged histories. Check feature and plugin switches, Jira coexistence, narrow and wide layouts, header drag and actions.

## Workspace tools

**Accepted (D-209).** The first right dock tool requesting a supported `searchIcon` appears beside Settings in Search and on the collapsed rail. Keep other launchers in the toolbar. Files & Git requests `file`.

**Accepted (D-174).** Reserve the left tab strip for terminal Tabs. Place Plugin buttons on the right before window controls. Give tabs and tools independent overflow controls. The active Tab and new-tab action stay reachable when plugins compete for space.

**Implemented.** Scroll the tab strip with the wheel or use **All tabs**. Tools that do not fit move to **More tools**. Both lists support arrow keys and Escape. [Hosted views](../app/MODDING.md#hosted-views) can open full-workspace views or a single right dock. Resize the dock with its divider or left/right keys. Share the pane splitter’s one-pixel line and theme colors (`resize` and `resizeHover`). The 8 px drag target stays transparent during hover, drag and keyboard focus. Remember width locally. Expand covers the workspace and Dock restores the split. Below 640 px of workspace width the panel covers the workspace automatically. Keep the terminal mounted. Use the tool button again or close the panel to return. Unframed tools supply their own controls.

**Verification (2026-12-19).** The [native workspace tools exercise](../app/scripts/workspace-tools.mjs) passed toolbar overflow, keyboard resizing and divider checks at 1280 and 680 px after D-208.

**Verification (2026-12-18).** The former settings and toolbar exercise `mxt7mawo-lz6ox` tested ten tabs with fourteen tools at 1280 and 680 px, selecting through both overflow menus, dock resizing by keyboard, removal and duplicate names. Run `mxt8zvlg-3smap` verified the Cyberpunk dock divider at rest and on hover near the edge of the drag target, keyboard resizing at 1280 px and a hidden divider at 680 px. Runs `mxt7mh5z-8w61q` and `mxt7mrsk-8f5l9` verified hosted views, terminal identity and full-workspace view restore.

## Agents pinning and grouping

Settings > Appearance > Helpers controls the initial expansion of each agent family. The default peek offers [helper placement](subagents.md#helper-placement) (D-203). See [subagents](subagents.md#agents-list) for nested helpers, family urgency and the interaction with pinning and grouping (D-156).

**Accepted (D-074).** The Agents sidebar supports pinning, a Pinned section at the top, and grouping by recent activity or by Space. See the [herdr-app source review](research/herdr-notes.md#agents-pinning-and-grouping-evidence).

- Keep the existing timestamp and surrounding row visually identical at rest. Hovering anywhere on the Agents row replaces the last-activity timestamp with a pin centered in the same slot (D-122). The pin keeps the timestamp's hit area. Leaving the row restores the timestamp. Verified in isolated Electron at 1140 and 940 pixels, including the fixed timestamp slot and restoration on pointer exit.
- The same control unpins a pinned agent. Keyboard focus reveals the control and Enter or Space activates it. Give it an accessible Pin or Unpin label. Activation preserves the active Space, Tab and Pane and the agent's seen/done state. If a focused control moves to another section, retain focus on that agent's control.
- Show Pinned first whenever it has members, in either grouping mode. Each pinned agent appears once. Unpinning returns it to its applicable group. The pin follows the agent when its Pane moves.

**Implementation.** The sidebar reads herdr-app's `herdr.pinned` label from the stock core snapshot and writes it on the machine-qualified terminal. Pin writes are serialized per terminal and errors appear in a toast. Closed terminals disappear through the same snapshot path as other Agents rows.

**Implementation.** The sort icon in the Agents header opens a themed menu and marks the current choice. Keyboard users can navigate with arrow keys, select with Enter or Space, and dismiss with Escape or by clicking outside, including the title bar. The choice is stored as a Plug-local Layout preference. **Recent activity** is the default and follows herdr-app's Priority view. It keeps Blocked, Done, Working and Idle and orders each section newest first using the displayed activity time. **By Space** groups unpinned rows by machine and Space ID in Spaces sidebar order. Both modes retain the per-row status indicators.

### Acceptance checks

- Compare the unpinned row at rest with the existing layout. At full and narrow widths, measure the timestamp and icon centers and confirm that the title, timestamp slot and status bounds stay fixed on hover. Cover short and long timestamp strings. Capture before, during and after screenshots.
- Pin and unpin by pointer and keyboard in both modes. Verify top placement, unique membership, focus and Done state preservation, pane moves, and two machines with colliding terminal and Space IDs. Switch modes and verify membership, order and visible status.
- In an isolated app home with a separate core endpoint, verify pin state after reload and after an external core label change. Exercise rejected writes, rapid toggles, disconnect and terminal removal. Run the unit and kernel-boundary checks before recording delivery evidence.

## Terminal and multiplexer behavior (herdr parity target)

herdr is the behavioral reference. Expected at the terminal level:

- Ghostty / libghostty rendering and input with kitty image support (D-004).
- Real herdr-core terminals shared with **herdr-app desktop** (D-020/D-026), not the TUI.
- BSP tiling with horizontal/vertical splits, click to focus, and mouse resizing. Matching herdr's binary split tree (`src/layout.rs`), every split wraps the target pane in a new split node at 50% (or the requested ratio clamped to 10%–90%), so splitting one pane never resizes its siblings; closing a pane promotes its sibling with the collapsed container's slot weight and prunes single-child containers; swapping moves each live terminal to the other cell while keeping split geometry; resizing clamps a split to 10%–90%; and closing the focused pane returns focus to the previous focused pane or the tree-order neighbor. Local moves discard split containers left with no children or a single child, and panes normalize their weights against the available parent size, including single-child splits, so stale weights or emptied containers cannot leave blank workspace at the pane edge. Pane-header drag shows edge directional split zones (which split the target pane in half) and a center swap zone; Escape cancels. Drag rearranges only Plug's view and preserves the live terminal (D-036). Pane edges stay flush with a one-pixel themed divider visible at rest in both directions. Hovering or dragging the divider uses the resize accent color (D-113). Windows Electron screenshots at 1400 and 940 pixels confirmed the one-pixel line in both orientations and the hover color change. Preserve rounded window corners and straight shared edges (D-040).

**Shared edges (D-175).** The focus border and its animation follow the divider between adjacent panes and at the sidebar and tool panel. At a T-junction, highlight only the segment beside the active pane. Resize hover and drag take priority on the same line. End painted dividers at the focus outline’s one-pixel inset along the top, bottom and right workspace edges. Keep internal intersections flush and preserve the full resize targets. A covering tool must hide the underlying terminal outlines without unmounting terminals.

**Verification (2026-12-18).** Isolated pixel checks in `mxt9xjae-8pdqd` checked the first and last painted pixels at workspace edges and sampled the Cyberpunk theme across both split directions, a T-junction, the sidebar and right dock. Checked focus transfers, a distinct resize hover color, even and odd workspace sizes at 1280 and 1281 px window widths, and a covering tool at 680 px.
- The default Layout resizes the two adjacent slots together using their combined rendered extent. It coalesces primary-pointer moves per animation frame, flushes the final position on release and stops tracking on cancellation, blur or unmount. At pane widths up to 155 CSS pixels the compact header shows status and gives the pane actions priority when they appear. See the [pane splitting review](reviews/2026-12-17-pane-splitting.md).
- Mouse selection, copy/paste, keyboard navigation, search/copy mode, links and scrollback are parity scope. See [selection and copy](terminal-selection.md) for implemented selection and proposed extensions, and [terminal viewport](terminal-viewport.md) for focus, first paint and Tab/Space return.
- Explicit text paste uses bracketed paste. Local Windows image paste cues OMP to read the OS clipboard; remote image paste transfers the PNG to the focused terminal's machine and pastes the resulting path (D-027). Only explicit paste into the focused, attached terminal reads the clipboard.

## Command palette

**Accepted (D-153).** The default Layout supports direct navigation to Settings entries, Spaces and panes from the command palette. Include Tabs as the intermediate destination. Keep commands available without a query. Use the same index and destination handling as Settings search, including plugin settings, machine rows and shortcuts. Focus and reveal the requested control where available. Opening a setting must not change its value, run a command or activate a plugin. Custom plugin views own their internal controls. Index plugin field labels without reading their saved values.

Search names, terminal titles and IDs, agent labels and parent context. Show machine and parent names to distinguish destinations. Match normalized words in any order and rank exact names ahead of incidental matches. Use the existing navigation APIs and current machine-qualified identities. Reveal the terminal workspace when leaving a plugin view. Escape dismisses, arrows select and Enter or click opens one result. Keep navigation separate from similarly named commands and leave the current view unchanged on a miss.

**[Verified in isolated Electron](research/plug-app-verification.md#command-palette).** Check direct control focus and unchanged values, shortcuts, plugin fields, duplicate names, cross-Space Tab and pane selection, empty results, command and plugin compatibility, keyboard and pointer input, and narrow and wide layouts.

## Settings

**Match background (D-199, D-201, D-265, D-266, D-271).** Match background on the Theme row needs a gradient or an image with visible pixels, including inherited artwork. Follow theme uses the selected theme, keeps the picker available and locks the switch. Activating the locked switch brings Gradient and Image into view and briefly highlights both without changing settings (D-269). Twin stars sparkle when matching is available and stay steady when enabled. Reduced motion uses static highlights. Choosing Follow theme or explicitly selecting a theme turns matching off. While matching, show the color source and the name of the theme that will return and hide manual theme choices in Appearance, Settings search and the palette. Followed artwork has its own shared adjustments. Turning matching off restores the theme and its adjustments without removing the artwork.

Until a replacement image loads, keep the previous background and explain the pending choice. Missing, invalid and fully transparent saved images cannot supply colors. Show the selected theme and its controls while unavailable. A valid replacement can resume following unless the user selected a theme or chose Follow theme in the meantime. Keep opacity independent of palette sampling.

**Background choices (D-201, D-205, D-268).** Show Follow theme, Gradient and Image together. When a layout or theme provides artwork, also show **Layout** or **Theme** to restore that source. Follow theme hides inherited artwork. Without inherited artwork, it clears the client override. Apply and persist valid choices automatically whether matching is on or off. Remember each type while switching between them. Image shows ten bundled wallpaper thumbnails and a file picker for custom PNG or JPEG files (D-277). Save bundled selections by stable ID so they survive installation moves. Only apply an image once it loads successfully. Group rapid opacity and color changes and save the last value even if Settings closes immediately.

**Terminal appearance (D-190, D-193, D-195, D-196, D-198, D-205).** Font picker highlights align with the search field on both sides, including when filtering removes the scrollbar. Background sits immediately above Terminal font in Appearance (D-200, D-282). Selecting a font or entering a valid size updates both samples and saves the choice immediately. Select Default in the font list to return to the bundled font. Show the default size beside the size field. Omit Save, Revert and Restore defaults buttons in Appearance. Older `settings:terminal` links lead to the font controls. In Settings → Appearance, preview a local PNG or JPEG, a two-color diagonal gradient or a plain terminal. Image placement defaults to **Span app** for new images. Draw one centered image behind the sidebar, top bar and terminal panes. With Span app selected, show **Include detached windows** below the three equal placement buttons (D-293). Default off. When enabled, fit the same image to each detached window with matching opacity. Retain the preference while using other placements without drawing their images in detached windows. **Span panes** limits it to the terminal area, including pane headers. Both preserve the aspect ratio and crop to fill. **Each pane** reveals Fit with Cover, Contain, Stretch and Tile. Retain saved preferences and remember the last per-pane fit when switching placements in Settings. Gradients apply to each pane (D-281, D-282). New images and gradients start at 5% opacity. Opacity affects only the artwork. Changes apply to all open and future terminals across Machines and Spaces. The [isolated background check](../app/scripts/background-check.mjs) covers image load and rejection, fit, default opacity, inheritance and live gradient rendering at narrow and full settings widths.

Apply the [application-wide choice rule](#choosing-values) to settings.

**Manual machines (D-182, D-183, D-186).** In Machines, place the full-width SSH target above the optional Machine name and Remote session. Explain under Remote session that leaving it blank uses the machine's default session and entering a different name connects to a separate herdr-core session with its own Spaces and terminals. An information icon beside SSH target opens a popup with selectable host, IP, user, port and alias examples and a ProxyJump configuration for ~/.ssh/config. Keep the form stationary and omit Copy buttons. Follow [SSH machine ownership](herdr-core.md#machines). The [isolated Machines check](../app/scripts/machines-check.mjs) verifies popup placement, text selection and Escape dismissal at 1280 and 650 pixels.

**Machine connection feedback (D-132).** Show progress and errors beside the SSH suggestion being added. For a manual add, show feedback beside the form’s Add machine button.

**Updates (D-131, D-135).** Show the installed version, update status and a manual check in Settings. An available update adds an icon beside Search, including in the collapsed rail. Clicking it starts the download and shows progress in place. Plug installs and restarts after the download. Linux can prompt for system authorization (D-169). A failed attempt leaves a retry on the icon. Update availability uses the icon alone.

**Search (D-098).** The search at the top works across categories from every page. An exact sidebar name lists that page first, followed by its entries. Otherwise favor titles over descriptions and keywords. Accept words in any order and ignore case, repeated spaces and punctuation between words. Enter opens the first match. Key Bindings has its own shortcut filter. See [search verification](research/plug-app-verification.md#settings-search).


**Accepted (D-093).** Apply the [bundled settings rule](architecture.md#bundled-settings) to every category. The [terminal font picker](research/plug-app-verification.md#terminal-font-picker) lets users search installed fixed-width fonts, adjust size, preview changes and restore bundled defaults. Plug handles font fallbacks. Typography loads font defaults and installed choices when the page opens (D-127). Verified in the isolated Settings run, including choosing a font and restoring defaults. Selections update open Panes using the same [live font path](mods.md#showcase-delivery) as Layout changes (D-163). [Key Bindings](#key-bindings) demonstrates the same rule by recording a shortcut directly.

**Accepted (D-116).** Settings → Plugins shows an information icon beside every plugin name, including disabled plugins. Use the same button in the selected plugin’s settings header. Open a themed dialog with the full description and any live information. Escape or Close returns to the original view without losing pending edits or search results. Show a gear only for enabled plugins with settings. **Back to plugins** returns focus to the gear. See [verification](research/plug-app-verification.md#plugin-information).

**Settings consistency (D-089, D-206).** Follow Appearance for grouped rows, headings and action placement across the dialog. Give narrow windows more space for fields. Leave the Settings search row free of horizontal dividers. Group installed Plugins separately from contributed fields. Keep machine discovery separate from manual entry. About groups connection details, folders and diagnostics. See [visual verification](research/plug-app-verification.md#settings-review).

**Appearance (D-087, D-271).** Start with Theme & background. Group Theme, Match background and collapsed Theme adjustments together. Keep main and detached windows borderless across theme and focus changes, with no Appearance setting (D-292). Preserve the native shadow and resize area. Windows 11 supports full outline suppression. Older Windows versions can disable accent highlighting only. Give Background its own group below them with source, placement for images, opacity for artwork and a live preview showing a sidebar, tab strip and split panes. Keep Terminal background as a search alias (D-282). Follow with Terminal font, Workspace (Layout and Helpers), [Pane focus](#pane-focus-animation) and General. Align controls at the right of labeled rows. Keep the preview beside the animation selector, wrapping the pair together on narrow windows. General contains interface zoom. Sounds live in [Notifications](#notification-sounds). Sidebar visibility stays with the Layout through drag and `sidebar.toggle`. Omit it from Appearance and settings search (D-152). The percentage button resets zoom.

**Plug Startup Instructions information (D-124).** Show startup coverage on first display so the centered popup stays in place. Expanding the preview can resize it. See [verification](research/plug-app-verification.md#harness-support-popup).

**Refreshing settings (D-118).** Keep the current rows and keyboard focus while refreshing SSH suggestions or reloading a plugin. Reserve loading placeholders for the first scan. Show delayed progress without moving controls. When an SSH scan fails, keep the last results visible but prevent adding from them until the next successful scan.

**Machines (D-083).** List this computer first, then saved machines with connection state, version and applicable actions. Group [SSH suggestions](herdr-core.md#machines) separately with Add and Refresh. Keep manual entry available below them. Show the [verified update outcome](herdr-core.md#machines) in plain language and omit IPC error wrappers.

**Implemented (D-034, D-088):** a two-pane dialog with [Appearance](mods.md#management-ui), Notifications, Plugins, Machines, Key Bindings, Updates and About; cross-category search and Escape to close. See [storage](storage-and-restore.md) for the persisted settings and keys.

**Proposed (OQ-020):** the full settings scope below. These are subject areas, not a competing navigation design:

- **General / Appearance** — theme, terminal font and background, zoom, density.
- **Terminal** — Potential future technical controls for ligatures, cursor, scrollback and copy/paste behavior.
- **Keybinds** — edit bindings per context; reset to default.
- **Notifications** — in-app, OS, sounds, per-event (done, blocked, error), click behavior.
- **Integrations** — harness integrations installed/available per harness (herdr parity).
- **Mods** — Layout / Theme / Plugin manager (OQ-026).
- **About / Updates** — app version, herdr-core version, update actions.

The current UI is in the default Layout; a separately bundled settings Plugin and a schema registry remain proposals. Global settings are the proposed v1 scope; per-machine and per-Space overrides remain open (OQ-020). Reference terminal options include line height, cell width, scroll speed, and minimum contrast.

## Key Bindings

**Accepted (D-091)** Settings provides a visual editor for supported actions. **Implemented** Search by action or shortcut, filter by group or unassigned actions, click a binding to edit or remove it, or assign additional keys. Record a shortcut with the same normalization as dispatch. Escape cancels recording. Choose Global or Terminal only. Terminal takes priority in a pane. Identify same-scope conflicts before explicit reassignment and flag overlap across scopes. Restore defaults requires confirmation. Include active plugin commands and available layouts and themes. See [verification](research/plug-app-verification.md#shortcut-editor).

The current `keys.json` merges user `global` and `terminal` overrides with bundled defaults. Capture and dispatch are kernel mechanisms; the keymap and Settings presentation are bundled. herdr-app is the reference for additional `mod:<name>` / `layout:<name>` contexts, `send:` byte actions, and action names for Spaces, Tabs, Panes, agents, Layouts, mods, palette, settings, help, copy/paste and search. Exact defaults, additional contexts and herdr-style prefix keys remain open (OQ-019).

## Notifications — Accepted + open (D-011, OQ-021)

- **D-107.** Show just the harness type and event in both notification surfaces, for example “Codex finished” or “Claude Code needs attention”. Omit nicknames, terminal IDs and free-form titles. Use Agent for an unidentified reporter and Terminal for an unidentified exit. Preserve the address for activation and the Pane and Agent hover tooltips.

- **Accepted (D-246).** Show the same themed card in Plug while focused and in a non-activating stack while unfocused or minimized. Use [notification preferences](#notification-preferences) to choose its location. Use the display work area so the taskbar stays clear. Terminal and plugin events use this route, as do [automation alerts with sound requested](../app/AUTOMATION.md#showing-a-notification). Do not post OS notifications or write to Windows Notification Center.
- **Activation (D-075).** Clicking a desktop card restores Plug. For a terminal target, check the original machine and terminal before raising the window, then select its current Space, Tab and Pane. A stale target or the dismiss button clears the card without changing focus. Returning to Plug moves remaining cards back inside with the same expiry. Open cards follow live theme changes.
- **Open (OQ-021, OQ-022).** In-app history, per-client seen state and tray behavior.

### Notification preferences

**Accepted (D-250).** Settings → Notifications saves changes immediately. Keep these groups compact, searchable, keyboard accessible and usable at narrow widths. Disabled routes retain their choices. Preferences govern delivered events, separate from local command feedback, recovery errors and plugin subscriptions.

- **General.** Notifications, in-app alerts, desktop alerts, suppression during another app’s fullscreen session and respect for Windows Do Not Disturb start on. Hiding details starts off. When enabled, replace notification titles and bodies with a generic message without losing activation. Suppress sound along with a blocked desktop alert.
- **Appearance and placement.** Use a visual four-corner selector, initially lower right. Offer Plug’s display (default), primary, pointer and each connected display. Fall back to Plug’s display when disconnected. Start with a seven-second timeout, four visible cards, slide and fade, standard size and pause on hover. Honor reduced motion. Send a temporary test card to the chosen desktop location even while Settings has focus. Use sample content and the selected appearance.
- **Events and sounds.** Independent in-app and desktop switches default on for completed, attention, error, exit and each plugin event. Keep the master sound switch, choices and previews below. Show the event name once with its controls. Reflow without horizontal scrolling.
- **Behavior.** Collapse by default. Start with focused-pane notifications off, grouping identical repeats on, persistent attention alerts off and dismissal on focusing the source pane on. A minimized or unfocused window does not count as reading the selected pane. Group only the same event, content and terminal identity. Retain persistent attention until dismissal or source focus, subject to the selected focus rule. Returning to Plug respects the in-app route.

### Notification sounds

**Accepted (D-166).** Show [active plugin events](mods.md#plugin-notifications) with the plugin name in the same searchable sound list. Apply the same master mute, background delivery, preview and optional terminal activation behavior. Retain choices by plugin and event across reloads.

**Accepted (D-164, D-165).** Settings → Notifications owns the master sound switch and a searchable selector with Preview for each event. Follow [Herdr’s completion and attention split](research/herdr-notes.md#notification-sound-categories) and distinguish Plug’s other existing notifications. Route by event identity, independent of title, harness, Machine and visual severity.

| Event | Default | Cue |
|---|---|---|
| Agent finished (done) | Chime | Rising pair |
| Needs attention (blocked) | Knock | Two short taps |
| Agent error (error) | Warning | Alternating pitches |
| Terminal exited (exit) | Fade | Soft falling pair |

Each selector offers System, Chime, Droplet, Pulse, Knock, Warning, Fade and Silent. Preview plays that row even with the master switch off. System uses the system beep for both preview and delivery. Silent disables Preview and mutes only that event. The master switch retains all choices. Play the chosen sound once for a desktop popup. Muting leaves visual alerts and activation intact.

Save one choice at a time in `sounds.events`. A valid event override wins over the previous shared `sounds.tone`, then use the category default. Preserve an explicit System choice. Check all event and sound combinations, previous preferences, partial updates, mute, preview cleanup, search and narrow widths.

**Verified 2026-12-18.** Isolated Windows Settings run `plug-settings-mxso31f0-i04vo` checked all four default selections, identical menus, six synthesized previews through muted Web Audio, Silent, master mute, independent saves and search focus. Captures at 1280 and 620 px showed no horizontal overflow. Palette and Pane focus regressions passed (`plug-palette-mxso3ct2-446xm`, `plug-focus-mxso3ggv-y50f4`). [Routing tests](../app/tests/notification-sounds.test.ts) exercise every event and choice with sound on and off. Offscreen runs suppress desktop delivery and cannot verify speaker output.

## Pane focus animation

**Accepted (D-085, D-090).** Settings → Appearance → Pane focus animation offers None, Border Pulse, Glow, Flash, Trace (default) and Spotlight. The default Layout previews the choice on two small sample panes and saves paneFocusAnimation in app settings. While visible, the preview alternates between samples every two seconds (D-270). Activating either sample by click or keyboard plays the effect immediately and restarts the countdown, even on the same sample (D-119). Automatic replay pauses offscreen, in hidden windows, with reduced motion or with None selected. With None, activating an example still moves the focus border immediately without playing an animation (D-123). Verified click replay, keyboard activation, and switching the None preview border with `node app/scripts/pane-focus.mjs`. Spotlight dims the other visible panes and uses Glow when only one pane is visible.

Animate the destination for 500 ms using the active Theme's accent or background. Agents, notification activation, directional navigation, tab and Space navigation, palette actions and explicit mod focus requests all qualify. Repeating a jump restarts the effect. Direct clicks that change the focused pane animate by default, so **Hide direct pane clicks** starts unchecked (D-102). Clicking the focused terminal or its header cancels any running effect without starting another (D-121). Verified on the terminal and header with `node app/scripts/pane-focus.mjs`, including focus changes and repeat keyboard navigation. The animatePaneClicks preference defaults to true. Existing saved values take precedence. None disables the toggle and preserves its saved value. Leave passive refresh, restoration, typing and resizing quiet.

The renderer identifies navigation and pointer requests separately from stored view state. The Layout draws pointer-transparent overlays without changing terminal geometry or input. See [isolated checks](research/plug-app-verification.md#pane-focus-animation).

## Bundled UI style guide

**Accepted (D-142).** Apply this to the default Layout and every surface shipped by a bundled Plugin. Plug is a compact terminal workspace. The sidebar and headers help you find work, see its state and act on it while the terminals take most of the window.

Use feature names in controls and instructions (D-345). Reserve Herdr names for cases where identifying the specific app, service or integration helps the user act.

Follow the [bundled UI rule](README.md#shared-bundled-ui-and-files--git) when adding or changing controls. See the [authoring guide](../app/MODDING.md#shared-bundled-ui) for components and packaging.

**Accepted (D-323).** Follow the [hosted view background contract](../app/MODDING.md#hosted-views) for every new dock and workspace tab. Test plain and **Span app** artwork at narrow and expanded sizes.

**Design recommendation (D-324, D-326).** Offer **Detach** and **Dock** for every side dock plugin when supported. Offer **Expand** and **Restore** only when extra workspace helps the task, such as comparing files side by side. Skip them for compact forms and lists. Use `PanelToolbar` and `PanelButton` from `panelControls(React)` for the complete Files & Git treatment. Keep the shared spacing, transparent backgrounds and interaction states. See [hosted views](../app/MODDING.md#hosted-views) for preserving state and handling unavailable windows.

Remember where the user left each panel. Save visibility separately from docked or detached mode, load both in `activate` and use `restoreOnStartup`. Hidden or closed panels stay closed. `ctx.useDetachedWindow` restores normal position and size automatically. Use a stable `placementKey` per distinct window within a plugin. Test moving, resizing, docking, closing and restarting, including after removing a monitor.

**Accepted (D-327).** For every new or changed bundled mod, start from the equivalent Files & Git surface. Reuse whole shared controls. Match layout, sizing, spacing, icon treatment, theme tokens, focus, hover, selection, disabled states and tooltips. Extract missing patterns once for both consumers. Follow the [bundled mod design baseline](../app/MODDING.md#shared-bundled-ui) and compare rendered controls at wide and narrow sizes. Check keyboard use and detached windows when supported.

### Choosing values

**Accepted (D-172, D-173).** Across Plug, when the user is choosing an existing value, present the choices Plug can determine. Use a folder picker for local directories, searchable lists for discovered items and switches for independent options. Build a suitable control when one is missing. Keep choices scoped to the selected machine or repository. When discovery is incomplete, provide a way to enter an unlisted value. Keep typing for search, original content, names and credentials.

**Directory pickers (D-188).** Reopen each local folder picker at its own last confirmed directory across sessions. Start in the user's home directory on first use or if the remembered path is unavailable. Cancellation leaves the previous selection intact.

The [choice control audit](reviews/2026-12-18-choice-controls.md) tracks remaining gaps in Space creation, worktrees, Jira and Machines.

### The workspace in practice

In the workspace reference, Search, tabs and window controls share one shallow top row. Machines and Spaces sit above Agents in the sidebar. Indentation, quiet section labels and one divider explain the hierarchy. The three terminal panes meet at shared edges and their headers blend into the work surface. The active Tab has a thin accent line, the selected Space has a tinted row and the focused Pane has a thin outline. Names stay prominent. Counts, machine labels and timestamps stay smaller and quieter. Program marks, swatches, status dots and spinners carry meaning in a small space. The screenshot's violet, pink and cyan come from the selected Theme.

### Design rules for new features

- **Group with alignment and spacing.** Use the existing rows, headers, spacing and control sizes for similar things. Keep sections compact and leave usable room for labels and hit targets. Add a surface when it distinguishes a separate layer, such as a popup over a terminal.
- **Make borders earn their space.** Use a single thin boundary when it identifies the focused Pane, makes a field recognizable, separates adjacent regions, or distinguishes a floating menu or dialog. Adjacent panes share an edge. Ordinary rows and nested groups stay flat. Context menus use one outline per popup, transparent rows at rest and a compact swatch picker.
- **Spend accent color on meaning.** Use semantic Theme tokens for surfaces, text, hover, selection, focus, danger and status. Reserve saturated color for state or an available action. Support live theme and hue changes. Preserve recognizable tool logos and supply a label, shape or other cue alongside color where someone needs to distinguish states.
- **Keep actions close to what they affect.** Reuse the established tab actions, inline controls, context menus and dialogs. Keep frequent actions discoverable. Reveal secondary actions on hover and keyboard focus, preserve the row's size and give icon-only controls accessible names. Put progress and errors beside the action that caused them when that context is available.
- **Write only what helps someone act.** Prefer short labels in plain language and quieter secondary details. Titles, badges, instructions and counts earn a place when they help someone find, understand or change something. Follow the [bundled settings rule](architecture.md#bundled-settings) for controls.
- **Keep feedback steady.** Maintain a visible keyboard focus cue and distinguish it from selection. Keep the anchor, focus and neighboring rows still when actions or status arrive. Use motion for state changes that benefit from it and honor reduced motion.

For review, compare the feature beside existing Plug UI at wide and narrow widths. Check default, hover, focus, selected, disabled and error states where applicable. Try a light and dark Theme, including a live theme change. Keep only the outlines, labels and surfaces that aid comprehension or interaction.

## Themes and look

**Theme adjustments (D-259, D-261, D-264, D-267, D-271).** The Theme adjustments summary names the active theme, Image colors or Gradient colors and shows Custom for active changes. Expand it to choose Simple or Advanced on the Mode row. Search opens the controls automatically. Simple shows one slider on that row. Advanced groups Hue, Saturation and Brightness under Background and Accent. Show these groups side by side when space permits. Each adjustment starts at zero relative to the simple hue setting. Choose Simple to restore that setting. Each theme remembers the mode and values separately across restarts. Reset beside a slider clears just that adjustment. In Advanced mode, Reset all on the Mode row clears all six adjustments for the current palette and keeps Advanced selected (D-263). It preserves the Simple hue and is disabled when all six values are zero.

**Accepted (D-114, D-262, supersedes D-115).** Simple rotates backgrounds and accents together through 360 degrees. Advanced adjusts the two groups independently. Backgrounds include window and terminal surfaces, borders, hover backgrounds and dividers. Accents include the cursor, selection and divider hover. Status colors including Working, text, ANSI and application truecolor stay fixed. The same rules apply when following terminal artwork.

Simple preserves neutral grays. Advanced hue adds a subtle tint to neutral surfaces between the endpoints. Saturation ranges from -100% (gray) through zero (unchanged) to +100% (fully saturated at the same lightness). Brightness blends up to 40% toward black or white. Both modes preview live and save after a short pause. The [hue check](../app/scripts/theme-hue.mjs) verifies live terminal colors, keyboard adjustment, per-theme saves, restart and reset.

**Accepted (D-106).** Hover tooltips across Plug use the active Theme, including tooltips provided by Layouts and Plugins. Preserve existing tooltip text and update open tooltips on a theme switch. Keep hover tooltips beside the current pointer, including when the pointer moves within a header. Verified in isolated Electron at two widths, including edge placement and live theme switching.

**Accepted (D-104, D-108).** Pane headers, tabs, and Agents share the active Theme's working color and indicator style. The default Layout uses theme tokens for blocked labels, overlay backdrops, and shadows. Reduced motion keeps the working indicators visible and still. Plug applies core status events as they arrive, with periodic refresh as a fallback. Verified on Windows in isolated Electron at 1400 and 940 pixels with `node app/scripts/layout-theme.mjs`. It checks dark, custom light, live reload, and reduced motion. Program logos keep their brand artwork.

**Accepted and implemented (D-047).** Settings > Appearance offers Graphite Dark (default), Paper Light, Cyberpunk (neon pink and cyan over violet), Modern Dark (VS Code-inspired charcoal and blue), and Graphite Aqua (dark grey with aqua blue highlights). Each includes a matching 16-color terminal palette.

Plug uses JSON theme tokens (D-029); themes update existing terminal surfaces without recreating them (D-037), and supported terminal applications receive color-scheme reports (D-041). Overlay scrollbars reveal their thumb on hover or scroll, subject to [terminal focus](README.md#09-terminal-viewport) (D-254). Terminal scrollbar colors derive from the terminal foreground (D-034/D-035). Whether UI colors can follow the terminal palette, how far Themes may affect structure, and plugin override rules remain open (OQ-024). The visual-target proposal is to use herdr-app's sidebar/tab/pane structure with Plug's semantic tokens and MultiAgent styling where it fits (OQ-008/OQ-036).

**Live theme switching (D-037, D-041, D-052).** The most recent selection wins, including a return to the current theme while another file loads. Ignore obsolete successes and failures. Recolor default and indexed text in the live grid and scrollback, including parked terminals when shown again. Retain explicit application RGB values, the emulator, and the reading position. Applications that draw their own truecolor palettes control their repaint. Only Ghostty sends theme change reports, and only when the application enables mode 2031. Using the alternate screen alone does not opt an application in.
