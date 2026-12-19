import { compile, validName } from './compile.js';
import { pluginTitle } from './catalog.js';

const json = (value) => JSON.stringify(value, null, 2) + '\n';
export function theme(raw) {
  const c = raw.colors ?? {},
    ansi = raw.ansi ?? [
      '#23272e',
      '#e06c75',
      '#98c379',
      '#e5c07b',
      '#61afef',
      '#c678dd',
      '#56b6c2',
      '#abb2bf',
      '#767676',
      '#e06c75',
      '#98c379',
      '#e5c07b',
      '#61afef',
      '#c678dd',
      '#56b6c2',
      '#ffffff',
    ];
  const bg = c.background ?? raw.background,
    fg = c.foreground ?? raw.foreground;
  const accent = c.accent ?? raw.cursor ?? ansi[4],
    selection = c.selection ?? raw.selection ?? ansi[8];
  const result = {
    background: bg,
    foreground: fg,
    accent,
    selectionBg: selection,
    selected: c.selected ?? selection,
    chrome: c.chrome ?? bg,
    surface: c.surface ?? bg,
    raised: c.raised ?? c.surface ?? bg,
    hover: c.hover ?? selection,
    border: c.border ?? ansi[8],
    muted: c.muted ?? fg,
    dim: c.dim ?? ansi[8],
    working: c.working ?? accent,
    blocked: c.blocked ?? ansi[3],
    done: c.done ?? ansi[2],
    danger: c.danger ?? ansi[1],
    warning: c.warning ?? ansi[3],
  };
  if (!Array.isArray(ansi) || ansi.length !== 16) throw Error('Expected 16 ANSI colors');
  for (const value of [...Object.values(result), ...ansi]) {
    if (typeof value !== 'string' || !/^#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/i.test(value))
      throw Error('Expected hex colors for the imported theme.');
  }
  return { ...result, ansi };
}

async function template(path) {
  const res = await fetch(new URL(path, import.meta.url));
  if (!res.ok) throw Error('Could not read import template ' + path);
  return res.text();
}
export async function plan(host, source, kind, name, readTemplate = template) {
  if (!validName(name) || !['theme', 'plugin', 'layout'].includes(kind) || !source[kind].includes(name))
    throw Error('Choose a source item.');
  const id = (kind === 'layout' ? 'imported-layout-' : 'imported-') + name.toLowerCase().replaceAll('.', '-');
  let title;
  const files = {},
    packages = [],
    notes = new Set(),
    queue = new Set(),
    assets = new Set();
  const read = async (path) => JSON.parse((await host.readText(path)).replace(/^\uFEFF/, ''));
  const readTheme = (n) => read(source.root + '/themes/' + n + '.json');
  if (kind === 'theme') files.theme = json(theme(await readTheme(name)));
  if (kind === 'plugin') queue.add(name);
  let preview;
  if (kind === 'layout') {
    const root = await read(source.root + '/layouts/' + name + '.json');
    function visit(node) {
      if (!['row', 'column', 'stack', 'block'].includes(node.type))
        throw Error('Unknown layout node ' + node.type);
      for (const content of [node.content, node.content?.pane?.header?.content]) {
        if (content?.mod != null) {
          if (!validName(content.mod) || !source.plugin.includes(content.mod))
            throw Error('Missing layout mod: ' + content.mod);
          queue.add(content.mod);
        }
      }
      node.children?.forEach(visit);
    }
    visit(root);
    const linked = validName(root.theme) && source.theme.includes(root.theme);
    let terminal = {};
    if (linked || root.colors) {
      const raw = linked ? await readTheme(root.theme) : {};
      const colors = { ...raw.colors, ...root.colors };
      files.theme = json(theme({ ...raw, colors }));
      terminal = {
        background: colors.terminal_background ?? raw.background,
        foreground: colors.terminal_foreground ?? raw.foreground,
        cursor: raw.cursor,
      };
    }
    if (root.theme && !linked)
      notes.add('Theme ' + root.theme + ' was unavailable. Check the fallback colors.');
    preview = { root, terminal };
    files.layout =
      (await readTemplate('layout.js')) +
      '\nconst tree = ' +
      json(root) +
      ';\nexport default api => layout(api, ' +
      JSON.stringify(queue.size ? id : null) +
      ', tree, ' +
      (files.theme ? JSON.stringify(id) : 'undefined') +
      ', ' +
      JSON.stringify(terminal) +
      ');\n';
    notes.add(
      'Check resizing, window chrome, shortcuts and layout options. The tree uses the saved defaults.',
    );
  }
  if (queue.size) {
    const imports = [],
      entries = [],
      palette = [];
    for (const mod of queue) {
      if (!source.plugin.includes(mod)) {
        notes.add('Missing dialog: ' + mod);
        continue;
      }
      const base = source.mods + '/' + mod + '/';
      const manifest = await read(base + 'mod.json');
      if (kind === 'plugin' && mod === name) title = pluginTitle(mod, manifest.title);
      if ((kind === 'layout' || name === mod) && Array.isArray(manifest.palette)) {
        for (const item of manifest.palette) {
          if (
            typeof item?.title === 'string' &&
            typeof item.command === 'string' &&
            item.command.startsWith(mod + '.') &&
            item.command.length > mod.length + 1
          )
            palette.push({ title: item.title, command: item.command, words: item.words });
        }
      }
      let output;
      try {
        output = await compile((file) => host.readText(base + file), queue, notes, assets);
      } catch (e) {
        throw Error(mod + ': ' + e.message);
      }
      for (const [file, text] of Object.entries(output)) files['views/' + mod + '/' + file] = text;
      const key = 'view' + packages.length;
      imports.push('import ' + key + " from './views/" + mod + "/index.mjs';");
      entries.push('  [' + JSON.stringify(mod) + ']: ' + key);
      packages.push(mod);
    }
    for (const file of [
      'view.js',
      'desktop.js',
      'gpui.js',
      'workspace.js',
      'files.js',
      'panel.js',
      'markdown.js',
      'vendor/marked.esm.js',
      'vendor/LICENSE',
    ])
      files[file] = await readTemplate(file);
    const resume = packages.includes('multiagent-session-resume');
    if (resume) {
      imports.push("import resumeHome from './resume-path.js';");
      notes.add(
        'Session Resume uses the local kit under assets/mods/multiagent-session-resume. Update resume-path.js if moving this plugin. Installing hooks requires an explicit action in Resume.',
      );
    }
    files['main.js'] =
      "import {plugin} from './panel.js';\n" +
      imports.join('\n') +
      '\n\nexport default plugin(' +
      JSON.stringify(id) +
      ', {\n' +
      entries.join(',\n') +
      '\n}, ' +
      JSON.stringify(kind === 'plugin' ? name : null) +
      (resume ? ', resumeHome' : ', undefined') +
      ', ' +
      JSON.stringify(palette) +
      ');\n';
    notes.add(
      'Review host commands, shortcuts, dynamic dialogs and external services before relying on them. Credentials and settings were not imported.',
    );
    files['MIGRATION.md'] =
      '# ' +
      id +
      '\n\nImported from ' +
      kind +
      ' ' +
      name +
      '. Enable this plugin in Plug.' +
      (kind === 'layout' ? ' Then select the matching Layout.' : '') +
      '\n\nEdit views/<name>/main.js for view logic, panel.js for React mounting, view.js for Plug host actions and gpui.js for local React controls. No source folder or loader is required. The controls still use desktop-style method names.\n\n## Included views\n\n- ' +
      packages.join('\n- ') +
      '\n\n## Manual checks\n\n- ' +
      [...notes].join('\n- ') +
      '\n';
  }
  return { source, id, title, packages, files, preview, assets: [...assets], notes: [...notes] };
}
