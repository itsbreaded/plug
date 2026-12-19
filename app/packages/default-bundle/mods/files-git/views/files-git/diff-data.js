export default function create(plugBindings) {
const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
const LIMIT = 6000;

function characterColumns(character) {
  const code = character.codePointAt(0);
  if (/\p{Mark}/u.test(character) || code === 0x200d) return 0;
  const wide = code >= 0x1100 && (code <= 0x115f || (code >= 0x2e80 && code <= 0xa4cf)
    || (code >= 0xac00 && code <= 0xd7a3) || (code >= 0xf900 && code <= 0xfaff)
    || (code >= 0xff01 && code <= 0xff60) || (code >= 0x1f300 && code <= 0x3fffd));
  return wide ? 2 : 1;
}

function displayColumns(text) {
  let columns = 0;
  for (const character of text) columns += characterColumns(character);
  return columns;
}

function workingLineAt(rows, index, reversed = false) {
  if (!rows[index]) return null;
  const key = reversed ? "oldLine" : "newLine";
  if (rows[index][key] !== undefined) return rows[index][key];
  for (let i = index + 1; i < rows.length && rows[i].kind !== "hunk"; i++) {
    if (rows[i][key] !== undefined) return rows[i][key];
  }
  for (let i = index - 1; i >= 0 && rows[i].kind !== "hunk"; i--) {
    if (rows[i][key] !== undefined) return rows[i][key];
  }
  const start = rows.slice(0, index + 1).reverse().find(row => row.kind === "hunk");
  const range = start && HUNK.exec(start.text);
  return range ? Math.max(1, Number(range[reversed ? 1 : 2])) : null;
}

function comparisonLabels(request) {
  if (request.comparison) return request.comparison.label?.split(" → ")
    ?? [request.comparison.base?.slice(0, 8) ?? "Working Tree", request.comparison.target?.slice(0, 8) ?? "Working Tree"];
  if (request.group === "staged") return ["HEAD", "Index"];
  if (request.group === "unpushed") return [request.context?.snapshot?.upstreamName ?? request.context?.snapshot?.upstream ?? "Upstream", "HEAD"];
  if (request.group === "commit") return [request.commit?.parent?.slice(0, 8) ?? "root", request.commit?.short ?? "commit"];
  return [request.group === "conflicts" ? "Ours" : "Index", "Working Tree"];
}

// Only a real Working Tree endpoint uses a null revision. Missing history,
// an unborn HEAD and an absent side must never fall back to the disk.
function previewSide({ context, group, file, comparison, commit }, base) {
  if (base ? file.status === "A" || file.status === "U" : file.status === "D") return null;
  let revision, working = false;
  if (comparison) {
    revision = base ? comparison.base : comparison.target;
    working = revision === null;
  } else if (group === "unpushed") {
    revision = base ? context.snapshot?.upstreamOid : context.snapshot?.head;
  } else if (group === "commit") {
    revision = base ? commit?.parent : commit?.sha;
  } else if (group === "staged") {
    revision = base ? context.snapshot?.head : "index";
  } else if (group === "changes") {
    working = !base;
    revision = base ? "index" : null;
  }
  return working || revision ? { revision, path: base ? file.oldPath ?? file.path : file.path } : null;
}

// The path of the working-tree side of a diff, or null when this request has
// no working file (staged-only, fixed revisions, deleted working files).
function workingPath({ group, file, comparison }) {
  if (comparison?.base === null) return file.status === "A" ? null : file.oldPath ?? file.path;
  if (group === "changes" || group === "conflicts" || comparison?.target === null) {
    return file.status === "D" ? null : file.path;
  }
  return null;
}

// `limit` lets the full-file view parse past the normal hunk cap: one giant
// hunk for a big file would otherwise stop before the changed lines.
function parsePatch(patch, limit = LIMIT) {
  const rows = [];
  let oldLine = 0, newLine = 0, inHunk = false, binary = false, truncated = false;
  for (const line of patch.split("\n")) {
    if (rows.length === limit) { truncated = true; break; }
    const hunk = HUNK.exec(line);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      inHunk = true;
      rows.push({ kind: "hunk", text: line });
    } else if (line.startsWith("diff --git ")) {
      inHunk = false;
    } else if (!inHunk) {
      binary ||= /^Binary files |^GIT binary patch/.test(line);
    } else {
      const raw = line.slice(1).replace(/\r$/, "");
      const text = raw.replace(/\t/g, "    ");
      const clipped = text.length > 3000 ? `${text.slice(0, 3000)}…` : text;
      const content = { text: clipped };
      if (text !== raw && clipped === text) content.source = raw;
      if (line[0] === "+") rows.push({ kind: "add", newLine: newLine++, ...content });
      if (line[0] === "-") rows.push({ kind: "remove", oldLine: oldLine++, ...content });
      if (line[0] === " ") rows.push({ kind: "context", oldLine: oldLine++, newLine: newLine++, ...content });
      if (line[0] === "\\") rows.push({ kind: "note", text: line.slice(2) });
    }
  }
  return { rows, binary, truncated };
}

