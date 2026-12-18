import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { IsolationRefusal, SCHEMA, verifyIsolation } from '../src/main/isolation';

const roots: string[] = [];

function makeIsolatedRun() {
  const root = fs.mkdtempSync(path.join(process.platform === 'win32' ? os.tmpdir() : fs.realpathSync('/tmp'), 'plug-iso-test-'));
  roots.push(root);
  const runId = `plug-test-${Math.random().toString(36).slice(2, 10)}`;
  const runDir = path.join(root, runId);
  const appHome = path.join(runDir, 'app-home');
  const stateDir = path.join(runDir, 'state', 'herdr-core', runId);
  const configDir = path.join(runDir, 'config', 'herdr-core');
  const workDir = path.join(runDir, 'work');
  for (const dir of [
    appHome,
    stateDir,
    configDir,
    workDir,
    path.join(runDir, 'home'),
    path.join(runDir, 'config'),
    path.join(runDir, 'state'),
    path.join(runDir, 'data'),
    path.join(runDir, 'runtime'),
    path.join(runDir, 'cache'),
    path.join(runDir, 'localappdata'),
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const socketPath = process.platform === 'win32' ? `\\\\.\\pipe\\${runId}` : path.join(runDir, 'hc.sock');
  if (process.platform !== 'win32') {
    fs.chmodSync(runDir, 0o700);
    servers.push(net.createServer().listen(socketPath));
  }
  const coreId = 'core-' + Math.random().toString(16).slice(2);
  const manifest = {
    schema: SCHEMA,
    runId,
    runDir,
    appHome,
    stateDir,
    configDir,
    workDir,
    socketPath,
    session: runId,
    coreId,
  };
  const env: Record<string, string> = {
    HOME: path.join(runDir, 'home'),
    USERPROFILE: path.join(runDir, 'home'),
    APPDATA: path.join(runDir, 'config'),
    LOCALAPPDATA: path.join(runDir, 'localappdata'),
    XDG_CONFIG_HOME: path.join(runDir, 'config'),
    XDG_STATE_HOME: path.join(runDir, 'state'),
    XDG_DATA_HOME: path.join(runDir, 'data'),
    XDG_CACHE_HOME: path.join(runDir, 'cache'),
    XDG_RUNTIME_DIR: path.join(runDir, 'runtime'),
    HC_SESSION: runId,
    HC_SOCKET: socketPath,
  };
  const writeManifest = () =>
    fs.writeFileSync(path.join(appHome, 'isolation.json'), JSON.stringify(manifest, null, 2));
  writeManifest();
  fs.writeFileSync(path.join(stateDir, 'core.json'), JSON.stringify({ info: { id: coreId } }));
  return {
    root,
    runDir,
    appHome,
    stateDir,
    configDir,
    workDir,
    socketPath,
    coreId,
    manifest,
    env,
    writeManifest,
  };
}

const servers: net.Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('isolation verification', () => {
  it('accepts a complete isolated run manifest with verified core state', () => {
    const run = makeIsolatedRun();
    const manifest = verifyIsolation({
      appHome: run.appHome,
      env: run.env,
      userHome: path.join(run.root, 'unrelated-user-home'),
      defaultSocketEnv: '\\\\.\\pipe\\herdr-core-owner-default.sock',
    });
    expect(manifest.coreId).toBe(run.coreId);
    expect(manifest.socketPath).toBe(run.socketPath);
  });

  it('refuses missing manifest, missing core state and core id disagreement', () => {
    const missing = makeIsolatedRun();
    fs.rmSync(path.join(missing.appHome, 'isolation.json'));
    expect(() =>
      verifyIsolation({
        appHome: missing.appHome,
        env: missing.env,
        userHome: path.join(missing.root, 'uh'),
      }),
    ).toThrow(IsolationRefusal);
    expect(() =>
      verifyIsolation({
        appHome: missing.appHome,
        env: missing.env,
        userHome: path.join(missing.root, 'uh'),
      }),
    ).toThrow(/missing isolation manifest/);

    const noState = makeIsolatedRun();
    fs.rmSync(path.join(noState.stateDir, 'core.json'));
    expect(() =>
      verifyIsolation({
        appHome: noState.appHome,
        env: noState.env,
        userHome: path.join(noState.root, 'uh'),
      }),
    ).toThrow(/core state not initialized/);

    const mismatch = makeIsolatedRun();
    fs.writeFileSync(
      path.join(mismatch.stateDir, 'core.json'),
      JSON.stringify({ info: { id: 'different-core' } }),
    );
    expect(() =>
      verifyIsolation({
        appHome: mismatch.appHome,
        env: mismatch.env,
        userHome: path.join(mismatch.root, 'uh'),
      }),
    ).toThrow(/disagrees with manifest coreId/);
  });

  it('refuses default-looking or mismatched endpoints and env leakage', () => {
    const run = makeIsolatedRun();
    const userHome = path.join(run.root, 'uh');
    expect(() =>
      verifyIsolation({
        appHome: run.appHome,
        env: { ...run.env, HC_SOCKET: '\\\\.\\pipe\\herdr-core-owner-default.sock' },
        userHome,
      }),
    ).toThrow(/HC_SOCKET mismatch/);

    run.manifest.socketPath = '\\\\.\\pipe\\herdr-core-owner-default.sock';
    run.writeManifest();
    expect(() =>
      verifyIsolation({
        appHome: run.appHome,
        env: { ...run.env, HC_SOCKET: run.manifest.socketPath },
        userHome,
      }),
    ).toThrow(/default core pipe|default core socket/);
    run.manifest.socketPath = run.socketPath;
    run.writeManifest();

    expect(() =>
      verifyIsolation({ appHome: run.appHome, env: { ...run.env, XDG_STATE_HOME: run.root }, userHome }),
    ).toThrow(/XDG_STATE_HOME/);
    expect(() =>
      verifyIsolation({ appHome: run.appHome, env: { ...run.env, HC_SESSION: 'other-session' }, userHome }),
    ).toThrow(/HC_SESSION mismatch/);
    expect(() => verifyIsolation({ appHome: userHome, env: run.env, userHome })).toThrow(
      /app home is the user home/,
    );
  });
});
