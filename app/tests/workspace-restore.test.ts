import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import type { PaneBlock, SpaceDoc } from '@plug/sdk';
import { visibleSpaces } from '../src/main/doc-tree';
import { AppStorage } from '../src/main/storage';

it('seeds a private dev view once and keeps it across fresh runtime homes', () => {
  const base = mkdtempSync(join(tmpdir(), 'plug-view-'));
  try {
    const options = { appHome: join(base, 'installed'), bundledDir: base };
    const installed = new AppStorage(options);
    const dev = (run: string) => new AppStorage({
      ...options, runtimeHome: join(base, run), viewHome: join(base, 'checkout'),
    });
    installed.setView({ activeSpace: 'original' });
    const first = dev('one');
    expect(first.getView().activeSpace).toBe('original');
    first.setView({ activeSpace: 'dev', layoutState: { default: { idle: false } } });
    expect(installed.getView().activeSpace).toBe('original');
    installed.setView({ activeSpace: 'other' });
    expect(dev('two').getView()).toMatchObject({
      activeSpace: 'dev', layoutState: { default: { idle: false } },
    });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

it('removes missing bindings without losing a parent slot, mod pane or intentionally empty Space', () => {
  const pane = (id: string): PaneBlock => ({ id, type: 'block', content: { terminal: id } });
  const spaces: SpaceDoc[] = [
    { id: 'empty', tabs: [] },
    { id: 'gone', tabs: [{ id: 'old', root: pane('missing') }] },
    { id: 'live', tabs: [{ id: 'tab', root: { id: 'root', type: 'row', children: [
      { id: 'mod', type: 'block', content: { mod: 'panel' } },
      { id: 'slot', type: 'column', size: { weight: 3 }, children: [pane('missing'), pane('here')] },
    ] } }] },
  ];
  const before = structuredClone(spaces);
  const visible = visibleSpaces(spaces, id => id === 'here');
  expect(visible.map(space => space.id)).toEqual(['empty', 'live']);
  expect(visible[1]?.tabs[0]?.root).toMatchObject({
    children: [{ id: 'mod' }, { id: 'here', size: { weight: 3 } }],
  });
  expect(spaces).toEqual(before);
});
