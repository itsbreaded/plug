import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import {
  choices,
  directoryKey,
  inspectDirectory,
} from '../packages/default-bundle/mods/mod-compat/catalog.js';
import { saveFile, writeText } from '../packages/default-bundle/mods/mod-compat/files.js';
import {
  guestWindow,
  observeGuest,
  optionalText,
  retainCards,
} from '../packages/default-bundle/mods/mod-compat/view.js';
import { usePlacement } from '../packages/default-bundle/mods/mod-compat/panel.js';
import { browser, dispatch, discoverAgents } from '../packages/default-bundle/mods/mod-compat/desktop.js';
import { controls } from '../packages/default-bundle/mods/mod-compat/gpui.js';
import { palette, session } from '../packages/default-bundle/mods/mod-compat/herdr.js';
import compatibility from '../packages/default-bundle/mods/mod-compat/main.js';
import { renderMarkdown } from '../packages/default-bundle/mods/mod-compat/markdown.js';
import { loadGraph } from '../packages/default-bundle/mods/mod-compat/modules.js';
import { workspace } from '../packages/default-bundle/mods/mod-compat/workspace.js';

afterEach(() => {
  vi.useRealTimers();
});

it('renders nested Markdown as blocks and keeps code and raw HTML inert', () => {
  const source = [
    '## Preview',
    '',
    '- **Parent**',
    '  - *Child* with `code`',
    '  - [x] Done',
    '',
    '~~~',
    '**literal**',
    '~~~',
    '',
    '<img src="https://example.invalid/tracker">',
    '',
    '![fallback](https://example.invalid/image)',
    '',
    '[Link](https://example.invalid)',
  ].join('\n');
  const open = vi.fn();
  const html = renderToStaticMarkup(renderMarkdown(createElement, source, open));
  expect(html).toContain('<h2');
  expect(html).toMatch(/<ul.*<strong>Parent<\/strong>.*<ul.*<em>Child<\/em>.*<code[^>]*>code<\/code>/);
  expect(html).toContain('☑');
  expect(html).toContain('**literal**');
  expect(html).toContain('&lt;img');
  expect(html).toContain('fallback');
  expect(html).not.toMatch(/<img|<[^>]* (href|src)=/);
  expect(html).toContain('<button');
  expect(open).not.toHaveBeenCalled();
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
  const load = (path: string) => loadGraph(() => 'import { absent } from "' + path + '";', { herdr: {} });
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

it('keeps pane paths scoped to their machine and follows the current core snapshot', () => {
  const placement = { machine: 'peer', spaceKey: 'peer/s', tabKey: 'peer/s::t', address: 'peer/b' };
  const terminal = { address: 'peer/b', cwd: '/second', status: { app: 'demo', state: 'idle' } };
  const root = {
    type: 'row',
    children: ['a', 'b'].map((id) => ({ id, type: 'block', content: { terminal: id } })),
  };
  const space = { name: 'test', folder: '/fallback', tabs: [{ id: 't', root }] };
  const entry = { key: 'peer/s', machine: 'peer', space, terminals: [terminal] };
  const api = { listSpaces: () => [entry] };
  const current = workspace(api, placement);
  expect(current.focused()).toMatchObject({
    pane: 'b',
    cwd: '/second',
    terminal: 'peer/b',
    tab: 'peer/s::t',
  });
  expect(current.agents()).toMatchObject([{ address: 'peer/b', app: 'demo' }]);
  terminal.cwd = '/moved';
  expect(current.focused()?.cwd).toBe('/moved');
  expect(current.spaces()[0]).toMatchObject({ machine: 'peer', folder: '/fallback' });
  // A long-lived guest must see the new tab and peer while previous reads finish.
  Object.assign(placement, { machine: 'next', spaceKey: 'next/s', tabKey: 'next/s::u', address: 'next/a' });
  Object.assign(entry, { key: 'next/s', machine: 'next' });
  space.tabs[0].id = 'u';
  expect(current.spaces()[0].tabs[0]).toMatchObject({ active: true, id: 'next/s::u' });
  expect(current.focused()).toMatchObject({ terminal: 'next/a', tab: 'next/s::u' });
  expect(current.machine).toBe('next');
  expect(current.accepts('peer')).toBe(true);
  expect(current.accepts('unknown')).toBe(false);
  entry.machine = 'different';
  expect(current.panes).toThrow('Workspace changed');
  expect(current.spaces).toThrow('Workspace changed');
});

it('serializes publication across views and drops retired queued saves', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const spawn = vi.fn(async () => ({
    output: [],
    write: async () => {},
    end: async () => gate,
    completed: Promise.resolve({ code: 0 }),
  }));
  const first = writeText({ spawn }, 'C:/Demo/a', 'first', 'original');
  const second = writeText({ spawn }, 'c:/demo/A', 'second', 'original', () => {
    throw Error('retired');
  });
  await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(1));
  release();
  await Promise.all([first, expect(second).rejects.toThrow('retired')]);
  expect(spawn).toHaveBeenCalledTimes(1);
});

