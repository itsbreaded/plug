# Layout API and slots

Keep **Span app** artwork visible through hosted panels. When the shared image is active, make the dock or tab containing `[data-plug-backdrop]` transparent and provide translucent `--plug-panel-chrome`. Keep covered terminals hidden during expansion. See [panel backgrounds](plugin-api.md#common-entry-points).

`layouts/<id>.js` exports a default factory receiving `LayoutApi` and returning a React component. Use `api.TerminalPane` for existing terminals. `api.useWorld()` and `api.useView()` subscribe to changes, `api.getActiveContext()` resolves active placement. `api.setLayoutState(key, value)` saves local JSON preferences under the active Layout ID. The terminal engine owns emulator lifetime. Use a transient preview only for an unplaced terminal and release it on unmount.

Keep helpers and assets under `layouts/<id>/`. Rename both entry and directory when deriving another Layout and update every import prefix. Include generated modules. For assets, use `api.assetUrl(new URL('./starter/badge.svg', import.meta.url), signal)` and abort on unmount. The starter shows a relative module and an asset. Use `api.useLayoutCommand` for scoped shortcuts. Provide an exit to Default.

## Default Layout

Advertise supported names in the exported `pluginSlots` array and host them. `api.renderPluginPanels(slot, placement, view)` supplies error boundaries. Use stable placement IDs. `PluginPlacement` defines optional fields. Terminals advertises no slots.

| Slot | Host behavior |
| --- | --- |
| `space.inline`, `pane.header` | Per Space badge or per-pane header with placement identity |
| `sidebar.extra`, `status.right`, `workspace.bottom` | Shared sidebar, status row and collapsible bottom contributions |
| `agents.header` | Compact indicators in the expanded Agents heading |
| `workspace.right` | Dock tools from `getPluginViews` with item IDs, hidden, expand, close and optional detach controls |
| `workspace.tab`, `workspace.overlay` | Full local view or dialog. Supply focus targets and handle dismissal |
| `settings.plugin`, `plugin.info` | Per-owner preferences or details. `dismiss` is optional |
| `terminal.decoration`, `agent.activity` | Passive overlay or lifecycle-managed activity publisher |
| `menu.space`, `menu.tab`, `menu.pane` | Query static and dynamic menu actions with the corresponding target and placement |

For dynamic right-panel tools, subscribe with `api.useKernelState()` and query `api.getPluginViews('workspace.right')` on render. `ctx.views.refreshItems()` changes `pluginRevision`. Match by Plugin, contribution and item IDs so a label change or reorder preserves the draft. Release selections and retained panels whose IDs disappear.

Default honors the first eligible right-panel restore request before a tool has been chosen. A supporting Layout decides how to honor that metadata. Both CLI pane controls and Plugin calls to `ctx.views.openWorkspace` require the synchronous `WorkspacePane` provider on the mounted component. Advertising and rendering alone only displays content. See the starter and `Component.workspacePane` in `.plug/MODDING.md`.

## UI conventions

Prefer readable labels, keyboard navigation, visible focus, restrained borders and inherited Theme variables. Test narrow widths and font changes. For native fields and buttons copy `forms.js` from `.plug/bundled-ui/`. Include its scoped CSS in every document. Navigation needs forms, palette needs navigation and layer styles. The optional viewport adapter expects compatible host-bound libraries supplied by the author.
