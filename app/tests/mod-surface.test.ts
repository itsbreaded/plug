import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CellData } from '@wterm/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tabKeyOf, paneAddress } from '../src/renderer/src/app/world-utils';
import { ModsService } from '../src/main/mods-service';
import { PluginSecretsStore } from '../src/main/plugin-secrets';
import { AppStorage, pluginFileKey } from '../src/main/storage';
import { PluginLifetime, waitForPluginRetirement } from '../src/renderer/src/app/plugin-lifetime';
import { readTerminalRows } from '../src/renderer/terminal/ghostty-surface';

const homes: string[] = [];
function temporaryHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'plug-mod-surface-'));
  homes.push(home);
  return home;
}

afterEach(() => {
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});

it('keeps the OS border independent of the retired theme preference and custom settings', () => {
  const home = temporaryHome();
  const file = path.join(home, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ themeWindowBorder: false, customKey: 42 }));
  const storage = new AppStorage({ appHome: home, bundledDir: path.join(home, 'bundle') });
  expect(storage.getSettings()).not.toHaveProperty('themeWindowBorder');
  expect(storage.getSettings().windowBorder).toBe(true);
  storage.setSettings({ themeWindowBorder: true, windowBorder: false });
  expect(storage.getSettings().windowBorder).toBe(false);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(saved).not.toHaveProperty('themeWindowBorder');
  expect(saved.customKey).toBe(42);
});

it('links editable user plugins, confines assets and unlinks only the registration', async () => {
  const home = temporaryHome(), folder = temporaryHome(), outside = temporaryHome();
  const manifest = path.join(folder, 'mod.json');
  const source = path.join(folder, 'main.js');
  fs.writeFileSync(manifest, JSON.stringify({ id: 'dev', title: 'Local development' }));
  fs.writeFileSync(source, "import './nested.js'");
  fs.writeFileSync(path.join(folder, 'nested.js'), 'export default 42');
  fs.writeFileSync(path.join(outside, 'other.js'), 'unrelated');
  fs.symlinkSync(outside, path.join(folder, 'escape'), 'junction');
  const options = { userDir: home, bundledDir: home, skipBundled: true, onSnapshot() {}, log() {} };
  let service = new ModsService(options);
  try {
    await service.start();
    await expect(service.changeLink('link', 'relative')).rejects.toMatchObject({ code: 'invalid_params' });
    await expect(service.changeLink('link', outside)).rejects.toMatchObject({ code: 'invalid_params' });
    await expect(service.changeLink('link', folder, true, ['dev'])).rejects.toMatchObject({ code: 'conflict' });
    const registration = await service.changeLink('link', folder, true);
    expect(registration).toMatchObject({ id: 'dev', linked: true });
    await expect(service.changeLink('link', folder)).rejects.toMatchObject({ code: 'conflict' });
    expect(service.getSnapshot().plugins).toMatchObject([{ id: 'dev', source: 'user', title: 'Local development',
      linked: true, enabledByDefault: false }]);
    await service.stop();
    service = new ModsService(options);
    const snapshot = await service.start();
    const url = snapshot.plugins[0]!.url;
    expect(await (await fetch(url)).text()).toBe("import './nested.js'");
    expect(await (await fetch(new URL('nested.js', url))).text()).toBe('export default 42');
    expect((await fetch(new URL('escape/other.js', url))).status).toBe(403);
    fs.writeFileSync(manifest, JSON.stringify({ id: 'replacement' }));
    const edited = await service.rescan('manual');
    expect(edited.plugins).toMatchObject([{ id: 'dev', error: expect.stringContaining('identity changed') }]);
    expect((await fetch(url)).status).toBe(404);
    await expect(service.changeLink('unlink', 'replacement')).rejects.toMatchObject({ code: 'target_gone' });
    expect(await service.changeLink('unlink', 'dev')).toMatchObject({ linked: false });
    expect(service.getSnapshot().plugins).toHaveLength(0);
    expect(fs.readFileSync(manifest, 'utf8')).toBe(JSON.stringify({ id: 'replacement' }));
    expect(fs.readFileSync(source, 'utf8')).toBe("import './nested.js'");
  } finally { await service.stop(); }
});

