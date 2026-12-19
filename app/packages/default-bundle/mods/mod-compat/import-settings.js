import { previewLayout } from './preview.js';
import { catalog, install } from './publish.js';
import { plan } from './importer.js';

export function ImportSettings({ ctx, directories }) {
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
  function browse(directory) {
    return run(async () => {
      const dir = directory ?? (await ctx.host.pickDirectory('herdr-source'));
      if (!dir) return;
      const result = await catalog(ctx.host, dir);
      setSource(result);
      select('');
      if (!result.plugin.length && !result.theme.length && !result.layout.length)
        report('No mods, layouts or themes found.');
    });
  }
  function migrate(preview = false) {
    return run(async () => {
      const [kind, name] = choice.split('/');
      const result = await plan(ctx.host, source, kind, name);
      async function save() {
        const token = crypto.randomUUID();
        await ctx.setSetting('importToken', token);
        await install(ctx.host, { ...result, userHome: ctx.api.userHome(), token });
      }
      if (preview) return previewLayout(ctx, name, result, save);
      await save();
      report(
        'Created ' +
          (result.title ?? result.id) +
          ' in your Plug profile. ' +
          (kind === 'plugin' ? 'Enable ' + result.title + ' in Plugins. ' : '') +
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
 <div className="plug-form-row"><strong style=${{ flex: 1 }}>Preview or import</strong>
 <button className="plug-btn small" disabled=${busy} onClick=${() => browse()}>Choose Herdr folder</button></div>
 ${
   !!directories.length &&
   html`<select className="plug-select" data-herdr-directory="" aria-label="Listed mod directories" value="" style=${{ width: '100%', minWidth: 0 }} disabled=${busy} onChange=${(e) => browse(e.target.value)}>
 <option value="" disabled>Use a listed mod directory…</option>
 ${directories.map(({ directory }) => html`<option key=${directory} value=${directory}>${directory}</option>`)}
 </select>`
 }
 <div className="plug-hint">Choose a trusted Herdr profile or mods folder. Preview runs trusted code directly, including its commands. Import creates an editable copy and keeps existing files.</div>
 ${
   source &&
   html`<div className="plug-hint">${source.mods}</div>
 <div className="plug-form-row"><select className="plug-select" data-herdr-item="" aria-label="Herdr item" value=${choice} style=${{ minWidth: 0, flex: '1 1 165px' }} disabled=${busy} onChange=${(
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
 </select>
 ${choice.startsWith('layout/') && html`<button className="plug-btn small" data-preview="" disabled=${busy} onClick=${() => migrate(true)}>Preview layout</button>`}
 <button className="plug-btn small primary" disabled=${busy || !choice} onClick=${() => migrate()}>Import to Plug</button></div>
 <div className="plug-hint">Preview leaves your layout selection unchanged. Imports go to your active Plug profile.</div>`
 }
 ${(busy || message) && html`<div role="status">${busy ? 'Working…' : message}</div>`}
 </section>`;
}
