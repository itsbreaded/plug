import { expect, it, vi } from 'vitest';
import * as React from 'react';
import { fileIcon, fileIconName, programIcon } from '../bundled-ui/icons.js';
import { driveLetters, listPickerBase, isPickerBase, windowsRoot } from '../bundled-ui/drives.js';
import { forms } from '../bundled-ui/forms.js';
import { layers, menuKey } from '../bundled-ui/layers.js';
import { moveIndex, pickerInput, pickerStyle, searchPicker, treeFocus, treeKey } from '../bundled-ui/navigation.js';
import { attach, target } from '../bundled-ui/viewport.js';

it('matches file names before extensions and keeps unknown paths generic', () => {
  for (const [path, icon] of [
    ['C:\\repo\\PACKAGE.JSON', 'npm'], ['src/view.TSX', 'tsc'], ['vite.config.ts', 'vite'],
    ['.gitignore', 'git'], ['Dockerfile.dev', 'docker'], ['docs/index.md', 'markdown'],
    ['src/foo.py', 'python'], ['no-extension', 'file'], ['.js', 'file'], ['x.unknown', 'file'],
  ]) expect(fileIconName(path), path).toBe(icon);
});

it('shares the shell mark and preserves colored and tinted harnesses', () => {
  const h = React.createElement;
  const shell = programIcon(h, 'shell');
  expect(fileIcon(h, 'run.sh').props.style.mask).toBe(shell.props.style.mask);
  expect(shell.props.style.backgroundColor).toBe('currentColor');
  expect(programIcon(h, 'codex', 16).props).toMatchObject({
    src: './harness-icons/codex.svg', width: 16, height: 16, alt: '',
  });
});

it('keeps inputs and native dialogs mounted when a consumer rerenders', () => {
  expect(forms(React).Field).toBe(forms(React).Field);
  expect(layers(React).Dialog).toBe(layers(React).Dialog);
  const click = vi.fn();
  const button = forms(React).Button({ pending: true, onClick: click });
  expect(button.props).toMatchObject({ type: 'button', disabled: true, 'aria-busy': true });
  const event = { key: 'Enter', stopPropagation: vi.fn(), preventDefault: vi.fn() };
  button.props.onKeyDown(event);
  expect(event.stopPropagation).toHaveBeenCalledOnce();
  expect(event.preventDefault).not.toHaveBeenCalled();
  button.props.onKeyDown({ ...event, repeat: true });
  expect(event.preventDefault).toHaveBeenCalledOnce();
});

it('keeps a single active picker option and skips non-selectable group headings', () => {
  const entry = (i: number) => i === 1 || i === 3;
  expect(moveIndex(-1, 'down', 4, entry)).toBe(1);
  expect(moveIndex(1, 'up', 4, entry)).toBe(3);
  expect(moveIndex(1, 'down', 4, () => false)).toBe(-1);
  expect(pickerInput('branches', 3, 4)['aria-activedescendant']).toBe('branches-3');
  expect(pickerInput('branches', 3, 0)['aria-activedescendant']).toBeUndefined();
  const tree = treeFocus('files', 'dir name');
  expect(tree.item('dir name', 0, false)).toMatchObject({
    id: tree.container['aria-activedescendant'], 'aria-selected': true, 'aria-expanded': false, 'aria-level': 1,
  });
});

it('uses the owning document and skips disabled menu commands', () => {
  const first = { focus:vi.fn() }, last = { focus:vi.fn() };
  const menu = {
    ownerDocument:{ activeElement:last },
    querySelectorAll:(selector: string) => selector === 'button:not(:disabled)' ? [first,last] : [],
  };
  const event = {currentTarget:menu, key:'ArrowDown', stopPropagation:vi.fn(), preventDefault:vi.fn()};
  expect(menuKey(event)).toBe(true);
  expect(first.focus).toHaveBeenCalledOnce();
  menuKey({ ...event, key:'End' });
  expect(last.focus).toHaveBeenCalledOnce();
  menuKey({ ...event, key:'Home' });
  expect(first.focus).toHaveBeenCalledTimes(2);
  expect(menuKey({ ...event, key:'Escape' })).toBe(false);
});

it('uses the theme surface when the caller has no custom popover color', () => {
  const theme = { raised:'#abc', border:'#bbb', foreground:'#000' };
  expect(pickerStyle(theme, { left:1, top:2, width:300 }).background).toBe(theme.raised);
});

it('keeps feature identities and pointer selection separate from the search label', () => {
  const choose = vi.fn(), move = vi.fn(), close = vi.fn();
  const params = {
    items: [{ id:1, label:'main' }, { id:2, label:'main' }, { id:3, label:'work' }],
    text: (row: {label:string}) => row.label, query: ' MAI ', index: 1, choose, move, close,
  };
  const picker = searchPicker(params);
  expect(picker.matches).toHaveLength(2);
  picker.onKeyDown({ nativeEvent:{isComposing:true}, key:'Enter' });
  expect(choose).not.toHaveBeenCalled();
  picker.key('enter');
  expect(choose).toHaveBeenLastCalledWith(params.items[1]);
  picker.option(0).onClick();
  expect(choose).toHaveBeenLastCalledWith(params.items[0]);
  picker.key('down');
  expect(move).toHaveBeenLastCalledWith(0);
  searchPicker({ ...params, wrap:false }).key('down');
  expect(move).toHaveBeenLastCalledWith(1);
  expect(picker.key('escape')).toBe(true);
  expect(close).toHaveBeenCalledOnce();
  expect(picker.key('tab')).toBe(false);
});

