export default function create(plugBindings) {
function workingLineAt(rows, index, reversed = false) {
  if (!rows[index]) return null;
  const key = reversed ? "oldLine" : "newLine";
  if (rows[index][key] !== undefined) return rows[index][key];
  for (let i = index + 1; i < rows.length; i++) {
    if (rows[i][key] !== undefined) return rows[i][key];
  }
  for (let i = index - 1; i >= 0; i--) {
    if (rows[i][key] !== undefined) return rows[i][key];
  }
  return null;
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

function parseConflicts(text) {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
  const sides = new Array(lines.length);
  const blocks = [];
  let current = null, mode = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^<{7}(?:\s|$)/.test(line)) {
      if (current) return null;
      sides[i] = "marker";
      current = { start: i, oursStart: i + 1, oursEnd: null, baseStart: null, baseEnd: null,
        theirsStart: null, theirsEnd: null, end: null };
      mode = "ours";
    } else if (/^\|{7}(?:\s|$)/.test(line)) {
      sides[i] = "marker";
      if (mode !== "ours") return null;
      current.oursEnd = i; current.baseStart = i + 1;
      mode = "base";
    } else if (/^={7}\s*$/.test(line)) {
      sides[i] = "marker";
      if (mode !== "ours" && mode !== "base") return null;
      if (current.baseStart === null) current.oursEnd = i;
      else current.baseEnd = i;
      current.theirsStart = i + 1;
      mode = "theirs";
    } else if (/^>{7}(?:\s|$)/.test(line)) {
      sides[i] = "marker";
      if (mode !== "theirs") return null;
      current.theirsEnd = i;
      current.end = i;
      blocks.push(current);
      current = null;
      mode = null;
    } else sides[i] = mode ?? "context";
  }
  if (current || !blocks.length) return null;
  const rows = lines.map((text, i) => ({
    kind: sides[i] === "context" ? "context" : "conflict", side: sides[i],
    number: i + 1, newLine: i + 1, text,
  }));
  return { rows, blocks, markers: true, binary: false };
}

return { workingLineAt, comparisonLabels, previewSide, workingPath, parseConflicts };
}
