import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dedicatedCodex, editHooks, manage } from '../packages/default-bundle/mods/harness-support/codex-hooks.mjs';

it('only accepts a dedicated foreground Codex on the reported local terminal', () => {
  const current = (name: string, ...argv: string[]) => ({
    machine: null, terminal: 't2', foreground: { pid: 9, name, argv: ['C:\\Bin\\' + name, ...argv] },
  });
  const direct = current('codex.exe', '--no-daemon', 'first prompt');
  expect(dedicatedCodex(direct, 't2')).toBe(true);
  expect(dedicatedCodex(current('cmd.exe', '/c', '""C:\\Test Files\\codex.cmd" --no-daemon"'), 't2')).toBe(true);
  expect(dedicatedCodex(current('cmd.exe', '/c', 'codex.cmd --no-daemon resume id Continue', 'the', 'task'), 't2')).toBe(true);
  expect(dedicatedCodex(direct, 't3')).toBe(false);
  for (const info of [
    undefined, { ...direct, machine: 'peer' }, { ...direct, foreground: null },
    { ...direct, foreground: { ...direct.foreground, pid: 0 } },
    current('codex.exe', 'app-server', '--listen', 'unix://'),
    current('codex.exe', '--no-daemon', 'app-server'),
    current('codex.exe', '--no-daemon', '--remote=unix://'),
    current('codex.exe', 'prompt with --no-daemon'),
    current('cmd.exe', '/c', 'codex.cmd app-server --no-daemon'),
    current('cmd.exe', '/c', 'codex.cmd --no-daemon && other'),
    current('cmd.exe', '/c', 'echo codex.cmd --no-daemon'),
    current('cmd.exe', '/c', 'codex.cmd --no-daemon', 'app-server'),
  ]) expect(dedicatedCodex(info, 't2')).toBe(false);
});

const homes: string[] = [];
function fixture() {
  const home = fs.mkdtempSync(join(tmpdir(), 'plug-test-codex-'));
  homes.push(home);
  return { home, file: join(home, 'hooks.json') };
}

afterEach(() => {
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});

it('keeps unrelated bytes, numeric precision and foreign startup hooks intact', () => {
  const foreign = JSON.stringify({ hooks: [{ command: 'herdr "hooks": {}, []', type: 'command' }] });
  const source = '{\r\n "id":9007199254740993, "hooks":{"SessionStart":[' + foreign +
    '],"Stop":[]}, "other":{"hooks":{"SessionStart":[]}}\r\n}';
  const added = editHooks(source, 'install').next!;
  expect(added).toContain(foreign);
  expect(editHooks(added, 'install')).toEqual({ installed: true });
  expect(editHooks(added, 'uninstall').next).toBe(source);
  for (const original of ['{}', '{"hooks":{}}', '{"hooks":{"SessionStart":[]}}']) {
    const next = editHooks(original, 'install').next!;
    expect(JSON.parse(next).hooks.SessionStart).toHaveLength(1);
    expect(editHooks(next, 'status')).toEqual({ installed: true });
    expect(JSON.parse(editHooks(next, 'uninstall').next!).hooks.SessionStart).toEqual([]);
  }
});

it('leaves missing profiles, foreign edits, duplicate keys, invalid data and conflicting entries alone', () => {
  const { home, file } = fixture();
  expect(manage(join(home, 'absent'), 'install').error).toBe('unavailable');
  expect(fs.readdirSync(home)).toEqual([]);
  const current = editHooks('{}', 'install').next!;
  const group = JSON.parse(current).hooks.SessionStart[0];
  for (const raw of ['not json', 'null', '{"hooks":{"SessionStart":null}}', '{"hooks":[]}',
    '{"hooks":{}, "hoo\\u006bs":{}}', current.replace('startup', 'resume'),
    current.replace(' --plug-managed-startup-v1', ''), current.replace('node', 'other'),
    JSON.stringify({ hooks: { SessionStart: [group, group] } }), Buffer.from([255, 0, 1])]) {
    fs.writeFileSync(file, raw);
    for (const action of ['install', 'uninstall']) {
      expect(manage(home, action).error).toBeTruthy();
      expect(fs.readFileSync(file)).toEqual(Buffer.from(raw));
    }
  }
});

it('refuses concurrent writers and linked files, and never overwrites an existing temporary file', () => {
  const { home, file } = fixture();
  const temp = file + '.plug-tmp';
  fs.writeFileSync(temp, 'busy');
  expect(manage(home, 'install').error).toBe('conflict');
  expect(fs.readFileSync(temp, 'utf8')).toBe('busy');
  expect(fs.existsSync(file)).toBe(false);
  fs.unlinkSync(temp);
  fs.writeFileSync(file, '{}');
  fs.linkSync(file, join(home, 'linked'));
  expect(manage(home, 'install').error).toBe('conflict');
  expect(fs.readFileSync(file, 'utf8')).toBe('{}');
});
