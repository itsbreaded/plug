export default function create(plugBindings) {
// The Markdown that reaches the renderer: Jira/Obsidian metadata blanked,
// table embeds named, attribute-free <br> turned into breaks, and (for the
// Obsidian tab) Obsidian's single-newline behavior.
const markdownEmbeds = plugBindings.module18.markdownEmbeds;

const hardLineBreaks = plugBindings.module21.hardLineBreaks;

const imageExtension = plugBindings.module14.imageExtension;


// Invisible metadata used by Obsidian, Jira and the ticket templates. TextView
// would draw it literally (`raw_html(false)`), so blank it instead of removing
// it: spaces keep find offsets and block boundaries exact. Jira tags become
// zero-width so `**{color:blue}text{color}**` still reads as bold. Fenced and
// inline code are untouched, and an unclosed delimiter stays as written.
function sanitizeMarkdown(text, softBreaks = false) {
  const ranges = [], replacements = [];
  // Table cells are the one place an embed cannot be hoisted without breaking
  // the table: name the file in the cell instead.
  const tableEmbeds = new Map();
  if (text.includes("![") && /^\s*\|/m.test(text)) {
    for (const embed of markdownEmbeds(text)) {
      if (tableRowAt(text, embed.start)) tableEmbeds.set(embed.start, embed);
    }
  }
  const fence = /^ {0,3}(`{3,}|~{3,})/;
  let open = null;
  for (let at = 0; at < text.length;) {
    const newline = text.indexOf("\n", at);
    const end = newline < 0 ? text.length : newline;
    const line = text.slice(at, end);
    if (open) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1][0] === open[0] && close[1].length >= open.length) open = null;
      at = end + 1;
      continue;
    }
    const marker = fence.exec(line);
    if (marker && (marker[1][0] === "~" || !line.slice(marker[0].length).includes("`"))) {
      open = marker[1];
      at = end + 1;
      continue;
    }
    let i = at;
    while (i < end) {
      const embed = tableEmbeds.get(i);
      if (embed) {
        const source = embed.path || embed.alt;
        const file = String(source ?? "").split(/[\\/]/).pop() || String(source ?? "");
        replacements.push({ from: i, to: embed.end, text: file.replace(/\|/g, "\\|") });
        i = embed.end;
      } else if (text.startsWith("<!--", i)) {
        const close = text.indexOf("-->", i + 4);
        if (close < 0) break;
        ranges.push([i, close + 3, " "]);
        i = close + 3;
      } else if (text.startsWith("%%", i)) {
        const close = text.indexOf("%%", i + 2);
        if (close < 0) break;
        ranges.push([i, close + 2, " "]);
        i = close + 2;
      } else if (text.startsWith("![[", i) || text.startsWith("[[", i)) {
        // Obsidian links and non-image embeds: keep the readable text, blank
        // the brackets (and a link target when an alias follows). Image embeds
        // are left for the image pass.
        const embedNext = text[i] === "!", innerFrom = i + (embedNext ? 3 : 2);
        const close = text.indexOf("]]", innerFrom);
        if (close < 0 || close >= end) { i++; continue; }
        const inner = text.slice(innerFrom, close);
        const bar = inner.indexOf("|");
        const target = (bar < 0 ? inner : inner.slice(0, bar)).trim().replace(/\\$/, "");
        if (!inner || /[\r\n]/.test(inner) || imageExtension(target.replace(/[?#].*$/, ""))) { i = close + 2; continue; }
        if (embedNext || bar < 0 || !inner.slice(bar + 1).trim()) ranges.push([i, innerFrom, " "]);
        else ranges.push([i, innerFrom + bar + 1, " "]);
        ranges.push([close, close + 2, " "]);
        i = close + 2;
      } else if (text.startsWith("{color", i)) {
        const tag = /^\{color(?::[^}\r\n]*)?\}/.exec(text.slice(i, end));
        if (!tag) { i++; continue; }
        ranges.push([i, i + tag[0].length, "\u200b"]);
        i += tag[0].length;
      } else if (text[i] === "<" && !escapedAt(text, i)) {
        // Attribute-free <br> is a line break. In a table row a newline would
        // end the table, so stack the values with a middle dot there.
        const br = /^<br\s*\/?>/i.exec(text.slice(i, end));
        if (br) {
          replacements.push({ from: i, to: i + br[0].length, text: /^\s*\|/.test(line) ? " · " : "\n" });
          i += br[0].length;
        } else i++;
      } else if (text[i] === "`") {
        const close = inlineCodeEnd(text, i, end);
        i = close < 0 ? i + 1 : close;
      } else i++;
    }
    at = end + 1;
  }
  const edits = [];
  for (const [from, to, fill] of ranges) {
    edits.push({ from, to, text: text.slice(from, to).replace(/[^\r\n]/g, fill) });
  }
  for (const replacement of replacements) edits.push(replacement);
  edits.sort((a, b) => a.from - b.from);
  let cleaned = "", last = 0;
  for (const edit of edits) {
    if (edit.from < last) continue;
    cleaned += text.slice(last, edit.from) + edit.text;
    last = edit.to;
  }
  cleaned += text.slice(last);
  // The Obsidian tab reads cards with Obsidian's line-break behavior.
  return softBreaks ? hardLineBreaks(cleaned) : cleaned;
}

function escapedAt(text, index) {
  let slashes = 0;
  while (index > 0 && text[--index] === "\\") slashes++;
  return slashes % 2 !== 0;
}

// A table row after GFM's leading-pipe form, which is what the vault uses.
function tableRowAt(text, index) {
  const start = text.lastIndexOf("\n", index) + 1;
  const end = text.indexOf("\n", start);
  return /^\s*\|/.test(text.slice(start, end < 0 ? text.length : end));
}

function inlineCodeEnd(text, start, limit) {
  let end = start + 1;
  while (end < limit && text[end] === "`") end++;
  const width = end - start;
  for (let next = end; next < limit;) {
    next = text.indexOf("`", next);
    if (next < 0 || next >= limit) return -1;
    let close = next + 1;
    while (close < limit && text[close] === "`") close++;
    if (close - next === width) return close;
    next = close;
  }
  return -1;
}


return { sanitizeMarkdown: sanitizeMarkdown };
}
