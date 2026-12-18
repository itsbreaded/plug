import { expect, it, vi } from 'vitest';
import { WorldService } from '../src/main/world-service';

it('projects the first root cwd per machine without changing saved folders', async () => {
  const service = new WorldService({
    pipePath: 'unused',
    clipboardReader: async () => ({ hasText: false, text: '', hasImage: false, imagePng: null }),
  });
  const children = ['t1', 't2'].map(terminal => ({ type: 'block', id: terminal, content: { terminal } }));
  const space = { id: 's', name: 'Custom', folder: '/saved', tabs: [
    { id: 'a', root: { type: 'row', children } }, { id: 'b', root: children[1] },
  ] };
  const root = { address: 't1', cwd: '/launch', last_cwd: '/last', foreground: { cwd: '/live' } };
  const remote = [{ address: 'ssh/t2' }];
  const request = vi.fn(async (method: string) => {
    if (method === 'doc.get') return { value: { spaces: [space] } };
    if (method !== 'terminal.list') throw Error(method);
    return { machines: [{ name: 'ssh', state: 'connected' }], terminals: [
      root, { address: 't2', cwd: '/other' }, { address: 'ssh/t1', cwd: '/remote' }, ...remote,
    ] };
  });
  Object.assign(service, { client: { isConnected: true, request } });
  const folders = async () => {
    await service.refresh();
    return service.getSnapshot().docs.map(doc => doc.spaces[0].folder);
  };
  expect(await folders()).toEqual(['/live', '/remote']);
  root.foreground.cwd = '/changed';
  expect(await folders()).toEqual(['/changed', '/remote']);
  root.foreground.cwd = '';
  expect(await folders()).toEqual(['/last', '/remote']);
  root.last_cwd = '';
  expect(await folders()).toEqual(['/launch', '/remote']);
  children.shift();
  expect(await folders()).toEqual(['/other', '/saved']);
  remote.pop();
  await service.refresh();
  expect(service.getSnapshot().docs[1].spaces).toEqual([]);
  expect(service.getSnapshot().docs[0].spaces[0].name).toBe('Custom');
  expect(space.folder).toBe('/saved');
});
