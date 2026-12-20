import { afterEach, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installAuthoring, modGuide } from '../src/main/authoring';
import { methods } from '../src/shared/automation';
import { validateTheme } from '../src/renderer/src/app/theme';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = join(root, 'out/authoring');
const homes: string[] = [];
function temporary() {
  const result = fs.mkdtempSync(join(os.tmpdir(), 'Plug home ü '));
  homes.push(result);
  return result;
}
afterEach(() => {
  for (const dir of homes.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const read = (path: string) => fs.readFileSync(path, 'utf8');
const json = (path: string) => JSON.parse(read(path));

it('provisions the selected profile with resolvable offline references and CLI contracts', () => {
  const home = temporary();
  expect(installAuthoring(root, home, 'cli').preserved).toEqual([]);
  const guide = modGuide(root, home);
  expect(guide.appVersion).toBe(json(join(root, 'package.json')).version);
  expect(guide.profileKit).toBe(join(home, '.plug'));
  const manifest = json(join(home, '.plug/manifest.json'));
  expect(manifest.apiRevision).toBe(guide.apiRevision);
  expect(json(join(home, '.plug/schemas/automation.json')).methods).toEqual(methods);
  expect(read(join(home, '.plug/sdk/index.d.ts'))).toBe(read(join(root, 'packages/plug-sdk/src/index.ts')));
  validateTheme(json(join(home, '.plug/templates/theme/midnight.json')));
  for (const kind of ['plugin', 'theme', 'layout']) {
    for (const harness of ['.agents', '.claude']) {
      expect(read(join(home, harness, 'skills', 'plug-' + kind, 'SKILL.md'))).toContain('name: plug-' + kind);
    }
  }
  for (const file of Object.keys(manifest.files)) {
    if (!file.endsWith('.md')) continue;
    const path = join(home, file);
    for (const [, target] of read(path).matchAll(/\]\(([^)]+)\)/g)) {
      if (target!.startsWith('https:')) continue;
      const [link, fragment] = target!.split('#');
      const dest = link ? resolve(dirname(path), link) : path;
      expect(fs.existsSync(dest), file + ' → ' + target).toBe(true);
      if (fragment) {
        const headings = [...read(dest).matchAll(/^#+ (.+)$/gm)].map(m => m[1]!.toLowerCase().replace(/[^\w -]/g, '').replaceAll(' ', '-'));
        expect(headings, file + ' → ' + target).toContain(fragment);
      }
    }
  }
});

it('preserves existing instructions, edits and linked skill directories, repairs missing and upgrades managed files', () => {
  const home = temporary();
  const custom = temporary();
  fs.symlinkSync(custom, join(home, '.agents'), 'junction');
  fs.writeFileSync(join(home, 'AGENTS.md'), 'my instructions');
  const first = installAuthoring(root, home, 'one');
  expect(first.preserved).toContain('AGENTS.md');
  expect(fs.readdirSync(custom)).toEqual([]);
  const edited = join(home, '.claude/skills/plug-plugin/SKILL.md');
  fs.writeFileSync(edited, 'my changes');
  const missing = join(home, '.plug/docs/authoring.md');
  fs.unlinkSync(missing);
  const upgrade = temporary();
  const next = join(upgrade, 'out/authoring');
  fs.cpSync(source, next, { recursive: true });
  const manifest = json(join(next, 'manifest.json'));
  const file = 'docs/plugin-api.md';
  fs.writeFileSync(join(next, file), 'new release');
  manifest.files[file] = createHash('sha256').update('new release').digest('hex');
  fs.writeFileSync(join(next, 'manifest.json'), JSON.stringify(manifest));
  const result = installAuthoring(upgrade, home, 'two');
  expect(result.preserved).toContain('.claude/skills/plug-plugin/SKILL.md');
  expect(read(join(home, 'AGENTS.md'))).toBe('my instructions');
  expect(read(edited)).toBe('my changes');
  expect(read(missing)).toBe(read(join(source, 'docs/authoring.md')));
  expect(read(join(home, '.plug', file))).toBe('new release');
  expect(json(join(home, '.plug/manifest.json')).cli).toBe('two');
});

it('type-checks a consumer outside the checkout against the installed SDK alone', () => {
  const home = temporary();
  installAuthoring(root, home, 'cli');
  const project = join(home, 'mods/example');
  fs.mkdirSync(project);
  fs.copyFileSync(join(home, '.plug/templates/plugin/service.example.ts'), join(project, 'main.ts'));
  fs.writeFileSync(join(project, 'tsconfig.json'), JSON.stringify({ extends: '../../.plug/sdk/tsconfig.json', include: ['*.ts'] }));
  fs.writeFileSync(join(project, 'consumer.ts'), [
    "import type { LayoutFactory, PluginContext, ThemeTokens } from '@plug/sdk';",
    "declare const ctx: PluginContext;",
    "ctx.useDetachedWindow({ placementKey: 'review', width: 720, height: 500 });",
    "ctx.api.invokeCommand('hello-plugin.greet', null);",
    "ctx.host.request({ url: 'https://example.invalid/', signal: ctx.signal, timeoutMs: 1000 });",
    "ctx.onSettingsChange(keys => { if (keys.includes('account')) ctx.views.refreshItems(); })();",
    "ctx.terminal.onOutput('address', ({address, instanceId}) => { ctx.terminal.read(address); ctx.log(instanceId); })();",
    "const factory: LayoutFactory = api => () => {",
    "  const theme: ThemeTokens = api.useTheme();",
    "  api.getPluginViews('workspace.right').find(v => v.restoreOnStartup);",
    "  api.invokePluginCommand('hello-plugin', 'hello-plugin.greet', null, ctx.signal);",
    "  return api.h(api.TerminalPane, { address: 'example' });",
    "};",
    "// @ts-expect-error Invalid storage key",
    "ctx.storage.get(42);",
  ].join('\n'));
  execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', project], { cwd: home, windowsHide: true });
});

it('keeps the compact panel available when placement cannot be read', async () => {
  const { createPanelWindow } = await import('../bundled-ui/panel-window.js');
  const panel = createPanelWindow({ title:'Fixture' });
  const ctx = {
    signal:new AbortController().signal, log:vi.fn(),
    storage:{ get:async () => { throw new Error('placement unavailable'); } },
  };
  await panel.activate(ctx);
  expect(panel.restoreOnStartup(ctx)).toBe(false);
  expect(ctx.log).toHaveBeenCalledOnce();
});
