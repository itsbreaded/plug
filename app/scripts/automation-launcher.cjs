const { spawn } = require('node:child_process');
const { createRequire } = require('node:module');
const { basename, dirname, isAbsolute, join, parse } = require('node:path');

const executable = process.execPath;
const folder = dirname(executable);
const fromDisk = createRequire(executable);
const args = process.argv.slice(2);

if (basename(folder).toLowerCase() === 'harness') {
  const harness = parse(executable).name.toLowerCase();
  const policy = join(folder, '..', '..', 'resources', 'app', 'packages', 'default-bundle',
    'mods', 'harness-support', `windows-${harness}-launch.mjs`);
  const plan = fromDisk(policy).planLaunch(executable, args);
  if (!plan || !isAbsolute(plan[0])) {
    console.error(`Plug could not find a native ${harness} executable on this terminal's PATH.`);
    process.exitCode = 127;
  } else {
    const [program, ...programArgs] = plan;
    const child = spawn(program, programArgs, { stdio: 'inherit' });
    // The native program shares this console and receives Ctrl+C directly.
    process.on('SIGINT', () => {});
    child.once('error', (error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
    child.once('exit', (code) => { process.exitCode = code ?? 1; });
  }
} else {
  fromDisk(join(folder, '..', process.platform === 'darwin' ? '../Resources' : 'resources', 'app', 'out', 'main', 'automation-cli.js'));
}
