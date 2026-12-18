import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { unixCoreSocket } from '../src/main/unix-core';

it('resolves session, state, runtime, config and explicit Unix endpoints in core order', () => {
  const home = mkdtempSync(join(tmpdir(), 'plug-discovery-'));
  try {
    const env: NodeJS.ProcessEnv = {};
    const socket = () => unixCoreSocket(env, home, 4294967294);
    expect(socket()).toBe(join(home, '.local/state/herdr-core/default/default.sock'));
    env.XDG_STATE_HOME = join(home, 'state');
    env.HC_SESSION = ' Café one ';
    expect(socket()).toBe(join(home, 'state/herdr-core/Café one/Café one.sock'));
    env.XDG_RUNTIME_DIR = join(home, 'run');
    expect(socket()).toBe(join(home, 'run/herdr-core/Café one.sock'));
    env.HC_SESSION = '../foreign';
    expect(socket).toThrow('Invalid HC_SESSION');
    env.HC_SESSION = 'work';
    env.XDG_CONFIG_HOME = join(home, 'custom');
    const config = join(env.XDG_CONFIG_HOME, 'herdr-core');
    mkdirSync(config, { recursive: true });
    writeFileSync(join(config, 'config.toml'), 'socket = "/custom #1" # comment');
    expect(socket()).toBe('/custom #1');
    env.HC_SOCKET = '/env';
    expect(socket()).toBe('/env');
  } finally { rmSync(home, { recursive: true, force: true }); }
});
