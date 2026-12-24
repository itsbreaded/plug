import { forms } from './generated/bundled-ui.js';

export function actions(unit, enabled) {
  if (!unit.revision || !unit.target) return [];
  if (unit.removeOnly) enabled = false;
  if (unit.state === 'missing') return enabled ? ['Install'] : [];
  if (unit.state === 'installed') return ['Remove'];
  return unit.state === 'partial' ? (enabled ? ['Repair','Remove'] : ['Remove']) : [];
}

async function run(ctx, ...args) {
  ctx.signal.throwIfAborted();
  const result = await ctx.host.run('@plug/cli', ['recovery', ...args], undefined, 60000);
  if (result.code !== 0) throw Error('Could not verify the configuration. Refresh and check the target file.');
  return result.stdout;
}

export async function discover(ctx) {
  return JSON.parse(await run(ctx, 'agents'));
}

function enabledFor(ctx, id) {
  return id.startsWith('shell:') ? ['codex','claude','hermes'].some(key => ctx.getSetting(key, true))
    : ctx.getSetting(id.split(':')[0], true);
}

export async function update(ctx, change) {
  if (change) {
    const { unit, action } = change;
    if (!actions(unit, enabledFor(ctx, unit.id)).includes(action)) throw Error('Refresh before changing this integration.');
    await run(ctx, action.toLowerCase(), unit.id, unit.revision);
  }
  return JSON.parse(await run(ctx, 'status'));
}

export function Integrations({ ctx, onAgents }) {
  const { html, React } = ctx;
  const { Button } = forms(React);
  const [status, setStatus] = React.useState(null);
  const [review, setReview] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  React.useEffect(() => {
    let active = true;
    setBusy(true);
    run(ctx, 'status', '--passive').then(JSON.parse).then(next => {
      if (!active) return;
      setStatus(next);
      onAgents(next.agents);
    }).catch(async error => {
      if (!active) return;
      setMessage(error.message);
      const agents = await discover(ctx).catch(() => false);
      if (active) onAgents(agents);
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);
  async function perform(change) {
    if (busy) return;
    setBusy(true);
    if (change) {
      setMessage('');
      setReview(null);
    }
    try {
      const next = await update(ctx, change);
      setStatus(next);
      onAgents(next.agents);
      if (change) setMessage('Verified. Changes apply to new shells and sessions.');
      else {
        if (!status) setMessage('');
        if (review) {
          const unit = next.units.find(item => item.id === review.unit.id && item.revision === review.unit.revision);
          setReview(unit && actions(unit, enabledFor(ctx, unit.id)).includes(review.action) ? { ...review, unit } : null);
        }
      }
    } catch (error) {
      setStatus(null);
      setReview(null);
      setMessage(error.message);
    } finally { setBusy(false); }
  }
  const labels = { installed:'Installed', missing:'Not installed', partial:'Needs repair', conflict:'Conflict', unreadable:'Unreadable' };
  return html`<section data-recovery-kit="windows" className="plug-settings-pad" style=${{gap:6}}>
    <div className="recovery-header">
      <h3 className="recovery-heading">Automatic resume <span className="plug-hint">Experimental</span></h3>
      <${Button} variant="small" pending=${busy} aria-label=${busy ? 'Checking integrations' : 'Refresh'} onClick=${() => perform(null)}>Refresh<//>
    </div>
    ${status?.units.some(unit => unit.state === 'missing' && !unit.removeOnly) && html`<div className="plug-hint">Install an agent hook and the profile for your PowerShell version.</div>`}
    ${message && html`<div role="status" className="plug-hint">${message}</div>`}
    ${status?.deferHermes && html`<div className="plug-hint">Refresh to check Hermes profiles.</div>`}
    ${status?.units.length === 0 && html`<div className="plug-hint">No supported agents or Plug hooks found.</div>`}
    <div className="recovery-units">
    ${status?.units.map(unit => html`<div data-recovery-unit=${unit.id} key=${unit.id}>
      <div className="recovery-line">
        <span>${unit.label}</span>
        <span className="recovery-state" data-installed=${unit.state === 'installed' && !unit.removeOnly ? '' : undefined}>
          ${unit.removeOnly ? 'Leftover hook' : labels[unit.state]}
        </span>
        <div className="plug-settings-actions">
        ${actions(unit, enabledFor(ctx, unit.id)).map(action => html`
          <${Button} key=${action} variant=${action === 'Remove' ? 'small' : 'small primary'} disabled=${busy} aria-label=${action + ' ' + unit.label}
            onClick=${() => setReview({ unit, action })}>${action}<//>`)}
        </div>
      </div>
      ${!unit.removeOnly && unit.state === 'missing' && !enabledFor(ctx, unit.id) && html`<div className="plug-hint">Enable recovery hints below to install.</div>`}
      ${unit.state === 'conflict' && html`<p>Another recovery hook is present. Remove it with its installer first.</p>`}
      ${unit.state === 'unreadable' && html`<p>Check the file format and permissions for ${unit.target}.</p>`}
      ${review?.unit === unit && html`<div className="recovery-review plug-hint">
        <div>${review.action} for this Windows account in ${unit.target}. Plug backs up existing files alongside the original.</div>
        ${review.action === 'Remove' ? 'Saved conversation IDs remain on disk.' : html`
          <div>Runs ${status.cli} recovery even when Plug is closed. Remove before uninstalling Plug.</div>
          <div>Plug saves each kept terminal’s conversation ID and folder. Use only one recovery tool.</div>
          ${unit.id === 'codex' && html`<div>Trust both hooks in Codex. Use <code>--no-daemon</code> if a custom alias or function overrides the profile.</div>`}`}
        <div className="plug-settings-actions">
          <${Button} variant="small" disabled=${busy} onClick=${() => setReview(null)}>Cancel<//>
          <${Button} variant="small" disabled=${busy} onClick=${() => perform(review)}>Confirm ${review.action.toLowerCase()}<//>
        </div>
      </div>`}
    </div>`)}
    </div>
    ${status?.units.some(unit => unit.state === 'installed') && html`<div className="plug-hint">Switching chats can leave an older session saved. Press Esc during the countdown to cancel.</div>`}
  </section>`;
}
