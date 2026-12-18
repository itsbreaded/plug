import { expect, it, vi } from 'vitest';
import { GhosttySurface } from '../src/renderer/terminal/ghostty-surface';

it('recognizes split theme controls in long text runs without emitting duplicate replies', () => {
  const replies: string[] = [];
  const probe = Object.assign(Object.create(GhosttySurface.prototype), {
    themeQueryMatch: 0,
    emitReply: (text: string) => replies.push(text),
  });
  const feed = (text: string) => probe.scanColorSchemeQuery(new TextEncoder().encode(text));
  feed('x'.repeat(65536) + '\x1b[?20');
  feed('31$p\x1b[0m\x1b');
  feed('[?2031h' + 'x'.repeat(65536));
  feed('\x1b[?2031');
  feed('l');
  expect(replies).toEqual(['\x1b[?2031;2$y']);
});

it('updates alternate-screen colors without sending unsolicited input', () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  try {
    const replies: string[] = [];
    const colors = vi.fn();
    const probe = Object.assign(Object.create(GhosttySurface.prototype), {
      initialized: true,
      theme: {},
      applyThemeStyles: () => {},
      scheduleVirtualRender: () => {},
      wt: { bridge: { usingAltScreen: () => true }, setThemeColors: colors },
      emitReply: (text: string) => replies.push(text),
    });
    probe.setTheme({ background: '#fff8', foreground: '#123456ff', cursor: 'rgb(100% 0% 0%)' });
    expect(colors.mock.calls[0]?.[0]).toMatchObject({
      background: 0xffffff,
      foreground: 0x123456,
      cursor: 0xff0000,
    });
    probe.setTheme({ background: '#000' });
    vi.runAllTimers();
    expect(replies).toEqual([]);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
