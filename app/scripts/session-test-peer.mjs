import fs from 'node:fs';
import path from 'node:path';
import { hcCommand } from './lib-run.mjs';

export function connectSessionPeer(run, peer) {
  const gate = path.join(peer.runDir, 'disconnected');
  const connector = path.join(peer.runDir, 'connect.cjs');
  const isolated = Object.fromEntries(Object.entries(peer.env).filter(([name]) =>
    /^(HC_SOCKET|HC_SESSION|XDG_CONFIG_HOME|XDG_STATE_HOME|XDG_DATA_HOME|XDG_RUNTIME_DIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA)$/i.test(name)));
  fs.writeFileSync(connector, `
    const { spawn } = require('node:child_process');
    const { existsSync } = require('node:fs');
    const gate = ${JSON.stringify(gate)};
    if (existsSync(gate)) process.exit(1);
    const child = spawn('hc.exe', ['connect', '--session', ${JSON.stringify(peer.session)}],
      { env: { ...process.env, ...${JSON.stringify(isolated)} }, stdio: 'inherit', windowsHide: true });
    const timer = setInterval(() => { if (existsSync(gate)) child.kill(); }, 100);
    child.on('error', () => { clearInterval(timer); process.exitCode = 1; });
    child.on('exit', code => { clearInterval(timer); process.exitCode = code ?? 1; });
  `);
  const reply = hcCommand(['machine', 'add', '--via', `"${process.execPath}" "${connector}"`, '--name', 'peer',
    '--session', peer.session, '--temp', '--json'], run.env);
  if (reply.status !== 0) throw new Error(reply.stderr || reply.stdout || 'Could not connect disposable peer');
  return {
    disconnect: () => fs.writeFileSync(gate, ''),
    reconnect: () => fs.unlinkSync(gate),
  };
}
