// Run only from the disposable Codex and Claude Code fixtures. Read the
// packaged guide as a child of the harness. Never add it to the model input.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { resolve } = require('node:path');

function checkGuide(home) {
  const cli = resolve(__dirname, '../dist/Plug-win32-x64/bin/plug.exe');
  assert.equal(process.env.PLUG_HOME, resolve(home));
  assert.equal(process.env.PLUG_CLI, cli);
  const call = command => JSON.parse(execFileSync(cli, [command, '--json'], {
    encoding: 'utf8', windowsHide: true, timeout: 5000,
  })).result;
  assert.match(call('--skill').text, /plug space create/);
  const context = call('context');
  assert.equal(context.callerStatus, 'verified');
  assert.equal(context.caller.paneId, process.env.PLUG_PANE_ID);
  assert.equal(context.caller.terminal, process.env.HC_TERMINAL_ID);
  return context.caller.paneId;
}

module.exports = checkGuide;
if (require.main === module) console.log('ClaudeHookMarker', checkGuide(process.argv[2]));
