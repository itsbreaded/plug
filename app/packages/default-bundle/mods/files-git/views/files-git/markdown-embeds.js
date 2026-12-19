export default function create(plugBindings) {
// Work in source spans so the native Markdown renderer still receives a single
// document, including its original lists, tables, blockquotes and references.
const punctuation = /[!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~]/;
const unescapeMarkdown = value => value.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~])/g, "$1");
const label = value => unescapeMarkdown(value).trim().replace(/\s+/g, " ").toLowerCase();

// Obsidian's image size: `|300` keeps the aspect ratio, `|300x200` sets both.
// Standard Markdown images use the alt slot for it (`![300](url)`).
function obsidianSize(value) {
  const match = /^(\d+)(?:x(\d+))?$/.exec(String(value ?? "").trim());
  if (!match) return null;
  const width = Math.min(100000, Number(match[1]));
  if (!(width > 0)) return null;
  const height = match[2] ? Math.min(100000, Number(match[2])) : 0;
  return height > 0 ? { width, height } : { width };
}

function escaped(text, i) {
  let slashes = 0;
  while (i > 0 && text[--i] === "\\") slashes++;
  return slashes % 2 !== 0;
}

function codeEnd(text, start, limit) {
  let end = start + 1;
  while (text[end] === "`") end++;
  const width = end - start;
  for (let next = end; next < limit;) {
    next = text.indexOf("`", next);
    if (next < 0 || next >= limit) break;
    let close = next + 1;
    while (text[close] === "`") close++;
    if (close - next === width) return close;
    next = close;
  }
  return end;
}

// `![[file|200]]` aliases split on the first pipe. Inside a table Obsidian
// writes the separator as `\|` so the table parser keeps the cell; the
// backslash is part of the escape, not the filename.
function wikiParts(inner) {
  const bar = inner.indexOf("|");
  if (bar < 0) return { path: unescapeMarkdown(inner.trim()), alias: "" };
  return {
    path: unescapeMarkdown(inner.slice(0, bar).replace(/\\$/, "").trim()),
    alias: inner.slice(bar + 1).trim(),
  };
}

function bracketEnd(text, start, limit) {
  let depth = 0;
  for (let i = start + 1; i < limit; i++) {
    if (text[i] === "\\" && punctuation.test(text[i + 1] ?? "")) i++;
    else if (text[i] === "`") i = codeEnd(text, i, limit) - 1;
    else if (text[i] === "[") depth++;
    else if (text[i] === "]" && depth-- === 0) return i;
  }
  return -1;
}

