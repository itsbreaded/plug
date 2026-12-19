export const layerCss = `
.plug-overlay { position:fixed; inset:0; z-index:900; display:flex; align-items:flex-start; justify-content:center; background:var(--plug-scrim); padding:8vh 16px 16px; }
.plug-overlay.center { align-items:center; padding-top:16px; }
.plug-modal { width:min(780px, 100%); max-height:84vh; display:flex; flex-direction:column; border-radius:10px; border:1px solid var(--plug-border); background:var(--plug-surface); color:var(--plug-foreground); box-shadow:0 24px 60px var(--plug-shadow); overflow:hidden; }
.plug-modal:focus { outline:none; }
.plug-modal.narrow { width:min(480px, 100%); }
.plug-modal-head { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:11px 14px; border-bottom:1px solid var(--plug-border); background:var(--plug-raised); }
.plug-modal-title { font-size:13px; font-weight:600; }
.plug-modal-close { border:none; background:transparent; color:var(--plug-muted); cursor:pointer; font-size:18px; line-height:1; padding:0 3px; border-radius:5px; }
.plug-modal-close:hover { background:var(--plug-hover); color:var(--plug-foreground); }
.plug-modal-body { flex:1; min-height:0; overflow:auto; padding:14px; display:flex; flex-direction:column; gap:14px; }
.plug-modal-foot { display:flex; justify-content:flex-end; gap:8px; padding:10px 14px; border-top:1px solid var(--plug-border); background:var(--plug-raised); }
.plug-menu-item { display:flex; align-items:center; gap:7px; min-height:26px; padding:4px 9px; border:0; border-radius:3px; background:transparent; color:var(--plug-foreground); font:inherit; font-size:12px; line-height:16px; text-align:left; cursor:pointer; }
.plug-menu-item:disabled { color:var(--plug-muted); cursor:default; }
.plug-menu-item.danger { color:var(--plug-danger); }
.plug-menu-item:not(:disabled):hover, .plug-menu-item:focus-visible, .plug-menu-item[aria-expanded="true"] { background:var(--plug-hover); }
.plug-menu-item:focus-visible { outline:none; box-shadow:inset 2px 0 var(--plug-accent); }
.plug-dialog { background:var(--plug-raised); color:var(--plug-foreground); border:1px solid var(--plug-border); padding:0; border-radius:7px; box-shadow:0 8px 26px var(--plug-shadow); }
.plug-dialog::backdrop { background:var(--plug-scrim); }
.plug-dialog.menu::backdrop { background:transparent; }
`;

const instances = new WeakMap();
export function layers(React) {
  if (instances.has(React)) return instances.get(React);
  const element = (tag, base) => ({ className = '', ...props }) =>
    React.createElement(tag, { ...props, className: (base + ' ' + className).trim() });
  const ui = { Dialog: element('dialog', 'plug-dialog'), MenuItem: element('button', 'plug-menu-item') };
  instances.set(React, ui);
  return ui;
}

export function menuKey(event, beforeMove) {
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return false;
  const menu = event.currentTarget;
  const buttons = [...menu.querySelectorAll('button:not(:disabled)')];
  const index = buttons.indexOf(menu.ownerDocument.activeElement);
  const last = buttons.length - 1;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? last
    : event.key === 'ArrowDown' ? (index + 1) % buttons.length
    : index <= 0 ? last : index - 1;
  beforeMove?.();
  buttons[next]?.focus();
  event.preventDefault();
  event.stopPropagation();
  return true;
}
