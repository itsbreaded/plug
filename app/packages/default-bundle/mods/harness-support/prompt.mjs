const codex = new Set(['codex', 'openai-codex']);
const copilot = new Set(['github-copilot', 'copilot', 'github-copilot-cli', 'copilot-cli']);

export function promptPolicy(harness, platform, terminal = {}) {
  const id = harness.trim().toLowerCase().replaceAll(/\s+/g, '-');
  const windowsCodex = platform === 'win32' && codex.has(id);
  return {
    focusGained: copilot.has(id),
    afterPaste: windowsCodex ? ['right'] : [],
    multilineKnownUnsafe: windowsCodex,
    submit: typeof terminal.submit === 'string' && terminal.submit.trim() ? terminal.submit.trim() : 'enter',
    delayMs: Number.isSafeInteger(terminal.pasteGapMs) ? Math.max(300, terminal.pasteGapMs) : 300,
    requiresQuietStartup: id === 'pi' || id === 'omp',
  };
}

export function promptAdmission(agent, expectedSession) {
  if (!agent?.fresh) return 'agent_report_unavailable';
  if (agent.sessionId && agent.sessionId !== expectedSession) return 'target_gone';
  if (agent.state === 'blocked') return 'blocked';
  if (!['idle', 'done'].includes(agent.state)) return 'agent_not_ready';
  return agent.sessionId ? null : 'session_identity_unavailable';
}

export function submissionSteps(policy, text, bracketedPaste, { multilineVerified = false } = {}) {
  if (/[\r\n]/u.test(text) && (policy.multilineKnownUnsafe || !multilineVerified)) {
    throw new TypeError('Multiline prompt preservation is unverified for this harness and transport');
  }
  return diagnosticSubmissionSteps(policy, text, bracketedPaste);
}

// Only isolated input fixtures use this to reproduce damage without asserting acceptance.
export function diagnosticSubmissionSteps(policy, text, bracketedPaste) {
  if (!text || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(text)) {
    throw new TypeError('Prompt contains a terminal control byte');
  }
  if (!bracketedPaste && /[\r\n]/u.test(text)) {
    throw new TypeError('Multiline prompt requires verified bracketed paste');
  }
  return [
    ...(policy.focusGained ? [{ type: 'focus', state: 'gained' }] : []),
    { type: 'paste', text, bracketedPaste },
    ...policy.afterPaste.map((key) => ({ type: 'key', key })),
    { type: 'pause', ms: policy.delayMs },
    { type: 'guard', phase: 'before_submit' },
    { type: 'key', key: policy.submit },
  ];
}
