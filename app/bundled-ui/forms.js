// Native elements preserve form submission, refs, focus and the host tooltip service.
const instances = new WeakMap();
export function forms(React) {
  if (instances.has(React)) return instances.get(React);
  const control = (tag, base) => function Control({ className, ...props }) {
    return React.createElement(tag, { ...props, className: [base, className].filter(Boolean).join(' ') });
  };
  const Field = control('input', 'plug-input');
  const Select = control('select', 'plug-select');
  const SettingsRow = control('label', 'plug-appearance-row');
  function activate(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    // Let the browser click once, without also activating the containing list row.
    event.stopPropagation();
    if (event.repeat) event.preventDefault();
  }
  function Button({ type = 'button', pending, disabled, className, variant, icon, ...props }) {
    return React.createElement('button', {
      type, onKeyDown: activate, 'aria-label': icon && typeof props.title === 'string' ? props.title : undefined,
      disabled: disabled || pending, 'aria-busy': pending || undefined, ...props,
      className: ['plug-btn', variant, icon && 'plug-square', className].filter(Boolean).join(' '),
    });
  }
  const ui = { Field, Select, SettingsRow, Button };
  instances.set(React, ui);
  return ui;
}

export const formCss = `
.plug-settings-pad { padding:13px; display:grid; gap:12px; grid-template-columns:minmax(0,1fr); }
.plug-field { display:flex; flex-direction:column; gap:5px; }
:is(.plug-input,.plug-select,.plug-btn) { box-sizing:border-box; min-width:0; margin:0; font-family:var(--plug-font-ui); line-height:16px; }
.plug-settings-actions { display:flex; gap:8px; align-items:center; justify-content:flex-end; flex-wrap:wrap; }
.plug-settings-actions input { flex:1 1 130px; min-width:0; }
.plug-settings-actions .plug-hint { margin-right:auto; flex:1 1 180px; }
.plug-appearance-row { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:7px 13px; min-height:41px; color:var(--plug-foreground); font-size:12px; }
.plug-appearance-row + .plug-appearance-row { border-top:1px solid var(--plug-border); }
.plug-appearance-row .plug-select { max-width:240px; width:65%; min-width:0; padding-block:6px; }
.plug-appearance-row:has(input:disabled) { opacity:.55; }
.plug-appearance-row:has(input:enabled) { cursor:pointer; }
.plug-appearance-row input[type=checkbox] { appearance:none; flex:none; box-sizing:border-box; width:30px; height:17px; border-radius:12px; background:var(--plug-border); padding:3px; margin:0; cursor:inherit; }
.plug-appearance-row input[type=checkbox]::before { content:''; display:block; width:11px; height:11px; border-radius:50%; background:var(--plug-foreground); }
.plug-appearance-row input[type=checkbox]:checked { background:var(--plug-accent); }
.plug-appearance-row input[type=checkbox]:checked::before { transform:translateX(13px); background:var(--plug-background); }
.plug-appearance-row input:focus-visible { outline:2px solid var(--plug-accent); outline-offset:3px; }
.plug-hint { font-size:10px; color:var(--plug-dim); line-height:1.45; }
.plug-input, .plug-select, .plug-textarea { width:100%; padding:7px 9px; border-radius:6px; border:1px solid var(--plug-border); background:var(--plug-background); color:var(--plug-foreground); outline:none; font-size:12px; }
.plug-input:focus, .plug-select:focus, .plug-textarea:focus { border-color:var(--plug-accent); }
.plug-form-row { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
:is(.plug-btn,.plug-icon-btn) { display:inline-flex; align-items:center; justify-content:center; gap:6px; padding:6px 11px; border-radius:6px; border:1px solid var(--plug-border); background:var(--plug-raised); color:var(--plug-foreground); cursor:pointer; font-size:12px; white-space:nowrap; }
.plug-btn:where(:enabled):hover { background:var(--plug-hover); }
.plug-btn:disabled { opacity:.55; cursor:not-allowed; filter:none; }
.plug-btn.primary { background:var(--plug-accent); border-color:var(--plug-accent); color:var(--plug-background); font-weight:600; }
.plug-btn.primary:enabled:hover { filter:brightness(1.08); }
.plug-btn.danger { border-color:color-mix(in srgb, var(--plug-danger) 60%, var(--plug-border)); color:var(--plug-danger); }
.plug-btn.small { padding:3px 8px; font-size:11px; }
:is(.plug-btn.ghost,.plug-icon-btn) { background:transparent; border-color:transparent; color:var(--plug-muted); }
:is(.plug-btn.ghost,.plug-icon-btn):enabled:hover { background:var(--plug-hover); color:var(--plug-foreground); }
.plug-input::placeholder { color:var(--plug-dim); opacity:1; }
:is(.plug-input,.plug-select):where(:enabled:hover:not(:focus)) { border-color:var(--plug-muted); }
:is(.plug-input,.plug-select)[aria-invalid=true] { border-color:var(--plug-danger); }
:is(.plug-input,.plug-select):disabled { opacity:.55; cursor:not-allowed; }
:is(.plug-btn,.plug-icon-btn):focus-visible { outline:2px solid var(--plug-accent); outline-offset:-2px; }
.plug-btn.primary:focus-visible { outline-color:var(--plug-background); outline-offset:-4px; }
.plug-btn[aria-busy=true] { cursor:progress; }
.plug-btn:is(:enabled:active,[aria-pressed=true],[data-selected=true]) { background:var(--plug-selected); border-color:var(--plug-accent); color:var(--plug-foreground); }
.plug-btn.compact { flex:none; height:26px; padding:0 6px; }
:is(.plug-btn.plug-square,.plug-icon-btn) { width:26px; height:26px; padding:0; }
.plug-btn.danger:enabled:hover { background:color-mix(in srgb,var(--plug-danger) 13%,transparent); color:var(--plug-danger); }
.plug-btn.ghost.danger { border-color:transparent; }
.plug-input.compact { height:27px; padding:0 6px; }
`;