it('navigates visible tree nodes and scrolls past noninteractive rows', () => {
  const move = vi.fn(), open = vi.fn();
  const rows = [{ id:'a' }, { id:'error' }, { id:'b', parent:'a' }];
  type Row = typeof rows[number];
  const tree = {
    rows, id:(item:Row) => item.id, cursor:'a', parent:(item:Row) => item.parent,
    expanded:(item:Row) => item.id === 'a' ? true : undefined,
    selectable:(item:Row) => item.id !== 'error', move, open,
  };
  treeKey('right', tree);
  expect(move).toHaveBeenLastCalledWith('b', 2);
  treeKey('left', { ...tree, cursor:'b' });
  expect(move).toHaveBeenLastCalledWith('a', 0);
  treeKey('left', tree);
  expect(open).toHaveBeenCalledWith(rows[0]);
  expect(treeKey('down', { ...tree, rows:[] })).toBe(false);
  const scroll = target();
  scroll.scroll_to_item(2);
  expect(scroll.pendingScroll).toEqual([2, 'nearest']);
});

it('delivers queued focus and scroll once, including after a viewport remount', () => {
  const state = target();
  const ref = attach(state);
  const row = { scrollIntoView: vi.fn() };
  const el = { focus: vi.fn(), children: [row] };
  state.focus();
  state.scroll_to_item(0, 'center');
  ref(el);
  expect(el.focus).toHaveBeenCalledOnce();
  expect(row.scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
  ref(null);
  state.focus();
  expect(el.focus).toHaveBeenCalledOnce();
  ref(el);
  expect(el.focus).toHaveBeenCalledTimes(2);
  expect(row.scrollIntoView).toHaveBeenCalledOnce();
  state.scroll_after_render(1);
  const next = { scrollIntoView: vi.fn() };
  ref({ ...el, children: [row, next] });
  expect(next.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  expect(state.pendingScroll).toBeNull();
});

it('resolves a cleared picker on the target and keeps real errors visible', async () => {
  expect(['', '  ', null, undefined, 'C:/', '/'].map(isPickerBase)).toEqual([true,true,true,true,false,false]);
  const listRoot = async (directory:string) => ({ directory, items:['home'] });
  const run = async () => ({ code:0, stdout:'Z:/\nC:/' });
  for (const cwd of ['C:/work', '//server/share', '']) {
    expect(await listPickerBase({ cwd, run, listRoot })).toMatchObject({ directory:'', drives:true, items:['C:', 'Z:'] });
  }
  const missing = async () => { throw Error('cannot start powershell: program not found'); };
  for (const cwd of ['/home/user', '/','']) {
    expect(await listPickerBase({ cwd, run:missing, listRoot })).toEqual({ directory:'/', items:['home'] });
  }
  await expect(listPickerBase({ cwd:'', run:async () => { throw Error('Offline'); }, listRoot })).rejects.toThrow('Offline');
});

it('keeps drive selection above Windows roots and out of Unix paths', async () => {
  for (const root of ['C:/', 'D:\\', '//server/share/', '\\\\host\\share']) expect(windowsRoot(root)).toBe(true);
  for (const path of ['/', '/home', 'C:/Users/', '//host/share/folder/']) expect(windowsRoot(path)).toBe(false);
  expect(await driveLetters(async () => ({ code: 0, stdout: 'D:/\nC:\\\r\nd:/\n' }))).toEqual(['C:', 'D:']);
  await expect(driveLetters(async () => ({ code: 1, stderr: 'Offline' }))).rejects.toThrow('Offline');
});

it('packages only local UI dependencies for each entry', async () => {
  const recovery = await import('../packages/default-bundle/mods/session-restoration/generated/bundled-ui.js');
  const jira = await import('../packages/default-bundle/mods/jira/generated/bundled-ui.js');
  const minimal = await import('../packages/default-bundle/layouts/minimal/generated/bundled-ui.js');
  const layout = await import('../packages/default-bundle/layouts/default/generated/bundled-ui.js');
  const files = await import('../packages/default-bundle/mods/files-git/generated/bundled-ui.js');
  const scheduler = await import('../packages/default-bundle/mods/scheduler/generated/bundled-ui.js');
  for (const action of ['expand','restore','detach','dock','refresh','close']) {
    const icon = files.panelIcon(React,action);
    expect(icon.props.children.props.d).toMatch(/^M/);
    expect(icon.props['aria-hidden']).toBe(true);
    expect(scheduler.panelIcon(React,action).props.children.props.d).toBe(icon.props.children.props.d);
    expect(layout.panelIcon(React,action).props.children.props.d).toBe(icon.props.children.props.d);
  }
  expect(Object.keys(recovery).sort()).toEqual(['formCss', 'forms']);
  expect(recovery.formCss).toBe(jira.formCss);
  expect(Object.keys(jira).sort()).toEqual(['formCss', 'forms']);
  expect(minimal.paletteCss).toBe(layout.paletteCss);
  expect(minimal.commandPalette).toBeTypeOf('function');
  expect(minimal).not.toHaveProperty('viewport');
  expect(layout.searchPicker).toBeTypeOf('function');
  expect(files.searchPicker).toBeTypeOf('function');
  expect(files.viewport).toBeTypeOf('function');
  expect(layout).not.toHaveProperty('viewport');
  expect(files.formCss).toBe(jira.formCss);
  expect(layout.formCss).toBe(jira.formCss);
});