it('refuses to unlink installed plugins or overwrite malformed registrations', async () => {
  const home = temporaryHome(), folder = temporaryHome();
  const installed = path.join(home, 'mods', 'installed');
  for (const dir of [installed, folder]) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'mod.json'), '{"id":"installed"}');
    fs.writeFileSync(path.join(dir, 'main.js'), 'export default {}');
  }
  const service = new ModsService({ userDir: home, bundledDir: home, skipBundled: true, onSnapshot() {}, log() {} });
  try {
    await service.start();
    await expect(service.changeLink('link', folder)).rejects.toMatchObject({ code: 'conflict' });
    await expect(service.changeLink('unlink', 'installed')).rejects.toMatchObject({ code: 'target_gone' });
    fs.mkdirSync(path.join(home, 'plugin-links'));
    const file = path.join(home, 'plugin-links', pluginFileKey('other') + '.json');
    fs.writeFileSync(file, 'keep this');
    fs.writeFileSync(path.join(folder, 'mod.json'), '{"id":"other"}');
    await expect(service.changeLink('link', folder)).rejects.toMatchObject({ code: 'conflict' });
    await expect(service.changeLink('unlink', 'other')).rejects.toMatchObject({ code: 'target_gone' });
    expect(fs.readFileSync(file, 'utf8')).toBe('keep this');
    expect(fs.existsSync(path.join(installed, 'main.js'))).toBe(true);
  } finally { await service.stop(); }
});

it('keeps plugin discovery available when legacy data disappears or cannot be read', async () => {
  const appHome = temporaryHome();
  const storage = new AppStorage({ appHome, bundledDir: appHome });
  const folder = path.join(appHome, 'mods', 'working');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'mod.json'), '{"id":"working"}');
  fs.writeFileSync(path.join(folder, 'main.js'), 'export default {}');
  fs.rmdirSync(storage.dataDir);
  const service = new ModsService({
    userDir: appHome, bundledDir: appHome, skipBundled: true, onSnapshot() {}, log() {},
    legacyStorage: ids => storage.legacyPluginStorage(ids),
  });
  try {
    expect(await service.start()).toMatchObject({ plugins: [{ id: 'working' }], errors: [] });
    storage.setPluginData('working', 'saved');
    expect(storage.getPluginData('working')).toBe('saved');
    const denied = vi.spyOn(storage, 'legacyPluginStorage').mockImplementationOnce(() => {
      throw Object.assign(new Error('Permission denied'), { code: 'EACCES' });
    });
    try {
      expect(await service.rescan('manual')).toMatchObject({
        plugins: [{ id: 'working' }],
        errors: [{ path: storage.dataDir, message: expect.stringContaining('Permission denied') }],
      });
    } finally { denied.mockRestore(); }
    expect((await service.rescan('manual')).errors).toEqual([]);
  } finally { await service.stop(); }
});

it('versions nested Layout imports and assets without replacing unrelated Layouts', async () => {
  const home = temporaryHome();
  const tree = path.join(home, 'layouts', 'desk', 'lib');
  fs.mkdirSync(tree, { recursive: true });
  for (const name of ['desk', 'other']) fs.writeFileSync(path.join(home, 'layouts', name + '.js'), '');
  const leaf = path.join(tree, 'value.js');
  fs.writeFileSync(leaf, 'export default 1');
  const service = new ModsService({
    userDir: home, bundledDir: home, skipBundled: true, onSnapshot() {}, log() {},
  });
  try {
    const urls = () => service.getSnapshot().layouts.map(layout => layout.url);
    await service.start();
    const [desk, other] = urls();
    const url = (base: string) => new URL('./desk/lib/value.js', base);
    expect(await (await fetch(url(desk!))).text()).toBe('export default 1');
    // Let chokidar complete initial enumeration before writing.
    await new Promise(resolve => setTimeout(resolve, 200));
    fs.writeFileSync(leaf, 'export default 2');
    await vi.waitFor(() => expect(url(urls()[0]!).href).not.toBe(url(desk!).href), { timeout: 5000 });
    expect(urls()[1]).toBe(other);
    expect(await (await fetch(url(urls()[0]!))).text()).toBe('export default 2');
    expect((await fetch(new URL('./desk/%2e%2e%5csecret', desk))).status).toBe(403);
  } finally {
    await service.stop();
  }
});

