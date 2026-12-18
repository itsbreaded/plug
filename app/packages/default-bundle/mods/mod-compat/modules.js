// A deliberately small static import dialect for trusted desktop mod sources.
// Keep each graph private to a single mount, including its host bindings.
const dependency = /^import\s+(\{[^}]+\}|\*\s+as\s+\w+|\w+)\s+from\s+["']([^"']+)["'];?/gm;
const declaration = /^export (default )?((?:async )?function|class|const|let) (\w+)/gm;

export async function loadGraph(read, bindings) {
  const cache = new Map();
  async function visit(file, parents = []) {
    if (parents.includes(file)) throw Error('Cyclic import: ' + [...parents, file].join(' → '));
    if (cache.has(file)) return cache.get(file);
    const source = await read(file);
    const imports = [],
      exports = [];
    let binding = '__imports';
    while (source.includes(binding)) binding += '_';
    const body = source
      .replace(/^\uFEFF/, '')
      .replace(dependency, (_, names, path) => {
        if (/^\w+$/.test(names)) names = '{ default as ' + names + ' }';
        const index = imports.push({ names, path }) - 1;
        const pattern = names.startsWith('*') ? names.split(/\s+/).pop() : names.replace(/\s+as\s+/g, ': ');
        return 'const ' + pattern + ' = ' + binding + '[' + index + '];';
      })
      .replace(/^export\s*\{([^}]+)\};?/gm, (_, names) => {
        for (const part of names.split(',')) {
          const [local, alias] = part.trim().split(/\s+as\s+/);
          if (local) exports.push((alias || local) + ': ' + local);
        }
        return '';
      })
      .replace(declaration, (_, main, type, name) => {
        exports.push((main ? 'default: ' : '') + name);
        return type + ' ' + name;
      });
    const modules = [];
    for (const { names, path } of imports) {
      let mod = Object.hasOwn(bindings, path) && bindings[path];
      if (/^\.\/[\w.-]+\.js$/.test(path)) mod = await visit(path.slice(2), [...parents, file]);
      if (!mod) throw Error(file + ': unsupported import ' + path);
      if (names.startsWith('{')) {
        for (const item of names.slice(1, -1).split(',')) {
          const name = item.trim().split(/\s+/)[0];
          if (name && !Object.hasOwn(mod, name)) throw Error(file + ': missing ' + path + '.' + name);
        }
      }
      modules.push(mod);
    }
    try {
      const factory = new Function(
        binding,
        'globalThis',
        'window',
        'fetch',
        'localStorage',
        '"use strict";\nreturn (function(){\n' +
          body +
          '\nreturn {' +
          exports.join(',') +
          '};\n})();\n//# sourceURL=compat/' +
          file,
      );
      const exportsObject = factory(
        modules,
        bindings.globals ?? globalThis,
        bindings.globals?.window ?? globalThis.window,
        bindings.fetch ?? globalThis.fetch,
        bindings.storage,
      );
      const result = bindings.adapt?.(file, exportsObject) ?? exportsObject;
      cache.set(file, result);
      return result;
    } catch (error) {
      throw Error(file + ': ' + error.message);
    }
  }
  return (await visit('main.js')).default;
}
