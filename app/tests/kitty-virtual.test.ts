import { describe, expect, it } from 'vitest';
import { KittyVirtualTracker } from '../src/renderer/terminal/kitty-virtual';

const encode = (text: string) => new TextEncoder().encode(text);
const put = '\x1b_Ga=T,U=1,i=42,p=7,c=9,r=3;AAAA\x1b\\';
const remove = '\x1b_Ga=d,d=I,i=42\x07';

describe('streaming Kitty placement tracking', () => {
  it('handles every split in a transmission including ESC and the terminator', () => {
    const bytes = encode('prefix' + put + 'suffix');
    for (let split = 0; split <= bytes.length; split++) {
      const tracker = new KittyVirtualTracker();
      tracker.feed(bytes.subarray(0, split));
      tracker.feed(bytes.subarray(split));
      expect(tracker.get(42, 7)).toMatchObject({ columns: 9, rows: 3 });
    }
  });

  it('waits for completion and processes deletion exactly once across single-byte writes', () => {
    const invalidations: (number | null)[] = [];
    const tracker = new KittyVirtualTracker((id) => invalidations.push(id));
    tracker.feed(encode(put.slice(0, -1)));
    expect(tracker.placements.size).toBe(0);
    for (const byte of encode(put.slice(-1) + remove)) tracker.feed(Uint8Array.of(byte));
    expect(invalidations).toEqual([42, 42]);
    expect(tracker.placements.size).toBe(0);
  });

  it('keeps commands before large text bursts and after unrelated escape sequences', () => {
    const tracker = new KittyVirtualTracker();
    tracker.feed(encode('\x1b[31m' + put + 'a'.repeat(2 ** 21)));
    expect(tracker.get(42, 7)).toBeTruthy();
    tracker.feed(encode(remove));
    expect(tracker.get(42, 7)).toBeNull();
  });

  it('skips fragmented payloads without losing the header or the next command', () => {
    const tracker = new KittyVirtualTracker();
    tracker.feed(encode(put.split(';')[0] + ';'));
    const payload = new Uint8Array(65536).fill(65);
    for (let i = 0; i < 33; i++) tracker.feed(payload);
    tracker.feed(encode('\x1b\\' + put.replace('42', '99')));
    expect(tracker.get(42, 7)).toBeTruthy();
    expect(tracker.get(99, 7)).toBeTruthy();
  });
});
