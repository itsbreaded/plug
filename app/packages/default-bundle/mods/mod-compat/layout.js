// Shared by the generated Layout only. The editable tree follows this function.
export function layout(api, id, initial, theme) {
  const { React: R, TerminalPane } = api,
    h = R.createElement;
  return function ImportedLayout() {
    api.useKernelState();
    const colors = api.useTheme();
    api.useLayoutAppearance({ theme, fontSize: initial.font_size });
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
        h(
          'button',
          {
            className: 'plug-btn small',
            style: {
              WebkitAppRegion: 'no-drag',
              border: '1px solid ' + colors.border,
              background: colors.surface,
              color: colors.foreground,
              padding: '3px 8px',
              borderRadius: 4,
              cursor: 'pointer',
            },
            onClick: () => api.setSettings({ layout: 'default' }),
          },
          'Default layout',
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
      space ? render(tree.root) : h('button', { onClick: () => api.spaceNew({}) }, 'New space'),
    );
  };
}
