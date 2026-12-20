import { label } from './starter/label.js';

export const title = 'Starter';
export const pluginSlots = ['sidebar.extra', 'workspace.bottom', 'workspace.right'];
export const css = '.starter { display:flex; flex:1; flex-direction:column; min-width:0 } .starter nav { padding:8px; background:var(--plug-surface) } .starter main { display:flex; flex:1; min-height:0 } .starter aside { width:30%; overflow:auto }';

export default function createLayout(api) {
  const { React, h, TerminalPane } = api;
  return function Starter() {
    api.useKernelState();
    const { address } = api.getActiveContext();
    const [icon, setIcon] = React.useState();
    const [panel, setPanel] = React.useState();
    const container = React.useRef(null);
    const tools = api.getPluginViews('workspace.right');
    const same = view => panel && view.pluginId === panel.view.pluginId &&
      view.contributionId === panel.view.contributionId && view.itemId === panel.view.itemId;
    const current = tools.find(same);
    function open(view, placement) {
      setPanel({ view, placement, paneId: same(view) ? panel.paneId : crypto.randomUUID() });
    }
    const close = () => setPanel(undefined);
    React.useLayoutEffect(() => {
      if (panel && !current) close();
      Starter.workspacePane = {
        current: current && container.current ? { ...panel, element: container.current } : undefined,
        open, close,
      };
      return () => { delete Starter.workspacePane; };
    });
    React.useEffect(() => {
      const controller = new AbortController();
      api.assetUrl(new URL('./starter/badge.svg', import.meta.url), controller.signal)
        .then(url => { if (!controller.signal.aborted) setIcon(url); })
        .catch(() => {});
      return () => controller.abort();
    }, []);
    return h('div', { className: 'starter' },
      h('nav', null, icon && h('img', { src: icon, alt: '', width: 16 }), label,
        h('button', { onClick: () => api.setSettings({ layout: 'default' }) }, 'Default'),
        tools.map(view => h('button', { key: JSON.stringify([view.pluginId, view.contributionId, view.itemId]),
          onClick: () => open(view, 'right') }, view.title))),
      h('main', null,
        h('aside', null, api.renderPluginPanels('sidebar.extra', { placementId: 'starter-sidebar' })),
        address ? h(TerminalPane, { address, active: true }) : 'No selected terminal',
        current && h('aside', { ref: container, tabIndex: -1, style: { width: panel.placement === 'zoomed' ? '80%' : '30%' } },
          h('button', { onClick: close }, 'Close'),
          api.renderPluginPanels('workspace.right', { placementId: panel.paneId }, current))),
      api.renderPluginPanels('workspace.bottom', { placementId: 'starter-bottom', address: address ?? undefined }));
  };
}
