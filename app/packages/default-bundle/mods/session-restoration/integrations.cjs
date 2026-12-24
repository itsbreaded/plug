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

// Windows can return a different drive or directory case at each launch.
// Compare the generated command exactly except for this executable's path.
function matchesInstalled(actual, expected) {
  if (actual === expected) return true;
  if (process.platform !== 'win32' || typeof actual !== 'string') return false;
  const exe = expected.includes(cli) ? cli : cli.replaceAll("'", "''");
  return actual.replaceAll(new RegExp(RegExp.escape(exe), 'gi'), () => exe) === expected;
}

function shellEdit(text) {
  const start = text.indexOf(profileStart);
  const end = text.indexOf(profileEnd);
  if ((start < 0) !== (end < 0) || end < start || start !== text.lastIndexOf(profileStart) || end !== text.lastIndexOf(profileEnd))
    throw Error('Invalid profile markers');
  const block = start < 0 ? '' : text.slice(start, end + profileEnd.length);
  const base = block ? text.replace(block, '') : text;
  const add = block ? text.replace(block, () => loader()) : text + (text && !text.endsWith('\n') ? '\r\n' : '') + loader() + '\r\n';
  return { state: !block ? 'missing' : matchesInstalled(block, loader()) ? 'installed' : 'partial', add, remove:base };
}

function isPlugHook(item, id) {
  const { command } = item;
  if (typeof command !== 'string') return false;
  if (id === 'codex' && /^& '(?:[^']|'')*[\\/]plug\.exe' recovery capture codex$/i.test(command)) return true;
  return command.endsWith('" recovery capture ' + id) && /^".*[\\/]plug\.exe" recovery capture /i.test(command);
}

