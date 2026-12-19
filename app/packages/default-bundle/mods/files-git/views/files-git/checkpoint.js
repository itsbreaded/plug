// A session checkpoint is an unreferenced Git object, never a branch, stash
// or change to the real index. Use an isolated index for both capture and diff.
export function checkpointGit() {
  const fs = require('node:fs');
  const path = require('node:path');
  const { execFileSync } = require('node:child_process');
  const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'plug-review-'));
  const env = { ...process.env, GIT_INDEX_FILE: path.join(temp, 'index') };
  const git = (...args) => execFileSync('git', ['-c', 'core.fsmonitor=false', ...args], {
    env, windowsHide: true, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    const revision = process.argv[1];
    if (!revision) {
      const realIndex = execFileSync('git', ['rev-parse', '--git-path', 'index'], { windowsHide: true, encoding: 'utf8' }).trim();
      if (fs.existsSync(realIndex)) fs.copyFileSync(realIndex, env.GIT_INDEX_FILE);
      if (git('ls-files', '--unmerged', '-z').length) throw Error('Resolve conflicts first');
      git('add', '--all', '--', '.');
      const tree = git('write-tree').trim();
      return git('-c', 'user.name=Plug', '-c', 'user.email=checkpoint@localhost', 'commit-tree', tree, '-m', 'Plug review checkpoint').trim();
    }
    git('read-tree', revision);
    const changes = git('diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-status', '-z', revision, '--');
    const added = git('ls-files', '-o', '--exclude-standard', '-z', '--');
    return { changes, added };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