function destination(text, start, limit, inParens) {
  let i = start;
  while (i < limit && /\s/.test(text[i])) i++;
  let path;
  if (text[i] === "<") {
    const from = ++i;
    while (i < limit && !/[<>\r\n]/.test(text[i])) {
      if (text[i] === "\\" && punctuation.test(text[i + 1] ?? "")) i++;
      i++;
    }
    if (text[i] !== ">" || i >= limit) return null;
    path = text.slice(from, i++);
  } else {
    const from = i;
    let depth = 0;
    while (i < limit && !/\s/.test(text[i])) {
      if (text[i] === "\\" && punctuation.test(text[i + 1] ?? "")) i++;
      else if (text[i] === "(") depth++;
      else if (text[i] === ")") {
        if (depth === 0) break;
        depth--;
      } else if (text[i] === "<" || text[i] === ">") return null;
      i++;
    }
    if (depth || (!inParens && i === from)) return null;
    path = text.slice(from, i);
  }
  const afterPath = i;
  while (i < limit && /\s/.test(text[i])) i++;
  if (i > afterPath && i < limit && /["'(]/.test(text[i])) {
    const close = text[i] === "(" ? ")" : text[i];
    const from = i++;
    for (; i < limit && text[i] !== close; i++) {
      if (text[i] === "\\" && punctuation.test(text[i + 1] ?? "")) i++;
    }
    if (i >= limit) return null;
    const title = text.slice(from, ++i);
    while (i < limit && /\s/.test(text[i])) i++;
    if (inParens ? text[i] === ")" && i < limit : i === limit) {
      return { path: unescapeMarkdown(path), title, end: inParens ? i + 1 : i };
    }
    return null;
  }
  if (inParens ? text[i] !== ")" || i >= limit : i !== limit) return null;
  return { path: unescapeMarkdown(path), title: "", end: inParens ? i + 1 : i };
}

function sourceRegions(text, onReference) {
  const definitions = new Map(), regions = [], depths = new Map(), listStack = [];
  let fence, start = 0, lineStart = 0, listIndent = 0, previousBlank = true, indented = false, htmlComment = false;
  const cut = (from, end) => {
    if (from > start) regions.push([start, from]);
    start = end;
  };
  const lineEnd = from => {
    const newline = text.indexOf("\n", from);
    return newline < 0 ? text.length : newline + 1;
  };
  while (lineStart < text.length) {
    let end = lineEnd(lineStart);
    const line = text.slice(lineStart, end).replace(/\r?\n$/, "");
    const quote = /^(?: {0,3}>[ \t]?)+/.exec(line)?.[0] ?? "";
    const quoteDepth = quote.split(">").length - 1;
    const content = line.slice(quote.length);
    const list = /^( {0,3})(?:[-+*]|\d{1,9}[.)])([ \t]+)/.exec(content);
    const body = list ? content.slice(list[0].length) : content;
    const marker = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(body);
    const indent = /^[ \t]*/.exec(content)[0].replace(/\t/g, "    ").length;
    const blank = !content.trim();
    if (fence && (quoteDepth < fence.quoteDepth || (!blank && indent < fence.listIndent))) fence = null;
    if (list) listIndent = list[0].length;
    else if (!blank && indent < listIndent) listIndent = 0;
    // The depth of the innermost list item around this line, for images that
    // continue an item. A marker deeper than the open item's content starts a
    // nested list; anything else only closes the items it is left of. Code
    // lines (fenced or indented) never change the surrounding list.
    const indentedCode = !list && indent >= listIndent + 4 && (previousBlank || indented);
    const codeLine = Boolean(fence) || indentedCode;
    const nested = blank || codeLine ? null : /^([ \t]*)(?:[-+*]|\d{1,9}[.)])([ \t]+)/.exec(content);
    if (!codeLine) {
      if (nested && (listStack.length || indent < 4)) {
        while (listStack.length && indent < listStack[listStack.length - 1]) listStack.pop();
        listStack.push(nested[0].replace(/\t/g, "    ").length);
      } else if (!blank) {
        while (listStack.length && indent < listStack[listStack.length - 1]) listStack.pop();
      }
    }
    if (fence) {
      cut(lineStart, end);
      if (marker && marker[1][0] === fence.marker[0] && marker[1].length >= fence.marker.length && !marker[2].trim()) fence = null;
    } else if (htmlComment || /^ {0,3}<!--/.test(content)) {
      htmlComment = !content.includes("-->");
      cut(lineStart, end);
    } else if (!list && indent >= listIndent + 4 && (previousBlank || indented)) {
      indented = true;
      cut(lineStart, end);
    } else if (marker && (list || indent <= listIndent + 3) && (marker[1][0] === "~" || !marker[2].includes("`"))) {
      fence = { marker: marker[1], quoteDepth, listIndent };
      indented = false;
      cut(lineStart, end);
    } else if (blank) {
      cut(lineStart, end);
    } else {
      indented = false;
      // A new list item starts a separate inline parsing region.
      if (list) cut(lineStart, lineStart);
      const definition = /^ {0,3}\[((?:[^\[\]\\]|\\.)+)\]:/.exec(content);
      if (definition) {
        let target = destination(content, definition[0].length, content.length, false);
        let combined = content;
        // A definition can put its destination and title on separate continuation lines.
        for (let extra = 0; extra < 2 && end < text.length && !target?.title; extra++) {
          const nextEnd = lineEnd(end);
          const next = text.slice(end, nextEnd).replace(/\r?\n$/, "");
          const continuation = quoteDepth ? next.replace(/^(?: {0,3}>[ \t]?)+/, "") : next;
          if (!/^ {0,3}\S/.test(continuation) || (target && !/^[ \t]*["'(]/.test(continuation))) break;
          combined += `\n${continuation}`;
          const extended = destination(combined, definition[0].length, combined.length, false);
          if (!extended) break;
          target = extended;
          end = nextEnd;
        }
        if (target) {
          const key = label(definition[1]);
          if (!definitions.has(key)) {
            definitions.set(key, target);
            // Keep reference links usable when a document is drawn in chunks.
            onReference?.(key, quoteDepth ? text.slice(lineStart, end).replace(/^(?: {0,3}>[ \t]?)+/gm, "") : text.slice(lineStart, end));
          }
          cut(lineStart, end);
        }
      }
    }
    depths.set(lineStart, {
      depth: listStack.length,
      markerIndent: nested ? indent : null,
      contentIndent: listStack.length ? listStack[listStack.length - 1] : 0,
      code: codeLine,
    });
    previousBlank = blank;
    lineStart = end;
  }
  cut(text.length, text.length);
  return { definitions, regions, depths };
}

function markdownReferences(text) {
  if (!text.includes("]:")) return null;
  const references = new Map();
  sourceRegions(text, (key, source) => references.set(key, source));
  return references.size ? value => references.get(label(value)) : null;
}

function markdownEmbeds(text, references) {
  if (!text.includes("![")) return [];
  const { definitions, regions, depths } = sourceRegions(text, references && ((_key, source) => references.push(source)));
  const embeds = [];
  let commentEnd = -1;
  for (const [from, limit] of regions) {
    for (let i = Math.max(from, commentEnd); i < limit; i++) {
      if (text.startsWith("<!--", i) && !escaped(text, i)) {
        const end = text.indexOf("-->", i + 4);
        commentEnd = end < 0 ? text.length : end + 3;
        i = commentEnd - 1;
      } else if (text[i] === "`" && !escaped(text, i)) {
        i = codeEnd(text, i, limit) - 1;
      } else if (text.startsWith("![", i) && !escaped(text, i)) {
        const lineStart = text.lastIndexOf("\n", i) + 1;
        const context = depths.get(lineStart) ?? {};
        const lineDepth = context.depth ?? 0;
        const marker = /^[ \t]*([-+*]|\d{1,9}[.)])[ \t]+$/.exec(text.slice(lineStart, i))?.[1] ?? null;
        if (text[i + 2] === "[") {
          const close = text.indexOf("]]", i + 3);
          if (close >= 0 && close + 2 <= limit) {
            const { path, alias } = wikiParts(text.slice(i + 3, close));
            if (path && !/[\r\n]/.test(path) && !path.includes("]")) {
              const size = obsidianSize(alias);
              embeds.push({
                start: i, end: close + 2, path, alt: size ? path : alias || path,
                title: "", wiki: true, lineDepth, marker, ...(size ?? {}),
              });
              i = close + 1;
              continue;
            }
          }
        }
        const close = bracketEnd(text, i + 1, limit);
        if (close < 0) continue;
        const alt = text.slice(i + 2, close);
        let target = text[close + 1] === "(" ? destination(text, close + 2, limit, true) : null;
        if (!target) {
          const refEnd = text[close + 1] === "[" ? bracketEnd(text, close + 1, limit) : -1;
          const key = refEnd < 0 ? alt : text.slice(close + 2, refEnd) || alt;
          const ref = definitions.get(label(key));
          if (ref) target = { ...ref, end: (refEnd < 0 ? close : refEnd) + 1 };
        }
        if (target) {
          const size = obsidianSize(alt);
          embeds.push({
            ...target, start: i, alt: size ? target.path : alt, wiki: false,
            lineDepth, marker, ...(size ?? {}),
          });
          i = target.end - 1;
        }
      }
    }
  }
  return embeds;
}

function paragraphEnd(text, at) {
  let newline = text.indexOf("\n", at);
  while (newline >= 0) {
    const start = newline + 1;
    const next = text.indexOf("\n", start);
    const line = text.slice(start, next < 0 ? text.length : next);
    if (!line.trim() || /^[ \t]*(?:#{1,6}[ \t]|(?:[-+*]|\d{1,9}[.)])[ \t]|`{3,}|~{3,}|[-*_]{3,}\s*$)/.test(line)) return start;
    newline = next;
  }
  return text.length;
}

// TextView doesn't paint file/data-URI images. Use stable attachment slots
// after each paragraph so individual loads don't resplit the document.
// Because a part is its own Markdown document, a part that starts inside a
// list must be dedented to the top level and moved back with padding; leaving
// its indentation would make TextView read the item as an indented code block.
function markdownImageParts(text, embeds, states, references = []) {
  const { depths } = sourceRegions(text);
  const parts = [], buffer = [];
  let recorded = [], bufferLength = 0;
  let from = 0, index = 0;
  const refText = references.length ? `\n\n${references.join("\n")}` : "";
  const push = (start, end) => {
    if (start >= end) return;
    const slice = text.slice(start, end);
    for (let at = 0;;) {
      const newline = slice.indexOf("\n", at);
      const lineEnd = newline < 0 ? slice.length : newline;
      recorded.push({ at: bufferLength + at, source: text.lastIndexOf("\n", start + at) + 1 });
      if (newline < 0 || lineEnd >= slice.length) break;
      at = newline + 1;
    }
    buffer.push(slice);
    bufferLength += slice.length;
  };
  const flush = () => {
    const raw = buffer.join("");
    buffer.length = 0;
    const lines = recorded;
    recorded = [];
    bufferLength = 0;
    if (!raw.trim()) return;
    const lead = /^(?:[ \t]*\r?\n)+/.exec(raw)?.[0].length ?? 0;
    const body = raw.slice(lead);
    if (!body.trim()) return;
    const seen = new Set();
    const entries = [];
    for (const line of lines) {
      const at = line.at - lead;
      if (at < 0 || at >= body.length || seen.has(at)) continue;
      seen.add(at);
      entries.push({ at, source: line.source });
    }
    const chunks = [];
    for (const entry of entries) {
      const meta = depths.get(entry.source) ?? {};
      const newline = body.indexOf("\n", entry.at);
      const line = body.slice(entry.at, newline < 0 ? body.length : newline);
      if (!line.trim()) continue;
      const depth = meta.depth ?? 0;
      const last = chunks[chunks.length - 1];
      if (!last) chunks.push({ start: entry.at, end: body.length, meta });
      else if (!meta.code && depth < (last.meta.depth ?? 0)) {
        last.end = entry.at;
        chunks.push({ start: entry.at, end: body.length, meta });
      }
    }
    for (const chunk of chunks) {
      const chunkText = body.slice(chunk.start, chunk.end);
      if (!chunkText.trim()) continue;
      const newline = body.indexOf("\n", chunk.start);
      const firstLine = body.slice(chunk.start, newline < 0 ? body.length : newline);
      const leading = /^[ \t]*/.exec(firstLine)[0];
      const depth = chunk.meta.depth ?? 0;
      const markerLine = depth >= 1 && /^[ \t]*[-+*][ \t]+|^[ \t]*\d{1,9}[.)][ \t]+/.test(firstLine);
      const dedent = markerLine ? columns(leading) : (chunk.meta.contentIndent ?? 0);
      parts.push({
        text: dedentText(chunkText, dedent) + refText,
        indent: markerLine ? Math.max(0, depth - 1) : depth,
      });
    }
  };
  const imageInfo = (embed, state) => ({
    state, alt: unescapeMarkdown(embed.alt),
    width: embed.width ?? 0, height: embed.height ?? 0,
    depth: embed.lineDepth ?? 0, marker: embed.marker ?? null,
    file: String(embed.path ?? "").replace(/[?#].*$/, "").split(/[\\/]/).pop() ?? "",
  });
  while (index < embeds.length) {
    const first = embeds[index];
    if (first.marker) {
      const lineStart = text.lastIndexOf("\n", first.start) + 1;
      index++;
      push(from, lineStart);
      flush();
      parts.push({ images: [imageInfo(first, states?.[index - 1])] });
      from = first.end;
      continue;
    }
    let end = paragraphEnd(text, first.end);
    const images = [];
    while (index < embeds.length && embeds[index].start < end) {
      const embed = embeds[index], state = states?.[index];
      if (embed.marker) break;
      index++;
      if (embed.end > end) end = paragraphEnd(text, embed.end);
      push(from, embed.start);
      images.push(imageInfo(embed, state));
      from = embed.end;
    }
    if (!images.length) continue;
    push(from, end);
    from = end;
    flush();
    parts.push({ images });
  }
  push(from, text.length);
  flush();
  return parts;
}

function columns(whitespace) {
  return whitespace.replace(/\t/g, "    ").length;
}

function dedentText(text, amount) {
  if (!amount) return text;
  return text.replace(/^[ \t]+/gm, whitespace => {
    let left = amount;
    let out = "";
    for (const character of whitespace) {
      const width = character === "\t" ? 4 : 1;
      if (left >= width) {
        left -= width;
        continue;
      }
      if (left > 0) {
        out += " ".repeat(width - left);
        left = 0;
        continue;
      }
      out += character;
    }
    return out;
  });
}

return { markdownReferences: markdownReferences, markdownEmbeds: markdownEmbeds, markdownImageParts: markdownImageParts };
}
