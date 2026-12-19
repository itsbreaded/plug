import { expect, it } from 'vitest';
import worktrees from '../packages/default-bundle/mods/files-git/worktrees/main.js';
import createSettings, { migrateSettings } from '../packages/default-bundle/mods/files-git/views/files-git/panel-settings.js';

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
