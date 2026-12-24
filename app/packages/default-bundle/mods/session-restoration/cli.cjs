const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { installedAgents, availableTargets, agentTargets, targets, inspect, configure, read, replace, profileName } = require('./integrations.cjs');

const env = process.env;
const options = { encoding:'utf8', windowsHide:true, timeout:4000, stdio:['ignore','pipe','pipe'] };
const validSession = value => typeof value === 'string' && /^[a-zA-Z0-9_][\w.:-]{5,255}$/.test(value);
const isAgent = id => id === 'codex' || id === 'claude' ||
  (typeof id === 'string' && id.startsWith('hermes:') && profileName.test(id.slice(7)));

function terminal() {
  const address = env.HC_TERMINAL_ID;
  if (!/^t[a-z0-9]+$/.test(address) || env.PLUG_RECOVERY === '0') return;
  const hc = (...args) => JSON.parse(execFileSync('hc.exe', args, options));
  const core = hc('server','status').core?.id;
  const pane = hc('get', address, '--json');
  if (!core || pane.address !== address || !pane.keep || !pane.created_ms || !pane.pid || pane.state !== 'live') return;
  const key = createHash('sha256').update(JSON.stringify([core,address,pane.created_ms])).digest('hex');
  const file = path.join(env.LOCALAPPDATA, 'Plug', 'SessionRestoration', key + '.json');
  return { file, pane, key };
}

function capture(id, payload, current) {
  if (!current || !isAgent(id) || !validSession(payload.session_id)) return;
  const { pane, file, key } = current;
  if (payload.terminal_id && payload.terminal_id !== pane.address) return;
  const event = payload.hook_event_name ?? payload.event;
  const hermes = id.startsWith('hermes:');
  const ending = event === (hermes ? 'on_session_end' : 'SessionEnd');
  if (!ending && event !== (hermes ? 'on_session_start' : 'SessionStart')) return;
  const old = JSON.parse(read(file) ?? 'null');
  if (ending && old && (old.session !== payload.session_id || old.id !== id)) return;
  // Codex reports "other" on /quit and may end several loaded chats.
  // Only the matching SessionEnd can retire a record. Never recreate it.
  if (ending && (id === 'codex' || ['clear','logout','prompt_input_exit','exit'].includes(payload.reason))) {
    if (old) fs.unlinkSync(file);
    return;
  }
  if (typeof payload.cwd !== 'string' || !path.isAbsolute(payload.cwd)) return;
  replace(file, JSON.stringify({ key, id, session:payload.session_id, cwd:payload.cwd, pid:pane.pid }));
}

function resumeArgs({ id, session }) {
  if (!isAgent(id) || !validSession(session)) return;
  if (id === 'codex') return ['codex','--no-daemon','resume',session];
  if (id === 'claude') return ['claude','--resume',session];
  return ['hermes', ...(id === 'hermes:default' ? [] : ['-p', id.slice(7)]), '--resume', session];
}

function countdown(agent) {
  const input = process.stdin;
  return new Promise(resolve => {
    console.log('Plug · Resuming ' + agent + ' in 3 seconds. Press Esc to cancel.');
    const timer = setTimeout(() => done(true), 3000);
    const cancel = () => done(false);
    function done(launch) {
      clearTimeout(timer);
      input.off('data', cancel);
      input.setRawMode(false);
      input.pause();
      resolve(launch);
    }
    input.setRawMode(true);
    input.once('data', cancel);
  });
}

async function resume() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return;
  const current = terminal();
  if (!current || current.pane.pid !== process.ppid) return;
  const { file, key, pane } = current;
  const text = read(file);
  if (!text) return;
  const record = JSON.parse(text);
  if (record.key !== key || record.pid === pane.pid || !path.isAbsolute(record.cwd) || !fs.statSync(record.cwd).isDirectory()) return;
  const args = resumeArgs(record);
  if (!args || !installedAgents().includes(args[0])) return;
  const target = (record.id.startsWith('hermes:') ? targets() : agentTargets()).find(([id]) => id === record.id);
  if (!target || inspect(target).unit.state !== 'installed') return;
  // Claim this shell before waiting so a second profile load cannot undo Esc.
  const claim = JSON.stringify({ ...record, pid:pane.pid });
  replace(file, claim);
  if (!await countdown(args[0])) return;
  const fresh = terminal();
  if (fresh?.key !== key || fresh.pane.pid !== pane.pid || read(file) !== claim ||
      inspect(target).unit.state !== 'installed') return;
  // Never feed a command into an existing PTY. Run the fixed executable as
  // the profile's foreground child. PowerShell also resolves npm .cmd shims.
  const result = spawnSync('powershell.exe', ['-NoProfile','-Command',
    '$app = Get-Command ' + args[0] + ' -CommandType Application -ErrorAction Stop | Select-Object -First 1; & $app.Source ' +
    args.slice(1).map(arg => "'" + arg + "'").join(' ') + '; exit $LASTEXITCODE'],
    { cwd:record.cwd, stdio:'inherit' });
  if (result.status !== 0) console.error('Plug could not resume the conversation. Use the agent’s session picker.');
}

async function main([action = 'status', id, revision]) {
  try {
    if (action === 'agents') return console.log(JSON.stringify(installedAgents()));
    if (process.platform !== 'win32') throw Error('Experimental recovery currently requires Windows.');
    if (action === 'capture') {
      if (env.HC_TERMINAL_ID && !process.stdin.isTTY) capture(id, JSON.parse(fs.readFileSync(0,'utf8')), terminal());
    } else if (action === 'pane-codex') {
      if (inspect(agentTargets()[0]).unit.state === 'installed' && terminal()?.pane.pid === process.ppid) console.log('enabled');
    } else if (action === 'resume') await resume();
    else if (action === 'status') {
      const agents = installedAgents();
      // Opening Settings must not run a discovered agent's config command.
      const deferHermes = id === '--passive' && agents.includes('hermes');
      const units = availableTargets(agents, undefined, deferHermes).map(target => target.unit);
      console.log(JSON.stringify({ cli:process.execPath, agents, units, ...(deferHermes && { deferHermes }) }));
    } else if (['install','repair','remove'].includes(action)) configure(action, id, revision);
    else throw Error('Usage: plug recovery agents | status | install|repair|remove <unit> <revision>');
  } catch (error) {
    // A global hook must never block a harness or leak input on failure.
    if (action === 'capture' || action === 'pane-codex') return;
    if (action === 'resume') return console.error('Plug skipped recovery. Check Session Restoration settings.');
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { main, capture, resumeArgs };
