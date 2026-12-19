// Compile only static contracts for offline discovery. Runtime bindings come from enabled plugins.
import { worktreeMethods } from './mods/files-git/worktrees/methods';

const text = { type: 'string' as const, minLength: 1 };

function localAction(description: string, properties: Record<string, typeof text>, effect: 'read' | 'local' = 'local') {
  return {
    description, owner: 'provider' as const, target: null, effect,
    params: { type: 'object' as const, properties,
      required: Object.keys(properties), additionalProperties: false },
    result: { type: 'object' as const },
  };
}

export const providerMethods = {
  ...worktreeMethods,
  'server.agent_manifests': localAction('List active harness detection manifests', {}, 'read'),
  'server.reload_agent_manifests': localAction('Reload harness detection manifests', {}),
  'release_notes.dismiss': localAction('Dismiss the current release notes for this version', { version: text }),
  'product_announcement.dismiss': localAction('Dismiss the current announcement by version and ID', { version: text, id: text }),
};
