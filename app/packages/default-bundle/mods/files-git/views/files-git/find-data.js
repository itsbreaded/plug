export default function create(plugBindings) {
const MAX_MATCHES = 3000;

function findMatches(entries, query) {
  const matches = [];
  if (!query) return { matches, limited: false };
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  for (const { id, text, model } of entries) {
    if (model && !model.isDisposed()) {
      const hits = model.findMatches(query, false, false, false, null, false, MAX_MATCHES + 1);
      for (const { range } of hits) {
        if (matches.length === MAX_MATCHES) return { matches, limited: true };
        matches.push({ id, start: model.getOffsetAt(range.getStartPosition()), end: model.getOffsetAt(range.getEndPosition()) });
      }
      continue;
    }
    pattern.lastIndex = 0;
    for (let match; (match = pattern.exec(text));) {
      if (matches.length === MAX_MATCHES) return { matches, limited: true };
      matches.push({ id, start: match.index, end: pattern.lastIndex });
    }
  }
  return { matches, limited: false };
}

return { findMatches: findMatches };
}
