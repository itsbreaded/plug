import fs from 'node:fs';
import path from 'node:path';
import { hcCommand } from './lib-run.mjs';

export function connectSessionPeer(run, peer, { delayMs = 0 } = {}) {
  const gate = path.join(peer.runDir, 'disconnected');
  const connector = path.join(peer.runDir, 'connect.cjs');
  const isolated = Object.fromEntries(Object.entries(peer.env).filter(([name]) =>
    /^(HC_SOCKET|HC_SESSION|XDG_CONFIG_HOME|XDG_STATE_HOME|XDG_DATA_HOME|XDG_RUNTIME_DIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA)$/i.test(name)));
  fs.writeFileSync(connector, `
    const { spawn } = require('node:child_process');
    const { existsSync } = require('node:fs');
    const gate = ${JSON.stringify(gate)};
    if (existsSync(gate)) process.exit(1);
    const delay = ${JSON.stringify(delayMs)};
    const child = spawn('hc.exe', ['connect', '--session', ${JSON.stringify(peer.session)}],
      { env: { ...process.env, ...${JSON.stringify(isolated)} }, stdio: delay ? ['pipe','pipe','inherit'] : 'inherit', windowsHide: true });
    if (delay) {
      // Each direction has its own FIFO. Vary delivery time without reordering
      // bytes or adding one full network delay per chunk.
      const delays = Array.isArray(delay) ? delay : [delay];
      function forward(input, output) {
        let index = 0;
        const queue = [];
        function deliver() {
          while (queue.length && queue[0].due <= performance.now()) {
            const { chunk } = queue.shift();
            if (!output.destroyed) output.write(chunk);
          }
          if (queue.length) setTimeout(deliver, queue[0].due - performance.now());
        }
        input.on('data', chunk => {
          queue.push({ chunk, due: performance.now() + delays[index++ % delays.length] });
          if (queue.length === 1) deliver();
        });
      }
      forward(process.stdin, child.stdin);
      forward(child.stdout, process.stdout);
      process.stdin.on('end', () => child.kill());
      child.on('exit', () => process.stdin.destroy());
    }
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