it('keeps identical remote and local desktop IDs separate', () => {
  expect(tabKeyOf('peer/space', 'same')).not.toBe(tabKeyOf('space', 'same'));
  const pane = { content: { terminal: 'same' } } as Parameters<typeof paneAddress>[1];
  expect(paneAddress('peer', pane)).toBe('peer/same');
  expect(paneAddress(null, pane)).toBe('same');
});

it('migrates the former image theme and remembers turning off the toggle', () => {
  const options = { appHome: temporaryHome(), bundledDir: 'missing' };
  const storage = new AppStorage(options);
  const base = storage.getSettings().theme;
  expect(storage.setSettings({ theme: 'terminal-background' })).toMatchObject({
    theme: base, followTerminalBackground: true,
  });
  storage.setSettings({ followTerminalBackground: false });
  expect(new AppStorage(options).getSettings()).toMatchObject({ theme: base, followTerminalBackground: false });
});

it('preserves client opacity and ignores legacy machine and Space backgrounds', () => {
  const options = { appHome: temporaryHome(), bundledDir: 'missing' };
  const backgrounds = {
    all: { kind: 'gradient', from: '#123456', to: '#abcdef', opacity: 0.4 },
    'machine:peer': { kind: 'image', path: 'D:/test.png', fit: 'tile', opacity: 0.1 },
    'space:peer/work': { kind: 'plain' },
  };
  new AppStorage(options).setSettings({ terminalBackgrounds: { ...backgrounds, 'machine:': { kind: 'image' } } });
  const saved = new AppStorage(options).getSettings().terminalBackgrounds;
  expect(saved).toEqual({ all: backgrounds.all });
  const storage = new AppStorage(options);
  storage.setSettings({ terminalBackgrounds: { 'machine:peer': backgrounds['machine:peer'] } });
  expect(storage.getSettings().terminalBackgrounds).toEqual({});
  storage.setSettings({ terminalBackgrounds: { all: { kind: 'image' } } });
  expect(storage.getSettings().terminalBackgrounds).toEqual({});
});

it('only lets explicit appearance preferences override Layout suggestions', () => {
  const home = temporaryHome();
  const storage = new AppStorage({ appHome: home, bundledDir: path.join(home, 'bundle') });
  expect(storage.setSettings({ layout: 'desk' }).appearanceOverrides).toEqual([]);
  storage.setSettings({ theme: 'dark', terminalFontSize: 14 });
  expect(storage.setSettings({ layout: 'default' }).appearanceOverrides).toEqual(['theme', 'terminalFontSize']);
  const saved = JSON.parse(fs.readFileSync(path.join(home, 'settings.json'), 'utf8'));
  expect(saved).not.toHaveProperty('appearanceOverrides');
  expect(saved).not.toHaveProperty('terminalFontFamily');
});

it('merges independent sound changes over a saved shared tone across restarts', () => {
  const home = temporaryHome();
  const options = { appHome: home, bundledDir: path.join(home, 'bundle') };
  fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ sounds: { enabled: false, tone: 'Pulse' } }));
  const storage = new AppStorage(options);
  storage.setSettings({ sounds: { events: { error: 'Silent' } } });
  storage.setSettings({ sounds: { events: { blocked: 'System' } } });
  storage.setSettings({ sounds: { enabled: true } });
  expect(new AppStorage(options).getSettings().sounds).toEqual({
    enabled: true, tone: 'Pulse', events: { error: 'Silent', blocked: 'System' },
  });
});

