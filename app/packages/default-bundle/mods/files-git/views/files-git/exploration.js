import { structuredPatch } from '../../generated/patch.js';
// Runs on the workspace machine. Batch all candidate checks in one trip and
// never follow a link or read a file outside the selected working tree.
export function readImports() {
  const fs = require('node:fs');
  const path = require('node:path');
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const groups = input.groups ?? input;
  const sources = new Map();
  let remaining = (input.groups ? 1536 : 384) * 1024;
  for (const group of groups) {
    for (const file of group) {
      if (sources.has(file)) break;
      const parts = file.split('/');
      if (parts.some(part => !part || /[\\:\0]|[. ]$/.test(part) || part.toLowerCase() === '.git')) continue;
      try {
        let current = '.';
        let stat;
        for (const part of parts) {
          current = path.join(current, part);
          stat = fs.lstatSync(current);
          if (stat.isSymbolicLink()) break;
        }
        if (!stat.isFile() || stat.size > Math.min(remaining, 128 * 1024)) break;
        const text = fs.readFileSync(current, 'utf8');
        if (!text.includes('\0')) {
          remaining -= Buffer.byteLength(JSON.stringify([file, text]));
          sources.set(file, text);
        }
        break;
      } catch (error) {
        if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') break;
      }
    }
  }
  return [...sources];
}

const indexes = new WeakMap();

