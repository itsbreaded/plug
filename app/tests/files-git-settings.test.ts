import { expect, it, vi } from 'vitest';
import { loadPanelPlacement, panelPlacement } from '../packages/default-bundle/mods/files-git/panel-placement.js';
import worktrees from '../packages/default-bundle/mods/files-git/worktrees/main.js';
import createSettings, { migrateSettings } from '../packages/default-bundle/mods/files-git/views/files-git/panel-settings.js';
import createPanelState from '../packages/default-bundle/mods/files-git/views/files-git/panel-state.js';

it('remembers the changes list without forgetting Explorer or another tab’s diff', () => {
  const { PanelState } = createPanelState({ changeTree: { WORKING_GROUP_KEYS: ['changes', 'staged'] } });
  const values = new Map<string, string>();
  const storage = { getItem: values.get.bind(values), setItem: values.set.bind(values) };
  const first = { tab: 'first', cwd: '/work' };
  const second = { ...first, tab: 'second' };
  const panel = new PanelState(storage);
  panel.rememberSelection(first, { tab: 'Explorer', file: '/work/code.js' });
  const selection = { tab: 'Source Control', group: 'changes', file: 'README.md' };
  panel.rememberSelection(first, selection);
  new PanelState(storage).rememberSelection(second, selection);
  panel.rememberSelection(first, { ...selection, file: null });
  const restored = new PanelState(storage);
  expect(restored.getView(first)).toMatchObject({ mode: 'Source Control', explorerFile: '/work/code.js' });
  expect(restored.getView(first).sourceFile).toBeUndefined();
  expect(restored.getView(first).sourceGroup).toBeUndefined();
  expect(restored.getView(second)).toMatchObject({ sourceFile: 'README.md', sourceGroup: 'changes' });
});

it('fits a saved window without losing its normal size and flushes a pending resize on dock', async () => {
  const screen = { availWidth: 1024, availHeight: 768 };
  vi.stubGlobal('screen', screen);
  vi.stubGlobal('window', new EventTarget());
  const set = vi.fn(async () => {});
  const ctx = {
    signal: new AbortController().signal,
    storage: { get: async () => ({ detached: true, width: 1500, height: -1, lists: { tree: 'bad', narrow: 0, wide: 780 } }), set },
  };
  try {
    await loadPanelPlacement(ctx);
    const panel = panelPlacement(ctx);
    expect(panel.open).toBe(false);
    expect(panel.detached).toBe(true);
    expect(panel.listWidth('tree', 270)).toBe(270);
    expect(panel.listWidth('narrow', 270)).toBe(0);
    expect(panel.listWidth('wide', 270)).toBe(780);
    expect(panel.options()).toMatchObject({ width: 1024, height: 768 });
    Object.assign(screen, { availWidth: 1920, availHeight: 1080 });
    expect(panel.options()).toMatchObject({ width: 1500, height: 900 });
    panel.options().onResize({ width: 980, height: 750 });
    panel.options().onResize({ width: 990, height: 760 });
    panel.remember({ open: true, detached: false });
    expect(set).toHaveBeenCalledExactlyOnceWith({ open: true, detached: false, width: 990, height: 760, lists: { narrow: 0, wide: 780 } }, 'panel-placement');
  } finally {
    vi.unstubAllGlobals();
  }
});

function fixture(disabledMods: string[] = []) {
  const values: Record<string, unknown> = {};
  const settings = { disabledMods, pluginSettings: { 'git-worktrees': { 'branch.enabled': false, 'worktrees.enabled': true } } };
  const ctx = {
    api: { getState: () => ({ settings }) },
    getSetting: (key: string, fallback?: unknown) => values[key] ?? fallback,
    setSetting: async (key: string, value: unknown) => { values[key] = value; },
  };
  const previous: Record<string, unknown> = {
    settings: { refreshSeconds: 17, folderLimit: 30000, vault: 'C:\\Notes', vaults: { peer: '/cards' } },
    editorView: { mode: 'Preview', codeSize: 17, previewSize: 32 },
    'source-tree': true,
  };
  const migrate = () => migrateSettings(ctx, worktrees.settings, (name: string) => previous[name]);
  return { values, migrate, panel: createSettings({ ctx }) };
}

it('imports Git switches, non-preset limits, editor choices and machine folders without overwriting later edits', async () => {
  const { migrate, panel, values } = fixture();
  await migrate();
  expect(values).toMatchObject({ 'branch.enabled': false, 'worktrees.enabled': true, markdownMode: 'Preview',
    codeSize: '17', previewSize: '28', sourceTree: true });
  expect(panel.panelSettings()).toMatchObject({ refreshSeconds: 17, folderLimit: 20000 });
  expect(panel.vaultFor(null)).toBe('C:/Notes');
  expect(await panel.setVaultFolder('peer', '')).toBe(true);
  values['branch.enabled'] = true;
  values.refreshSeconds = '30';
  values.sourceTree = false;
  await migrate();
  expect(values['branch.enabled']).toBe(true);
  expect(values.sourceTree).toBe(false);
  expect(panel.panelSettings().refreshSeconds).toBe(30);
  expect(panel.vaultFor('peer')).toBe('');
  expect(panel.vaultFor(null)).toBe('C:/Notes');
});

it('keeps former Git features off when the old plugin was explicitly disabled', async () => {
  const { migrate, values } = fixture(['plugin:git-worktrees']);
  await migrate();
  expect(values).toMatchObject({ 'branch.enabled': false, 'repository.enabled': false, 'worktrees.enabled': false });
});

it('keeps absolute root folders when normalizing the Markdown location', async () => {
  const { panel } = fixture();
  await panel.setVaultFolder('peer', '/');
  await panel.setVaultFolder(null, 'C:/');
  expect(panel.vaultFor('peer')).toBe('/');
  expect(panel.vaultFor(null)).toBe('C:/');
});
