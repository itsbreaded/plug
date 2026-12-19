// Runs on the workspace machine. Batch all candidate checks in one trip and
// never follow a link or read a file outside the selected working tree.
export function readImports() {
  const fs = require('node:fs');
  const path = require('node:path');
  const groups = JSON.parse(fs.readFileSync(0, 'utf8'));
  const sources = new Map();
  let remaining = 384 * 1024;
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

export function exploration({ actions, paths }, editor, navigate) {
  const back = [], forward = [];
  return document => {
    const root = editor.root;
    if (!root || !paths.pathIsUnder(document.path, root)) return;
    const relative = paths.normalizePath(document.path).slice(paths.slashPath(root).length + 1);
    const current = () => editor.selected === document && editor.root === root;
    function jump(path, target, position, from) {
      if (!current()) return;
      from.push({ path: document.path, target: position });
      if (from.length > 50) from.shift();
      navigate(path, target);
    }
    return {
      relative,
      async read(groups) {
        const result = await actions.exec('node', ['-e', 'console.log(JSON.stringify((' + readImports + ')()))'],
          { on: document.on, cwd: root, stdin: JSON.stringify(groups), timeout: 10000 });
        if (result.code) throw Error(result.stderr || 'Cannot read workspace imports');
        if (!current()) return [];
        return JSON.parse(result.stdout).map(([path, text]) => {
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
