export default function create(plugBindings) {
const TOKENS = /[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu;
const MAX_TOKENS = 96;

function changedWords(before, after) {
  const old = before.match(TOKENS) ?? [], next = after.match(TOKENS) ?? [];
  if (!old.length || !next.length || old.length > MAX_TOKENS || next.length > MAX_TOKENS) return null;

  const lengths = Array.from({ length: old.length + 1 }, () => new Uint16Array(next.length + 1));
  for (let i = old.length - 1; i >= 0; i--) {
    for (let j = next.length - 1; j >= 0; j--) {
      lengths[i][j] = old[i] === next[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  const sameOld = new Set(), sameNew = new Set();
  let shared = false;
  for (let i = 0, j = 0; i < old.length && j < next.length;) {
    if (old[i] === next[j]) {
      if (/[\p{L}\p{N}_]/u.test(old[i])) shared = true;
      sameOld.add(i++);
      sameNew.add(j++);
    } else if (lengths[i + 1][j] >= lengths[i][j + 1]) i++;
    else j++;
  }
  if (!shared) return null;

  const spans = (tokens, same) => tokens.reduce((out, text, i) => {
    const changed = !same.has(i);
    const previous = out[out.length - 1];
    if (previous?.changed === changed) previous.text += text;
    else out.push({ text, changed });
    return out;
  }, []);
  return [spans(old, sameOld), spans(next, sameNew)];
}

function markChangedWords(rows) {
  for (let i = 0; i < rows.length;) {
    if (rows[i].kind !== "remove") { i++; continue; }
    const removed = [];
    while (rows[i]?.kind === "remove") removed.push(rows[i++]);
    let pair = 0;
    while (rows[i]?.kind === "add" && pair < removed.length) {
      const original = removed[pair++], replacement = rows[i++];
      const spans = changedWords(original.text, replacement.text);
      if (spans) [original.spans, replacement.spans] = spans;
    }
  }
}

return { markChangedWords: markChangedWords };
}
