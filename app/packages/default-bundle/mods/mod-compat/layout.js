// Shared by previews and generated Layouts. Imported files append the editable tree.
export function layout(api, id, initial, theme, terminal = {}, preview) {
  const { React: R, TerminalPane } = api,
    h = R.createElement;
  function Palette({ colors }) {
    const [query, search] = R.useState('');
    const [selected, select] = R.useState(0);
    const [error, report] = R.useState('');
    const list = R.useRef(null);
    const terms = query.toLowerCase().trim().split(/\s+/);
    const entries = api.getPaletteItems().filter((item) => {
      const text = [item.title, item.words, item.group].join(' ').toLowerCase();
      return terms.every((term) => text.includes(term));
    });
    const index = Math.min(selected, entries.length - 1);
    R.useLayoutEffect(() => {
      list.current?.children[index]?.scrollIntoView({ block: 'nearest' });
    }, [index, query]);
    const close = () => api.openOverlay(null);
    async function run(item) {
      if (!item) return;
      try {
        await item.run();
        if (api.getState().overlay === 'palette') close();
      } catch (e) {
        report(e.message);
      }
    }
    function key(event) {
      if (event.isComposing) return;
      event.stopPropagation();
      if (event.key === 'Escape') close();
      else if (event.key === 'Enter') void run(entries[index]);
      else if (['ArrowUp', 'ArrowDown'].includes(event.key) && entries.length)
        select((index + (event.key === 'ArrowUp' ? -1 : 1) + entries.length) % entries.length);
      else return;
      event.preventDefault();
    }
    return h(
      'div',
      {
        style: {
          position: 'fixed',
          inset: 0,
          zIndex: 100,
          background: '#0006',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'start',
          paddingTop: '10vh',
        },
        onMouseDown: (e) => {
          if (e.target === e.currentTarget) close();
        },
      },
      h(
        'section',
        {
          role: 'dialog',
          'aria-label': 'Command palette',
          onKeyDown: key,
          style: {
            width: 'min(560px,94vw)',
            background: colors.surface,
            border: '1px solid ' + colors.border,
            borderRadius: 9,
            padding: 8,
            boxShadow: '0 12px 42px #0006',
          },
        },
        h('input', {
          autoFocus: true,
          role: 'combobox',
          'aria-label': 'Search or run',
          'aria-controls': 'commands',
          'aria-expanded': true,
          'aria-activedescendant': index >= 0 ? 'command-' + index : undefined,
          value: query,
          placeholder: 'Search or run',
          onChange: (e) => {
            search(e.target.value);
            select(0);
            report('');
          },
          style: {
            boxSizing: 'border-box',
            width: '100%',
            borderRadius: 5,
            border: '1px solid ' + colors.accent,
            outline: 'none',
            background: colors.background,
            color: colors.foreground,
            padding: 10,
            font: 'inherit',
          },
        }),
        error && h('div', { role: 'alert', style: { color: colors.danger } }, error),
        h(
          'div',
          {
            id: 'commands',
            role: 'listbox',
            ref: list,
            style: { maxHeight: '60vh', overflowY: 'auto', marginTop: 6 },
          },
          entries.length
            ? entries.map((item, i) =>
                h(
                  'div',
                  {
                    key: i,
                    id: 'command-' + i,
                    role: 'option',
                    'aria-selected': index === i,
                    onMouseDown: (e) => e.preventDefault(),
                    onClick: () => run(item),
                    onMouseMove: () => select(i),
                    style: {
                      display: 'flex',
                      gap: 10,
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                      padding: '7px 10px',
                      borderRadius: 4,
                      background: index === i ? colors.selected : 'transparent',
                    },
                  },
                  item.title,
                  h('span', { style: { color: colors.muted } }, item.group),
                ),
              )
            : 'No matching commands',
        ),
      ),
    );
  }
  // Only descendants touching the outside of a sheet inherit its rounded corners.
  function outside(radii, row, first, last) {
    if (!radii) return;
    const [tl, tr, br, bl] = radii;
    return [first ? tl : 0, (row ? last : first) ? tr : 0, last ? br : 0, (row ? first : last) ? bl : 0];
  }
  function radius(corners) {
    return corners?.map((n) => Math.min(13, n) + 'px').join(' ');
  }
  function Divider({ row, space, line, hover, active, resize, label }) {
    const drag = R.useRef(null);
    const [over, setOver] = R.useState(false);
    const [held, setHeld] = R.useState(false);
    const axis = row ? 'clientX' : 'clientY';
    function begin(el) {
      const dimension = row ? 'width' : 'height';
      const bar = el.parentElement;
      let prev = bar.previousElementSibling;
      while (prev && !prev.getClientRects().length) prev = prev.previousElementSibling;
      if (!prev || !bar.nextElementSibling) return () => {};
      const a = prev.getBoundingClientRect()[dimension];
      const b = bar.nextElementSibling.getBoundingClientRect()[dimension];
      return resize(a, b);
    }
    const handle =
      resize &&
      h('div', {
        role: 'separator',
        'aria-orientation': row ? 'vertical' : 'horizontal',
        'aria-label': label,
        tabIndex: 0,
        style: {
          position: 'absolute',
          inset: row ? '0 -4px' : '-4px 0',
          cursor: row ? 'col-resize' : 'row-resize',
          touchAction: 'none',
          WebkitAppRegion: 'no-drag',
        },
        onPointerEnter: () => setOver(true),
        onPointerLeave: () => setOver(false),
        onPointerDown: (e) => {
          if (e.button !== 0 || drag.current) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { pointer: e.pointerId, start: e[axis], apply: begin(e.currentTarget) };
          setHeld(true);
        },
        onPointerMove: (e) => {
          const d = drag.current;
          if (d?.pointer === e.pointerId) d.apply(e[axis] - d.start);
        },
        onLostPointerCapture: () => {
          drag.current = null;
          setHeld(false);
        },
        onKeyDown: (e) => {
          const sign = row ? { ArrowLeft: -1, ArrowRight: 1 } : { ArrowUp: -1, ArrowDown: 1 };
          if (!sign[e.key]) return;
          e.preventDefault();
          begin(e.currentTarget)(sign[e.key] * (e.shiftKey ? 1 : 16));
        },
      });
    return h(
      'div',
      { style: { position: 'relative', zIndex: 4, flex: '0 0 ' + space + 'px' } },
      h('div', {
        style: {
          position: 'absolute',
          ...(row
            ? { top: 0, bottom: 0, left: Math.floor(space / 2), width: 1 }
            : { left: 0, right: 0, top: Math.floor(space / 2), height: 1 }),
          background: held ? active : over ? hover : line,
          pointerEvents: 'none',
        },
      }),
      handle,
    );
  }
  return function ImportedLayout() {
    const state = api.useKernelState();
    const colors = api.useTheme();
    api.useLayoutAppearance({ ...terminal, theme, fontSize: initial.font_size });
    const button = {
      WebkitAppRegion: 'no-drag',
      border: '1px solid ' + colors.border,
      background: colors.surface,
      color: colors.foreground,
      padding: '3px 8px',
      borderRadius: 4,
      cursor: 'pointer',
    };
    const active = api.getActiveContext(),
      tab = active.tabEntry,
      space = active.spaceEntry;
    const [, refresh] = R.useReducer((n) => n + 1, 0);
    const tree = R.useMemo(() => {
      const root = structuredClone(initial),
        index = new Map();
      function visit(n) {
        index.set(n.id, n);
        n.children?.forEach(visit);
      }
      visit(root);
      return {
        root,
        update(cmd, key, args) {
          if (cmd === 'multiagent-git.collapse') {
            cmd = 'layout.show';
            key = 'main';
          }
          if (cmd === 'layout.set' && args.layout === root) {
            refresh();
            return true;
          }
          const node = index.get(key ?? args.stack);
          if (!node) return false;
          switch (cmd) {
            case 'layout.show':
              node.hidden = false;
              break;
            case 'layout.hide':
              node.hidden = true;
              break;
            case 'layout.select':
              node.active = args.child;
              break;
            case 'layout.resize':
              node.size = args.size ?? args;
              break;
            default:
              return false;
          }
          refresh();
          return true;
        },
      };
    }, []);
    function panel(content, pane = active.pane?.id, address = active.address, paneBound = false) {
      if (!content?.mod) return null;
      const placement = {
        spaceKey: space?.key,
        machine: active.machine,
        tabKey: tab?.tabKey,
        paneId: pane,
        paneBound,
        address,
        tree,
        props: { pane, terminal: address, space: space?.key, folder: space?.space.folder, ...content.props },
      };
      if (preview) return preview.render(content.mod, placement);
      return api.renderPluginPanels(id, placement, { pluginId: id, contributionId: content.mod });
    }
    const color = (v) => colors[v] ?? v;
    const weight = (node, terminal) =>
      (terminal && state.view.weights[tab.tabKey + ':' + node.id]) || node.size?.weight || 1;
    const size = (node, terminal = false) => ({
      minWidth: 0,
      minHeight: 0,
      flex:
        !terminal && node.size?.px != null ? '0 1 ' + node.size.px + 'px' : weight(node, terminal) + ' 1 0',
    });
    function boundary(parent, a, b, paneStyle) {
      const row = parent.type === 'row',
        terminal = !!paneStyle;
      const divider = parent.divider;
      const space = Math.max(divider?.width ?? 0, terminal ? (paneStyle.gap ?? 0) : (parent.gap ?? 0));
      const line = color(divider?.color) ?? 'transparent';
      const hover = color(divider?.hover) ?? colors.accent;
      function resize(left, right) {
        const total = left + right;
        const fixedA = !terminal && a.size?.px != null,
          fixedB = !terminal && b.size?.px != null;
        // Relax impossible minimums on small screens so both sides can still be resized.
        const floor = terminal ? total * 0.1 : Math.min(80, total / 3);
        const fits = (a.min ?? floor) + (b.min ?? floor) <= total;
        const minA = fits ? (a.min ?? floor) : floor;
        const minB = fits ? (b.min ?? floor) : floor;
        const lo = Math.max(minA, total - (b.max ?? total)),
          hi = Math.min(total - minB, a.max ?? total);
        const sum = weight(a, terminal) + weight(b, terminal);
        return (delta) => {
          if (hi < lo || !total) return;
          const next = Math.max(lo, Math.min(hi, left + delta));
          if (terminal) {
            const value = (next / total) * sum;
            api.setWeights(tab.tabKey, { [a.id]: value, [b.id]: sum - value });
            return;
          }
          if (fixedA) a.size = { px: Math.round(next) };
          if (fixedB) b.size = { px: Math.round(total - next) };
          if (!fixedA && !fixedB) {
            a.size = { weight: (sum * next) / total };
            b.size = { weight: (sum * (total - next)) / total };
          }
          refresh();
        };
      }
      if (parent.resizable === false && !space) return null;
      return h(Divider, {
        key: 'split:' + a.id + ':' + b.id,
        row,
        space,
        line,
        hover,
        active: color(divider?.active) ?? hover,
        resize: parent.resizable === false ? null : resize,
        label: 'Resize ' + a.id + ' and ' + b.id,
      });
    }
    function panes(node, style, corners, lone = true) {
      if (!node) return null;
      const row = node.type === 'row';
      const box = { ...size(node, true), display: 'flex', flexDirection: row ? 'row' : 'column' };
      if (node.type !== 'block') {
        const pieces = [];
        node.children.forEach((child, i) => {
          if (i) pieces.push(boundary(node, node.children[i - 1], child, style));
          pieces.push(
            panes(child, style, outside(corners, row, i === 0, i === node.children.length - 1), false),
          );
        });
        return h('div', { key: node.id, style: box }, pieces);
      }
      const local = node.content.terminal;
      const address = active.machine ? active.machine + '/' + local : local;
      const focused = node.id === active.pane?.id;
      const edge =
        focused && (!lone || style.focus_lone !== false) ? (style.focus ?? style.border) : style.border;
      return h(
        'div',
        {
          key: node.id,
          'data-plug-pane-id': node.id,
          onPointerDown: () => api.focusPane(space.key, tab.tab.id, node.id, 'pointer'),
          style: {
            ...box,
            borderRadius: style.radius ?? radius(corners),
            border: edge ? edge.width + 'px solid ' + color(edge.color) : undefined,
            background: color(style.background),
            overflow: 'hidden',
          },
        },
        style.header &&
          h(
            'div',
            { style: { flex: '0 0 ' + style.header.height + 'px' } },
            panel(style.header.content, node.id, address, true),
          ),
        local &&
          h(
            'div',
            { style: { position: 'relative', flex: 1, minHeight: 0 } },
            h(TerminalPane, { address, active: focused }),
          ),
      );
    }
    function render(node, hidden = false, inherited, stretchAxis) {
      const { content, children = [] } = node;
      const row = node.type === 'row',
        stack = node.type === 'stack';
      const corners = node.corners?.radii ?? inherited;
      const style = {
        ...size(node),
        // Leave a reachable workspace when a fixed dock cannot fit at its preferred size.
        ...(stretchAxis && node.size?.px != null ? { [stretchAxis]: 'max(0px, calc(100% - 80px))' } : {}),
        display: hidden || node.hidden ? 'none' : 'flex',
        flexDirection: row ? 'row' : 'column',
        background: color(node.background),
        padding: Array.isArray(node.padding) ? node.padding.map((n) => n + 'px').join(' ') : node.padding,
        borderRadius: radius(node.corners?.radii),
        overflow: 'hidden',
      };
      const parts = [];
      const visible = children.filter((child) => !child.hidden);
      const axis =
        !stack && visible.some((child) => child.size?.px == null) ? (row ? 'maxWidth' : 'maxHeight') : null;
      let previous;
      for (const child of children) {
        const shown = !child.hidden && (!stack || child.id === (node.active ?? visible[0]?.id));
        if (shown && previous) parts.push(boundary(node, previous, child));
        parts.push(
          render(
            child,
            !shown,
            stack ? corners : outside(corners, row, child === visible[0], child === visible.at(-1)),
            axis,
          ),
        );
        if (shown) previous = child;
      }
      return h(
        'div',
        { key: node.id, 'data-region': node.id, style },
        content?.tab
          ? panes(tab?.tab.root, content.pane ?? {}, content.pane?.corners?.radii ?? corners)
          : content?.mod
            ? panel(content)
            : parts,
      );
    }
    const ready = !id || api.getPluginViews(id).length > 0;
    return h(
      'div',
      {
        style: {
          display: 'flex',
          height: '100vh',
          flexDirection: 'column',
          background: colors.background,
          color: colors.foreground,
        },
      },
      preview
        ? h(preview.Controls)
        : h(
            'div',
            {
              style: {
                display: 'flex',
                alignItems: 'center',
                padding: '0 10px',
                height: 38,
                flexShrink: 0,
                WebkitAppRegion: 'drag',
                background: colors.chrome,
              },
            },
            h(
              'button',
              {
                className: 'plug-btn small',
                style: button,
                onClick: () => api.setSettings({ layout: 'default' }),
              },
              'Default layout',
            ),
            theme &&
              state.themeId !== theme &&
              h(
                'button',
                {
                  style: { ...button, marginLeft: 8 },
                  'data-import-theme': theme,
                  title: 'Set ' + theme + ' as your Plug theme',
                  onClick: () => api.setSettings({ theme }),
                },
                'Use imported theme',
              ),
          ),
      !ready &&
        h(
          'div',
          { style: { padding: 10 } },
          api.isPluginDisabled(id)
            ? h(
                'button',
                {
                  'data-enable-views': id,
                  style: {
                    background: colors.raised,
                    color: colors.foreground,
                    padding: 8,
                    border: '1px solid ' + colors.border,
                    cursor: 'pointer',
                  },
                  onClick: () => api.toggleMod('plugin', id),
                },
                'Enable imported views for ' + (initial.title || id),
              )
            : 'Waiting for ' + id + ' views. If unavailable, check Plugins from the default layout.',
        ),
      state.overlay === 'palette' && h(Palette, { colors }),
      space ? render(tree.root) : h('button', { onClick: () => api.spaceNew({}) }, 'New space'),
    );
  };
}
