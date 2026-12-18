# Default bundled experience

**Status:** [Day-one scope](product.md#day-one-scope-accepted) is Accepted; the current bundle implements part of it. Open behavior below is not a claim of support.

## Default shell

Newly opened panes use the Layout's agent detection for terminal tooltips. Rendering the pane continues for shells and agents.

**Accepted (D-125).** The Agents pin scales to the timestamp slot and the row height. Showing the pin leaves the neighboring title, details, and status in place. The sidebar verification measured timestamp slots from 13.3 to 21 pixels wide at two sidebar widths and confirmed that the neighboring bounds stayed fixed.

**Accepted (D-122).** Hover any part of an Agents row to reveal the pin in the timestamp slot. The timestamp returns when the pointer leaves the row. Verified in isolated Electron at 1140 and 940 pixels, including the fixed timestamp slot and restoration on pointer exit.

**Accepted (D-112).** Idle uses the same filled gray circle in tabs, pane headers, and Agents rows. Tabs keep the status icon vertically centered in a fixed-width slot beside Close, with the title to its left. Verified that the title and indicator keep their positions when switching from Idle to Working.

**Accepted (D-111).** Agents rows show the remote machine name on the second line beside the Space and agent details. The first line gives that space to the agent title. Verified with a remote agent on a separate isolated core at 1400 and 940 pixels. Local rows omit the machine label.

**Accepted (D-110).** A pane header and its Agents row show the same terminal ID and details. The pane header tooltip stays close to the pointer. Verified at two window widths.

**Accepted (D-109).** Pane headers blend into the terminal background without a separate border. The status icon sits on the right and uses the same shape and color as Agents. The pane actions expand beside it on header hover or keyboard focus. Verified in isolated Electron at 1400 and 940 pixels with `node app/scripts/working-motion.mjs`. The test checks hidden actions, hover and keyboard reveal, matching idle indicators, event delivery, and synchronized terminal output from a fixture.

- **Accepted (D-103)** Drag the sidebar edge left to collapse it to a rail and drag the rail edge right to expand it. The sidebar tracks the pointer and animates to its resting width on release. Toggle controls also animate. Honor reduced-motion preferences and retain the last expanded width when collapsing. Verified on Windows in isolated Electron at 1400 and 940 pixels with a live terminal. Run `node app/scripts/sidebar-drag.mjs` with `PLUG_BACKGROUND_TEST=1` to check drag, toggle, and reduced motion.

- **Accepted (D-099)** The expanded sidebar header is a full-width **Search** bar with a single background and a one-pixel border (D-100). The border was verified on Windows at 1400 and 940 pixels. The Plug icon appears to the left of **Search** (D-117). Verified at 1400 and 940 pixels, including opening the palette from the Search control. Settings and Collapse sit inside the bar at the right edge. The command palette shortcut remains available. Verified in isolated Electron at 1400 and 940 pixels. Search, Settings, and Collapse all worked.

- **Accepted (D-097)** The expanded sidebar shows **Search or run** without a border or inline shortcut label. The command palette key binding remains available. Verified in isolated Electron at 1400 and 940 pixels, including opening the palette by clicking the control.

- **Implemented:** the default Layout and light/dark Themes ship as mods. No Plugin is bundled (D-031); the plugin starter is separate. The normal shell is herdr-like: a unified top row with **Search or run**, Settings, tabs and window controls (D-032/D-037/D-038). There is no bottom status bar or separate help menu; `app.help` opens key bindings in Settings. Remaining visual direction is tracked in OQ-008/OQ-035; decisions already made on the shipped shell stand.
- **Spaces:** the data hierarchy is Machines → Spaces → Tabs → Panes (D-005). The default sidebar shows Machines and Spaces; the tab bar and pane area show Tabs and Panes separately. Machine rows show connection status and agent counts, can collapse, and offer Add Space; Space rows can close and pulse when working (D-032). The parity target includes create/rename/close at the Space, Tab and Pane levels, splitting, zoom, move/reorder, and choosing a Space directory (OQ-023 for cwd policy).
- **Agents:** Blocked/Done/Working/Idle groups, idle collapsed by default; working spinners on agent rows and tabs; clicking a Done agent focuses its pane and clears Done (D-032). Keep herdr parity as the target for recognition, naming, status rollups and per-client seen/done behavior; the complete [harness support layer](herdr-core.md#harness-support-day-one-d-010) and notification semantics remain open (OQ-005, OQ-021).
- **Command palette and settings:** part of the default Layout; reuse MultiAgent patterns where they fit (D-019, OQ-036). See [mods](mods.md) for management requirements, [architecture](architecture.md#recovery) for recovery, and [storage](storage-and-restore.md) for persistence and restoration.

## Terminal and multiplexer behavior (herdr parity target)

herdr is the behavioral reference. Expected at the terminal level:

- Ghostty / libghostty rendering and input with kitty image support (D-004).
- Real herdr-core terminals shared with **herdr-app desktop** (D-020/D-026), not the TUI.
- BSP tiling with horizontal/vertical splits, click to focus, and mouse resizing. Pane-header drag shows edge directional split zones and a center swap zone; Escape cancels. Drag rearranges only Plug's view and preserves the live terminal (D-036). Pane edges stay flush with a one-pixel themed divider visible at rest in both directions. Hovering or dragging the divider uses the resize accent color (D-113). Windows Electron screenshots at 1400 and 940 pixels confirmed the one-pixel line in both orientations and the hover color change. Only the focused pane has an inset highlight with rounded window corners and straight shared edges (D-039/D-040).
- Mouse selection, copy/paste, keyboard navigation, search/copy mode, links and scrollback are parity scope. See [selection and copy](terminal-selection.md) for implemented selection and proposed extensions, and [terminal viewport](terminal-viewport.md) for focus, first paint and Tab/Space return.
- Explicit text paste uses bracketed paste. Local Windows image paste cues OMP to read the OS clipboard; remote image paste transfers the PNG to the focused terminal's machine and pastes the resulting path (D-027). Only explicit paste into the focused, attached terminal reads the clipboard.

## Settings

**Search (D-098).** The search at the top works across categories from every page. An exact sidebar name lists that page first, followed by its entries. Otherwise favor titles over descriptions and keywords. Accept words in any order and ignore case, repeated spaces and punctuation between words. Enter opens the first match. Key Bindings has its own shortcut filter. See [search verification](research/plug-app-verification.md#settings-search).

**Harness Support (D-095).** [Session folders](research/plug-app-verification.md#compact-session-folders) pairs Machine with Harness and the folder input with Add folder where width permits. Keep the active search paths visible, wrap long paths and explain the effect on discovery in plain language. Changing the target clears any pending path and validation error.

**Accepted (D-093).** Apply the [bundled settings rule](architecture.md#bundled-settings) to every category. The [terminal font picker](research/plug-app-verification.md#terminal-font-picker) lets users search installed fixed-width fonts, adjust size, preview changes and restore bundled defaults. Plug handles font fallbacks. Typography loads font defaults and installed choices when the page opens (D-127). Verified in the isolated Settings run, including choosing a font and restoring defaults. Saving applies to new or reconnected panes. [Key Bindings](#key-bindings) demonstrates the same rule by recording a shortcut directly.

**Accepted (D-116).** Settings → Plugins shows an information icon beside every plugin name, including disabled plugins. Use the same button in the selected plugin’s settings header. Open a themed dialog with the full description and any live information. Escape or Close returns to the original view without losing pending edits or search results. Show a gear only for enabled plugins with settings. **Back to plugins** returns focus to the gear. See [verification](research/plug-app-verification.md#plugin-information).

**Settings consistency (D-089).** Follow Appearance for grouped rows, headings and action placement across the dialog. Give narrow windows more space for fields. Preview Terminal typography before saving. Group installed Plugins separately from contributed fields. Keep machine discovery separate from manual entry. About groups connection details, folders and diagnostics. See [visual verification](research/plug-app-verification.md#settings-review).

**Appearance (D-087).** Group Layout and theme, [Pane focus](#pane-focus-animation) and General separately. Align controls at the right of labeled rows. Keep the preview beside the animation selector, wrapping the pair together on narrow windows. General has separate rows for sidebar visibility, notification sounds and interface zoom. The percentage button resets zoom.

**Harness Support information (D-124).** Show startup coverage on first display so the centered popup stays in place. Expanding the preview can resize it. See [verification](research/plug-app-verification.md#harness-support-popup).

**Refreshing settings (D-118).** Keep the current rows and keyboard focus while refreshing SSH suggestions or reloading a plugin. Reserve loading placeholders for the first scan. Show delayed progress without moving controls. When an SSH scan fails, keep the last results visible but prevent adding from them until the next successful scan.

**Machines (D-083).** List this computer first, then saved machines with connection state, version and applicable actions. Group [SSH suggestions](herdr-core.md#machines) separately with Add and Refresh. Keep manual entry available below them. Show the [verified update outcome](herdr-core.md#machines) in plain language and omit IPC error wrappers.

**Implemented (D-034, D-088):** a two-pane dialog with [Appearance](mods.md#management-ui), Terminal, Plugins, Machines, Key Bindings, and About; cross-category search and Escape to close. See [storage](storage-and-restore.md) for the persisted settings and keys.

**Proposed (OQ-020):** the full settings scope below. These are subject areas, not a competing navigation design:

- **General / Appearance** — theme, zoom, density.
- **Terminal** — Ghostty-related options, font, ligatures, cursor, scrollback, images, copy/paste behavior.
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

- **Required:** the bundled UI provides in-app and OS notifications, with settings. Events follow herdr: at least agent done and blocked, plus other events herdr notifies on. Clicking a notification focuses the originating pane.
- **Implementation status:** the app has in-app and native notification primitives; those do not establish full bundled agent-event delivery or click-to-focus parity. Configurable sound alerts remain part of the target.
- **Proposed/open (OQ-021/OQ-022):** notification history, per-event sounds, per-client seen/done semantics, OS permission prompts, and minimized/tray/background behavior. The proposal is to require the app to be running.

## Pane focus animation

**Accepted (D-085, D-090).** Settings → Appearance → Pane focus animation offers None, Border Pulse, Glow, Flash, Trace (default) and Spotlight. The default Layout previews the choice on two small sample panes and saves paneFocusAnimation in app settings. Clicking or keyboard-activating either sample replays the selected effect with that sample as the destination (D-119). With None, activating an example still moves the focus border immediately without playing an animation (D-123). Verified click replay, keyboard activation, and switching the None preview border with `node app/scripts/pane-focus.mjs`. Spotlight dims the other visible panes and uses Glow when only one pane is visible.

Animate the destination for 500 ms using the active Theme's accent or background. Agents, notification activation, directional navigation, tab and Space navigation, palette actions and explicit mod focus requests all qualify. Repeating a jump restarts the effect. Direct clicks that change the focused pane animate by default, so **Hide direct pane clicks** starts unchecked (D-102). Clicking the focused terminal or its header cancels any running effect without starting another (D-121). Verified on the terminal and header with `node app/scripts/pane-focus.mjs`, including focus changes and repeat keyboard navigation. The animatePaneClicks preference defaults to true. Existing saved values take precedence. None disables the toggle and preserves its saved value. Leave passive refresh, restoration, typing and resizing quiet.

The renderer identifies navigation and pointer requests separately from stored view state. The Layout draws pointer-transparent overlays without changing terminal geometry or input. See [isolated checks](research/plug-app-verification.md#pane-focus-animation).

## Themes and look

**Accepted (D-114).** Appearance includes a 0–360° theme hue slider beside the Theme setting and a reset button. Adjustments preview immediately and save per theme after a short pause. Reset restores the original colors. The hue shift applies across the full active palette (D-115), including window and pane backgrounds, text, status colors, and terminal ANSI, default text, and cursor colors. Each color keeps its saturation, lightness, and opacity. Shades of gray have no hue to shift, and application-defined truecolor stays intact. Verified in isolated Electron at 1400 and 940 pixels with `node app/scripts/theme-hue.mjs`, including live recoloring of existing ANSI text, preserved application truecolor, keyboard adjustment, per-theme saves, restarting, and reset.

**Accepted (D-106).** Hover tooltips across Plug use the active Theme, including tooltips provided by Layouts and Plugins. Preserve existing tooltip text and update open tooltips on a theme switch. Keep hover tooltips beside the current pointer, including when the pointer moves within a header. Verified in isolated Electron at two widths, including edge placement and live theme switching.

**Accepted (D-104, D-108).** Pane headers, tabs, and Agents share the active Theme's working color and indicator style. The default Layout uses theme tokens for blocked labels, overlay backdrops, and shadows. Reduced motion keeps the working indicators visible and still. Plug applies core status events as they arrive, with periodic refresh as a fallback. Verified on Windows in isolated Electron at 1400 and 940 pixels with `node app/scripts/layout-theme.mjs`. It checks dark, custom light, live reload, and reduced motion. Program logos keep their brand artwork.

Plug uses JSON theme tokens (D-029); themes update existing terminal surfaces without recreating them (D-037), and supported terminal applications receive color-scheme reports (D-041). Overlay scrollbars reveal their thumb on hover or scroll; terminal scrollbars derive colors from the terminal foreground (D-034/D-035). Whether UI colors can follow the terminal palette, how far Themes may affect structure, and plugin override rules remain open (OQ-024). The visual-target proposal is to use herdr-app's sidebar/tab/pane structure with Plug's semantic tokens and MultiAgent styling where it fits (OQ-008/OQ-036).
