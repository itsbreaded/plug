import { Papa } from '../../generated/media.js';

const MAX_ROWS = 50000;
const MAX_COLUMNS = 128;

export function tableDelimiter(path) {
  if (/\.csv$/i.test(path)) return ',';
  if (/\.tsv$/i.test(path)) return '\t';
  return null;
}

export function parseTable(text, delimiter) {
  const { data, errors, meta } = Papa.parse(text, { delimiter, preview: MAX_ROWS + 1 });
  // A final line break terminates a record. Keep intentional blank rows.
  if (!meta.truncated && /[\r\n]$/.test(text) && data.at(-1)?.length === 1 && data.at(-1)[0] === '') data.pop();
  const rows = data.slice(0, MAX_ROWS);
  let columns = 0;
  for (const row of rows) {
    columns = Math.max(columns, row.length);
    if (row.length > MAX_COLUMNS) row.length = MAX_COLUMNS;
  }
  return { rows, columns: Math.min(MAX_COLUMNS, columns), moreRows: data.length > MAX_ROWS || meta.truncated,
    moreColumns: columns > MAX_COLUMNS, malformed: errors.length > 0 };
}

export default function create() {
  return { parseTable, tableDelimiter };
}
