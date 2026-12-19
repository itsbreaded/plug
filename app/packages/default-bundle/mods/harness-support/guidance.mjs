import { introduction } from './introduction.mjs';

const names = { mastracode: 'MastraCode', kilo: 'Kilo Code', qwen: 'Qwen Code', claude: 'Claude Code', codex: 'Codex', pi: 'Pi', omp: 'OMP', copilot: 'GitHub Copilot CLI', opencode: 'OpenCode', cursor: 'Cursor Agent', 'antigravity-cli': 'Antigravity CLI', gemini: 'Gemini CLI', kiro: 'Kiro CLI' };
const paths = {
  kilo: 'kilo.exe or kilo from npm',
  pi: 'pi from npm',
  qwen: 'qwen from npm',
  omp: 'omp.exe',
  claude: 'claude.exe',
  copilot: 'copilot.exe (standalone CLI)',
  opencode: 'opencode.exe',
};
const label = row => names[row.harness] ?? row.harness;

// The launchers are fixed for this activation. Resolve them before publishing either panel.
const reports = new WeakMap();
export async function prepareGuidance(ctx) {
  try {
    reports.set(ctx, await ctx.api.action('harness.startup.coverage'));
  } catch {
    reports.set(ctx, { failed: true });
  }
}

export function Guidance({ ctx, coverage, setup: Setup }) {
  const { html } = ctx;
  const status = reports.get(ctx);
  const world = ctx.api.useWorld();
  const rows = status.failed ? [] : coverage(null, status, world);
  const verified = rows.filter(row => row.recoveryTest);
  const reporting = rows.filter(row => row.liveReports > 0);
  const automatic = rows.filter(row => row.startup === 'direct_and_shell');
  const manual = rows.filter(row => row.startup === 'manual');
  return html`<div className="plug-settings-pad" style=${{ lineHeight: 1.5, overflowWrap: 'anywhere' }}>
    ${Setup && html`<${Setup} ctx=${ctx} />`}
    <div><strong>Startup guidance</strong>
      <div>Before your first message, Plug tells supported agents where they’re running and how to find commands. They can then check which pane they’re in, manage terminals and learn how to build mods.</div>
    </div>
    <details>
      <summary style=${{ cursor: 'pointer', color: 'var(--plug-accent)' }}>Preview the introduction</summary>
      <div style=${{ padding: '10px 12px', background: 'var(--plug-background)', marginTop: 6, borderRadius: 6, userSelect: 'text' }}>${introduction}</div>
    </details>
    <div><strong>Automatic guidance</strong>
      ${status.failed ? html`<div role="alert">Could not check coverage. Use the manual steps below.</div>`
        : automatic.length ? html`<div>Start a new conversation directly in Plug or type the command in a new PowerShell pane on this computer.</div>
          ${automatic.map(row => html`<div key=${row.harness}><b>${label(row)} ${row.versions.join(', ')}</b> · ${paths[row.harness]}</div>`)}
          <div className="plug-hint">These are tested Windows versions. Other versions, custom prompts and launchers that bypass Plug may need the steps below.</div>`
        : html`<div>Automatic guidance is unavailable in this build. Use the manual steps below.</div>`}
    </div>
    <div><strong>Manual guidance</strong>
      <div>${status.cliPackaged ? html`Ask the agent to run <code>${status.skillCommand ?? 'plug --skill'}</code>. You can also paste the introduction above into the conversation.`
        : 'Run plug --skill in the Windows portable build and share the output with your agent.'}</div>
      <div>Codex needs your approval before its optional startup hook can run.</div>
      ${manual.length ? html`<details><summary style=${{ cursor: 'pointer' }}>Agents without automatic guidance</summary>
        <div className="plug-hint">${manual.map(label).join(', ')}</div>
      </details>` : null}
    </div>
    <div><strong>Live reports on this computer</strong>
      <div>${!world.connected ? 'Disconnected' : reporting.length
        ? reporting.map(row => label(row) + ' (' + row.liveReports + ')').join(', ')
        : 'No supported agents are reporting.'}</div>
    </div>
    ${verified.length ? html`<div><strong>Recovery tested on Windows</strong>
      <div className="plug-hint">Results with herdr-core ${verified[0].recoveryTest.coreVersion}. Live reports cannot confirm whether a conversation will reopen.</div>
      ${verified.map(row => html`<div key=${row.harness}><b>${label(row)} ${row.recoveryTest.versions.join(', ')}</b>
        ${row.recoveryTest.outcome === 'conversation' ? ' restored the conversation.' : ' reopened the shell only.'}</div>`)}
    </div>` : null}
    <div className="plug-hint">For remote panes, run Plug commands locally and select the remote machine.</div>
  </div>`;
}