// Reuse bounded snapshots across file switches. A watcher event, peer refresh
// or a different Git root invalidates both search and language-service inputs.
export async function projectSources(context, actions) {
  if (!context.repo || !context.root) return [];
  const revision = context.fileRevision;
  const root = context.root;
  const cached = indexes.get(context);
  if (cached?.root === root && cached.revision === revision) return cached.sources;
  const sources = (async () => {
    const files = await context.repo.listFiles(30000);
    const groups = files.filter(path => /\.[cm]?[jt]sx?$/i.test(path) && !/(^|\/)(node_modules|generated|dist)\//.test(path))
      .slice(0, 256).map(path => [path]);
    if (!groups.length || context.root !== root) return [];
    return readGroups(actions, context.on, root, groups, true);
  })();
  indexes.set(context, { revision, root, sources });
  try { return await sources; }
  catch (error) {
    if (indexes.get(context)?.sources === sources) indexes.delete(context);
    throw error;
  }
}

async function readGroups(actions, on, cwd, groups, project = false) {
  const result = await actions.exec('node', ['-e', 'console.log(JSON.stringify((' + readImports + ')()))'],
    { on, cwd, stdin: JSON.stringify(project ? { groups } : groups), timeout: 15000 });
  if (result.code) throw Error(result.stderr || 'Cannot read workspace imports');
  return JSON.parse(result.stdout);
}

export function exploration({ actions, paths }, editor, navigate) {
  const back = [], forward = [];
  editor.rememberVisit = (path, location) => {
    const previous = editor.selected;
    if (!previous || previous.path === path || location?.history) return;
    const target = previous.editor?.element?.view?.getPosition() ?? { lineNumber: 1, column: 1 };
    back.push({ path: previous.path, target });
    if (back.length > 50) back.shift();
    forward.length = 0;
  };
  return document => {
    const root = editor.root;
    if (!root || !paths.pathIsUnder(document.path, root)) return;
    const relative = paths.normalizePath(document.path).slice(paths.slashPath(root).length + 1);
    const current = () => editor.selected === document && editor.root === root;
    function jump(path, target, position, from) {
      if (!current()) return;
      from.push({ path: document.path, target: position });
      if (from.length > 50) from.shift();
      navigate(path, { ...target, history: true });
    }
    return {
      relative,
      head: editor.context?.repo && (editor.context.snapshot?.head || 'unborn'),
      async baseline() {
        const { repo, snapshot } = editor.context;
        if (!snapshot?.head || snapshot.changes.some(file => file.path === relative && file.untracked)) return '';
        return repo.blob(snapshot.head, relative).catch(() =>
          snapshot.staged.some(file => file.path === relative && file.status === 'A') ? '' : null);
      },
      feedback: actions.feedback,
      history: editor.context?.repo && (() => editor.showHistory(relative)),
      async blame(line) {
        const text = await editor.context.repo.read(['blame', '--porcelain', '-L', line + ',' + line, '--', relative]);
        if (!current()) return;
        const sha = text.split(' ')[0];
        if (/^0+$/.test(sha)) return 'Uncommitted changes';
        const author = /^author (.+)$/m.exec(text)?.[1], subject = /^summary (.+)$/m.exec(text)?.[1];
        const date = new Date(Number(/^author-time (.+)$/m.exec(text)?.[1]) * 1000);
        return [sha.slice(0, 8), author, date.toLocaleDateString(), subject].filter(Boolean).join(' / ');
      },
      async read(groups) {
        const index = await projectSources(editor.context, actions).catch(() => []);
        if (!current()) return [];
        const pathsInIndex = new Set(index.map(([path]) => path));
        const pending = groups.filter(group => group.length && !group.some(path => pathsInIndex.has(path)));
        const direct = pending.length ? await readGroups(actions, document.on, root, pending) : [];
        if (!current()) return [];
        return [...direct, ...index].map(([path, text]) => {
          const draft = editor.draft(editor.context, paths.joinPath(root, path));
          return [path, draft?.editor?.value() ?? text];
        });
      },
      open(path, target, position) {
        forward.length = 0;
        jump(paths.joinPath(root, path), target, position, back);
      },
      move(direction, position) {
        const [from, to] = direction === 'Back' ? [back, forward] : [forward, back];
        const entry = from.pop();
        if (entry) jump(entry.path, entry.target, position, to);
      },
    };
  };
}

// Monaco owns the outline, cursor and decorations. Only refresh the symbol
// tree after edits, never on each cursor movement.
export function reading(engine, view, model, onSymbols) {
  const marks = view.createDecorationsCollection();
  let disposed = false, outline = [], timer, base;
  function breadcrumb() {
    const cursor = view.getPosition();
    const path = [];
    let items = outline;
    while (items?.length && cursor) {
      const item = items.find(symbol => engine.Range.containsPosition(symbol.range, cursor));
      if (!item) break;
      path.push(item.name);
      items = item.children;
    }
    onSymbols?.(outline.length ? path.join('  /  ') || 'Outline' : '');
  }
  async function refresh() {
    const revision = model.getVersionId();
    if (view.getAction('editor.action.quickOutline')?.isSupported()) {
      const symbols = await engine.outline(model.uri);
      if (disposed || revision !== model.getVersionId()) return;
      outline = symbols ?? [];
      breadcrumb();
    }
    if (!base || disposed) return;
    const result = structuredPatch('', '', base.text, model.getValue(), '', '', { context: 0, timeout: 75 });
    marks.set((result?.hunks ?? []).map(hunk => {
      const line = Math.min(model.getLineCount(), Math.max(1, hunk.newStart));
      const end = Math.min(model.getLineCount(), line + Math.max(0, hunk.newLines - 1));
      const type = !hunk.newLines ? 'removed' : !hunk.oldLines ? 'added' : 'changed';
      return { range: new engine.Range(line, 1, end, 1), options: {
        isWholeLine: true, linesDecorationsClassName: 'plug-' + type,
      } };
    }));
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!disposed) refresh().catch(error => { if (!disposed) console.warn('File outline', error); });
    }, 160);
  }
  const cursor = view.onDidChangeCursorPosition(breadcrumb);
  const changed = model.onDidChangeContent(schedule);
  schedule();
  let head;
  return {
    update(work) {
      if (head === work?.head) return;
      head = work?.head;
      marks.clear();
      base = null;
      if (!head) return;
      work.baseline().then(text => {
        if (disposed || head !== work.head || text == null) return;
        base = { text: text.replace(/\r\n/g, '\n') };
        schedule();
      }).catch(() => {});
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      cursor.dispose();
      changed.dispose();
    },
  };
}
