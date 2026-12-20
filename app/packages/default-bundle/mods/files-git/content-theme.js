// Chromium resolves the same CSS color grammar as the host, including percentages and alpha.
const cache = new WeakMap();
function colors(element) {
  const doc = element.ownerDocument;
  const style = doc.defaultView.getComputedStyle(element);
  const names = ['background','foreground','raised','border','accent','muted','hover','selected','warning','danger','done'];
  const values = names.map(name => style.getPropertyValue('--plug-' + name).trim());
  const key = style.colorScheme + values.join('|');
  const previous = cache.get(doc);
  if (previous?.key === key) return previous.colors;
  const ctx = doc.createElement('canvas').getContext('2d');
  const result = { scheme: style.colorScheme };
  names.forEach((name, i) => {
    ctx.fillStyle = values[i];
    const color = ctx.fillStyle;
    if (color.startsWith('#')) result[name] = color;
    else {
      const [r,g,b,a = 1] = color.match(/[\d.]+/g).map(Number);
      result[name] = '#' + [r,g,b,Math.round(a * 255)].map(n => n.toString(16).padStart(2,'0')).join('');
    }
  });
  cache.set(doc, { key, colors: result });
  return result;
}

export function lightSurface(element) {
  const { scheme, background } = colors(element);
  if (scheme === 'light' || scheme === 'dark') return scheme === 'light';
  const [r,g,b] = background.slice(1).match(/../g).map(pair => parseInt(pair,16));
  return .299*r + .587*g + .114*b >= 128;
}

export function editorTheme(element) {
  const { background, foreground, raised, border, accent, muted, hover, selected, warning, danger, done } = colors(element);
  const tint = (color, alpha) => color.slice(0,7) + alpha;
  return {
    base: lightSurface(element) ? 'vs' : 'vs-dark', inherit: true, rules: [],
    colors: {
      'editor.background': '#00000000', 'editor.foreground': foreground, 'editorGutter.background': '#00000000',
      // Pinned lines must cover the scrolling text underneath them.
      'editorStickyScroll.background': background, 'editorStickyScrollGutter.background': background,
      'editorLineNumber.foreground': muted, 'editorLineNumber.activeForeground': foreground,
      'editorCursor.foreground': accent, 'focusBorder': accent, 'editor.lineHighlightBackground': hover,
      'editor.selectionBackground': selected, 'editor.inactiveSelectionBackground': tint(accent,'33'),
      'editor.findMatchBackground': tint(warning,'66'), 'editor.findMatchBorder': warning,
      'editor.findMatchHighlightBackground': tint(warning,'33'),
      'editorWidget.background': raised, 'editorWidget.foreground': foreground, 'editorWidget.border': border,
      'input.background': background, 'input.foreground': foreground, 'input.border': border,
      'editorError.foreground': danger, 'editorWarning.foreground': warning, 'editorInfo.foreground': accent,
      'editorGutter.addedBackground': done, 'editorGutter.deletedBackground': danger, 'editorGutter.modifiedBackground': accent,
      'diffEditor.insertedTextBackground': tint(done,'40'), 'diffEditor.removedTextBackground': tint(danger,'40'),
      'diffEditor.insertedLineBackground': tint(done,'20'), 'diffEditor.removedLineBackground': tint(danger,'20'),
      'diffEditorGutter.insertedLineBackground': tint(done,'40'), 'diffEditorGutter.removedLineBackground': tint(danger,'40'),
    },
  };
}
