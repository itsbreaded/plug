import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';

const roots: string[] = [];
function workspace() {
  const dir = fs.mkdtempSync(join(tmpdir(), 'plug-cleanup-'));
  roots.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

// Use actual Node exits, including a hard kill that bypasses all exit handlers.
function args(root: string, body = '') {
  return ['--input-type=module', '-e', `
    import fs from 'node:fs';
    import { join } from 'node:path';
    import { prepareRun } from '${new URL('../scripts/lib-run.mjs', import.meta.url).href}';
    import { trackRunProcess } from '${new URL('../scripts/run-cleanup.mjs', import.meta.url).href}';
    const root = ${JSON.stringify(root)};
    const create = () => prepareRun({ runsDir: root });
    const run = create();
    fs.writeFileSync(join(run.screensDir, 'shot.png'), 'shot');
    fs.writeFileSync(join(run.appHome, 'cache'), 'cache');
    ${body}
  `];
}

function finish(root: string, body = '', status = 0, keep = false) {
  const result = spawnSync(process.execPath, args(root, body), {
    encoding: 'utf8', env: { ...process.env, PLUG_KEEP_SCREENS: keep ? '1' : '0' },
  });
  expect(result.status, result.stderr).toBe(status);
}

it('cleans all profiles on success and failure without following directory links', () => {
  const root = workspace();
  const outside = workspace();
  fs.writeFileSync(join(outside, 'keep'), 'safe');
  fs.mkdirSync(join(root, 'plug-unmanaged'));
  fs.writeFileSync(join(root, 'window-state.json'), '{}');
  finish(root, `create(); fs.symlinkSync(${JSON.stringify(outside)}, join(run.workDir, 'link'), 'junction');`);
  finish(root, "throw Error('test failure')", 1);
  expect(fs.readdirSync(root).sort()).toEqual(['plug-unmanaged', 'window-state.json']);
  expect(fs.readFileSync(join(outside, 'keep'), 'utf8')).toBe('safe');
});

it('keeps only the latest requested capture per test and discards empty peers', () => {
  const root = workspace();
  finish(root, '', 0, true);
  const dir = join(root, fs.readdirSync(root)[0]);
  expect(fs.readdirSync(dir).sort()).toEqual(['.plug-screens.json', 'screens']);
  expect(fs.readdirSync(join(dir, 'screens'))).toEqual(['shot.png']);
  finish(root, `
    prepareRun({ runsDir: root, prefix: 'plug-empty' });
    const gallery = prepareRun({ runsDir: root, prefix: 'plug-showcase', keepScreens: true });
    fs.writeFileSync(join(gallery.screensDir, 'gallery.png'), 'review');
    fs.writeFileSync(join(run.screensDir, 'shot.png'), 'replacement');
  `, 0, true);
  finish(root);
  expect(fs.existsSync(dir)).toBe(false);
  const names = fs.readdirSync(root);
  expect(names).toHaveLength(2);
  const read = (prefix: string, file: string) =>
    fs.readFileSync(join(root, names.find(name => name.startsWith(prefix))!, 'screens', file), 'utf8');
  expect(read('plug-app-', 'shot.png')).toBe('replacement');
  expect(read('plug-showcase-', 'gallery.png')).toBe('review');
});

it('skips concurrent runs and reclaims an interrupted run on the next launch', async () => {
  const root = workspace();
  const child = spawn(process.execPath, args(root, "console.log('ready'); setInterval(() => {}, 1000)"), {
    env: { ...process.env, PLUG_KEEP_SCREENS: '0' },
  });
  const exited = once(child, 'exit');
  try {
    await once(child.stdout, 'data');
    finish(root);
    expect(fs.readdirSync(root)).toHaveLength(1);
  } finally {
    child.kill('SIGKILL');
    await exited;
  }
  finish(root);
  expect(fs.readdirSync(root)).toEqual([]);
});

it('protects live children, worktrees and directories replaced after creation', () => {
  const root = workspace();
  finish(root, 'trackRunProcess(run, process.ppid)');
  finish(root, "fs.writeFileSync(join(run.runDir, '.git'), 'worktree')");
  finish(root, `
    fs.renameSync(run.runDir, run.runDir + '-original');
    fs.mkdirSync(run.runDir);
    fs.copyFileSync(join(run.runDir + '-original', '.plug-run-owner.json'), join(run.runDir, '.plug-run-owner.json'));
  `);
  finish(root);
  expect(fs.readdirSync(root)).toHaveLength(4);
});
