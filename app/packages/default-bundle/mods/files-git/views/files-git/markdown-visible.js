export default function create(plugBindings) {
// The text a reader actually sees in a rendered block, with a map back to the
// Markdown source. Find should match "BrandCode SD9" even when the card wrote
// `` `BrandCode SD9` ``, and link labels without their brackets.
function visibleText(source) {
  const out = [], map = [];
  const copy = (from, to) => {
    for (let i = from; i < to; i++) { out.push(source[i]); map.push(i); }
  };
  for (let i = 0; i < source.length;) {
    const char = source[i];
    if (char === "\\" && i + 1 < source.length) {
      i += 1;
      out.push(source[i]);
      map.push(i);
      i += 1;
      continue;
    }
    if (char === "`") {
      let run = 1;
      while (source[i + run] === "`") run++;
      const close = codeClose(source, i + run, run);
      if (close < 0) { copy(i, i + run); i += run; continue; }
      copy(i + run, close);
      i = close + run;
      continue;
    }
    const image = char === "!" && source[i + 1] === "[";
    if (char === "[" || image) {
      const open = image ? i + 1 : i;
      const close = bracketClose(source, open);
      if (close < 0) { copy(i, i + 1); i += 1; continue; }
      const label = source.slice(open + 1, close);
      if (image) {
        // An image's alt is not read as text when the picture renders.
        i = linkEnd(source, close + 1, close + 1);
        continue;
      }
      copy(open + 1, close);
      i = linkEnd(source, close + 1, close + 1);
      continue;
    }
    copy(i, i + 1);
    i += 1;
  }
  return { text: out.join(""), map };
}

function codeClose(source, from, width) {
  for (let i = from; i < source.length;) {
    const next = source.indexOf("`", i);
    if (next < 0) return -1;
    let run = 1;
    while (source[next + run] === "`") run++;
    if (run === width) return next;
    i = next + run;
  }
  return -1;
}

function bracketClose(source, from) {
  for (let i = from + 1; i < source.length; i++) {
    if (source[i] === "\\") { i++; continue; }
    if (source[i] === "`") {
      let run = 1;
      while (source[i + run] === "`") run++;
      const close = codeClose(source, i + run, run);
      if (close >= 0) { i = close + run - 1; continue; }
    }
    if (source[i] === "[") return -1;
    if (source[i] === "]") return i;
    if (source[i] === "\n") return -1;
  }
  return -1;
}

// Skip `(destination)` or `[reference]` after a link label; anything else ends.
function linkEnd(source, at, fallback) {
  if (source[at] === "(") {
    let depth = 0;
    for (let i = at; i < source.length; i++) {
      if (source[i] === "\\") { i++; continue; }
      if (source[i] === "(") depth++;
      else if (source[i] === ")" && --depth === 0) return i + 1;
    }
    return fallback;
  }
  if (source[at] === "[") {
    const close = bracketClose(source, at);
    return close < 0 ? fallback : close + 1;
  }
  return Math.max(at, fallback);
}

return { visibleText: visibleText };
}
