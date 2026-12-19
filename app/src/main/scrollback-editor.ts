import { spawn } from 'node:child_process';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AutomationError } from '../shared/automation-error';

// Parse editor arguments without evaluating shell expressions. Windows backslashes
// are literal except for runs immediately preceding a double quote.
export function editorArgs(command: string, windows: boolean): string[] {
  const args: string[] = [];
  let word = '', quote = '', started = false;
  for (let i = 0; i < command.length; i++) {
    const ch = command[i]!;
    if (!quote && /\s/.test(ch)) {
      if (started) args.push(word);
      word = '';
      started = false;
      continue;
    }
    started = true;
    if (windows && ch === '\\') {
      let end = i + 1;
      while (command[end] === '\\') end++;
      const count = end - i;
      if (command[end] !== '"') word += '\\'.repeat(count);
      else {
        word += '\\'.repeat(Math.floor(count / 2));
        if (count % 2) { word += '"'; end++; }
      }
      i = end - 1;
    } else if (!windows && ch === '\\' && quote !== "'") {
      if (i + 1 === command.length) throw new Error('Missing escaped character');
      if (quote && !['"', '\\', '$', '\x60'].includes(command[i + 1]!)) word += '\\';
      else word += command[++i];
    } else if (quote && ch === quote) {
      if (windows && command[i + 1] === '"') { word += '"'; i++; }
      else quote = '';
    } else if (!quote && (ch === '"' || (!windows && ch === "'"))) quote = ch;
    else word += ch;
  }
  if (quote) throw new Error('Unclosed editor quote');
  if (started) args.push(word);
  if (!args[0]) throw new Error('Empty editor command');
  return args;
}

export async function openScrollback(text: string, signal: AbortSignal, started: () => void) {
  const windows = process.platform === 'win32';
  const command = process.env.VISUAL?.trim() || process.env.EDITOR?.trim() ||
    (windows ? 'notepad.exe' : process.platform === 'darwin' ? 'open -W -t' : '');
  if (!command) throw new AutomationError('unavailable', 'Set VISUAL or EDITOR to a local editor that waits for close');
  let dir: string | undefined;
  const clean = async () => {
    if (!dir) return;
    await unlink(join(dir, 'scrollback.txt')).catch(() => {});
    await rmdir(dir).catch(() => {});
  };
  try {
    const [file, ...args] = editorArgs(command, windows);
    dir = await mkdtemp(join(tmpdir(), 'plug-scrollback-'));
    const path = join(dir, 'scrollback.txt');
    await writeFile(path, text, { mode: 0o600, flag: 'wx', signal });
    signal.throwIfAborted();
    started();
    await new Promise<void>((resolve, reject) => {
      const child = spawn(file!, [...args, path], {
        shell: false, stdio: 'ignore', windowsHide: process.env.PLUG_BACKGROUND_TEST === '1',
      });
      child.once('error', reject);
      // A failed spawn also emits close. Only transfer cleanup to the child
      // once it starts, otherwise the catch below must await the sole removal.
      child.once('spawn', () => {
        child.once('close', clean);
        resolve();
      });
    });
    return { opened: true };
  } catch {
    await clean();
    signal.throwIfAborted();
    throw new AutomationError('scrollback_editor_failed', 'Could not prepare scrollback or start the local editor');
  }
}
