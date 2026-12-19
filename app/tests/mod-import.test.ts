import * as fs from 'node:fs';
import * as path from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { compile } from '../packages/default-bundle/mods/mod-compat/compile.js';
import { plan, theme } from '../packages/default-bundle/mods/mod-compat/importer.js';
import { publish } from '../packages/default-bundle/mods/mod-compat/publish.js';
import { validateTheme } from '../src/renderer/src/app/theme';

it('translates named imports without evaluating the source and rejects invalid graphs', async () => {
  const source: Record<string, string> = {
    'main.js':
      'import { title as t } from "./text.js"; import { theme } from "herdr"; throw Error("never run"); export default class Panel {}',
    'text.js': 'export const title = "import \\"example\\"";',
  };
  const run = () => compile((file: string) => source[file], new Set(), new Set());
  const files = await run();
  expect(files['main.js']).toContain('const t = plugBindings.module0.title');
  expect(files['main.js']).toContain('plugBindings.actions.theme');
  expect(files['index.mjs']).not.toMatch(/new Function|eval\(/);
  source['text.js'] = 'import "./main.js"';
  await expect(run()).rejects.toThrow('Cyclic');
  source['text.js'] = 'import {unsupported} from "herdr"';
  await expect(run()).rejects.toThrow('unsupported');
  source['text.js'] = 'import "../elsewhere.js"';
  await expect(run()).rejects.toThrow('unsupported');
});
it('maps a terminal palette into a complete editable Plug theme', () => {
  const colors = { background: '#010203', foreground: '#abcdef', cursor: '#ff0000', selection: '#000022' };
  expect(validateTheme(theme(colors))).toMatchObject({
    accent: colors.cursor,
    background: colors.background,
    selectionBg: colors.selection,
  });
  expect(() => theme({ ...colors, ansi: [] })).toThrow('ANSI');
});
it('collects repeated placements, pane headers and transitive dialogs once and preserves user files on collision', async () => {
  const base = fs.mkdtempSync(path.join(tmpdir(), 'plug-migrate-'));
  try {
    const home = path.join(base, 'profile');
    for (const folder of ['mods', 'themes', 'layouts'])
      fs.mkdirSync(path.join(home, folder), { recursive: true });
    fs.mkdirSync(path.join(home, 'data'));
    const token = 'active-profile';
    fs.writeFileSync(
      path.join(home, 'settings.json'),
      JSON.stringify({ pluginSettings: { 'mod-compat': { importToken: token } } }),
    );
    const source = {
      root: path.join(base, 'source'),
      mods: path.join(base, 'source', 'mods'),
      layout: ['demo'],
      plugin: ['bar', 'header', 'menu'],
      theme: [],
    };
    const root = {
      colors: { background: '#010203', foreground: '#abcdef' },
      type: 'row',
      children: [
        { type: 'block', content: { mod: 'bar', props: { part: 'top' } } },
        { type: 'block', content: { mod: 'bar', props: { part: 'bottom' } } },
        { type: 'block', content: { tab: 'active', pane: { header: { content: { mod: 'header' } } } } },
      ],
    };
    const host = {
      readText: (file: string) =>
        file.endsWith('demo.json')
          ? json(root)
          : file.endsWith('mod.json')
            ? json({ title: file.endsWith('bar/mod.json') ? '  My Toolbar  ' : 'Dialog' })
            : (file.endsWith('bar/main.js') ? 'openOverlay({mod:"menu"});' : '') +
              'export default class Panel {}',
    };
    function json(value: unknown) {
      return JSON.stringify(value);
    }
    const build = () => plan(host, source, 'layout', 'demo', async () => '// example');
    const standalone = await plan(host, source, 'plugin', 'bar', async () => '// example');
    expect(standalone.packages).toEqual(['bar', 'menu']);
    expect(standalone.title).toBe('My Toolbar');
    const result = await build();
    expect(result.packages).toEqual(['bar', 'header', 'menu']);
    expect(result.files.layout).toContain('"bottom"');
    const layout = path.join(home, 'layouts', result.id + '.js'),
      dir = path.join(home, 'mods', result.id);
    fs.writeFileSync(layout, 'custom');
    const install = () => publish(fs, path, { ...result, userHome: home, token });
    const bundle = path.join(base, 'default-bundle');
    fs.cpSync(home, bundle, { recursive: true });
    expect(() => publish(fs, path, { ...result, userHome: bundle, token })).toThrow('bundled');
    expect(fs.readdirSync(path.join(bundle, 'mods'))).toEqual([]);
    expect(() => publish(fs, path, { ...result, userHome: home, token: 'wrong' })).toThrow('verify');
    expect(install).toThrow('already exists');
    expect(fs.readFileSync(layout, 'utf8')).toBe('custom');
    expect(fs.existsSync(dir)).toBe(false);
    const themeFile = path.join(home, 'themes', result.id + '.json');
    expect(fs.existsSync(themeFile)).toBe(false);
    fs.renameSync(layout, path.join(base, 'original.js'));
    install();
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'mod.json'), 'utf8')).enabledByDefault).toBe(false);
    fs.writeFileSync(path.join(dir, 'main.js'), 'my edits');
    expect(install).toThrow('already exists');
    expect(fs.readFileSync(path.join(dir, 'main.js'), 'utf8')).toBe('my edits');
    fs.writeFileSync(layout, 'custom layout');
    fs.writeFileSync(themeFile, 'custom theme');
    fs.renameSync(dir, path.join(base, 'saved-plugin'));
    fs.renameSync(layout, path.join(base, 'saved.js'));
    expect(install).toThrow('already exists');
    expect(fs.existsSync(dir)).toBe(false);
    expect(fs.existsSync(layout)).toBe(false);
    fs.renameSync(themeFile, path.join(base, 'saved.json'));
    install();
    expect(fs.readFileSync(layout, 'utf8')).toBe(result.files.layout);
    expect(fs.readFileSync(path.join(base, 'saved-plugin', 'main.js'), 'utf8')).toBe('my edits');
    expect(fs.readFileSync(path.join(base, 'saved.js'), 'utf8')).toBe('custom layout');
    expect(fs.readFileSync(path.join(base, 'saved.json'), 'utf8')).toBe('custom theme');
    const resume = 'multiagent-session-resume';
    const kit = path.join(source.mods, resume, 'kit');
    fs.mkdirSync(kit, { recursive: true });
    fs.writeFileSync(path.join(kit, 'manifest.json'), '{}');
    fs.writeFileSync(path.join(kit, 'install.ps1'), 'fixture');
    fs.writeFileSync(path.join(kit, 'records.json'), 'private');
    const plugin = await plan(host, { ...source, plugin: [resume] }, 'plugin', resume, async () => '');
    publish(fs, path, { ...plugin, userHome: home, token });
    const imported = path.join(home, 'mods', plugin.id);
    expect(fs.readdirSync(path.join(imported, 'assets', 'mods', resume, 'kit')).sort()).toEqual([
      'install.ps1',
      'manifest.json',
    ]);
    expect(fs.readFileSync(path.join(imported, 'resume-path.js'), 'utf8')).toContain(
      JSON.stringify(path.join(imported, 'assets')),
    );
    source.plugin.splice(1, 1);
    await expect(build()).rejects.toThrow('Missing layout mod');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