it('discovery isolates broken packages and skips unrelated folders', ({ onTestFinished }) => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'plug-catalog-'));
  onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ['valid', 'broken', 'missing', 'empty']) fs.mkdirSync(join(dir, name));
  fs.writeFileSync(join(dir, 'valid', 'mod.json'), '\ufeff{"title":"Files"}');
  fs.writeFileSync(join(dir, 'valid', 'main.js'), 'throw Error("Never run")');
  fs.writeFileSync(join(dir, 'broken', 'mod.json'), '{');
  fs.writeFileSync(join(dir, 'missing', 'mod.json'), '{}');
  expect(inspectDirectory(fs, { join }, dir)).toEqual([
    { name: 'broken', error: 'Invalid mod.json' },
    { name: 'missing', error: 'Missing main.js' },
    { name: 'valid', title: 'Files' },
  ]);
});

it('contributes separate right-hand tools and no launcher for disabled packages', () => {
  const panel = compatibility.panels.compat;
  expect(panel.slot).toBe('workspace.right');
  const sources = ['Team', 'Personal'].map((directory) => ({
    directory: 'C:/' + directory,
    enabled: [{ name: 'multiagent-git', title: 'Explorer, Source Control and Obsidian' }],
  }));
  const ctx = { getSetting: () => sources };
  const tools = panel.items(ctx);
  expect(new Set(tools.map((tool) => tool.title)).size).toBe(2);
  sources.pop();
  expect(panel.items(ctx)[0]).toMatchObject({ id: tools[0].id, title: 'Files & Git' });
  sources.pop();
  expect(panel.items(ctx)).toEqual([]);
});

it('legacy selection survives upgrade until explicitly removed', () => {
  const settings: Record<string, unknown> = { directory: 'C:/Mods/' };
  const ctx = { getSetting: (key: string, fallback: unknown) => settings[key] ?? fallback };
  expect(choices(ctx)[0].root).toBe('C:/Mods/multiagent-git');
  settings.package = 'My Mod';
  expect(choices(ctx)[0].root).toBe('C:/Mods/My Mod');
  settings.sources = [];
  expect(choices(ctx)).toEqual([]);
  expect(directoryKey('c:\\mods')).toBe(directoryKey('C:/Mods/'));
  expect(directoryKey('/Mods')).not.toBe(directoryKey('/mods'));
});

