// ConPTY can interpret a lone ESC and the next key as an Alt chord.
// Win32 input mode encodes VK_ESCAPE down and up as two complete events.
const ESCAPE = '\x1b[27;1;27;1;0;1_\x1b[27;1;27;0;0;1_';

/** Track DEC private mode 9001 across stream chunks, including attach replay.
 * The pinned Ghostty bridge exposes Kitty flags but no getter for this mode. */
export class Win32Input {
  private enabled = false;
  private pending = '';

  observe(bytes: Uint8Array): void {
    for (let i = 0; i < bytes.length; i++) {
      if (!this.pending) {
        i = bytes.indexOf(0x1b, i);
        if (i < 0) return;
      }
      const ch = String.fromCharCode(bytes[i]!);
      if (ch === '\x1b') {
        this.pending = ch;
      } else if (this.pending === '\x1b') {
        this.pending = ch === '[' ? '\x1b[' : '';
      } else if (this.pending === '\x1b[') {
        this.pending = ch === '?' ? '\x1b[?' : '';
      } else if (((ch >= '0' && ch <= '9') || ch === ';') && this.pending.length < 256) {
        this.pending += ch;
      } else {
        if ((ch === 'h' || ch === 'l') && this.pending.slice(3).split(';').includes('9001')) {
          this.enabled = ch === 'h';
        }
        this.pending = '';
      }
    }
  }

  escape(kittyFlags: number): string {
    return this.enabled && kittyFlags === 0 ? ESCAPE : '\x1b';
  }
}
