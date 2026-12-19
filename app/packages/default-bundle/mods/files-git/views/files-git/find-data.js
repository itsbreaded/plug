export default function create(plugBindings) {
const MAX_MATCHES = 3000;

function findMatches(entries, query) {
  const matches = [];
  if (!query) return { matches, limited: false };
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  for (const { id, text } of entries) {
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
