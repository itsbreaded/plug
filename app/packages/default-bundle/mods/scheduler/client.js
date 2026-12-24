// Use the bundled controller even before installation. It streams requests to
// the selected machine and verifies the installation before touching jobs.
export async function request(ctx, machine, command, params = {}, signal) {
  if (navigator.platform.startsWith('Mac')) throw Error('Scheduler requires a Windows or Linux desktop.');
  const windows = navigator.platform.startsWith('Win');
  const file = ctx.packageDir + '/generated/scheduler-' + (windows ? 'windows.exe' : 'linux');
  if (machine && !ctx.api.getState().world.machines.some(m => m.connected && m.name === machine))
    throw Error('Machine disconnected. Reconnect before continuing.');
  signal?.throwIfAborted();
  const child = await ctx.host.spawn(file, ['rpc']);
  const cancel = () => child.cancel().catch(() => {});
  const timer = setTimeout(cancel, ['install','uninstall','start','stop'].includes(command) ? 120000 : 30000);
  signal?.addEventListener('abort', cancel, { once: true });
  const drain = (async () => {
    const output = { stdout: '', stderr: '' };
    const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
    for await (const { stream, bytes } of child.output)
      output[stream] += decoders[stream].decode(bytes, { stream: true });
    for (const stream of Object.keys(output)) output[stream] += decoders[stream].decode();
    return output;
  })();
  try {
    signal?.throwIfAborted();
    const world = ctx.api.getState().world;
    const peerId = world.machines.find(m => m.name === machine)?.raw?.id;
    const data = new TextEncoder().encode(JSON.stringify({ ...params, coreId:world.coreId, peerId, machine, command }));
    for (let i = 0; i < data.length; i += 65536) await child.write(data.subarray(i, i + 65536));
    await child.end();
    const [{ code }, output] = await Promise.all([child.completed, drain]);
    signal?.throwIfAborted();
    if (!output.stdout) throw Error(output.stderr.trim() || 'Lost contact. Refresh to check the outcome.');
    const response = JSON.parse(output.stdout);
    if (response.error || code) {
      const error = Error(response.error || output.stderr || 'Scheduler failed');
      error.rejected = /already active|definition changed|installation changed|stopped or draining/.test(error.message);
      throw error;
    }
    return response;
  } catch (error) {
    await cancel();
    await Promise.allSettled([child.completed, drain]);
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

export function defaultJob(home) {
  return {
    version: 1, id: '', enabled: true, cwd: home,
    schedule: { cron: '0 9 * * 1-5', zone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    missed: 'latest', timeoutSeconds: 1800,
    action: { type: 'command', program: '', args: [] },
  };
}


export const days = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
export function preset(s) {
  if (s?.dates) return { kind:'Specific dates' };
  if (s?.cron == null) return { kind:s?.at != null ? 'Once' : 'Interval' };
  const match = /^([0-9]|[1-5]\d) ([0-9]|1\d|2[0-3]) \* \* (\*|1-5|[0-6])$/.exec(s.cron);
  if (!match) return { kind:'Custom' };
  const [,minute,hour,day] = match;
  return { kind:day === '*' ? 'Daily' : day === '1-5' ? 'Weekdays' : 'Weekly',
    time:hour.padStart(2,'0') + ':' + minute.padStart(2,'0'), day };
}
export function scheduleText(s) {
  const { kind,time,day } = preset(s);
  if (time) return (kind === 'Weekly' ? days[day] : kind) + ' at ' + time + ' · ' + s.zone;
  if (s?.dates) return s.dates.length + ' remaining';
  if (s?.cron) return s.cron + ' · ' + s.zone;
  if (s?.intervalSeconds) return 'Every ' + s.intervalSeconds + 's';
  return s?.at ? 'Once · ' + new Date(s.at).toLocaleString() : 'Invalid schedule';
}

export function sessionLabel(mode) {
  return mode === 'interactive' ? 'Interactive' : mode === 'continuing' ? 'Continuing' : 'One-shot';
}

export function runReason(reason) {
  // Keep stored worker diagnostics intact, including those from older installations.
  if (reason === 'No launch confirmation. Inspect Herdr before retrying.') return 'No launch confirmation. Check the Scheduler Space before retrying.';
  if (reason === 'Terminal still running after interrupt. Inspect in Herdr.') return 'Terminal still running after interrupt. Check the terminal in the Scheduler Space.';
  return reason;
}

export const legacyHarnesses = {
  codex:{label:'Codex', interactive:true},
  claude:{label:'Claude Code', interactive:true, toolOptions:true},
};

export function actionText(a, programs = legacyHarnesses) {
  if (!a) return '';
  if (a.type !== 'harness') return [a.program || a.interpreter,a.file,...(a.args || [])].filter(Boolean).join(' ');
  const program = programs[a.program]?.label || a.program;
  const mode = sessionLabel(a.mode);
  return program + ' · ' + mode + '\n' + (a.prompt || 'Prompt file · ' + a.promptFile);
}
