import { forms } from './forms.js';

// Restore shrinks an expanded panel. Dock brings a separate window back.
const icons = {
  expand: 'M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9',
  restore: 'M13.5 6.5h-4v-4M2.5 9.5h4v4M9.5 6.5 14 2M6.5 9.5 2 14',
  detach: 'M10 5H4v15h15v-6M13 3h8v8M21 3 10 14',
  dock: 'M3 4h18v16H3zM14 4v16M5 12h6m-3-3 3 3-3 3',
  close: 'M18 6 6 18M6 6l12 12',
  refresh: 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5',
};

export function panelIcon(React, action) {
  const zoom = action === 'expand' || action === 'restore';
  const windowAction = action === 'detach' || action === 'dock';
  const size = windowAction ? 15 : action === 'close' ? 13 : 14;
  return React.createElement('svg', {
    'data-panel-icon':action, 'aria-hidden':true, focusable:false,
    width:size, height:size, viewBox:zoom ? '0 0 16 16' : '0 0 24 24',
    fill:'none', stroke:'currentColor', strokeWidth:zoom ? 1.3 : windowAction ? 1.8 : 2,
    strokeLinecap:windowAction ? 'butt' : 'round', strokeLinejoin:windowAction || zoom ? 'miter' : 'round',
  }, React.createElement('path', { d:icons[action] }));
}

const labels = {
  refresh:'Refresh', detach:'Detach Window', dock:'Dock Window',
  expand:'Expand', restore:'Restore panel', close:'Close',
};
const instances = new WeakMap();
export function panelControls(React) {
  if (instances.has(React)) return instances.get(React);
  const { Button } = forms(React);
  function PanelToolbar({ className = '', ...props }) {
    return React.createElement('div', { ...props, className:('plug-panel-toolbar ' + className).trim() });
  }
  function PanelButton({ action, label = labels[action], tooltip = true, ...props }) {
    return React.createElement(Button, {
      'aria-label':label, title:tooltip ? label : undefined, ...props,
      icon:true, variant:action === 'close' ? 'ghost compact danger' : 'ghost compact',
      'data-selected':action === 'restore' || undefined,
    }, panelIcon(React, action));
  }
  const ui = { PanelToolbar, PanelButton };
  instances.set(React, ui);
  return ui;
}
