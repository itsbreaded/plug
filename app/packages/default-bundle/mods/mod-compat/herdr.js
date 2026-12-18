import { choices } from './catalog.js';
import { loadGraph } from './modules.js';
import { mount } from './view.js';
export { session, palette, preserveDrafts } from './view.js';

export async function herdr(ctx, cx, root, placement) {
  const read = async (path) => {
    cx.check();
    const source = await ctx.host.readText(root + '/' + path);
    cx.check();
    return source;
  };
  const files = new Map([['mod.json', await read('mod.json')]]);
  const manifest = JSON.parse(files.get('mod.json').replace(/^\uFEFF/, ''));
  if (manifest.title != null && typeof manifest.title !== 'string')
    throw Error('Expected a text title in mod.json');
  const directory = root.slice(0, root.lastIndexOf('/'));
  const name = root.slice(root.lastIndexOf('/') + 1);
  const enabled = (mod) =>
    placement.previewPackages?.has(mod) ??
    (mod === name || choices(ctx).some((item) => item.root === directory + '/' + mod));
  const instance = await mount(ctx, cx, root, placement, {
    enabled,
    child: herdr,
    create: (bindings) =>
      loadGraph(
        async (file) => {
          const source = await read(file);
          files.set(file, source);
          return source;
        },
        {
          ...bindings,
          herdr: bindings.actions,
          'gpui-kit': bindings.kit,
          'gpui-base': bindings.base,
          'fs/promises': bindings.fs,
        },
      ),
  });
  return { ...instance, files };
}
