// Parse trusted code without running its initializers. Emit one editable ES module
// per source file. A factory keeps mutable module state private to its placement.
import { parse } from './vendor/acorn.mjs';

const libraries = {
  herdr: [
    'actions',
    'checking terminals window layout spaces panes focused props placement home layoutOptions layouts updates keys agents setAgentOrder knownAgents hc playSound pickFiles closeOverlay machines settings theme shared setShared exec readTextFile writeTextFile appHome notify nextCommand watchFolder pickFolder run openOverlay',
  ],
  'gpui-kit': ['kit', 'View div svg image PathBuilder Background'],
  'gpui-base': [
    'base',
    'h_flex v_flex h_resizable resizable_panel Scrollbar ScrollHandle VirtualListScrollHandle Button TextareaState Textarea Popup Popover InputState EditorState Input Editor TextView v_virtual_list',
  ],
  'fs/promises': ['fs', 'mkdir writeFile unlink readFile'],
  crypto: ['crypto', 'randomUUID'],
};
const parseModule = (source) => parse(source, { sourceType: 'module', ecmaVersion: 'latest' });
export function validName(name) {
  return typeof name === 'string' && /^[a-zA-Z0-9_-][\w.-]*$/.test(name) && !name.endsWith('.');
}
function references(node, refs, notes, assets) {
  if (typeof node === 'string') {
    const folder = node.match(/^mods\/([\w-]+)\//)?.[1];
    if (folder) assets.add(folder);
    return;
  }
  if (!node || typeof node !== 'object') return;
  if (node.type === 'ImportExpression') throw Error('Dynamic imports require manual translation');
  if (node.type === 'CallExpression') {
    const label = node.callee.name ?? node.callee.property?.name;
    const open = label === 'openOverlay',
      run = node.arguments[0]?.value === 'mod.open';
    if (open || run) {
      const arg = node.arguments[open ? 0 : 1];
      const target = arg?.properties?.find((p) => (p.key?.name ?? p.key?.value) === (open ? 'mod' : 'name'))
        ?.value?.value;
      if (validName(target)) refs.add(target);
      else notes.add('Computed dialog targets need a manual check.');
    }
  }
  for (const value of Object.values(node)) references(value, refs, notes, assets);
}
export async function compile(read, refs, notes, assets = new Set()) {
  const modules = new Map(),
    stack = new Set(),
    output = {};
  async function visit(file) {
    if (stack.has(file)) throw Error('Cyclic import at ' + file);
    if (modules.has(file)) return modules.get(file);
    stack.add(file);
    const source = await read(file),
      tree = parseModule(source);
    references(tree, refs, notes, assets);
    let code = '',
      last = 0,
      param = 'plugBindings';
    while (source.includes(param)) param += '_';
    const exports = new Map(),
      locals = new Set();
    for (const node of tree.body) {
      code += source.slice(last, node.start);
      last = node.end;
      if (node.type === 'ImportDeclaration') {
        const path = node.source.value;
        let value, names;
        if (/^\.\/[\w-][\w.-]*\.js$/.test(path)) {
          const dep = await visit(path.slice(2));
          value = param + '.' + dep.key;
          names = dep.names;
        } else {
          if (!Object.hasOwn(libraries, path)) throw Error(file + ': unsupported import ' + path);
          const [key, available] = libraries[path];
          value = param + '.' + key;
          names = new Set(available.split(' '));
        }
        for (const item of node.specifiers) {
          const key = item.type === 'ImportDefaultSpecifier' ? 'default' : item.imported?.name;
          if (key && !names.has(key)) throw Error(file + ': unsupported import ' + path + '.' + key);
          locals.add(item.local.name);
          const direct =
            path === 'herdr'
              ? {
                  home: '() => ' + param + '.ctx.api.userHome() ?? ""',
                  machines: '() => ' + param + '.ctx.api.getState().world.machines',
                  pickFolder: '() => ' + param + '.ctx.host.pickDirectory()',
                  props: '() => ' + param + '.props',
                }[key]
              : null;
          code += 'const ' + item.local.name + ' = ' + (direct ?? value + (key ? '.' + key : '')) + ';\n';
        }
      } else if (node.type.startsWith('Export')) {
        if (node.source) throw Error(file + ': re-export requires manual translation');
        const d = node.declaration;
        if (d) {
          const names = d.declarations?.map((x) => x.id.name) ?? [d.id?.name];
          if (!names.every(Boolean)) throw Error(file + ': give exported declarations a name');
          for (const name of names)
            exports.set(node.type === 'ExportDefaultDeclaration' ? 'default' : name, name);
          code += source.slice(d.start, d.end);
        } else for (const item of node.specifiers) exports.set(item.exported.name, item.local.name);
      } else code += source.slice(node.start, node.end);
    }
    const globals = ['globalThis', 'window', 'fetch', 'localStorage'].filter(
      (k) => !locals.has(k) && new RegExp('\\b' + k + '\\b').test(source),
    );
    output[file] =
      'export default function create(' +
      param +
      ') {\n' +
      (globals.length ? 'const { ' + globals.join(', ') + ' } = ' + param + ';\n' : '') +
      code +
      source.slice(last) +
      '\nreturn { ' +
      Array.from(exports, ([k, v]) => k + ': ' + v).join(', ') +
      ' };\n}\n';
    parseModule(output[file]);
    const result = { key: 'module' + modules.size, names: new Set(exports.keys()) };
    stack.delete(file);
    modules.set(file, result);
    return result;
  }
  const entry = await visit('main.js');
  if (!entry.names.has('default')) throw Error('Missing default view in main.js');
  const imports = [],
    init = [];
  for (const [file, { key }] of modules) {
    imports.push('import ' + key + " from './" + file + "';");
    const call = key + '(scope)';
    init.push(
      '  scope.' +
        key +
        ' = ' +
        (['constants.js', 'browser-preview.js'].includes(file)
          ? 'bindings.adapt(' + JSON.stringify(file) + ', ' + call + ')'
          : call) +
        ';',
    );
  }
  output['index.mjs'] =
    imports.join('\n') +
    '\nexport default function createView(bindings) {\n  const scope = { ...bindings, globalThis: bindings.globals, window: bindings.globals.window, localStorage: bindings.storage };\n' +
    init.join('\n') +
    '\n  return scope.' +
    entry.key +
    '.default;\n}\n';
  return output;
}
