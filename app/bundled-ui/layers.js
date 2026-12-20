export const layerCss = `
/* Native drag regions swallow the outside press before it reaches the page. */
.plug-window-drag { -webkit-app-region:drag; }
body:has(.plug-overlay, :popover-open:not([role=tooltip]), dialog[open], [data-plug-outside-dismiss]) .plug-window-drag { -webkit-app-region:no-drag; }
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
.plug-menu { position:fixed; inset:auto; margin:0; grid-auto-rows:max-content; min-width:min(152px,90vw); max-width:min(280px,90vw); max-height:50vh; overflow:auto; padding:3px; border:1px solid var(--plug-border); border-radius:6px; background:var(--plug-chrome); color:var(--plug-foreground); box-shadow:0 5px 16px var(--plug-shadow); text-transform:none; letter-spacing:normal; font-weight:400; user-select:none; -webkit-app-region:no-drag; }
.plug-menu:not([popover]), .plug-menu:popover-open { display:grid; }
.plug-menu-item { display:flex; align-items:center; gap:7px; min-height:26px; padding:4px 9px; border:0; border-radius:3px; background:transparent; color:var(--plug-foreground); font:inherit; font-size:12px; line-height:16px; text-align:left; cursor:pointer; overflow-wrap:anywhere; }
.plug-menu-item:disabled { color:var(--plug-muted); cursor:default; }
.plug-menu-item.danger { color:var(--plug-danger); }
.plug-menu-item:not(:disabled):hover, .plug-menu-item:focus-visible, .plug-menu-item[aria-expanded="true"] { background:var(--plug-hover); }
.plug-menu-item:focus-visible { outline:none; box-shadow:inset 2px 0 var(--plug-accent); }
.plug-menu[popover] .plug-menu-item:is([aria-checked=true],[aria-pressed=true]) { background:var(--plug-selected); }
.plug-menu[popover] .plug-menu-item:is([aria-checked=true],[aria-pressed=true])::after { content:'✓'; margin-left:auto; color:var(--plug-accent); }
.plug-dialog { background:var(--plug-raised); color:var(--plug-foreground); border:1px solid var(--plug-border); padding:0; border-radius:7px; box-shadow:0 8px 26px var(--plug-shadow); }
.plug-dialog::backdrop { background:var(--plug-scrim); }
.plug-dialog.menu::backdrop { background:transparent; }
`;

const instances = new WeakMap();
export function layers(React) {
  if (instances.has(React)) return instances.get(React);
  const element = (tag, base) => ({ className = '', ...props }) =>
    React.createElement(tag, { ...props, className: (base + ' ' + className).trim() });
  const Menu = element('div', 'plug-menu');
  const MenuItem = element('button', 'plug-menu-item');

  // The caller owns the open state so an action can hand off to a second popup.
  function ActionMenu({ label, anchor, place, onDismiss, children, ...props }) {
    const ref = React.useRef(null);
    const dismiss = React.useRef(onDismiss);
    dismiss.current = onDismiss;
    React.useLayoutEffect(() => {
      const menu = ref.current;
      const win = menu.ownerDocument.defaultView;
      menu.showPopover();
      const stop = place(menu, anchor);
      (menu.querySelector('button:enabled') || menu).focus({ preventScroll:true });
      const close = () => dismiss.current();
      win.addEventListener('blur', close);
      return () => {
        win.removeEventListener('blur', close);
        stop();
        if (menu.matches(':popover-open')) menu.hidePopover();
      };
    }, [anchor, place]);
    return React.createElement(Menu, {
      ref, role:'menu', 'aria-label':label, tabIndex:-1, popover:'manual',
      onMouseDown:event => event.stopPropagation(), onWheel:event => event.stopPropagation(),
      onKeyDown:event => {
        if (event.key !== 'Escape' && event.key !== 'Tab') return menuKey(event);
        event.preventDefault();
        event.stopPropagation();
        onDismiss();
      }, ...props,
    }, React.Children.map(children, item =>
      item?.type === MenuItem ? React.cloneElement(item, { role:'menuitem', type:'button' }) : item));
  }

  function Dropdown({ label, title = label, triggerLabel = label, triggerClass, className, icon, children }) {
    const id = React.useId();
    const trigger = React.useRef(null);
    const popup = React.useRef(null);
    const [open, setOpen] = React.useState(false);
    function position() {
      const menu = popup.current;
      if (!menu?.matches(':popover-open') || !trigger.current) return;
      const win = menu.ownerDocument.defaultView;
      const anchor = trigger.current.getBoundingClientRect();
      const { width, height } = menu.getBoundingClientRect();
      const below = anchor.bottom + 4;
      const top = below + height <= win.innerHeight - 4 ? below : anchor.top - height - 4;
      menu.style.left = Math.max(4, Math.min(anchor.right - width, win.innerWidth - width - 4)) + 'px';
      menu.style.top = Math.max(4, top) + 'px';
    }
    React.useEffect(() => {
      if (!open) return;
      const menu = popup.current;
      const win = menu.ownerDocument.defaultView;
      const dismiss = () => menu.hidePopover();
      const observer = new win.ResizeObserver(position);
      observer.observe(menu);
      win.addEventListener('resize', position);
      win.addEventListener('blur', dismiss);
      return () => {
        observer.disconnect();
        win.removeEventListener('resize', position);
        win.removeEventListener('blur', dismiss);
      };
    }, [open]);
    function close() {
      popup.current.hidePopover();
      trigger.current.focus({ preventScroll:true });
    }
    function toggle(event) {
      event.preventDefault();
      const menu = popup.current;
      if (menu.matches(':popover-open')) return close();
      menu.showPopover({ source:trigger.current });
      position();
      const current = menu.querySelector('button:enabled:is([aria-checked=true],[aria-pressed=true])');
      (current || menu.querySelector('button:enabled'))?.focus();
    }
    return React.createElement(React.Fragment, null,
      React.createElement('button', {
        ref:trigger, type:'button', className:triggerClass, title, popoverTarget:id,
        'aria-label':triggerLabel, 'aria-haspopup':'menu', 'aria-expanded':open, 'aria-controls':id,
        onClick:toggle,
      }, icon),
      React.createElement(Menu, {
        ref:popup, id, role:'menu', popover:'auto', 'aria-label':label, className,
        onToggle:event => setOpen(event.newState === 'open'),
        onClickCapture:event => { if (event.target.closest('button:enabled')) close(); },
        onKeyDown:event => {
          if (event.key === 'Tab') return close();
          if (event.key !== 'Escape') return menuKey(event);
          event.preventDefault();
          event.stopPropagation();
          close();
        },
      }, children));
  }
  const ui = { ActionMenu, Dialog: element('dialog', 'plug-dialog'), Menu, MenuItem, Dropdown };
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