describe('plugin persistence', () => {
  it('keeps named plugin entries separate from aliases and other owners after restart', () => {
    const options = { appHome: temporaryHome(), bundledDir: 'missing' };
    const storage = new AppStorage(options);
    storage.setPluginData('a', { names: ['alias'] });
    storage.setPluginData('a', { rules: 5 }, 'detection');
    storage.setPluginData('b', { rules: 3 }, 'detection');
    const reboot = new AppStorage(options);
    expect(reboot.getPluginData('a')).toEqual({ names: ['alias'] });
    expect(reboot.getPluginData('a', 'detection')).toEqual({ rules: 5 });
    expect(reboot.getPluginData('b', 'detection')).toEqual({ rules: 3 });
    expect(reboot.getPluginData('a', 'Detection')).toBeUndefined();
    expect(() => reboot.setPluginData('a', 1, '')).toThrow(/key/);
  });

  it('uses exact identities and preserves unowned legacy and mismatched data', () => {
    const appHome = temporaryHome();
    const options = { appHome, bundledDir: appHome };
    const storage = new AppStorage(options);
    const legacy = path.join(storage.dataDir, 'issue_team.json');
    fs.writeFileSync(legacy, '{broken');
    const ids = ['issue/team', 'issue_team', 'ISSUE_TEAM', '予約', 'CON', '__proto__', '\ud800', '\ufffd'];
    for (const id of ids) storage.setPluginData(id, id);
    const reboot = new AppStorage(options);
    for (const id of ids) expect(reboot.getPluginData(id)).toBe(id);
    expect(reboot.legacyPluginStorage(ids)[0]?.message).toContain('issue/team, issue_team, ISSUE_TEAM');
    expect(fs.readFileSync(legacy, 'utf8')).toBe('{broken');
    const file = path.join(storage.dataDir, 'plugins-v1', `${pluginFileKey('issue/team')}.json`);
    fs.writeFileSync(file, JSON.stringify({ version: 1, id: 'other', value: 1 }));
    expect(() => reboot.setPluginData('issue/team', 2)).toThrow(/ownership/);
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).value).toBe(1);
    expect(() => reboot.recoverLegacyPluginData('recovered', 'issue_team.json')).toThrow();
    fs.writeFileSync(legacy, JSON.stringify({ old: true }));
    reboot.recoverLegacyPluginData('recovered', 'issue_team.json');
    reboot.recoverLegacyPluginData('recovered', 'issue_team.json');
    expect(reboot.getPluginData('recovered')).toEqual({ old: true });
    expect(() => reboot.recoverLegacyPluginData('issue_team', 'issue_team.json')).toThrow(/already has data/);
  });

  it('writes individual JSON fields safely and recovers after a persistence failure', () => {
    const appHome = temporaryHome();
    const storage = new AppStorage({ appHome, bundledDir: appHome });
    storage.setPluginSetting('__proto__', '__proto__', null);
    storage.setPluginSetting('second', 'field', false);
    storage.setPluginSetting('second', 'zero', 0);
    storage.setPluginSetting('second', 'field', true);
    expect(() => storage.setPluginSetting('second', 'field', undefined)).toThrow(/JSON/);
    expect(storage.getSettings().pluginSettings).toEqual(JSON.parse('{"__proto__":{"__proto__":null},"second":{"field":true,"zero":0}}'));

    const blockedHome = temporaryHome();
    const blocked = new AppStorage({ appHome: blockedHome, bundledDir: blockedHome });
    const target = path.join(blockedHome, 'settings.json');
    fs.mkdirSync(target);
    expect(() => blocked.setPluginSetting('a', 'key', 1)).toThrow();
    fs.rmdirSync(target);
    expect(blocked.setPluginSetting('a', 'key', 2).pluginSettings).toEqual({ a: { key: 2 } });
  });

  it('serializes credential rotation, scopes entries and preserves data when decrypt fails', async () => {
    const home = temporaryHome();
    let available = true;
    let corrupt = false;
    let rotate = false;
    const provider = {
      available: async () => available,
      encrypt: async (value: string) => Buffer.from(`encrypted:${value}`),
      decrypt: async (bytes: Buffer) => {
        if (corrupt) throw Error('simulated provider error');
        return { result: bytes.toString().slice(10), shouldReEncrypt: rotate };
      },
    };
    const secrets = new PluginSecretsStore(home, provider);
    await secrets.use('a', { kind: 'set', name: 'token', value: 'first' });
    await secrets.use('b', { kind: 'set', name: 'token', value: 'second' });
    rotate = true;
    const [old] = await Promise.all([
      secrets.use('a', { kind: 'get', name: 'token' }),
      secrets.use('a', { kind: 'set', name: 'token', value: '' }),
    ]);
    expect(old).toBe('first');
    const reboot = new PluginSecretsStore(home, provider);
    expect(await reboot.use('a', { kind: 'get', name: 'token' })).toBe('');
    available = false;
    await expect(reboot.use('b', { kind: 'get', name: 'token' })).rejects.toThrow(/unavailable/);
    expect(await reboot.use('a', { kind: 'has', name: 'missing' })).toBe(false);
    available = true;
    corrupt = true;
    await expect(reboot.use('b', { kind: 'set', name: 'token', value: 'different' })).rejects.toThrow(/decrypted/);
    corrupt = false;
    expect(await reboot.use('b', { kind: 'get', name: 'token' })).toBe('second');
    await reboot.use('b', { kind: 'delete', name: 'token' });
    expect(await reboot.use('b', { kind: 'get', name: 'token' })).toBeUndefined();
  });
});

