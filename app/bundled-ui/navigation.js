import { forms } from './forms.js';

export function moveIndex(index, key, length) {
  if (!length) return -1;
  if (key === 'down') return index < 0 ? 0 : (index + 1) % length;
  return index < 0 ? length - 1 : (index + length - 1) % length;
}

// Headless so a virtual viewport and a short native list share keyboard and pointer behavior.
export function searchPicker({ items, query = '', text, index, move, choose, close, wrap = true }) {
  const needle = query.trim().toLowerCase();
  const matches = needle ? items.filter(item => text(item).toLowerCase().includes(needle)) : items;
  function key(name) {
    if (name === 'escape') close();
    else if (name === 'enter') choose(matches[index]);
    else if (name === 'up' || name === 'down') {
      const next = wrap ? moveIndex(index, name, matches.length)
        : Math.min(matches.length - 1, Math.max(0, index + (name === 'up' ? -1 : 1)));
      if (next >= 0) move(next);
    } else return false;
    return true;
  }
  return {
    matches, key,
    onKeyDown(event) {
      if (event.nativeEvent?.isComposing || !key(event.key.toLowerCase().replace(/^arrow/, ''))) return;
      event.preventDefault();
      event.stopPropagation();
    },
    option(i) {
      return { role: 'option', 'aria-selected': i === index,
        onMouseDown: event => event.preventDefault(), onClick: () => choose(matches[i]) };
    },
  };
}

export function pickerStyle(palette, { left, top, width, position = 'absolute' }, limit = 340) {
  return {
    display: 'flex', flexDirection: 'column', position, left, top, width,
    maxHeight: typeof top === 'number' ? 'min(' + limit + 'px, calc(100% - ' + (top + 8) + 'px))' : limit,
    maxWidth: '100%', overflowY: 'auto', overscrollBehavior: 'contain',
    border: '1px solid ' + palette.border, borderRadius: 6, boxShadow: '0 4px 14px var(--plug-shadow)',
    background: palette.popover ?? palette.raised, color: palette.foreground, fontSize: 12, fontWeight: 400, padding: 6, gap: 4,
  };
}


// Rows are flattened by the consumer. Keep scroll offsets in the original list,
// including loading, error and separator rows that cannot receive the cursor.
export function treeKey(key, { rows, cursor, id, parent, expanded, open, move, selectable }) {
  const items = rows.filter(selectable);
  const index = items.findIndex(row => id(row) === cursor);
  const current = items[index];
  let next;
  if (key === 'up' || key === 'down') next = items[moveIndex(index, key, items.length)];
  else if (!current) return false;
  else if (key === 'enter' || (key === 'left' && expanded(current) === true) ||
      (key === 'right' && expanded(current) === false)) {
    open(current);
    return true;
  } else if (key === 'left') next = items.find(row => id(row) === parent(current));
  else if (key === 'right' && items[index+1] && parent(items[index+1]) === cursor) next = items[index+1];
  if (!next) return false;
  move(id(next), rows.indexOf(next));
  return true;
}

export function navigation(React) {
  const h = React.createElement;
  const { Button } = forms(React);
  function Toolbar({ label, style, ...props }) {
    return h('div', { role: 'group', 'aria-label': label, ...props,
      style: { display: 'flex', minHeight: 30, paddingInline: 7, gap: 3, flexWrap: 'wrap',
        alignItems: 'center', flex: 'none', ...style } });
  }
  function Breadcrumb({ path, fallback, ...props }) {
    return h(Button, { variant: 'ghost', className: 'plug-breadcrumb', ...props },
      path.length ? path.join('  /  ') : fallback);
  }
  return { Toolbar, Breadcrumb };
}

export const navigationCss = `
.plug-btn.plug-breadcrumb { display:block; overflow:hidden; text-overflow:ellipsis; text-align:left; font-size:11px; padding:2px 9px; }
`;
