// A drive list is a navigation level, never a path to submit to a job or a pin.
export function windowsRoot(path) {
  return /^(?:[A-Za-z]:|\/\/[^/]+\/[^/]+)\/*$/.test(String(path ?? '').trim().replaceAll('\\', '/'));
}

// Clearing a picker and going above a drive use the same target-machine root.
// Never infer a peer's filesystem from the desktop running Plug.
export function isPickerBase(value) {
  return !String(value ?? '').trim();
}

export async function listPickerBase({ cwd, run, listRoot }) {
  if (/^\/(?!\/)/.test(cwd)) return listRoot('/');
  try {
    const items = await driveLetters(run);
    return { directory:'', drives:true, items, files:[] };
  } catch (error) {
    // A machine with no Spaces yet may have no known working directory.
    if (!cwd && String(error).includes('cannot start powershell: program not found')) return listRoot('/');
    throw error;
  }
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