// The working file's conflict blocks with a few lines of context. Returns null
// when the file has no markers (a modify/delete conflict keeps only one side).
function parseConflicts(text) {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
  const sides = new Array(lines.length);
  const blocks = [];
  let current = null, mode = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^<{7}(?:\s|$)/.test(line)) {
      sides[i] = "marker";
      current = { start: i, oursStart: i + 1, oursEnd: null, baseStart: null, baseEnd: null,
        theirsStart: null, theirsEnd: null, end: null };
      mode = "ours";
    } else if (/^\|{7}(?:\s|$)/.test(line)) {
      sides[i] = "marker";
      if (current) { current.oursEnd = i; current.baseStart = i + 1; }
      mode = "base";
    } else if (/^={7}\s*$/.test(line)) {
      sides[i] = "marker";
      if (current) {
        if (current.baseStart === null) current.oursEnd = i;
        else current.baseEnd = i;
        current.theirsStart = i + 1;
      }
      mode = "theirs";
    } else if (/^>{7}(?:\s|$)/.test(line)) {
      sides[i] = "marker";
      if (current) {
        current.theirsEnd = i;
        current.end = i;
        blocks.push(current);
        current = null;
      }
      mode = null;
    } else sides[i] = mode ?? "context";
  }
  if (!blocks.length) return null;
  const include = new Set();
  for (const block of blocks) {
    for (let i = Math.max(0, block.start - 3); i <= Math.min(lines.length - 1, block.end + 3); i++) include.add(i);
  }
  const endBlocks = new Map(blocks.map(block => [block.end, block]));
  const rows = [];
  let last = -1;
  for (let i = 0; i < lines.length && rows.length < LIMIT; i++) {
    if (!include.has(i)) continue;
    if (last >= 0 && i > last + 1) rows.push({ kind: "note", text: `⋯ ${i - last - 1} unchanged lines` });
    const side = sides[i], number = i + 1;
    rows.push({ kind: side === "context" ? "context" : "conflict", side, number,
      ...(side === "context" ? { newLine: number } : {}), text: (lines[i] || " ").replace(/\t/g, "    ") });
    const block = endBlocks.get(i);
    if (block) {
      // One row per action: virtual list rows cannot register click handlers, so
      // the list's on_item_click resolves the block by row key.
      rows.push({ kind: "conflict-action", action: "ours", block, text: "" });
      rows.push({ kind: "conflict-action", action: "theirs", block, text: "" });
    }
    last = i;
  }
  return { rows, blocks, markers: true, binary: false, truncated: include.size > LIMIT };
}

// Used when an untracked path has no index entry for Git to diff against.
function patchFromText(before, after) {
  if (before === after) return { rows: [], binary: false, truncated: false };
  if (before.includes("\0") || after.includes("\0")) return { rows: [], binary: true, truncated: false };
  const lines = text => text ? text.replace(/\n$/, "").split("\n") : [];
  const old = lines(before), next = lines(after);
  let start = 0, tail = 0;
  while (start < Math.min(old.length, next.length) && old[start] === next[start]) start++;
  while (tail < Math.min(old.length, next.length) - start && old[old.length - tail - 1] === next[next.length - tail - 1]) tail++;
  const first = Math.max(0, start - 3), context = old.slice(first, start).map(line => ` ${line}`);
  const delta = old.slice(start, old.length - tail).map(line => `-${line}`)
    .concat(next.slice(start, next.length - tail).map(line => `+${line}`));
  const end = old.slice(old.length - tail, old.length - tail + 3).map(line => ` ${line}`);
  const oldCount = context.length + old.length - start - tail + end.length;
  const newCount = context.length + next.length - start - tail + end.length;
  return parsePatch([`@@ -${oldCount ? first + 1 : first},${oldCount} +${newCount ? first + 1 : first},${newCount} @@`, ...context, ...delta, ...end].join("\n"));
}

return { characterColumns: characterColumns, displayColumns: displayColumns, workingLineAt: workingLineAt, comparisonLabels: comparisonLabels, previewSide: previewSide, workingPath: workingPath, parsePatch: parsePatch, parseConflicts: parseConflicts, patchFromText: patchFromText };
}
