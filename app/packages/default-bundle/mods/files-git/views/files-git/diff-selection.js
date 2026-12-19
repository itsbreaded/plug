export default function create(plugBindings) {
const characterColumns = plugBindings.module12.characterColumns;


// Two 42px line numbers, a 12px marker, and three 6px gaps.
const DIFF_GUTTER = 114;

const isCode = row => row.kind !== "hunk" && row.kind !== "note" && row.kind !== "fold" && row.kind !== "conflict-action";

function textOffset(text, column) {
  let offset = 0, width = 0;
  for (const character of text) {
    const step = characterColumns(character);
    if (step && column < width + step / 2) break;
    width += step;
    offset += character.length;
  }
  return offset;
}

function lineSlice(row, start, end) {
  if (!row.source) return row.text.slice(start, end);
  let offset = 0;
  return row.source.replace(/[^\t]+|\t/g, part => {
    const width = part === "\t" ? 4 : part.length;
    const from = Math.max(0, start - offset), to = Math.min(width, end - offset);
    offset += width;
    if (from >= to) return "";
    if (part === "\t") return to - from === 4 ? part : " ".repeat(to - from);
    return part.slice(from, to);
  });
}

function selectionRange(anchor, end) {
  if (!anchor || !end || (anchor.row === end.row && anchor.offset === end.offset)) return null;
  return anchor.row > end.row || (anchor.row === end.row && anchor.offset > end.offset) ? [end, anchor] : [anchor, end];
}

function selectedText(rows, [start, end]) {
  return rows.slice(start.row, end.row + 1).flatMap((row, i) => {
    if (!isCode(row)) return [];
    const index = start.row + i;
    return [lineSlice(row, index === start.row ? start.offset : 0, index === end.row ? end.offset : row.text.length)];
  }).join("\n");
}

function syntaxSpans(spans, kinds) {
  if (!kinds?.length) return spans;
  let offset = 0;
  return spans.flatMap(span => {
    const parts = [];
    let start = 0;
    while (start < span.text.length) {
      const kind = kinds[offset + start] ?? null;
      let end = start + 1;
      while (end < span.text.length && (kinds[offset + end] ?? null) === kind) end++;
      parts.push({ ...span, text: span.text.slice(start, end), kind });
      start = end;
    }
    offset += span.text.length;
    return parts;
  });
}

function selectionSpans(row, index, range) {
  const spans = row.spans ?? [{ text: row.text }];
  if (!range || !isCode(row) || index < range[0].row || index > range[1].row) return spans;
  const [start, end] = range;
  const from = index === start.row ? start.offset : 0;
  const to = index === end.row ? end.offset : row.text.length;
  if (row.text === "" && index < end.row) return [{ text: " ", selected: true }];
  let offset = 0;
  return spans.flatMap(span => {
    const localStart = Math.max(0, from - offset), localEnd = Math.min(span.text.length, to - offset);
    offset += span.text.length;
    if (localStart >= localEnd) return [span];
    return [
      { ...span, text: span.text.slice(0, localStart) },
      { ...span, text: span.text.slice(localStart, localEnd), selected: true },
      { ...span, text: span.text.slice(localEnd) },
    ].filter(part => part.text);
  });
}

class DiffSelection {
  constructor(focus, vertical, horizontal) {
    this.focus = focus;
    this.vertical = vertical;
    this.horizontal = horizontal;
  }

  get range() {
    if (!this.wholeLines) return selectionRange(this.anchor, this.end);
    const [start, end] = this.anchor.row <= this.end.row ? [this.anchor, this.end] : [this.end, this.anchor];
    return [{ row: start.row, offset: 0 }, { row: end.row, offset: end.length }];
  }

  includesWholeLine(index) {
    if (!this.wholeLines) return false;
    const [start, end] = this.range;
    return index >= start.row && index <= end.row;
  }

  clear() {
    this.anchor = null;
    this.end = null;
    this.dragging = false;
    this.wholeLines = false;
  }

  point(event, rows, height, columnWidth, zoom) {
    if (!event.local_position || !rows.length) return null;
    const x = event.local_position.x / zoom + this.horizontal.offset().x;
    const y = event.local_position.y / zoom + this.vertical.offset().y;
    const index = Math.floor(y / height);
    const row = Math.min(rows.length - 1, Math.max(0, index));
    const length = rows[row].text.length;
    const offset = !isCode(rows[row]) || index < 0 ? 0 : index >= rows.length ? length
      : textOffset(rows[row].text, (x - DIFF_GUTTER) / columnWidth);
    return { row, offset, length, gutter: x < DIFF_GUTTER, inRows: index >= 0 && index < rows.length };
  }

  bind(view, rows, height, columnWidth, zoom, choose) {
    const point = event => this.point(event, rows, height, columnWidth, zoom);
    const move = (event, cx) => {
      if (!this.dragging) return;
      const next = point(event);
      if (!next || (this.end?.row === next.row && (this.wholeLines || this.end.offset === next.offset))) return;
      this.end = next;
      cx.notify();
    };
    return view.track_focus(this.focus).tab_index(0).accessibility_label("Diff text")
      .on_mouse_down("left", (event, cx) => {
        const start = point(event);
        if (!start?.inRows || !isCode(rows[start.row])) {
          if (this.range) { this.clear(); cx.notify(); }
          return;
        }
        this.focus.focus();
        if (!event.modifiers.shift || !this.anchor || this.wholeLines !== start.gutter) this.anchor = start;
        this.wholeLines = start.gutter;
        this.end = start;
        this.dragging = true;
        choose(start.row);
        cx.notify();
      })
      .on_window_mouse_move((event, cx) => {
        if (event.pressed_button === "left") move(event, cx);
        else this.dragging = false;
      })
      .on_window_mouse_up("left", (event, cx) => {
        move(event, cx);
        this.dragging = false;
      })
      .on_key_down((event, cx) => {
        const modifier = event.modifiers.control || event.modifiers.platform;
        if (modifier && !event.modifiers.alt && event.key === "c" && this.range) {
          cx.write_to_clipboard(selectedText(rows, this.range));
        } else if (modifier && !event.modifiers.alt && event.key === "a" && rows.length) {
          this.clear();
          this.anchor = { row: 0, offset: 0 };
          this.end = { row: rows.length - 1, offset: rows[rows.length - 1].text.length };
          cx.notify();
        } else if (event.key === "escape" && this.range) {
          this.clear();
          cx.notify();
        } else return;
        cx.stop_propagation();
      });
  }
}

return { textOffset: textOffset, selectionRange: selectionRange, selectedText: selectedText, syntaxSpans: syntaxSpans, selectionSpans: selectionSpans, DiffSelection: DiffSelection };
}
