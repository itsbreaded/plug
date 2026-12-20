// Executed by bin/plug.exe, including when the desktop is closed.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');

const env = process.env;
const cli = process.execPath;
const options = { encoding:'utf8', windowsHide:true, timeout:10000, stdio:['ignore','pipe','pipe'] };
const digest = text => createHash('sha256').update(text).digest('hex');
const plain = obj => obj && typeof obj === 'object' && !Array.isArray(obj);
const profileName = /^[a-z0-9_][a-z0-9_.-]*$/i;
const profileStart = '# >>> Plug Session Restoration >>>';
const profileEnd = '# <<< Plug Session Restoration <<<';

function read(file) {
  try { return fs.readFileSync(file, 'utf8'); }
  catch (e) { if (e.code !== 'ENOENT') throw e; return null; }
}

function replace(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive:true });
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, text, { flag:'wx', mode:0o600 });
    fs.renameSync(temp, file);
  } finally { fs.rmSync(temp, { force:true }); }
}

// Profile glue only. The CLI validates the terminal and owns all recovery logic.
function loader() {
  const exe = cli.replaceAll("'", "''");
  return [
    profileStart,
    "if ($env:HC_TERMINAL_ID -and $env:PLUG_RECOVERY -ne '0' -and $Host.Name -eq 'ConsoleHost' -and (Test-Path -LiteralPath '" + exe + "')) {",
    "  if (!(Test-Path Function:codex) -and !(Test-Path Alias:codex) -and (& '" + exe + "' recovery pane-codex)) {",
    "    function global:codex {",
    "      $app = Get-Command codex -CommandType Application -ErrorAction Stop | Select-Object -First 1",
    "      $pass = @($args)",
    "      if ($pass -notcontains '--no-daemon' -and $pass[0] -notin @('--help','-h','--version','login','logout','mcp','app-server','remote-control','completion','update')) { $pass = @('--no-daemon') + $pass }",
    "      & $app.Source @pass",
    "    }",
    "  }",
    "  & '" + exe + "' recovery resume",
    '}',
    profileEnd,
  ].join('\r\n');
}

function shellEdit(text) {
  const start = text.indexOf(profileStart);
  const end = text.indexOf(profileEnd);
  if ((start < 0) !== (end < 0) || end < start || start !== text.lastIndexOf(profileStart) || end !== text.lastIndexOf(profileEnd))
    throw Error('Invalid profile markers');
  const block = start < 0 ? '' : text.slice(start, end + profileEnd.length);
  const base = block ? text.replace(block, '') : text;
  const add = block ? text.replace(block, () => loader()) : text + (text && !text.endsWith('\n') ? '\r\n' : '') + loader() + '\r\n';
  return { state: !block ? 'missing' : block === loader() ? 'installed' : 'partial', add, remove:base };
}

function agentEdit(id, data) {
  if (!plain(data)) throw Error('Invalid configuration');
  const hermes = id.startsWith('hermes:');
  const events = hermes ? ['on_session_start','on_session_end'] : ['SessionStart','SessionEnd'];
  const command = '"' + cli + '" recovery capture ' + id;
  let found = false;
  let complete = true;
  const hooks = hermes ? data : data.hooks ?? {};
  if (!plain(hooks)) throw Error('Invalid hooks');
  const add = structuredClone(data);
  const remove = structuredClone(data);
  const installed = hermes ? add : (add.hooks ??= {});
  const removed = hermes ? remove : (remove.hooks ??= {});
  for (const event of events) {
    const groups = hooks[event] ?? [];
    if (!Array.isArray(groups)) throw Error('Invalid hook list');
    const entry = hermes ? { command, timeout:10 } : { type:'command', command, timeout:10 };
    const retained = [];
    let count = 0;
    for (const group of groups) {
      const items = hermes ? [group] : group?.hooks;
      if (!Array.isArray(items)) throw Error('Invalid hook group');
      const others = items.filter(item => {
        if (!plain(item)) throw Error('Invalid hook');
        if (typeof item.command !== 'string' || !item.command.endsWith('" recovery capture ' + id) ||
            !/^".*[\\/]plug\.exe" recovery capture /i.test(item.command)) return true;
        found = true;
        count++;
        if (group.matcher || Object.keys(entry).some(key => item[key] !== entry[key])) complete = false;
        return false;
      });
      if (others.length || !items.length) retained.push(hermes ? group : { ...group, hooks:others });
    }
    if (count !== 1) complete = false;
    installed[event] = [...retained, hermes ? entry : { hooks:[entry] }];
    if (retained.length) removed[event] = retained;
    else delete removed[event];
  }
  return { state: !found ? 'missing' : complete ? 'installed' : 'partial', add, remove };
}

