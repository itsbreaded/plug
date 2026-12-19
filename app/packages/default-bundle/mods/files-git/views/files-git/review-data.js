import { parsePatch, structuredPatch, formatPatch } from '../../generated/patch.js';

// Git supplies the authoritative edit order. The full context keeps line
// coordinates valid in both Monaco models, even when unchanged lines fold.
function unpack(hunks) {
  const rows = [], original = [], modified = [];
  for (const hunk of hunks) {
    if (hunk.oldStart > original.length + 1 || hunk.newStart > modified.length + 1)
      throw Error('Git returned a partial file. Refresh to load the complete comparison.');
    const { lines } = hunk;
    for (let i = 0; i < lines.length; i++) {
      const op = lines[i][0];
      if (op === '\\') continue;
      const value = lines[i].slice(1) + (lines[i + 1]?.startsWith('\\') ? '' : '\n');
      const row = { kind: op === '+' ? 'add' : op === '-' ? 'remove' : 'context',
        text: lines[i].slice(1).replace(/\r$/, ''), value };
      if (op !== '+') row.oldLine = original.push(value);
      if (op !== '-') row.newLine = modified.push(value);
      rows.push(row);
    }
  }
  return { rows, before: original.join(''), after: modified.join('') };
}

export function fromGit(raw) {
  if (/^(Binary files |GIT binary patch)/m.test(raw)) return { rows: [], binary: true };
  const start = raw.search(/^@@ /m);
  if (start < 0) return { rows: [], before: '', after: '' };
  const [patch] = parsePatch(raw.slice(start));
  if (!patch) throw Error('Cannot read the Git patch.');
  return { ...unpack(patch.hunks), raw };
}

export function fromText(before, after) {
  if (before.includes('\0') || after.includes('\0')) return { rows: [], binary: true };
  const patch = structuredPatch('base', 'target', before, after, '', '', { context: Infinity, timeout: 2000 });
  if (!patch) throw Error('The comparison exceeded the preview limit.');
  return { ...unpack(patch.hunks), before, after };
}

// These operations start with a regular file in the index and end with no
// entry when every line is removed. Keep symlinks and gitlinks whole.
function removalMode(result, file, group) {
  if (group === 'staged' && file.status === 'A')
    return /^new file mode (100644|100755)$/m.exec(result.raw)?.[1];
  if (group === 'changes' && file.status === 'D')
    return /^deleted file mode (100644|100755)$/m.exec(result.raw)?.[1];
}

function creationMode(result, file, group) {
  if (group === 'changes' && file.untracked && !result.raw?.includes('\uFFFD'))
    return /^new file mode (100644|100755)$/m.exec(result.raw)?.[1];
}

export function canStageSelection(result, file, group) {
  return !!result.raw && (group === 'changes' || group === 'staged') &&
    (file.status === 'M' || (group === 'staged' && file.status === 'R') ||
      !!removalMode(result, file, group) || !!creationMode(result, file, group));
}

// A selected replacement pairs its removed and added lines. An insertion or
// removal can also be selected independently in the pane that contains it.
export function selectedPatch(result, file, group, range, wholeHunk) {
  const { rows } = result;
  const reverse = group === 'staged';
  const path = file.path;
  const key = range.side === 'old' ? 'oldLine' : 'newLine';
  const mode = removalMode(result, file, group);
  const create = creationMode(result, file, group);
  if ((mode || create) && !rows.some(row => row[key] != null))
    throw Error('Select lines on the side containing the file.');
  const touched = line => line >= range.first && line <= range.last;
  const runs = [];
  for (let i = 0; i < rows.length;) {
    if (rows[i].kind === 'context') { i++; continue; }
    const run = { start: i, removed: [], added: [] };
    while (i < rows.length && rows[i].kind !== 'context') {
      const row = rows[i++];
      (row.kind === 'add' ? run.added : run.removed).push(row);
    }
    run.end = i;
    runs.push(run);
    const side = key === 'oldLine' ? run.removed : run.added;
    run.selected = side.some(row => touched(row[key]));
    if (!side.length) {
      const next = rows[i]?.[key] ?? ((rows[run.start - 1]?.[key] ?? 0) + 1);
      run.selected = touched(next) || (wholeHunk && touched(next - 1));
    }
    run.all = run.selected && (wholeHunk || side.every(row => touched(row[key])));
  }
  // A standard Git hunk includes three context lines on each side.
  for (let i = 0; i < runs.length && wholeHunk;) {
    const start = i++;
    while (i < runs.length && runs[i].start - runs[i - 1].end <= 6) i++;
    if (runs.slice(start, i).some(run => run.selected)) {
      for (let n = start; n < i; n++) runs[n].all = true;
    }
  }
  if (!runs.some(run => run.selected)) throw Error('Select changed lines in the diff first.');
  const index = reverse ? result.after : result.before;
  const output = [];
  let cursor = 0;
  for (const { start, end, removed, added, all } of runs) {
    while (cursor < start) output.push(rows[cursor++].value);
    cursor = end;
    const side = key === 'oldLine' ? removed : added;
    for (let n = 0; n < Math.max(removed.length, added.length); n++) {
      const updated = all || touched(side[n]?.[key]);
      const source = updated !== reverse ? added : removed;
      const row = source[n];
      if (!row) continue;
      // Appending a selected line after an unterminated last line must
      // include its separator, even when that prior line wasn't selected.
      if (output.length && !output.at(-1).endsWith('\n')) {
        output.push(source[n - 1]?.value.endsWith('\r\n') ? '\r\n' : '\n');
      }
      output.push(row.value);
    }
  }
  while (cursor < rows.length) output.push(rows[cursor++].value);
  const next = output.join('');
  if (index === next) throw Error('Selection contains no change to the index.');
  const patch = structuredPatch('a/' + path, 'b/' + path, index, next, '', '', { context: 3 });
  if (create)
    return formatPatch({ ...patch, isGit: true, isCreate: true, newMode: create, oldFileName: '/dev/null' });
  if (mode && !next)
    return formatPatch({ ...patch, isGit: true, isDelete: true, oldMode: mode, newFileName: '/dev/null' });
  return formatPatch({ ...patch, isGit: true });
}
