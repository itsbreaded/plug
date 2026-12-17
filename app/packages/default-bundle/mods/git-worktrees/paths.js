export function isWindowsPath(path) {
  return /^(?:[a-z]:[\\/]|\\\\|\/\/[^/]+\/[^/]+)/i.test(path);
}

export function normalizeWorktreePath(path) {
  if (!isWindowsPath(path)) return path.replace(/\/+$/, '') || '/';
  const normalized = path.replaceAll('\\', '/');
  const root = normalized.match(/^(?:[a-z]:\/|\/\/[^/]+\/[^/]+\/?)/i)?.[0];
  if (!root) return normalized;
  const segments = [];
  for (const segment of normalized.slice(root.length).split('/')) {
    if (segment === '..') segments.pop();
    else if (segment && segment !== '.') segments.push(segment);
  }
  return segments.length ? `${root.replace(/\/$/, '')}/${segments.join('/')}` : root;
}

export function worktreePathKey(path) {
  const normalized = normalizeWorktreePath(path);
  return isWindowsPath(path) ? normalized.replace(/\/$/, '').toLowerCase() : normalized;
}
