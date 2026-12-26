import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';
import { expect, it } from 'vitest';

const app = fileURLToPath(new URL('../', import.meta.url));
const bundle = 'packages/default-bundle/';
const sdk = 'packages/plug-sdk/';

function violations(file: string, code: string) {
  const kernel = file.startsWith('src/');
  const plugin = file.startsWith(bundle + 'mods/');
  const layout = file.startsWith(bundle + 'layouts/');
  const folder = file.split('/').slice(0, 4).join('/');
  const base = file.startsWith('bundled-ui/') ? 'bundled-ui/' : layout ? folder.replace(/\.js$/, '') + '/' : plugin ? folder + '/' :
    file.startsWith(sdk) ? sdk : kernel ? 'src/' : null;
  const parsed = parseSync(file, code);
  if (parsed.errors.length) throw Error(file + ': ' + parsed.errors[0]?.message);
  const imports: string[] = [];
  function visit(node: any) {
    if (!node || typeof node !== 'object') return;
    const source = node.source?.value ?? (node.type === 'CallExpression' && node.callee.name === 'require'
      ? node.arguments[0]?.value : undefined);
    if (typeof source === 'string') imports.push(source);
    for (const child of Object.values(node)) visit(child);
  }
  visit(parsed.program);
  return imports.flatMap(spec => {
    if (spec.includes('\\') || spec.includes('%') || spec.split('/').includes('..') && !spec.startsWith('.')) return [spec];
    if (spec.startsWith('node:') && (kernel || plugin)) return [];
    if (!spec.startsWith('.')) {
      if ((kernel || file.startsWith(sdk)) && !spec.startsWith('/') && !spec.includes(':') &&
          !spec.startsWith('@shared/') && spec !== '@plug/sdk') return [];
      if (kernel && (spec.startsWith('@shared/') || spec === '@plug/sdk')) return [];
      return [spec];
    }
    const dest = posix.normalize(posix.join(posix.dirname(file), spec.replaceAll('\\', '/')));
    // Only the offline CLI schema may reference the static provider registry.
    if (file === 'src/shared/automation.ts' && dest === bundle + 'provider-methods') return [];
    if (file === bundle + 'provider-methods.ts' && dest === bundle + 'mods/files-git/worktrees/methods') return [];
    return base && dest.startsWith(base) ? [] : [spec];
  });
}

it('detects static, lazy and re-exported imports that cross package boundaries', () => {
  expect(violations(bundle + 'mods/a/main.js', `
    import './local.js';
    import '../b/main.js';
    export * from '../../../plug-sdk/src/index';
    const panel = import('../../../../src/main/index');
    import 'bare-package';
  `)).toEqual(['../b/main.js','../../../plug-sdk/src/index','../../../../src/main/index','bare-package']);
  expect(violations(bundle + 'layouts/desk.js', "import './desk/widget.js';import './other.js'")).toEqual(['./other.js']);
  expect(violations('src/main/service.ts', "require('../../packages/default-bundle/mods/a/main')")).toHaveLength(1);
  expect(violations(sdk + 'src/index.ts', "import type { Hidden } from '@shared/internal'")).toHaveLength(1);
});

it('keeps bundled UI packages self-contained and the SDK independent of the kernel', () => {
  const errors: string[] = [];
  for (const dir of ['src/', 'bundled-ui/', sdk, bundle]) {
    for (const name of readdirSync(app + dir, { recursive: true, encoding: 'utf8' })) {
      const file = dir + name.replaceAll('\\', '/');
      if (!/\.[cm]?[jt]sx?$/.test(file) || (file.includes('/generated/') && !file.endsWith('/bundled-ui.js'))) continue;
      const code = readFileSync(app + file, 'utf8');
      for (const spec of violations(file, code)) errors.push(file + ' imports ' + spec);
      // CSS alone misses activation and repeat handling. Keep native download links and custom chrome.
      if (file.startsWith(bundle) && /<button\b[^<>]*className=["'](?:[^"']*\s)?plug-btn\b/.test(code)) {
        errors.push(file + ' uses a raw plug-btn instead of forms(React).Button');
      }
    }
  }
  expect(errors).toEqual([]);
});

it('retains the public default Layout slots across upgrades', async () => {
  const { pluginSlots } = await import('../packages/default-bundle/layouts/default.js');
  expect(pluginSlots).toEqual(expect.arrayContaining([
    'pane.header', 'space.inline', 'sidebar.extra', 'status.right', 'workspace.bottom',
    'workspace.tab', 'workspace.right', 'workspace.overlay', 'settings.plugin', 'plugin.info',
    'terminal.decoration', 'agent.activity', 'agents.header', 'menu.pane', 'menu.tab', 'menu.space',
  ]));
  expect(new Set(pluginSlots).size).toBe(pluginSlots.length);
});
