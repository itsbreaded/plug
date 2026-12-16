# Default bundled experience

**Status:** day-one scope Accepted (D-005, D-006, D-010..D-015, D-018); detailed behavior Proposed/open.

Everything here ships as **bundled mods** (the default Layout + default Plugins + default Theme) in the same format and through the same loader as user mods, and any of it can be disabled or replaced (D-007). The default bundle is the reliable floor, not a feature pile (D-018): if a feature can be a mod, it is a mod.

## What ships in the bundle

- **Default Layout** — a herdr-like shell: Spaces sidebar, Agents sidebar, tab bar, pane area. The exact look is open (OQ-008); the owner's reference screenshot has not arrived (OQ-035). Starting candidate: the herdr-app default model (`sheet-side`, `sheet-tabs`, `sheet-pane`, `layouts/main.json`) restyled with our tokens.
- **Spaces UI** — the Spaces sidebar showing `Machines → Spaces → Tabs → Panes`; create/rename/close Space, Tab, Pane; horizontal/vertical splits; zoom; move/reorder; Space directory.
- **Agents UI** — the Agents sidebar: recognized harnesses with idle / working / done / blocked state, rollups to Tab/Space/Machine, jump to the agent that needs attention, per-client done behavior, rename, agent list (herdr parity; the owner: "all of that, basically like herdr default layout ships in the default bundle").
- **Settings UI** — persistent settings, including kernel-owned settings, terminal behavior, appearance, keybindings, notifications, machines, integrations, and the mod manager (Layout / Theme / Plugin). See below.
- **Keybinds** — capture, dispatch, editable bindings, persistent storage.
- **Command palette** — reusable styling/patterns from MultiAgent (D-019).
- **Themes** — runtime-loaded; the default Theme applies to the Layout and is inherited by plugins (D-007).
- **Notifications** — in-app and OS; click focuses the pane that triggered it; sounds; settings.
- **Machines** — SSH (incl. ProxyJump) management: suggestions from the system SSH config, app-owned config, add/remove, dedupe, herdr-core version per machine and remote update; a Machines section in settings/menu.
- **Harness support** — detection, status, integrations, resume, notifications for every harness herdr supports (port of herdr's layer; OQ-005).
- **Session restore + layout persistence** — bundled behavior on kernel storage (OQ-006, OQ-012).
- **Mod manager** — list/enable/disable/reload/errors for bundled and user mods (OQ-026).

Not in the default bundle (unless later chosen): a marketplace (may be built as a mod), a file/git explorer, Jira, annotation tools — the owner may add these as mods. The mod system exists so they do not have to ship.

## Terminal and multiplexer behavior (herdr parity target)

herdr is the behavioral reference. Expected at the terminal level:

- Ghostty / libghostty rendering and input with kitty image support (D-004).
- Real herdr-core terminals; same terminals shown in herdr and this app (D-002).
- Panes split horizontally/vertically in a BSP tiling tree; tabs; Spaces with directories; zoom; rename; drag/resize with the mouse; click to focus.
- Mouse selection and copy/paste; keyboard navigation; search/copy mode; URL/link interaction; scrollback.
- Keybindings: configurable, persistent, with defaults; herdr-app's `keys.json` (sections `global`, `terminal`, `mod:<name>`, `layout:<name>`) and action names (`space.select:1`, `pane.split:right`, `tab.next`, `layout.switch`, `layout.toggle:sidebar`, `mod.open:picker`, `app.palette`, `app.settings`, `agent.next`, `terminal.copy`, `terminal.paste`, `terminal.search`) are the reference — OQ-019.
- Settings persistence (zoom, sounds, font ligatures, terminal line height/cell width/scroll speed, minimum contrast, appearance are the herdr-app settings reference; our set is OQ-020).
- Sound alerts / in-app notifications tied to agent status (D-011).
- Session restoration after app close vs. machine restart (see storage-and-restore.md).

## Settings — Proposed (OQ-020)

One settings surface, persisted, with sections roughly:

- **General / Appearance** — theme, zoom, density.
- **Terminal** — Ghostty-related options, font, ligatures, cursor, scrollback, images, copy/paste behavior.
- **Keybinds** — edit bindings per context; reset to default.
- **Notifications** — in-app, OS, sounds, per-event (done, blocked, error), click behavior.
- **Machines** — SSH machines list, suggestions from system config, proxyjump, core version/update, connection state.
- **Integrations** — harness integrations installed/available per harness (herdr parity).
- **Mods** — Layout / Theme / Plugin manager (OQ-026).
- **About / Updates** — app version, herdr-core version, update actions.

Settings storage belongs to the kernel (schema + store); the UI is a bundled plugin, reusing MultiAgent's settings-panel styling where it fits (D-019, OQ-036). Whether any settings are per-machine or per-Space is open.

## Keybinds — reference and open model (OQ-019)

herdr-app's `keys.json` is the closest reference: sections by context with key → action-name strings; a `terminal` section can also send bytes (`send:<……>`). Defaults cover spaces/tabs/panes/agents/layout switching/palette/settings/help/copy/paste/search. Whether we adopt this exact model and default map, plus tmux-style prefix keys from herdr, is open. Key capture and dispatch are kernel; the default map and editor are bundled mods.

## Notifications — Accepted + open (D-011, OQ-021)

- In-app and OS notifications are supported; the default bundled UI provides them.
- Events follow herdr: at least agent done and blocked (and whatever else herdr notifies on); sounds are configurable.
- Clicking a notification focuses the pane that triggered it.
- Notification settings exist.
- Open: history, tray/background behavior when the window is minimized/closed, per-client seen/done semantics, OS permission prompts.

## Machines — Accepted + open (D-012, OQ-003, OQ-015)

- Suggestions from the system's `~/.ssh/config`; actual machines in the app's own SSH-config-format file; add/remove/edit; dedupe by address when an alias changes.
- SSH incl. ProxyJump; connection state; show herdr-core version per machine and update it remotely; Machines section in settings/menu.
- Open: mapping to herdr-core's machine registry (OQ-003), version/update flow (OQ-015), Space-to-machine relationship (OQ-004).

## Themes and look — open (OQ-024, OQ-008, OQ-035)

Runtime-loaded Themes apply to the Layout and are inherited by plugins by default. Whether the UI palette follows the Ghostty terminal theme, the token format, and how much structural styling a Theme may change are open. Styling approach can follow MultiAgent's semantic tokens (`ui.*` / CSS variables, no hardcoded palette) and herdr-app's JSON themes. The owner's screenshot is still missing.

## Recovery UX — Proposed (OQ-013, OQ-032)

If a mod breaks the shell, the app should still open to a working terminal (the kernel seed), show what failed, and offer a way to disable/reset the mod or Layout without editing files; errors should also be readable by the harness from disk/logs. Repeated failures can auto-disable the mod. None of this is decided beyond "it shouldn't crash the application" and "the terminal should be the stable system" (D-003).

## Anti-bloat stance (D-018)

Default bundle: only what is listed above, matching herdr's reliable behavior. Additional features are mods the developer adds when wanted. The kernel never grows to own a feature just because it is common. "Bundled" and "custom" are the same machinery — the bundled folder is just the defaults that ship.
