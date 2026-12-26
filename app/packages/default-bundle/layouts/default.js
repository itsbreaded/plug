import { notificationCss, notificationPage, notificationSearch } from './default/notifications.js';
import { programIcon, panelControls, forms, formCss, layers, layerCss, menuKey, searchPicker, commandPalette, paletteCss, trackResize, resizeKey, resizableSidebar, sidebarCss } from './default/generated/bundled-ui.js';

export const title = 'Default';
export const description = 'Baseline Plug shell: Spaces sidebar, tabs, split panes, palette, settings, machines and recovery-friendly terminal panes.';
export const pluginSlots = [
  'pane.header', 'space.inline', 'sidebar.extra', 'status.right', 'workspace.bottom', 'workspace.tab', 'workspace.right',
  'workspace.overlay', 'settings.plugin', 'plugin.info', 'terminal.decoration', 'agent.activity', 'agents.header', 'menu.pane', 'menu.tab', 'menu.space',
];

export const css = `
${formCss}
${layerCss}
${paletteCss}
${notificationCss}
.plug-shell { display:flex; flex:1; min-height:0; min-width:0; background:var(--plug-background); color:var(--plug-foreground); }
.plug-sidebar { user-select:none; background:var(--plug-chrome); }
.plug-sidebar :is(input,textarea,[contenteditable=true]) { user-select:text; }
${sidebarCss}
.plug-sidebar-content { display:flex; flex-direction:column; flex:1; min-height:0; overflow:clip; }
.plug-rail { display:flex; flex-direction:column; align-items:center; gap:8px; padding:10px 0; width:100%; }
.plug-space-list { display:flex; flex-direction:column; gap:2px; }
.plug-space-name { font-size:12px; font-weight:550; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.plug-space-inline { display:contents; }
.plug-space-badge { order:1; margin-left:auto; flex:none; font:inherit; font-size:9.5px; line-height:15px; min-width:0; max-width:min(112px, 50%); padding:2px 5px; border:none; border-radius:4px; background:var(--plug-raised); color:var(--badge-tone, var(--plug-accent)); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.plug-space-inline:has([data-plug-end]) .plug-space-badge, .plug-space-badge ~ .plug-space-badge { margin-left:0; }
.plug-space-inline:has(.plug-space-badge ~ .plug-space-badge, [data-plug-end]) .plug-space-badge { flex-shrink:1; }
.plug-space-label { display:flex; align-items:center; gap:inherit; min-width:0; }
.plug-space:has([data-plug-end]) .plug-space-label { min-width:min(32%, 84px); }
.plug-space button.plug-space-badge { cursor:pointer; }
.plug-space-inline .plug-plugin-error { display:none; }
.plug-space button.plug-space-badge:focus-visible { outline:1px solid var(--plug-accent); }
.plug-space button.plug-space-badge:hover { background:var(--plug-hover); color:var(--plug-foreground); }
.plug-tab-close, .plug-pane-btn { display:inline-flex; align-items:center; justify-content:center; border:none; background:transparent; color:var(--plug-dim); cursor:pointer; border-radius:4px; padding:0; line-height:1; }
.plug-tab-close:hover, .plug-pane-btn:hover { background:var(--plug-hover); color:var(--plug-foreground); }
.plug-agent { display:flex; align-items:center; gap:7px; padding:5px 7px; border-radius:6px; border:1px solid transparent; background:transparent; color:var(--plug-foreground); text-align:left; cursor:pointer; width:100%; min-width:0; }
.plug-agent:hover { background:var(--plug-hover); }
.plug-agent-sub { font-size:10px; color:var(--plug-dim); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.plug-agents-empty { color:var(--plug-dim); font-size:11px; padding:4px 7px; }
.plug-notes { border:1px solid var(--plug-border); border-radius:7px; background:var(--plug-surface); overflow:hidden; }
.plug-notes-head { display:flex; justify-content:space-between; padding:5px 7px; font-size:10px; color:var(--plug-muted); text-transform:uppercase; letter-spacing:.07em; border-bottom:1px solid var(--plug-border); }
.plug-notes-hint { color:var(--plug-dim); text-transform:none; letter-spacing:0; }
.plug-work { flex:1; min-width:0; min-height:0; display:flex; flex-direction:column; }
.plug-topbar { display:flex; align-items:stretch; gap:8px; height:38px; min-height:38px; background:var(--plug-chrome); padding:0 136px 0 8px; -webkit-app-region:no-drag; }
.plug-topbar .plug-tabs, .plug-topbar button { -webkit-app-region:no-drag; }
.plug-topbar-drag { flex:1; min-width:8px; align-self:stretch; }
.plug-tabs { display:flex; align-items:stretch; gap:2px; min-width:0; overflow-x:auto; overflow-y:hidden; scrollbar-width:none; }
.plug-tabs::-webkit-scrollbar { display:none; }
.plug-tab { display:flex; align-items:center; gap:6px; padding:0 8px 0 10px; min-width:120px; max-width:220px; border:none; border-top:2px solid transparent; border-bottom:2px solid transparent; background:transparent; color:var(--plug-muted); cursor:pointer; font-size:12px; white-space:nowrap; user-select:none; }
.plug-tab:hover { color:var(--plug-foreground); background:var(--plug-hover); }
.plug-tab.active { color:var(--plug-foreground); background:var(--plug-surface); border-bottom-color:var(--plug-accent); }
.plug-tab-name { overflow:hidden; text-overflow:ellipsis; }
.plug-tab-close { flex:0 0 18px; width:18px; height:18px; font-size:13px; opacity:0; }
.plug-tab:hover .plug-tab-close, .plug-tab.active .plug-tab-close, .plug-tab:focus-within .plug-tab-close { opacity:1; }
.plug-tab-add { border:none; background:transparent; color:var(--plug-muted); cursor:pointer; padding:0 8px; border-radius:5px; font-size:16px; }
.plug-tab-add:hover { background:var(--plug-hover); color:var(--plug-foreground); }
.plug-tab-strip, .plug-tools { display:flex; min-width:0; }
.plug-tab-strip { overflow:hidden; }
.plug-reconnecting { align-self:center; color:var(--plug-muted); font-size:12px; white-space:nowrap; }
.plug-space[inert], .plug-tab-strip[inert] { opacity:.7; }
.plug-tab-strip > .plug-tabs { flex:1 1 auto; }
.plug-tab-strip .plug-tab-add { flex:none; width:30px; }
.plug-tools { align-items:center; flex:none; gap:4px; }
.plug-tools:empty { display:none; }
.plug-tools[data-has-selection=true] > .plug-tab-add { color:var(--plug-accent); background:var(--plug-selected); }
.plug-tools .plug-menu { min-width:min(170px,90vw); }
.plug-tools > .plug-btn { width:108px; }
.plug-tools .plug-btn span, .plug-dock-bar strong { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.plug-sidebar .plug-icon-btn[aria-pressed=true], .plug-tools > [aria-pressed=true] { background:var(--plug-selected); color:var(--plug-foreground); }
.plug-menu.plug-overflow { max-height:70vh; max-width:min(380px,90vw); }
.plug-work-row { position:relative; flex:1; min-height:0; display:flex; container:work / inline-size; }
.plug-dock { position:relative; display:flex; flex-direction:column; flex:none; background:var(--plug-background); max-width:calc(100% - 260px); }
/* Keep measured rows and editor viewports sized while a retained dock is hidden. */
.plug-dock[inert] { position:absolute; inset:0 0 0 auto; visibility:hidden; opacity:0; pointer-events:none; }
.plug-dock-grip { position:absolute; left:-4px; width:8px; top:0; bottom:0; z-index:8; cursor:ew-resize; touch-action:none; }
.plug-dock-grip:focus-visible { outline:none; }
.plug-dock-bar strong { flex:1; font-size:12px; }
.plug-dock-body { flex:1; min-height:0; overflow:auto; position:relative; }
.plug-dock.expanded { position:absolute; inset:0; width:100% !important; max-width:none; z-index:7; }
.plug-dock.expanded .plug-dock-grip { display:none; }
@container work (max-width: 639px) {
  .plug-dock { position:absolute; inset:0; width:100% !important; max-width:none; z-index:7; }
  .plug-dock-grip { display:none; }
}
.plug-work-body { flex:1; min-height:0; min-width:0; display:flex; flex-direction:column; background:var(--plug-background); }
.plug-work-content { flex:1; min-height:0; min-width:0; position:relative; display:flex; flex-direction:column; }
.plug-work-content[inert], .plug-terminal-workspace[inert] { isolation:isolate; }
.plug-terminal-workspace { flex:1; min-height:0; display:flex; flex-direction:column; }
.plug-plugin-tab-view { position:absolute; inset:0; z-index:6; overflow:auto; background:var(--plug-background); }
.plug-plugin-bottom { flex:0 1 auto; max-height:40%; min-height:25px; overflow:auto; border-top:1px solid var(--plug-border); background:var(--plug-chrome); }
.plug-plugin-bottom > summary { padding:5px 10px; cursor:pointer; }
.plug-plugin-bottom-content { display:grid; gap:6px; padding:2px 10px 8px; }
.plug-plugin-modal-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:10px 12px; border-bottom:1px solid var(--plug-border); }
.plug-plugin-modal-body { padding:12px; overflow:auto; }
.plug-plugin-decoration { position:absolute; inset:0; z-index:2; pointer-events:none; overflow:hidden; }
.plug-overlay.plug-context-menu { background:transparent; -webkit-app-region:no-drag; }
.plug-menu-chevron { margin-inline-start:auto; display:inline-flex; color:var(--plug-muted); }
.plug-plugin-menu.swatches { width:36px; min-width:0; padding:2px; }
.plug-plugin-menu.swatches .plug-menu-item { justify-content:center; min-height:24px; padding:3px; }
.plug-menu-swatch { width:14px; height:14px; border-radius:3px; flex:none; }
.plug-menu-item[aria-checked="true"] .plug-menu-swatch { outline:1px solid var(--plug-foreground); outline-offset:2px; }
.plug-plugin-menu[aria-label="Space actions"] { width:min(192px, 90vw); }
.plug-workspace:has(> .plug-terminal-backdrop) { background:var(--plug-background); }
.plug-shell:has(> .plug-terminal-backdrop) { position:relative; isolation:isolate; }
.plug-shell > .plug-terminal-backdrop { z-index:-1; }
.plug-shell:has(> .plug-terminal-backdrop) :is(.plug-sidebar,.plug-topbar) { background:color-mix(in srgb,var(--plug-chrome) 24%,transparent); }
.plug-shell:has(> .plug-terminal-backdrop) .plug-work-body { background:transparent; }
.plug-shell:has(> .plug-terminal-backdrop) :is(.plug-dock,.plug-plugin-tab-view):has([data-plug-backdrop]) {
  background:transparent;
  --plug-panel-chrome:color-mix(in srgb,var(--plug-chrome) 24%,transparent);
}
/* Keep covered terminals mounted and measured without painting through an expanded tool. */
.plug-shell:has(> .plug-terminal-backdrop) .plug-work-content[inert] { opacity:0; }
.plug-shell:has(> .plug-terminal-backdrop) .plug-workspace :is(.plug-pane,.terminal-surface),
.plug-workspace:has(> .plug-terminal-backdrop) :is(.plug-pane,.terminal-surface) { background:transparent !important; }
.plug-workspace { position:relative; flex:1; min-height:0; min-width:0; display:flex; padding:0; gap:0; }
.plug-split { display:flex; flex:1; min-width:0; min-height:0; }
.plug-split.row { flex-direction:row; }
.plug-split.column { flex-direction:column; }
.plug-split-child { min-width:0; min-height:0; display:flex; flex-basis:0; }
.plug-splitter { touch-action:none; flex:0 0 auto; background:transparent; position:relative; z-index:10; }
.plug-split.row > .plug-splitter { width:6px; margin:0 -3px; cursor:col-resize; }
.plug-split.column > .plug-splitter { height:6px; margin:-3px 0; cursor:row-resize; }
.plug-dock-grip::after, .plug-splitter::after { content:''; position:absolute; background:var(--plug-resize); pointer-events:none; transition:background-color .12s; }
/* Match the focus outline's outer inset. Internal ends meet the crossing divider. */
.plug-dock-grip::after, .plug-split.row > .plug-splitter::after {
  left:50%; width:1px; top:var(--pane-top,1px); bottom:max(0px,var(--pane-bottom,1px));
}
.plug-split.column > .plug-splitter::after { top:50%; height:1px; left:0; right:max(0px,var(--pane-right,1px)); }
.plug-dock-grip:is(:hover,:active,:focus-visible)::after,
.plug-splitter:is(:hover,:active,:focus-visible,.dragging)::after { background:var(--plug-resize-hover); }
/* Dividers occupy the first pixel of the following region. Carry shared edges
   down the split tree so a focused leaf covers only its own part of the seam. */
.plug-split.row > .plug-split-child:not(:last-child),
.plug-work-content:has(~ .plug-dock:not([inert], .expanded)) { --pane-right:-1px; }
.plug-split.column > .plug-split-child:not(:last-child),
.plug-work-row:has(+ .plug-plugin-bottom) { --pane-bottom:-1px; }
.plug-split.column > .plug-split-child:not(:first-child) { --pane-top:0px; }
.plug-sidebar-resize:is(:hover,:active,:focus-visible), .plug-dock-grip:is(:hover,:active,:focus-visible),
.plug-splitter:is(:hover,:active,.dragging) { z-index:42; }
.plug-pane { container-type:inline-size; position:relative; flex:1; min-width:0; min-height:0; display:flex; flex-direction:column; border-radius:0; border:0; background:var(--plug-background); overflow:clip; overflow-clip-margin:1px; }
.plug-pane::after, .plug-pane > .plug-focus-layer { inset:var(--pane-top,1px) var(--pane-right,1px) var(--pane-bottom,1px) 0; }
.plug-pane::after { content:''; position:absolute; z-index:40; border:1px solid transparent; border-top-left-radius:var(--plug-focus-tl,0px); border-top-right-radius:var(--plug-focus-tr,0px); border-bottom-right-radius:var(--plug-focus-br,0px); border-bottom-left-radius:var(--plug-focus-bl,0px); pointer-events:none; }
.plug-pane.dragging-source { opacity:.55; }
.plug-pane-header { cursor:grab; user-select:none; }
.plug-pane-header:active { cursor:grabbing; }
.plug-pane-btn { cursor:pointer; }
.plug-pane-drop-overlay { position:absolute; inset:0; z-index:30; pointer-events:none; }
.plug-pane-drop-zone { position:absolute; display:flex; align-items:center; justify-content:center; background:color-mix(in srgb, var(--plug-accent) 20%, transparent); border:1px solid color-mix(in srgb, var(--plug-accent) 78%, transparent); box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--plug-accent) 24%, transparent); }
.plug-pane-drop-overlay.up .plug-pane-drop-zone { top:0; left:0; right:0; height:50%; }
.plug-pane-drop-overlay.down .plug-pane-drop-zone { bottom:0; left:0; right:0; height:50%; }
.plug-pane-drop-overlay.left .plug-pane-drop-zone { left:0; top:0; bottom:0; width:50%; }
.plug-pane-drop-overlay.right .plug-pane-drop-zone { right:0; top:0; bottom:0; width:50%; }
.plug-pane-drop-overlay.center .plug-pane-drop-zone { inset:0; background:color-mix(in srgb, var(--plug-accent) 14%, transparent); border:2px solid var(--plug-accent); }
.plug-pane-drop-label { padding:5px 10px; border-radius:6px; font-size:11px; font-weight:600; color:var(--plug-foreground); background:color-mix(in srgb, var(--plug-surface) 88%, transparent); border:1px solid var(--plug-border); box-shadow:0 6px 18px var(--plug-shadow); }
body.plug-pane-dragging, body.plug-pane-dragging * { cursor:grabbing !important; user-select:none !important; }
.plug-drag-ghost { position:fixed; z-index:2000; pointer-events:none; padding:4px 8px; border-radius:5px; background:var(--plug-raised); border:1px solid var(--plug-resize-hover); color:var(--plug-foreground); font-size:11px; box-shadow:0 8px 24px var(--plug-shadow); white-space:nowrap; max-width:220px; overflow:hidden; text-overflow:ellipsis; transform:translate(14px,14px); }
.plug-focus-layer { position:absolute; inset:2px; pointer-events:none; z-index:41; border-radius:var(--plug-focus-tl,0px) var(--plug-focus-tr,0px) var(--plug-focus-br,0px) var(--plug-focus-bl,0px); }
.plug-focus-layer svg { position:absolute; width:100%; height:100%; inset:0; overflow:visible; opacity:0; }
.plug-settings-content { container-type:inline-size; }
.plug-key-tools, .plug-key-row, .plug-key-inputs, .plug-key-chords { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; }
.plug-key-tools .plug-input { flex:1 1 160px; min-width:0; }
.plug-key-tools .plug-select, .plug-key-inputs .plug-select { width:auto; min-width:130px; padding-block:6px; }
.plug-key-entry + .plug-key-entry { border-top:1px solid var(--plug-border); }
.plug-key-row { padding:7px 12px; font-size:12px; overflow-wrap:anywhere; }
.plug-key-chords { margin-left:auto; justify-content:flex-end; gap:5px; }
.plug-key-cap, .plug-key-add, .plug-record { min-height:26px; min-width:26px; border:1px solid var(--plug-border); border-radius:5px; color:var(--plug-foreground); background:var(--plug-background); font-size:11px; padding:4px 8px; cursor:pointer; }
.plug-key-add { color:var(--plug-muted); background:transparent; }
.plug-key-cap span { margin-right:6px; color:var(--plug-accent); }
.plug-key-add:hover, .plug-key-cap:hover, .plug-record:focus { border-color:var(--plug-accent); color:var(--plug-accent); }
.plug-key-edit { padding:5px 12px 12px; display:grid; gap:9px; }
.plug-record { flex:1 1 155px; min-height:34px; font-size:12px; }
.plug-shortcuts > .plug-hint { margin-top:-8px; }
.plug-settings-page, .plug-appearance { display:grid; gap:16px; padding-top:6px; grid-template-columns:minmax(0,1fr); }
.plug-settings-page section { min-width:0; }
.plug-settings-page h3, .plug-appearance h3 { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px; margin:0 0 7px 2px; color:var(--plug-muted); font-size:11px; font-weight:600; letter-spacing:.06em; text-transform:uppercase; }
.plug-settings-page h3 button { letter-spacing:normal; font-weight:500; }
.plug-settings-page .plug-hint, .plug-settings-page .plug-list-row-sub { font-size:11px; color:var(--plug-muted); line-height:1.5; }
.plug-settings-page .plug-field { min-width:0; }
:is(.plug-settings-page, .plug-appearance) .plug-form-grid { grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr)); }
.plug-settings-value { color:var(--plug-muted); overflow-wrap:anywhere; min-width:0; text-align:right; }
.plug-settings-code { font-family:var(--plug-font-mono); font-size:11px; user-select:text; overflow-wrap:anywhere; }
.plug-settings-page summary { cursor:pointer; }
.plug-settings-page details[open] summary { margin-bottom:8px; }
.plug-settings-path { display:grid; gap:4px; min-width:0; flex:1; }
.plug-font-controls { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:12px; }
.plug-font-picker { position:relative; }
.plug-font-trigger, .plug-font-menu [role=option] { display:flex; align-items:center; justify-content:space-between; gap:6px; cursor:pointer; }
.plug-font-trigger span:first-child { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.plug-font-menu { --font-inset:7px; position:absolute; top:calc(100% + 4px); z-index:5; left:0; right:0; border:1px solid var(--plug-border); border-radius:7px; padding:var(--font-inset); background:var(--plug-surface); box-shadow:0 6px 18px var(--plug-shadow); }
.plug-font-menu [role=listbox] { max-height:154px; overflow-y:auto; margin-top:5px; margin-right:calc(-1 * var(--font-inset)); scrollbar-gutter:stable; }
.plug-font-menu [role=listbox]::-webkit-scrollbar { width:var(--font-inset); }
.plug-font-menu [role=listbox]::-webkit-scrollbar-thumb { border-width:1px; }
.plug-font-menu [role=option] { padding:7px; border-radius:4px; font-size:12px; overflow-wrap:anywhere; }
.plug-font-menu [role=option].active, .plug-font-menu [role=option]:hover { background:var(--plug-hover); }
.plug-font-menu [aria-selected=true] { color:var(--plug-accent); }
.plug-font-size { display:flex; gap:4px; }
.plug-font-size .plug-input { width:52px; text-align:center; }
.plug-font-size input::-webkit-inner-spin-button { appearance:none; }
.plug-font-size .plug-btn { width:32px; padding:0; }
@container (max-width:360px) { .plug-font-controls { grid-template-columns:minmax(0,1fr); } }
.plug-background-types { display:grid; grid-auto-flow:column; grid-auto-columns:1fr; gap:3px; padding:3px; background:var(--plug-background); border-radius:7px; }
.plug-background-types label { position:relative; padding:7px 2px; text-align:center; border-radius:5px; cursor:pointer; color:var(--plug-muted); }
.plug-background-types input { position:absolute; inset:0; width:100%; height:100%; margin:0; opacity:0; cursor:pointer; }
.plug-background-types label:hover { background:var(--plug-hover); }
.plug-background-types label:has(:checked) { color:var(--plug-foreground); background:var(--plug-selected); box-shadow:inset 0 0 0 1px var(--plug-accent); }
.plug-background-types label:has(:focus-visible) { outline:2px solid var(--plug-accent); outline-offset:1px; }
@container (max-width:310px) { .plug-background-types:has(label:nth-child(4)) { grid-auto-flow:row; grid-template-columns:repeat(2,minmax(0,1fr)); } }
.plug-art-options { padding:10px 14px; gap:8px; margin-top:10px; }
.plug-art-source, .plug-theme-adjustments summary, .plug-image-choice { display:flex; align-items:center; gap:10px; font-size:12px; }
.plug-art-source, .plug-image-choice { justify-content:space-between; }
.plug-art-source > :is(.plug-background-types,.plug-placement-group) { width:65%; max-width:390px; }
.plug-image-choice .plug-label { min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.plug-image-choice .plug-background-file { flex:none; height:28px; padding:4px 9px; }
.plug-art-fields { display:grid; grid-template-columns:1fr 1fr 2.1fr; gap:14px; align-items:center; }
.plug-art-fields.image { grid-template-columns:minmax(0,1fr); }
.plug-art-fields.image:has(select) { grid-template-columns:1fr 2fr; }
.plug-art-fields label, .plug-art-fields input { min-width:0; width:100%; }
.plug-art-options .plug-background-preview { position:relative; overflow:hidden; border:1px solid var(--plug-border); padding:0; height:calc(44px + 3em); --rail:22%; --bar:24px; user-select:none; }
.plug-preview-art { position:absolute; inset:0; overflow:hidden; }
.plug-preview-art.span { inset:var(--bar) 0 0 var(--rail); }
.plug-preview-art.left { inset:var(--bar) calc((100% - var(--rail))/2) 0 var(--rail); }
.plug-preview-art.right { inset:var(--bar) 0 0 calc((100% + var(--rail))/2); }
.plug-preview-art:has([role=alert]) { inset:auto 0 0; z-index:1; }
.plug-background-preview [role=alert] { display:block; padding:5px 8px; background:var(--plug-background); color:var(--plug-danger); font:12px system-ui; }
.plug-preview-chrome { position:absolute; inset:0; display:grid; grid-template-columns:var(--rail) 1fr 1fr; grid-template-rows:var(--bar) 1fr; }
.plug-preview-nav, .plug-preview-tabs { font:11px system-ui; color:var(--plug-muted); background:var(--plug-chrome); }
.plug-preview-chrome.app :is(.plug-preview-nav,.plug-preview-tabs) { background:color-mix(in srgb,var(--plug-chrome) 24%,transparent); }
.plug-preview-nav { grid-row:span 2; border-right:1px solid var(--plug-border); padding:7px; display:flex; gap:7px; flex-direction:column; }
.plug-preview-nav i { height:4px; border-radius:4px; background:currentColor; opacity:.35; width:65%; }
.plug-preview-nav i:first-child { background:var(--plug-accent); opacity:.85; width:90%; margin:6px 0; }
.plug-preview-nav i:last-child { width:48%; }
.plug-preview-tabs { grid-column:span 2; display:flex; align-items:stretch; gap:12px; line-height:23px; border-bottom:1px solid var(--plug-border); }
.plug-preview-tabs span { padding:0 10px; color:var(--plug-foreground); border-bottom:2px solid var(--plug-accent); }
.plug-preview-pane { padding:7px 10px; overflow:hidden; min-width:0; white-space:nowrap; }
.plug-preview-pane + .plug-preview-pane { border-left:1px solid var(--plug-border); }
.plug-preview-pane b { color:var(--plug-accent); }
.plug-preview-pane small { color:var(--plug-muted); }
.plug-art-fields.image:not(:has(select)) label { flex-direction:row; align-items:center; gap:14px; }
.plug-art-fields.image:not(:has(select)) .plug-label { white-space:nowrap; min-width:86px; font-variant-numeric:tabular-nums; }
.plug-art-fields.image:not(:has(select)) input { margin:0; }
.plug-art-source .plug-background-types label { display:grid; place-items:center; }
.plug-placement-group { background:var(--plug-background); border-radius:7px; min-width:0; }
.plug-placement-group .plug-appearance-row { min-height:31px; padding:5px 9px 7px; gap:6px; font-size:11px; cursor:pointer; color:var(--plug-muted); }
.plug-placement-group .plug-appearance-row:hover { color:var(--plug-foreground); }
.plug-placement-group input:focus-visible { outline:2px solid var(--plug-accent); outline-offset:2px; }
@container (min-width:501px) {
  .plug-art-source:has(.plug-placement-group) { align-items:flex-start; }
  .plug-art-source:has(.plug-placement-group) > span { padding-top:10px; }
}
.plug-theme-adjustments { border-top:1px solid var(--plug-border); }
.plug-theme-adjustments summary { padding:10px 14px; cursor:pointer; }
.plug-theme-adjustments summary:hover { background:var(--plug-hover); }
.plug-theme-adjustments summary:focus-visible { outline:2px solid var(--plug-accent); outline-offset:-2px; }
.plug-theme-adjustments[open] summary svg { transform:rotate(180deg); }
.plug-theme-target { margin-left:auto; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.plug-theme-target::before { content:''; display:inline-block; width:7px; height:7px; border-radius:50%; background:var(--plug-accent); margin-right:6px; }
.plug-match-info { text-align:right; line-height:1.35; overflow-wrap:anywhere; }
.plug-match-info small { display:block; }
@container (max-width:500px) {
  .plug-art-source { display:grid; grid-template-columns:minmax(0,1fr); gap:6px; }
  .plug-art-source > :is(.plug-background-types,.plug-placement-group) { width:100%; max-width:none; }
  .plug-art-fields { gap:9px; grid-template-columns:1fr 1fr 1.8fr; }
  .plug-art-fields.image:has(select) { grid-template-columns:1fr 1.4fr; }
  .plug-preview-pane span { display:none; }
  .plug-art-options .plug-background-preview { --rail:20%; }
}
@container (max-width:310px) {
  .plug-art-fields, .plug-art-fields.image:has(select) { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .plug-art-fields > :last-child { grid-column:1/-1; }
  .plug-art-options .plug-background-preview { --rail:16%; }
  .plug-preview-pane { padding:6px 3px; }
  .plug-art-fields.image:not(:has(select)) label { gap:4px; }
  .plug-preview-nav { padding:4px; }
  .plug-image-choice { gap:5px; }
  .plug-theme-adjustments summary { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:3px; }
  .plug-theme-target { grid-row:2; margin:0; }
  .plug-theme-adjustments summary svg { grid-column:2; grid-row:1/3; }
  .plug-art-options #plug-image-placement label { font-size:11px; }
}
.plug-wallpapers { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:7px; }
.plug-wallpaper { position:relative; aspect-ratio:2/1; min-width:0; overflow:hidden; padding:0; cursor:pointer;
  background:var(--plug-background); border:0; border-radius:6px; box-shadow:0 0 0 1px var(--plug-border); }
.plug-wallpaper:hover, .plug-wallpaper:focus-visible { outline:2px solid var(--plug-foreground); outline-offset:1px; }
.plug-wallpaper[aria-pressed=true] { box-shadow:0 0 0 2px var(--plug-accent); }
.plug-wallpaper[aria-pressed=true]::after { content:'✓'; position:absolute; right:4px; bottom:4px; border-radius:50%;
  background:var(--plug-accent); color:var(--plug-background); font:bold 12px/17px system-ui; width:17px; }
@container (max-width:310px) { .plug-wallpapers { grid-template-columns:repeat(3,minmax(0,1fr)); } }
.plug-background-file { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; height:32px; }
.plug-field input[type=color] { height:32px; padding:3px; cursor:pointer; }
.plug-field input[type=range] { accent-color:var(--plug-accent); }
.plug-font-sample, .plug-background-preview { padding:16px; border-radius:6px; background:var(--plug-background); overflow-wrap:anywhere; line-height:1.6; }
.plug-plugin-row { display:flex; gap:10px; padding:12px 13px; flex-wrap:wrap; align-items:center; }
.plug-plugin-row + .plug-plugin-row { border-top:1px solid var(--plug-border); }
.plug-plugin-row .plug-list-row-main { flex:1 1 205px; overflow-wrap:anywhere; }
.plug-plugin-info-button { display:inline-grid; place-items:center; width:23px; height:23px; border:0; border-radius:5px; padding:0; background:transparent; color:var(--plug-muted); cursor:pointer; }
.plug-plugin-info-button:hover, .plug-plugin-info-button:focus-visible { background:var(--plug-hover); color:var(--plug-accent); }
dialog.plug-plugin-info { padding:0; margin:auto; width:min(530px, calc(100vw - 32px)); font:inherit; color:var(--plug-foreground); }
.plug-plugin-info .plug-modal-head { flex:none; }
.plug-plugin-info .plug-modal-title { min-width:0; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.plug-plugin-info .plug-modal-close { flex:none; }
.plug-plugin-info .plug-modal-body { font-size:13px; line-height:1.55; overflow-wrap:anywhere; overscroll-behavior:contain; }
.plug-plugin-info .plug-modal-body .plug-modal-body { flex:none; overflow:visible; }
.plug-plugin-info .plug-modal-body > * { flex-shrink:0; }
.plug-plugin-info .plug-settings-pad, .plug-plugin-info .plug-modal-body .plug-modal-body { padding:0; }
.plug-plugin-info .plug-modal-body p { margin:0; }
.plug-plugin-info .plug-modal-body ul { padding-left:18px; margin:0; }
@media (max-width:800px) {
  .plug-overlay .plug-modal.settings-modal { width:94vw; height:86vh; max-height:90vh; }
  .plug-modal .plug-settings-nav { flex-basis:140px; width:140px; }
}
.plug-appearance-group { border:1px solid var(--plug-border); border-radius:9px; background:var(--plug-raised); }
.plug-theme-hue-row { border-top:1px solid var(--plug-border); justify-content:flex-start; }
.plug-theme-hue-row > label { white-space:nowrap; }
.plug-hue-mode { flex:none; grid-auto-columns:auto; padding:2px; }
.plug-hue-mode label { padding:4px 8px; }
.plug-theme-hue-row .plug-hue-controls, .plug-theme-hue-row .plug-hue-reset-all { margin-left:auto; }
@container (max-width:425px) {
  .plug-theme-hue-row { flex-wrap:wrap; gap:6px; }
  .plug-theme-hue-row .plug-hue-controls { width:100%; }
}
.plug-hue-controls { display:flex; align-items:center; gap:8px; width:min(65%, 240px); min-width:0; }
.plug-hue-slider { appearance:none; width:100%; min-width:0; margin:0; height:26px; background:transparent; cursor:pointer; }
.plug-hue-slider::-webkit-slider-runnable-track { height:6px; border-radius:3px; background:linear-gradient(to right,#ff4545,#ffc738,#81dc36,#28d2cc,#4386ff,#c455f4,#ff4545); }
.plug-hue-slider::-webkit-slider-thumb { appearance:none; border:1px solid var(--plug-background); box-shadow:0 0 0 1px var(--plug-border); background:var(--plug-foreground); width:14px; height:14px; border-radius:50%; margin-top:-4px; }
.plug-hue-slider.brightness::-webkit-slider-runnable-track { background:linear-gradient(to right,#222,#eee); box-shadow:0 0 0 1px var(--plug-border); }
.plug-hue-value { min-width:5ch; color:var(--plug-muted); font-variant-numeric:tabular-nums; text-align:right; }
.plug-hue-controls .plug-hue-reset { flex:none; border:1px solid var(--plug-border); border-radius:4px; }
.plug-color-grid { display:grid; grid-template-columns:auto repeat(2,minmax(0,1fr)); column-gap:18px; padding:8px 13px 10px; border-top:1px solid var(--plug-border); font-size:12px; }
.plug-color-labels, .plug-color-group { display:grid; grid-template-rows:20px repeat(3,30px); align-items:center; min-width:0; }
.plug-color-group strong { font-weight:600; }
.plug-color-group .plug-hue-controls { width:100%; }
.plug-color-group .plug-hue-value { min-width:6ch; }
.plug-hue-slider.saturation::-webkit-slider-runnable-track { background:linear-gradient(to right,#888,#478aff); }
@container (max-width:520px) {
  .plug-color-grid { column-gap:10px; padding-inline:9px; }
  .plug-color-group .plug-hue-controls { gap:5px; }
  .plug-color-group .plug-hue-reset { width:22px; height:22px; }
}
@container (max-width:370px) {
  .plug-color-grid { grid-template-columns:minmax(0,1fr); row-gap:6px; }
  .plug-color-labels { display:none; }
  .plug-color-group .plug-hue-controls { display:grid; grid-template-columns:64px minmax(0,1fr) auto auto; }
  .plug-color-group .plug-hue-controls::before { content:attr(data-axis); }
}
.plug-hue-reset:disabled { opacity:.5; cursor:default; }
.plug-appearance-zoom { display:flex; align-items:center; gap:4px; font-variant-numeric:tabular-nums; }
.plug-appearance-zoom .plug-btn { background:var(--plug-background); min-width:28px; height:27px; padding:0 7px; }
.plug-appearance-zoom .plug-btn:hover { background:var(--plug-hover); }
.plug-appearance-zoom .plug-btn:nth-child(2) { min-width:58px; }
.plug-follow-background:has([aria-disabled="true"]) { color:var(--plug-dim); }
.plug-follow-background .plug-follow-lock { position:absolute; left:16px; color:var(--plug-foreground); pointer-events:none; }
.plug-follow-background .plug-sparkles { position:absolute; top:0; right:-7px; color:var(--plug-accent); pointer-events:none; }
.plug-background-types .plug-sparkles { position:absolute; right:4px; top:1px; color:var(--plug-accent); opacity:0; pointer-events:none; }
@media (prefers-reduced-motion:no-preference) {
  .plug-follow-background:has(input:not(:checked)) .plug-sparkles path { transform-box:fill-box; transform-origin:center; animation:plug-twinkle 3s ease-in-out infinite; }
  .plug-follow-background .plug-sparkles path + path { animation-delay:-.45s; }
  @keyframes plug-twinkle {
    0%, 45%, 100% { opacity:.65; transform:scale(.8); }
    22% { opacity:1; transform:scale(1.15); }
  }
}
.plug-follow-background { position:relative; display:flex; align-items:center; min-height:32px; gap:7px; margin-right:auto; white-space:nowrap; color:var(--plug-muted); cursor:pointer; }
@container (max-width:470px) {
  .plug-appearance-row:has(.plug-follow-background) { gap:6px; }
  .plug-follow-background + .plug-appearance-picker { gap:4px; }
}
@container (max-width:390px) {
  .plug-appearance-row:has(.plug-follow-background) { flex-wrap:wrap; gap:8px; }
  .plug-follow-background + .plug-appearance-picker { flex-basis:100%; }
}
.plug-appearance-picker { display:flex; align-items:center; justify-content:flex-end; gap:8px; min-width:0; flex:1; }
.plug-appearance-picker .plug-icon-btn { flex:none; }
.plug-appearance-picker .plug-select { width:100%; }
.plug-focus-choice { display:flex; align-items:center; justify-content:flex-end; gap:10px; flex:1; min-width:0; }
.plug-focus-choice .plug-select { width:100%; }
.plug-focus-preview { display:flex; gap:3px; flex:none; width:90px; height:34px; }
@container (max-width:420px) {
  .plug-appearance-row:has(.plug-focus-choice) { flex-wrap:wrap; gap:6px; }
  .plug-focus-choice { flex-basis:100%; }
  .plug-focus-choice .plug-select { max-width:none; }
}
.plug-focus-sample { flex:1; min-width:0; padding:0; position:relative; cursor:pointer; background:var(--plug-background); border:1px solid var(--plug-border); border-radius:4px; overflow:hidden; }
.plug-focus-sample.active { border-color:var(--plug-accent); }
.plug-focus-sample:focus-visible { outline:2px solid var(--plug-accent); outline-offset:2px; }
.plug-focus-sample::before { content:''; position:absolute; inset:8px 9px; background:linear-gradient(var(--plug-muted) 2px,transparent 0) 0 0/100% 7px; opacity:.5; clip-path:polygon(0 0,65% 0,65% 25%,100% 25%,100% 55%,42% 55%,42% 100%,0 100%); }
.plug-pane.active::after { border-color:var(--plug-accent); }
.plug-pane { --pane-header-height:29px; }
.plug-pane-header { position:relative; z-index:1; display:flex; align-items:center; gap:7px; height:var(--pane-header-height); min-height:var(--pane-header-height); padding:0 6px 0 9px; color:var(--plug-muted); font-size:11px; min-width:0; }
.plug-pane-title { color:var(--plug-foreground); font-weight:550; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:42%; flex:0 1 auto; }
.plug-pane-context { display:flex; align-items:center; min-width:0; gap:4px; flex:1; overflow:hidden; }
.plug-pane-context .plug-plugin-error { display:none; }
.plug-pane-cwd { color:var(--plug-dim); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; flex:0 1 auto; min-width:0; font-size:10px; }
.plug-pane-tools { display:flex; align-items:center; min-width:0; margin-left:auto; }
.plug-pane-actions { display:grid; grid-template-columns:0fr; opacity:0; pointer-events:none; transition:grid-template-columns 140ms ease-out, opacity 140ms ease-out; }
.plug-pane-header:is(:hover, :focus-within) .plug-pane-actions { grid-template-columns:1fr; opacity:1; pointer-events:auto; }
.plug-pane-buttons { display:flex; align-items:center; gap:1px; min-width:0; overflow:hidden; }
.plug-pane-buttons .plug-pane-btn:first-child { margin-left:5px; }
@media (prefers-reduced-motion: reduce) {
  .plug-pane-actions { transition:none; }
}
.plug-pane-btn { width:21px; height:21px; font-size:12px; }
@container (max-width: 155px) {
  .plug-pane-header { gap:0; padding:0 3px; }
  .plug-pane-header > :not(.plug-pane-tools) { display:none; }
  .plug-pane-actions { min-width:0; }
  .plug-pane-buttons { justify-content:flex-end; }
  .plug-pane-btn { flex:0 1 21px; min-width:0; padding:0; }
}
/* Extend only the artwork. The host still clips the terminal grid below the header. */
.plug-pane-body > .plug-terminal-wrap:has(> .plug-terminal-backdrop) { overflow:visible; }
.plug-pane-body > .plug-terminal-wrap > .plug-terminal-backdrop { margin-top:calc(-1 * var(--pane-header-height)); }
.plug-pane-body { flex:1; min-height:0; min-width:0; position:relative; display:flex; }
.plug-pane-body > * { flex:1; min-width:0; }
.plug-empty-state { flex:1; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:12px; color:var(--plug-muted); padding:24px; text-align:center; }
.plug-empty-state h2 { margin:0; font-size:16px; color:var(--plug-foreground); font-weight:600; }
.plug-empty-state p { margin:0; max-width:480px; line-height:1.55; font-size:12px; }
.plug-status-right { display:flex; align-items:center; gap:8px; max-width:40%; overflow:auto; }
.plug-status-right:empty { display:none; }
.plug-modal.wide { width:min(940px, 100%); }
.plug-modal.settings-modal { width:85vw; max-width:960px; height:75vh; max-height:75vh; min-height:420px; flex-direction:row; border-radius:8px; }
.plug-settings-nav { width:200px; flex:0 0 200px; display:flex; flex-direction:column; padding:10px 0; background:var(--plug-surface); border-right:1px solid var(--plug-border); overflow-y:auto; }
.plug-settings-nav-label { padding:0 14px 9px; font-size:10px; font-weight:650; letter-spacing:.11em; text-transform:uppercase; color:var(--plug-dim); }
.plug-settings-tab { width:100%; border:none; background:transparent; color:var(--plug-muted); padding:8px 14px; cursor:pointer; font-size:12px; text-align:left; border-left:2px solid transparent; white-space:nowrap; }
.plug-settings-tab:hover { color:var(--plug-foreground); background:var(--plug-hover); }
.plug-settings-main { flex:1; min-width:0; min-height:0; display:flex; flex-direction:column; }
.plug-settings-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:13px 18px; flex:0 0 auto; }
.plug-settings-head-title { font-size:13px; font-weight:600; color:var(--plug-foreground); }
.plug-settings-esc { border:none; background:transparent; color:var(--plug-dim); font-size:10.5px; padding:2px 4px; cursor:pointer; border-radius:4px; }
.plug-settings-esc:hover { color:var(--plug-muted); background:var(--plug-hover); }
.plug-settings-search { display:flex; align-items:center; gap:8px; padding:10px 18px; flex:0 0 auto; color:var(--plug-dim); }
.plug-settings-search-mark { font-family:var(--plug-font-mono); font-size:13px; color:var(--plug-dim); }
.plug-settings-search input { flex:1; min-width:0; border:none; outline:none; background:transparent; color:var(--plug-foreground); font-size:13px; padding:2px 0; }
.plug-settings-search input::placeholder { color:var(--plug-dim); }
.plug-settings-content { flex:1; min-height:0; overflow-y:auto; padding:8px 18px 18px; display:flex; flex-direction:column; gap:12px; }
.plug-settings-search-results { display:flex; flex-direction:column; gap:3px; padding-top:8px; }
.plug-settings-result { display:flex; flex-direction:column; gap:2px; width:100%; text-align:left; padding:7px 9px; border:1px solid transparent; border-radius:6px; background:transparent; color:var(--plug-foreground); cursor:pointer; }
.plug-settings-result[aria-selected=true] { background:var(--plug-selected); }
.plug-settings-result:hover { background:var(--plug-hover); border-color:var(--plug-border); }
.plug-settings-result-title { font-size:12px; }
.plug-settings-result-sub { font-size:10.5px; color:var(--plug-dim); }
.plug-settings-content .plug-field { gap:5px; }
.plug-settings-content .plug-list-row { background:var(--plug-raised); }
.plug-settings-content .plug-form-grid { gap:12px 14px; }
.plug-label { font-size:11px; color:var(--plug-muted); font-weight:550; }
.plug-textarea { font-family:var(--plug-font-mono); font-size:11px; line-height:1.5; resize:vertical; min-height:120px; }
.plug-form-grid { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
.plug-search-trigger:focus-visible, .plug-tab-close:focus-visible, .plug-pane-btn:focus-visible, .plug-tab:focus-visible, .plug-settings-tab:focus-visible, .plug-palette-item:focus-visible { outline:2px solid var(--plug-accent); outline-offset:-2px; }
.plug-refresh { position:relative; }
.plug-refresh::after { content:''; position:absolute; bottom:0; left:5px; right:5px; height:2px; background:var(--plug-accent); opacity:0; }
.plug-refresh[aria-busy=true] { cursor:progress; }
.plug-refresh[aria-busy=true]::after { opacity:1; transition:opacity 120ms 250ms; }
.plug-machine-list { border:1px solid var(--plug-border); border-radius:9px; background:var(--plug-raised); }
.plug-machine-row { display:flex; align-items:center; flex-wrap:wrap; gap:10px; padding:12px 14px; overflow-wrap:anywhere; }
.plug-machine-row + .plug-machine-row { border-top:1px solid var(--plug-border); }
.plug-machine-row .plug-list-row-main { flex:1 1 145px; gap:4px; }
.plug-machine-row .plug-list-row-sub { font-size:11px; color:var(--plug-muted); }
.plug-ssh-suggestion { display:grid; grid-template-columns:minmax(84px,145px) minmax(0,1fr) auto; }
.plug-machine-feedback { min-width:0; overflow-wrap:anywhere; }
.plug-machines .plug-form-grid { grid-template-columns:repeat(auto-fit,minmax(min(155px,100%),1fr)); }
.plug-ssh-heading { display:flex; align-items:center; gap:3px; }
.plug-ssh-heading .plug-icon-btn { width:20px; height:20px; anchor-name:--ssh-help; }
.plug-ssh-examples { position:fixed; position-anchor:--ssh-help; inset:auto; margin:0; left:clamp(8px,anchor(left),100vw - 348px); bottom:calc(anchor(top) + 4px); position-try-fallbacks:flip-block; width:min(340px,100vw - 16px); max-height:min(272px,100vh - 16px); padding:14px; border:1px solid var(--plug-border); border-radius:8px; background:var(--plug-chrome); color:var(--plug-muted); font-size:11px; user-select:text; }
.plug-ssh-examples:popover-open { display:grid; grid-template-columns:auto minmax(0,1fr); gap:5px 14px; }
.plug-ssh-examples code { font:11px/1.5 var(--plug-font-mono); color:var(--plug-foreground); white-space:pre-wrap; overflow-wrap:anywhere; }
.plug-ssh-examples p { grid-column:1 / -1; margin:6px 0 0; line-height:1.5; }
.plug-ssh-config { grid-column:1 / -1; }
.plug-list { display:flex; flex-direction:column; gap:5px; }
.plug-list-row { display:flex; align-items:center; gap:8px; padding:7px 9px; border:1px solid var(--plug-border); border-radius:7px; background:var(--plug-background); min-width:0; }
.plug-list-row-main { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
.plug-list-row-title { font-size:12px; font-weight:550; display:flex; align-items:center; gap:6px; flex-wrap:wrap; min-width:0; }
.plug-list-row-sub { font-size:10px; color:var(--plug-dim); overflow-wrap:anywhere; }
.plug-tag { font-size:9px; padding:1px 5px; border-radius:4px; border:1px solid var(--plug-border); color:var(--plug-muted); background:var(--plug-raised); text-transform:uppercase; letter-spacing:.04em; }
.plug-tag.active { border-color:var(--plug-accent); color:var(--plug-accent); }
.plug-tag.error { border-color:var(--plug-danger); color:var(--plug-danger); }
.plug-error-line { padding:7px 9px; border-radius:6px; border:1px solid color-mix(in srgb, var(--plug-danger) 50%, var(--plug-border)); background:color-mix(in srgb, var(--plug-danger) 8%, var(--plug-background)); color:var(--plug-foreground); font-size:11px; overflow-wrap:anywhere; }
.plug-settings-content [tabindex="-1"]:focus { outline:2px solid var(--plug-accent); outline-offset:-2px; }
.plug-icon { flex:0 0 auto; display:block; }
.plug-spin { animation:plug-spin .9s linear infinite; transform-origin:50% 50%; }
@keyframes plug-spin { to { transform:rotate(360deg); } }
@keyframes plug-pulse { 0%,100% { opacity:.55; } 50% { opacity:1; } }
.plug-sidebar-top { display:flex; height:38px; min-height:38px; -webkit-app-region:no-drag; }
.plug-sidebar-top button { -webkit-app-region:no-drag; }
.plug-search-bar { display:flex; align-items:center; flex:1; min-width:0; box-sizing:border-box; padding-right:8px; border-left:2px solid transparent; background:transparent; }
.plug-search-bar .plug-icon-btn { flex:none; }
.plug-icon-btn.plug-app-update { color:var(--plug-accent); }
.plug-search-trigger { flex:1; min-width:0; display:flex; align-items:center; gap:7px; height:100%; padding:0 10px; border-radius:0; border:0; background:transparent; color:var(--plug-muted); cursor:pointer; font-size:12px; text-align:left; }
.plug-search-logo { width:16px; height:16px; border-radius:4px; display:block; object-fit:cover; flex:none; }
.plug-search-bar:has(.plug-search-trigger:hover) { background:var(--plug-hover); }
.plug-search-trigger:is(:hover,[aria-expanded=true]) { color:var(--plug-foreground); }
.plug-search-trigger span { min-width:0; flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.plug-sidebar-panels { display:flex; flex-direction:column; flex:1 1 auto; min-height:0; min-width:0; }
.plug-sidebar-panel { display:flex; flex-direction:column; min-width:0; overflow:auto; scrollbar-gutter:stable; padding-left:5px; }
.plug-sidebar-panel::-webkit-scrollbar { width:5px; }
.plug-sidebar-panel::-webkit-scrollbar-thumb { border-width:1px; }
.plug-sidebar-panel.spaces { flex:var(--plug-spaces-share) 1 0; min-height:80px; }
.plug-sidebar-panel.agents { flex:calc(100 - var(--plug-spaces-share)) 1 0; min-height:120px; }
.plug-sidebar-split { position:relative; flex:0 0 auto; height:7px; margin:0 5px; cursor:row-resize; z-index:6; background:transparent; touch-action:none; }
.plug-sidebar-split::after { content:''; position:absolute; left:0; right:0; top:50%; height:1px; transform:translateY(-50%); background:var(--plug-resize); }
.plug-sidebar-split:is(:hover,:active,:focus-visible,.dragging)::after { background:var(--plug-resize-hover); }
.plug-panel-head { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:4px 6px; color:var(--plug-dim); font-size:10px; font-weight:650; text-transform:uppercase; letter-spacing:.09em; flex:0 0 auto; }
.plug-panel-head .plug-panel-count { font-size:10px; font-weight:500; letter-spacing:0; color:var(--plug-dim); }
.plug-machine { display:flex; flex-direction:column; gap:1px; margin-bottom:4px; }
.plug-machine .plug-space-list { gap:1px; }
.plug-machine-head { display:flex; align-items:center; gap:6px; height:28px; padding:0 6px; border-radius:6px; color:var(--plug-dim); cursor:pointer; font-size:11px; min-width:0; }
.plug-machine-head:hover { background:var(--plug-hover); color:var(--plug-muted); }
.plug-machine-main { display:flex; align-items:center; gap:6px; min-width:0; flex:1; }
.plug-machine-name { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.plug-machine-count { flex:0 0 auto; font-size:10px; color:var(--plug-dim); min-width:8px; text-align:right; }
.plug-mini-btn { width:18px; height:18px; display:inline-flex; align-items:center; justify-content:center; border:none; border-radius:4px; background:transparent; color:var(--plug-dim); cursor:pointer; padding:0; }
.plug-mini-btn:hover:not(:disabled) { background:var(--plug-hover); color:var(--plug-foreground); }
.plug-mini-btn:disabled { opacity:.35; cursor:default; }
.plug-machine-head .plug-status-dot { width:6px; height:6px; }
.plug-machine-chevron { display:inline-flex; align-items:center; color:var(--plug-dim); flex:0 0 auto; }
/* Extend selection to the sidebar edge while keeping content aligned with the headings. */
.plug-space, .plug-agent-row { display:flex; align-items:center; min-height:30px; min-width:0; margin-left:-5px; padding:4px 7px 4px 10px; border:0; border-left:2px solid transparent; border-radius:0; cursor:pointer; }
.plug-space { position:relative; padding-block:5px; gap:7px; }
.plug-space[data-drop-position]::after { content:''; position:absolute; z-index:2; left:3px; right:3px; height:2px; border-radius:2px; background:var(--plug-accent); pointer-events:none; }
.plug-space[data-drop-position="before"]::after { top:-3px; }
.plug-space[data-drop-position="after"]::after { bottom:-3px; }
.plug-space-name { flex:0 1 auto; font-size:12px; font-weight:500; }
.plug-space-mark { width:9px; height:9px; border-radius:3px; flex:0 0 auto; }
.plug-space-mark.working { animation:plug-pulse 1.4s ease-in-out infinite; }
.plug-space-count { flex:none; font-size:10px; font-weight:500; line-height:16px; color:var(--plug-muted); }
.plug-agent-section-head { display:flex; align-items:center; gap:6px; height:26px; padding:0 6px; margin-top:2px; border-radius:6px; cursor:pointer; font-size:11.5px; color:var(--plug-dim); }
.plug-agent-section-head:hover { background:var(--plug-hover); }
.plug-space:focus-visible, .plug-agent-row:focus-visible { outline:1px solid var(--plug-accent); outline-offset:-1px; }
.plug-agent-section-head:focus-visible,
.plug-agent-row button:focus-visible { outline:1px solid var(--plug-accent); outline-offset:1px; }
.plug-agent-section-head.blocked { color:var(--plug-blocked); }
.plug-agent-section-head.done { color:var(--plug-done); }
.plug-agent-section-head.working { color:var(--plug-working); }
.plug-agent-section-head.idle { color:var(--plug-muted); }
.plug-agent-section-label { font-weight:600; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.plug-agent-section-count { color:var(--plug-dim); font-size:10.5px; }
.plug-agent-section-chevron { margin-left:auto; display:inline-flex; align-items:center; color:var(--plug-dim); }
.plug-agent-row { gap:6px; background:transparent; color:var(--plug-foreground); width:calc(100% + 5px); text-align:left; }
.plug-helper { font-family:inherit; height:26px; min-height:26px; padding:0 8px 0 31px; gap:0; color:var(--plug-muted); font-size:11.5px; }
.plug-helper-guide { flex:none; height:26px; width:13px; position:relative; }
.plug-helper-guide.line::before, .plug-helper-guide.elbow::after { content:""; position:absolute; top:0; left:0; border-left:1px solid var(--plug-border); height:100%; }
.plug-helper-guide.elbow::after { width:9px; height:13px; border-bottom:1px solid var(--plug-border); border-bottom-left-radius:6px; }
.plug-helper-label { flex:1; margin:0 6px 0 8px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.plug-helper-icon, .plug-helper-fold { appearance:none; border:none; background:none; padding:0; cursor:pointer; }
.plug-helper-icon { display:flex; flex:none; }
.plug-helper-fold:disabled { cursor:default; }
.plug-helper-icon:hover { opacity:0.8; }
.plug-helper-fold { display:inline-flex; align-items:center; gap:2px; flex:none; color:var(--plug-dim); font-size:11px; padding:2px; border-radius:4px; }
.plug-helper-fold.working { color:var(--plug-working); }
.plug-helper-fold.done { color:var(--plug-done); }
.plug-helper-fold:not(:disabled):hover { color:var(--plug-foreground); background:var(--plug-hover); }
.plug-helper-placement { display:inline-flex; align-items:stretch; flex:none; }
.plug-helper-placement > .plug-btn:has(+ button) { border-radius:5px 0 0 5px; }
.plug-helper-placement .plug-tab-add { display:grid; place-items:center; padding:0 4px; border:1px solid var(--plug-border); border-left:0; border-radius:0 5px 5px 0; color:var(--plug-foreground); background:var(--plug-selected); }
.plug-helper-placement .plug-tab-add:hover { background:var(--plug-hover); }
.plug-helper-error { color:var(--plug-danger); font-size:11px; white-space:normal; }
.plug-helper-peek::backdrop { background:var(--plug-scrim); }
.plug-helper-peek { padding:0; margin:auto; display:grid; grid-template-rows:auto minmax(0,1fr); width:min(1000px,94vw); height:80vh; background:var(--plug-background); border:1px solid var(--plug-border); border-radius:8px; overflow:hidden; color:var(--plug-foreground); }
.plug-helper-peek header { display:flex; align-items:center; gap:8px; padding:6px 10px; background:var(--plug-chrome); border-bottom:1px solid var(--plug-border); }
.plug-space:hover, .plug-agent-row:hover { background:var(--plug-hover); }
.plug-agent-row:hover .plug-agent-pin { opacity:1; }
.plug-agent-row:hover .plug-agent-age > span { visibility:hidden; }
.plug-settings-tab.active, .plug-space.active, .plug-agent-row.active, .plug-search-bar:has(.plug-search-trigger[aria-expanded=true]) { color:var(--plug-foreground); background:var(--plug-selected); border-left-color:var(--plug-accent); }
.plug-program-icon { display:block; flex:none; object-fit:contain; }
.plug-agent-row .plug-program-icon, .plug-pane.active .plug-program-icon { color:var(--plug-foreground); }
.plug-agent-content { flex:1; min-width:0; display:grid; grid-template-columns:minmax(0,1fr) auto; column-gap:6px; align-items:center; }
.plug-agent-main { grid-area:1 / 1 / 2 / -1; display:grid; grid-template-columns:subgrid; row-gap:1px; min-width:0; }
.plug-agent-title { font-size:11.5px; color:var(--plug-foreground); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.plug-agent-subtitle { grid-column:1 / -1; display:flex; align-items:baseline; gap:5px; min-width:0; }
.plug-agent-detail { flex:1; min-width:0; font-size:10px; color:var(--plug-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.plug-agent-machine { position:relative; top:2px; font-size:9.5px; color:var(--plug-dim); flex:0 1 auto; min-width:0; max-width:48%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.plug-agent-age { grid-area:1 / 2; font-size:9.5px; color:var(--plug-dim); position:relative; }
/* Reuse the timestamp width and the row's 22px minimum content height. */
.plug-agent-age .plug-agent-pin { inset:50% 0 auto; height:22px; transform:translateY(-50%); }
.plug-agent-age .plug-agent-pin > svg { width:100%; height:100%; }
.plug-agent-age > span { display:block; }
.plug-agent-pin { position:absolute; inset:0; width:100%; padding:0; border:0; background:transparent; color:var(--plug-foreground); display:grid; place-items:center; cursor:pointer; opacity:0; }
.plug-agent-pin > svg { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); pointer-events:none; }
.plug-agent-pin:focus-visible { opacity:1; }
.plug-agent-age:has(.plug-agent-pin:focus-visible) > span { visibility:hidden; }
.plug-agent-primary { color:inherit; background:transparent; border:0; padding:0; font:inherit; text-align:left; cursor:pointer; }
.plug-view-clear { display:flex; align-items:center; gap:4px; margin-left:auto; min-width:0; background:var(--plug-selected); color:var(--plug-foreground); border:0; border-radius:4px; padding:2px 5px; cursor:pointer; }
.plug-view-clear span { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.plug-view-clear svg { flex:none; }
.plug-agent-sort { margin-left:auto; }
.plug-agent-sort:focus-visible { outline:2px solid var(--plug-accent); outline-offset:1px; }
.plug-agent-sort[aria-expanded="true"] { background:var(--plug-selected); color:var(--plug-foreground); }
.plug-agent-mark { flex:none; display:inline-flex; align-items:center; justify-content:center; min-width:14px; gap:4px; }
.plug-agent-mark:is(.blocked,.error) { padding:1px 4px; border-radius:4px; background:color-mix(in srgb, currentColor 16%, transparent); font-size:9px; font-weight:600; white-space:nowrap; }
.plug-agent-status { width:14px; height:14px; display:inline-grid; place-items:center; flex:none; color:var(--plug-dim); }
.plug-agent-status.done { color:var(--plug-done); }
.plug-agent-mark.blocked, .plug-agent-status.blocked { color:var(--plug-blocked); }
.plug-agent-mark.error, .plug-agent-status.error { color:var(--plug-danger); }
.plug-agent-status .plug-status-circle { width:7px; height:7px; border-radius:50%; background:currentColor; }
.plug-agent-status .plug-status-alert { font-weight:700; font-size:11px; line-height:1; }
.plug-agents-empty { color:var(--plug-dim); font-size:11px; padding:4px 7px; }
.plug-tab-status { display:inline-flex; align-items:center; flex:none; margin-left:auto; }
.plug-working-indicator { display:inline-grid; flex:none; place-items:center; width:12px; height:12px; color:var(--plug-working); }
.plug-working-indicator.pulse::before { content:''; width:8px; height:8px; border-radius:50%; background:currentColor; animation:plug-pulse 1.4s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) {
  .plug-spin, .plug-working-indicator.pulse::before, .plug-space-mark.working { animation:none; }
}
@media (max-width: 880px) { .plug-form-grid { grid-template-columns:1fr; } }
`;

