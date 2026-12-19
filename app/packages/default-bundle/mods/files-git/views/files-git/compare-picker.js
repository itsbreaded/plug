export default function create(plugBindings) {
  const UI = plugBindings.ui;

  const isWorkingTree = plugBindings.git.isWorkingTree;
  const WORKING_TREE = plugBindings.git.WORKING_TREE;

  const activate = plugBindings.widgets.activate;
  const button = plugBindings.widgets.button;
  const field = plugBindings.widgets.field;
  const moveIndex = plugBindings.widgets.moveIndex;
  const tip = plugBindings.widgets.tip;

  const WORKING_OPTION = { name: WORKING_TREE, value: WORKING_TREE };
  const HEAD_OPTION = { name: 'HEAD', value: 'HEAD' };

  class ComparePicker {
    base = UI.fieldState({ placeholder: 'Choose destination branch' });
    target = UI.fieldState({ placeholder: 'Choose source branch' });
    scroll = UI.target();
    endpoint = null;
    query = '';
    selected = -1;
    refs = [];

    constructor(cx, compare) {
      this.focus = cx.focus_handle();
      this.compare = compare;
      for (const name of ['base', 'target']) {
        this[name].on('focus', (_event, task) => this.open(name, task));
        this[name].on('change', (_event, task) => {
          this[name].gitRef = null;
          if (this.endpoint !== name) return;
          this.query = this[name].value().trim().toLowerCase();
          this.selected = -1;
          this.scroll.scroll_to_item(0);
          task.notify();
        });
        this[name].on('submit', (_event, task) => this.submit(task));
      }
    }

    // Keep the selected Git identity separate from the editable short name.
    ref(name) {
      return this[name].gitRef ?? this[name].value().trim();
    }

    setRef(name, ref) {
      this[name].gitRef = ref;
      this[name].set_value(ref === 'HEAD' ? this.branch || 'HEAD' : ref.replace(/^refs\/(heads|remotes|tags)\//, ''));
    }

    followHead(branch) {
      if (branch === this.branch) return;
      this.branch = branch;
      for (const name of ['target', 'base']) {
        if (this[name].gitRef === 'HEAD') this.setRef(name, 'HEAD');
      }
    }

    open(name, cx) {
      if (this.endpoint === name) return;
      this.endpoint = name;
      this.query = '';
      this.selected = -1;
      this[name].set_selected_range({ start: 0, end: this[name].value().length });
      this.scroll.scroll_to_item(0);
      cx.notify();
    }

    close() {
      this.endpoint = null;
      this.selected = -1;
    }

    matches() {
      return [HEAD_OPTION, WORKING_OPTION, ...this.refs].filter(ref => ref.name.toLowerCase().includes(this.query));
    }

    choose(ref, cx) {
      if (!this.endpoint) return;
      this.setRef(this.endpoint, ref.value);
      this.close();
      cx.notify();
    }

    submit(cx) {
      const pick = this.endpoint && this.matches()[this.selected];
      if (pick) this.choose(pick, cx);
      else this.compare(cx);
    }

    key(event, cx) {
      if (!this.endpoint) return;
      if (event.key === 'escape') this.close();
      else if (['up', 'down'].includes(event.key)) {
        this.selected = moveIndex(this.selected, event.key, this.matches().length);
        this.scroll.scroll_to_item(this.selected);
      } else return;
      cx.stop_propagation();
      cx.notify();
    }

    render(palette, state) {
      const base = this.ref('base'), target = this.ref('target');
      const ready = base && target;
      const workingComparison = isWorkingTree(base) || isWorkingTree(target);
      const matches = this.endpoint ? this.matches() : [];
      return UI.h(
        'div',
        {
          'data-files-id': 'compare-controls',
          tabIndex: -1,
          onKeyDown: UI.bind((event, cx) => this.key(event, cx)),
          ref: UI.attach(this.focus),
          style: {
            display: 'flex',
            flexDirection: 'column',
            paddingInline: 6,
            paddingBlock: 4,
            gap: 4,
            minWidth: 0,
            flex: 'none',
          },
        },
        [
          // Git diffs run from the base to the proposed tip. Pick the proposed branch first.
          ['target', 'From'],
          ['base', 'Into'],
        ].map(([name, label]) =>
          UI.h(
            'div',
            { style: { display: 'flex', gap: 4, alignItems: 'center' } },
            UI.h('div', { style: { width: 42, color: palette.dim } }, label),
            field(`compare-${name}`, this[name], palette),
            this.ref(name) === 'HEAD' && state.snapshot?.branch &&
              UI.h('span', { title: state.snapshot.branch, style: { maxWidth: '36%', color: palette.muted,
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, 'HEAD'),
            button(
              `compare-choose-${name}`,
              '⌄',
              palette,
              (_event, cx) => {
                this[name].focus();
                this.open(name, cx);
              },
              false,
              name === 'target' ? 'Choose source branch' : 'Choose destination branch',
            ),
          ),
        ),
        matches.length > 0
          ? UI.h(
              'div',
              { style: { position: 'relative' } },
              UI.h(
                'div',
                {
                  'data-files-id': 'compare-ref-options',
                  ref: UI.attach(this.scroll),
                  style: {
                    display: 'flex',
                    flexDirection: 'column',
                    maxHeight: 161,
                    overflowY: 'auto',
                    border: '1px solid',
                    borderColor: palette.border,
                  },
                },
                matches.map((ref, index) =>
                  activate(
                    UI.decorate(
                      UI.when(
                        tip(
                          UI.h('div', {
                            'data-files-id': `ref-${ref.value}`,
                            style: {
                              paddingInline: 7,
                              height: 23,
                              flex: 'none',
                              whiteSpace: 'nowrap',
                              textOverflow: 'ellipsis',
                              overflow: 'hidden',
                              cursor: 'pointer',
                            },
                          }),
                          ref.value,
                        ),
                        index === this.selected,
                        (row) => UI.decorate(row, { style: { background: palette.selected } }),
                      ),
                      { style: { '--fg-hover-background': palette.hover } },
                      ref.name,
                    ),
                    ref.name,
                    (_event, cx) => this.choose(ref, cx),
                  ),
                ),
              ),
            )
          : null,
        ready && !workingComparison
          ? UI.h(
              'div',
              { style: { display: 'flex', width: '100%', minWidth: 0, gap: 3, alignItems: 'center' } },
              button(
                'compare-mode',
                state.ancestor ? 'Since Common Ancestor' : 'Direct',
                palette,
                (_event, cx) => {
                  state.ancestor = !state.ancestor;
                  this.compare(cx);
                },
                state.ancestor,
              ),
            )
          : null,
        UI.h(
          'div',
          { style: { display: 'flex', width: '100%', minWidth: 0, gap: 3, alignItems: 'center' } },
          ready && button('compare-swap', 'Swap', palette, (_event, cx) => {
            this.close();
            this.setRef('target', base);
            this.setRef('base', target);
            this.compare(cx);
          }),
          button('compare-run', 'Compare', palette, (_event, cx) => this.compare(cx), true),
        ),
      );
    }
  }

  return { ComparePicker: ComparePicker };
}
