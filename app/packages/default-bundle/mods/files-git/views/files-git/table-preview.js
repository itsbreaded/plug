export default function create(plugBindings) {
const div = plugBindings.kit.div;

const h_flex = plugBindings.base.h_flex;
const Scrollbar = plugBindings.base.Scrollbar;
const v_flex = plugBindings.base.v_flex;
const v_virtual_list = plugBindings.base.v_virtual_list;
const VirtualListScrollHandle = plugBindings.base.VirtualListScrollHandle;

const HorizontalScroll = plugBindings.module25.HorizontalScroll;

const parseTable = plugBindings.module24.parseTable;

const cleanLabel = plugBindings.module3.cleanLabel;
const message = plugBindings.module3.message;
const tip = plugBindings.module3.tip;


const GUTTER = 48;
const CELL_LIMIT = 512;

function cellLabel(cell) {
  return cleanLabel(cell.slice(0, CELL_LIMIT).replace(/\r\n|\r|\n/g, " ⏎ ")) + (cell.length > CELL_LIMIT ? "…" : "");
}

function* entries({ rows, columns }) {
  for (let row = 0; row < rows.length; row++) {
    for (let column = 0; column < rows[row].length; column++) {
      const text = cellLabel(rows[row][column]);
      if (text) yield { id: row * columns + column, text };
    }
  }
}

class TableViewport {
  scroll = VirtualListScrollHandle.new();
  horizontal = new HorizontalScroll();
  text = null;

  tableModel(text, delimiter) {
    if (this.text !== text || this.delimiter !== delimiter) {
      this.text = text;
      this.delimiter = delimiter;
      this.model = parseTable(text, delimiter);
    }
    return this.model;
  }

  searchContent(text, delimiter) {
    const model = this.tableModel(text, delimiter);
    return { token: model, entries: () => entries(model) };
  }

  reveal(id) {
    const { columns } = this.model;
    this.scroll.scroll_to_item(Math.floor(id / columns), "center");
    const { handle, step } = this.horizontal;
    const viewport = handle.viewport_size().width, offset = handle.offset().x;
    const left = GUTTER + id % columns * this.columnWidth;
    // Fit a whole cell if possible, otherwise keep its leading text visible.
    const right = left + Math.min(this.columnWidth, Math.max(1, viewport - step));
    if (left < offset || right > offset + viewport) {
      this.horizontal.scrollTo(Math.floor((left < offset ? left : right - 1) / step));
    }
  }

  render(text, delimiter, size, palette, active = null) {
    const { rows, columns, moreRows, moreColumns, malformed } = this.tableModel(text, delimiter);
    const height = Math.max(25, Math.ceil(size + 12)), width = Math.max(148, size * 12);
    this.columnWidth = width;
    const id = "file-table";
    const list = v_virtual_list(id, rows.length, height, index => String(index), range =>
      rows.slice(range.start, range.end).map((cells, offset) => {
        const index = range.start + offset;
        const row = h_flex().h(height).text_size(size).items_stretch().border_b(1).border_color(palette.border)
          .when(index % 2 === 1, element => element.bg(palette.raised))
          .child(div().w(GUTTER).px(6).flex_none().flex().items_center().justify_end().text_color(palette.dim).child(String(index + 1)));
        for (let column = 0; column < columns; column++) {
          const cell = cells[column] ?? "";
          const display = cellLabel(cell);
          row.child(div().w(width).px(7).flex_none().flex().items_center().border_l(1).border_color(palette.border)
            .when(active?.id === index * columns + column, node => node.bg(`${palette.ansi3}55`))
            .when(!!display, node => tip(node, display))
            .child(div().min_w(0).truncate().child(display)));
        }
        return row;
      })).size_full().track_scroll(this.scroll);
    const viewport = div().flex_1().min_w(0).min_h(0).relative().overflow_hidden()
      .child(this.horizontal.render(`${id}-horizontal`, GUTTER + columns * width, list))
      .child(Scrollbar.vertical(id).mode("always").scroll_size(0, rows.length * height)
        .viewport_from_layout().absolute().top(0).right(0).bottom(0).w(10));
    return v_flex().min_w(0).min_h(0).flex_1()
      .when(moreRows || moreColumns, element => element.child(message(
        `Preview limited to ${rows.length} rows × ${columns} columns. Switch to Source for more data.`, palette)))
      .when(malformed, element => element.child(message("Some cells have malformed quotes; see Source to inspect them.", palette)))
      .child(rows.length ? viewport : message("No table rows", palette));
  }
}

return { TableViewport: TableViewport };
}
