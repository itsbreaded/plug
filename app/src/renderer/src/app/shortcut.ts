function codeToKey(code: string, fallback: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return code.slice(6);
  const map: Record<string, string> = {
    Minus: 'minus',
    Equal: 'equal',
    Comma: 'comma',
    Period: 'period',
    Slash: 'slash',
    Backslash: 'backslash',
    Semicolon: 'semicolon',
    Quote: 'quote',
    BracketLeft: '[',
    BracketRight: ']',
    Backquote: '`',
    Space: 'space',
    Tab: 'tab',
    Enter: 'enter',
    Escape: 'esc',
    Backspace: 'backspace',
    Delete: 'delete',
    Insert: 'insert',
    Home: 'home',
    End: 'end',
    PageUp: 'pageup',
    PageDown: 'pagedown',
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
  };
  if (map[code]) return map[code];
  if (/^F[0-9]{1,2}$/.test(code)) return code.toLowerCase();
  return fallback.toLowerCase();
}

export function isModifierKey(key: string): boolean {
  return (
    key === 'Shift' ||
    key === 'Control' ||
    key === 'Alt' ||
    key === 'Meta' ||
    key === 'CapsLock'
  );
}

export function chordFromEvent(event: KeyboardEvent): string | null {
  if (isModifierKey(event.key) || event.isComposing) return null;
  const code = event.code || '';
  if (
    [
      'ControlLeft',
      'ControlRight',
      'AltLeft',
      'AltRight',
      'ShiftLeft',
      'ShiftRight',
      'MetaLeft',
      'MetaRight',
    ].includes(code)
  ) {
    return null;
  }
  const parts: string[] = [];
  if (event.ctrlKey) parts.push('ctrl');
  if (event.altKey) parts.push('alt');
  if (event.shiftKey) parts.push('shift');
  if (event.metaKey) parts.push('meta');
  const key = codeToKey(code, event.key);
  if (!key || ['ctrl', 'alt', 'shift', 'meta'].includes(key)) return null;
  parts.push(key);
  return parts.join('-');
}