it('keeps the guest window private even with a read-only global window accessor', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const host = {};
  Object.defineProperty(globalThis, 'window', { configurable: true, get: () => host });
  try {
    const cx = session(vi.fn(), vi.fn());
    const bridge = browser({}, cx, controls({ createElement }, cx, vi.fn(), vi.fn()), 'test');
    const source: Record<string, string> = {
      'main.js': `import Helper from "./helper.js";
import { paint } from "./helper.js";
import { window } from "herdr";
function modules(){return new Helper()}
export default class View {values=[modules().label,paint(),window()]}`,
      'helper.js': `const draw=()=>typeof globalThis.window.paint_path;
export { draw as paint };
export default class Helper {label="OK"}`,
    };
    const View = await loadGraph((file: string) => source[file], { ...bridge, herdr: { window: () => 42 } });
    expect(new View().values).toEqual(['OK', 'function', 42]);
    expect(host).not.toHaveProperty('paint_path');
  } finally {
    if (original) Object.defineProperty(globalThis, 'window', original);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

it('tracks spawned tasks until completion and disposal', async () => {
  vi.useFakeTimers();
  const cx = session(vi.fn(), vi.fn());
  const task = cx.spawn(async () => cx.sleep(10));
  await vi.advanceTimersByTimeAsync(1);
  expect(task.is_done()).toBe(false);
  await vi.advanceTimersByTimeAsync(10);
  expect(task.is_done()).toBe(true);
  const pending = cx.spawn(vi.fn());
  cx.dispose();
  expect(pending.is_done()).toBe(true);
});

it('moves mention ranges with edits and drops a token when its label changes', () => {
  const cx = session(vi.fn(), vi.fn());
  const { base } = controls({ createElement }, cx, vi.fn(), vi.fn());
  const state = base.TextareaState.new({ value: 'Hi @a' });
  state.replace_range_with_token({ start: 3, end: 5 }, { id: '1', text: '@Amy' });
  expect(state.value()).toBe('Hi @Amy');
  state.edit('Hello @Amy');
  expect(state.content().tokens[0].range).toEqual({ start: 6, end: 10 });
  state.edit('Hello @Ami');
  expect(state.tokens()).toEqual([]);
});

it('resolves guest tab IDs in their own Space and rejects stale actions', () => {
  const action = vi.fn(),
    dispatchAction = vi.fn();
  const api = {
    action,
    dispatchAction,
    listSpaces: () => [
      { key: 'peer/a', machine: 'peer', space: { id: 'a', tabs: [{ id: 'x' }, { id: 'y' }] } },
    ],
  };
  const model = {
    spaces: () => [{ active: true, id: 'peer/a', tabs: [{ id: 'peer/a::x' }, { id: 'peer/a::y' }] }],
  };
  dispatch(api, model, 'tab.select', { id: 'peer/a::y' });
  expect(dispatchAction).toHaveBeenCalledWith('tab.select:2');
  dispatch(api, model, 'tab.rename', { id: 'peer/a::x', name: 'Example' });
  expect(action).toHaveBeenCalledWith('tab.rename', {
    machine: 'peer',
    spaceId: 'a',
    tabId: 'x',
    name: 'Example',
  });
  expect(() => dispatch(api, model, 'tab.close', { id: 'other/a::x' })).toThrow('unavailable target');
  expect(action).toHaveBeenCalledTimes(1);
});

it('passes through the active theme and translates its full ANSI palette for guests', () => {
  const ansi = Array.from({ length: 16 }, (_, i) => '#' + String(i).padStart(6, '0'));
  const theme = {
    ansi,
    accent: '#ff54bd',
    background: '#100b20',
    dim: '#a08abf',
    muted: '#c7b4e1',
    chrome: '#150e29',
    surface: '#1c1335',
  };
  const colors = palette(theme);
  expect(colors).toMatchObject({
    ...theme,
    solid: theme.accent,
    accent_foreground: theme.background,
    solid_foreground: theme.background,
  });
  expect(ansi.map((_, i) => colors['ansi' + i])).toEqual(ansi);
});

it('retains fixed panels across focus changes but scopes header state to its pane', () => {
  let prior: string, memo: unknown;
  const hooks = {
    useMemo(create: () => unknown, deps: unknown[]) {
      if (prior !== JSON.stringify(deps)) {
        prior = JSON.stringify(deps);
        memo = create();
      }
      return memo;
    },
    useLayoutEffect(effect: () => void) {
      effect();
    },
  };
  const mount = (address: string, paneBound = false) =>
    usePlacement(hooks, 'multiagent-jira', { spaceKey: address, address, paneBound }, null);
  const first = mount('a');
  expect(mount('b')).toBe(first);
  expect(first.props.terminal).toBe('b');
  expect(mount('a', true)).not.toBe(mount('b', true));
});

it('distinguishes absent text from denied access and other failures', async () => {
  const read = (code: string) => optionalText(() => Promise.reject(Object.assign(Error(code), { code })));
  await expect(read('ENOENT')).resolves.toBeNull();
  await expect(read('EACCES')).rejects.toThrow('EACCES');
  await expect(
    optionalText(() => Promise.reject(Error("Error: ENOENT: no such file or directory, open 'gone'"))),
  ).resolves.toBeNull();
});

it('redraws sibling guests only until disposal and reports real window state', () => {
  const a = session(vi.fn(), vi.fn()),
    b = session(vi.fn(), vi.fn());
  const event = new EventTarget();
  const notify = observeGuest('test', a, event, event);
  observeGuest('test', b, event, event);
  const redraw = vi.spyOn(b, 'notify');
  event.dispatchEvent(new Event('blur'));
  notify();
  b.dispose();
  notify();
  expect(redraw).toHaveBeenCalledTimes(2);
  a.dispose();
  expect(guestWindow({ visibilityState: 'hidden', hasFocus: () => false })).toMatchObject({
    active: false,
    visible: false,
  });
});

it('checks installed programs by machine and retries failed discovery', async () => {
  const run = vi
    .fn()
    .mockResolvedValueOnce({ code: 1, stderr: 'offline' })
    .mockResolvedValue({ code: 0, stdout: 'codex\n' });
  const ctx = { api: { getState: () => ({ world: { coreId: 'core' } }) }, host: { run } };
  const verify = vi.fn();
  await expect(discoverAgents(ctx, 'peer', verify)).rejects.toThrow('offline');
  const result = await discoverAgents(ctx, 'peer', verify);
  expect(result).toContainEqual(expect.objectContaining({ installed: true, run: ['codex', '--no-daemon'] }));
  expect(result).toContainEqual(expect.objectContaining({ key: 'claude', installed: false }));
  await discoverAgents(ctx, 'peer', verify);
  await discoverAgents(ctx, null, verify);
  expect(run).toHaveBeenCalledTimes(3);
  expect(run.mock.calls[0]![1]).toContain('peer');
});

it('routes tab moves and focus to the resolved machine, space and pane', () => {
  const entry = { key: 's', machine: 'peer', space: { id: 'a', tabs: [{ id: 'one' }, { id: 'two' }] } };
  const api = { listSpaces: () => [entry], action: vi.fn(), focusPane: vi.fn() };
  const model = {
    spaces: () => [{ id: 's', active: true }],
    panes: () => [{ terminal: 'peer/t', space: 's', tab: 's::two', pane: 'p' }],
  };
  dispatch(api, model, 'tab.move', { id: 's::one', index: 2 });
  expect(api.action).toHaveBeenCalledWith('tab.move', {
    machine: 'peer',
    spaceId: 'a',
    tabId: 'one',
    targetId: 'two',
    position: 'after',
  });
  dispatch(api, model, 'pane.focus', { terminal: 'peer/t' });
  expect(api.focusPane).toHaveBeenCalledWith('s', 'two', 'p');
  expect(() => dispatch(api, model, 'pane.focus', { terminal: 'gone' })).toThrow('Missing');
});

it('keeps remote helpers on their own machine and parks the existing placement', async () => {
  const helper = { address: 'peer/t', parent: 'peer/p', machine: 'peer', created_ms: 17, state: 'live' };
  const parent = { spaceKey: 'peer/s', tabId: 'tab', paneId: 'parent' };
  let placed = false;
  const api = {
    getState: () => ({ world: { connected: true, coreId: 'core', terminals: [helper] } }),
    locatePane: (address: string) => {
      if (address === 'peer/p') return parent;
      if (address === 'local') return { ...parent, spaceKey: 'local' };
      return placed ? { ...parent, tabId: 'kept', paneId: 'child' } : null;
    },
    listSpaces: () => [{ key: 'peer/s', machine: 'peer', space: { id: 's' } }],
    getActiveAddress: () => 'local',
    action: vi.fn().mockResolvedValue({ refreshed: true, tabId: 'kept', paneId: 'child' }),
    focusPane: vi.fn(),
  };
  const args = { terminal: helper.address };
  expect(() => dispatch(api, null, 'terminal.keep', { ...args, place: 'right' })).toThrow('machine');
  await dispatch(api, null, 'terminal.keep', args);
  expect(api.action).toHaveBeenCalledWith('terminal.keep', expect.objectContaining({
    machine: 'peer', spaceId: 's', coreId: 'core', parent: 'peer/p', created_ms: 17,
  }));
  expect(api.focusPane).toHaveBeenCalledWith('peer/s', 'kept', 'child');
  placed = true;
  await dispatch(api, null, 'terminal.park', args);
  expect(api.action).toHaveBeenCalledWith('terminal.park', expect.objectContaining({
    tabId: 'kept', paneId: 'child', spaceId: 's',
  }));
  expect(api.focusPane).toHaveBeenLastCalledWith('peer/s', 'tab', 'parent');
});

it('parks Obsidian editors during navigation while still allowing eviction and shutdown', () => {
  class Editor {
    open = vi.fn();
    detach = vi.fn();
  }
  const editors = [new Editor(), new Editor()];
  const [first, second] = editors;
  const evictFirst = first.detach;
  const closeSecond = second.detach;
  const cards = {
    editors,
    editor: first,
    selected: 'a' as string | null,
    folder: 'vault',
    machineLoaded: 'local',
    loaded: true,
    syncSelection: vi.fn(),
    select(file: string | null) {
      this.selected = file;
      if (!file) this.editor.detach();
      else {
        first.detach();
        this.editor = first;
      }
    },
    syncFolder() {
      this.machineLoaded = 'peer';
      this.selected = null;
      this.editor.detach();
    },
    deactivate() {
      for (const editor of this.editors) editor.detach();
    },
  };
  retainCards(cards);
  cards.select(null);
  expect(evictFirst).not.toHaveBeenCalled();
  expect(editors).not.toContain(cards.editor);
  cards.editor = second;
  cards.selected = 'b';
  cards.syncFolder();
  expect(closeSecond).not.toHaveBeenCalled();
  expect(cards.syncSelection).toHaveBeenCalledWith(undefined, false, true);
  cards.select('c');
  expect(evictFirst).toHaveBeenCalledTimes(1);
  cards.deactivate();
  expect(evictFirst).toHaveBeenCalledTimes(2);
  expect(closeSecond).toHaveBeenCalledTimes(1);
});

it('joins a pending card check only in the same vault and machine', () => {
  class Editor {
    access?: { checking: boolean };
    open = vi.fn();
    detach = vi.fn();
  }
  const editors = [new Editor(), new Editor()];
  const cards = {
    editors,
    editor: editors[0],
    folder: 'tickets',
    machine: 'peer',
    syncFolder: vi.fn(),
    syncSelection: vi.fn(),
    deactivate: vi.fn(),
    select(_file: string) {
      this.editor = this.editors.at(-1)!;
      this.editor.access ??= { checking: true };
    },
  };
  retainCards(cards);
  cards.select('card.md');
  const pending = cards.editor;
  editors.reverse();
  cards.select('card.md');
  expect(cards.editor).toBe(pending);
  expect(cards.editors).toBe(editors);
  cards.machine = 'local';
  cards.select('card.md');
  expect(cards.editor).not.toBe(pending);
});
