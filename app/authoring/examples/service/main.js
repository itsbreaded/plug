// Offline dashboard. Replace the fixture with an authorized request (see common-patterns.md).
const services = new WeakMap();
const fixture = async account => ({ label: 'Sample data for ' + account });
const service = ctx => services.get(ctx.storage);

function Dashboard({ ctx }) {
  const { subscribe, snapshot, refresh } = service(ctx);
  const label = ctx.React.useSyncExternalStore(subscribe, snapshot);
  return ctx.React.createElement('section', { 'data-plug-backdrop': '', style: {
    background: 'var(--plug-panel-chrome, var(--plug-detached-chrome, var(--plug-chrome)))', padding: 8 } },
    ctx.React.createElement('div', { role: 'status' }, label),
    ctx.React.createElement('button', { onClick: () => refresh(ctx.signal) }, 'Refresh sample'));
}

async function checkCredential(ctx) {
  try {
    await ctx.secrets.set('fixture', 'synthetic');
    const ok = await ctx.secrets.get('fixture') === 'synthetic';
    await ctx.secrets.delete('fixture');
    ctx.notify(ok ? 'Credential round trip passed' : 'Check failed');
  } catch {
    if (!ctx.signal.aborted) ctx.notify('Credential provider unavailable');
  }
}

export default {
  settings: [
    { key: 'account', label: 'Sample account', type: 'string', default: 'demo' },
    { key: 'automatic', label: 'Refresh every minute', type: 'boolean', default: false },
  ],
  async activate(ctx) {
    const listeners = new Set();
    let generation = 0;
    const saved = await ctx.storage.get('latest');
    let label = saved?.account === ctx.getSetting('account') && typeof saved.label === 'string'
      ? saved.label : 'No sample yet';
    function show(text) {
      label = text;
      listeners.forEach(fn => fn());
      ctx.views.refreshItems();
    }
    services.set(ctx.storage, {
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      snapshot: () => label,
      invalidate() {
        generation++;
        show('No sample yet');
      },
      async refresh(signal) {
        const request = ++generation;
        const account = ctx.getSetting('account');
        const current = () => !ctx.signal.aborted && !signal.aborted && request === generation &&
          account === ctx.getSetting('account');
        try {
          const result = await fixture(account);
          if (!current() || typeof result.label !== 'string') return;
          if (label !== result.label) await ctx.storage.set({ account, label: result.label }, 'latest');
          if (current()) show(result.label);
        } catch {
          if (current()) show('Sample refresh failed');
        }
      },
    });
  },
  start(ctx) {
    const dashboard = service(ctx);
    ctx.onSettingsChange(keys => {
      if (keys.includes('account')) {
        dashboard.invalidate();
        if (ctx.getSetting('automatic')) return dashboard.refresh(ctx.signal);
      }
    });
    const timer = setInterval(() => {
      if (ctx.getSetting('automatic')) void service(ctx).refresh(ctx.signal);
    }, 60000);
    return () => clearInterval(timer);
  },
  commands: {
    refresh: { title: 'Refresh sample', run: ctx => service(ctx).refresh(ctx.signal) },
  },
  palette: [{ title: 'Refresh sample', command: 'refresh' }],
  panels: {
    'sidebar.extra': { render: ctx => ctx.React.createElement(Dashboard, { ctx }) },
    reports: {
      slot: 'workspace.right',
      items(ctx) {
        const label = service(ctx).snapshot();
        return label === 'No sample yet' ? [] : [{ id: 'latest', title: 'Sample report', detail: label }];
      },
      render: ctx => ctx.React.createElement(Dashboard, { ctx }),
    },
    'settings.plugin': {
      render: ctx => ctx.React.createElement('button', { onClick: () => checkCredential(ctx) }, 'Test synthetic credential'),
    },
  },
};
