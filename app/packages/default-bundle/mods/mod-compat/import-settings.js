import { catalog, install } from './publish.js';
import { plan } from './importer.js';

export function ImportSettings({ ctx }) {
  const { React: R, html } = ctx;
  const [source, setSource] = R.useState(null),
    [choice, select] = R.useState(''),
    [busy, setBusy] = R.useState(false),
    [message, report] = R.useState('');
  async function run(fn) {
    setBusy(true);
    report('');
    try {
      await fn();
    } catch (e) {
      report(e.message);
    } finally {
      setBusy(false);
    }
  }
  function browse() {
    return run(async () => {
      const dir = await ctx.host.pickDirectory();
      if (!dir) return;
      const result = await catalog(ctx.host, dir);
      setSource(result);
      select('');
      if (!result.plugin.length && !result.theme.length && !result.layout.length)
        report('No mods, layouts or themes found.');
    });
  }
  function migrate() {
    return run(async () => {
      const [kind, name] = choice.split('/');
      const result = await plan(ctx.host, source, kind, name);
      const token = crypto.randomUUID();
      await ctx.setSetting('importToken', token);
      await install(ctx.host, { ...result, userHome: ctx.api.userHome(), token });
      report(
        'Created ' +
          result.id +
          ' in your Plug profile. ' +
          (kind === 'plugin' ? 'Enable ' + result.id + ' in Plugins. ' : '') +
          (kind === 'layout'
            ? 'Select it in Layouts. ' +
              (result.packages.length
                ? 'Enable the ' + result.packages.length + ' imported views there. '
                : '')
            : kind === 'theme'
              ? 'Select it in Themes. '
              : '') +
          result.notes.join(' '),
      );
    });
  }
  return html`<section data-import="" style=${{ display: 'grid', gap: 7, overflowWrap: 'anywhere', borderBottom: '1px solid var(--plug-border)', paddingBottom: 12 }}>
 <div className="plug-form-row"><strong style=${{ flex: 1 }}>Import editable copies</strong>
 <button className="plug-btn small" disabled=${busy} onClick=${browse}>Choose Herdr folder</button></div>
 <div className="plug-hint">Choose a trusted Herdr profile or mods folder. Imports run independently and can execute commands when enabled. Existing files are kept.</div>
 ${
   source &&
   html`<div className="plug-hint">${source.mods}</div>
 <div className="plug-form-row"><select aria-label="Import item" value=${choice} style=${{ minWidth: 0, flex: '1 1 165px' }} disabled=${busy} onChange=${(
   e,
 ) => {
   select(e.target.value);
   report('');
 }}>
 <option value="">Choose an item</option>
 ${[
   ['layout', 'Layouts with dependencies'],
   ['plugin', 'Individual plugins'],
   ['theme', 'Themes'],
 ].map(
   ([kind, label]) =>
     html`<optgroup key=${kind} label=${label}>${source[kind].map((name) => html`<option key=${name} value=${kind + '/' + name}>${name}</option>`)}</optgroup>`,
 )}
 </select><button className="plug-btn small primary" disabled=${busy || !choice} onClick=${migrate}>Import to Plug</button></div>
 <div className="plug-hint">Only your active Plug profile receives these files.</div>`
 }
 ${(busy || message) && html`<div role="status">${busy ? 'Working…' : message}</div>`}
 </section>`;
}
