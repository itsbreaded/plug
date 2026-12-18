import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { saveFile } from '../packages/default-bundle/mods/mod-compat/files.js';
import { afterEach, expect, it, vi } from 'vitest';
import { loadGraph } from '../packages/default-bundle/mods/mod-compat/modules.js';
import { session } from '../packages/default-bundle/mods/mod-compat/herdr.js';

afterEach(() => {
  vi.useRealTimers();
});

it('links shared helper modules once per mount and isolates state between mounts', async () => {
  const files: Record<string, string> = {
    'main.js': `import { id as direct } from "./shared.js";
import { other } from "./other.js";
export default class Example { ids = [direct, other]; }`,
    'other.js': `import { id } from "./shared.js";
export const other = id;`,
    'shared.js': `import * as host from "test";
export const id = host.allocate();`,
  };
  const allocate = vi.fn(() => ({}));
  const mount = () => loadGraph((name: string) => files[name], { test: { allocate } });
  const First = await mount();
  const Second = await mount();
  const first = new First();
  expect(first.ids[0]).toBe(first.ids[1]);
  expect(first.ids[0]).not.toBe(new Second().ids[0]);
  expect(allocate).toHaveBeenCalledTimes(2);
});

it('diagnoses unsupported imports, missing host members and cycles before running the view', async () => {
  const load = (path: string) =>
    loadGraph(() => 'import { absent } from "' + path + '";', { herdr: {} });
  await expect(load('../sibling.js')).rejects.toThrow('unsupported import ../sibling.js');
  await expect(load('herdr')).rejects.toThrow('missing herdr.absent');
  await expect(load('./main.js')).rejects.toThrow('Cyclic import');
});

it('cancels timers and ignores late work after a tab closes', () => {
  vi.useFakeTimers();
  const redraw = vi.fn();
  const report = vi.fn();
  const cx = session(redraw, report);
  const tick = cx.timer.every(10, redraw);
  vi.advanceTimersByTime(10);
  tick.cancel();
  vi.advanceTimersByTime(10);
  cx.spawn(redraw);
  cx.timer.after(1, redraw);
  cx.dispose();
  cx.notify();
  cx.error(Error('late'));
  vi.runAllTimers();
  expect(redraw).toHaveBeenCalledTimes(1);
  expect(report).not.toHaveBeenCalled();
  expect(() => cx.check()).toThrow('unloaded');
});

it('publishes complete text and refuses stale, invalid UTF-8 or conflicting creates', () => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'plug-compat-test-'));
  const path = join(dir, 'draft.txt');
  try {
    const original = '\ufeffdraft\r\n';
    saveFile(fs, path, original, null);
    expect(() => saveFile(fs, path, 'second', null)).toThrow();
    expect(() => saveFile(fs, path, 'second', 'draft\n')).toThrow('changed on disk');
    expect(fs.readFileSync(path, 'utf8')).toBe(original);
    saveFile(fs, path, 'updated', original);
    expect(fs.readFileSync(path, 'utf8')).toBe('updated');
    fs.writeFileSync(path, Buffer.from([0xff]));
    expect(() => saveFile(fs, path, 'lossy', '\ufffd')).toThrow();
    expect(fs.readFileSync(path)).toEqual(Buffer.from([0xff]));
    expect(fs.readdirSync(dir)).toEqual(['draft.txt']);
  } finally {
    fs.unlinkSync(path);
    fs.rmdirSync(dir);
  }
});
