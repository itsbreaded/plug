export default function create(plugBindings) {
const MAX_ROWS = 200;
const MAX_COLUMNS = 24;

function tableDelimiter(path) {
  if (/\.csv$/i.test(path)) return ",";
  if (/\.tsv$/i.test(path)) return "\t";
  return null;
}

function parseTable(text, delimiter) {
  const rows = [];
  let columns = 0, moreRows = false, moreColumns = false, malformed = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const atSeparator = ch => ch === delimiter || ch === "\n" || ch === "\r";
  if (i < text.length) {
    let row = [];
    for (;;) {
      const keep = row.length < MAX_COLUMNS;
      let cell;
      if (text[i] === '"') {
        let start = ++i, chunks;
        for (;;) {
          const quote = text.indexOf('"', i);
          if (quote < 0) {
            malformed = true;
            i = text.length;
            if (keep) cell = text.slice(start);
            break;
          }
          i = quote + 1;
          if (text[i] !== '"') {
            if (keep) cell = text.slice(start, quote);
            break;
          }
          if (keep) (chunks ??= []).push(text.slice(start, i));
          start = ++i;
        }
        if (chunks) {
          chunks.push(cell);
          cell = chunks.join("");
        }
        // Preserve text after a stray closing quote, but flag the row as ambiguous.
        const tail = i;
        while (i < text.length && !atSeparator(text[i])) i++;
        if (tail !== i) {
          malformed = true;
          if (keep) cell += text.slice(tail, i);
        }
      } else {
        const start = i;
        while (i < text.length && !atSeparator(text[i])) i++;
        if (keep) cell = text.slice(start, i);
      }
      if (keep) row.push(cell);
      else moreColumns = true;
      if (text[i] === delimiter) {
        i++;
        continue;
      }
      rows.push(row);
      columns = Math.max(columns, row.length);
      if (i === text.length) break;
      i += text[i] === "\r" && text[i + 1] === "\n" ? 2 : 1;
      if (i === text.length) break;
      if (rows.length === MAX_ROWS) {
        moreRows = true;
        break;
      }
      row = [];
    }
  }
  return { rows, columns, moreRows, moreColumns, malformed };
}

return { tableDelimiter: tableDelimiter, parseTable: parseTable };
}
