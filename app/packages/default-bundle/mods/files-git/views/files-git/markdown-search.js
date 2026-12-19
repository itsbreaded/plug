export default function create(plugBindings) {
const markdownReferences = plugBindings.module18.markdownReferences;

const visibleText = plugBindings.module19.visibleText;


const MAX_CHUNKS = 800;
const blank = /^[ \t]*$/;
const listItem = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/;
const heading = /^#{1,6}(?:[ \t]|$)/;
const codeIndent = /^(?: {4}| {0,3}\t)/;
const fenceMarker = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const htmlBlock = /^ {0,3}<(?:\/?[a-z]|[!?])/i;
const delimitedHtml = /^ {0,3}<(!--|\?|!\[CDATA\[|![a-z]|(?:script|pre|style|textarea)(?=[ \t>]|$))/i;
const htmlClose = { "!--": /-->/, "?": /\?>/, "![CDATA[": /\]\]>/ };

function* markdownBlocks(text, minSize) {
  let start = 0, hasBlock = false, afterBlank = false, list = false, indentedCode = false;
  let fence = null, htmlEnd = null, html = false;
  for (let from = 0; from < text.length;) {
    const newline = text.indexOf("\n", from), end = newline < 0 ? text.length : newline;
    const line = text.slice(from, text[end - 1] === "\r" ? end - 1 : end);
    const lineStart = from;
    from = end + 1;
    if (fence) {
      const marker = fenceMarker.exec(line);
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && blank.test(marker[2])) fence = null;
      continue;
    }
    if (htmlEnd) {
      if (htmlEnd.test(line)) htmlEnd = null;
      continue;
    }
    if (blank.test(line)) {
      afterBlank = true;
      html = false;
      continue;
    }
    const bullet = listItem.test(line), indented = line[0] === " " || line[0] === "\t", code = codeIndent.test(line);
    // Loose list items, their continuations, and indented code can contain real blank lines.
    if ((afterBlank && !(list && (bullet || indented)) && !(indentedCode && code)) || (!html && heading.test(line))) {
      if (hasBlock && lineStart - start >= minSize) {
        yield text.slice(start, lineStart);
        start = lineStart;
      }
      list = false;
    }
    hasBlock = true;
    if (bullet) list = true;
    indentedCode = code && !list && (lineStart === 0 || afterBlank || indentedCode);
    afterBlank = false;
    if (indentedCode || (list && indented)) continue;
    const marker = fenceMarker.exec(line);
    if (marker && (marker[1][0] === "~" || !marker[2].includes("`"))) {
      fence = marker[1];
      list = false;
      html = false;
    } else if (!html && htmlBlock.test(line)) {
      const delimiter = delimitedHtml.exec(line)?.[1];
      if (delimiter) {
        const endTag = htmlClose[delimiter.toUpperCase()] ?? (delimiter[0] === "!" ? />/ : /<\/(?:script|pre|style|textarea)>/i);
        if (!endTag.test(line)) htmlEnd = endTag;
      } else html = true;
    }
  }
  yield text.slice(start);
}

function referencePrefix(text, reference, budget) {
  if (!reference) return "";
  const used = new Set();
  let length = 1;
  for (const [, label] of text.matchAll(/\[((?:[^\[\]\\]|\\.)+)\]/g)) {
    const definition = reference(label);
    if (!definition || used.has(definition)) continue;
    length += definition.length + 1;
    if (length > budget) return null;
    used.add(definition);
  }
  // Put definitions before the block: an unclosed fence at EOF could swallow a suffix.
  return used.size ? `${[...used].join("\n")}\n\n` : "";
}

function markdownSearchParts(text, previewParts, referenceLength, firstId) {
  const parts = [], entries = [];
  const minSize = Math.max(1, Math.ceil(text.length / MAX_CHUNKS));
  let reference, budget = text.length + 4096;
  const push = (part, source) => {
    // Find matches what the reader sees: inline code and link syntax are not
    // part of the visible words. `map` points each visible character back at
    // the Markdown source for highlighting.
    if (source) {
      const visible = visibleText(source);
      entries.push({ id: parts.length + firstId, text: visible.text, map: visible.map });
    }
    parts.push(part);
  };
  for (const part of previewParts) {
    if (part.images) {
      parts.push(part);
      continue;
    }
    const source = referenceLength ? part.text.slice(0, -referenceLength) : part.text;
    const partStart = parts.length, entryStart = entries.length, partBudget = budget;
    for (const block of markdownBlocks(source, minSize)) {
      if (block.length === source.length) {
        push(part, source);
        break;
      }
      if (reference === undefined) reference = markdownReferences(text);
      const prefix = referencePrefix(block, reference, budget);
      if (prefix === null) {
        // Keep the original rendering if copying definitions would inflate the document.
        parts.length = partStart;
        entries.length = entryStart;
        budget = partBudget;
        push(part, source);
        break;
      }
      budget -= prefix.length;
      push({ text: prefix + block, sourceOffset: prefix.length, indent: part.indent ?? 0 }, block);
    }
  }
  return { parts, entries };
}

return { markdownSearchParts: markdownSearchParts };
}
