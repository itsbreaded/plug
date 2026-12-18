import { introduction } from './introduction.mjs';

const names = { claude: 'Claude Code', codex: 'Codex', pi: 'Pi', omp: 'OMP', copilot: 'GitHub Copilot CLI', opencode: 'OpenCode', cursor: 'Cursor Agent', 'antigravity-cli': 'Antigravity CLI', gemini: 'Gemini CLI', kiro: 'Kiro CLI' };
const paths = {
  pi: 'pi from npm',
  omp: 'omp.exe',
  claude: 'claude.exe',
  copilot: 'copilot.exe (standalone CLI)',
  opencode: 'opencode.exe',
};
const label = row => names[row.harness] ?? row.harness;

export function Guidance({ ctx, coverage }) {
  const { React, html } = ctx;
  const [status, setStatus] = React.useState(null);
  React.useEffect(() => {
    let current = true;
    ctx.api.action('harness.startup.coverage').then(
      value => { if (current) setStatus(value); },
      () => { if (current) setStatus({ failed: true }); },
    );
    return () => { current = false; };
  }, []);
  const rows = status && !status.failed ? coverage(null, status) : [];
  const automatic = rows.filter(row => row.startup === 'direct_and_shell');
  const manual = rows.filter(row => row.startup === 'manual');
  return html`<div className="plug-settings-pad" style=${{ lineHeight: 1.5, overflowWrap: 'anywhere' }}>
    <div><strong>Startup guidance</strong>
      <div>Before your first message, Plug tells supported agents where they’re running and how to find commands. They can then check which pane they’re in, manage terminals and learn how to build mods.</div>
    </div>
    <details>
      <summary style=${{ cursor: 'pointer', color: 'var(--plug-accent)' }}>Preview the introduction</summary>
      <div style=${{ padding: '10px 12px', background: 'var(--plug-background)', marginTop: 6, borderRadius: 6, userSelect: 'text' }}>${introduction}</div>
    </details>
    ${!status ? html`<div role="status">Checking startup coverage…</div>` : html`
      <div><strong>Automatic guidance</strong>
        ${status.failed ? html`<div role="alert">Could not check coverage. Use the manual steps below.</div>`
          : automatic.length ? html`<div>Start a new conversation directly in Plug or type the command in a new PowerShell pane on this computer.</div>
            ${automatic.map(row => html`<div key=${row.harness}><b>${label(row)} ${row.version}</b> · ${paths[row.harness]}</div>`)}
            <div className="plug-hint">These are tested Windows versions. Other versions, custom prompts and launchers that bypass Plug may need the steps below.</div>`
          : html`<div>Automatic guidance is unavailable in this build. Use the Windows portable build for supported agents.</div>`}
      </div>
      <div><strong>Manual guidance</strong>
        <div>${status.cliPackaged ? html`Ask the agent to run <code>plug --skill</code>. You can also paste the introduction above into the conversation.`
          : 'Run plug --skill in the Windows portable build and share the output with your agent.'}</div>
        <div>Codex requires approval for a startup hook. Plug leaves your hooks and instructions unchanged.</div>
        ${manual.length ? html`<details><summary style=${{ cursor: 'pointer' }}>Agents without automatic guidance</summary>
          <div className="plug-hint">${manual.map(label).join(', ')}</div>
        </details>` : null}
      </div>
      <div className="plug-hint">On resume, Plug leaves the saved conversation as it is. If the agent needs a reminder, use the manual steps. For remote panes, run Plug commands locally and select the remote machine.</div>
    `}
  </div>`;
}
