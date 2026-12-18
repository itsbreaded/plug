export class WorktreeError extends Error {
  constructor(code) { super(code); this.code = code; }
}

export async function runGit(ctx, machine, repo, ...args) {
  ctx.signal.throwIfAborted();
  const argv = ['git', '-C', repo, ...args];
  const write = args[0] === 'worktree' && ['add', 'remove'].includes(args[1]);
  let result;
  try {
    result = machine
      ? await ctx.api.action('machine.exec', { machine, argv, write })
      : await ctx.host.run(argv[0], argv.slice(1));
  } catch {
    throw new WorktreeError(write ? 'worktree_outcome_unknown' : 'git_unavailable');
  }
  ctx.signal.throwIfAborted();
  if (result.timed_out || result.truncated || result.code == null) {
    throw new WorktreeError(write ? 'worktree_outcome_unknown' : 'git_output_unavailable');
  }
  if (result.code !== 0) {
    throw new WorktreeError(/not a git repository/i.test(result.stderr ?? '') ? 'not_repository' : 'git_failed');
  }
  return result.stdout;
}
