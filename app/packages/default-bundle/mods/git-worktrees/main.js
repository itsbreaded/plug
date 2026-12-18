import { checkout, provideMenu, worktreesSetting } from './menu.js';
import { hasActiveWorktreeFolder, isWindowsPath, normalizeWorktreePath, worktreePathKey } from './paths.js';

const nonempty = { type: 'string', minLength: 1 };

function command(title, keys, required, effects, run, output = { type: 'object' }) {
  return {
    title,
    enabledBySetting: worktreesSetting,
    automation: {
      description: title, target: null, effects,
      input: { type: 'object', properties: Object.fromEntries(keys.map((key) => [key, nonempty])),
        required, additionalProperties: false },
      output,
    },
    run: async (ctx) => {
      ctx.signal.throwIfAborted();
      try { return await run(ctx, ctx.args); }
      catch (error) {
        ctx.signal.throwIfAborted();
        return { error: error instanceof WorktreeError ? error.code : 'command_failed' };
      }
    },
  };
}

class WorktreeError extends Error {
  constructor(code) { super(code); this.code = code; }
}

async function git(ctx, repo, ...args) {
  ctx.signal.throwIfAborted();
  const argv = ['git', '-C', repo, ...args];
  const write = args[0] === 'worktree' && ['add', 'remove'].includes(args[1]);
  let result;
  try {
    result = ctx.args.machine
      ? await ctx.api.action('machine.exec', { machine: ctx.args.machine, argv, write })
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

async function list(ctx, repo) {
  const output = await git(ctx, repo, 'worktree', 'list', '--porcelain', '-z');
  const blocks = output.split('\0\0').filter(Boolean);
  return blocks.map((block, index) => {
    const fields = Object.fromEntries(block.split('\0').map((line) => {
      const i = line.indexOf(' ');
      return i === -1 ? [line, true] : [line.slice(0, i), line.slice(i + 1)];
    }));
    return { path: fields.worktree, branch: fields.branch?.replace(/^refs\/heads\//, '') ?? null,
      head: fields.HEAD ?? null, primary: index === 0, locked: Object.hasOwn(fields, 'locked') };
  });
}

async function resolveCheckout(ctx, repo, target) {
  const commonDir = async (folder) => worktreePathKey(
    (await git(ctx, folder, 'rev-parse', '--path-format=absolute', '--git-common-dir')).replace(/\r?\n$/, ''),
  );
  const source = await commonDir(repo);
  let root;
  try {
    const prefix = await git(ctx, target, 'rev-parse', '--show-prefix');
    if (prefix.trim() || await commonDir(target) !== source) throw new WorktreeError('target_gone');
    root = (await git(ctx, target, 'rev-parse', '--path-format=absolute', '--show-toplevel')).replace(/\r?\n$/, '');
  } catch (error) {
    if (error.code === 'not_repository' || error.code === 'git_failed') throw new WorktreeError('target_gone');
    throw error;
  }
  const worktrees = await list(ctx, repo);
  const match = worktrees.find((item) => worktreePathKey(item.path) === worktreePathKey(root));
  if (!match) throw new WorktreeError('target_gone');
  return { worktree: match, worktrees };
}

const provider = {
  settings: [{ key: worktreesSetting, label: 'Worktrees', type: 'boolean', default: true }],
  provideMenu,
  panels: { checkout },
  commands: {
    'worktree.prepare': command('Resolve a new worktree', ['repo', 'branch', 'root', 'machine'], ['repo', 'branch'], [],
      async (ctx, { repo, branch, root }) => {
        if (branch.startsWith('-')) throw new WorktreeError('invalid_branch');
        if ((await git(ctx, repo, 'check-ref-format', '--branch', branch)).trim() !== branch) {
          throw new WorktreeError('invalid_branch');
        }
        const worktrees = await list(ctx, repo);
        const main = worktrees[0]?.path;
        if (!main) throw new WorktreeError('not_repository');
        if (worktrees.some((item) => item.branch === branch)) throw new WorktreeError('branch_already_checked_out');
        const base = (await git(ctx, repo, 'config', '--type=path', '--default', root ?? '~/.plug/worktrees', '--get', 'plug.worktreeRoot'))
          .replace(/\r?\n$/, '');
        if (!/^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(base)) throw new WorktreeError('invalid_worktree_root');
        const name = main.split(isWindowsPath(main) ? /[\\/]/ : '/').filter(Boolean).at(-1);
        if (!name || name === '.' || name === '..') throw new WorktreeError('invalid_repository_name');
        const slug = branch.replace(/[^a-z0-9_-]+/gi, '-');
        const path = normalizeWorktreePath(`${normalizeWorktreePath(base).replace(/\/$/, '')}/${name}/${slug}`);
        const branches = await git(ctx, repo, 'for-each-ref', '--format=%(refname)', 'refs/heads');
        const exists = branches.split(/\r?\n/).includes(`refs/heads/${branch}`);
        return { path, branch: exists ? null : branch, ref: exists ? branch : 'HEAD', expectedBranch: branch };
      }),
    'worktree.list': command('List worktrees', ['repo', 'machine'], ['repo'], [], async (ctx, { repo }) =>
      ({ worktrees: await list(ctx, repo) })),
    'worktree.resolve': command('Revalidate a worktree', ['repo', 'path', 'machine'], ['repo', 'path'], [],
      async (ctx, { repo, path }) => resolveCheckout(ctx, repo, path)),
    'worktree.create': command('Create worktree', ['repo', 'path', 'branch', 'ref', 'machine', 'expectedBranch'], ['repo', 'path'], ['git.write'],
      async (ctx, { repo, path, branch, ref, expectedBranch }) => {
        if (ref?.startsWith('-') || branch?.startsWith('-')) throw new WorktreeError('invalid_params');
        if (!/^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(path)) throw new WorktreeError('invalid_params');
        const destination = normalizeWorktreePath(path);
        if (expectedBranch && expectedBranch !== (branch ?? ref)) throw new WorktreeError('invalid_params');
        if (expectedBranch && !branch) {
          try {
            await git(ctx, repo, 'show-ref', '--verify', '--quiet', `refs/heads/${expectedBranch}`);
          } catch (error) {
            if (error.code === 'git_failed') throw new WorktreeError('branch_changed');
            throw error;
          }
        }
        await git(ctx, repo, 'worktree', 'add', ...(branch ? ['-b', branch] : []), '--', destination, ...(ref ? [ref] : []));
        const intended = expectedBranch ?? branch ?? null;
        try {
          const { worktree } = await resolveCheckout(ctx, repo, destination);
          if (intended && intended !== worktree.branch) {
            return { path: worktree.path, branch: intended, verificationPending: true, verificationError: 'branch_changed' };
          }
          return worktree;
        } catch {
          return { path: destination, branch: intended, verificationPending: true };
        }
      }),
    'worktree.open': command('Open worktree in a Space', ['repo', 'path', 'name', 'machine'], ['repo', 'path'], ['spaces.create'],
      async (ctx, { repo, path, name }) => {
        const { worktree } = await resolveCheckout(ctx, repo, path);
        const space = await ctx.api.action('space.new', { machine: ctx.args.machine ?? null, folder: worktree.path, name: name ?? worktree.branch ?? '' });
        return { ...worktree, spaceId: space.spaceId, tabId: space.tabId, paneId: space.paneId };
      }),
    'worktree.remove': command('Remove inactive worktree', ['repo', 'path'], ['repo', 'path'], ['git.write', 'files.remove'],
      async (ctx, { repo, path, machine: remote }) => {
        if (remote) throw new WorktreeError('unavailable');
        const { worktree } = await resolveCheckout(ctx, repo, path);
        if (worktree.primary || worktree.locked) throw new WorktreeError('conflict');
        if ((await git(ctx, worktree.path, 'status', '--porcelain', '--untracked-files=all')).trim()) throw new WorktreeError('conflict');
        const world = ctx.api.getState().world;
        const machine = null;
        const doc = world.docs.find((entry) => entry.machine === machine);
        if (!world.connected || !doc || doc.error) throw new WorktreeError('unavailable');
        const folders = [
          ...doc.spaces.map((space) => space.folder),
          ...world.terminals.filter((terminal) => terminal.machine === machine && terminal.state !== 'finished')
            .flatMap((terminal) => [terminal.cwd, terminal.raw?.foreground?.cwd]),
        ].filter((folder) => typeof folder === 'string' && folder);
        let active;
        try {
          active = await hasActiveWorktreeFolder(worktree.path, folders, ctx.host.realpath);
        } catch {
          throw new WorktreeError('unavailable');
        }
        if (active) throw new WorktreeError('conflict');
        await git(ctx, repo, 'worktree', 'remove', '--', worktree.path);
        return { ...worktree, removed: true };
      }),
  },
};

for (const id of ['worktree.list', 'worktree.create', 'worktree.open', 'worktree.remove']) {
  provider.commands[id].automation.method = id;
}
provider.commands['worktree.list'].automation.resultKey = 'worktrees';

export default provider;
