// Optional Codex SessionStart command. Only an explicitly reviewed hook runs.
// No writes, transcript access, commands in the PTY or changes to user settings.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dedicatedCodex } from './codex-hooks.mjs';
import { introduction } from './introduction.mjs';

function guidance() {
  const env = process.env;
  if (process.platform !== 'win32' || env.PLUG !== '1' || !env.PLUG_HOME ||
      !env.HC_TERMINAL_ID || !env.PLUG_PANE_ID) return;
  const event = JSON.parse(readFileSync(0, 'utf8'));
  if (event?.hook_event_name !== 'SessionStart' || event.source !== 'startup' || event.agent_type) return;

  // Run only the CLI shipped alongside this script. Verify the caller and
  // live provider even in a shell left open across a plugin disable.
  const cli = fileURLToPath(new URL('../../../../../../bin/plug.exe', import.meta.url));
  if (cli.toLowerCase() !== env.PLUG_CLI?.toLowerCase()) return;
  const read = (...args) => JSON.parse(execFileSync(cli, ['--json', ...args], {
    env: { SystemRoot: env.SystemRoot, PLUG: '1', PLUG_HOME: env.PLUG_HOME,
      HC_TERMINAL_ID: env.HC_TERMINAL_ID, PLUG_PANE_ID: env.PLUG_PANE_ID },
    encoding: 'utf8', windowsHide: true, timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'],
  })).result;
  const result = read('doctor');
  if (result?.live && result.connected && result.callerStatus === 'verified' &&
      result.providers?.includes('harness-support') &&
      dedicatedCodex(read('pane', 'process-info', '--pane', env.PLUG_PANE_ID), env.HC_TERMINAL_ID)) {
    return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: introduction } };
  }
}

try {
  const message = guidance();
  if (message) process.stdout.write(JSON.stringify(message));
} catch {
  // A missing or unavailable Plug instance must not interrupt Codex.
}
