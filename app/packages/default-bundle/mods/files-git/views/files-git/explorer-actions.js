// This function executes with Node on the same machine as the Explorer root.
// Pass all user input as a single argv value, never as executable source.
function hostFileAction() {
  const fs = require('node:fs');
  const path = require('node:path');
  const { root, folder, file, action, name, expected } = JSON.parse(process.argv[1]);
  function checkName(value) {
    if (!value || /[\\/\x00-\x1f]/.test(value) || /^(\.git|\.\.?)$/i.test(value) ||
        (process.platform === 'win32' && (/[. ]$|[:*?"<>|]/.test(value) ||
          /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(value))))
      throw Error('Choose a single valid file name.');
  }
  function stamp(stat) {
    return [stat.dev, stat.ino, stat.ctimeNs, stat.size].join('/');
  }
  function checkFolder(dir) {
    const stat = fs.lstatSync(dir, { bigint: true });
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('Choose a folder without links.');
    return stat;
  }
  try {
    if (!path.isAbsolute(root)) throw Error('Choose an absolute Explorer root.');
    let dir = path.resolve(root);
    let parent = checkFolder(dir);
    for (const part of folder ? folder.split('/') : []) {
      checkName(part);
      dir = path.join(dir, part);
      parent = checkFolder(dir);
    }
    const directoryId = [parent.dev, parent.ino].join('/');
    let source, identity;
    if (file) {
      checkName(file);
      source = path.join(dir, file);
      const stat = fs.lstatSync(source, { bigint: true });
      if (!stat.isFile() || stat.isSymbolicLink()) throw Error('Choose a regular file without links.');
      identity = stamp(stat);
    }
    if (action === 'inspect') return { directoryId, identity };
    if (expected.directoryId !== directoryId || (action !== 'create' && expected.identity !== identity))
      throw Error('The target changed. Close this menu and try again.');
    if (action === 'delete') fs.unlinkSync(source);
    else {
      checkName(name);
      const target = path.join(dir, name);
      if (action === 'create') fs.writeFileSync(target, '', { flag: 'wx' });
      else if (action === 'rename') {
        // fs.rename replaces an existing destination. A hard link claims the
        // new name exclusively and preserves the original bytes and metadata.
        fs.linkSync(source, target);
        try {
          fs.unlinkSync(source);
        } catch (error) {
          const stat = fs.lstatSync(target, { bigint: true });
          if (identity.startsWith([stat.dev, stat.ino, ''].join('/'))) fs.unlinkSync(target);
          throw error;
        }
      } else throw Error('Unknown action.');
    }
    return { ok: true };
  } catch (error) {
    return { error: error.code === 'EEXIST' ? 'That name already exists.' : error.message };
  }
}

const labels = { create: 'New file', rename: 'Rename', delete: 'Delete' };

export function fileActions({ ctx: { React }, actions: { exec }, ui, paths: { joinPath, pathKey } }) {
  const h = React.createElement;
  async function run(context, target, action, name, expected) {
    const input = JSON.stringify({ root: context.cwd, ...target, action, name, expected });
    const result = await exec('node', ['-e', 'console.log(JSON.stringify((' + hostFileAction + ')()))', '--', input],
      { on: context.on });
    if (result.code) throw Error(result.stderr.trim() || 'Cannot run Node on this machine.');
    const output = JSON.parse(result.stdout);
    if (output.error) throw Error(output.error);
    return output;
  }

  return function FileActions({ explorer, menu, palette }) {
    const { context, target, position } = menu;
    const { folder, file } = target;
    const ref = React.useRef(null);
    const [action, choose] = React.useState(file ? null : 'create');
    const [expected, setExpected] = React.useState(null);
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState('');
    React.useLayoutEffect(() => {
      const dialog = ref.current;
      dialog.showModal();
      let active = true;
      run(context, target, 'inspect').then(
        value => { if (active) setExpected(value); },
        reason => { if (active) setError(reason.message); },
      );
      return () => { active = false; dialog.close(); };
    }, [menu]);
    React.useLayoutEffect(() => {
      const dialog = ref.current;
      const field = dialog.querySelector('input');
      if (field) { field.focus(); field.select(); }
      else dialog.querySelector('button')?.focus();
      if (!action && position) return ui.placeMenu(dialog, position);
    }, [action, position]);

    function close() {
      ui.invoke((_, cx) => {
        if (explorer.menu !== menu) return;
        explorer.menu = null;
        cx.notify();
        explorer.focusList();
      });
    }
    function submit(event) {
      event.preventDefault();
      if (busy || !expected || !action) return;
      const name = event.currentTarget.elements.filename?.value;
      ui.invoke(async (_, cx) => {
        const valid = () => explorer.context === context && explorer.menu === menu;
        if (!valid() || !explorer.isVisible()) return;
        setBusy(true);
        setError('');
        try {
          const dir = folder ? joinPath(context.cwd, folder) : context.cwd;
          const old = file ? pathKey(joinPath(dir, file)) : null;
          const next = name ? pathKey(joinPath(dir, name)) : null;
          const editor = explorer.editor;
          for (const draft of editor.drafts.values()) {
            if (draft.on !== context.on) continue;
            const key = pathKey(draft.path);
            if ((key === next || (action !== 'create' && key === old)) &&
                (draft.saving || draft.reloading || editor.dirty(draft)))
              throw Error('Save or revert the draft before changing this file.');
          }
          await run(context, target, action, name, expected);
          if (!valid()) return;
          if (action !== 'create' && editor.selected && pathKey(editor.selected.path) === old) {
            editor.open(context, null, cx);
            explorer.state.selected = null;
            explorer.onSelect?.(null);
          }
          if (folder && !explorer.state.expanded.has(folder)) {
            explorer.state.expanded.add(folder);
            explorer.onExpanded(explorer.state.expanded);
          }
          explorer.state.cursor = name ? (folder ? folder + '/' : '') + name : null;
          close();
          await explorer.refresh(context);
          if (explorer.context === context) cx.notify();
        } catch (reason) {
          setBusy(false);
          setError(reason.message);
        }
      });
    }
    const control = {
      font: 'inherit', color: palette.foreground, background: palette.background, borderRadius: 4,
      border: '1px solid ' + palette.border, padding: '5px 8px', minWidth: 0,
    };
    const button = (id, text, onClick, disabled = false) => h('button', {
      'data-files-id': 'explorer-' + id, key: id, type: onClick ? 'button' : 'submit', onClick, disabled,
      style: { ...control, textAlign: 'left', cursor: 'pointer', opacity: disabled ? .5 : 1 },
    }, text);
    return h('dialog', {
      ref, 'aria-label': labels[action] || 'File actions',
      onCancel: event => { event.preventDefault(); if (!busy) close(); },
      onKeyDown: event => event.stopPropagation(),
      onPointerDown: event => {
        if (event.target === ref.current && !busy) close();
      },
      style: {
        ...control, padding: 0, color: palette.foreground, background: palette.raised,
        width: action ? 320 : 170, maxWidth: '92vw', overflowWrap: 'anywhere',
        margin: action ? 'auto' : 0, inset: action ? 0 : 'auto',
      },
    }, h('form', { onSubmit: submit, style: { display: 'grid', gap: 6, padding: 8 } },
      action ? h('strong', null, action === 'delete' ? 'Permanently delete ' + file + '?' : labels[action]) : null,
      action && action !== 'delete' ? h('input', {
        'aria-label': 'File name', name: 'filename', defaultValue: action === 'rename' ? file : '',
        required: true, disabled: busy, style: control,
      }) : null,
      !action ? Object.keys(labels).map(key => button(key, labels[key], () => choose(key))) : null,
      error ? h('div', { role: 'alert', style: { color: palette.ansi1 } }, error) : null,
      action ? h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 6 } },
        button('cancel', 'Cancel', close, busy), button('confirm', labels[action], null, busy || !expected)) : null,
    ));
  };
}
