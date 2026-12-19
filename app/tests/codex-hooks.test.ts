import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { editHooks, manage } from '../packages/default-bundle/mods/harness-support/codex-hooks.mjs';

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
