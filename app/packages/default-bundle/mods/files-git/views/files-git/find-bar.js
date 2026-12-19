export default function create(plugBindings) {
  const UI = plugBindings.ui;

  const findMatches = plugBindings.findData.findMatches;

  const button = plugBindings.widgets.button;
  const field = plugBindings.widgets.field;

  class FindBar {
    visible = false;
    matches = [];
    index = 0;

    constructor(id, { content, reveal, clear, restore, placeholder = 'Find in file' }) {
      this.id = id;
      this.placeholder = placeholder;
      this.content = content;
      this.reveal = reveal;
      this.clear = clear;
      this.restore = restore;
    }

    isFocused() {
      return this.focused === true;
    }

    get active() {
      return this.visible ? (this.matches[this.index] ?? null) : null;
    }

    open(cx) {
      const scope = this.content();
      if (!scope) return false;
      if (!this.input) {
        this.input = UI.fieldState({ placeholder: this.placeholder });
        this.input.on('change', (_e, task) => {
          this.refresh(task);
          task.notify();
        });
        this.input.on('submit', (event, task) => {
          if (this.visible) this.move(event.shift ? -1 : 1, task);
        });
        this.input.on('focus', () => {
          this.focused = true;
        });
        this.input.on('blur', () => {
          this.focused = false;
        });
      }
      this.visible = true;
      this.sync(scope);
      this.input.focus();
      // Reopening keeps the query but must not move the page: the first match is
      // highlighted where it is, and Enter/Shift+Enter reveal it on purpose.
      this.input.set_selected_range({ start: 0, end: this.input.value().length });
      cx.notify();
      return true;
    }

    // A query belongs to the document it was typed in. Switching documents
    // starts from an empty bar, so opening Find never reveals or highlights a
    // match carried over from another file.
    reset() {
      if (this.input) this.input.set_value('');
      this.query = '';
      this.matches = [];
      this.index = 0;
      this.token = null;
      this.limited = false;
    }

    close(cx, restore = true) {
      if (!this.visible) return false;
      this.clear?.(cx);
      this.visible = false;
      this.token = null;
      this.matches = [];
      this.input.blur();
      if (restore) this.restore?.(cx);
      cx.notify();
      return true;
    }

    refresh(cx) {
      if (!this.visible || !this.sync()) return;
      if (this.active) this.reveal(this.active, cx);
      else this.clear?.(cx);
    }

    sync(scope = this.content()) {
      const query = this.input.value();
      const token = scope?.token ?? null;
      if (this.token === token && this.query === query) return false;
      this.token = token;
      this.query = query;
      this.index = 0;
      const result = findMatches(query && scope ? scope.entries() : [], query);
      this.matches = result.matches;
      this.limited = result.limited;
      return true;
    }

    move(direction, cx) {
      this.sync();
      const length = this.matches.length;
      if (!length) return;
      this.index = (this.index + direction + length) % length;
      this.reveal(this.active, cx);
      cx.notify();
    }

    render(palette) {
      if (!this.visible) return null;
      this.sync();
      const count = this.matches.length;
      const status = !this.query
        ? ''
        : count
          ? `${this.index + 1} / ${count}${this.limited ? '+' : ''}`
          : 'No matches';
      return UI.decorate(
        UI.when(
          UI.h(
            'div',
            {
              'data-files-id': `${this.id}-bar`,
              style: {
                display: 'flex',
                paddingInline: 7,
                paddingBlock: 4,
                gap: 4,
                alignItems: 'center',
                flexWrap: 'wrap',
                flex: 'none',
                borderBottom: '1px solid',
                borderColor: palette.border,
                background: palette.raised,
              },
            },
            UI.decorate(field(`${this.id}-input`, this.input, palette), { style: { minWidth: 100 } }),
            !!status
              ? UI.h(
                  'div',
                  { style: { paddingInline: 4, flex: 'none', fontSize: 11, color: palette.muted } },
                  status,
                )
              : null,
          ),
          count > 0,
          (row) =>
            UI.decorate(
              row,
              {},
              button(
                `${this.id}-prev`,
                '↑',
                palette,
                (_e, cx) => this.move(-1, cx),
                false,
                'Previous match (Shift+Enter)',
              ),
              button(`${this.id}-next`, '↓', palette, (_e, cx) => this.move(1, cx), false, 'Next match (Enter)'),
            ),
        ),
        {},
        button(`${this.id}-close`, 'Esc', palette, (_e, cx) => this.close(cx), false, 'Close find (Escape)'),
      );
    }
  }

  return { FindBar: FindBar };
}
