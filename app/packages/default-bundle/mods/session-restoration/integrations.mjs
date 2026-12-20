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
  async function perform(change) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    setReview(null);
    try {
      const next = await update(ctx, change);
      setStatus(next);
      onAgents(next.agents);
      if (change) setMessage('Verified. Changes apply to new shells and sessions.');
    } catch (error) {
      setStatus(null);
      setMessage(error.message);
    } finally { setBusy(false); }
  }
  return html`<details data-recovery-kit="windows" style=${{marginTop:12, overflowWrap:'anywhere'}}>
    <summary style=${{cursor:'pointer', color:'var(--plug-accent)'}}>Experimental automatic resume · Windows</summary>
    <p>Install an agent hook and the profile for your PowerShell version, then open a new shell.
      Approve the hook in Codex. The profile adds <code>--no-daemon</code> to keep Codex panes separate unless you have a custom alias or function.</p>
    <p>The bundled Plug CLI saves a conversation ID and working directory for each kept terminal.
      Switching chats or exiting can leave a stale ID. Press Esc during the three-second countdown to cancel.</p>
    <p>Hooks affect this Windows account and run independently of the desktop. Remove them here before uninstalling Plug.
      Avoid running two recovery tools together.</p>
    <${Button} variant="small" disabled=${busy} onClick=${() => perform(null)}>${status ? 'Refresh' : 'Check integrations'}<//>
    ${(busy || message) && html`<p role="status">${busy ? 'Checking integrations…' : message}</p>`}
    ${status?.units.length === 0 && html`<p>No supported agents or Plug hooks found.</p>`}
    ${status?.units.map(unit => html`<div data-recovery-unit=${unit.id} key=${unit.id} style=${{marginTop:12}}>
      <div className="plug-form-row"><strong>${unit.label}</strong> ${unit.removeOnly ? 'Leftover hook' : unit.state === 'missing' ? 'Integration not installed' : unit.state}
        ${actions(unit, enabledFor(ctx, unit.id)).map(action => html`
          <${Button} key=${action} variant="small" disabled=${busy}
            onClick=${() => setReview({ unit, action })}>${action}<//>`)}
      </div>
      ${unit.state === 'conflict' && html`<p>Another recovery hook is present. Remove it with its installer first.</p>`}
      ${unit.state === 'unreadable' && html`<p>Check the file format and permissions for ${unit.target}.</p>`}
      ${review?.unit === unit && html`<div>
        <p>${review.action} Plug integration in ${unit.target}. Existing files are backed up alongside the original.</p>
        <p>${review.action === 'Remove' ? 'Saved conversation IDs remain on disk.' : 'Runs ' + status.cli + ' recovery'}</p>
        <${Button} variant="small" onClick=${() => perform(review)}>Confirm ${review.action.toLowerCase()}<//>
        <${Button} variant="small" onClick=${() => setReview(null)}>Cancel<//>
      </div>`}
    </div>`)}
  </details>`;
}
