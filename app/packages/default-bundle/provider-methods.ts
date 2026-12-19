// Compile only static contracts for offline discovery. Runtime bindings come from enabled plugins.
import { worktreeMethods } from './mods/git-worktrees/methods';

function integration(description: string) {
  return {
    description, owner: 'provider' as const, target: null, effect: 'local' as const,
    params: { type: 'object' as const, properties: { target: { type: 'string' as const, minLength: 1 } },
      required: ['target'], additionalProperties: false },
    result: { type: 'object' as const },
  };
}

export const providerMethods = {
  ...worktreeMethods,
  'integration.install': integration('Add a local startup hook for Codex review'),
  'integration.uninstall': integration('Remove the unchanged Plug startup hook for Codex'),
};