it('awaits both registered and late service cleanup on retirement', async () => {
  const controller = new AbortController();
  const life = new PluginLifetime(controller.signal, () => {});
  let order = '';
  const early = Promise.withResolvers<void>();
  const late = Promise.withResolvers<void>();
  life.register(async () => { await early.promise; order += 'early '; });
  const start = late.promise.then(() => life.register(() => { order += 'late '; }));
  const retired = life.retired(start);
  controller.abort();
  early.resolve();
  late.resolve();
  await waitForPluginRetirement(retired, new AbortController().signal);
  expect(order).toBe('early late ');
});

it('reads oldest-first retained rows, preserving graphemes and wrap pairs', () => {
  const makeCell = (chars: string, width = 1): CellData =>
    ({ char: chars.codePointAt(0) ?? 0, chars, width, fg: 256, bg: 256, flags: 0 });
  const rows = [
    [makeCell('文', 2), makeCell('', 0), makeCell('👩‍💻')],
    [makeCell('é'), makeCell(String.fromCodePoint(0x10eeee)), makeCell('X')],
    [makeCell('Z'), makeCell(' '), makeCell(' ')],
  ];
  const core = {
    getRows: () => 1, getCols: () => 3, getScrollbackCount: () => 2,
    getScrollbackLineLen: () => 3,
    getScrollbackCell: (offset: number, col: number) => rows[1 - offset]![col]!,
    getCell: (_row: number, col: number) => rows[2]![col]!,
    getScrollbackRowMetadata: (offset: number) => ({ wrapsToNext: offset === 1, continuesPrevious: offset === 0 }),
    getRowMetadata: () => ({ wrapsToNext: false, continuesPrevious: false }),
  };
  const result = readTerminalRows(core, 2, 0, 3, { start: 0, count: 2 });
  expect(result).toEqual({
    start: 0, truncated: true,
    rows: [{ text: '文👩‍💻', wrapsToNext: true }, { text: 'é X', wrapsToNext: false }],
  });
  expect(readTerminalRows(core, 2, 2, 1, {}).rows).toEqual([{ text: 'Z', wrapsToNext: false }]);
});
