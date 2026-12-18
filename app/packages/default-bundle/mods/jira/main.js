import { request, siteUrl, statuses } from './status.js';

const suites = new WeakMap();

function createSuite(ctx) {
  let rows = new Map(), stop;
  const listeners = new Set();
  function publish(next) {
    rows = next;
    for (const listener of listeners) listener();
  }
  const suite = {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    row(id) { return rows.get(id); },
    restart() {
      stop?.();
      publish(new Map());
      const connection = ctx.getSetting('connection');
      if (!connection || !ctx.getSetting('statuses', true)) return;
      stop = statuses(ctx, {
        ...connection,
        prefixes: ctx.getSetting('prefixes', ''),
        minutes: ctx.getSetting('minutes', 15),
      }, publish);
    },
    close() { stop?.(); listeners.clear(); },
  };
  return suite;
}

function settings(ctx) {
  const { html, React } = ctx;
  const [message, setMessage] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const connection = ctx.getSetting('connection');
  const enabled = ctx.getSetting('statuses', true);
  const suite = suites.get(ctx);
  const secret = c => c.site + '/' + c.email;
  const key = connection && secret(connection);
  const [savedKey, setSavedKey] = React.useState(null);
  React.useEffect(() => {
    let active = true;
    if (key) ctx.secrets.has(key).then(found => {
      if (active) setSavedKey(found ? key : null);
    }).catch(() => {
      if (active) setMessage('Could not read credential storage.');
    });
    return () => { active = false; };
  }, [ctx, key]);
  const hasToken = key && savedKey === key;

  async function update(action) {
    setBusy(true);
    setMessage('');
    try { await action(); }
    catch { setMessage('Could not save changes. Check your connection and credential storage.'); }
    finally { setBusy(false); }
  }

  function save(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    let site;
    try { site = siteUrl(data.get('site')); }
    catch { setMessage('Enter the HTTPS address of your Jira site without a page path.'); return; }
    const next = { site, email: data.get('email').trim() };
    const token = data.get('token').trim();
    return update(async () => {
      if (!token && (key !== secret(next) || !await ctx.secrets.has(key))) {
        setMessage('Enter an API token for this site and email.');
        return;
      }
      const result = await request(ctx, next, 'myself', token);
      if (result.status !== 200) {
        setMessage('Jira returned ' + result.status + '. Check your site, email and API token.');
        return;
      }
      if (token) await ctx.secrets.set(secret(next), token);
      setSavedKey(secret(next));
      await ctx.setSetting('connection', next);
      suite.restart();
      form.elements.token.value = '';
      if (connection && secret(connection) !== secret(next)) await ctx.secrets.delete(secret(connection));
      setMessage('Connected to ' + new URL(site).host);
    });
  }

  const field = { display: 'grid', gap: 5, minWidth: 0 };
  return html`<div data-jira-settings="" style=${{ display: 'grid', gap: 14, padding: 14, fontSize: 12 }}>
    <form onSubmit=${save} style=${{ display: 'grid', gap: 10 }}>
      <strong>Jira Cloud connection</strong>
      <label style=${field}>Site URL
        <input className="plug-input" name="site" type="url" required placeholder="https://example.atlassian.net"
          defaultValue=${connection?.site || ''} />
      </label>
      <div style=${{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(min(185px, 100%), 1fr))' }}>
        <label style=${field}>Email
          <input className="plug-input" type="email" required name="email" defaultValue=${connection?.email || ''} />
        </label>
        <label style=${field}>API token
          <input className="plug-input" name="token" type="password" autoComplete="new-password"
            placeholder=${hasToken ? 'Blank keeps saved token' : 'Enter your Jira API token'} />
        </label>
      </div>
      <div style=${{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="plug-btn primary" disabled=${busy} type="submit">${busy ? 'Saving...' : 'Test and save'}</button>
        ${connection && html`<button className="plug-btn" type="button" disabled=${busy} onClick=${event => {
          const form = event.currentTarget.form;
          update(async () => {
            await ctx.setSetting('connection', null);
            suite.restart();
            await ctx.secrets.delete(secret(connection));
            setSavedKey(null);
            for (const name of ['site', 'email', 'token']) form.elements[name].value = '';
            setMessage('Disconnected.');
          });
        }}>Disconnect</button>`}
      </div>
      ${message && html`<div role="status">${message}</div>`}
    </form>
    <section style=${{ display: 'grid', gap: 10, paddingTop: 4 }}>
      <label className="plug-form-row">
        <input type="checkbox" checked=${enabled} disabled=${busy} onChange=${event => {
          const checked = event.target.checked;
          update(async () => { await ctx.setSetting('statuses', checked); suite.restart(); });
        }} />
        <strong>Ticket statuses</strong>
      </label>
      <div className="plug-hint">${ctx.views.slots().includes('space.inline')
        ? 'Show a badge for the first ticket found in the Space name or Tab names.'
        : 'Your current Layout does not display Space badges.'}</div>
      <div style=${{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(min(160px, 100%), 1fr))' }}>
        <label style=${field}>Project prefixes
          <input className="plug-input" disabled=${busy || !enabled} placeholder="All projects or APP-, OPS-"
            defaultValue=${ctx.getSetting('prefixes', '')} onBlur=${event => {
              const value = event.target.value.trim();
              if (value !== ctx.getSetting('prefixes', '')) update(async () => {
                await ctx.setSetting('prefixes', value); suite.restart();
              });
            }} />
        </label>
        <label style=${field}>Refresh statuses every
          <select className="plug-select" disabled=${busy || !enabled} value=${ctx.getSetting('minutes', 15)}
            onChange=${event => {
              const value = Number(event.target.value);
              update(async () => { await ctx.setSetting('minutes', value); suite.restart(); });
            }}>
            ${[5, 15, 30, 60].map(n => html`<option key=${n} value=${n}>${n} minutes</option>`)}
          </select>
        </label>
      </div>
    </section>
  </div>`;
}

export default {
  activate(ctx) {
    const suite = createSuite(ctx);
    suites.set(ctx, suite);
    return () => suite.close();
  },
  start(ctx) { suites.get(ctx).restart(); },
  panels: {
    'settings.plugin': { render: settings },
    'space.inline': {
      render(ctx, { spaceKey, badge }) {
        const suite = suites.get(ctx);
        const ticket = ctx.React.useSyncExternalStore(suite.subscribe, () => suite.row(spaceKey));
        if (!ticket || !badge) return null;
        return badge({
          label: ticket.label,
          tone: ticket.tone,
          tooltip: ticket.key + ': ' + (ticket.summary || ticket.label),
          onClick: () => ctx.host.openExternal(ticket.link).catch(() => {
            if (!ctx.signal.aborted) ctx.notify('Could not open ' + ticket.key);
          }),
        });
      },
    },
  },
};
