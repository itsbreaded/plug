// Restore shrinks an expanded panel. Dock brings a separate window back.
const icons = {
  expand: 'M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9',
  restore: 'M13.5 6.5h-4v-4M2.5 9.5h4v4M9.5 6.5 14 2M6.5 9.5 2 14',
  detach: 'M10 5H4v15h15v-6M13 3h8v8M21 3 10 14',
  dock: 'M3 4h18v16H3zM14 4v16M5 12h6m-3-3 3 3-3 3',
};

export function panelIcon(React, action) {
  const zoom = action === 'expand' || action === 'restore';
  const size = zoom ? 14 : 15;
  return React.createElement('svg', {
    'data-panel-icon':action, 'aria-hidden':true, focusable:false,
    width:size, height:size, viewBox:zoom ? '0 0 16 16' : '0 0 24 24',
    fill:'none', stroke:'currentColor', strokeWidth:zoom ? 1.3 : 1.8,
    strokeLinecap:zoom ? 'round' : 'butt',
  }, React.createElement('path', { d:icons[action] }));
}
