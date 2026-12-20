import { forms } from '../../generated/bundled-ui.js';
import {
  createTable,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  Virtualizer,
  observeElementRect,
  observeElementOffset,
  elementScroll,
} from '../../generated/media.js';

export default function create({ ctx, ui: UI, tableData: { parseTable }, widgets: { cleanLabel } }) {
  const R = ctx.React;
  const h = R.createElement;

  function* entries({ rows, columns }) {
    for (const [index, row] of rows.entries()) {
      for (const [col, text] of row.entries()) if (text) yield { id: index * columns + col, text };
    }
  }

  function Grid({ owner, model, size, palette, active }) {
    const viewport = R.useRef(null);
    const rowHeight = Math.max(25, Math.ceil(size + 12));
    const columns = R.useMemo(
      () =>
        Array.from({ length: model.columns }, (_, index) => ({
          id: String(index),
          accessorFn: (row) => row[index] ?? '',
          sortingFn: 'alphanumeric',
          size: Math.max(148, size * 12),
          minSize: 60,
        })),
      [model.columns, size],
    );
    const [table] = R.useState(() =>
      createTable({
        columns,
        data: model.rows,
        state: {},
        renderFallbackValue: '',
        onStateChange: () => {},
        getCoreRowModel: getCoreRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        getSortedRowModel: getSortedRowModel(),
        globalFilterFn: 'includesString',
        columnResizeMode: 'onChange',
        autoResetAll: false,
      }),
    );
    const [state, setState] = R.useState(table.initialState);
    table.setOptions((old) => ({ ...old, state, onStateChange: setState, columns, data: model.rows }));
    const rows = table.getRowModel().rows;
    const [, redraw] = R.useReducer((n) => n + 1, 0);
    const options = {
      count: rows.length,
      getScrollElement: () => viewport.current,
      estimateSize: () => rowHeight,
      scrollToFn: elementScroll,
      observeElementRect,
      observeElementOffset,
      overscan: 5,
      onChange: redraw,
    };
    const [list] = R.useState(() => new Virtualizer(options));
    list.setOptions(options);
    R.useLayoutEffect(() => list._didMount(), [list]);
    R.useLayoutEffect(() => list._willUpdate());
    R.useLayoutEffect(() => {
      list.measure();
    }, [list, rowHeight]);
    R.useLayoutEffect(() => {
      owner.scrollTo = (id) => {
        const row = rows.findIndex((item) => item.index === Math.floor(id / model.columns));
        if (row < 0) {
          if (!table.getState().globalFilter) return;
          table.resetGlobalFilter();
          owner.pending = id;
          return;
        }
        list.scrollToIndex(row, { align: 'center' });
        const column = table.getColumn(String(id % model.columns));
        if (column) viewport.current.scrollLeft = Math.max(0, column.getStart() - 8);
      };
      if (owner.pending != null) {
        const id = owner.pending;
        owner.pending = null;
        owner.scrollTo(id);
      }
      return () => {
        owner.scrollTo = null;
      };
    }, [owner, model, rows, list, table]);

    const border = '1px solid ' + palette.border;
    const cell = {
      boxSizing: 'border-box',
      padding: '0 7px',
      flexShrink: 0,
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
      borderLeft: border,
      lineHeight: rowHeight + 'px',
    };
    const gutter = { ...cell, width: 48, textAlign: 'right', borderLeft: 0, color: palette.dim };
    const width = table.getTotalSize() + 48;
    return h(
      'section',
      { style: { display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, flex: 1, fontSize: size } },
      (model.moreRows || model.moreColumns) &&
        h(
          'small',
          null,
          'Preview limited to ' +
            model.rows.length +
            ' rows × ' +
            model.columns +
            ' columns. Switch to Source for more data.',
        ),
      model.malformed && h('small', null, 'Some cells have malformed quotes. See Source to inspect them.'),
      h(
        'div',
        { style: { display: 'flex', gap: 8, alignItems: 'center', padding: 4 } },
        h(forms(R).Field, {
          placeholder: 'Filter rows',
          'aria-label': 'Filter rows',
          style: { minWidth: 0, flex: 1 },
          value: state.globalFilter ?? '',
          onChange: (e) => table.setGlobalFilter(e.target.value),
        }),
        h('small', null, rows.length + ' rows'),
      ),
      h(
        'div',
        {
          ref: viewport,
          role: 'table',
          'data-files-id': 'file-table',
          style: { overflow: 'auto', flex: 1, userSelect: 'text' },
        },
        h(
          'div',
          {
            role: 'row',
            style: {
              position: 'sticky',
              top: 0,
              zIndex: 1,
              display: 'flex',
              width,
              background: palette.raised,
              borderBottom: border,
              height: rowHeight,
            },
          },
          h('span', { style: gutter }, '#'),
          table.getHeaderGroups()[0]?.headers.map((header) => {
            const column = header.column;
            const order = column.getIsSorted();
            return h(
              'div',
              {
                key: header.id,
                role: 'columnheader',
                'aria-sort': order === 'asc' ? 'ascending' : order === 'desc' ? 'descending' : 'none',
                style: { ...cell, position: 'relative', width: header.getSize() },
              },
              h(
                forms(R).Button,
                {
                  variant: 'bare',
                  onClick: column.getToggleSortingHandler(),
                  style: {
                    color: 'inherit',
                    background: 'transparent',
                    border: 0,
                    cursor: 'pointer',
                    width: '100%',
                    textAlign: 'left',
                  },
                },
                'Column ' + (header.index + 1) + (order === 'asc' ? ' ↑' : order === 'desc' ? ' ↓' : ''),
              ),
              h('div', {
                role: 'separator', tabIndex: 0, className: 'plug-column-divider',
                'aria-label': 'Resize column ' + (header.index + 1),
                'aria-valuemin': 60, 'aria-valuemax': column.columnDef.maxSize, 'aria-valuenow': header.getSize(),
                onKeyDown(event) {
                  if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
                  event.stopPropagation();
                  event.preventDefault();
                  const width = Math.max(60, header.getSize() + (event.key === 'ArrowRight' ? 10 : -10));
                  table.setColumnSizing(old => ({ ...old, [column.id]: width }));
                },
                'aria-orientation': 'vertical',
                onMouseDown: event => header.getResizeHandler(event.currentTarget.ownerDocument)(event),
                onTouchStart: event => header.getResizeHandler(event.currentTarget.ownerDocument)(event),
                onDoubleClick: () => column.resetSize(),
                style: { position: 'absolute', right: 0, top: 0, width: 7, height: '100%', cursor: 'col-resize' },
              }),
            );
          }),
        ),
        h(
          'div',
          { style: { height: list.getTotalSize(), width, position: 'relative' } },
          list.getVirtualItems().map((item) => {
            const row = rows[item.index];
            if (!row) return null;
            return h(
              'div',
              {
                role: 'row',
                key: row.id,
                'data-row': row.index,
                style: {
                  display: 'flex',
                  position: 'absolute',
                  top: item.start,
                  width,
                  height: item.size,
                  background: item.index % 2 ? palette.raised : palette.background,
                  borderBottom: border,
                },
              },
              h('span', { role: 'rowheader', style: gutter }, String(row.index + 1)),
              row.getVisibleCells().map((entry, col) => {
                const value = cleanLabel(entry.getValue());
                return h(
                  'span',
                  {
                    role: 'cell',
                    key: entry.id,
                    title: value,
                    style: {
                      ...cell,
                      width: entry.column.getSize(),
                      background: active?.id === row.index * model.columns + col ? palette.selected : undefined,
                    },
                  },
                  value,
                );
              }),
            );
          }),
        ),
      ),
    );
  }

  class TableViewport {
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
      if (this.scrollTo) this.scrollTo(id);
      else this.pending = id;
    }

    render(text, delimiter, size, palette, active) {
      const model = this.tableModel(text, delimiter);
      return UI.h(
        'div',
        { style: { display: 'flex', flex: '1 1 0%', minWidth: 0, minHeight: 0 } },
        h(Grid, { owner: this, model, size, palette, active }),
      );
    }
  }
  return { TableViewport };
}
