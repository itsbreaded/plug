// Probe the installed npm bundle only in a disposable Windows profile. No Plug
// hook is installed. Keep the input-empty case alongside the positive control.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { introduction } from '../packages/default-bundle/mods/harness-support/introduction.mjs';

assert.equal(process.platform, 'win32');
assert.ok(process.argv[2], 'Pass the isolated @google/gemini-cli package folder');
const pkg = resolve(process.argv[2]);
const manifest = JSON.parse(fs.readFileSync(join(pkg, 'package.json'), 'utf8'));
assert.equal(manifest.name, '@google/gemini-cli');
assert.equal(manifest.version, '0.74.1');
const requests = [];
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  requests.push(body);
  res.setHeader('Content-Type', 'text/event-stream');
  res.end('data: ' + JSON.stringify({
    candidates: [{ content: { role: 'model', parts: [{ text: 'Received' }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 1, totalTokenCount: 21 },
  }) + '\n\n');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  for (const event of [null, 'SessionStart', 'BeforeAgent']) for (const prompt of [true, false]) {
    const root = fs.mkdtempSync(join(tmpdir(), 'plug-gemini-'));
    const profile = join(root, '.gemini');
    const cwd = join(root, 'repo');
    for (const dir of [profile, cwd]) fs.mkdirSync(dir);
    const write = (file, value) => fs.writeFileSync(join(profile, file), JSON.stringify(value));
    write('trustedFolders.json', { [cwd]: 'TRUST_FOLDER' });
    fs.writeFileSync(join(cwd, 'GEMINI.md'), 'Existing project guidance.');
    const response = { hookSpecificOutput: { hookEventName: event, additionalContext: introduction } };
    fs.writeFileSync(join(cwd, 'fixture.cjs'), 'process.stdout.write(' + JSON.stringify(JSON.stringify(response)) + ')');
    write('settings.json', {
      general: { enableAutoUpdate: false },
      security: { auth: { selectedType: 'gemini-api-key' } },
      hooks: event ? { [event]: [{
        matcher: event === 'SessionStart' ? 'startup' : '*',
        hooks: [{ name: 'probe', type: 'command', command: 'node fixture.cjs' }],
      }] } : {},
    });
    const env = {
      ...Object.fromEntries(['Path', 'SystemRoot', 'ComSpec', 'PATHEXT', 'WINDIR'].map(k => [k, process.env[k]])),
      LOCALAPPDATA: root, APPDATA: root, USERPROFILE: root, HOME: root, GEMINI_CLI_HOME: root,
      TEMP: root, TMP: root, GEMINI_API_KEY: 'fixture', CI: '1', NO_BROWSER: '1',
      GOOGLE_GEMINI_BASE_URL: 'http://127.0.0.1:' + server.address().port,
      GEMINI_CLI_SYSTEM_SETTINGS_PATH: join(root, 'system.json'),
    };
    requests.length = 0;
    const args = [join(pkg, manifest.bin.gemini), '-m', 'gemini-2.5-flash'];
    if (prompt) args.push('-p', 'User fixture question');
    const sends = prompt || event === 'SessionStart';
    const run = promisify(execFile)(process.execPath, args, { env, cwd, windowsHide: true, timeout: 25000 });
    run.child.stdin.end();
    if (sends) await run;
    else await assert.rejects(run, { code: 42, stderr: /No input provided/ });
    assert.equal(requests.length, Number(sends));
    if (sends) {
      assert.ok(requests[0].includes('Existing project guidance.'));
      assert.equal(requests[0].includes('User fixture question'), prompt);
      assert.equal(requests[0].split(introduction).length - 1, Number(!!event));
    }
    console.log(event ?? 'Baseline', prompt ? 'prompt' : 'empty stdin', requests.length, 'model requests');
  }
} finally {
  server.close();
}
