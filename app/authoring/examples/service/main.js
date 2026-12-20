import { forms, formCss } from './ui/forms.js';
import { createPanelWindow } from './ui/panel-window.js';

const report = createPanelWindow({ title:'Sample report', placementKey:'latest', width:600, height:480 });
const style = '@scope ([data-sample-service]) {' + formCss + ' :scope { padding:8px; overflow-wrap:anywhere; } }';
// Offline dashboard. Replace the fixture with an authorized request (see common-patterns.md).
const services = new WeakMap();
const fixture = async (account, signal) => {
  signal.throwIfAborted();
  return { label: 'Sample data for ' + account };
};
const service = ctx => services.get(ctx.storage);

function Dashboard({ ctx }) {
  const { subscribe, snapshot, refresh } = service(ctx);
  const label = ctx.React.useSyncExternalStore(subscribe, snapshot);
  const { Button } = forms(ctx.React);
  const h = ctx.React.createElement;
  return h('section', { 'data-sample-service':'' },
    h('style', null, style),
    h('div', { role:'status' }, label),
    h(Button, { onClick:() => refresh(ctx.signal) }, 'Refresh sample'));
}

function Report({ ctx, dock }) {
  return report.useWindow(ctx, dock).frame(ctx.React.createElement(Dashboard, { ctx }));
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
    await report.activate(ctx);
    const saved = await ctx.storage.get('latest').catch(error => ctx.log('Cannot load report: ' + error));
    if (ctx.signal.aborted) return;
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
          const result = await fixture(account, signal);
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
    let timer, automatic;
    function stop() {
      clearTimeout(timer);
      automatic?.abort();
    }
    function schedule(delay) {
      stop();
      if (!ctx.getSetting('automatic') || ctx.signal.aborted) return;
      automatic = new AbortController();
      const { signal } = automatic;
      timer = setTimeout(async () => {
        await dashboard.refresh(signal);
        if (!signal.aborted) schedule(60000);
      }, delay);
    }
    const unsubscribe = ctx.onSettingsChange(keys => {
      const changed = keys.includes('account');
      if (changed) dashboard.invalidate();
      if (changed || keys.includes('automatic')) schedule(changed ? 300 : 0);
    });
    schedule(0);
    return () => { unsubscribe(); stop(); };
  },
  commands: {
    refresh: { title: 'Refresh sample', run: ctx => service(ctx).refresh(ctx.signal) },
  },
  palette: [{ title: 'Refresh sample', command: 'refresh' }],
  panels: {
    'sidebar.extra': { render: ctx => ctx.React.createElement(Dashboard, { ctx }) },
    reports: {
      slot: 'workspace.right', keepMounted:true, unframed:true, restoreOnStartup:report.restoreOnStartup,
      items(ctx) {
        const label = service(ctx).snapshot();
        return label === 'No sample yet' ? [] : [{ id: 'latest', title: 'Sample report', detail: label }];
      },
      render: (ctx, placement) => ctx.React.createElement(Report, { ctx, dock:placement.dock }),
    },
    'settings.plugin': {
      render(ctx) {
        const h = ctx.React.createElement;
        return h('div', { 'data-sample-service':'' }, h('style', null, style),
          h(forms(ctx.React).Button, { onClick:() => checkCredential(ctx) }, 'Test synthetic credential'));
      },
    },
  },
};
