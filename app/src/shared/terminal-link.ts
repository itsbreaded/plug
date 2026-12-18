export function terminalWebUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !/^https?:\/\/[^/\\?#]/i.test(value) || /[\s\\\p{Cc}]/u.test(value))
    return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}
