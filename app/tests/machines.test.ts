import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { olderCore, updateMachine } from '../src/main/machine-update';
import { WorldService } from '../src/main/world-service';
import { sshSuggestions } from '../src/main/ssh-config';

it('offers one literal alias per unsaved SSH endpoint and preserves distinct ports', async () => {
  const home = await mkdtemp(join(tmpdir(), 'plug-ssh-'));
  const dir = join(home, '.ssh');
  try {
    expect(await sshSuggestions([], home)).toEqual([]);
    await mkdir(dir);
    await writeFile(join(dir, 'config'), `
      Include *.conf
      Host desk renamed # exclude this comment
        HostName=Example.org.
        User me
        ProxyJump gateway
      Host extra
        HostName example.org
        Port 2200
      Host build-? !build-x
        HostName %h.example.org
      Host build-a
      Host *
        Port 22
      Match exec "never run this"
        HostName ignored
    `);
    await writeFile(join(dir, 'a.conf'), 'Include config\nHost "lab"\n HostName 2001:db8::1\n');
    expect(await sshSuggestions([{target:'other@EXAMPLE.org:22'}, {target:'[2001:db8::1]:22'}], home)).toEqual([
      {alias:'build-a', address:'build-a.example.org:22'},
      {alias:'extra', address:'example.org:2200'},
    ]);
    expect((await sshSuggestions([{target:'renamed'}], home)).map(s => s.alias)).toEqual(['build-a','extra','lab']);
    expect((await sshSuggestions([{target:'desk',via:true}], home)).map(s => s.alias)).toEqual(['build-a','desk','extra','lab']);
  } finally {
    await rm(home, { recursive: true });
  }
});

const cli = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({
  execFile: Object.assign(vi.fn(), { [Symbol.for('nodejs.util.promisify.custom')]: cli }),
}));

it('offers updates only for older remote builds', () => {
  expect(olderCore('0.1.22', '0.1.23')).toBe(true);
  expect(olderCore('0.1.9', '0.1.10')).toBe(true);
  expect(olderCore('1.2.3-rc.2', '1.2.3-rc.10')).toBe(true);
  expect(olderCore('1.2.3-rc', '1.2.3')).toBe(true);
  for (const remote of ['1.2.4', '1.2.3', '1.2.3+custom', null, 'unknown']) {
    expect(olderCore(remote, '1.2.3')).toBe(false);
  }
});

it('uses the saved name on the selected core and rejects stale or mismatched updates', async () => {
  const machine = { name: 'desktop', target: 'office', version: '0.1.22' };
  await expect(updateMachine(machine, '0.1.22', 'test')).rejects.toThrow('No update');
  expect(cli).not.toHaveBeenCalled();
  cli.mockResolvedValueOnce({ stdout: 'hc 0.1.20' });
  await expect(updateMachine(machine, '0.1.23', 'test')).rejects.toThrow('differs');
  cli.mockResolvedValueOnce({ stdout: 'hc 0.1.23' }).mockRejectedValueOnce(new Error('unreachable'));
  await expect(updateMachine(machine, '0.1.23', 'test')).rejects.toThrow('unreachable');
  cli.mockResolvedValueOnce({ stdout: 'hc 0.1.23' }).mockResolvedValueOnce({ stdout: '{"version":"0.1.23"}' });
  expect(await updateMachine(machine, '0.1.23', 'test')).toEqual({ version: '0.1.23' });
  expect(cli).toHaveBeenLastCalledWith('hc', ['machine', 'update', 'desktop'], expect.objectContaining({
    env: expect.objectContaining({ HC_SOCKET: 'test' }), windowsHide: true,
  }));
});

it('uses registry methods for rename and removal', async () => {
  const service = new WorldService({
    pipePath: 'test',
    clipboardReader: async () => ({ hasText: false, text: '', hasImage: false, imagePng: null }),
  });
  const request = vi.fn();
  Object.assign(service, {client: {isConnected: true, request}});
  vi.spyOn(service, 'refresh').mockResolvedValue();
  await service.action('machine.rename', {name: 'old', newName: 'desk'});
  await service.action('machine.remove', {name: 'desk'});
  expect(request.mock.calls).toEqual([
    ['machine.rename', {machine:'old', new_name:'desk'}],
    ['machine.rm', {machine:'desk'}],
  ]);
});