function agentEdit(id, data) {
  if (!plain(data)) throw Error('Invalid configuration');
  const hermes = id.startsWith('hermes:');
  const events = hermes ? ['on_session_start','on_session_end'] : ['SessionStart','SessionEnd'];
  // Codex evaluates Windows commands in PowerShell, where a quoted path is a string.
  const executable = id === 'codex' ? "& '" + cli.replaceAll("'", "''") + "'" : '"' + cli + '"';
  const command = executable + ' recovery capture ' + id;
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
    const timeout = id === 'codex' && event === 'SessionEnd' ? 3 : 10;
    const entry = hermes ? { command, timeout } : { type:'command', command, timeout };
    const retained = [];
    let count = 0;
    for (const group of groups) {
      const items = hermes ? [group] : group?.hooks;
      if (!Array.isArray(items)) throw Error('Invalid hook group');
      const others = items.filter(item => {
        if (!plain(item)) throw Error('Invalid hook');
        if (!isPlugHook(item, id)) return true;
        found = true;
        count++;
        // Codex clamps the former 10-second SessionEnd timeout to three.
        const legacy = timeout === 3 && item.timeout === 10;
        if (group.matcher || !matchesInstalled(item.command, command) ||
            (!hermes && item.type !== entry.type) || (!legacy && item.timeout !== timeout)) complete = false;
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

// Inspect PATH without launching agents, loading a shell profile or trusting config folders.
function installedAgents(search = env.PATH ?? '') {
  const windows = process.platform === 'win32';
  const dirs = search.split(path.delimiter).map(dir => dir.replace(/^"|"$/g, '')).filter(path.isAbsolute);
  const extensions = windows ? ['.exe', '.cmd', '.bat', '.com'] : [''];
  return ['codex','claude','pi','omp','hermes'].filter(name => dirs.some(dir => extensions.some(ext => {
    const file = path.join(dir, name + ext);
    try {
      if (!fs.statSync(file, {throwIfNoEntry:false})?.isFile()) return false;
      if (!windows) fs.accessSync(file, fs.constants.X_OK);
      return true;
    } catch { return false; }
  })));
}

function agentTargets() {
  const home = env.USERPROFILE;
  return [
    ['codex','Codex',path.join(env.CODEX_HOME || path.join(home,'.codex'), 'hooks.json')],
    ['claude','Claude Code',path.join(env.CLAUDE_CONFIG_DIR || path.join(home,'.claude'), 'settings.json')],
  ];
}

function targets(agents = installedAgents(), deferHermes = false) {
  const docs = env.PLUG_RECOVERY_DOCUMENTS || execFileSync('powershell.exe',
    ['-NoProfile','-NonInteractive','-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetFolderPath("MyDocuments")'], options).trim();
  if (!path.isAbsolute(docs)) throw Error('Cannot locate Documents');
  const units = [
    ...agentTargets(),
    ['shell:ps5','Windows PowerShell',path.join(docs,'WindowsPowerShell','Microsoft.PowerShell_profile.ps1')],
    ['shell:ps7','PowerShell 7',path.join(docs,'PowerShell','Microsoft.PowerShell_profile.ps1')],
  ];
  const offline = !agents.includes('hermes');
  if (!offline && deferHermes) return units;
  try {
    const config = offline ? path.join(env.HERMES_HOME || path.join(env.USERPROFILE,'.hermes'), 'config.yaml') : hermes('', 'path');
    units.push(['hermes:default','Hermes',config,offline ? null : '']);
    const root = path.join(path.dirname(config),'profiles');
    if (fs.existsSync(root)) for (const dir of fs.readdirSync(root, {withFileTypes:true})) {
      if (dir.isDirectory() && profileName.test(dir.name) && dir.name.toLowerCase() !== 'default')
        units.push(['hermes:' + dir.name, 'Hermes · ' + dir.name, offline ? path.join(root,dir.name,'config.yaml') : hermes(dir.name,'path'), offline ? null : dir.name]);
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
    // Without Hermes, only remove known Plug registrations from existing profiles.
    let document;
    if (profile === null) {
      if (!text.includes('recovery capture ' + id)) return { unit:{ ...unit, state:'missing' } };
      document = require('./generated/yaml.cjs').parseDocument(text);
      if (document.errors.length || document.warnings.length) throw Error('Invalid profile');
    }
    const data = document ? document.toJS({maxAliasCount:0}).hooks :
      profile !== undefined ? JSON.parse(hermes(profile,'get','hooks','--json') || '{}') :
      !shell && raw !== null ? JSON.parse(text.slice(bom.length)) : {};
    const edit = shell ? shellEdit(text) : agentEdit(id, data);
    unit.revision = digest(JSON.stringify([target, raw, data, cli, profile]));
    unit.state = edit.state;
    if (/session[-_ ]?resume/i.test(text) && unit.state === 'missing') unit.state = 'conflict';
    return { unit, raw, write(action) {
      const next = action === 'remove' ? edit.remove : edit.add;
      if (document) {
        if (action !== 'remove') throw Error('Hermes is unavailable');
        for (const event of ['on_session_start','on_session_end']) {
          const hooks = data[event] ?? [];
          for (let i = hooks.length - 1; i >= 0; i--) {
            if (isPlugHook(hooks[i], id)) document.deleteIn(['hooks', event, i]);
          }
          if (hooks.length && !next[event]?.length) document.deleteIn(['hooks', event]);
        }
        replace(target, bom + document.toString());
      } else if (profile !== undefined) hermes(profile,'set','--force','hooks', JSON.stringify(next));
      else replace(target, shell ? next : bom + JSON.stringify(next, null, 2) + '\n');
    }};
  } catch { return { unit:{ ...unit, state:'unreadable' } }; }
}

function availableTargets(agents, id, deferHermes = false) {
  const rows = targets(agents, deferHermes);
  return rows.filter(row => id === undefined || row[0] === id).map(row => {
    const target = inspect(row);
    const { unit } = target;
    const available = unit.id.startsWith('shell:')
      ? agents.some(agent => ['codex','claude','hermes'].includes(agent))
      : agents.includes(unit.id.split(':')[0]);
    if (!available) {
      if (unit.state !== 'installed' && unit.state !== 'partial') return null;
      unit.removeOnly = true;
    }
    return { row, ...target };
  }).filter(Boolean);
}

function configure(action, id, revision) {
  if (!id) throw Error('Missing integration');
  const [target] = availableTargets(installedAgents(), id);
  if (!target || (target.unit.removeOnly && action !== 'remove')) throw Error('Integration unavailable. Refresh before trying again.');
  const { unit, raw, write } = target;
  const allowed = { missing:['install'], partial:['repair','remove'], installed:['remove'] };
  if (!allowed[unit.state]?.includes(action) || unit.revision !== revision || read(unit.target) !== raw)
    throw Error('Configuration changed. Refresh before trying again.');
  if (raw !== null) fs.writeFileSync(unit.target + '.plug-' + randomUUID() + '.bak', raw, {flag:'wx'});
  try {
    write(action);
    if (inspect(target.row).unit.state !== (action === 'remove' ? 'missing' : 'installed')) throw Error('Verification failed');
  } catch (error) {
    if (raw === null) fs.rmSync(unit.target, {force:true});
    else if (read(unit.target) !== raw) replace(unit.target, raw);
    throw error;
  }
}

module.exports = { installedAgents, availableTargets, agentTargets, targets, inspect, configure, read, replace, agentEdit, shellEdit, profileName };