// Marks and tint choices come from herdr-app's defaults/programs.json.
const harnesses = new Map();

for (const [icon, ...aliases] of [
  ['amp', 'amp-local'],
  ['antigravity', 'agy', 'antigravity-cli'],
  ['claude', 'claude-code', 'claude code'],
  ['codex', 'codex-cli', 'openai-codex'],
  ['command-code', 'commandcode', 'command code'],
  ['copilot', 'github-copilot', 'github-copilot-cli', 'ghcs'],
  ['cursor', 'agent', 'cursor-agent'],
  ['dsh-tui'],
  ['gemini', 'gemini-cli'],
  ['goose'],
  ['grok', 'grok-build'],
  ['hermes', 'hermes-agent'],
  ['kimi', 'kimi-code', 'kimi code', 'kimicodecli'],
  ['kiro', 'kiro-cli'],
  ['muse', 'muse-code', 'muse-cli'],
  ['omp', 'oh-my-pi'],
  ['opencode', 'open-code'],
  ['pi'],
  ['pig'],
  ['prime-agent', 'prime', 'prime agent'],
  ['qoder', 'qodercli', 'qoderclicn', 'qodercn'],
]) {
  for (const name of [icon, ...aliases]) harnesses.set(name, icon);
}

// These harnesses are recognized without a dedicated mark in herdr-app.
for (const name of [
  'cline', 'devin', 'devin-cli', 'devin cli', 'droid', 'factory-droid', 'kilo', 'kilo-code', 'kilo code',
  'letta', 'letta-code', 'letta code', 'maki', 'qwen', 'qwen-code', 'qwen code',
]) harnesses.set(name, 'agent');

// Native reports use the same spelling variants as integration counts and
// notifications. Executable names still require an explicit launcher match.
const reportKey = name => name.toLowerCase().replace(/[-_ ]/g, '');
const reportIcons = new Map(Array.from(harnesses, ([name, icon]) => [reportKey(name), icon]));

const shells = new Set(['bash', 'cmd', 'dash', 'fish', 'nu', 'powershell', 'pwsh', 'sh', 'zsh']);
const launchers = new Map([
  ['node', []], ['python', []], ['python3', []], ['deno', ['run']],
  ['bun', ['run', 'x']], ['bunx', []], ['uv', ['run']], ['uvx', []],
  ['npm', ['exec', 'run']], ['npx', []], ['pnpm', ['exec', 'dlx', 'run']], ['yarn', ['dlx', 'run']],
]);

function basename(value) {
  return (value || '').trim().toLowerCase().split(/[\\/]/).pop().replace(/\.(?:exe|cmd|bat|ps1)$/, '');
}

export function launchedHarness(argv) {
  const command = basename(argv[0]);
  const verbs = launchers.get(command);
  if (verbs) {
    // This is only a launch icon. Leave ambiguous invocations to Harness
    // Support and never treat a script's input as an agent executable.
    let index = 1;
    if (verbs.includes(argv[index])) index++;
    if (command === 'npx' || command === 'npm') {
      while (['-y', '--yes', '--no-install'].includes(argv[index])) index++;
    }
    if (argv[index] === '--') index++;
    else if (argv[index]?.startsWith('-')) return;
    return harnesses.get(basename(argv[index]).replace(/\.(?:[cm]?js|ts|py)$/, ''));
  }
  if (shells.has(command)) {
    // herdr-app passes a quoted executable to PowerShell or positional arguments to a login shell.
    if (argv[1] === '-NoExit' && argv[2] === '-Command' && argv.length === 4) {
      const quoted = /^\s*&\s*'((?:[^']|'')+)'(?:\s|$)/.exec(argv[3]);
      return quoted ? harnesses.get(basename(quoted[1].replace(/''/g, "'"))) : undefined;
    }
    if (argv.length > 4 && /^-\w*c$/.test(argv[1])
      && (argv[2].includes('"$@"') || argv[2].startsWith('command $argv[2..]; exec $argv[1] '))) {
      return launchedHarness(argv.slice(4));
    }
  }
  return harnesses.get(command);
}

// Compile once per request. Reading the active Space and Tab stays dynamic.
export function compileAgentView({ source, label, filter, sort = [] }) {
  const require = (ok, message) => { if (!ok) throw new Error(message); };
  source = source.trim();
  require(/^[a-zA-Z0-9:._-]{1,120}$/.test(source), 'Invalid agent view source');
  if (label != null) {
    label = label.trim().replace(/\p{Cc}/gu, '');
    require(label && [...label].length <= 32, 'Expected a label of 1 to 32 characters');
  }
  const fields = ['status', 'agent', 'seen', 'state_change_seq'];
  const ids = ['workspace_id', 'tab_id', 'pane_id'];
  const read = (field, sorting = false) => {
    if (typeof field === 'string') {
      const extra = sorting ? ['workspace_order', 'tab_order', 'pane_order', 'attention'] : ids;
      require(fields.includes(field) || extra.includes(field), 'Invalid agent view field');
      return row => row[field];
    }
    const token = field?.token;
    require(typeof token === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(token), 'Invalid token');
    return row => {
      for (const tokens of [row.terminal.presentation?.tokens, row.terminal.status?.tokens]) {
        if (tokens && Object.hasOwn(tokens, token) && typeof tokens[token] === 'string') return tokens[token];
      }
      return undefined;
    };
  };
  let nodes = 0;
  const compile = (node, depth) => {
    require(depth <= 8 && ++nodes <= 64 && node, 'Invalid or excessive filter nesting');
    if (node.op === 'all' || node.op === 'any') {
      require(Array.isArray(node.filters) && node.filters.length, 'Expected nonempty filters');
      const tests = node.filters.map(child => compile(child, depth + 1));
      const match = node.op === 'all' ? 'every' : 'some';
      return (row, active) => tests[match](test => test(row, active));
    }
    if (node.op === 'not') {
      const test = compile(node.filter, depth + 1);
      return (row, active) => !test(row, active);
    }
    const field = node.field;
    const get = read(field);
    if (node.op === 'exists') return row => get(row) != null;
    const values = node.op === 'eq' ? [node.value] : node.op === 'in' ? node.values : null;
    require(Array.isArray(values) && values.length && values.length <= 32, 'Expected eq or in with 1 to 32 values');
    const tests = values.map(value => {
      if (field === 'workspace_id' && value?.context === 'current_workspace_id')
        return (row, active) => row.spaceKey === active.spaceEntry?.key;
      if (field === 'tab_id' && value?.context === 'current_tab_id')
        return (row, active) => row.tabKey === active.tabEntry?.tabKey;
      require(field === 'seen' ? typeof value === 'boolean'
        : field === 'state_change_seq' ? Number.isSafeInteger(value) && value >= 0
        : field === 'status' ? ['working', 'done', 'idle', 'blocked', 'unknown'].includes(value)
        : typeof value === 'string', 'Invalid agent view operand');
      return (row, active) => (!ids.includes(field) || row.machine === active.machine) && get(row) === value;
    });
    return (row, active) => tests.some(test => test(row, active));
  };
  const matches = filter == null ? () => true : compile(filter, 1);
  require(Array.isArray(sort) && sort.length <= 8, 'Expected at most 8 sort keys');
  const keys = sort.map(({ field, order = 'asc' }) => {
    require(order === 'asc' || order === 'desc', 'Invalid agent sort order');
    return { get: read(field, true), direction: order === 'asc' ? 1 : -1 };
  });
  return {
    source, label: label ?? null, sorted: keys.length > 0,
    apply(rows, active) {
      const selected = rows.filter(row => matches(row, active));
      if (!keys.length) return selected;
      return selected.sort((a, b) => {
        for (const { get, direction } of keys) {
          const x = get(a), y = get(b);
          if (x === y) continue;
          if (x == null) return 1;
          if (y == null) return -1;
          return direction * (x < y ? -1 : 1);
        }
        return 0;
      });
    },
  };
}

