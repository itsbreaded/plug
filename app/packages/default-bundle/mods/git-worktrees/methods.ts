// Data only. Offline CLI help must never activate a plugin.
const str = { type: 'string', minLength: 1 } as const;
const machine = { anyOf: [str, { type: 'null' }] } as const;
const repo = { machine, repo: str };
const checkout = { ...repo, path: str };
const result = { type: 'object' } as const;

function operation(description: string, properties: Record<string, object>, required: string[], list = false) {
  return {
    description, owner: 'provider' as const, target: null,
    effect: list ? 'read' as const : 'shared' as const,
    params: { type: 'object' as const, properties, required, additionalProperties: false },
    result: list ? { type: 'array' as const, items: result } : result,
  };
}

export const worktreeMethods = {
  'worktree.list': operation('List Git worktrees for a repository', repo, ['repo'], true),
  'worktree.create': operation('Create a worktree in a repository', { ...checkout, branch: str, ref: str }, ['repo', 'path']),
  'worktree.open': operation('Open a worktree in a new Space', { ...checkout, name: str }, ['repo', 'path']),
  'worktree.remove': operation('Remove a clean inactive local worktree', checkout, ['repo', 'path']),
};
