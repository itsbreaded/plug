import { searchPicker } from '../../generated/bundled-ui.js';

export default function create(plugBindings) {
  const UI = plugBindings.ui;

  const isWorkingTree = plugBindings.git.isWorkingTree;
  const WORKING_TREE = plugBindings.git.WORKING_TREE;

  const { button, field, pickerStyle } = plugBindings.widgets;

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
          this.endpoint = name;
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

    picker(cx) {
      return searchPicker({
        items: [HEAD_OPTION, WORKING_OPTION, ...this.refs], query: this.query, text: ref => ref.name,
        index: this.selected, move: i => { this.selected = i; this.scroll.scroll_to_item(i); },
        choose: ref => ref ? UI.invoke((_e, task) => this.choose(ref, task)) : this.compare(cx), close: () => this.close(),
      });
    }

    choose(ref, cx) {
      if (!this.endpoint) return;
      this.setRef(this.endpoint, ref.value);
      this.close();
      cx.notify();
    }

    submit(cx) {
      if (this.endpoint) this.picker(cx).key('enter');
      else this.compare(cx);
    }

    key(event, cx) {
      if (!this.endpoint) return;
      if (!['escape', 'up', 'down'].includes(event.key)) return;
      this.picker(cx).key(event.key);
      cx.stop_propagation();
      cx.notify();
    }

    listId() {
      return 'compare-refs-' + this.endpoint;
    }

    options(palette, picker) {
      const { matches } = picker;
      return UI.h('div', {
        'data-files-id': 'compare-ref-options', role: 'listbox', id: this.listId(), 'aria-label': 'Git refs',
        onMouseDown: event => event.preventDefault(),
        onWheel: event => event.stopPropagation(),
        style: { ...pickerStyle(palette, { left: 46, top: 'calc(100% + 4px)' }, 'min(240px, 35vh)'),
          right: 0, zIndex: 1, padding: 4 },
      }, UI.h(UI.VirtualList, {
        count: matches.length, ref: UI.attach(this.scroll), height: 25,
        style: { height: matches.length * 25, flexShrink: 1, minHeight: 0 },
        rowKey: i => matches[i].value,
        build: ({ start, end }) => matches.slice(start, end).map((ref, i) =>
          UI.h('div', {
            ...picker.option(start + i), id: this.listId() + '-' + (start + i),
            'data-files-id': 'ref-' + ref.value, title: ref.value,
            style: { lineHeight: '25px', paddingInline: 8, borderRadius: 4, whiteSpace: 'nowrap',
              textOverflow: 'ellipsis', overflow: 'hidden', cursor: 'pointer',
              background: start + i === this.selected ? palette.selected : 'transparent',
              '--fg-hover-background': palette.hover },
          }, ref.name)),
      }));
    }

    render(palette, state) {
      const base = this.ref('base'), target = this.ref('target');
      const ready = base && target;
      const workingComparison = isWorkingTree(base) || isWorkingTree(target);
      const picker = this.endpoint && this.picker();
      const matches = picker?.matches ?? [];
      const dismiss = (_e, cx) => { this.close(); cx.notify(); };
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
            {
              key: name,
              ref: this.endpoint === name ? UI.outside(dismiss) : null,
              onBlur: event => {
                if (this.endpoint === name && !event.currentTarget.contains(event.relatedTarget)) {
                  UI.invoke(dismiss);
                }
              },
              style: { display: 'flex', gap: 4, alignItems: 'center', position: 'relative' },
            },
            UI.h('div', { style: { width: 42, color: palette.dim } }, label),
            field('compare-' + name, this[name], palette, {
              'aria-label': label, role: 'combobox',
              'aria-expanded': this.endpoint === name && !!matches.length,
              ...(this.endpoint === name && matches.length && {
                'aria-controls': this.listId(),
                'aria-activedescendant': this.selected < 0 ? undefined : this.listId() + '-' + this.selected,
              }),
              onClick: UI.bind((_e, cx) => this.open(name, cx)),
            }),
            this.ref(name) === 'HEAD' && state.snapshot?.branch &&
              UI.h('span', { title: state.snapshot.branch, style: { maxWidth: '36%', color: palette.muted,
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, 'HEAD'),
            UI.decorate(button(
              `compare-choose-${name}`,
              '⌄',
              palette,
              (_event, cx) => {
                if (this.endpoint === name) return dismiss(_event, cx);
                this[name].focus();
                this.open(name, cx);
              },
              false,
              name === 'target' ? 'Choose source branch' : 'Choose destination branch',
            ), { onMouseDown: e => e.preventDefault(), 'aria-expanded': this.endpoint === name && !!matches.length }),
            this.endpoint === name && matches.length > 0 && this.options(palette, picker),
          ),
        ),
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