function hermes(profile, ...args) {
  return execFileSync('hermes.exe', [...(profile ? ['-p', profile] : []), 'config', ...args], options).trim();
}

function agentTargets() {
  const home = env.USERPROFILE;
  return [
    ['codex','Codex',path.join(env.CODEX_HOME || path.join(home,'.codex'), 'hooks.json')],
    ['claude','Claude Code',path.join(env.CLAUDE_CONFIG_DIR || path.join(home,'.claude'), 'settings.json')],
  ];
}

function targets() {
  const docs = env.PLUG_RECOVERY_DOCUMENTS || execFileSync('powershell.exe',
    ['-NoProfile','-NonInteractive','-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetFolderPath("MyDocuments")'], options).trim();
  if (!path.isAbsolute(docs)) throw Error('Cannot locate Documents');
  const units = [
    ...agentTargets(),
    ['shell:ps5','Windows PowerShell',path.join(docs,'WindowsPowerShell','Microsoft.PowerShell_profile.ps1')],
    ['shell:ps7','PowerShell 7',path.join(docs,'PowerShell','Microsoft.PowerShell_profile.ps1')],
  ];
  try {
    const config = hermes('', 'path');
    units.push(['hermes:default','Hermes',config,'']);
    const root = path.join(path.dirname(config),'profiles');
    if (fs.existsSync(root)) for (const dir of fs.readdirSync(root, {withFileTypes:true})) {
      if (dir.isDirectory() && profileName.test(dir.name) && dir.name.toLowerCase() !== 'default')
        units.push(['hermes:' + dir.name, 'Hermes · ' + dir.name, hermes(dir.name,'path'), dir.name]);
    }
  } catch { /* Hermes is optional. */ }
  return units;
}

function inspect([id,label,target,profile]) {
  const unit = { id, label, target };
  try {
    if (!path.isAbsolute(target)) throw Error();
    const raw = read(target);
    const text = raw ?? '';
    if (text.includes('\uFFFD') || text.includes('\0')) throw Error();
    const shell = id.startsWith('shell:');
    const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
    const data = profile !== undefined ? JSON.parse(hermes(profile,'get','hooks','--json') || '{}') :
      !shell && raw !== null ? JSON.parse(text.slice(bom.length)) : {};
    const edit = shell ? shellEdit(text) : agentEdit(id, data);
    unit.revision = digest(JSON.stringify([target, raw, data, cli]));
    unit.state = edit.state;
    if (/session[-_ ]?resume/i.test(text) && unit.state === 'missing') unit.state = 'conflict';
    return { unit, raw, write(action) {
      const next = action === 'remove' ? edit.remove : edit.add;
      if (profile !== undefined) hermes(profile,'set','--force','hooks', JSON.stringify(next));
      else replace(target, shell ? next : bom + JSON.stringify(next, null, 2) + '\n');
    }};
  } catch { return { unit:{ ...unit, state:'unreadable' } }; }
}

function configure(action, id, revision) {
  const row = targets().find(item => item[0] === id);
  if (!row) throw Error('Unknown integration');
  const { unit, raw, write } = inspect(row);
  const allowed = { missing:['install'], partial:['repair','remove'], installed:['remove'] };
  if (!allowed[unit.state]?.includes(action) || unit.revision !== revision || read(unit.target) !== raw)
    throw Error('Configuration changed. Refresh before trying again.');
  if (raw !== null) fs.writeFileSync(unit.target + '.plug-' + randomUUID() + '.bak', raw, {flag:'wx'});
  try {
    write(action);
    if (inspect(row).unit.state !== (action === 'remove' ? 'missing' : 'installed')) throw Error('Verification failed');
  } catch (error) {
    if (raw === null) fs.rmSync(unit.target, {force:true});
    else if (read(unit.target) !== raw) replace(unit.target, raw);
    throw error;
  }
}

module.exports = { agentTargets, targets, inspect, configure, read, replace, agentEdit, shellEdit, profileName };
