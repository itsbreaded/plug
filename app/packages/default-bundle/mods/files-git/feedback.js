// One insertion path for source, review and notes. Never use hc send or append Enter.
export function feedback(ctx) {
  const api = ctx.api;
  function target(address = api.getActiveAddress()) {
    const world = api.getState().world;
    const terminal = world.terminals.find(t => t.address === address && t.state === 'live');
    if (!world.connected || !terminal) return null;
    return { address, created: terminal.created_ms, core: world.coreId };
  }
  async function deliver(text, destination) {
    try {
      if (destination === undefined) {
        if (!(await api.bridge.writeClipboardText(text)).ok) throw Error('Clipboard unavailable');
        return true;
      }
      const live = destination && target(destination.address);
      if (!live || live.created !== destination.created || live.core !== destination.core)
        throw Error('Terminal unavailable or replaced');
      // Escape literal line breaks outside bracketed-paste mode so a shell
      // cannot interpret a multiline selection as a series of commands.
      const clean = text.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '');
      const paste = api.bridge.acceptsBracketedPaste(live.address)
        ? '\x1b[200~' + clean + '\x1b[201~'
        : clean.replace(/\n/g, '\\n').replace(/\t/g, '    ');
      const bytes = new TextEncoder().encode(paste);
      if (bytes.length > 128 * 1024) throw Error('Selection is too large. Copy it instead.');
      if (!(await api.bridge.sendInput(live.address, bytes)).ok) throw Error('Terminal rejected the text');
      return true;
    } catch (error) {
      ctx.notify(destination === undefined ? 'Copy failed' : 'Insert failed', error.message);
      return false;
    }
  }
  return { deliver, target };
}

export function reference(path, range, text) {
  const start = range.startLineNumber;
  const end = Math.max(start, range.endLineNumber - Number(range.endColumn === 1));
  const at = path + ':' + start + (end > start ? '-' + end : '');
  return text ? at + '\n' + text : at;
}

export function feedbackActions(view, path, feedback) {
  const actions = [];
  for (const insert of [false, true]) {
    for (const selection of [false, true]) {
      const name = (insert ? 'insert' : 'copy') + (selection ? 'Selection' : 'Reference');
      actions.push(view.addAction({
        id: 'plug.' + name,
        label: (insert ? 'Insert ' : 'Copy ') + (selection ? 'Selection with Location' : 'File Reference') +
          (insert ? ' into Terminal' : ''),
        precondition: selection ? 'editorHasSelection' : undefined,
        contextMenuGroupId: '2_feedback',
        contextMenuOrder: actions.length + 1,
        async run() {
          const range = view.getSelection();
          const text = selection ? view.getModel().getValueInRange(range) : '';
          await feedback.deliver(reference(path, range, text), insert ? feedback.target() : undefined);
        },
      }));
    }
  }
  return () => actions.forEach(action => action.dispose());
}
