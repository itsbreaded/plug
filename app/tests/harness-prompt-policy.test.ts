import { describe, expect, it } from 'vitest';
import { promptAdmission, promptPolicy, submissionSteps } from '../packages/default-bundle/mods/harness-support/prompt.mjs';

describe('guarded harness prompt policies', () => {
  it('keeps the configured submit key and rechecks immediately before it', () => {
    const policy = promptPolicy('Pi', 'win32', { submit: 'alt+enter', pasteGapMs: 450 });
    const steps = submissionSteps(policy, 'first\nsecond', true, { multilineVerified: true });
    expect(steps.slice(-3)).toEqual([
      { type: 'pause', ms: 450 }, { type: 'guard', phase: 'before_submit' }, { type: 'key', key: 'alt+enter' },
    ]);
    expect(steps).not.toContainEqual({ type: 'key', key: 'enter' });
    expect(() => submissionSteps(policy, 'first\nsecond', false, { multilineVerified: true })).toThrow('verified bracketed paste');
    expect(() => submissionSteps(policy, 'first\nsecond', true)).toThrow('preservation is unverified');
  });

  it('blocks native Windows Codex multiline but keeps its single-line boundary', () => {
    const policy = promptPolicy('Codex', 'win32');
    expect(() => submissionSteps(policy, 'first\nsecond', true, { multilineVerified: true })).toThrow('preservation is unverified');
    expect(submissionSteps(policy, 'first', true)).toEqual([
      { type: 'paste', text: 'first', bracketedPaste: true }, { type: 'key', key: 'right' },
      { type: 'pause', ms: 300 }, { type: 'guard', phase: 'before_submit' }, { type: 'key', key: 'enter' },
    ]);
  });

  it('does not apply a Windows Codex key to a target on an unknown remote platform', () => {
    expect(promptPolicy('Codex', 'win32').afterPaste).toEqual(['right']);
    expect(promptPolicy('Codex', 'unknown').afterPaste).toEqual([]);
    expect(promptPolicy('GitHub Copilot', 'unknown').focusGained).toBe(true);
  });

  it('refuses a new session or dialog at the submit check, and refuses an already-working recipient', () => {
    const ready = { fresh: true, state: 'idle', sessionId: 'known' };
    expect(promptAdmission(ready, 'known')).toBeNull();
    expect(promptAdmission({ ...ready, sessionId: 'replacement' }, 'known')).toBe('target_gone');
    expect(promptAdmission({ ...ready, sessionId: null }, 'known')).toBe('session_identity_unavailable');
    expect(promptAdmission({ ...ready, state: 'blocked' }, 'known')).toBe('blocked');
    expect(promptAdmission({ ...ready, state: 'working' }, 'known')).toBe('agent_not_ready');
  });
});
