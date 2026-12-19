import { forms } from './generated/bundled-ui.js';

// Delegate to the user's kit. It owns the hooks, shell loader and records.
const supported = id => ['codex', 'claude', 'shell:ps5', 'shell:ps7'].includes(id) ||
  /^hermes:[a-z0-9_.-]+$/i.test(id);
const flags = ['-NoProfile', '-NonInteractive'];

async function run(ctx, args) {
  ctx.signal.throwIfAborted();
  const result = await ctx.host.run('powershell.exe', [...flags, ...args], undefined, 120000);
  if (result.code !== 0) throw Error('Herdr installer failed. Check its configuration and refresh before retrying.');
  return result.stdout.trim();
}

export async function inspectKit(ctx, folder) {
  const source = folder || await run(ctx, ['-Command',
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8; Join-Path $env:USERPROFILE ".config/herdr-app/mods/multiagent-session-resume/kit"']);
  const manifest = await ctx.host.readTextIfExists(source + '/manifest.json');
  if (!manifest || JSON.parse(manifest).product !== 'HerdrSessionResume')
    throw Error('Choose the kit folder inside multiagent-session-resume.');
  const script = ['-File', source + '/install.ps1'];
  const status = JSON.parse(await run(ctx, [...script, '-StatusJson']));
  if (status.schema !== 1 || status.product !== 'HerdrSessionResume' || status.platform !== 'windows' ||
      !Array.isArray(status.harnesses) || !Array.isArray(status.runtime?.files))
    throw Error('Unsupported Herdr session kit.');
  const units = status.harnesses.filter(unit => supported(unit.id) && unit.state !== 'unavailable');
  return { source, script, units, runtime: status.runtime };
}

export function actions(unit, runtime, enabled) {
  if (!supported(unit.id) || !unit.target || unit.current !== true ||
      !['missing', 'partial', 'installed'].includes(unit.state)) return [];
  const options = [];
  if (enabled && !runtime.stale && !runtime.files.some(file => file.present && file.matchesSource !== true)) {
    if (unit.state === 'missing') options.push('Install');
    else if (unit.state === 'partial' || unit.stale || runtime.state !== 'installed') options.push('Repair');
  }
  if (unit.state !== 'missing') options.push('Remove');
  return options;
}

function enabledFor(ctx, id) {
  return id.startsWith('shell:') ? ['codex', 'claude', 'hermes'].some(key => ctx.getSetting(key, true)) : ctx.getSetting(id.split(':')[0], true);
}

export async function applyKit(ctx, kit, unit, action) {
  const fresh = await inspectKit(ctx, kit.source);
  const current = fresh.units.find(item => item.id === unit.id);
  if (!current || JSON.stringify([current, fresh.runtime]) !== JSON.stringify([unit, kit.runtime]) ||
      !actions(current, fresh.runtime, enabledFor(ctx, current.id)).includes(action))
    throw Error('The configuration changed. Refresh and review it again.');
  const remove = action === 'Remove';
  await run(ctx, [...fresh.script, '-Only', current.id, ...(remove ? ['-Uninstall'] : [])]);
  const updated = await inspectKit(ctx, kit.source);
  const result = updated.units.find(item => item.id === current.id);
  if (result?.state !== (remove ? 'missing' : 'installed') ||
      (!remove && (result.stale || !result.current || updated.runtime.state !== 'installed' || updated.runtime.stale)))
    throw Error('The change could not be verified. Refresh to check the shared installation.');
  return updated;
}

export function HerdrKit({ ctx }) {
  const { html, React } = ctx;
  const { Button } = forms(ctx.React);
  const [kit, setKit] = React.useState(null);
  const [review, setReview] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  async function perform(change, choose = false) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    setReview(null);
    try {
      const folder = choose ? await ctx.host.pickDirectory('herdr-session-kit') : kit?.source;
      if (choose && !folder) return;
      const next = change ? await applyKit(ctx, kit, change.unit, change.action) : await inspectKit(ctx, folder);
      setKit(next);
      if (change) setMessage('Verified. Changes apply to new shells and sessions.');
    } catch (error) {
      setKit(null);
      setMessage(error.message);
    } finally { setBusy(false); }
  }
  return html`<details data-recovery-kit="windows" style=${{marginTop:12, overflowWrap:'anywhere'}}>
    <summary style=${{cursor:'pointer', color:'var(--plug-accent)'}}>Experimental recovery</summary>
    <p>Use a trusted MultiAgent Session Resume kit for Codex, Claude Code or Hermes on Windows. Pi and OMP already use native recovery. These settings affect Herdr and Plug.
      Turning off hints above does not uninstall shared hooks.</p>
    <div className="plug-form-row">
      <${Button} variant="small" disabled=${busy} onClick=${() => perform(null)}>${kit ? 'Refresh' : 'Check Herdr kit'}<//>
      <${Button} variant="small" disabled=${busy} onClick=${() => perform(null, true)}>Choose kit folder<//>
    </div>
    ${(busy || message) && html`<p role="status">${busy ? 'Checking shared installation...' : message}</p>`}
    ${kit && html`<div>
      <p>${kit.source}<br/>Shared runtime - ${kit.runtime.state}${kit.runtime.stale ? ' (different version, update through Herdr)' : ''}</p>
      <p>Choose agent hooks and the profile for your PowerShell version. Review Codex hook trust in Codex.
        A saved ID may be stale after switching chats or exiting. Press Esc during the countdown to cancel.</p>
      ${kit.units.map(unit => html`<div data-recovery-unit=${unit.id} key=${unit.id} style=${{marginTop:12}}>
        <div className="plug-form-row"><strong>${unit.label}</strong> ${unit.state}
          ${actions(unit, kit.runtime, enabledFor(ctx, unit.id)).map(action => html`
            <${Button} key=${action} variant="small" disabled=${busy}
              onClick=${() => setReview({ unit, action })}>${action}<//>`)}
        </div>
        <div>${unit.detail}</div>
        ${review?.unit === unit && html`<div>
          <p>${review.action} shared hooks in ${unit.target}.</p>
          ${review.action !== 'Remove' ? html`<p>The installer also writes ${kit.runtime.files.map(file => file.path).join(' and ')}.</p>`
            : html`<p>Other clients lose this hook too. Saved records and runtime files remain.</p>`}
          <${Button} variant="small" onClick=${() => perform(review)}>Confirm ${review.action.toLowerCase()}<//>
          <${Button} variant="small" onClick=${() => setReview(null)}>Cancel<//>
        </div>`}
      </div>`)}
    </div>`}
  </details>`;
}