// Core has already translated parent addresses into this client's namespace.
// Build the forest once, including ordinary programs between listed agents.
export function agentFamilies(terminals, listed) {
  const rank = { blocked: 4, done: 3, working: 2, idle: 1 };
  const agents = new Map(listed.map(row => [row.address, row]));
  const live = new Map(terminals.filter(t => t.state === 'live' || agents.has(t.address)).map(t => [t.address, t]));
  const children = new Map();
  const roots = [];
  for (const t of live.values()) {
    if (!live.has(t.parent) || agents.get(t.address)?.pinned) {
      roots.push(t);
    } else {
      if (!children.has(t.parent)) children.set(t.parent, []);
      children.get(t.parent).push(t);
    }
  }
  const families = new Map();
  const visited = new Set();
  // Try leftover listed nodes last so a malformed cycle cannot hide a pane.
  for (const root of [...roots, ...listed.map(row => live.get(row.address))]) {
    if (!root || visited.has(root.address)) continue;
    const stack = [{ t: root, family: null, guides: [], last: true }];
    while (stack.length) {
      let { t, family, guides, last } = stack.pop();
      if (visited.has(t.address)) continue;
      visited.add(t.address);
      const row = agents.get(t.address);
      if (!family && row) {
        family = { ...row, group: row.state, helpers: [], urgency: null };
        families.set(row.address, family);
      } else if (family) {
        const raw = t.status?.state;
        const background = raw === 'error' ? 'blocked' : raw === 'done' ? 'idle' : raw;
        const state = row?.state ?? (Object.hasOwn(rank, background) ? background : null);
        family.helpers.push({ terminal: t, state, guides, last });
        if (rank[state] > (rank[family.urgency] || 0)) family.urgency = state;
        // A listed child can keep its Done mark without promoting the parent.
        if (state !== 'done' && rank[state] > rank[family.group]) family.group = state;
        guides = [...guides, !last].slice(-4);
      }
      const kids = children.get(t.address) || [];
      for (let i = kids.length - 1; i >= 0; i--)
        stack.push({ t: kids[i], family, guides, last: i === kids.length - 1 });
    }
  }
  return Array.from(agents.keys(), address => families.get(address)).filter(Boolean);
}

export function helperDestination(world, active, helper, H) {
  if (active.spaceEntry?.machine === helper.machine) return active.spaceEntry;
  const spaces = H.listSpaces(world).filter(entry => entry.machine === helper.machine);
  const terminals = new Map(world.terminals.map(t => [t.address, t]));
  const seen = new Set();
  for (let id = helper.parent; id && !seen.has(id); id = terminals.get(id)?.parent) {
    seen.add(id);
    const pane = H.findPaneByAddress(world, id);
    const entry = pane && spaces.find(s => s.key === pane.spaceKey);
    if (entry) return entry;
  }
  return spaces[0];
}

function helperLabel(t) {
  return t.presentation?.title || t.name || t.presentation?.displayAgent || t.template || t.status?.app || basename(t.argv?.[0]) || t.address;
}

// Resolve display hints against the live terminal incarnation on every world change.
// Native status wins immediately, including while a screen read is still pending.
export function observedActivity(world, batches) {
  const result = new Map();
  if (!world.connected || !world.coreId || !batches.length) return result;
  const terminals = new Map(world.terminals.map(t => [t.address, t]));
  for (const rows of batches) for (const row of rows) {
    const t = terminals.get(row.address);
    if (!t || t.state !== 'live' || t.status || row.coreId !== world.coreId ||
        row.createdMs !== t.created_ms || !Number.isSafeInteger(row.createdMs) ||
        row.pid !== t.raw?.pid || !(row.pid > 0) || typeof row.harness !== 'string' || !row.harness ||
        !['idle', 'working', 'blocked'].includes(row.state)) continue;
    if (row.foregroundPid !== undefined && row.foregroundPid !== (t.raw?.foreground?.pid ?? null)) continue;
    if (t.machine === null && row.peerId !== null) continue;
    if (t.machine !== null && (!row.peerId || !world.machines.some(m =>
        m.connected && m.name === t.machine && m.raw?.id === row.peerId))) continue;
    if (world.docs.some(d => d.machine === t.machine && d.error)) continue;
    if (!result.has(t.address)) result.set(t.address, row);
  }
  return result;
}

function terminalProgram(terminal, observed) {
  if (!terminal) return null;
  const { status } = terminal;
  const argv = Array.isArray(terminal.argv) ? terminal.argv : [];
  const app = typeof status?.app === 'string' ? status.app.trim().toLowerCase() : '';
  const reported = Boolean(app || status?.state || status?.kind);
  const name = app.replace(/^herdr:/, '') || observed?.harness;
  const harness = name ? reportIcons.get(reportKey(name)) || 'agent' : launchedHarness(argv);
  const icon = harness || (reported ? 'agent' : null)
    || (!argv.length || shells.has(basename(argv[0])) ? 'shell' : 'program');
  return { icon, agent: Boolean(harness || reported), reported };
}

const SPACE_MARKS = [6, 3, 4, 5, 2, 1];

export function assignSpaceColors(saved, spaces, random = Math.random) {
  const migrating = !saved.bySpace;
  let bySpace = saved.bySpace ?? { ...saved };
  let last = saved.last;
  let above;
  for (const { key, machine } of spaces) {
    if (migrating) {
      // Before automatic colors were saved, unedited marks came from the ID.
      let hash = 0;
      for (const ch of key) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
      bySpace[key] ??= SPACE_MARKS[hash % SPACE_MARKS.length];
      last = key;
    } else if (!Object.hasOwn(bySpace, key)) {
      if (bySpace === saved.bySpace) bySpace = { ...bySpace };
      const choices = SPACE_MARKS.filter(hue => hue !== bySpace[last] &&
        (!above || above.machine !== machine || hue !== bySpace[above.key]));
      bySpace[key] = choices[Math.floor(random() * choices.length)];
      last = key;
    }
    above = { key, machine };
  }
  return bySpace === saved.bySpace ? saved : { bySpace, last };
}

