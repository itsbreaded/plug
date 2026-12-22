// A drive list is a navigation level, never a path to submit to a job or a pin.
export function windowsRoot(path) {
  return /^(?:[A-Za-z]:|\/\/[^/]+\/[^/]+)\/*$/.test(String(path ?? '').trim().replaceAll('\\', '/'));
}

// Run in the picker's machine context. Enumerate letters without probing media
// or waiting for each mapped network drive to respond.
export async function driveLetters(run) {
  const result = await run('powershell', ['-NoProfile', '-NonInteractive', '-Command',
    '[Environment]::GetLogicalDrives()']);
  if (result.code !== 0 || result.timed_out || result.truncated)
    throw Error(result.stderr?.trim() || 'Could not list drives');
  const letters = result.stdout.split(/\r?\n/).map(line => line.trim())
    .filter(path => /^[a-z]:[\\/]$/i.test(path)).map(path => path.slice(0, 2).toUpperCase());
  if (!letters.length) throw Error('No drives available');
  return [...new Set(letters)].sort();
}
