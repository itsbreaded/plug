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
    function panel(content, pane = active.pane?.id, address = active.address) {
      if (!content?.mod) return null;
      const placement = {
        spaceKey: space?.key,
        machine: active.machine,
        tabKey: tab?.tabKey,
        paneId: pane,
        address,
        tree,
        props: { pane, terminal: address, space: space?.key, folder: space?.space.folder, ...content.props },
      };
      if (preview) return preview.render(content.mod, placement);
      return api.renderPluginPanels(id, placement, { pluginId: id, contributionId: content.mod });
    }
    const color = (v) => colors[v] ?? v;
    const size = (node) => ({
      minWidth: 0,
      minHeight: 0,
      flex: node.size?.px != null ? '0 0 ' + node.size.px + 'px' : (node.size?.weight ?? 1) + ' 1 0',
    });
    function panes(node, style) {
      if (!node) return null;
      const box = {
        ...size(node),
        display: 'flex',
        flexDirection: node.type === 'row' ? 'row' : 'column',
        gap: style.gap,
      };
      if (node.type !== 'block')
        return h(
          'div',
          { key: node.id, style: box },
          node.children.map((n) => panes(n, style)),
        );
      const local = node.content.terminal;
      const address = active.machine ? active.machine + '/' + local : local;
      const focused = node.id === active.pane?.id,
        edge = focused ? style.focus : style.border;
      return h(
        'div',
        {
          key: node.id,
          'data-plug-pane-id': node.id,
          onPointerDown: () => api.focusPane(space.key, tab.tab.id, node.id, 'pointer'),
          style: {
            ...box,
            gap: 0,
            borderRadius: style.radius,
            border: edge ? edge.width + 'px solid ' + color(edge.color) : undefined,
            overflow: 'hidden',
          },
        },
        style.header &&
          h(
            'div',
            { style: { flex: '0 0 ' + style.header.height + 'px' } },
            panel(style.header.content, node.id, address),
          ),
        local &&
          h(
            'div',
            { style: { position: 'relative', flex: 1, minHeight: 0 } },
            h(TerminalPane, { address, active: focused }),
          ),
      );
    }
    function render(node, hidden = false) {
      const { content, children = [] } = node;
      const style = {
        ...size(node),
        display: hidden || node.hidden ? 'none' : 'flex',
        flexDirection: node.type === 'row' ? 'row' : 'column',
        background: color(node.background),
        gap: node.gap,
        padding: Array.isArray(node.padding) ? node.padding.map((n) => n + 'px').join(' ') : node.padding,
        borderRadius: node.corners?.radii?.[0],
        overflow: 'hidden',
      };
      return h(
        'div',
        { key: node.id, 'data-region': node.id, style },
        content?.tab
          ? panes(tab?.tab.root, content.pane ?? {})
          : content?.mod
            ? panel(content)
            : children.map((n) =>
                render(n, node.type === 'stack' && n.id !== (node.active ?? children[0]?.id)),
              ),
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
      h(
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
        preview
          ? h(preview.Controls, { button })
          : h(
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