export default function createLayout(api) {
  const { React, html, TerminalPane } = api;
  const ResizableSidebar = resizableSidebar(React);
  const { Button, Field, Select, SettingsRow } = forms(React);
  const { PanelButton, PanelToolbar } = panelControls(React);
  const { Dialog, Menu, MenuItem, Dropdown } = layers(React);
  const DragContext = React.createContext(null);
  const DROP_ZONE_LABELS = { up: 'Split up', down: 'Split down', left: 'Split left', right: 'Split right', center: 'Swap panes' };
  function computeDropZone(rect, clientX, clientY) {
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    if (x >= 0.32 && x <= 0.68 && y >= 0.32 && y <= 0.68) return 'center';
    const dx = x - 0.5;
    const dy = y - 0.5;
    if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? 'left' : 'right';
    return dy < 0 ? 'up' : 'down';
  }
  const { useState, useEffect, useMemo, useRef } = React;
  const H = api.helpers;
  const rightClicks = new Map();
  let routedRightPress = false;
  const inputKey = (world, terminal, paneId) => {
    if (!world.connected || !world.coreId || terminal?.state !== 'live' ||
        !Number.isSafeInteger(terminal.created_ms)) return null;
    const peer = terminal.machine === null ? null :
      world.machines.find(m => m.name === terminal.machine && m.connected)?.raw?.id;
    if (terminal.machine !== null && !peer) return null;
    return JSON.stringify([world.coreId, peer, paneId, terminal.address, terminal.created_ms]);
  };

  const ICONS = {
    clock: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg>`,
    x: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M6 18L18 6"/></svg>`,
    file: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h6"/></svg>`,
    folder: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M2 7V5a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7Z"/><path d="M2 10h20"/></svg>`,
    monitor: html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="12" rx="2.5"/><path d="M8.5 20h7M12 16v4"/></svg>`,
    server: html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="4" width="17" height="7" rx="2"/><rect x="3.5" y="13" width="17" height="7" rx="2"/></svg>`,
    'chevron-right': html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6"/></svg>`,
    'chevron-down': html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>`,
    spinner: html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round"><circle cx="12" cy="12" r="9.4" stroke-opacity="0.24"/><path d="M12 2.6a9.4 9.4 0 0 1 9.4 9.4"/></svg>`,
    plus: html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>`,
    lock: html`<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="2.5" y="7" width="11" height="8" rx="2"/><path d="M5 7V4a3 3 0 0 1 6 0v3"/></svg>`,
    sparkles: html`<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 4Q10 12 17 13Q10 14 9 22Q8 14 1 13Q8 12 9 4"/><path d="M18 0Q19 5 23 6Q19 7 18 12Q17 7 13 6Q17 5 18 0"/></svg>`,
    info: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.2"/></svg>`,
    settings: html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/></svg>`,
    update: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4"/></svg>`,
    search: html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/></svg>`,
    sort: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5h16M4 12h11M4 19h6"/></svg>`,
    terminal: html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19h8"/><path d="m4 17 6-6-6-6"/></svg>`,
  };

  function Icon({ name, size = 14, className = '' }) {
    const base = ICONS[name] || ICONS.terminal;
    return React.cloneElement(base, {
      width: size,
      height: size,
      className: `plug-icon ${className}`.trim(),
      'aria-hidden': 'true',
    });
  }

  function WorkingIndicator() {
    const pulse = api.useTheme().workingIndicator === 'pulse';
    return html`<span className=${'plug-working-indicator' + (pulse ? ' pulse' : '')} aria-hidden="true">
      ${pulse ? null : html`<${Icon} name="spinner" size=${12} className="plug-spin" />`}
    </span>`;
  }


  function ProgramIcon({ program, size = 14 }) {
    return program && programIcon(React.createElement, program.icon, size);
  }

  function readLocal(key, fallback) {
    const state = api.getState();
    const saved = state.view.layoutState?.[state.layout?.id];
    if (saved && Object.hasOwn(saved, key)) return saved[key];
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function writeLocal(key, value) {
    api.setLayoutState(key, value);
  }
  function useSavedState(key, initial) {
    const [value, setValue] = useState(() => readLocal(key, initial));
    React.useLayoutEffect(() => {
      const state = api.getState();
      const saved = state.view.layoutState?.[state.layout?.id]?.[key];
      if (JSON.stringify(saved ?? initial) !== JSON.stringify(value)) writeLocal(key, value);
    }, [key, value]);
    return [value, setValue];
  }
  function usePanelScroll(panels, ready) {
    React.useLayoutEffect(() => {
      if (!ready || !panels.current) return;
      const spaces = panels.current.querySelector('.spaces');
      const agents = panels.current.querySelector('.agents');
      const key = 'plug.sidebar.scroll';
      const saved = readLocal(key, {});
      spaces.scrollTop = saved.spaces || 0;
      agents.scrollTop = saved.agents || 0;
      const save = () => {
        const current = readLocal(key, {});
        if ((current.spaces || 0) !== spaces.scrollTop || (current.agents || 0) !== agents.scrollTop) {
          writeLocal(key, { spaces: spaces.scrollTop, agents: agents.scrollTop });
        }
      };
      spaces.addEventListener('scrollend', save);
      agents.addEventListener('scrollend', save);
      return () => {
        spaces.removeEventListener('scrollend', save);
        agents.removeEventListener('scrollend', save);
      };
    }, [ready]);
  }
  function agentAge(stamp) {
    if (typeof stamp !== 'number' || !Number.isFinite(stamp)) return '';
    const ms = Date.now() - stamp;
    if (ms < 0) return '<1m';
    const minutes = Math.floor(ms / 60000);
    if (minutes < 1) return '<1m';
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
  }
  function completionStamp(terminal) {
    return terminal.status_ms ?? terminal.turn ?? 0;
  }
  function terminalTone(terminal, activity) {
    const { seenDone, observations } = activity;
    const observed = observations.get(terminal?.address);
    if (observed) return observed.state;
    const tone = H.statusTone(terminal?.status);
    return tone === 'done' && seenDone[terminal.address] === completionStamp(terminal) ? 'idle' : tone;
  }

  const ACTION_LABELS = {
    'space.next': 'Next space',
    'space.prev': 'Previous space',
    'mod.reload': 'Reload mods',
    'mod.open': 'Open mods folder',
    'space.new': 'New space',
    'space.select': 'Switch space',
    'space.close': 'Close space',
    'tab.new': 'New tab',
    'tab.close': 'Close tab',
    'tab.next': 'Next tab',
    'tab.prev': 'Previous tab',
    'tab.select': 'Switch tab',
    'pane.split': 'Split pane',
    'pane.close': 'Close pane',
    'pane.zoom': 'Toggle pane zoom',
    'pane.go': 'Focus pane',
    'pane.swap': 'Swap pane',
    'sidebar.toggle': 'Toggle sidebar',
    'app.palette': 'Command palette',
    'app.settings': 'Open settings',
    'app.help': 'Open key bindings',
    'app.zoom_in': 'Zoom in',
    'app.zoom_out': 'Zoom out',
    'app.zoom_reset': 'Reset zoom',
    'terminal.copy': 'Copy selection',
    'terminal.copy_when_selected': 'Copy when selected',
    'terminal.clear_selection': 'Clear terminal selection',
    'terminal.dismiss_transient': 'Return from temporary helper',
    'terminal.select_all': 'Select all terminal text',
    'terminal.paste': 'Paste text',
    'terminal.paste_image': 'Paste text or image',
    'terminal.scroll_top': 'Scroll to top',
    'terminal.scroll_bottom': 'Scroll to bottom',
    'terminal.input_start': 'Move to beginning of input',
    'terminal.input_end': 'Move to end of input',
    'terminal.delete_word_forward': 'Delete word forward',
    'terminal.reattach': 'Fresh reattach',
  };
  const actionLabel = (action) => {
    const raw = String(action || '');
    const colon = raw.indexOf(':');
    const name = colon >= 0 ? raw.slice(0, colon) : raw;
    const arg = colon >= 0 ? raw.slice(colon + 1) : '';
    const base = ACTION_LABELS[name] || name.replace(/^app\./, '').replace(/[._]/g, ' ');
    const withArg = arg && /^\d+$/.test(arg) ? ` ${arg}` : arg ? `: ${arg.replace(/^pane\./, '')}` : '';
    const text = base.charAt(0).toUpperCase() + base.slice(1) + withArg;
    return text;
  };
  const formatChord = (chord) => String(chord)
    .split('-')
    .map((part) => ({ ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', meta: 'Win', comma: ',', period: '.', semicolon: ';', quote: "'", backslash: '\\', slash: '/', minus: '-', equal: '=', pagedown: 'PgDn', pageup: 'PgUp', left: '←', right: '→', up: '↑', down: '↓', tab: 'Tab', insert: 'Ins' }[part] || (part.length === 1 ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1))))
    .join(' + ');

  const shortcutFor = action => {
    const { global, terminal } = api.getState().keys;
    const bindings = action.startsWith('terminal.') ? { ...global, ...terminal } : global;
    const chord = Object.entries(bindings || {}).find(([,id]) => id === action)?.[0];
    return chord ? formatChord(chord).replaceAll(' + ', '+') : '';
  };
  const shortcutHint = (label, action) => {
    const shortcut = shortcutFor(action);
    return shortcut ? label + ' (' + shortcut + ')' : label;
  };

  function AgentStatus({ tone, stateLabel }) {
    const label = { working: 'Working', done: 'Done', blocked: 'Needs you', error: 'Error' }[tone] || 'Idle';
    return html`<span className=${'plug-agent-status ' + tone} role="img" aria-label=${stateLabel ? label + ' / ' + stateLabel : label}>
      ${tone === 'working' ? html`<${WorkingIndicator} />`
        : tone === 'blocked' || tone === 'error' ? html`<span className="plug-status-alert" aria-hidden="true">!</span>`
        : html`<span className="plug-status-circle" aria-hidden="true" />`}
    </span>`;
  }


  function aggregateTone(world, machine, panes, activity) {
    let best = 'idle';
    const rank = { idle: 0, done: 1, working: 2, blocked: 3, error: 4 };
    for (const pane of panes) {
      const address = H.paneAddress(machine, pane);
      if (!address) continue;
      const terminal = H.terminalForAddress(world, address);
      if (!terminal || terminal.state === 'finished') continue;
      const tone = terminalTone(terminal, activity);
      if (rank[tone] > rank[best]) best = tone;
    }
    return best;
  }

  function tabTitle(tab, index) {
    if (tab.name && tab.name.trim()) return tab.name.trim();
    return `tab ${index + 1}`;
  }

  function paneTitle(terminal, address, id) {
    return terminal?.title || terminal?.name || address?.split('/').pop() || id;
  }

  function usePaneTitle(terminal) {
    const title = api.useTerminalTitle?.(terminal.address) ?? terminal.title;
    return paneTitle({ ...terminal, title }, terminal.address, terminal.id);
  }

  function LivePaneTitle({ terminal }) {
    return usePaneTitle(terminal);
  }

  function AgentText({ row }) {
    const title = api.useTerminalTitle?.(row.address) ?? row.terminal.title;
    const { label, detail } = agentLabels({ ...row.terminal, title }, row.address, row.paneName, row.status);
    return html`<${React.Fragment}>
      <span className="plug-agent-title">${label}</span>
      <span className="plug-agent-subtitle">
        <span className="plug-agent-detail">${row.spaceName}${detail ? ` · ${detail}` : ''}</span>
        ${row.machine ? html`<span className="plug-agent-machine">${row.machine}</span>` : null}
      </span>
    </${React.Fragment}>`;
  }

  function spaceTitle(space) {
    if (space.name && space.name.trim()) return space.name.trim();
    const short = H.shortPath(space.folder);
    return short || 'Empty space';
  }


  function applyLocalSwaps(root, swaps) {
    if (!Array.isArray(swaps) || swaps.length === 0) return root;
    let out = root;
    for (const pair of swaps) {
      if (Array.isArray(pair) && pair.length === 2) out = applySwapPair(out, pair[0], pair[1]);
    }
    return out;
  }

  function findLayoutNode(node, id) {
    if (!node) return null;
    if (node.id === id) return node;
    if (node.type === 'block') return null;
    for (const child of node.children || []) {
      const hit = findLayoutNode(child, id);
      if (hit) return hit;
    }
    return null;
  }

  function applySwapPair(root, a, b) {
    if (!root || !a || !b || a === b) return root;
    const nodeA = findLayoutNode(root, a);
    const nodeB = findLayoutNode(root, b);
    if (!nodeA || !nodeB) return root;
    const movedTo = (node, slot) => {
      const next = { ...node };
      if (slot.size !== undefined) next.size = { ...slot.size };
      else delete next.size;
      return next;
    };
    const replacementA = movedTo(nodeB, nodeA);
    const replacementB = movedTo(nodeA, nodeB);
    const replace = (node) => {
      if (node.id === a) return replacementA;
      if (node.id === b) return replacementB;
      if (node.type === 'block') return node;
      return { ...node, children: (node.children || []).map(replace) };
    };
    return replace(root);
  }

  function containsPaneId(node, paneId) {
    if (!node) return false;
    if (node.id === paneId) return true;
    if (node.type === 'block') return false;
    return (node.children || []).some((child) => containsPaneId(child, paneId));
  }

  function detachPaneBlock(node, paneId) {
    if (!node) return { node: null, detached: null, found: false };
    if (node.id === paneId) return { node: null, detached: node, found: true };
    if (node.type === 'block') return { node, detached: null, found: false };
    let found = false;
    let detached = null;
    const children = [];
    for (const child of node.children || []) {
      if (found) {
        children.push(child);
        continue;
      }
      const result = detachPaneBlock(child, paneId);
      if (result.found) {
        found = true;
        detached = result.detached;
        if (result.node) children.push(result.node);
      } else {
        children.push(child);
      }
    }
    if (!found) return { node, detached: null, found: false };
    if (children.length === 0) return { node: null, detached, found: true };
    if (children.length === 1) {
      const promoted = { ...children[0] };
      promoted.size = node.size ? { ...node.size } : { weight: 1 };
      return { node: promoted, detached, found: true };
    }
    return { node: { ...node, children }, detached, found: true };
  }

  function insertPaneBlock(node, targetId, direction, block, newContainerId) {
    if (!node) return { node: null, inserted: false };
    const splitType = direction === 'left' || direction === 'right' ? 'row' : 'column';
    const before = direction === 'left' || direction === 'up';
    if (node.id === targetId) {
      const slotSize = node.size ? { ...node.size } : { weight: 1 };
      const targetChild = { ...node, size: { ...(node.size || {}), weight: 1 } };
      const movedChild = { ...block, size: { ...(block.size || {}), weight: 1 } };
      return {
        node: {
          id: newContainerId,
          type: splitType,
          size: slotSize,
          children: before ? [movedChild, targetChild] : [targetChild, movedChild],
        },
        inserted: true,
      };
    }
    if (node.type === 'block') return { node, inserted: false };
    for (let i = 0; i < (node.children || []).length; i++) {
      const child = node.children[i];
      if (!containsPaneId(child, targetId)) continue;
      const result = insertPaneBlock(child, targetId, direction, block, newContainerId);
      if (!result.inserted) continue;
      const children = [...node.children];
      children[i] = result.node;
      return { node: { ...node, children }, inserted: true };
    }
    return { node, inserted: false };
  }

  function applyMoveOp(root, sourceId, targetId, direction, opIndex) {
    if (!root || !sourceId || !targetId || sourceId === targetId) return root;
    if (!findLayoutNode(root, sourceId) || !findLayoutNode(root, targetId)) return root;
    const detached = detachPaneBlock(root, sourceId);
    if (!detached.found || !detached.node || !detached.detached) return root;
    const newContainerId = `nlocal-${opIndex}-${direction}-${sourceId}-${targetId}`;
    const inserted = insertPaneBlock(detached.node, targetId, direction, detached.detached, newContainerId);
    return inserted.inserted ? inserted.node : root;
  }

  function applyLocalLayout(root, tabKeyValue, view) {
    const override = view?.layoutOverrides?.[tabKeyValue];
    const signature = JSON.stringify(H.listPanes(root).map((pane) => [pane.id, pane.content.terminal]).sort());
    let out = root;
    if (override?.signature === signature) {
      // Local arrangements own geometry. Keep shared pane metadata live.
      const panes = new Map(H.listPanes(root).map(pane => [pane.id, pane]));
      const refresh = node => node.type === 'block'
        ? { ...panes.get(node.id), size: node.size }
        : { ...node, children: node.children.map(refresh) };
      out = refresh(override.root);
    }
    const rawOps = view && view.layoutOps && typeof view.layoutOps === 'object' && !Array.isArray(view.layoutOps)
      ? view.layoutOps
      : null;
    const ops = rawOps && Array.isArray(rawOps[tabKeyValue]) ? rawOps[tabKeyValue] : [];
    ops.forEach((op, index) => {
      if (!op || typeof op !== 'object') return;
      if (op.type === 'swap') out = applySwapPair(out, op.a, op.b);
      else if (op.type === 'move' && ['up', 'down', 'left', 'right'].includes(op.direction)) {
        out = applyMoveOp(out, op.source, op.target, op.direction, index);
      }
    });
    const legacySwaps = view && view.swaps && typeof view.swaps === 'object' && !Array.isArray(view.swaps)
      ? view.swaps[tabKeyValue]
      : null;
    if (Array.isArray(legacySwaps)) out = applyLocalSwaps(out, legacySwaps);
    return out;
  }

  const PluginMenu = React.createContext(null);
  const AgentActivity = React.createContext(null);
  const HelperPlacement = React.createContext(null);
  const sameView = (first, second) => first?.pluginId === second?.pluginId && first?.contributionId === second?.contributionId && first?.itemId === second?.itemId;
  const activePlacement = (active) => ({
    machine: active.machine, spaceKey: active.spaceEntry?.key, tabKey: active.tabEntry?.tabKey,
    paneId: active.pane?.id, address: active.address ?? undefined, active: true,
  });

  const focusEffects = { none: 'None', pulse: 'Border Pulse', glow: 'Glow', flash: 'Flash', trace: 'Trace', spotlight: 'Spotlight' };
  const focusEffect = value => Object.hasOwn(focusEffects, value) ? value : 'trace';

  function FocusLayer() {
    return html`<span className="plug-focus-layer" aria-hidden="true">
      <svg><rect width="100%" height="100%" pathLength="100" stroke="var(--plug-accent)" strokeWidth="3"
        strokeLinecap="round" strokeDasharray="24 76" fill="none" /></svg>
    </span>`;
  }

  // Only animate the decorative layers. Terminal geometry and input stay untouched.
  function playFocus(root, effect) {
    if (!root || effect === 'none') return;
    const layers = [...root.querySelectorAll('.plug-focus-layer')];
    const target = layers.find(layer => layer.parentElement.classList.contains('active'));
    if (!target) return;
    const running = [];
    const animate = (element, frames) => running.push(element.animate(frames, {
      id: 'plug-focus-' + effect, duration: 500, easing: 'ease-out',
    }));
    const accent = 'var(--plug-accent)';
    const fade = [0, 1, 0];
    if (effect === 'spotlight' && layers.length > 1) {
      for (const layer of layers) {
        if (layer !== target) animate(layer, { backgroundColor: ['var(--plug-background)', 'var(--plug-background)'], opacity: [0, 0.65, 0] });
      }
    } else if (effect === 'trace') {
      animate(target.querySelector('svg'), { strokeDashoffset: ['24', '-76'], opacity: [0, 1, 1, 0] });
    } else if (effect === 'flash') {
      animate(target, { backgroundColor: [accent, accent], opacity: [0, 0.18, 0] });
    } else if (effect === 'pulse') {
      animate(target, { boxShadow: ['inset 0 0 0 0 ' + accent, 'inset 0 0 0 3px ' + accent, 'inset 0 0 0 0 ' + accent], opacity: fade });
    } else {
      // A single pane has no neighbors to dim for Spotlight.
      const glow = 'inset 0 0 22px 2px ' + accent;
      animate(target, { boxShadow: [glow, glow], opacity: [0, 0.6, 0] });
    }
    return () => running.forEach(animation => animation.cancel());
  }

  const builtInNotificationEvents = [
    ['done', 'Agent finished', 'done complete success'],
    ['blocked', 'Needs attention', 'agent blocked permission question input approval'],
    ['error', 'Agent error', 'failure failed'],
    ['exit', 'Terminal exited', 'process stopped closed'],
  ];

  const Notifications = notificationPage(api, { Button, Select, SettingsRow });

  const followHints = {
    plain: 'Choose Gradient or Image in Background first.',
    loading: 'Loading the background image...',
    unavailable: 'Choose a readable image with visible colors to follow its palette.',
  };

  function showBackgroundChoices() {
    const group = document.getElementById('plug-background-kind');
    if (!group) return;
    group.scrollIntoView({ block:'nearest' });
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const stars of group.querySelectorAll('.plug-sparkles')) {
      const label = stars.closest('label');
      for (const animation of label.getAnimations({ subtree:true })) {
        if (animation.id === 'plug-background-hint') animation.cancel();
      }
      const options = { id:'plug-background-hint', duration:1500, easing:'ease-out' };
      const glow = 'inset 0 0 0 1px var(--plug-accent), 0 0 8px color-mix(in srgb, var(--plug-accent) 35%, transparent)';
      label.animate({ boxShadow: reduced ? [glow, glow] : ['none', glow, glow, 'none'] }, options);
      stars.animate(reduced ? { opacity:[1, 1] } : {
        opacity:[0, 1, .55, 1, 0],
        transform:['scale(.5)', 'scale(1.15)', 'scale(.8)', 'scale(1)', 'scale(.6)'],
      }, options);
    }
  }

  function AppearancePicker({ label, items, selected, folder, onChange, followBackground, source, themeName }) {
    const title = 'Open ' + label.toLowerCase() + 's folder';
    const id = 'plug-' + folder;
    return html`<div className="plug-appearance-row">
      <label htmlFor=${followBackground ? 'plug-follow-background' : id}>${label}</label>
      ${followBackground !== undefined && html`<label className="plug-follow-background"
        title=${followHints[source] || 'Use colors from the background. Turn off to return to the selected theme.'}>
        <input id="plug-follow-background" type="checkbox" aria-label="Match background"
          aria-disabled=${!!followHints[source]} aria-description=${followHints[source]} checked=${followBackground}
          onChange=${e => followHints[source] ? showBackgroundChoices() : void api.setSettings({ followTerminalBackground: e.currentTarget.checked })} />
        ${followHints[source] ? html`<${Icon} name="lock" size=${10} className="plug-follow-lock" />`
          : html`<${Icon} name="sparkles" size=${16} className="plug-sparkles" />`}
        Match background
      </label>`}
      ${followBackground && html`<span className="plug-match-info">
        ${source === 'image' ? 'Using image colors' : 'Using gradient colors'}
        <small className="plug-hint">Turn off for ${themeName}</small>
      </span>`}
      ${!followBackground && html`<div className="plug-appearance-picker">
        <${Button} icon variant="ghost" className="plug-icon-btn" title=${title} aria-label=${title}
          onClick=${() => void api.openFolder(folder)}><${Icon} name="folder" size=${16} /><//>
        <${Select} id=${id} value=${selected} onChange=${e => onChange(e.currentTarget.value)}>
          ${items.map(item => html`<option key=${item.id} value=${item.id}>${themeName && item.id === selected ? themeName : item.title + ' (' + item.source + ')'}</option>`)}
        <//>
      </div>`}
    </div>`;
  }

  const colorGroups = ['Background', 'Accent'];
  const colorAxes = ['Hue', 'Saturation', 'Brightness'];
  const advancedFields = colorGroups.flatMap(group => colorAxes.map(axis => group.toLowerCase() + axis));

  function ThemeHue({ value, adjustments, disabled }) {
    const advanced = !!adjustments?.advanced;
    return html`<${React.Fragment}>
      <div className="plug-appearance-row plug-theme-hue-row">
        <label htmlFor=${advanced ? 'plug-theme-advanced' : 'plug-theme-simple'}>Mode</label>
        <div className="plug-background-types plug-hue-mode" role="radiogroup" aria-label="Theme adjustments mode">
          ${['Simple', 'Advanced'].map(mode => html`<label key=${mode}>
            <input id=${'plug-theme-' + mode.toLowerCase()} type="radio" name="theme-hue-mode"
              checked=${advanced === (mode === 'Advanced')} disabled=${disabled}
              onChange=${() => api.previewThemeHue({ advanced: mode === 'Advanced' })} />${mode}
          </label>`)}
        </div>
        ${advanced ? html`<${Button} variant="small" className="plug-hue-reset-all"
          disabled=${disabled || advancedFields.every(field => adjustments[field] === 0)}
          onClick=${() => api.previewThemeHue(Object.fromEntries(advancedFields.map(field => [field, 0])))}>
          Reset all<//>` : html`<${ColorSlider} id="plug-theme-hue" label="Hue" value=${value}
          disabled=${disabled} onChange=${api.previewThemeHue} />`}
      </div>
      ${advanced && html`<div className="plug-color-grid">
        <div className="plug-color-labels" aria-hidden="true">
          <span></span>
          ${colorAxes.map(axis => html`<span key=${axis}>${axis}</span>`)}
        </div>
        ${colorGroups.map(group => html`<div key=${group} role="group" aria-label=${group} className="plug-color-group">
          <strong>${group}</strong>
          ${colorAxes.map(axis => {
            const field = group.toLowerCase() + axis;
            return html`<${ColorSlider} key=${field} id=${'plug-' + field}
              label=${group + ' ' + axis.toLowerCase()} axis=${axis} value=${adjustments[field]}
              disabled=${disabled} onChange=${next => api.previewThemeHue({ [field]: next })} />`;
          })}
        </div>`)}
      </div>`}
    <//>`;
  }

  function ColorSlider({ id, label, value, axis = 'Hue', disabled, onChange }) {
    const limit = axis === 'Saturation' ? 100 : axis === 'Brightness' ? 40 : 0;
    const reset = 'Reset ' + label.toLowerCase();
    const display = limit ? (value > 0 ? '+' : '') + value + '%' : value + '\u00b0';
    return html`<div className="plug-hue-controls" data-axis=${axis}>
      <input className=${'plug-hue-slider ' + axis.toLowerCase()} id=${id} aria-label=${label}
        type="range" min=${-limit} max=${limit || 360} step="1"
        value=${value} disabled=${disabled} aria-valuetext=${display}
        onInput=${event => onChange(event.currentTarget.valueAsNumber)} />
      <span className="plug-hue-value" aria-hidden="true">${display}</span>
      <${Button} icon variant="ghost" className="plug-icon-btn plug-hue-reset" title=${reset}
        aria-label=${reset} disabled=${disabled || value === 0} onClick=${() => onChange(0)}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 11a8 8 0 1 1 2 6M4 5v6h6" />
        </svg>
      <//>
    </div>`;
  }

  function FocusChoice({ value, onClicks }) {
    const preview = useRef(null);
    const effect = focusEffect(value);
    const [sample, setSample] = useState({ active: 1 });
    React.useLayoutEffect(() => playFocus(preview.current, effect), [effect, sample]);
    const [canReplay, setCanReplay] = useState(false);
    useEffect(() => {
      const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
      let inView = false;
      const update = () => setCanReplay(inView && !document.hidden && !motion.matches);
      const observer = new IntersectionObserver(([entry]) => {
        inView = entry.isIntersecting;
        update();
      });
      observer.observe(preview.current);
      document.addEventListener('visibilitychange', update);
      motion.addEventListener('change', update);
      return () => {
        observer.disconnect();
        document.removeEventListener('visibilitychange', update);
        motion.removeEventListener('change', update);
      };
    }, []);
    // Each activation creates a new sample, even when clicking the same side.
    // Restart the countdown from that activation and cancel the previous one.
    useEffect(() => {
      if (!canReplay || effect === 'none') return;
      const timer = setTimeout(() => {
        setSample(current => current === sample ? { active: 1 - current.active } : current);
      }, 2000);
      return () => clearTimeout(timer);
    }, [canReplay, effect, sample]);
    return html`<section>
      <h3>Pane focus</h3>
      <div className="plug-appearance-group">
        <div className="plug-appearance-row">
          <label htmlFor="plug-focus-choice">Animation</label>
          <div className="plug-focus-choice">
            <div className="plug-focus-preview" ref=${preview}>
              ${['left', 'right'].map((side, index) => html`<button key=${side} type="button"
                className=${'plug-focus-sample' + (sample.active === index ? ' active' : '')}
                aria-label=${'Preview focus on ' + side + ' pane'} aria-pressed=${sample.active === index}
                onClick=${() => setSample({ active: index })}><${FocusLayer} /></button>`)}
            </div>
            <${Select} id="plug-focus-choice" value=${effect}
              onChange=${e => void api.setSettings({ paneFocusAnimation: e.currentTarget.value })}>
              ${Object.entries(focusEffects).map(([id, title]) => html`<option key=${id} value=${id}>${title}</option>`)}
            <//>
          </div>
        </div>
        <${SettingsRow}>
          Hide direct pane clicks
          <input id="plug-focus-clicks" type="checkbox" checked=${onClicks === false} disabled=${effect === 'none'}
            onChange=${e => void api.setSettings({ animatePaneClicks: !e.currentTarget.checked })} />
        <//>
      </div>
    </section>`;
  }

  function agentLabels(terminal, address, paneName, state) {
    const status = terminal.status || {};
    const presentation = state && terminal.presentation;
    const label = presentation?.title || paneName || status.label || status.title || status.msg || terminal.title || terminal.name || terminal.id;
    const subtitle = [presentation?.displayAgent, presentation?.stateLabels?.[state]].filter(Boolean).join(' \u00b7 ');
    const detail = subtitle || status.detail || status.msg || terminal.name || terminal.title || terminal.id;
    return {
      label: String(label || address),
      detail: detail && String(detail) !== String(label) ? String(detail) : '',
    };
  }

  function terminalTooltip({ address, spaceName, label, detail, machine, cwd }) {
    if (!address) return undefined;
    const description = [spaceName, label, detail, machine].filter(Boolean).join(' · ');
    return [`Terminal ${address}`, description, cwd].filter(Boolean).join('\n');
  }

  function Pane({ node, machine, spaceEntry, tabEntry, activePaneId }) {
    const address = H.paneAddress(machine, node);
    const world = api.useWorld();
    const dragContext = React.useContext(DragContext);
    const drag = dragContext?.drag || null;
    const terminal = H.terminalForAddress(world, address);
    const isActive = activePaneId === node.id && tabEntry.tabKey === api.getActiveContext().tabEntry?.tabKey;
    const showMenu = React.useContext(PluginMenu);
    const activity = React.useContext(AgentActivity);
    const { markAgentSeen } = activity;
    const placement = {
      placementId: JSON.stringify([tabEntry.tabKey, node.id]), machine, spaceKey: spaceEntry.key,
      tabKey: tabEntry.tabKey, paneId: node.id, address: address ?? undefined, active: isActive,
    };
    const decorations = address ? api.renderPluginPanels('terminal.decoration', placement) : [];
    const title = node.title || paneTitle(terminal, address, node.id);
    const cwd = terminal?.cwd || spaceEntry.space.folder || '';
    const program = terminalProgram(terminal, activity.observations.get(address));
    const tooltip = program?.agent && terminal
      ? terminalTooltip({ address, spaceName: spaceTitle(spaceEntry.space), machine, cwd, ...agentLabels(terminal, address, node.title) })
      : terminalTooltip({ address, cwd });
    const tone = terminal?.state === 'finished' ? 'done' : terminalTone(terminal, activity);
    const focus = () => api.focusPane(spaceEntry.key, tabEntry.tab.id, node.id, 'pointer');
    const activate = () => api.activatePane(spaceEntry.key, tabEntry.tab.id, node.id);
    const paneRef = React.useRef(null);
    const cancelDrag = useRef(null);
    useEffect(() => () => cancelDrag.current?.(), [node.id, tabEntry.tabKey]);
    React.useEffect(() => {
      const el = paneRef.current;
      if (!el || !isActive) return;
      let frame = 0;
      const updateRadii = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          if (!el.isConnected) return;
          const rect = el.getBoundingClientRect();
          const siblings = [...document.querySelectorAll('.plug-workspace .plug-pane')].filter((other) => other !== el);
          const overlapY = (a, b) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
          const overlapX = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2;
          const hasLeft = siblings.some((other) => { const r = other.getBoundingClientRect(); return Math.abs(r.right - rect.left) <= 2 && overlapY(r, rect); });
          const hasRight = siblings.some((other) => { const r = other.getBoundingClientRect(); return Math.abs(r.left - rect.right) <= 2 && overlapY(r, rect); });
          const hasTop = siblings.some((other) => { const r = other.getBoundingClientRect(); return Math.abs(r.bottom - rect.top) <= 2 && overlapX(r, rect); });
          const hasBottom = siblings.some((other) => { const r = other.getBoundingClientRect(); return Math.abs(r.top - rect.bottom) <= 2 && overlapX(r, rect); });
          const atLeft = rect.left <= 1;
          const atRight = Math.abs(rect.right - window.innerWidth) <= 1;
          const atTop = rect.top <= 1;
          const atBottom = Math.abs(rect.bottom - window.innerHeight) <= 1;
          const radius = (internalA, internalB, edgeA, edgeB) =>
            !internalA && !internalB && edgeA && edgeB ? 'var(--plug-window-radius, 8px)' : '0px';
          el.style.setProperty('--plug-focus-tl', radius(hasTop, hasLeft, atTop, atLeft));
          el.style.setProperty('--plug-focus-tr', radius(hasTop, hasRight, atTop, atRight));
          el.style.setProperty('--plug-focus-br', radius(hasBottom, hasRight, atBottom, atRight));
          el.style.setProperty('--plug-focus-bl', radius(hasBottom, hasLeft, atBottom, atLeft));
        });
      };
      updateRadii();
      const observer = new ResizeObserver(updateRadii);
      observer.observe(el);
      const workspace = el.closest('.plug-workspace');
      if (workspace) observer.observe(workspace);
      window.addEventListener('resize', updateRadii);
      return () => {
        cancelAnimationFrame(frame);
        observer.disconnect();
        window.removeEventListener('resize', updateRadii);
      };
    });
    const startPaneDrag = (event) => {
      if (event.button !== 0) return;
      if (event.target && typeof event.target.closest === 'function' && event.target.closest('button, input, textarea, select')) return;
      event.preventDefault();
      focus();
      cancelDrag.current?.();
      const pointer = event.pointerId;
      const sourceId = node.id;
      const tabKey = tabEntry.tabKey;
      const titleText = String(title);
      const startX = event.clientX;
      const startY = event.clientY;
      let active = false;
      const last = { targetId: null, zone: null };
      const onMove = (ev) => {
        if (ev.pointerId !== pointer) return;
        if (!active && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
        if (!active) {
          active = true;
          document.body.classList.add('plug-pane-dragging');
        }
        const stack = typeof document.elementsFromPoint === 'function'
          ? document.elementsFromPoint(ev.clientX, ev.clientY)
          : [document.elementFromPoint(ev.clientX, ev.clientY)];
        let paneEl = null;
        for (const el of stack) {
          const candidate = el && typeof el.closest === 'function' ? el.closest('.plug-pane') : null;
          if (candidate) {
            paneEl = candidate;
            break;
          }
        }
        const workspaceEl = paneEl ? paneEl.closest('.plug-workspace') : null;
        const targetId = paneEl && workspaceEl && workspaceEl.dataset.plugTabKey === tabKey ? paneEl.dataset.plugPaneId || null : null;
        if (targetId && targetId !== sourceId) {
          const rect = paneEl.getBoundingClientRect();
          last.targetId = targetId;
          last.zone = computeDropZone(rect, ev.clientX, ev.clientY);
        } else {
          last.targetId = null;
          last.zone = null;
        }
        dragContext?.setDrag({
          sourceId,
          title: titleText,
          x: ev.clientX,
          y: ev.clientY,
          targetId: last.targetId,
          zone: last.zone,
        });
      };
      const finishDrag = () => {
        cancelDrag.current = null;
        window.removeEventListener('blur', finishDrag);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('keydown', onKey);
        document.body.classList.remove('plug-pane-dragging');
        dragContext?.setDrag(null);
      };
      const onKey = (ev) => {
        if (ev.key === 'Escape') {
          active = false;
          last.targetId = null;
          last.zone = null;
          finishDrag();
        }
      };
      const onCancel = (ev) => { if (ev.pointerId === pointer) finishDrag(); };
      const onUp = (ev) => {
        if (ev.pointerId !== pointer) return;
        const targetId = last.targetId;
        const zone = last.zone;
        finishDrag();
        if (active && targetId && zone && targetId !== sourceId) {
          api.movePane(tabKey, sourceId, targetId, zone);
          api.focusPane(spaceEntry.key, tabEntry.tab.id, sourceId, 'pointer');
        }
      };
      cancelDrag.current = finishDrag;
      window.addEventListener('blur', finishDrag);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('keydown', onKey);
    };
    const split = (direction) => {
      focus();
      void api.dispatchAction(`pane.split:${direction}`, { source: 'pointer' });
    };
    const close = () => {
      focus();
      void api.dispatchAction('pane.close');
    };
    const zoom = () => {
      focus();
      api.toggleZoom(spaceEntry.key, tabEntry.tab.id, node.id);
    };
    const modPane = !node.content.terminal && node.content.mod
      ? html`<div className="plug-empty-state"><strong>${node.content.mod}</strong><span>Mod pane</span></div>`
      : null;
    const controls = React.useContext(HelperPlacement);
    const temporary = isActive && controls?.temporary;
    if (temporary) return html`<div ref=${paneRef} className="plug-pane active" data-plug-pane-id=${node.id}
      data-plug-keys-local="" data-helper-temporary=${temporary.address}>
      <div className="plug-pane-header" style=${{cursor:'default'}}>
        <${ProgramIcon} program=${terminalProgram(temporary)} />
        <span className="plug-helper-label">${helperLabel(temporary)}</span>
        <span className="plug-pane-tools">
          <${Button} variant="small" data-helper-back=""
            title=${shortcutHint('Return to original terminal', 'terminal.dismiss_transient')} onClick=${controls.back}>Back<//>
        </span>
      </div>
      <div className="plug-pane-body">
        <${TerminalPane} address=${temporary.address} transient=${true} active=${true} autoFocus=${true} />
      </div>
    </div>`;
    const isDropTarget = !!(drag && drag.sourceId !== node.id && drag.targetId === node.id && drag.zone);
    return html`<div
      ref=${paneRef}
      className=${`plug-pane ${isActive ? 'active' : ''} ${drag && drag.sourceId === node.id ? 'dragging-source' : ''} ${isDropTarget ? 'drop-target' : ''}`}
      data-plug-pane-id=${node.id}
      onMouseDownCapture=${event => {
        if (event.button !== 2 || !event.target.closest('.plug-terminal-host')) return;
        const route = rightClicks.get(inputKey(world, terminal, node.id));
        if (!route) return;
        routedRightPress = true;
        if (route === 'pane' && !event.shiftKey && !event.ctrlKey && !event.altKey &&
            !event.metaKey && api.terminalMouseTracking(address)) {
          focus();
          return; // WTerm owns the entire gesture, including release outside the pane.
        }
        showMenu?.(event, 'pane', placement);
      }}
      onPointerDownCapture=${(event) => {
        if (event.button === 0 && !event.target.closest('.plug-pane-actions')) markAgentSeen(address);
      }}
      onFocusCapture=${(event) => {
        if (event.target.closest('.plug-terminal-wrap')) markAgentSeen(address);
      }}
      onKeyDownCapture=${(event) => {
        if (event.target.closest('.plug-terminal-wrap')) markAgentSeen(address);
      }}
      onMouseDown=${(event) => {
        if (event.button !== 0) return;
        const target = event.target instanceof Element ? event.target : null;
        if (target && target.closest('.plug-terminal-wrap')) {
          activate();
          return;
        }
        if (target && target.closest('.plug-pane-header')) return;
        if (target && target.closest('button, input, textarea, select')) return;
        focus();
      }}
    >
      <div
        className="plug-pane-header"
        data-plug-tooltip-anchor="near"
        title=${tooltip}
        onPointerDown=${startPaneDrag}
        onContextMenu=${(event) => showMenu?.(event, 'pane', placement)}
      >
        <${ProgramIcon} program=${program} />
        <span className="plug-pane-title">${terminal && !node.title ? html`<${LivePaneTitle} terminal=${terminal} />` : title}</span>
        <span className="plug-pane-context">
          <span className="plug-pane-cwd">${H.shortPath(cwd)}</span>
          ${address && world.connected && terminal && terminal.state !== 'finished'
            ? api.renderPluginPanels('pane.header', { ...placement, cwd: terminal.cwd }) : null}
        </span>
        <span className="plug-pane-tools">
          <${AgentStatus} tone=${tone} />
          ${terminal?.parent && terminal.state === 'live' && html`<${Button}
            variant="small" data-helper-park=${address} disabled=${controls.pending}
            title="Remove this pane and keep the helper running under its parent"
            onClick=${() => controls.park(terminal, spaceEntry, tabEntry, node)}>Send back<//>`}
          <span className="plug-pane-actions">
            <span className="plug-pane-buttons">
              <button type="button" className="plug-pane-btn" title=${shortcutHint('Split right', 'pane.split:right')} onClick=${(e) => { e.stopPropagation(); split('right'); }}>◫</button>
              <button type="button" className="plug-pane-btn" title=${shortcutHint('Split down', 'pane.split:down')} onClick=${(e) => { e.stopPropagation(); split('down'); }}>⬓</button>
              <button type="button" className="plug-pane-btn" title=${shortcutHint('Zoom pane', 'pane.zoom')} onClick=${(e) => { e.stopPropagation(); zoom(); }}>⤢</button>
              <button type="button" className="plug-pane-btn" title=${shortcutHint('Close pane', 'pane.close')} onClick=${(e) => { e.stopPropagation(); close(); }}>×</button>
            </span>
          </span>
        </span>
      </div>
      <div className="plug-pane-body">
        ${address
          ? html`<${TerminalPane} address=${address} active=${isActive} />`
          : modPane || html`<div className="plug-empty-state"><span>No terminal bound to this pane.</span></div>`}
        ${decorations.length ? html`<div className="plug-plugin-decoration" aria-hidden="true" inert>${decorations}</div>` : null}
      </div>
      <${FocusLayer} />
      ${isDropTarget
        ? html`<div className=${`plug-pane-drop-overlay ${drag.zone}`} aria-hidden="true">
            <div className="plug-pane-drop-zone">
              <span className="plug-pane-drop-label">${DROP_ZONE_LABELS[drag.zone] || 'Move here'}</span>
            </div>
          </div>`
        : null}
    </div>`;
  }

  function Splitter({ orientation, tabKeyValue, children, index }) {
    const view = api.useView();
    const aId = children[index].id;
    const bId = children[index + 1].id;
    const cancel = useRef(null);
    useEffect(() => () => cancel.current?.(), [tabKeyValue, orientation, aId, bId]);
    const weightOf = (child) => {
      const raw = view.weights[`${tabKeyValue}:${child.id}`] ?? child.size?.weight ?? 1;
      return Number.isFinite(raw) && raw > 0 ? raw : 1;
    };
    const wa = weightOf(children[index]);
    const total = wa + weightOf(children[index + 1]);
    const apply = value => api.setWeights(tabKeyValue, { [aId]: value, [bId]: total - value });
    const clamp = value => Math.max(total * .1, Math.min(total * .9, value));
    const vertical = orientation === 'row';
    const onPointerDown = event => {
      const bar = event.currentTarget;
      const size = vertical ? 'width' : 'height';
      const pixels = bar.previousElementSibling.getBoundingClientRect()[size] +
        bar.nextElementSibling.getBoundingClientRect()[size];
      if (pixels < 10) return;
      const host = bar.ownerDocument.defaultView;
      const coordinate = vertical ? 'clientX' : 'clientY';
      const start = event[coordinate];
      let next = wa;
      let applied = wa;
      let frame = null;
      const flush = () => {
        frame = null;
        if (applied === next || !bar.isConnected) return;
        applied = next;
        apply(next);
      };
      const clear = () => { if (frame !== null) host.cancelAnimationFrame(frame); };
      trackResize(event, cancel, {
        move(e) {
          next = clamp(wa + (e[coordinate] - start) / pixels * total);
          if (frame === null) frame = host.requestAnimationFrame(flush);
        },
        commit() { clear(); flush(); },
        cancel: clear,
      });
    };
    return html`<div className="plug-splitter" role="separator" tabIndex="0" aria-label="Resize panes"
      aria-orientation=${vertical ? 'vertical' : 'horizontal'} aria-valuenow=${Math.round(wa * 100 / total)}
      onKeyDown=${event => resizeKey(event, delta => apply(clamp(wa + delta * total * .05)))}
      onPointerDown=${onPointerDown} />`;
  }

  function SplitView({ node, machine, spaceEntry, tabEntry, activePaneId }) {
    const view = api.useView();
    if (node.type === 'block') {
      return html`<div className="plug-split-child" style=${{ flexGrow: 1 }}>
        <${Pane} node=${node} machine=${machine} spaceEntry=${spaceEntry} tabEntry=${tabEntry} activePaneId=${activePaneId} />
      </div>`;
    }
    const children = node.children || [];
    const weightOf = (child) => {
      const raw = view.weights[`${tabEntry.tabKey}:${child.id}`] ?? child.size?.weight ?? 1;
      return Number.isFinite(raw) && raw > 0 ? raw : 1;
    };
    const weights = children.map(weightOf);
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    const pieces = [];
    children.forEach((child, idx) => {
      const grow = totalWeight > 0 ? (weights[idx] ?? 1) / totalWeight : 1 / children.length;
      // Keep each DOM slot stationary. Moving a keyed scroll container resets
      // Chromium scrollTop without a mount callback to restore the reader.
      // The terminal manager preserves emulator identity by address.
      pieces.push(html`<div key=${idx} className="plug-split-child" style=${{ flexGrow: grow }}>
        <${SplitView} node=${child} machine=${machine} spaceEntry=${spaceEntry} tabEntry=${tabEntry} activePaneId=${activePaneId} />
      </div>`);
      if (idx < children.length - 1) {
        pieces.push(html`<${Splitter} key=${`split-${child.id}`} orientation=${node.type} tabKeyValue=${tabEntry.tabKey} children=${children} index=${idx} />`);
      }
    });
    return html`<div className=${`plug-split ${node.type}`}>${pieces}</div>`;
  }

  function Workspace({ active }) {
    const view = api.useView();
    const [drag, setDrag] = useState(null);
    const dragContext = useMemo(() => ({ drag, setDrag }), [drag]);
    const { spaceEntry, tabEntry, pane } = active;
    if (!spaceEntry || !tabEntry || !pane) return null;
    const effectiveRoot = applyLocalLayout(tabEntry.tab.root, tabEntry.tabKey, view);
    const panes = H.listPanes(effectiveRoot);
    const zoomedId = view.zoomed[tabEntry.tabKey];
    const zoomedPane = zoomedId ? panes.find((p) => p.id === zoomedId) : null;
    const activePaneId = pane.id;
    return html`<${DragContext.Provider} value=${dragContext}>
      <div className="plug-workspace" data-plug-tab-key=${tabEntry.tabKey}>
        <${api.TerminalBackgroundGroup}>
        ${zoomedPane
          ? html`<div className="plug-split-child" style=${{ flexGrow: 1 }}>
              <${Pane} node=${zoomedPane} machine=${spaceEntry.machine} spaceEntry=${spaceEntry} tabEntry=${tabEntry} activePaneId=${activePaneId} />
            </div>`
          : html`<${SplitView} node=${effectiveRoot} machine=${spaceEntry.machine} spaceEntry=${spaceEntry} tabEntry=${tabEntry} activePaneId=${activePaneId} />`}
        </${api.TerminalBackgroundGroup}>
        ${drag
          ? html`<div className="plug-drag-ghost" style=${{ left: `${drag.x}px`, top: `${drag.y}px` }}>${drag.title}</div>`
          : null}
      </div>
    </${DragContext.Provider}>`;
  }

  let agentView = null;
  const viewListeners = new Set();
  const subscribeView = listener => {
    viewListeners.add(listener);
    return () => viewListeners.delete(listener);
  };
  const clearView = () => replaceView(null);
  function replaceView(next, signal) {
    agentView?.signal?.removeEventListener('abort', clearView);
    agentView = next && { ...next, signal };
    signal?.addEventListener('abort', clearView, { once: true });
    for (const listener of viewListeners) listener();
  }
  function collectAgentRows(world, activity) {
    const rows = [];
    const seen = new Set();
    const terminals = new Map(world.terminals.map(t => [t.address, t]));
    for (const [workspace_order, entry] of H.listSpaces(world).entries()) {
      const spaceName = spaceTitle(entry.space);
      for (const [tab_order, tab] of H.listTabs(entry).entries()) {
        for (const [pane_order, pane] of H.listPanes(tab.tab.root).entries()) {
          const address = H.paneAddress(entry.machine, pane);
          if (!address || seen.has(address)) continue;
          seen.add(address);
          const terminal = terminals.get(address);
          const program = terminalProgram(terminal, activity.observations.get(address));
          if (!program?.agent || terminal.state === 'finished') continue;
          const tone = terminalTone(terminal, activity);
          const state = tone === 'error' ? 'blocked' : tone;
          const observed = activity.observations.get(address);
          const status = observed || ['idle', 'working', 'blocked', 'error', 'done'].includes(terminal.status?.state) ? state : 'unknown';
          rows.push({
            workspace_id: entry.space.id, tab_id: tab.tab.id, pane_id: pane.id,
            workspace_order, tab_order, pane_order,
            agent: terminal.status?.app?.replace?.(/^herdr:/, '') || observed?.harness || program.icon,
            observed: Boolean(observed),
            status, seen: status === 'idle', state_change_seq: terminal.status_ms,
            attention: { blocked: 4, done: 3, working: 2, idle: 1, unknown: 0 }[status],
            address,
            program,
            terminal,
            state, tone,
            activity: terminal.status_ms ?? terminal.created_ms ?? 0,
            pinned: Boolean(terminal.labels?.['herdr.pinned']),
            paneName: pane.title,
            ...agentLabels(terminal, address, pane.title, status),
            spaceKey: entry.key,
            spaceName,
            cwd: terminal.cwd || entry.space.folder,
            tabKey: tab.tabKey,
            machine: entry.machine,
            age: agentAge(terminal.status_ms ?? terminal.created_ms),
          });
        }
      }
    }
    rows.sort((a, b) => b.activity - a.activity || a.address.localeCompare(b.address));
    return rows;
  }

  const agentSortChoices = [['recent', 'Recent activity'], ['space', 'By Space']];

  function AgentSort({ grouping, onChange }) {
    const label = agentSortChoices.find(([value]) => value === grouping)?.[1] ?? 'Recent activity';
    return html`<${Dropdown} triggerClass="plug-mini-btn plug-agent-sort" label="Sort agents"
      title=${'Sort agents · ' + label} triggerLabel=${'Sort agents, ' + label}
      icon=${html`<${Icon} name="sort" size=${13} />`}>
      ${agentSortChoices.map(([value, title]) => html`<${MenuItem} key=${value} type="button"
        role="menuitemradio" tabIndex=${-1} aria-checked=${grouping === value} onClick=${() => onChange(value)}>
        ${title}
      <//>`)}
    <//>`;
  }

  function UpdateButton({ status }) {
    const { phase, availableVersion: version, progress } = status ?? {};
    if (!version || !['available', 'downloading', 'installing', 'error'].includes(phase)) return null;
    const busy = phase === 'downloading' || phase === 'installing';
    const label = phase === 'downloading' ? `Downloading Plug ${version} (${progress ?? 0}%)`
      : phase === 'installing' ? `Installing Plug ${version} and restarting`
      : phase === 'error' ? `Retry updating to Plug ${version} and restart`
      : `Update to Plug ${version} and restart`;
    return html`<${Button} icon variant="ghost" className="plug-icon-btn plug-app-update"
      title=${label} aria-label=${label} disabled=${busy}
      onClick=${() => void api.bridge.installAppUpdate()}>
      <${Icon} name=${busy ? 'spinner' : 'update'} size=${15} className=${busy ? 'plug-spin' : ''} />
    <//>`;
  }

  function spaceBadge({ label, tooltip, tone, onClick }) {
    const color = tone === 'done' ? 'var(--plug-done)' : tone === 'working' ? 'var(--plug-working)' : tone === 'warning' ? 'var(--plug-warning)' : undefined;
    const props = { className: 'plug-space-badge', title: tooltip, style: { '--badge-tone': color } };
    return onClick
      ? html`<button type="button" ...${props} onClick=${onClick}>${label}</button>`
      : html`<span ...${props}>${label}</span>`;
  }

  function stopRowEvent(event) { event.stopPropagation(); }

  function HelperRow({ helper, selected, open }) {
    const { terminal, state, guides, last } = helper;
    const label = helperLabel(terminal);
    const tone = terminal.status?.state === 'error' ? 'error' : state;
    const title = [label, terminal.address, terminal.machine || 'Local', tone].filter(Boolean).join(' / ');
    return html`<button type="button" data-helper=${terminal.address}
      className=${'plug-agent-row plug-helper' + (selected ? ' active' : '')}
      aria-label=${title} title=${title} onClick=${() => open(terminal)}>
      ${guides.map((line, i) => html`<span key=${i} className=${'plug-helper-guide' + (line ? ' line' : '')} />`)}
      <span className=${'plug-helper-guide elbow' + (last ? '' : ' line')} />
      <${ProgramIcon} program=${terminalProgram(terminal)} size=${14} />
      <span className="plug-helper-label">${label}</span>
      ${tone && html`<${AgentStatus} tone=${tone} />`}
    </button>`;
  }

  function Sidebar({ searchButton, collapsed, active, retained, appUpdate, onNewSpace, onRenameSpace, openHelper, shownHelper }) {
    const world = api.useWorld();
    const paletteOpen = api.useOverlay() === 'palette';
    const showMenu = React.useContext(PluginMenu);
    const activity = React.useContext(AgentActivity);
    const spaces = H.listSpaces(world);
    const unavailableKeys = new Set();
    for (const peer of retained.values()) {
      for (const entry of peer.spaces) {
        unavailableKeys.add(entry.key);
        if (!spaces.some(space => space.key === entry.key)) spaces.push(entry);
      }
    }
    const selectedKey = api.useView().activeSpace;
    const view = React.useSyncExternalStore(subscribeView, () => agentView);
    const panelsRef = useRef(null);
    const windowPress = useRef(null);
    const windowDrag = {
      onPointerDownCapture(event) {
        if (!event.isPrimary || event.button !== 0) return;
        windowPress.current = null;
        const button = event.target.closest('button');
        if (collapsed && button !== event.currentTarget.firstElementChild) return;
        // Capture on the button so a stationary release keeps its native click.
        (button || event.currentTarget).setPointerCapture(event.pointerId);
        windowPress.current = {
          id: event.pointerId, x: event.screenX, y: event.screenY,
          moved: false,
        };
      },
      onPointerMove(event) {
        const press = windowPress.current;
        if (press?.id !== event.pointerId || !(event.buttons & 1)) return;
        const dx = event.screenX - press.x;
        const dy = event.screenY - press.y;
        if (!press.moved && Math.hypot(dx, dy) < 5) return;
        api.bridge.windowDrag(dx, dy, !press.moved);
        press.moved = true;
      },
      onLostPointerCapture(event) {
        const press = windowPress.current;
        if (press?.id === event.pointerId) press.id = null;
      },
      onClickCapture(event) {
        if (event.detail && windowPress.current?.moved) {
          event.preventDefault();
          event.stopPropagation();
        }
        windowPress.current = null;
      },
    };
    const panelDrag = useRef(null);
    React.useLayoutEffect(() => () => panelDrag.current?.(), [collapsed]);
    usePanelScroll(panelsRef, !collapsed && world.connected && world.docs.length > 0);
    const spaceDrag = useRef(null);
    const suppressSpaceClick = useRef(false);
    const [spaceDrop, setSpaceDrop] = useState(null);
    const [spacesPercent, setSpacesPercent] = useState(() => {
      const saved = Number(readLocal('plug.sidebar.spacesPercent', 50));
      return Number.isFinite(saved) ? Math.max(10, Math.min(90, saved)) : 50;
    });
    const [foldedMachines, setFoldedMachines] = useSavedState('plug.sidebar.foldedMachines', []);
    const [collapsedSections, setCollapsedSections] = useSavedState('plug.agents.collapsed', { idle: true });
    const [folds, setFolds] = useSavedState('plug.agents.helperFolds', {});
    const defaultFolded = readLocal('plug.agents.helpers', 'shown') === 'folded';
    const [grouping, setGrouping] = useSavedState('plug.agents.grouping', 'recent');
    const [marks, setSpaceColors] = useSavedState('plug.spaces.colors', {});
    const spaceColors = marks.bySpace ?? marks;
    React.useLayoutEffect(() => {
      if (!world.connected || !world.docs.length) return;
      const next = assignSpaceColors(marks, spaces);
      if (next !== marks) setSpaceColors(next);
    }, [world.docs, world.connected, marks]);
    const pinWrites = useRef(new Map());
    const pinFocus = useRef(null);
    React.useLayoutEffect(() => {
      const pending = pinFocus.current;
      if (!pending || document.activeElement !== document.body) return;
      const button = [...(panelsRef.current?.querySelectorAll('[data-agent-pin]') || [])]
        .find((item) => item.dataset.agentPin === pending);
      button?.focus({ preventScroll: true });
      pinFocus.current = null;
    });

    function clearSpaceDrag() {
      spaceDrag.current = null;
      setSpaceDrop(null);
    }

    useEffect(() => {
      if (collapsed) return;
      const cancel = (event) => {
        if (!spaceDrag.current || (event.type === 'keydown' && event.key !== 'Escape')) return;
        if (event.type === 'keydown' && spaceDrag.current.started) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        clearSpaceDrag();
      };
      window.addEventListener('keydown', cancel, true);
      window.addEventListener('blur', cancel);
      window.addEventListener('pointermove', updateSpaceDrag);
      window.addEventListener('pointerup', endSpaceDrag);
      window.addEventListener('pointercancel', endSpaceDrag);
      return () => {
        window.removeEventListener('keydown', cancel, true);
        window.removeEventListener('blur', cancel);
        window.removeEventListener('pointermove', updateSpaceDrag);
        window.removeEventListener('pointerup', endSpaceDrag);
        window.removeEventListener('pointercancel', endSpaceDrag);
        clearSpaceDrag();
      };
    }, [collapsed]);

    function startSpaceDrag(event, machine) {
      suppressSpaceClick.current = false;
      if (!event.isPrimary || event.button !== 0 || event.pointerType === 'touch' || event.target.closest('button')) return;
      const row = event.target.closest('.plug-space');
      if (!row) return;
      spaceDrag.current = {
        row, list: event.currentTarget, machine, pointerId: event.pointerId, x: event.clientX, y: event.clientY, started: false,
      };
    }

    function spaceDropAt(drag, x, y) {
      if (document.elementFromPoint(x, y)?.closest('.plug-space-list') !== drag.list) return null;
      const rows = [...drag.list.children];
      const from = rows.indexOf(drag.row);
      if (from < 0) return null;
      const index = rows.findIndex((row) => {
        const rect = row.getBoundingClientRect();
        return y < rect.top + rect.height / 2;
      });
      const gap = index < 0 ? rows.length : index;
      if (gap === from || gap === from + 1) return null;
      const target = gap === rows.length ? rows[gap - 1] : rows[gap];
      return { key: target.dataset.spaceKey, targetId: target.dataset.spaceId, position: index < 0 ? 'after' : 'before' };
    }

    function updateSpaceDrag(event) {
      const drag = spaceDrag.current;
      if (drag?.pointerId !== event.pointerId) return;
      if (!drag.started && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
      drag.started = true;
      suppressSpaceClick.current = true;
      drag.last = [event.clientX, event.clientY];
      showSpaceDrop(spaceDropAt(drag, ...drag.last));
    }

    function showSpaceDrop(drop) {
      setSpaceDrop((previous) => previous?.key === drop?.key && previous?.position === drop?.position ? previous : drop);
    }

    function endSpaceDrag(event) {
      const drag = spaceDrag.current;
      if (drag?.pointerId !== event.pointerId) return;
      const drop = event.type === 'pointerup' && drag.started ? spaceDropAt(drag, event.clientX, event.clientY) : null;
      clearSpaceDrag();
      if (!drop) return;
      void api.action('space.move', {
        machine: drag.machine, spaceId: drag.row.dataset.spaceId, targetId: drop.targetId, position: drop.position,
      }).catch((error) => api.notify({ title: 'Could not reorder Spaces', body: String(error), tone: 'error' }));
    }

    if (collapsed) {
      return html`<div className="plug-sidebar-content">
        <div className="plug-rail" ...${windowDrag}>
          <${Button} icon variant="ghost" className="plug-icon-btn" title=${shortcutHint('Search or run', 'app.palette')} onClick=${() => api.openOverlay('palette')}><${Icon} name="search" size=${15} /><//>
          <${UpdateButton} status=${appUpdate} />
          ${searchButton}
          <${Button} icon variant="ghost" className="plug-icon-btn" title=${shortcutHint('Settings', 'app.settings')} onClick=${() => api.openOverlay('settings')}><${Icon} name="settings" size=${15} /><//>
        </div>
      </div>`;
    }
    const placedAgents = collectAgentRows(world, activity);
    const families = agentFamilies(world.terminals, placedAgents);
    const agentRows = view ? view.apply(families, active) : families;
    // Helpers change family urgency, never the number of placed agents.
    const countsBySpace = new Map();
    const workingBySpace = new Set();
    const countsByMachine = new Map();
    for (const row of placedAgents) {
      countsBySpace.set(row.spaceKey, (countsBySpace.get(row.spaceKey) || 0) + 1);
      countsByMachine.set(row.machine ?? null, (countsByMachine.get(row.machine ?? null) || 0) + 1);
      if (row.state === 'working') workingBySpace.add(row.spaceKey);
    }
    const selectedPeer = selectedKey?.includes('/') ? selectedKey.split('/')[0] : null;
    const machineList = [
      { name: null, label: 'This computer', icon: 'monitor', connected: true, state: 'connected' },
      ...world.machines.map((m) => ({
        name: m.name,
        label: m.name,
        icon: 'server',
        connected: !!m.connected,
        state: m.error || m.state || (m.connected ? 'connected' : 'offline'),
      })),
    ];
    if (selectedPeer && !machineList.some(m => m.name === selectedPeer)) {
      machineList.push({ name: selectedPeer, label: selectedPeer, icon: 'server', connected: false, state: 'unavailable' });
    }
    const toggleMachine = (name) => {
      const key = name ?? '__local__';
      const next = new Set(foldedMachines);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      setFoldedMachines([...next]);
    };
    const toggleSection = (id) => {
      const next = { ...collapsedSections, [id]: !collapsedSections[id] };
      setCollapsedSections(next);
    };
    const resizePanels = event => {
      const rect = panelsRef.current.getBoundingClientRect();
      const divider = event.currentTarget.offsetHeight;
      const available = rect.height - divider;
      if (available < 1) return;
      const min = Math.min(90, Math.max(10, 80 / available * 100));
      const max = Math.max(min, Math.min(90, (available - 120) / available * 100));
      let latest = spacesPercent;
      const update = value => {
        latest = Math.max(min, Math.min(max, value));
        setSpacesPercent(latest);
      };
      const commit = () => writeLocal('plug.sidebar.spacesPercent', Math.round(latest * 10) / 10);
      if (event.type === 'keydown') {
        resizeKey(event, delta => { update(spacesPercent + delta * 5); commit(); });
        return;
      }
      trackResize(event, panelDrag, {
        move: e => update((e.clientY - rect.top - divider / 2) / available * 100),
        commit, cancel: () => setSpacesPercent(spacesPercent),
      });
    };
    const unpinned = agentRows.filter((row) => !row.pinned);
    const sections = view?.sorted ? [{ id: 'sorted', items: agentRows }] : [
      { id: 'pinned', label: 'Pinned', items: agentRows.filter((row) => row.pinned) },
      ...(grouping === 'space'
        ? spaces.map((entry) => ({
          id: `space:${entry.key}`,
          label: spaces.some((other) => other.key !== entry.key && spaceTitle(other.space) === spaceTitle(entry.space))
            ? `${spaceTitle(entry.space)} · ${entry.machine || 'Local'}${entry.space.folder ? ` · ${entry.space.folder}` : ''}`
            : spaceTitle(entry.space),
          items: unpinned.filter((row) => row.spaceKey === entry.key),
        }))
        : [['blocked', 'Blocked'], ['done', 'Done'], ['working', 'Working'], ['idle', 'Idle']]
          .map(([id, label]) => ({ id, label, items: unpinned.filter((row) => row.group === id) }))),
    ];
    const togglePin = async (event, row) => {
      event.stopPropagation();
      if (event.currentTarget.matches(':focus-visible')) pinFocus.current = row.address;
      const previous = pinWrites.current.get(row.address);
      const pinned = !(previous?.pinned ?? row.pinned);
      const promise = (previous?.promise ?? Promise.resolve()).then(async () => {
        try {
          await api.action('terminal.pin', { address: row.address, pinned });
          const destination = pinned ? 'pinned' : grouping === 'space' ? `space:${row.spaceKey}` : row.group;
          setCollapsedSections((current) => current[destination] ? { ...current, [destination]: false } : current);
        } catch (error) {
          api.notify({ title: pinned ? 'Could not pin agent' : 'Could not unpin agent', body: String(error), tone: 'error' });
        }
      });
      pinWrites.current.set(row.address, { pinned, promise });
      await promise;
      if (pinWrites.current.get(row.address)?.promise === promise) pinWrites.current.delete(row.address);
    };
    return html`<div className="plug-sidebar-content">
      <div className="plug-sidebar-top" ...${windowDrag}>
        <div className="plug-search-bar">
          <button type="button" className="plug-search-trigger" aria-expanded=${paletteOpen} title=${shortcutHint('Search', 'app.palette')} onClick=${() => api.openOverlay('palette')}>
            <img className="plug-search-logo" src="./icon.png" alt="" draggable=${false} />
            <span>Search</span>
          </button>
          <${UpdateButton} status=${appUpdate} />
          ${searchButton}
          <${Button} icon variant="ghost" className="plug-icon-btn" title=${shortcutHint('Settings', 'app.settings')} onClick=${() => api.openOverlay('settings')}><${Icon} name="settings" size=${15} /><//>
        </div>
      </div>
      <div className="plug-sidebar-panels" ref=${panelsRef} style=${{ '--plug-spaces-share': spacesPercent }}>
      <div className="plug-sidebar-panel spaces" onScroll=${() => {
        const drag = spaceDrag.current;
        if (drag?.last) showSpaceDrop(spaceDropAt(drag, ...drag.last));
      }}>
        <div className="plug-panel-head">
          <span>Spaces</span>
          <button type="button" className="plug-mini-btn" title="New space" onClick=${() => onNewSpace(active.machine)}><${Icon} name="plus" size=${12} /></button>
        </div>
        ${machineList.map((machine) => {
          const foldKey = machine.name ?? '__local__';
          const folded = foldedMachines.includes(foldKey);
          const machineSpaces = spaces.filter((entry) => (entry.machine ?? null) === machine.name);
          const agentCount = countsByMachine.get(machine.name) || 0;
          return html`<div className="plug-machine" key=${foldKey}>
            <div
              className="plug-machine-head"
              aria-expanded=${!folded}
              role="button"
              tabIndex=${0}
              title=${machine.name ? `${machine.name} · ${machine.connected ? 'connected' : machine.state}` : 'This computer'}
              onClick=${() => toggleMachine(machine.name)}
              onKeyDown=${(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggleMachine(machine.name); } }}
            >
              <span className="plug-machine-main">
                <${Icon} name=${machine.icon} size=${13} />
                <span className="plug-machine-name">${machine.label}</span>
              </span>
              ${agentCount > 0 ? html`<span className="plug-machine-count">${agentCount}</span>` : null}
              <button
                type="button"
                className="plug-mini-btn"
                title=${machine.connected ? `New space on ${machine.label}` : `${machine.label} is ${machine.state}`}
                disabled=${!machine.connected}
                onClick=${(e) => { e.stopPropagation(); onNewSpace(machine.name); }}
              ><${Icon} name="plus" size=${11} /></button>
              <span className=${`plug-status-dot ${machine.connected ? 'done' : 'idle'}`} title=${machine.connected ? 'connected' : machine.state} />
              <span className="plug-machine-chevron"><${Icon} name=${folded ? 'chevron-right' : 'chevron-down'} size=${12} /></span>
            </div>
            ${folded ? null : machineSpaces.length === 0
              ? html`<div className="plug-agents-empty">${machine.connected ? 'No spaces yet.' : 'Not connected.'}</div>`
              : html`<div className="plug-space-list"
                onPointerDown=${(event) => startSpaceDrag(event, machine.name)}
                onClickCapture=${(event) => {
                  if (!suppressSpaceClick.current || !event.detail) return;
                  suppressSpaceClick.current = false;
                  event.stopPropagation();
                }}
              >${machineSpaces.map((entry) => {
                  const isActive = (active.spaceEntry?.key ?? selectedKey) === entry.key;
                  const unavailable = unavailableKeys.has(entry.key);
                  const agentCountForSpace = countsBySpace.get(entry.key) || 0;
                  const working = workingBySpace.has(entry.key);
                  return html`<div
                    key=${entry.key}
                    className=${`plug-space ${isActive ? 'active' : ''}`}
                    inert=${unavailable}
                    data-space-key=${entry.key}
                    data-space-id=${entry.space.id}
                    data-drop-position=${spaceDrop?.key === entry.key ? spaceDrop.position : undefined}
                    title=${entry.space.folder || entry.key}
                    tabIndex=${0}
                    onContextMenu=${(event) => showMenu?.(event, 'space', { entry, setSpaceColors, color: spaceColors[entry.key] })}
                    onKeyDown=${(event) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                        showMenu?.(event, 'space', { entry, setSpaceColors, color: spaceColors[entry.key] });
                      } else if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        api.selectSpace(entry.key);
                      }
                    }}
                    onClick=${() => api.selectSpace(entry.key)}
                    onDoubleClick=${() => onRenameSpace(entry)}
                  >
                    <span className=${`plug-space-mark ${working ? 'working' : ''}`} style=${{ background: `var(--plug-ansi-${spaceColors[entry.key] ?? SPACE_MARKS[0]})` }} />
                    <span className="plug-space-label">
                      <span className="plug-space-name">${spaceTitle(entry.space)}</span>
                      ${agentCountForSpace > 0 ? html`<span className="plug-space-count">${agentCountForSpace}</span>` : null}
                    </span>
                    <span className="plug-space-inline" onPointerDown=${stopRowEvent}
                      onClick=${stopRowEvent} onDoubleClick=${stopRowEvent} onContextMenu=${stopRowEvent}>
                      ${!unavailable && api.renderPluginPanels('space.inline', {
                        placementId: entry.key, spaceKey: entry.key, machine: entry.machine,
                        space: entry.space, spaceLabel: spaceTitle(entry.space), active: isActive, badge: spaceBadge,
                        terminals: world.connected && machine.connected ? H.listTabs(entry)
                          .flatMap(tab => H.listPanes(tab.tab.root))
                          .flatMap(pane => H.terminalForAddress(world, H.paneAddress(entry.machine, pane)) ?? []) : undefined,
                      })}
                    </span>
                  </div>`;
                })}</div>`}
          </div>`;
        })}
      </div>
      <div className="plug-sidebar-split" role="separator" aria-orientation="horizontal" title="Resize Spaces and Agents"
        aria-label="Resize Spaces and Agents" tabIndex="0" aria-valuenow=${Math.round(spacesPercent)}
        onKeyDown=${resizePanels} onPointerDown=${resizePanels} />
      <div className="plug-sidebar-panel agents">
        <div className="plug-panel-head">
          <span>Agents</span>
          ${api.renderPluginPanels('agents.header')}
          ${view ? html`<button type="button" className="plug-view-clear" onClick=${clearView}
            aria-label=${'Clear agent view: ' + (view.label || view.source)} title=${'Clear agent view: ' + (view.label || view.source)}>
            <span>${view.label || view.source}</span><${Icon} name="x" size=${12} /></button>`
            : html`<${AgentSort} grouping=${grouping} onChange=${setGrouping} />`}
          ${agentRows.length > 0 ? html`<span className="plug-panel-count">${agentRows.length}</span>` : null}
        </div>
        ${agentRows.length === 0
          ? html`<div className="plug-agents-empty">${view ? 'No matching agents.' : 'No active agents.'}</div>`
          : sections.filter((section) => section.items.length > 0).map((section) => {
              const closed = !view?.sorted && !!collapsedSections[section.id];
              return html`<div key=${section.id} className="plug-agent-section">
                ${view?.sorted ? null : html`<div
                  className=${`plug-agent-section-head ${section.id}`}
                  aria-expanded=${!closed}
                  role="button"
                  tabIndex=${0}
                  onClick=${() => toggleSection(section.id)}
                  onKeyDown=${(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleSection(section.id); } }}
                >
                  <span className="plug-agent-section-label">${section.label}</span>
                  <span className="plug-agent-section-count">${section.items.length}</span>
                  ${closed && section.id !== 'blocked' && section.items.some(row => row.group === 'blocked')
                    && html`<${AgentStatus} tone="blocked" />`}
                  <span className="plug-agent-section-chevron"><${Icon} name=${closed ? 'chevron-right' : 'chevron-down'} size=${13} /></span>
                </div>`}
                ${closed ? null : section.items.map((row) => {
                  const key = JSON.stringify([world.coreId, row.address, row.terminal.created_ms]);
                  const forced = row.urgency === 'blocked';
                  const folded = !forced && (folds[key] ?? defaultFolded);
                  const toggle = (event) => {
                    event.stopPropagation();
                    if (forced) return;
                    setFolds(previous => {
                      // Bound overrides for old terminal identities without discarding live choices on disconnect.
                      const entries = Object.entries(previous).filter(([id]) => id !== key).slice(-255);
                      return { ...Object.fromEntries(entries), [key]: !folded };
                    });
                  };
                  const hint = forced ? 'A helper needs you' : folded ? 'Show helpers' : 'Hide helpers';
                  return html`<div key=${key} className="plug-agent-family">
                    <div
                      className=${`plug-agent-row ${!shownHelper && active.address === row.address ? 'active' : ''}`}
                      title=${row.observed ? terminalTooltip(row) + '\nStatus estimated from the terminal screen' : terminalTooltip(row)}
                      onClick=${() => api.focusTerminalAddress(row.address)}
                    >
                      ${row.helpers.length && !forced
                        ? html`<button type="button" className="plug-helper-icon" title=${hint} aria-label=${hint} aria-expanded=${!folded} onClick=${toggle}>
                            <${ProgramIcon} program=${row.program} size=${15} />
                          </button>`
                        : html`<${ProgramIcon} program=${row.program} size=${15} />`}
                      <div className="plug-agent-content">
                        <button className="plug-agent-main plug-agent-primary" type="button">
                          <${AgentText} row=${row} />
                        </button>
                        <span className="plug-agent-age">
                          <span>${row.age || '—'}</span>
                          <button type="button" className="plug-agent-pin" data-agent-pin=${row.address}
                            aria-label=${row.pinned ? 'Unpin agent' : 'Pin agent'}
                            title=${row.pinned ? 'Unpin agent' : 'Pin agent'}
                            onClick=${(event) => void togglePin(event, row)}>
                            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" aria-hidden="true">
                              <path d="M6 2h4l-1 4 2 2v1H5V8l2-2-1-4Zm2 7v5" />
                              ${row.pinned ? html`<path d="m2 2 12 12" />` : null}
                            </svg>
                          </button>
                        </span>
                      </div>
                      ${row.helpers.length > 0 && html`<button type="button" title=${hint} disabled=${forced}
                        aria-label=${hint + ' (' + row.helpers.length + ')'} aria-expanded=${!folded}
                        className=${'plug-helper-fold ' + (folded ? row.urgency : '')} onClick=${toggle}>
                        <${Icon} name=${folded ? 'chevron-right' : 'chevron-down'} size=${11} />
                        ${folded ? row.helpers.length : null}
                      </button>`}
                      <span className=${`plug-agent-mark ${row.tone}`}>
                        <${AgentStatus} tone=${row.tone} stateLabel=${row.terminal.presentation?.stateLabels?.[row.status]} />
                        ${row.state === 'blocked' ? html`<span aria-hidden="true">${row.tone === 'error' ? 'Error' : 'Needs you'}</span>` : null}
                      </span>
                    </div>
                    ${!folded && row.helpers.map(helper => html`<${HelperRow} key=${helper.terminal.address}
                      helper=${helper} selected=${(shownHelper || active.address) === helper.terminal.address}
                      open=${openHelper} />`)}
                    </div>`;
                })}
              </div>`;
            })}
        ${api.renderPluginPanels('sidebar.extra')}
      </div>
      </div>
    </div>`;
  }

  function ContextMenuLevel({ anchor, items, label, closeAll, closeLevel, focusOnOpen, keepAnchor, onEnter }) {
    const popup = useRef(null);
    const hoverTimer = useRef(null);
    const [open, setOpen] = useState(null);
    const branch = items.find((item) => item.key === open?.key && !item.disabled && item.items?.length);
    const cancelHover = () => clearTimeout(hoverTimer.current);
    useEffect(() => cancelHover, []);
    React.useLayoutEffect(() => {
      const element = popup.current;
      const position = () => {
        element.style.maxHeight = '';
        const { width, height } = element.getBoundingClientRect();
        const margin = 4;
        let left = anchor.x;
        let top = anchor.y;
        if (anchor.button) {
          const row = anchor.button.getBoundingClientRect();
          const parent = anchor.button.parentElement.getBoundingClientRect();
          const rightSpace = window.innerWidth - parent.right - margin;
          const leftSpace = parent.left - margin;
          left = width <= rightSpace || rightSpace >= leftSpace ? parent.right : parent.left - width;
          top = row.top;
        }
        top = Math.max(margin, Math.min(top, window.innerHeight - height - margin));
        element.style.top = `${top}px`;
        element.style.left = `${Math.max(margin, Math.min(left, window.innerWidth - width - margin))}px`;
        element.style.maxHeight = `min(50vh, ${window.innerHeight - top - margin}px)`;
      };
      position();
      const observer = keepAnchor ? null : new ResizeObserver(position);
      observer?.observe(element);
      window.addEventListener('resize', position);
      return () => {
        observer?.disconnect();
        window.removeEventListener('resize', position);
      };
    }, [anchor, keepAnchor]);
    React.useLayoutEffect(() => {
      if (focusOnOpen) popup.current?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
    }, [focusOnOpen]);

    const openBranch = (item, button, focus) => {
      cancelHover();
      setOpen({ key: item.key, anchor: { button }, focus });
    };
    const closeBranch = () => {
      cancelHover();
      setOpen(null);
    };
    const keyDown = (event) => {
      if (menuKey(event, closeBranch)) return;
      if (event.key === 'Escape') (closeLevel || closeAll)();
      else if (event.key === 'ArrowLeft' && closeLevel) closeLevel();
      else if (event.key === 'ArrowRight') {
        const button = popup.current.ownerDocument.activeElement;
        const item = items.find((entry) => String(entry.key) === button?.dataset.menuKey);
        if (item?.items?.length) openBranch(item, button, true);
      } else if (event.key === 'Tab') {
        closeAll();
        return;
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };
    return html`<${React.Fragment}>
      <${Menu} className=${`plug-plugin-menu${items.every((item) => item.hue) ? ' swatches' : ''}`}
        ref=${popup} role="menu" aria-label=${label}
        onKeyDown=${keyDown} onScroll=${closeBranch} onPointerEnter=${onEnter}
        onContextMenu=${(event) => event.preventDefault()}>
        ${items.map((item) => {
          const nested = Boolean(item.items?.length);
          const expanded = branch?.key === item.key;
          return html`<${MenuItem} key=${item.key} data-menu-key=${item.key}
            className=${item.key === 'close' ? 'danger' : ''} type="button" tabIndex="-1"
            role=${item.hue ? 'menuitemradio' : 'menuitem'} aria-checked=${item.hue ? Boolean(item.checked) : undefined}
            aria-label=${item.hue ? item.title : undefined}
            disabled=${Boolean(item.disabled)} aria-haspopup=${nested ? 'menu' : undefined}
            aria-expanded=${nested ? expanded : undefined}
            onPointerEnter=${(event) => {
              cancelHover();
              if (expanded || event.pointerType === 'touch') return;
              const button = event.currentTarget;
              hoverTimer.current = setTimeout(() => {
                if (nested && !item.disabled) openBranch(item, button, false);
                else closeBranch();
              }, 150);
            }}
            onClick=${(event) => {
              if (nested) openBranch(item, event.currentTarget, true);
              else { closeAll(); void item.run?.(); }
            }}>
            ${item.hue
              ? html`<span className="plug-menu-swatch" aria-hidden="true" style=${{ background: `var(--plug-ansi-${item.hue})` }} />`
              : item.title}
            ${nested ? html`<span className="plug-menu-chevron" aria-hidden="true"><${Icon} name="chevron-right" size=${12} /></span>` : null}
          <//>`;
        })}
      <//>
      ${branch ? html`<${ContextMenuLevel} key=${branch.key} anchor=${open.anchor} items=${branch.items}
        label=${branch.title} focusOnOpen=${open.focus} closeAll=${closeAll} onEnter=${cancelHover}
        closeLevel=${() => { open.anchor.button.focus({ preventScroll: true }); closeBranch(); }} />` : null}
    </${React.Fragment}>`;
  }

  function Overflow({ label, icon, children }) {
    return html`<${Dropdown} triggerClass="plug-tab-add" className="plug-overflow"
      label=${label} icon=${icon}>${children}<//>`;
  }

  function WorkspaceTools({ views, selected, open, detached }) {
    const bar = useRef(null);
    const [budget, setBudget] = useState(0);
    React.useLayoutEffect(() => {
      const parent = bar.current.parentElement;
      const status = parent.querySelector('.plug-status-right');
      const measure = () => {
        const style = getComputedStyle(parent);
        const room = parent.clientWidth - parseFloat(style.paddingRight) - parseFloat(style.paddingLeft) - status.offsetWidth;
        setBudget(Math.max(0, Math.min(room - 190, room * .45)));
      };
      const observer = new ResizeObserver(measure);
      observer.observe(parent);
      observer.observe(status);
      measure();
      return () => observer.disconnect();
    }, []);
    // Reserve 108px plus the gap per tool and 34px for the overflow button.
    const count = views.length * 112 <= budget ? views.length : Math.max(0, Math.floor((budget - 34) / 112));
    const button = (view, inMenu = false) => html`<${inMenu ? MenuItem : Button} type="button"
      ...${inMenu ? { role:'menuitem', tabIndex:-1 } : { variant:'small' }}
      key=${JSON.stringify([view.pluginId, view.contributionId, view.itemId])}
      title=${view.detail ? view.title + ' · ' + view.detail : view.title} aria-pressed=${sameView(view, selected) || detached.some(entry => sameView(entry.view, view) && entry.launcher?.visible)}
      onClick=${() => open(view)}><span>${view.title}</span><//>`;
    return html`<div className="plug-tools" ref=${bar} data-has-selection=${views.slice(count).some(view => sameView(view, selected))}>
      ${views.slice(0, count).map(view => button(view))}
      ${count < views.length && html`<${Overflow} label="More tools" icon="•••">
        ${views.slice(count).map(view => button(view, true))}
      </${Overflow}>`}
    </div>`;
  }

  function RightDock({ view, active, expanded, expand, close, narrow, panelRef, hidden, setDetached }) {
    const [width, saveWidth] = useSavedState('plug.workspace.dockWidth', 520);
    const [preview, setPreview] = useState(null);
    const clamp = (value, parent) => Math.max(320, Math.min(value, parent.clientWidth - 260));
    const move = event => {
      const el = event.currentTarget;
      if (!el.hasPointerCapture(event.pointerId)) return;
      const parent = el.parentElement.parentElement;
      setPreview(clamp(Math.round(parent.getBoundingClientRect().right - event.clientX), parent));
    };
    const header = extra => html`<${PanelToolbar} className="plug-dock-bar">
      <strong title=${view.detail}>${view.title}</strong>
      ${extra}
      ${!narrow && html`<${PanelButton} action=${expanded ? 'restore' : 'expand'} aria-label="Toggle expanded tool" onClick=${() => expand(!expanded)} />`}
      <${PanelButton} action="close" aria-label="Close tool" onClick=${close} />
    <//>`;
    return html`<aside className=${'plug-dock' + (expanded ? ' expanded' : '')} aria-label=${view.title}
      inert=${hidden} style=${{ width: (preview ?? width) + 'px' }}>
      <div className="plug-dock-grip" role="separator" aria-orientation="vertical" aria-label="Resize tool" tabIndex="0"
        onPointerDown=${e => { if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove=${move} onPointerUp=${() => { if (preview != null) saveWidth(preview); setPreview(null); }}
        onLostPointerCapture=${() => setPreview(null)}
        onKeyDown=${e => resizeKey(e, delta => {
          const dock = e.currentTarget.parentElement;
          saveWidth(clamp(dock.offsetWidth - delta * 24, dock.parentElement));
        })} />
      ${!view.unframed && header(null)}
      <div className="plug-dock-body" ref=${panelRef} tabIndex="-1">${api.renderPluginPanels('workspace.right',
        { ...activePlacement(active), dock: { expanded, expand, close, header, setDetached, hidden } }, view)}</div>
    </aside>`;
  }

  function TabBar({ active, onRenameTab, selectedPlugin, revealTab, reconnecting }) {
    const world = api.useWorld();
    const activity = React.useContext(AgentActivity);
    const { spaceEntry, tabEntry } = active;
    const tabs = spaceEntry ? H.listTabs(spaceEntry) : [];
    const tabListRef = useRef(null);
    const [overflow, setOverflow] = useState(false);
    React.useLayoutEffect(() => {
      const el = tabListRef.current;
      const update = () => {
        // Compare the minimum strip width to the space excluding only the + button.
        // Reserving space for the overflow trigger itself would make it stick on resize.
        const room = el.parentElement.clientWidth - (spaceEntry ? 30 : 0);
        setOverflow(el.scrollWidth > room);
        el.querySelector('.plug-tab.active')?.scrollIntoView({ block:'nearest', inline:'nearest' });
      };
      const observer = new ResizeObserver(update);
      observer.observe(el);
      observer.observe(el.parentElement);
      Array.from(el.children).forEach(child => observer.observe(child));
      update();
      return () => observer.disconnect();
    }, [tabs.length, spaceEntry?.key, tabEntry?.tab.id, selectedPlugin?.contributionId]);
    const showMenu = React.useContext(PluginMenu);
    return html`<div className="plug-tab-strip" inert=${reconnecting}><div className="plug-tabs" role="tablist" ref=${tabListRef} onWheel=${e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY; }}>
      ${tabs.map((tab, idx) => {
        const isActive = !selectedPlugin && tab.tab.id === tabEntry?.tab.id;
        const panes = H.listPanes(tab.tab.root);
        const tone = aggregateTone(world, spaceEntry.machine, panes, activity);
        const programs = panes
          .map((pane) => {
            const address = H.paneAddress(spaceEntry.machine, pane);
            return terminalProgram(H.terminalForAddress(world, address), activity.observations.get(address));
          })
          .filter(Boolean);
        const program = programs.find((item) => item.reported) || programs.find((item) => item.agent) || programs[0];
        const contextMenu = (event) => showMenu?.(event, 'tab', {
          placementId: tab.tabKey, machine: spaceEntry.machine, spaceKey: spaceEntry.key,
          tabKey: tab.tabKey, tabId: tab.tab.id, active: isActive,
        });
        return html`<div
          key=${tab.tab.id}
          className=${`plug-tab ${isActive ? 'active' : ''}`}
          role="tab"
          aria-selected=${isActive}
          tabIndex=${isActive ? 0 : -1}
          title=${tabTitle(tab.tab, idx)}
          onClick=${() => { revealTab(); api.selectTab(spaceEntry.key, tab.tab.id); }}
          onContextMenu=${contextMenu}
          onDoubleClick=${() => onRenameTab(spaceEntry, tab.tab)}
          onKeyDown=${(e) => {
            if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
              contextMenu(e);
            } else if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              revealTab();
              api.selectTab(spaceEntry.key, tab.tab.id);
            }
          }}
        >
          <${ProgramIcon} program=${program} />
          <span className="plug-tab-name">${tabTitle(tab.tab, idx)}</span>
          <span className=${'plug-tab-status' + (tone === 'working' ? ' plug-tab-working' : '')}>
            <${AgentStatus} tone=${tone} />
          </span>
          <button
            type="button"
            className="plug-tab-close"
            aria-label="Close tab"
            title=${shortcutHint('Close tab', 'tab.close')}
            tabIndex=${-1}
            onClick=${(event) => {
              event.stopPropagation();
              void api.tabClose(spaceEntry.key, tab.tab.id).catch((error) => api.notify({
                title: 'Could not close tab', body: String(error), tone: 'error',
              }));
            }}
          >×</button>
        </div>`;
      })}
      </div>
      ${overflow && html`<${Overflow} label="All tabs" icon="⌄">
        ${tabs.map((tab, idx) => html`<${MenuItem} type="button" role="menuitemradio" tabIndex=${-1} key=${tab.tab.id}
          aria-checked=${tab.tab.id === tabEntry?.tab.id}
          onClick=${() => { revealTab(); api.selectTab(spaceEntry.key, tab.tab.id); }}>
          ${idx+1}. ${tabTitle(tab.tab,idx)}<//>`)}
      </${Overflow}>`}
      ${spaceEntry ? html`<button type="button" className="plug-tab-add" title=${shortcutHint('New tab', 'tab.new')} onClick=${() => void api.tabNew(spaceEntry.key, spaceEntry.machine)}>＋</button>` : null}
    </div>`;
  }

  function navigationItems(world, revealWorkspace) {
    const items = [];
    const terminals = new Map(world.terminals.map(t => [t.address, t]));
    const add = (kind, title, parents, words, run, target) => items.push({
      ...target,
      group: 'Go to ' + kind, title, sub: parents.join(' \u203a '), words,
      run: () => { revealWorkspace(); run(); },
    });
    for (const entry of H.listSpaces(world)) {
      const machine = entry.machine || 'This computer';
      const space = spaceTitle(entry.space);
      add('Space', space, [machine], entry.space.folder, () => api.selectSpace(entry.key));
      for (const { tab, index } of H.listTabs(entry)) {
        const name = tabTitle(tab, index);
        add('Tab', name, [machine, space], tab.id, () => api.selectTab(entry.key, tab.id));
        for (const pane of H.listPanes(tab.root)) {
          const address = H.paneAddress(entry.machine, pane);
          const terminal = terminals.get(address);
          const title = pane.title || paneTitle(terminal, address, pane.id);
          const label = terminal && agentLabels(terminal, address).label;
          const words = [terminal?.name, terminal?.cwd, label, address, pane.id].join(' ');
          add('Pane', title, [machine, space, name, address || pane.id], words,
            () => api.focusPane(entry.key, tab.id, pane.id),
            { key: JSON.stringify(['pane', entry.key, tab.id, pane.id]), terminal: pane.title ? null : terminal });
        }
      }
    }
    return items;
  }

  const CommandPalette = commandPalette(api);
  function PaletteModal({ state, settingsIndex, openSetting, revealWorkspace }) {
    const [query, setQuery] = useState('');
    const items = useMemo(() => {
      const layoutItems = [
        { group: 'Plug', title: 'Open settings', words: 'settings preferences', run: () => api.openOverlay('settings') },
        { group: 'Plug', title: 'Open key bindings', words: 'help keys shortcuts bindings', run: () => api.openOverlay('settings:keys') },
        { group: 'Plug', title: 'New space in folder', words: 'space directory folder', run: () => api.openOverlay('space-folder') },
      ];
      return [...layoutItems, ...api.getPaletteItems()];
    }, [state.mods.revision, state.settings.layout, state.settings.theme, state.pluginRevision, state.settings.disabledMods, state.settings.pluginSettings]);
    const destinations = useMemo(() => navigationItems(state.world, revealWorkspace), [state.world, revealWorkspace]);
    const filtered = useMemo(() => {
      if (!query.trim()) return items;
      const normalized = searchText(query);
      const settings = settingsIndex.map(entry => ({
        ...entry, group: 'Settings', sub: entry.page ? entry.sub : entry.sectionName + ' \u203a ' + entry.sub,
        run: () => openSetting(entry),
      }));
      return rankedMatches([...items, ...destinations, ...settings], normalized, query.trim());
    }, [items, destinations, settingsIndex, openSetting, query]);
    return html`<${CommandPalette} items=${filtered} query=${query} setQuery=${setQuery}
      placeholder="Search commands, settings, spaces, tabs and panes\u2026"
      renderTitle=${item => item.terminal ? html`<${LivePaneTitle} terminal=${item.terminal} />` : item.title} />`;
  }

  const sshExamples = [
    ['Hostname', 'my-server'],
    ['IP address', '192.168.1.50'],
    ['Username', 'alex@my-server'],
    ['Custom port', 'alex@my-server:2222'],
    ['SSH alias', 'work-laptop'],
  ];
  const jumpConfig = 'Host work-laptop\n    HostName 10.0.0.25\n    User alex\n    ProxyJump alex@gateway.example.com';

  function SshExamples() {
    return html`<div id="plug-ssh-examples" className="plug-ssh-examples" popover="auto" role="group"
      aria-label="SSH target examples" tabIndex="-1" data-plug-escape-local=""
      onToggle=${event => { if (event.newState === 'open') event.currentTarget.focus({ preventScroll:true }); }}>
      ${sshExamples.map(([label, text]) => html`<${React.Fragment} key=${label}>
        <span>${label}</span><code>${text}</code>
      </${React.Fragment}>`)}
      <p><strong>ProxyJump</strong> · To connect through a jump host, adapt this example in <code>~/.ssh/config</code>.
        Enter <code>work-laptop</code> as the SSH target.</p>
      <code className="plug-ssh-config">${jumpConfig}</code>
    </div>`;
  }

  function Machines({ world }) {
    const [suggestions, setSuggestions] = useState(null);
    const [scanError, setScanError] = useState('');
    const [scanning, setScanning] = useState(true);
    const [updates, setUpdates] = useState([]);
    const [revision, refresh] = useState(0);
    const [addFeedback, setAddFeedback] = useState(null);
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [edit, setEdit] = useState(null);
    const [name, setName] = useState('');
    const [target, setTarget] = useState('');
    const [session, setSession] = useState('');
    const [manualDraft, setManualDraft] = useState(null);
    function customize(alias) {
      if (!manualDraft) setManualDraft({ name, target, session });
      if (!manualDraft || alias !== target) {
        setTarget(alias);
        setName('');
        setSession('');
        setAddFeedback(null);
      }
      document.getElementById('plug-ssh-target')?.focus();
    }
    function resetForm() {
      setName(manualDraft?.name ?? '');
      setTarget(manualDraft?.target ?? '');
      setSession(manualDraft?.session ?? '');
      setManualDraft(null);
      setAddFeedback(null);
    }
    const targets = JSON.stringify(world.machines.map(m => [m.name, m.target, m.via]));
    const versions = JSON.stringify(world.machines.map(m => [m.name, m.version]));
    useEffect(() => {
      let active = true;
      // Keep the last scan mounted so unchanged hosts retain their rows and focus.
      setScanning(true);
      api.action('machine.suggestions').then(items => {
        if (!active) return;
        setSuggestions(items);
        setScanError('');
        setScanning(false);
      }, e => {
        if (!active) return;
        setScanError(e.message || 'Could not read SSH config.');
        setScanning(false);
      });
      return () => { active = false; };
    }, [targets, revision]);
    useEffect(() => {
      let active = true;
      api.action('machine.updates').then(items => {
        if (active) setUpdates(items);
      }, e => { if (active) setError(e.message); });
      return () => { active = false; };
    }, [versions, world.coreVersion, revision]);

    async function perform(label, action, addLocation = null) {
      setBusy(label);
      if (addLocation) setAddFeedback({ ...addLocation, connecting: true, text: label + '…' });
      setError('');
      setMessage('');
      try {
        const result = await action();
        if (addLocation) setAddFeedback(null);
        else setMessage(result);
        setEdit(null);
        refresh(n => n + 1);
      } catch (e) {
        const text = (e.message || String(e)).replace(/^Error invoking remote method 'plug:action': (?:Error: )?/, '');
        if (addLocation) setAddFeedback({ ...addLocation, connecting: false, text });
        else setError(text);
      } finally {
        setBusy('');
      }
    }
    function add(alias) {
      const ssh = alias || target.trim() || name.trim();
      if (!ssh) {
        setMessage('');
        return setAddFeedback({ section: 'manual', connecting: false, text: 'Enter an SSH target or host alias.' });
      }
      return perform('Connecting to ' + ssh, async () => {
        await api.addMachine(alias ? { name: alias, target: alias } : {
          name: name.trim() || undefined, target: ssh, session: session.trim() || undefined,
        });
        if (!alias) resetForm();
        return 'Added ' + ssh;
      }, alias ? { section: 'suggestion', alias } : { section: 'manual' });
    }
    const feedback = (entry) => entry ? html`<span className=${'plug-machine-feedback ' + (entry.connecting ? 'plug-hint' : 'plug-error-line')}
      role=${entry.connecting ? 'status' : 'alert'}>${entry.text}</span>` : null;
    const button = (label, click, style = '') => html`<${Button} variant="small" className=${style}
      disabled=${!!busy} onClick=${click}>${label}<//>`;
    const local = { name: 'This computer', connected: world.connected, version: world.coreVersion };
    return html`<div className="plug-settings-page plug-machines">
      <section><h3>Machines</h3>
      <div className="plug-machine-list">
        ${[local, ...world.machines].map(m => {
          const current = m === local;
          const state = m.connected ? 'Connected' : (m.state || 'Disconnected').replaceAll('_', ' ');
          const editing = !current && edit?.name === m.name;
          return html`<div key=${current ? 'local' : 'remote-' + m.name} className="plug-machine-row" data-machine-name=${current ? null : m.name} data-local=${current || undefined}>
            <span className=${'plug-status-dot ' + (m.connected ? 'done' : m.state === 'connecting' ? 'working' : 'error')} />
            <div className="plug-list-row-main">
              <div className="plug-list-row-title">${m.name}</div>
              <div className="plug-list-row-sub">${[m.host || m.target, state, m.version && 'hc ' + m.version, m.session].filter(Boolean).join(' · ')}</div>
              ${m.error && html`<div className="plug-error-line">${m.error}</div>`}
            </div>
            ${!current && !editing && html`<div className="plug-form-row">
              ${updates.includes(m.name) && button('Update', () => perform('Updating ' + m.name, async () => {
                const result = await api.action('machine.update', { name: m.name });
                if (result.verifiedAfterError) {
                  return m.name + ' is connected on hc ' + result.version + '. The installer reported an error, but the version was verified.';
                }
                return 'Updated ' + m.name + ' to hc ' + result.version;
              }), 'primary')}
              ${button('Rename', () => setEdit({ name: m.name, value: m.name }))}
              ${button('Remove', () => setEdit({ name: m.name, remove: true }))}
            </div>`}
            ${editing && html`<div className="plug-form-row" style=${{ width: '100%' }}>
              ${edit.remove ? html`<span className="plug-hint">Remove this machine? Its terminals keep running.</span>`
                : html`<${Field} aria-label="New machine name" value=${edit.value}
                    onInput=${e => setEdit({ ...edit, value: e.currentTarget.value })} />`}
              ${button(edit.remove ? 'Confirm removal' : 'Save', () => perform(edit.remove ? 'Removing' : 'Renaming', async () => {
                if (edit.remove) await api.removeMachine(m.name);
                else await api.action('machine.rename', { name: m.name, newName: edit.value });
                return edit.remove ? 'Removed ' + m.name : 'Renamed ' + m.name + ' to ' + edit.value.trim();
              }), edit.remove ? 'danger' : 'primary')}
              ${button('Cancel', () => setEdit(null))}
            </div>`}
          </div>`;
        })}
      </div>
      ${updates.length > 0 && html`<div className="plug-hint">Update installs hc ${world.coreVersion} on the remote machine. Terminals keep running.</div>`}
      ${error && html`<div role="alert" className="plug-error-line">${error}</div>`}
      ${!addFeedback?.connecting && (busy || message) && html`<div role="status" className="plug-hint">${busy ? busy + '…' : message}</div>`}
      </section><section id="plug-ssh-config"><h3>From SSH config
        <${Button} variant="small" className="plug-refresh" disabled=${!!busy}
          aria-busy=${scanning} aria-disabled=${scanning || !!busy}
          onClick=${() => { if (!scanning) refresh(n => n + 1); }}>Refresh<//>
      </h3>
      ${scanError && html`<div role="alert" className="plug-error-line">${scanError}</div>`}
      ${suggestions?.length ? html`<div className="plug-machine-list">
          ${suggestions.map(s => html`<div key=${s.alias} className="plug-machine-row plug-ssh-suggestion">
            <div className="plug-list-row-main">
              <div className="plug-list-row-title">${s.alias}</div>
              <div className="plug-list-row-sub">${s.address}</div>
            </div>
            <div>${addFeedback?.section === 'suggestion' && addFeedback.alias === s.alias ? feedback(addFeedback) : null}</div>
            <div className="plug-settings-actions">
              <${Button} variant="small" disabled=${!!busy || !!scanError}
                aria-disabled=${scanning || !!busy || !!scanError} onClick=${() => { if (!scanning) add(s.alias); }}>Add<//>
              <${Button} variant="small" disabled=${!!busy || scanning || !!scanError}
                onClick=${() => customize(s.alias)}>Customize<//>
            </div>
          </div>`)}
        </div>` : !scanError && html`<div className="plug-hint">${suggestions ? 'No new hosts in ~/.ssh/config.' : 'Reading SSH config…'}</div>`}
      </section><section id="plug-add-machine"><h3>${manualDraft ? 'Customize SSH host' : 'Add manually'}</h3>
      <div className="plug-appearance-group plug-settings-pad">
      <div className="plug-field">
        <div className="plug-ssh-heading">
          <label className="plug-label" htmlFor="plug-ssh-target">SSH target</label>
          <${Button} icon variant="ghost" className="plug-icon-btn" aria-label="SSH target examples" popoverTarget="plug-ssh-examples">
            <${Icon} name="info" size=${15} />
          <//>
          <${SshExamples} />
        </div>
        <${Field} id="plug-ssh-target" placeholder="user@host:port or SSH alias"
          readOnly=${!!manualDraft} disabled=${!!busy} value=${target} onInput=${e => setTarget(e.currentTarget.value)} />
      </div>
      <div className="plug-form-grid">
        <label className="plug-field">
          <span className="plug-label">Machine name <span className="plug-hint">(optional)</span></span>
          <${Field} placeholder="Target host" disabled=${!!busy} value=${name} onInput=${e => setName(e.currentTarget.value)} />
        </label>
        <div className="plug-field">
          <label className="plug-label" htmlFor="plug-remote-session">Remote session <span className="plug-hint">(optional)</span></label>
          <${Field} id="plug-remote-session" placeholder="Default" aria-describedby="plug-session-hint" disabled=${!!busy}
            value=${session} onInput=${e => setSession(e.currentTarget.value)} />
          <span id="plug-session-hint" className="plug-hint">Leave blank to use the machine's default session. Enter a different name to connect to a separate herdr-core session with its own Spaces and terminals.</span>
        </div>
      </div>
      <div className="plug-settings-actions">
        ${addFeedback?.section === 'manual' ? feedback(addFeedback) : null}
        ${manualDraft && button('Cancel', resetForm)}
        ${button('Add machine', () => add(), 'primary')}
      </div>
      </div></section>
    </div>`;
  }

  const keyScopes = ['global', 'terminal'];
  const scopeName = scope => scope === 'terminal' ? 'Terminal' : 'Global';

  function shortcutActions(state) {
    const commands = new Map();
    const add = (id, group, name = actionLabel(id)) => commands.set(id, { id, group, name, bindings: [] });
    const list = (group, ids) => ids.forEach(id => add(id, group));
    list('Application', ['app.palette','app.settings','app.help','sidebar.toggle','app.zoom_in','app.zoom_out','app.zoom_reset']);
    list('Panes', ['pane.split:right','pane.split:down','pane.close','pane.zoom',
      ...['go','swap'].flatMap(op => ['left','right','up','down'].map(dir => 'pane.' + op + ':' + dir))]);
    list('Terminal', Object.keys(ACTION_LABELS).filter(id => id.startsWith('terminal.')));
    for (const [type, group] of [['tab','Tabs'],['space','Spaces']]) {
      list(group, ['new','close','next','prev', ...Array.from({length:9}, (_,i) => 'select:' + (i+1))].map(op => type + '.' + op));
    }
    for (const layout of api.getEnabledLayouts()) add('layout.switch:' + layout.id, 'Appearance', 'Layout · ' + layout.title);
    for (const theme of api.getEnabledThemes()) add('theme.select:' + theme.id, 'Appearance', 'Theme · ' + theme.title);
    list('Plugins', ['mod.reload','mod.open']);
    const plugins = api.getPluginCommands();
    for (const command of plugins) {
      const id = command.action;
      const owner = state.mods.plugins.find(p => p.id === command.pluginId)?.title || command.pluginId;
      add(id, 'Plugins', owner + ' · ' + command.title);
    }
    for (const scope of keyScopes) {
      for (const [chord, action] of Object.entries(state.keys[scope] || {})) {
        if (!commands.has(action)) add(action, 'Other bindings');
        commands.get(action).bindings.push({ scope, chord });
      }
    }
    return commands;
  }

  function shortcutOverrides(keys, defaults) {
    const overrides = { ...keys };
    for (const scope of keyScopes) {
      const changes = {};
      for (const chord of new Set([...Object.keys(defaults[scope]), ...Object.keys(keys[scope])])) {
        if (keys[scope][chord] !== defaults[scope][chord]) changes[chord] = keys[scope][chord] ?? '';
      }
      overrides[scope] = changes;
    }
    return overrides;
  }

  function KeyBindings({ state, filter, setFilter }) {
    const [defaults, setDefaults] = useState(null);
    const [edit, setEdit] = useState(null);
    const [category, setCategory] = useState('All actions');
    const [reset, setReset] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const recorder = useRef(null);
    const { keys } = state;
    useEffect(() => {
      api.bridge.getKeys(true).then(setDefaults, e => setError(e.message));
    }, []);
    useEffect(() => { setEdit(null); setReset(false); setError(''); }, [category, filter]);
    useEffect(() => {
      if (!edit || !recorder.current) return;
      recorder.current.focus({ preventScroll: true });
      recorder.current.closest('.plug-key-edit').scrollIntoView({ block:'nearest' });
    }, [edit?.id, edit?.original, edit?.chord]);
    const commands = shortcutActions(state);
    const all = [...commands.values()];
    const groups = [...new Set(all.map(item => item.group))];
    const normalize = text => text.toLowerCase().replace(/[+\s]/g,'');
    const search = normalize(filter);
    const visible = all.filter(item => {
      if (category === 'Unassigned' ? item.bindings.length : category !== 'All actions' && item.group !== category) return false;
      return [item.name,item.group, ...item.bindings.flatMap(b => [b.chord,formatChord(b.chord),scopeName(b.scope)])]
        .some(text => normalize(text).includes(search));
    });
    const begin = (item, original) => {
      setError('');
      setReset(false);
      setEdit({ id:item.id, original, chord:'', scope:original?.scope || (item.group === 'Terminal' ? 'terminal' : 'global') });
    };
    const save = async next => {
      setBusy(true);
      setError('');
      try {
        await api.setKeys(shortcutOverrides(next, defaults));
        setEdit(null);
        setReset(false);
      } catch (e) { setError(e.message || String(e)); }
      finally { setBusy(false); }
    };
    const change = remove => {
      const next = { ...keys, global:{...keys.global}, terminal:{...keys.terminal} };
      if (edit.original) delete next[edit.original.scope][edit.original.chord];
      if (!remove) next[edit.scope][edit.chord] = edit.id;
      return save(next);
    };
    const record = event => {
      if (event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat || busy) return;
      if (event.key === 'Escape' && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) { setEdit(null); return; }
      const chord = api.chordFromEvent(event.nativeEvent);
      if (!chord) return;
      setError('');
      setEdit({ ...edit, chord });
    };
    const editor = item => {
      const { chord, scope, original } = edit;
      const other = scope === 'global' ? 'terminal' : 'global';
      const conflict = keys[scope][chord];
      const shadow = keys[other][chord];
      const duplicate = conflict === item.id;
      const name = action => commands.get(action)?.name || actionLabel(action);
      return html`<div className="plug-key-edit">
        <div className="plug-key-inputs">
          <button type="button" ref=${recorder} data-plug-record-shortcut="" className="plug-record"
            onKeyDown=${record} aria-label=${'Record shortcut for ' + item.name}>${chord ? formatChord(chord) : 'Press a shortcut…'}</button>
          <${Select} aria-label="Shortcut scope" value=${scope} onChange=${e => setEdit({...edit,scope:e.currentTarget.value})}>
            <option value="global">Global</option><option value="terminal">Terminal only</option>
          <//>
        </div>
        <div className="plug-hint" role="status">
          ${duplicate ? 'This shortcut is already assigned here.' : conflict
            ? 'Reassigning removes this shortcut from “' + name(conflict) + '”.'
            : 'Press Esc to cancel. Terminal shortcuts take priority while typing in a pane.'}
          ${shadow && ' Also bound to “' + name(shadow) + '” in ' + scopeName(other) + '.'}
        </div>
        ${chord && !chord.includes('-') && chord.length === 1 && html`<span className="plug-hint">This key will no longer type its character in the terminal.</span>`}
        ${error && html`<div className="plug-error-line">${error}</div>`}
        <div className="plug-settings-actions">
          ${original && html`<${Button} variant="danger" disabled=${busy} onClick=${()=>change(true)}>Remove<//>`}
          <${Button} disabled=${busy} onClick=${()=>setEdit({...edit,chord:'esc'})}>Use Esc<//>
          <${Button} disabled=${busy} onClick=${()=>setEdit(null)}>Cancel<//>
          <${Button} variant="primary" disabled=${busy || !chord || duplicate} onClick=${()=>change(false)}>
            ${conflict && !duplicate ? 'Reassign' : 'Save'}
          <//>
        </div>
      </div>`;
    };
    return html`<div className="plug-settings-page plug-shortcuts">
      <div className="plug-key-tools">
        <${Field} aria-label="Filter shortcuts" placeholder="Filter actions or shortcuts"
          value=${filter} onInput=${e=>setFilter(e.currentTarget.value)} />
        <${Select} aria-label="Filter actions" value=${category} onChange=${e=>setCategory(e.currentTarget.value)}>
          ${['All actions','Unassigned',...groups].map(group=>html`<option key=${group} value=${group}>${group}</option>`)}
        <//>
        <${Button} disabled=${!defaults || busy}
          onClick=${()=>{ setEdit(null); setReset(true); }}>Restore defaults<//>
      </div>
      <div className="plug-hint">Click a shortcut to change or remove it. Use + to add another.</div>
      ${reset && html`<div className="plug-appearance-group plug-settings-pad">
        <span>Replace all Global and Terminal shortcuts with the bundled defaults?</span>
        <div className="plug-settings-actions">
          <${Button} disabled=${busy} onClick=${()=>setReset(false)}>Cancel<//>
          <${Button} variant="primary" disabled=${busy} onClick=${()=>save({...keys,global:defaults.global,terminal:defaults.terminal})}>Reset all<//>
        </div>
      </div>`}
      ${error && !edit && html`<div className="plug-error-line">${error}</div>`}
      ${!visible.length && html`<div className="plug-hint">No actions match this filter.</div>`}
      ${groups.map(group=>{
        const rows = visible.filter(item => item.group === group);
        if (!rows.length) return null;
        return html`<section key=${group}><h3>${group}</h3><div className="plug-appearance-group">
          ${rows.map(item=>html`<div key=${item.id} className="plug-key-entry" data-action=${item.id}>
            <div className="plug-key-row">
              <span>${item.name}</span>
              <div className="plug-key-chords">
                ${item.bindings.map(b=>html`<button type="button" key=${b.scope+b.chord} className="plug-key-cap"
                  title=${scopeName(b.scope)+' · Edit or remove'} disabled=${busy || !defaults}
                  onClick=${()=>begin(item,b)}>
                  ${b.scope === 'terminal' && html`<span aria-label="Terminal only">›_</span>`}${formatChord(b.chord)}
                </button>`)}
                <button type="button" className="plug-key-add" aria-label=${'Add shortcut for '+item.name}
                  title="Add shortcut" disabled=${busy || !defaults} onClick=${()=>begin(item,null)}>${item.bindings.length ? '+' : 'Assign'}</button>
              </div>
            </div>
            ${edit?.id === item.id && editor(item)}
          </div>`)}
        </div></section>`;
      })}
    </div>`;
  }


  const fontSizePx = value => Math.min(32, Math.max(8, Math.round(Number(value) || 14)));
  const fontStack = name => JSON.stringify(name) + ', monospace';

  async function terminalFonts() {
    let families;
    try {
      families = (await window.queryLocalFonts()).map(face => face.family);
    } catch {
      // Some systems restrict local font enumeration. Probe common terminal fonts.
      families = ['Cascadia Mono','Cascadia Code','Consolas','Courier New','Lucida Console',
        'Menlo','Monaco','DejaVu Sans Mono','Liberation Mono','Ubuntu Mono','Fira Code',
        'JetBrains Mono','Source Code Pro','Hack','IBM Plex Mono'];
    }
    const ctx = document.createElement('canvas').getContext('2d');
    // A missing family falls through to a proportional font and fails this test.
    return [...new Set(families)].filter(name => {
      ctx.font = '32px ' + JSON.stringify(name) + ', sans-serif';
      const width = char => ctx.measureText(char).width;
      return ['i','0',' '].every(char => width(char) === width('W'));
    }).sort((a,b) => a.localeCompare(b));
  }

  function FontPicker({ value, onChange, defaults }) {
    const [fonts, setFonts] = useState(null);
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const [index, setIndex] = useState(0);
    const trigger = useRef(null);
    const input = useRef(null);
    const list = useRef(null);
    useEffect(() => { terminalFonts().then(setFonts); }, []);
    useEffect(() => { if (open) input.current?.focus(); }, [open]);
    useEffect(() => {
      list.current?.children[index]?.scrollIntoView({ block:'nearest' });
    }, [index, open, search]);
    const selected = value.split(',')[0].trim().replace(/^['"]|['"]$/g,'');
    const bundledFont = defaults?.terminalFontFamily.split(',').map(part=>part.trim().replace(/^['"]|['"]$/g,''))
      .find(name=>fonts?.includes(name));
    const defaultLabel = bundledFont ? 'Default (' + bundledFont + ')' : 'Default';
    const label = value === defaults?.terminalFontFamily ? defaultLabel :
      value === 'monospace' ? 'System monospace' : selected;
    const close = () => { setOpen(false); trigger.current?.focus(); };
    const picker = searchPicker({
      items: [
        { name:defaultLabel, stack:defaults?.terminalFontFamily },
        { name:'System monospace', stack:'monospace' },
        ...(fonts || []).map(name => ({ name, stack:fontStack(name) })),
      ].filter(item => item.stack),
      query:search, text:item => item.name === defaultLabel ? 'default' : item.name,
      index, move:setIndex, wrap:false, close,
      choose(item) { if (item) { onChange(item.stack); close(); } },
    });
    const options = picker.matches;
    return html`<div className="plug-field plug-font-picker"
      onBlur=${e=>{ if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <span className="plug-label">Font</span>
      <button type="button" ref=${trigger} className="plug-select plug-font-trigger" aria-label=${'Font, '+label}
        aria-expanded=${open} onClick=${()=>{ setSearch(''); setIndex(0); setOpen(!open); }}>
        <span>${label}</span><span aria-hidden="true">⌄</span>
      </button>
      ${open && html`<div className="plug-font-menu">
        <${Field} ref=${input} role="combobox" aria-expanded="true" aria-controls="plug-font-list"
          aria-activedescendant=${options.length ? 'plug-font-'+index : undefined} aria-label="Search fonts"
          data-plug-escape-local="" placeholder="Search monospace fonts" value=${search} onKeyDown=${picker.onKeyDown}
          onInput=${e=>{ setSearch(e.currentTarget.value); setIndex(0); }} />
        <div ref=${list} id="plug-font-list" role="listbox" aria-label="Terminal fonts">
          ${options.map((item,i)=>html`<div key=${item.name} ...${picker.option(i)} id=${'plug-font-'+i}
            aria-selected=${item.stack===value} className=${i===index ? 'active' : ''}>
            <span style=${{fontFamily:item.stack}}>${item.name}</span>${item.stack===value ? '✓' : ''}
          </div>`)}
        </div>
        ${!options.length && html`<span className="plug-hint">${fonts ? 'No matching fonts' : 'Finding fonts…'}</span>`}
      </div>`}
    </div>`;
  }

  const searchText = text => text.toLowerCase().normalize('NFKD')
    .replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  function rankedMatches(entries, query, raw = query) {
    const terms = query.split(' ');
    const compact = query.replaceAll(' ', '');
    const page = query && entries.find(entry => entry.page && searchText(entry.title).replaceAll(' ','') === compact);
    const rank = entry => {
      if (!query) return [entry.title, entry.words, entry.sub].some(text => text?.includes(raw)) ? 1 : Infinity;
      if (page && entry.section) return entry === page ? 0 : entry.section === page.section ? 1 : Infinity;
      const title = searchText(entry.title);
      if (title.replaceAll(' ', '') === compact) return 1;
      if (title.startsWith(query)) return 2;
      if (terms.every(term => title.includes(term))) return 3;
      const description = searchText(entry.title + ' ' + (entry.sub || ''));
      if (terms.every(term => description.includes(term))) return 4;
      const all = description + ' ' + searchText([entry.keywords, entry.sectionName, entry.words, entry.group].join(' '));
      if (terms.every(term => all.includes(term))) return 5;
      return Infinity;
    };
    return entries.map(entry => ({ entry, score:rank(entry) }))
      .filter(result => Number.isFinite(result.score))
      .sort((a,b) => a.score-b.score)
      .map(result => result.entry);
  }

  function PluginInfoDialog({ plugin, views, dismiss }) {
    const dialog = useRef(null);
    React.useLayoutEffect(() => {
      dialog.current.showModal();
    }, []);
    return html`<${Dialog} ref=${dialog} className="plug-modal plug-plugin-info" data-plug-escape-local
      aria-label=${'About ' + plugin.title} onClose=${dismiss}
      onClick=${event => { if (event.target === event.currentTarget) dialog.current.close(); }}>
      <div className="plug-modal-head">
        <span className="plug-modal-title">${plugin.title}</span>
        <button type="button" className="plug-modal-close" aria-label="Close plugin information"
          onClick=${() => dialog.current.close()}>×</button>
      </div>
      <div className="plug-modal-body">
        ${(plugin.description || (views.length ? '' : 'This plugin does not provide a description.'))
          .split(/\n+/).filter(Boolean).map((paragraph, index) => html`<p key=${index}>${paragraph}</p>`)}
        ${views.map(view => api.renderPluginPanels('plugin.info', { dismiss: () => api.openOverlay(null) }, view))}
      </div>
    <//>`;
  }

  function UpdatesPage({ status }) {
    const labels = {
      unavailable: 'Automatic updates are available for installed Windows copies of Plug.',
      idle: 'Plug checks for updates automatically.',
      checking: 'Checking for updates…',
      current: 'Plug is up to date.',
      downloading: `Downloading Plug ${status?.availableVersion ?? ''}… ${status?.progress ?? 0}%`,
      available: `Plug ${status?.availableVersion ?? ''} is available. Use the update button beside Search to install and restart.`,
      installing: `Installing Plug ${status?.availableVersion ?? ''} and restarting.`,
      error: 'Could not complete the update. Try again.',
    };
    const phase = status?.phase ?? 'unavailable';
    return html`<div className="plug-settings-page">
      <section>
        <h3>Updates</h3>
        <div className="plug-appearance-row">
          <label>Installed version</label>
          <span>${status?.currentVersion ?? 'Unavailable'}</span>
        </div>
        <div className="plug-appearance-row">
          <span role="status">${labels[phase]}</span>
          ${phase !== 'unavailable' && phase !== 'installing' ? html`<${Button}
            disabled=${phase === 'checking' || phase === 'downloading'}
            onClick=${() => void api.bridge.checkAppUpdate()}>Check for updates<//>` : null}
        </div>
      </section>
    </div>`;
  }

  const wallpapers = [
    ['orbital-dawn', 'Orbital Dawn'],
    ['star-forge', 'Star Forge'],
    ['emerald-veil', 'Emerald Veil'],
    ['cedar-mist', 'Cedar Mist'],
    ['low-tide', 'Low Tide'],
    ['after-hours', 'After Hours'],
    ['outpost', 'Outpost'],
    ['indigo-current', 'Indigo Current'],
    ['golden-hour', 'Golden Hour'],
    ['abyss', 'Abyss'],
  ].map(([id, name]) => ({ name, path:'bundled:' + id + '.jpg',
    thumbnail:{ kind:'image', path:'bundled:thumbs/' + id + '.jpg', fit:'cover', opacity:1 } }));

  // Shared placements use their own fit value. Other fits apply within each pane.
  function placementFor(art) {
    return art?.kind === 'image' && (art.fit === 'app' || art.fit === 'span') ? art.fit : 'each';
  }

  function BackgroundPreview({ value, previous, imageReady, previewFont }) {
    // Only the first copy validates the file. A failed replacement leaves the old art visible.
    const layers = (art, ready) => {
      if (!art || art.kind === 'plain') return null;
      const placement = placementFor(art);
      const each = placement === 'each';
      return html`<${React.Fragment} key=${ready ? 'current' : 'previous'}>
        <div className=${'plug-preview-art ' + (each ? 'left' : placement)}>
          <${api.TerminalBackdrop} value=${art} onImageReady=${ready} />
        </div>
        ${each && html`<div className="plug-preview-art right"><${api.TerminalBackdrop} value=${art} /></div>`}
      <//>`;
    };
    return html`<div className="plug-background-preview" role="group" aria-label="Appearance preview" style=${previewFont}>
      ${layers(previous)}
      ${layers(value, imageReady)}
      <div className=${'plug-preview-chrome ' + placementFor(previous || value)} aria-hidden="true">
        <div className="plug-preview-nav"><i></i><i></i><i></i><i></i></div>
        <div className="plug-preview-tabs"><span>Terminal</span>+</div>
        <div className="plug-preview-pane"><b>›</b> git<span> status</span><br /><small>main</small></div>
        <div className="plug-preview-pane"><b>›</b> npm<span> test</span><br /><small>Passed</small></div>
      </div>
    </div>`;
  }

  function BackgroundSettings({ state, previewFont }) {
    const saved = state.settings.terminalBackgrounds?.all;
    const inherited = state.layoutBackground ?? state.theme.terminalBackground;
    const drafts = useRef({});
    const lastPaneFit = useRef('cover');
    const hasArtwork = inherited && inherited.kind !== 'plain';
    const types = {
      ...(hasArtwork && { inherit: state.layoutBackground ? 'Layout' : 'Theme' }),
      plain: 'Follow theme', gradient: 'Gradient', image: 'Image',
    };
    const [draft, setDraft] = useState(saved);
    const pending = useRef(null);
    const [readyPath, setReadyPath] = useState('');
    const imageReady = React.useCallback(path => setReadyPath(path), []);
    const submitted = useRef(saved);
    const writes = useRef(0);
    // Another settings writer can replace the artwork while this page is open.
    // Ignore acknowledgements of our own writes and unrelated settings changes.
    useEffect(() => {
      if (writes.current || pending.current) return;
      submitted.current = saved;
      setDraft(saved);
    }, [JSON.stringify(saved)]);
    function flushBackground() {
      if (!pending.current) return;
      const { timer, value } = pending.current;
      clearTimeout(timer);
      pending.current = null;
      writes.current++;
      const current = api.getState();
      const effective = value ?? current.layoutBackground ?? current.theme.terminalBackground;
      const plain = !effective || effective.kind === 'plain';
      api.setSettings({
        terminalBackgrounds: value ? { all: value } : {},
        // Plain is a manual theme choice. Do not revive a dormant Follow
        // preference from an older Plain configuration on the next edit.
        ...((plain || current.backgroundSource === 'plain') && { followTerminalBackground: false }),
      })
        .catch(() => {
          if (submitted.current !== value) return;
          submitted.current = api.getState().settings.terminalBackgrounds?.all;
          setDraft(submitted.current);
        }).finally(() => { writes.current--; });
    }
    useEffect(() => flushBackground, []);
    useEffect(() => {
      if (draft === submitted.current) return;
      if (draft?.kind === 'image' && (!draft.path || draft.path !== readyPath)) return;
      // Coalesce continuous color and opacity edits, including when Settings closes.
      const previous = submitted.current;
      const continuous = draft?.kind === 'gradient' && previous?.kind === 'gradient' ||
        draft?.kind === 'image' && previous?.kind === 'image' && draft.path === previous.path && draft.fit === previous.fit;
      submitted.current = draft;
      clearTimeout(pending.current?.timer);
      pending.current = { value: draft };
      if (continuous) pending.current.timer = setTimeout(flushBackground, 150);
      else flushBackground();
    }, [draft, readyPath]);
    const kind = draft?.kind || (hasArtwork ? 'inherit' : 'plain');
    const update = patch => setDraft({ ...draft, ...patch });
    function changeKind(next) {
      if (draft && (kind !== 'image' || (draft.path && draft.path === readyPath))) drafts.current[kind] = draft;
      setReadyPath('');
      if (next === 'inherit') return setDraft(undefined);
      if (next === 'plain' && !hasArtwork) return setDraft(saved?.kind === 'plain' ? saved : undefined);
      if (drafts.current[next]) return setDraft(drafts.current[next]);
      if (saved?.kind === next) return setDraft(saved);
      if (inherited?.kind === next) return setDraft(inherited);
      if (next === 'image') return setDraft({ kind: next, path: '', fit: 'app', opacity: 0.05 });
      if (next === 'gradient') return setDraft({ kind: next, from: '#7256db', to: '#157a88', opacity: 0.05 });
      setDraft({ kind: 'plain' });
    }
    const placement = placementFor(draft);
    const changePlacement = next => {
      if (placement === 'each') lastPaneFit.current = draft.fit;
      update({ fit: next === 'each' ? lastPaneFit.current : next });
    };
    const wallpaper = kind === 'image' && wallpapers.find(item => item.path === draft.path);
    function chooseImage(path) {
      if (path !== draft.path) {
        if (draft.path && draft.path === readyPath) drafts.current.image = draft;
        setReadyPath('');
      }
      update({ path });
    }
    const preview = draft || inherited;
    const pendingImage = kind === 'image' && (!draft.path || draft.path !== readyPath) &&
      (saved?.kind !== 'image' || draft.path !== saved.path);
    const previous = pendingImage && (saved ?? inherited);
    const hint = pendingImage ? 'Choose a wallpaper or a PNG or JPEG up to 32 MB.'
      : state.backgroundSource === 'unavailable' ? 'This image cannot supply colors. Using the selected theme.'
      : kind === 'gradient' ? 'Each pane shows its own gradient.'
      : kind === 'inherit' ? 'Using the ' + inherited.kind + ' provided by the ' + types.inherit.toLowerCase() + '.' : '';
    return html`<div className="plug-appearance-group plug-settings-pad plug-art-options">
      <div className="plug-art-source">
        <span>Background</span>
        <div id="plug-background-kind" className="plug-background-types" role="radiogroup" aria-label="Background type">
          ${Object.entries(types).map(([id, title]) => html`<label key=${id}>
            <input type="radio" name="background-kind" value=${id} checked=${kind === id}
              onChange=${() => changeKind(id)} />${title}
            ${(id === 'gradient' || id === 'image') && html`<${Icon} name="sparkles" size=${16} className="plug-sparkles" />`}
          </label>`)}
        </div>
      </div>
      ${hint && html`<div className="plug-hint">${hint}</div>`}
      ${kind === 'image' && html`<div className="plug-image-choice">
        <span className="plug-label">${wallpaper?.name || (draft.path ? draft.path.split(/[\\/]/).pop() : 'Wallpapers')}</span>
        <input hidden type="file" accept=".png,.jpg,.jpeg" id="plug-background-file" onChange=${e => {
          const file = e.target.files[0];
          if (file) chooseImage(api.bridge.localFilePath(file));
          e.target.value = '';
        }} />
        <${Button} className="plug-background-file" title=${wallpaper || !draft.path ? 'Choose a custom PNG or JPEG' : draft.path}
          onClick=${() => document.getElementById('plug-background-file').click()}>
          Choose file…
        <//>
      </div>`}
      ${kind === 'image' && html`<div className="plug-wallpapers" role="group" aria-label="Bundled wallpapers">
        ${wallpapers.map(item => html`<button type="button" className="plug-wallpaper" key=${item.path}
          title=${item.name} aria-label=${item.name} aria-pressed=${item === wallpaper}
          onClick=${() => chooseImage(item.path)}>
          <${api.TerminalBackdrop} value=${item.thumbnail} />
        </button>`)}
      </div>`}
      ${kind === 'image' && html`<div className="plug-art-source">
        <span>Placement</span>
        <div className="plug-placement-group">
          <div id="plug-image-placement" className="plug-background-types" role="radiogroup" aria-label="Image placement">
            ${[['app','Span app'],['span','Span panes'],['each','Each pane']].map(([id,title]) => html`<label key=${id}>
              <input type="radio" name="image-placement" value=${id} checked=${placement === id}
                onChange=${() => changePlacement(id)} />${title}
            </label>`)}
          </div>
          ${placement === 'app' && html`<${SettingsRow}>
            Include detached windows
            <input type="checkbox" id="plug-span-detached" checked=${state.settings.spanDetachedWindows === true}
              onChange=${e => void api.setSettings({ spanDetachedWindows: e.currentTarget.checked })} />
          <//>`}
        </div>
      </div>`}
      ${(kind === 'image' || kind === 'gradient') && html`<div className=${'plug-art-fields ' + kind}>
        ${kind === 'image' ? placement === 'each' && html`
          <label className="plug-field"><span className="plug-label">Fit</span>
            <${Select} id="plug-pane-fit" value=${draft.fit} onChange=${e => update({ fit: e.target.value })}>
              <option value="cover">Cover</option><option value="contain">Contain</option>
              <option value="stretch">Stretch</option><option value="tile">Tile</option>
            <//>
          </label>` : html`<${React.Fragment}>
          ${['from', 'to'].map(field => html`<label key=${field} className="plug-field">
            <span className="plug-label">${field === 'from' ? 'From' : 'To'}</span>
            <${Field} type="color" title=${draft[field]} value=${draft[field]} onInput=${e => update({ [field]: e.target.value })} />
          </label>`)}
        <//>`}
        <label className="plug-field">
          <span className="plug-label">Opacity · ${Math.round(draft.opacity * 100)}%</span>
          <input type="range" min="0" max="100" value=${Math.round(draft.opacity * 100)}
            onInput=${e => update({ opacity: Number(e.target.value) / 100 })} />
        </label>
      </div>`}
      <${BackgroundPreview} value=${preview} previous=${previous} imageReady=${imageReady} previewFont=${previewFont} />
    </div>`;
  }

  function SearchOverlays({ revealWorkspace }) {
    const overlay = api.useOverlay();
    const overlayName = typeof overlay === 'string' ? overlay : '';
    const settingsOpen = overlayName === 'settings' || overlayName.startsWith('settings:');
    const state = api.useKernelState();
    const { settings, world, mods } = state;
    const [tab, setTab] = useState('appearance');
    const [infoId, setInfoId] = useState(null);
    const [settingsPluginId, setSettingsPluginId] = useState(null);
    const pluginSettingsBack = useRef(null);
    const [query, setQuery] = useState('');
    const searchContent = useRef(null);
    const [resultIndex, setResultIndex] = useState(0);
    const [keyFilter, setKeyFilter] = useState('');
    const pending = useRef(null);
    const [destination, setDestination] = useState(null);
    const visit = entry => {
      setInfoId(entry.infoId || null);
      if (entry.infoId) return;
      setQuery('');
      setTab(entry.section);
      setSettingsPluginId(entry.pluginId || null);
      setKeyFilter(entry.actionName || '');
      setDestination(entry);
    };
    const [fontDefaults, setFontDefaults] = useState(null);
    useEffect(() => {
      if (tab === 'appearance' && settingsOpen && !fontDefaults) api.bridge.getSettings(true).then(setFontDefaults);
    }, [tab, settingsOpen, fontDefaults]);
    const fontFamily = settings.terminalFontFamily;
    const [fontSize, setFontSize] = useState(String(settings.terminalFontSize));
    const [diagnosticFilter, setDiagnosticFilter] = useState('');
    const [pluginDiagnostics, setPluginDiagnostics] = useState([]);
    React.useLayoutEffect(() => {
      if (!settingsOpen) return;
      setInfoId(null);
      const forced = overlayName.includes(':') ? overlayName.slice(overlayName.indexOf(':') + 1) : '';
      if (['appearance', 'notifications', 'terminal', 'mods', 'plugins', 'machines', 'keys', 'updates', 'about'].includes(forced)) setTab(forced === 'mods' || forced === 'terminal' ? 'appearance' : forced);
      if (forced === 'terminal') setDestination({ target: '.plug-font-trigger' });
      setQuery('');
      setSettingsPluginId(null);
      setKeyFilter('');
      setFontSize(String(settings.terminalFontSize));
      if (pending.current) {
        visit(pending.current);
        pending.current = null;
      }
    }, [overlayName, settingsOpen]);
    useEffect(() => {
      if (settingsOpen && tab === 'plugins' && settingsPluginId && !query.trim()) pluginSettingsBack.current?.focus();
    }, [settingsOpen, tab, settingsPluginId, query]);
    useEffect(() => {
      if (!destination || !settingsOpen) return;
      setDestination(null);
      const content = searchContent.current;
      const target = destination.target && content?.querySelector(destination.target);
      if (!target) {
        if (content) content.scrollTop = 0;
        return;
      }
      const details = target.closest('details');
      if (details) details.open = true;
      const control = target.matches('[data-setting-key]') ? target.querySelector('input,select,textarea') : target;
      const focus = control && !control.disabled ? control : target;
      if (focus.tabIndex < 0) focus.tabIndex = -1;
      focus.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'center' });
    }, [destination, settingsOpen]);
    if (!settingsOpen && overlay !== 'palette') return null;
    const layouts = api.getEnabledLayouts();
    const themes = api.getEnabledThemes();
    const themeId = state.themeId || settings.theme;
    const themeName = state.theme.name || themes.find(item => item.id === themeId)?.title || themeId;
    const adjustments = state.themeAdjustments;
    const customColors = !!(state.themeHue % 360 || (adjustments?.advanced && advancedFields.some(field => adjustments[field])));
    const errors = api.getDiagnosticsSummary();
    const notificationEvents = [
      ...builtInNotificationEvents,
      ...api.getPluginNotifications().map(({ key, label, title, pluginId }) =>
        [key, title + ' \u00b7 ' + label, pluginId]),
    ];
    const pluginSchemas = api.getPluginSettingsSchemas();
    const infoViews = api.getPluginViews?.('plugin.info') ?? [];
    const infoPlugin = mods.plugins.find(plugin => plugin.id === infoId);
    const infoButton = plugin => html`<button type="button" className="plug-plugin-info-button"
      title=${'About ' + plugin.title} aria-label=${'About ' + plugin.title} aria-haspopup="dialog"
      onClick=${event => { event.currentTarget.focus(); setInfoId(plugin.id); }}>
      <${Icon} name="info" size=${16} />
    </button>`;
    const pluginSettingsSlot = 'settings.plugin';
    const pluginSettingsViews = api.getPluginViews(pluginSettingsSlot);
    const selectedPlugin = mods.plugins.find(plugin => plugin.id === settingsPluginId);
    const hasSettings = id => pluginSchemas.some(schema => schema.pluginId === id)
      || pluginSettingsViews.some(view => view.pluginId === id);
    const selectPluginSettings = (id) => {
      setQuery('');
      setTab('plugins');
      setSettingsPluginId(id);
    };
    const info = state.info;
    const sections = [
      ['appearance', 'Appearance'],
      ['notifications', 'Notifications'],
      ['plugins', 'Plugins'],
      ['machines', 'Machines'],
      ['keys', 'Key Bindings'],
      ['updates', 'Updates'],
      ['about', 'About'],
    ];
    const normalizedQuery = searchText(query);
    const sectionNames = Object.fromEntries(sections);
    const setting = (section, title, sub, keywords = '', target) => ({
      section, title, sub, keywords, target, sectionName:sectionNames[section],
    });
    const searchEntries = overlay === 'palette' || normalizedQuery ? [
      ...sections.map(([section,title])=>({
        ...setting(section,title,'Open this page',section === 'keys' ? 'keybind keybinds keyboard shortcuts hotkeys' : ''),
        page:true,
      })),
      setting('updates', 'Check for updates', 'See the current version and update status', 'release download install version'),
      setting('appearance', 'Match background', 'Match theme colors to a gradient or background image', 'follow terminal background wallpaper palette',
        '#plug-follow-background'),
      setting('appearance', 'Theme adjustments', 'Shift or reset background and accent colors', 'theme hue accent color spectrum tint reset', state.themeAdjustments?.advanced ? '#plug-backgroundHue' : '#plug-theme-hue'),
      setting('appearance', 'Advanced theme colors', 'Switch between Simple and Advanced in Theme adjustments',
        'background brightness background hue accent hue accent brightness background saturation accent saturation', '#plug-theme-advanced'),
      setting('appearance', 'Helpers', 'Show or fold subagents', 'workspace agents helpers children', '#plug-helpers'),
      setting('appearance', 'Pane focus animation', 'Highlight the destination pane', 'navigation notification agents pulse glow flash trace spotlight hide direct pane clicks animations', '#plug-focus-choice'),
      setting('appearance', 'Hide direct pane clicks', 'Control focus animation on pointer clicks', 'mouse', '#plug-focus-clicks'),
      setting('appearance', 'Layout', 'Switch the shell layout', 'workspace shell default minimal terminals appearance', '#plug-userLayouts'),
      ...notificationSearch(setting),
      setting('notifications', 'Notification sounds', 'Turn notification sounds on or off', 'audio alerts mute', '#plug-notification-sounds'),
      ...notificationEvents.map(([event, label, keywords]) => setting('notifications', label, 'Choose in-app and desktop alerts and preview sound',
        [keywords, 'sound tone preview', ...api.notificationSounds].join(' '), '#plug-sound-' + CSS.escape(event))),
      setting('appearance', 'Zoom', 'Change interface zoom', 'scale interface size appearance', '.plug-appearance-zoom'),
      ...(info?.platform === 'win32' ? [
        setting('appearance', 'Window border', 'Show the Windows border on main and detached windows', 'app outline frame', '#plug-window-border'),
      ] : []),
      setting('appearance', 'Follow theme', 'Use the selected theme without artwork', 'plain', '#plug-background-kind input[value=plain]'),
      setting('appearance', 'Background', 'Choose a gradient or image for the app or terminal panes', 'terminal background default plain wallpaper opacity', '#plug-background-kind input:checked'),
      setting('appearance', 'Image placement', 'Choose Image to span the app, span panes or fill each pane', 'span app detached windows span panes each pane cover contain stretch tile fit wallpaper', '#plug-image-placement input:checked, #plug-background-kind input[value=image]:not(:checked)'),
      setting('appearance', 'Terminal font family', 'Font used by terminal surfaces', 'font fonts mono monospace typography terminal', '.plug-font-trigger'),
      setting('appearance', 'Terminal font size', 'Font size for terminals', 'font px typography terminal', '#plug-font-size'),
      ...layouts.map((m) => setting('appearance', `Layout: ${m.title}`, m.id, `${m.description || ''} layout`, '#plug-userLayouts')),
      setting('appearance', 'Open user layouts', 'Open the user layouts folder', 'folder mods layouts', '[aria-label="Open layouts folder"]'),
      ...state.followingBackground ? [] : [
        setting('appearance', 'Theme', 'Choose the active color theme', 'colors dark light appearance', '#plug-userThemes'),
        ...themes.map((m) => setting('appearance', `Theme: ${m.title}`, m.id, `${m.description || ''} theme`, '#plug-userThemes')),
        setting('appearance', 'Open user themes', 'Open the user themes folder', 'folder mods themes', '[aria-label="Open themes folder"]'),
      ],
      setting('plugins', 'Plugin Settings', 'Settings exposed by enabled plugins', 'plugins mods preferences'),
      ...mods.plugins.map(plugin => ({
        ...setting('plugins', 'About ' + plugin.title, plugin.description?.split('\n')[0] || plugin.id,
          [plugin.id, plugin.description, ...infoViews.filter(view => view.pluginId === plugin.id).map(view => view.title)].join(' ')),
        infoId: plugin.id,
      })),
      ...mods.plugins.filter(plugin => hasSettings(plugin.id))
        .map(plugin => ({
          ...setting('plugins', `Plugin settings: ${plugin.title}`, plugin.id,
            [...pluginSettingsViews.filter(view => view.pluginId === plugin.id).map(view => view.title),
              ...pluginSchemas.filter(schema => schema.pluginId === plugin.id).flatMap(schema => schema.fields.map(field=>field.label))].join(' ')),
          pluginId: plugin.id,
        })),
      ...pluginSchemas.flatMap(schema => schema.fields.map(field => ({
        ...setting('plugins', field.label, mods.plugins.find(p => p.id === schema.pluginId)?.title || schema.pluginId,
          [schema.pluginId, field.group, field.description].join(' '), '[data-setting-key="' + CSS.escape(field.key) + '"]'),
        pluginId: schema.pluginId,
      }))),
      setting('plugins', 'Open authoring folder', 'Create Plugins, Layouts and Themes in this profile', 'agents skills sdk templates guide', '#plug-authoring'),
      setting('plugins', 'Open user mods', 'Open the user plugins folder', 'folder plugins mods', '#plug-user-mods'),
      setting('machines', 'From SSH config', 'Refresh suggestions from SSH hosts', 'discover auto detected configuration', '#plug-ssh-config'),
      setting('machines', 'This computer', 'Local connection and hc version', 'herdr core', '[data-local]'),
      setting('machines', 'Add machine', 'Connect a remote SSH machine', 'ssh remote host machine update hc rename remove examples proxyjump jump host alias port', '#plug-add-machine'),
      ...world.machines.map((m) => setting('machines', `Machine: ${m.name}`, `${m.target || 'machine'}${m.connected ? ' · connected' : ''}`, 'ssh remote machine', '[data-machine-name="' + CSS.escape(m.name) + '"]')),
      ...[...shortcutActions(state).values()].map(item => ({
        ...setting('keys',item.name,item.group + ' shortcut',item.bindings.map(b=>formatChord(b.chord)).join(' ')),
        actionName:item.name, target:'[data-action="' + CSS.escape(item.id) + '"]',
      })),
      setting('about', 'About Plug', 'Version, app home and platform', 'version app home diagnostics about'),
      setting('about', 'Diagnostics', 'Copy diagnostics and inspect errors', 'logs errors debug support about', '#plug-diagnostics'),
      setting('about', 'Open app home', 'Open the Plug app home folder', 'folder logs mods about', '[data-folder="appHome"]'),
    ] : [];
    if (overlay === 'palette') return html`<${PaletteModal} state=${state} settingsIndex=${searchEntries}
      revealWorkspace=${revealWorkspace} openSetting=${entry => {
        pending.current = entry;
        api.openOverlay('settings:' + entry.section);
      }} />`;
    const searchResults = normalizedQuery ? rankedMatches(searchEntries, normalizedQuery) : [];
    const activeResult = Math.min(resultIndex, searchResults.length - 1);
    const results = searchPicker({
      items: searchResults, index: activeResult, wrap: false,
      move(index) {
        setResultIndex(index);
        searchContent.current?.querySelectorAll('.plug-settings-result')[index]?.scrollIntoView({ block: 'nearest' });
      },
      choose(entry) { if (entry) visit(entry); },
      close: () => api.openOverlay(null),
    });
    const previewFont = { fontFamily: fontFamily.trim() || settings.terminalFontFamily, fontSize: fontSizePx(fontSize) };
    function changeFontSize(value) {
      setFontSize(value);
      const size = Number(value);
      if (Number.isInteger(size) && size >= 8 && size <= 32) {
        void api.setSettings({ terminalFontSize: size });
      }
    }
    const renderPluginList = (items) => html`<div className="plug-appearance-group">
      ${items.length === 0 ? html`<div className="plug-hint">No plugins discovered.</div>` : items.map((meta) => {
        const disabled = api.isPluginDisabled(meta.id);
        const status = api.getPluginStatus(meta.id);
        return html`<div key=${meta.id} className="plug-plugin-row" data-plugin-id=${meta.id}>
          <div className="plug-list-row-main">
            <div className="plug-list-row-title">
              <span>${meta.title}</span>
              ${infoButton(meta)}
              <span className="plug-tag">${meta.source}</span>
              ${meta.error ? html`<span className="plug-tag error">error</span>` : null}
            </div>
            <div className="plug-list-row-sub">${meta.description?.split('\n')[0] || meta.id}${meta.error ? ` · ${meta.error}` : ''}</div>
            ${status ? html`<div className="plug-list-row-sub">
              ${[status.active && `Active revision ${status.active}`, !status.active && status.pending && `Loading revision ${status.pending}`,
                status.failed && `Failed revision ${status.failed}`].filter(Boolean).join(' · ')}
              ${status.message ? html`<div className="plug-error-line">${status.message}</div>` : null}
            </div>` : null}
          </div>
          ${!disabled && hasSettings(meta.id) ? html`<${Button} variant="small" className="plug-plugin-gear" title=${`${meta.title} settings`}
            aria-label=${`${meta.title} settings`} onClick=${() => selectPluginSettings(meta.id)}>
            <${Icon} name="settings" size=${13} />
          <//>` : null}
          ${!disabled ? html`<${Button} variant="small" className="plug-refresh"
            disabled=${!!meta.error} aria-busy=${!!status?.pending} aria-disabled=${!!status?.pending || !!meta.error} onClick=${async () => {
              if (status?.pending) return;
              const result = await api.reloadPlugin(meta.id);
              if (result.status === 'ready') api.notify({ title: `${meta.title} reloaded`, tone: 'success' });
            }}>Reload<//>` : null}
          <${Button} variant=${disabled ? "small primary" : "small"}
            onClick=${() => void api.toggleMod('plugin', meta.id)}
          >${disabled ? 'Enable' : 'Disable'}<//>
        </div>`;
      })}
    </div>`;
    const renderPluginField = (pluginId, field) => {
      const value = api.getPluginSetting(pluginId, field.key);
      // The host already reports failed writes through its Settings failed toast.
      const save = next => void api.setPluginSetting(pluginId, field.key, next).catch(() => {});
      const caption = html`<span className=${['boolean','select'].includes(field.type) ? undefined : 'plug-label'}>${field.label}
        ${field.description && html`<span className="plug-hint" style=${{display:'block'}}>${field.description}</span>`}
      </span>`;
      if (field.type === 'boolean') {
        return html`<${SettingsRow} key=${field.key} data-setting-key=${field.key}>
          ${caption}
          <input type="checkbox" checked=${!!value} onChange=${(e) => save(e.currentTarget.checked)} />
        <//>`;
      }
      if (field.type === 'select') {
        const options = field.options ?? [];
        return html`<${SettingsRow} key=${field.key} data-setting-key=${field.key}>
          ${caption}
          <${Select} aria-label=${field.label} value=${String(value ?? '')}
            onChange=${(e) => save(e.currentTarget.value)}>
            ${value != null && !options.some(opt => opt.value === String(value)) && html`<option value=${value}>${value}</option>`}
            ${options.map(opt => html`<option key=${opt.value} value=${opt.value}>${opt.label}</option>`)}
          <//>
        <//>`;
      }
      if (field.type === 'textarea') {
        return html`<label key=${`${pluginId}:${field.key}`} data-setting-key=${field.key} className="plug-field">
          ${caption}
          <textarea className="plug-textarea" value=${String(value ?? '')} onInput=${(e) => save(e.currentTarget.value)} />
        </label>`;
      }
      const inputType = field.type === 'number' ? 'number' : 'text';
      return html`<label key=${`${pluginId}:${field.key}`} data-setting-key=${field.key} className="plug-field">
        ${caption}
        <${Field}
          type=${inputType}
          value=${String(value ?? '')}
          onChange=${(e) => {
            const raw = e.currentTarget.value;
            save(field.type === 'number' ? Number(raw) : raw);
          }}
        />
      </label>`;
    };
    return html`<div className="plug-overlay center" onMouseDown=${(e) => { if (e.target === e.currentTarget) api.openOverlay(null); }}>
      ${infoPlugin ? html`<${PluginInfoDialog} plugin=${infoPlugin} dismiss=${() => setInfoId(null)}
        views=${infoViews.filter(view => view.pluginId === infoId)} />` : null}
      <div className="plug-modal settings-modal" role="dialog" aria-label="Settings" onMouseDown=${(e) => e.stopPropagation()}>
        <aside className="plug-settings-nav">
          <div className="plug-settings-nav-label">Settings</div>
          ${sections.map(([id, label]) => html`<button
            key=${id}
            type="button"
            className=${`plug-settings-tab ${tab === id && !normalizedQuery ? 'active' : ''}`}
            aria-current=${tab === id && !normalizedQuery ? 'page' : undefined}
            onClick=${() => { setQuery(''); setKeyFilter(''); setTab(id); setSettingsPluginId(null); }}
          >${label}</button>`)}
        </aside>
        <main className="plug-settings-main">
          <div className="plug-settings-head">
            <span className="plug-settings-head-title">Settings</span>
            <button type="button" className="plug-settings-esc" title="Close settings (Esc)" onClick=${() => api.openOverlay(null)}>ESC to close</button>
          </div>
          <div className="plug-settings-search">
            <span className="plug-settings-search-mark">›</span>
            <input
              className="plug-settings-search-input"
              autoFocus
              placeholder="Search settings" aria-label="Search settings"
              role="combobox" aria-expanded=${!!normalizedQuery}
              aria-controls=${normalizedQuery ? 'plug-settings-matches' : undefined}
              aria-activedescendant=${searchResults.length ? 'plug-setting-' + activeResult : undefined}
              onKeyDown=${normalizedQuery ? results.onKeyDown : undefined}
              value=${query}
              onInput=${e=>{
                setResultIndex(0);
                if (searchContent.current) searchContent.current.scrollTop = 0;
                setQuery(e.currentTarget.value);
              }}
            />
          </div>
          <div className="plug-settings-content" ref=${searchContent} key=${normalizedQuery ? 'search' : tab}>
            ${normalizedQuery ? html`<div className="plug-settings-search-results" id="plug-settings-matches" role="listbox" aria-label="Matching settings">
              ${searchResults.length === 0
                ? html`<div className="plug-hint" style=${{ padding: '10px 2px' }}>No settings match “${query.trim()}”.</div>`
                : searchResults.map((entry, idx) => html`<button
                    key=${`${entry.section}:${entry.title}:${idx}`}
                    type="button"
                    className="plug-settings-result"
                    id=${'plug-setting-' + idx} ...${results.option(idx)}
                  >
                    <span className="plug-settings-result-title">${entry.title}</span>
                    <span className="plug-settings-result-sub">${entry.page ? entry.sub : entry.sectionName + ' · ' + entry.sub}</span>
                  </button>`)}
            </div>` : null}
            ${!normalizedQuery && tab === 'appearance' ? html`<div className="plug-appearance">
              <section>
                <h3>Theme & background</h3>
                <div className="plug-appearance-group">
                  <${AppearancePicker} label="Theme" items=${themes} selected=${themeId} themeName=${themeName}
                    folder="userThemes" source=${state.backgroundSource} followBackground=${state.followingBackground}
                    onChange=${theme => void api.setSettings({ theme })} />
                  <details className="plug-theme-adjustments">
                    <summary>
                      Theme adjustments
                      <span className="plug-hint plug-theme-target">
                        ${state.followingBackground ? (state.backgroundSource === 'image' ? 'Image colors' : 'Gradient colors') : themeName}${customColors && ' · Custom'}
                      </span>
                      <${Icon} name="chevron-down" size=${14} />
                    </summary>
                    <${ThemeHue} adjustments=${adjustments} value=${state.themeHue ?? 0} disabled=${themeId === 'kernel-fallback'} />
                  </details>
                </div>
                <${BackgroundSettings} state=${state} previewFont=${previewFont} />
              </section>
              <section>
                <h3>Terminal font</h3>
                <div className="plug-appearance-group plug-settings-pad">
                  <div className="plug-font-controls">
                    <${FontPicker} value=${fontFamily} defaults=${fontDefaults} onChange=${terminalFontFamily => api.setSettings({ terminalFontFamily })} />
                    <div className="plug-field">
                      <label className="plug-label" htmlFor="plug-font-size">Size (px)${fontDefaults && ' (default ' + fontDefaults.terminalFontSize + ')'}</label>
                      <div className="plug-font-size">
                        <${Button} aria-label="Decrease font size" disabled=${fontSizePx(fontSize)<=8}
                          onClick=${()=>changeFontSize(String(fontSizePx(fontSize)-1))}>−<//>
                        <${Field} id="plug-font-size" type="number" min="8" max="32" value=${fontSize}
                          onInput=${e=>changeFontSize(e.currentTarget.value)} onBlur=${()=>setFontSize(String(settings.terminalFontSize))} />
                        <${Button} aria-label="Increase font size" disabled=${fontSizePx(fontSize)>=32}
                          onClick=${()=>changeFontSize(String(fontSizePx(fontSize)+1))}>+<//>
                      </div>
                    </div>
                  </div>
                  <div className="plug-font-sample" aria-label="Font preview"
                    style=${previewFont}>
                    <span style=${{ color:'var(--plug-accent)' }}>~/project › </span>git status<br />
                    On branch main<br />Aa Bb Zz · 0O 1Il · {} [] () =>
                  </div>
                </div>
              </section>
              <section>
                <h3>Workspace</h3>
                <div className="plug-appearance-group">
                  <${AppearancePicker} label="Layout" items=${layouts} selected=${state.layout?.id || settings.layout}
                    folder="userLayouts" onChange=${layout => void api.setSettings({ layout }).then(() => api.openOverlay(null))} />
                  <${SettingsRow}>
                    <span>Helpers<span className="plug-hint" style=${{display:'block'}}>Default for new agent families. Helpers that need you always expand.</span></span>
                    <${Select} id="plug-helpers" value=${readLocal('plug.agents.helpers', 'shown')}
                      onChange=${e => writeLocal('plug.agents.helpers', e.currentTarget.value)}>
                      <option value="shown">Shown</option><option value="folded">Folded</option>
                    <//>
                  <//>
                </div>
              </section>
              <${FocusChoice} value=${settings.paneFocusAnimation} onClicks=${settings.animatePaneClicks} />
              <section>
                <h3>General</h3>
                <div className="plug-appearance-group">
                  ${info?.platform === 'win32' && html`<${SettingsRow}>
                    Window border
                    <input id="plug-window-border" type="checkbox" checked=${settings.windowBorder !== false}
                      onChange=${e => void api.setSettings({ windowBorder: e.currentTarget.checked })} />
                  <//>`}
                  <div className="plug-appearance-row">
                    Interface zoom
                    <div className="plug-appearance-zoom">
                      <${Button} aria-label="Zoom out" onClick=${() => void api.dispatchAction('app.zoom_out')}>−<//>
                      <${Button} title="Reset zoom to 100%" onClick=${() => void api.dispatchAction('app.zoom_reset')}>${Math.round((settings.zoom ?? 1) * 100)}%<//>
                      <${Button} aria-label="Zoom in" onClick=${() => void api.dispatchAction('app.zoom_in')}>+<//>
                    </div>
                  </div>
                </div>
              </section>
            </div>` : null}

            ${!normalizedQuery && tab === 'notifications' ? html`<${Notifications} settings=${settings} events=${notificationEvents} />` : null}

            ${!normalizedQuery && tab === 'plugins' ? html`<div className="plug-settings-page">
              ${settingsPluginId ? html`<section aria-label=${selectedPlugin ? `${selectedPlugin.title} settings` : 'Plugin settings'}>
                <h3><span className="plug-form-row">${selectedPlugin?.title || 'Plugin settings'}
                    ${selectedPlugin && infoButton(selectedPlugin)}</span>
                  <${Button} ref=${pluginSettingsBack} variant="small" onClick=${() => {
                    const id = settingsPluginId;
                    setSettingsPluginId(null);
                    requestAnimationFrame(() => document.querySelector(`.plug-plugin-row[data-plugin-id="${CSS.escape(id)}"] .plug-plugin-gear`)?.focus());
                  }}>Back to plugins<//>
                </h3>
                ${pluginSchemas.filter(schema => schema.pluginId === settingsPluginId).map(schema =>
                  [...Map.groupBy(schema.fields, field => field.group || '')].map(([group, fields]) => html`
                    <div key=${group} style=${{marginBottom:14}}>
                      ${group && html`<h3>${group}</h3>`}
                      <div className="plug-appearance-group">
                        ${fields.map(field => field.type === 'boolean' || field.type === 'select'
                          ? renderPluginField(schema.pluginId, field)
                          : html`<div key=${field.key} className="plug-settings-pad">${renderPluginField(schema.pluginId, field)}</div>`)}
                      </div>
                    </div>`))}
                ${pluginSettingsViews.filter(view => view.pluginId === settingsPluginId).map(view => html`
                  <div key=${view.contributionId} className="plug-appearance-group">
                    ${api.renderPluginPanels(pluginSettingsSlot, {}, view)}
                  </div>`)}
                ${!pluginSchemas.some(schema => schema.pluginId === settingsPluginId)
                  && !pluginSettingsViews.some(view => view.pluginId === settingsPluginId)
                  ? html`<div className="plug-appearance-group plug-settings-pad plug-hint">${!selectedPlugin
                    ? 'This plugin is unavailable.'
                    : api.isPluginDisabled(settingsPluginId)
                      ? 'Enable this plugin to access its settings.'
                      : 'This plugin has no settings available.'}</div>` : null}
              </section>` : html`<section>
                <h3>Installed plugins
                  <span className="plug-form-row">
                    <${Button} variant="small" id="plug-authoring" onClick=${() => void api.openFolder('appHome')}>Open authoring folder<//>
                    <${Button} variant="small" id="plug-user-mods" onClick=${() => void api.openFolder('userMods')}>User folder<//>
                    <${Button} variant="small" onClick=${() => void api.openFolder('bundled')}>Bundled files<//>
                  </span>
                </h3>
                ${renderPluginList(mods.plugins)}
              </section>`}
            </div>` : null}

            ${!normalizedQuery && tab === 'machines' ? html`<${Machines} world=${world} />` : null}

            ${!normalizedQuery && tab === 'keys' ? html`<${KeyBindings} state=${state} filter=${keyFilter} setFilter=${setKeyFilter} />` : null}

          ${!normalizedQuery && tab === 'updates' ? html`<${UpdatesPage} status=${state.appUpdate} />` : null}
          ${!normalizedQuery && tab === 'about' ? html`<div className="plug-settings-page">
            <section>
              <h3>Application</h3>
              <div className="plug-appearance-group">
                <div className="plug-appearance-row">
                  <span>Plug ${info?.appVersion}</span>
                  <span className="plug-settings-value">${[info?.platform === 'win32' ? 'Windows' : info?.platform, info?.isolated && 'Isolated', info?.safeMode && 'Safe mode'].filter(Boolean).join(' · ')}</span>
                </div>
                <div className="plug-appearance-row">
                  <span>herdr-core ${world.coreVersion}</span>
                  <span className="plug-settings-value">${world.connected ? 'Connected' : world.error || 'Disconnected'}</span>
                </div>
                <details className="plug-appearance-row" style=${{ display: 'block' }}>
                  <summary>Connection details</summary>
                  <div className="plug-settings-code">${info?.coreEndpoint}<br />${world.coreId}</div>
                </details>
              </div>
            </section>
            <section>
              <h3>Folders</h3>
              <div className="plug-appearance-group">
                ${[['App home','appHome',info?.appHome],['Bundled files','bundled',info?.bundledDir],
                  ['User plugins','userMods'],['Logs','logs']].map(([label,id,path])=>html`<div key=${id} className="plug-appearance-row" data-folder=${id}>
                  <div className="plug-settings-path">${path ? html`<details><summary>${label}</summary><span className="plug-settings-code">${path}</span></details>` : label}</div>
                  <${Button} variant="small" aria-label=${'Open '+label} onClick=${()=>void api.openFolder(id)}>Open<//>
                </div>`)}
              </div>
            </section>
            <section>
              <h3 id="plug-diagnostics">Diagnostics
                <${Button} variant="small" onClick=${async () => {
                  try {
                    await api.writeClipboardText(JSON.stringify(await api.bridge.diagnostics(), null, 2));
                  } catch (e) {
                    api.notify({ title:'Diagnostics failed', body:String(e.message || e), tone:'error' });
                  }
                }}>Copy diagnostics<//>
              </h3>
              <div className="plug-appearance-group plug-settings-pad">
                <span className="plug-hint">${errors.length ? 'Mod and runtime errors (' + errors.length + ')' : 'No mod or runtime errors recorded.'}</span>
            <div className="plug-settings-actions">
              <${Field} aria-label="Filter diagnostics by plugin or path"
                placeholder="Filter diagnostics" value=${diagnosticFilter} onInput=${(e) => setDiagnosticFilter(e.currentTarget.value)} />
              <${Button} variant="small" onClick=${async () => {
                const diag = await api.bridge.diagnostics();
                setPluginDiagnostics(diag.logs.filter((event) => event.event === 'plugin-lifecycle').slice(-100).reverse());
              }}>Load plugin events<//>
            </div>
            ${errors.filter((err) => err.path.toLowerCase().includes(diagnosticFilter.toLowerCase()))
              .map((err, i) => html`<div key=${`${err.path}:${i}`} className="plug-error-line"><strong>${err.path}</strong>: ${err.message}</div>`)}
            ${pluginDiagnostics.filter((event) => event.id.toLowerCase().includes(diagnosticFilter.toLowerCase()))
              .map((event, i) => html`<div key=${i} className="plug-list-row-sub">
                ${event.t} · ${event.id} · ${event.source} · rev ${event.generation} · ${event.stage} ${event.outcome} ${event.message}
              </div>`)}
              </div>
            </section>
          </div>` : null}
          </div>
        </main>
      </div>
    </div>`;
  }

  function NewSpaceModal({ onClose, initialMachine = '' }) {
    const world = api.useWorld();
    const [name, setName] = useState('');
    const [machine, setMachine] = useState(initialMachine || '');
    const [folders, setFolders] = useState({});
    const peer = world.machines.find(m => m.name === machine && m.connected);
    const scope = JSON.stringify([world.coreId, machine, peer?.raw?.id]);
    const folder = folders[scope] ?? '';
    const picker = useRef(null);
    const [picking, setPicking] = useState(false);
    useEffect(() => () => picker.current?.abort(), []);
    const setFolder = value => setFolders(previous => ({ ...previous, [scope]: value }));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => {
      const onKey = (e) => { if (e.key === 'Escape') onClose(); };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);
    const submit = async () => {
      if (picker.current) return;
      if (machine && !peer) return setError('Choose a connected machine.');
      setBusy(true);
      setError('');
      try {
        await api.spaceNew({ name: name.trim(), folder: folder.trim() || undefined, machine: machine || null, inherit: true });
        onClose();
      } catch (e) {
        setError(String(e && e.message ? e.message : e));
      } finally {
        setBusy(false);
      }
    };
    return html`<div className="plug-overlay center" onMouseDown=${(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="plug-modal narrow" onMouseDown=${(e) => e.stopPropagation()}>
        <div className="plug-modal-head">
          <span className="plug-modal-title">New space</span>
          <button type="button" className="plug-modal-close" aria-label="Close new space" onClick=${onClose}>×</button>
        </div>
        <div className="plug-modal-body">
          <div className="plug-field">
            <label className="plug-label">Name</label>
            <${Field} autoFocus placeholder="e.g. Plug dev" value=${name} onInput=${(e) => setName(e.currentTarget.value)} />
          </div>
          <div className="plug-field">
            <label className="plug-label">Folder</label>
            <div style=${{display:'flex', gap:6}}>
              <${Field} aria-label="Space folder" disabled=${busy || picking}
                placeholder="Blank: focused terminal folder or home" value=${folder} onInput=${e => { setFolder(e.currentTarget.value); setError(''); }} />
              ${!machine && html`<${Button} disabled=${busy || picking}
                onClick=${async () => {
                  if (picker.current) return;
                  const controller = picker.current = new AbortController();
                  setError('');
                  setPicking(true);
                  try {
                    const chosen = await api.pickDirectory('new-space', controller.signal);
                    if (chosen) setFolder(chosen);
                  } catch (e) {
                    if (!controller.signal.aborted) {
                      console.warn('New space folder picker failed', e);
                      setError('Could not open the folder picker. Try Browse again or enter a folder path.');
                    }
                  } finally {
                    picker.current = null;
                    if (!controller.signal.aborted) setPicking(false);
                  }
                }}>Browse<//>`}
            </div>
            <span className="plug-hint">${machine ? 'Enter a path on ' + machine + '.' : 'Choose a folder on this computer.'}</span>
          </div>
          <div className="plug-field">
            <label className="plug-label">Machine</label>
            <${Select} aria-label="Space machine" disabled=${busy || picking} value=${machine} onChange=${e => { setMachine(e.currentTarget.value); setError(''); }}>
              ${machine && !peer && html`<option disabled value=${machine}>${machine} (offline)</option>`}
              <option value="">This machine (local core)</option>
              ${world.machines.filter((m) => m.connected).map((m) => html`<option key=${m.name} value=${m.name}>${m.name}</option>`)}
            <//>
          </div>
          ${error ? html`<div role="alert" className="plug-error-line">${error}</div>` : null}
        </div>
        <div className="plug-modal-foot">
          <${Button} onClick=${onClose}>Cancel<//>
          <${Button} variant="primary" disabled=${busy || picking} onClick=${() => void submit()}>${busy ? 'Creating…' : 'Create space'}<//>
        </div>
      </div>
    </div>`;
  }

  function PaneRename({ target, onClose }) {
    const title = usePaneTitle(target.terminal);
    return html`<${RenameModal} target=${target} initial=${target.name || title} onClose=${onClose} />`;
  }

  function RenameModal({ target, initial = target.name, onClose }) {
    // Snapshot the displayed name. A live title update must not replace a draft.
    const original = useRef(initial);
    const [value, setValue] = useState(original.current);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => {
      const onKey = (e) => { if (e.key === 'Escape') onClose(); };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);
    const submit = async () => {
      // Saving an unchanged generated label must not pin it as a custom name.
      if (value === original.current) return onClose();
      setBusy(true);
      setError('');
      try {
        if (target.kind === 'space') {
          await api.renameSpace(target.machine, target.id, value.trim());
        } else if (target.kind === 'pane') {
          await api.action('pane.rename', { ...target.binding, name: value.trim() });
        } else {
          await api.renameTab(target.machine, target.spaceId, target.id, value.trim());
        }
        onClose();
      } catch (e) {
        setError(String(e && e.message ? e.message : e));
      } finally {
        setBusy(false);
      }
    };
    return html`<div className="plug-overlay center" onMouseDown=${(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="plug-modal narrow" onMouseDown=${(e) => e.stopPropagation()}>
        <div className="plug-modal-head">
          <span className="plug-modal-title">Rename ${target.kind}</span>
          <button type="button" className="plug-modal-close" aria-label="Close rename" onClick=${onClose}>×</button>
        </div>
        <div className="plug-modal-body">
          <div className="plug-field">
            <label className="plug-label" htmlFor="plug-rename">Name</label>
            <${Field} id="plug-rename" autoFocus onFocus=${e => e.currentTarget.select()} value=${value} onInput=${(e) => setValue(e.currentTarget.value)} onKeyDown=${(e) => { if (e.key === 'Enter') void submit(); }} />
          </div>
          ${error ? html`<div className="plug-error-line">${error}</div>` : null}
        </div>
        <div className="plug-modal-foot">
          <${Button} onClick=${onClose}>Cancel<//>
          <${Button} variant="primary" disabled=${busy} onClick=${() => void submit()}>Save<//>
        </div>
      </div>
    </div>`;
  }

  function ConfirmSpaceClose({ entry, close }) {
    const [busy, setBusy] = useState(false);
    return html`<div className="plug-overlay center" onMouseDown=${(event) => {
      if (!busy && event.target === event.currentTarget) close();
    }} onKeyDown=${(event) => {
      if (event.key === 'Escape' && !busy) { event.stopPropagation(); close(); }
    }}>
      <section className="plug-modal narrow" role="dialog" aria-modal="true" aria-label="Close Space">
        <div className="plug-modal-head"><span className="plug-modal-title">Close ${spaceTitle(entry.space)}?</span></div>
        <div className="plug-modal-body">Terminals in this Space will end.</div>
        <div className="plug-modal-foot">
          <${Button} autoFocus disabled=${busy} onClick=${close}>Cancel<//>
          <${Button} variant="danger" disabled=${busy} onClick=${async () => {
            setBusy(true);
            try {
              await api.spaceClose(entry);
              close();
            } catch (error) {
              api.notify({ title: 'Could not close Space', body: String(error), tone: 'error' });
              setBusy(false);
            }
          }}>Close Space<//>
        </div>
      </section>
    </div>`;
  }

  function HelperPeek({ terminal, close, destination, canSplit, canShow, place, pending, error }) {
    const dialog = useRef(null);
    React.useLayoutEffect(() => {
      const el = dialog.current;
      el.showModal();
      return () => el.close();
    }, []);
    return html`<div className="plug-overlay" style=${{background:'transparent'}}>
      <dialog className="plug-helper-peek" ref=${dialog} aria-label=${helperLabel(terminal)}
        onCancel=${event => {
          event.preventDefault();
          if (!document.activeElement?.closest('.plug-terminal-wrap')) close();
        }}>
        <header>
          <${ProgramIcon} program=${terminalProgram(terminal)} />
          <strong className="plug-helper-label">${helperLabel(terminal)}</strong>
          <span className="plug-hint">${terminal.address}</span>
          ${destination && html`<span className="plug-helper-placement">
            <${Button} variant="small" disabled=${pending} data-helper-place="tab"
              title=${'Keep in ' + spaceTitle(destination.space) + (destination.machine ? ' on ' + destination.machine : '')}
              onClick=${() => place('tab')}>Keep as tab<//>
            ${!pending && (canShow || canSplit) && html`<${Overflow} label="More helper placements"
              icon=${html`<${Icon} name="chevron-down" size=${12} />`}>
              ${canSplit && [['right', 'Split right'], ['down', 'Split down']].map(([id, label]) =>
                html`<${MenuItem} type="button" role="menuitem" tabIndex=${-1} key=${id}
                  data-helper-place=${id} onClick=${() => place(id)}>${label}<//>`)}
              ${canShow && html`<${MenuItem} type="button" role="menuitem" tabIndex=${-1}
                data-helper-place="show" onClick=${() => place('show')}>Show in current pane<//>`}
            <//>`}
          </span>`}
          <${Button} variant="small" data-helper-close=""
            title=${shortcutHint('Close helper', 'terminal.dismiss_transient')} disabled=${pending} onClick=${close}>Close<//>
        </header>
        <div style=${{display:'flex',flexDirection:'column',minHeight:0}}>
          ${error && html`<div className="plug-helper-error" role="alert">${error}</div>`}
          <${TerminalPane} address=${terminal.address} transient=${true} active=${true} />
        </div>
      </dialog>
    </div>`;
  }

  // Presentation only. Commands and plugins continue to use the live world.
  // A successful document read, machine removal or peer replacement supersedes it.
  function useRetainedPeers(world, active, selectedKey) {
    const previous = useRef(new Map());
    const next = new Map();
    const retained = new Map();
    for (const machine of world.machines) {
      if (!world.coreId || !machine.raw?.id) continue;
      const key = JSON.stringify([world.coreId, machine.name, machine.raw.id]);
      const doc = world.docs.find(d => d.machine === machine.name);
      const last = previous.current.get(key);
      if (machine.connected && doc && !doc.error) {
        const spaces = H.listSpaces({ docs: [doc] });
        const prior = last?.active?.spaceEntry;
        // Core can report the peer up one poll before its terminals arrive.
        // Follow the kernel's selection grace only for a filtered binding.
        if (!active.spaceEntry && prior && prior.key === selectedKey &&
            (doc.omittedSpaces?.includes(prior.space.id) || spaces.some(s => s.key === selectedKey && s.space.omitted?.length))) {
          retained.set(machine.name, { spaces: [prior], active: last.active });
          next.set(key, { spaces: [prior, ...spaces.filter(s => s.key !== selectedKey)], active: last.active });
        } else {
          next.set(key, { spaces, active: active.machine === machine.name ? active : null });
        }
      } else if (last) {
        next.set(key, last);
        retained.set(machine.name, last);
      }
    }
    React.useLayoutEffect(() => { previous.current = next; });
    return retained;
  }

  function DefaultLayout() {
    useEffect(() => () => agentView?.signal?.removeEventListener('abort', clearView), []);
    const world = api.useWorld();
    const settings = api.useSettings();
    const { paneFocusRequest, appUpdate, view } = api.useKernelState();
    useEffect(() => {
      if (!rightClicks.size) return;
      const terminals = new Map(world.terminals.map(terminal => [terminal.address, terminal]));
      const live = new Set();
      for (const doc of world.docs) for (const space of doc.spaces) for (const tab of space.tabs) {
        for (const pane of H.listPanes(tab.root)) {
          const terminal = terminals.get(H.paneAddress(doc.machine, pane));
          live.add(inputKey(world, terminal, pane.id));
        }
      }
      for (const key of rightClicks.keys()) if (!live.has(key)) rightClicks.delete(key);
    }, [world]);
    const [seenDone, setSeenDone] = useSavedState('plug.agents.seenDone', {});
    const markAgentSeen = React.useCallback((address) => {
      if (!address) return;
      const terminal = H.terminalForAddress(api.getState().world, address);
      if (terminal?.state === 'finished' || H.statusTone(terminal?.status) !== 'done') return;
      const stamp = completionStamp(terminal);
      setSeenDone(current => current[address] === stamp ? current : { ...current, [address]: stamp });
    }, []);
    const [batches, setBatches] = useState([]);
    const publishAgentActivity = React.useCallback(rows => {
      const batch = rows.map(row => ({ ...row }));
      setBatches(previous => [...previous, batch]);
      return () => setBatches(previous => previous.filter(item => item !== batch));
    }, []);
    const observations = useMemo(() => observedActivity(world, batches), [world, batches]);
    const activity = useMemo(() => ({ seenDone, markAgentSeen, observations }), [seenDone, markAgentSeen, observations]);
    const previousRequest = useRef(paneFocusRequest);
    const shell = useRef(null);
    React.useLayoutEffect(() => {
      if (previousRequest.current === paneFocusRequest) return;
      previousRequest.current = paneFocusRequest;
      // A jump can reselect an already focused terminal without a DOM focus event.
      if (paneFocusRequest?.source === 'navigation') markAgentSeen(api.getActiveContext().address);
      if (paneFocusRequest?.source === 'cancel' ||
        (paneFocusRequest?.source === 'pointer' && settings.animatePaneClicks === false)) return;
      return playFocus(shell.current?.querySelector('.plug-workspace'), focusEffect(settings.paneFocusAnimation));
    }, [paneFocusRequest, settings.paneFocusAnimation, settings.animatePaneClicks, markAgentSeen]);
    const active = api.getActiveContext();
    const retainedPeers = useRetainedPeers(world, active, view.activeSpace);
    const last = retainedPeers.get(view.activeSpace?.split('/')[0])?.active;
    const reconnecting = !active.spaceEntry && !!last?.tabEntry && last.spaceEntry.key === view.activeSpace;
    const displayed = reconnecting ? last : active;
    const [renameTarget, setRenameTarget] = useState(null);
    const [selectedView, setSelectedView] = useSavedState('plug.workspace.pluginTab', null);
    const [menu, setMenu] = useState(null);
    const nextMenuId = useRef(0);
    const [closeTarget, setCloseTarget] = useState(null);
    const [contributions, setContributions] = useState(null);
    const { pluginRevision } = api.useKernelState();
    const overlayName = api.useOverlay();
    const [peek, setPeek] = useState(null);
    const [pending, setPending] = useState(false);
    const [placementError, setPlacementError] = useState(null);
    const returnTo = useRef(new Map());
    const peerIdentity = (snapshot, terminal) => terminal.machine
      ? snapshot.machines.find(m => m.name === terminal.machine && m.connected)?.raw?.id : null;
    const openHelper = (target) => {
      setPlacementError(null);
      const snapshot = api.getState().world;
      const current = H.terminalForAddress(snapshot, target.address);
      if (!snapshot.connected || current?.state !== 'live' || current.created_ms !== target.created_ms) return;
      if (H.findPaneByAddress(snapshot, current.address)) {
        setPeek(null);
        api.focusTerminalAddress(current.address);
      } else {
        const peerId = peerIdentity(snapshot, current);
        if (current.machine && !peerId) return;
        setPeek({ address: current.address, created: current.created_ms, core: snapshot.coreId, peerId });
      }
    };
    const candidate = peek && H.terminalForAddress(world, peek.address);
    const helper = candidate?.state === 'live' && candidate.created_ms === peek.created &&
      world.connected && world.coreId === peek.core && peerIdentity(world, candidate) === peek.peerId && !overlayName &&
      !H.findPaneByAddress(world, peek.address) &&
      (!peek.inline || (peek.inline.tab === active.tabEntry?.tabKey && peek.inline.pane === active.pane?.id &&
        peek.inline.address === active.address && !selectedView)) ? candidate : null;
    const destination = helper && helperDestination(world, active, helper, H);
    const canShow = !!(active.address && active.pane && active.tabEntry && !selectedView && !overlayName);
    const canSplit = canShow && active.machine === helper?.machine;
    const helperKey = t => JSON.stringify([world.coreId, peerIdentity(world, t), t.address, t.created_ms]);
    const back = () => {
      setPeek(null);
      api.focusPane(active.spaceEntry.key, active.tabEntry.tab.id, active.pane.id);
    };
    api.useLayoutCommand('terminal.dismiss_transient', () => {
      if (!helper || pending) return;
      if (peek.inline) back();
      else setPeek(null);
    });
    const changePlacement = async (t, place, entry, tab, pane) => {
      if (pending) return;
      const park = place === 'park';
      const key = helperKey(t);
      if (place === 'show') {
        closeDock();
        setPeek({ ...peek, inline: { tab: tab.tabKey, pane: pane.id, address: active.address } });
        return;
      }
      setPending(true);
      setPlacementError(null);
      try {
        const result = await api.action(park ? 'terminal.park' : 'terminal.keep', {
          address: t.address, parent: t.parent, created_ms: t.created_ms, coreId: world.coreId,
          machine: entry.machine, peerId: peerIdentity(world, t), spaceId: entry.space.id, place,
          tabId: tab?.tab.id, paneId: pane?.id, anchor: pane?.content.terminal,
        });
        if (!result.refreshed) throw Error('Placement saved. Waiting for the workspace to refresh.');
        if (park) {
          const previous = returnTo.current.get(key);
          returnTo.current.delete(key);
          const snapshot = api.getState().world;
          const focus = [previous, t.parent].find(id => id && H.findPaneByAddress(snapshot, id));
          if (focus) api.focusTerminalAddress(focus);
        } else {
          if (returnTo.current.size >= 128) returnTo.current.delete(returnTo.current.keys().next().value);
          returnTo.current.set(key, active.address);
          setSelectedView(null);
          closeDock();
          setPeek(null);
          api.focusPane(entry.key, result.tabId, result.paneId);
        }
      } catch (error) {
        if (park) api.notify({ title: 'Could not send helper back', body: String(error), tone: 'error' });
        else setPlacementError(String(error));
      } finally {
        setPending(false);
      }
    };
    const placementControls = {
      temporary: peek?.inline && helper, back, pending,
      park: (terminal, entry, tab, pane) => changePlacement(terminal, 'park', entry, tab, pane),
    };
    React.useLayoutEffect(() => {
      if (peek && !helper) setPeek(null);
    }, [peek, helper]);
    const notificationFocus = api.useNotificationFocus();
    const lastNotificationFocus = useRef(notificationFocus);
    React.useLayoutEffect(() => {
      if (lastNotificationFocus.current === notificationFocus) return;
      lastNotificationFocus.current = notificationFocus;
      const target = api.getState().notificationHelper;
      if (target) openHelper(target);
      else setPeek(null);
      setSelectedView(null);
      closeDock();
      setMenu(null);
      setRenameTarget(null);
      setCloseTarget(null);
    }, [notificationFocus]);
    const activeTabKey = active.tabEntry?.tabKey;
    const pluginTabs = api.getPluginViews('workspace.tab');
    const tools = api.getPluginViews('workspace.right');
    const [dockRef, setDock] = useState(null);
    const workspaceToolChosen = useRef(false);
    const [expanded, expand] = useState(false);
    const workRow = useRef(null);
    const [narrow, setNarrow] = useState(false);
    React.useLayoutEffect(() => {
      const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < 640));
      observer.observe(workRow.current);
      return () => observer.disconnect();
    }, []);
    // A detached tool keeps its React identity while the dock hosts another tool.
    const [floating, setFloating] = useState([]);
    const detached = floating.filter(entry => tools.some(view => sameView(view, entry.view)));
    useEffect(() => {
      if (detached.length !== floating.length) setFloating(detached);
    }, [detached.length, floating.length]);
    const dock = dockRef && tools.find(view => sameView(view, dockRef));
    // Retain only opted-in tools after first use. Removing the contribution releases its panel.
    const [retained, setRetained] = useState([]);
    const available = retained.filter(ref => tools.some(view => view.keepMounted && sameView(view, ref)));
    useEffect(() => {
      if (available.length !== retained.length) setRetained(available);
    }, [available.length, retained.length]);
    const hiddenTools = available.filter(ref => !sameView(ref, dock) && !detached.some(entry => sameView(entry.view, ref)));
    const closeDock = () => { setDock(null); expand(false); };
    useEffect(() => { if (dockRef && !dock) closeDock(); }, [dockRef, !!dock]);
    const selectedPlugin = selectedView?.tabKey === activeTabKey
      ? pluginTabs.find((view) => sameView(view, selectedView?.view)) : undefined;
    const panelRef = useRef(null);
    const panel = dock || selectedPlugin;
    const paneId = useMemo(() => panel ? 'workspace-' + crypto.randomUUID() : null,
      [panel?.pluginId, panel?.contributionId, panel?.itemId, !!dock, selectedPlugin && activeTabKey]);
    const closeTool = () => { setSelectedView(null); closeDock(); };
    const showTool = (view, placement) => {
      workspaceToolChosen.current = true;
      const external = detached.find(entry => sameView(entry.view, view));
      if (external) return external.focus();
      if (placement === 'tab') {
        closeDock();
        if (!sameView(view, selectedPlugin)) setSelectedView({ view, tabKey: activeTabKey });
      } else {
        setSelectedView(null);
        if (view.keepMounted) setRetained(prev => prev.some(ref => sameView(ref, view)) ? prev : [...prev, view]);
        setDock(view);
        expand(placement === 'zoomed');
      }
    };
    React.useLayoutEffect(() => {
      if (workspaceToolChosen.current) return;
      const view = tools.find(view => view.restoreOnStartup);
      if (view) showTool(view, 'right');
    });
    const setDetached = (view, focus, restore = true, launcher) => {
      setFloating(entries => {
        const rest = entries.filter(entry => !sameView(view, entry.view));
        return focus ? [...rest, { view, focus, launcher }] : rest;
      });
      if (focus) { if (sameView(view, dock)) closeDock(); }
      else if (restore) { setSelectedView(null); setDock(view); expand(false); }
    };
    const openTool = view => {
      const launcher = detached.find(entry => sameView(view, entry.view))?.launcher;
      if (launcher) return launcher.toggle();
      if (sameView(view, panel)) closeTool();
      else showTool(view, tools.includes(view) ? 'right' : 'tab');
    };
    React.useLayoutEffect(() => {
      DefaultLayout.workspacePane = {
        isDetached: view => detached.some(entry => sameView(entry.view, view)),
        current: panel && panelRef.current ? {
          paneId, view: panel, element: panelRef.current,
          placement: dock ? (expanded ? 'zoomed' : 'right') : 'tab',
        } : undefined,
        open: showTool,
        close: closeTool,
      };
      return () => { delete DefaultLayout.workspacePane; };
    });
    const searchTools = tools.filter(view => view.searchIcon && Object.hasOwn(ICONS, view.searchIcon));
    const overlay = api.getPluginOverlay();
    const overlayViews = overlay ? api.renderPluginPanels('workspace.overlay', activePlacement(active), overlay) : [];
    const overlayView = overlay && api.getPluginViews('workspace.overlay').find((view) => sameView(view, overlay));
    const overlayTitle = overlayView?.title;
    const bottom = api.renderPluginPanels('workspace.bottom', activePlacement(active));
    const closeMenu = () => {
      setMenu(null);
      if (menu?.origin?.isConnected) menu.origin.focus({ preventScroll: true });
    };
    const currentSpace = (key) => H.listSpaces(api.getState().world).find((entry) => entry.key === key);
    const contextPlacement = menu?.placement;
    const pluginPlacement = menu?.target === 'space'
      ? { machine: contextPlacement.entry.machine, spaceKey: contextPlacement.entry.key }
      : contextPlacement;
    const spaceMenuItems = () => {
      const { entry, setSpaceColors, color } = menu.placement;
      if (!currentSpace(entry.key)) return [];
      const colors = SPACE_MARKS.map((hue, index) => ({
          key: hue, title: `Color swatch ${index + 1}`, hue, checked: color === hue,
          run: () => {
            if (!currentSpace(entry.key)) return;
            setSpaceColors(previous => ({ ...previous, bySpace: { ...previous.bySpace, [entry.key]: hue } }));
          },
        }));
      return [
        { key: 'rename', title: 'Rename', run: () => { const live = currentSpace(entry.key); if (live) openRenameSpace(live); } },
        { key: 'color', title: 'Color', items: colors },
        { key: 'close', title: 'Close', run: () => setCloseTarget(currentSpace(entry.key)) },
      ];
    };
    const tabMenuItems = () => {
      const { spaceKey, tabId } = menu.placement;
      const resolve = () => {
        const entry = currentSpace(spaceKey);
        const tab = entry?.space.tabs.find((candidate) => candidate.id === tabId);
        return tab ? { entry, tab } : null;
      };
      if (!resolve()) return [];
      const onTab = (title, action) => async () => {
        const target = resolve();
        if (!target) return;
        try { await action(target); }
        catch (error) { api.notify({ title, body: String(error), tone: 'error' }); }
      };
      return [
        { key: 'rename', title: 'Rename', run: onTab('Could not rename tab', ({ entry, tab }) => openRenameTab(entry, tab)) },
        { key: 'new', title: 'New Tab', run: onTab('Could not create tab', ({ entry }) => api.tabNew(entry.key, entry.machine, { sourceTabId: tabId })) },
        { key: 'close', title: 'Close', run: onTab('Could not close tab', () => api.tabClose(spaceKey, tabId)) },
      ];
    };
    const paneMenuItems = () => {
      const { spaceKey, tabKey, paneId, address } = menu.placement;
      const entry = currentSpace(spaceKey);
      const tab = entry && H.listTabs(entry).find(candidate => candidate.tabKey === tabKey)?.tab;
      const pane = tab && H.listPanes(tab.root).find(candidate => candidate.id === paneId);
      if (!pane || !address || H.paneAddress(entry.machine, pane) !== address) return [];
      const binding = { machine: entry.machine, spaceId: entry.space.id, tabId: tab.id, paneId, terminal: address };
      return [{ key: 'rename', title: 'Rename', run: () =>
        setRenameTarget({ kind: 'pane', binding, name: pane.title,
          terminal: H.terminalForAddress(world, address) ?? { address, id:pane.id } }) }];
    };
    const builtIn = menu?.target === 'space' ? spaceMenuItems() : menu?.target === 'tab' ? tabMenuItems() : [];
    const menuItems = menu && (menu.target === 'pane' || builtIn.length) ? [
      ...builtIn,
      ...api.getPluginMenu(menu.target, pluginPlacement),
      ...(menu.target === 'pane' ? paneMenuItems() : []),
      ...(contributions?.menu === menu && contributions.revision === pluginRevision ? contributions.items : []),
    ] : [];
    const showMenu = (event, target, placement) => {
      if (target === 'pane' && !placement.address && !api.getPluginMenu(target, placement).length) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = event.currentTarget.getBoundingClientRect();
      setMenu({
        id: ++nextMenuId.current,
        origin: target === 'pane' ? document.activeElement : event.currentTarget,
        target, placement,
        x: event.type === 'keydown' ? rect.left : event.clientX,
        y: event.type === 'keydown' ? rect.bottom : event.clientY,
      });
    };
    useEffect(() => {
      // Plugin registration may finish after the first workspace render.
      if (selectedView && activeTabKey && selectedView.tabKey !== activeTabKey) setSelectedView(null);
    }, [selectedView, activeTabKey]);
    useEffect(() => {
      if (!menu || overlayName) return;
      const controller = new AbortController();
      const items = [];
      api.loadPluginMenu(menu.target, pluginPlacement, controller.signal, (batch) => {
        if (controller.signal.aborted) return;
        items.push(...batch);
        setContributions({ menu, revision: pluginRevision, items: [...items] });
      });
      return () => controller.abort();
    }, [menu, overlayName, pluginRevision]);
    useEffect(() => {
      if (menu && (overlayName || !menuItems.length)) setMenu(null);
    }, [menu, Boolean(menuItems.length), overlayName]);
    useEffect(() => {
      if (!menu) return;
      const dismiss = () => setMenu(null);
      window.addEventListener('blur', dismiss);
      return () => window.removeEventListener('blur', dismiss);
    }, [menu]);
    const saveSidebar = (closed, width) => api.setSettings(closed
      ? { sidebarCollapsed: true }
      : { sidebarCollapsed: false, sidebarWidth: width });
    const openRenameSpace = (entry) => setRenameTarget({ kind: 'space', machine: entry.machine, id: entry.space.id, name: spaceTitle(entry.space) });
    const openRenameTab = (entry, tab) => setRenameTarget({ kind: 'tab', machine: entry.machine, spaceId: entry.space.id, id: tab.id, name: tabTitle(tab, H.listTabs(entry).findIndex(item => item.tab.id === tab.id)) });
    const openNewSpace = (machine) => {
      void api.spaceNew({ machine, inherit: true }).catch((error) =>
        api.notify({ title: 'Could not create Space', body: String(error), tone: 'error' }));
    };
    const activeSpace = active.spaceEntry;
    const unavailable = world.connected && view.activeSpace && !activeSpace;
    return html`<${HelperPlacement.Provider} value=${placementControls}><${AgentActivity.Provider} value=${activity}><${PluginMenu.Provider} value=${showMenu}><div className="plug-shell" ref=${shell}
      onMouseDownCapture=${() => { routedRightPress = false; }}
      onContextMenuCapture=${event => {
        // Windows dispatches contextmenu at release, potentially over a different pane or Space.
        if (!routedRightPress || event.button !== 2) return;
        routedRightPress = false;
        event.preventDefault();
        event.stopPropagation();
      }}>
      ${api.renderPluginPanels('agent.activity', { publishAgentActivity })}
      <${api.TerminalBackgroundGroup} scope="app">
      <${ResizableSidebar} className="plug-sidebar" collapsed=${!!settings.sidebarCollapsed}
        expandedWidth=${settings.sidebarWidth ?? 264} commit=${saveSidebar}
        render=${showRail => html`<${Sidebar}
          searchButton=${searchTools.map(searchTool => html`<${Button} key=${JSON.stringify([searchTool.pluginId, searchTool.contributionId, searchTool.itemId])} icon variant="ghost" className="plug-icon-btn"
            title=${searchTool.title} aria-label=${searchTool.title} aria-pressed=${sameView(searchTool, dock) || detached.some(entry => sameView(entry.view, searchTool) && entry.launcher?.visible)}
            onClick=${() => openTool(searchTool)}><${Icon} name=${searchTool.searchIcon} size=${15} /><//>`)}
          openHelper=${openHelper} shownHelper=${helper?.address}
          appUpdate=${appUpdate}
          collapsed=${showRail}
          retained=${retainedPeers}
          active=${active}
          onNewSpace=${openNewSpace}
          onRenameSpace=${openRenameSpace}
        />`} />
      <div className="plug-work">
        <div className="plug-topbar">
          <${TabBar} active=${displayed} reconnecting=${reconnecting} onRenameTab=${openRenameTab}
            selectedPlugin=${selectedPlugin}
            revealTab=${() => { setSelectedView(null); if (expanded || narrow) closeDock(); }} />
          ${reconnecting && html`<span role="status" className="plug-reconnecting">Reconnecting to ${last.machine}…</span>`}
          <div className="plug-topbar-drag plug-window-drag" aria-hidden="true" />
          <${WorkspaceTools} detached=${detached} views=${[...tools.filter(view => !searchTools.includes(view)), ...pluginTabs]} selected=${dock || selectedPlugin}
            open=${openTool} />
          <div className="plug-status-right">${api.renderPluginPanels('status.right')}</div>
        </div>
        <div className="plug-work-body">
          <div className="plug-work-row" ref=${workRow}><div className="plug-work-content" inert=${!!dock && (expanded || narrow)}>
          <div className="plug-terminal-workspace" inert=${!!selectedPlugin || reconnecting}
            style=${selectedPlugin ? { visibility: 'hidden' } : undefined}>
          ${displayed.tabEntry
            ? html`<${Workspace} active=${displayed} />`
            : unavailable
            ? html`<div className="plug-empty-state">
                <h2>Space unavailable</h2>
                <p>Plug will reopen this Space when it reconnects. You can also select another Space in the sidebar.</p>
              </div>`
            : html`<div className="plug-empty-state">
                <h2>${!world.connected ? 'Connecting to herdr-core…' : activeSpace ? 'No tabs in this space' : 'No spaces open'}</h2>
                <p>
                  ${!world.connected
                    ? `Waiting for the herdr-core endpoint${world.error ? `: ${world.error}` : ''}. Plug keeps retrying automatically.`
                    : activeSpace
                    ? 'This space has no tabs yet. Create a tab to start a terminal here.'
                    : 'Create a Space here, or open herdr-app against the same core to share Spaces and terminals through the herdr-app document.'}
                </p>
                ${world.connected
                  ? activeSpace
                    ? html`<${Button} variant="primary" onClick=${() => void api.tabNew(activeSpace.key, activeSpace.machine)}>New tab<//>`
                    : html`<${Button} variant="primary" onClick=${() => openNewSpace(null)}>New space<//>`
                  : null}
                ${!world.connected && world.error ? html`<${Button} onClick=${() => void api.dispatchAction('mod.reload')}>Reload mods<//>` : null}
              </div>`}
          </div>
          ${selectedPlugin ? html`<div className="plug-plugin-tab-view" role="tabpanel" ref=${panelRef} tabIndex="-1">
            ${api.renderPluginPanels('workspace.tab', activePlacement(active), selectedPlugin)}
          </div>` : null}
          </div>
          ${[...hiddenTools, ...detached.map(entry => entry.view), ...(dock ? [dock] : [])].map(view => html`
            <${RightDock} key=${JSON.stringify([view.pluginId, view.contributionId, view.itemId])}
              panelRef=${view === dock ? panelRef : null} view=${view} narrow=${narrow} active=${active}
              hidden=${view !== dock} setDetached=${(focus, restore, launcher) => setDetached(view, focus, restore, launcher)}
              expanded=${view === dock && expanded} expand=${expand} close=${closeDock} />`)}
          </div>
          ${bottom.length ? html`<details className="plug-plugin-bottom" open><summary>Plugin panels</summary>
            <div className="plug-plugin-bottom-content">${bottom}</div>
          </details>` : null}
        </div>
      </div>
      </${api.TerminalBackgroundGroup}>
      ${helper && !peek.inline && html`<${HelperPeek} key=${helper.address} terminal=${helper}
        close=${() => { if (!pending) setPeek(null); }} pending=${pending} error=${placementError}
        destination=${destination} canShow=${canShow} canSplit=${canSplit}
        place=${place => changePlacement(helper, place, destination, active.tabEntry, active.pane)} />`}
      <${SearchOverlays} revealWorkspace=${() => { setSelectedView(null); closeDock(); }} />
      ${overlayView?.unframed ? overlayViews : overlayViews.length ? html`<div className="plug-overlay" onKeyDown=${(event) => {
        if (event.key !== 'Tab') return;
        const items = [...event.currentTarget.querySelectorAll('button, input, textarea, select, a[href], [tabindex="0"]')]
          .filter((element) => !element.disabled && element.getClientRects().length);
        const index = items.indexOf(document.activeElement);
        if (index < 0 || (event.shiftKey ? index === 0 : index === items.length - 1)) {
          event.preventDefault();
          items[event.shiftKey ? items.length - 1 : 0]?.focus();
        }
      }} onMouseDown=${(e) => {
        if (e.target === e.currentTarget) api.openOverlay(null);
      }}>
        <section className="plug-modal" role="dialog" aria-modal="true"
          aria-label=${overlayTitle}
          data-plug-overlay-focus tabIndex="-1">
          <div className="plug-plugin-modal-head">
            <strong>${overlayTitle}</strong>
            <${Button} variant="small" onClick=${() => api.openOverlay(null)}>Close<//>
          </div>
          <div className="plug-plugin-modal-body">${overlayViews}</div>
        </section>
      </div>` : null}
      ${menu && menuItems.length && !overlayName ? html`<div className="plug-overlay plug-context-menu"
        onPointerDown=${(event) => { if (event.target === event.currentTarget) closeMenu(); }}>
        <${ContextMenuLevel} key=${menu.id} anchor=${menu} items=${menuItems} closeAll=${closeMenu}
          focusOnOpen=${true} keepAnchor=${menu.target === 'space'}
          label=${menu.target === 'space' ? 'Space actions' : menu.target === 'tab' ? 'Tab actions' : 'Plugin actions'} />
      </div>` : null}
      ${overlayName === 'space-folder' ? html`<${NewSpaceModal} initialMachine=${active.machine || ''} onClose=${() => api.openOverlay(null)} />` : null}
      ${renameTarget ? html`<${renameTarget.kind === 'pane' ? PaneRename : RenameModal} target=${renameTarget} onClose=${() => setRenameTarget(null)} />` : null}
      ${closeTarget ? html`<${ConfirmSpaceClose} entry=${closeTarget} close=${() => setCloseTarget(null)} />` : null}
    </div></${PluginMenu.Provider}></${AgentActivity.Provider}></${HelperPlacement.Provider}>`;
  }

  DefaultLayout.inputBoundary = (address, key) => {
    const terminal = H.terminalForAddress(api.getState().world, address);
    if (terminal?.state !== 'live') return;
    // Core reports the editor even when the foreground leader is its launcher
    // (cmd.exe for codex.cmd, node.exe for the npm entry point).
    const app = terminal.status?.app;
    const start = key === 'Home';
    // Bound each gesture to one write. Codex crosses one hard newline per
    // Ctrl+A/E at a line edge. Claude needs a word motion across the break.
    if (app === 'codex') return (start ? '\x01' : '\x05').repeat(256);
    if (app === 'claude-code')
      return (start ? '\x01\x1bb' : '\x05\x1bf').repeat(256) + (start ? '\x01' : '\x05');
  };
  DefaultLayout.paneInput = (target, rightClick) => {
    const world = api.getState().world;
    const key = inputKey(world, H.terminalForAddress(world, target.terminal), target.paneId);
    if (!key) return false;
    if (rightClick === 'default') rightClicks.delete(key);
    else rightClicks.set(key, rightClick);
    return true;
  };
  DefaultLayout.agentView = (method, params, signal) => {
    if (method === 'agent.view.set') replaceView(compileAgentView(params), signal);
    else if (params.source == null || compileAgentView(params).source === agentView?.source) clearView();
    return { active: !!agentView, source: agentView?.source ?? null, label: agentView?.label ?? null };
  };
  DefaultLayout.effectiveArrangement = applyLocalLayout;
  DefaultLayout.paneRects = (key) => {
    const workspace = [...document.querySelectorAll('[data-plug-tab-key]')].find((el) => el.dataset.plugTabKey === key);
    return [...(workspace?.querySelectorAll('[data-plug-pane-id]') ?? [])].flatMap((el) => {
      const { left, right, top, bottom, width, height } = el.getBoundingClientRect();
      return width > 0 && height > 0 ? [{ id: el.dataset.plugPaneId, left, right, top, bottom }] : [];
    });
  };
  return DefaultLayout;
}
