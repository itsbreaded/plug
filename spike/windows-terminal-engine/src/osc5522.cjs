'use strict';
// Passive tap for OSC 5522 (Kitty enhanced paste) and mode 5522 in program output.
// The host only answers a read request inside an explicit paste transaction for the
// focused terminal (see main.cjs). No unsolicited clipboard reads.

class Osc5522Tap {
  constructor() {
    this.buf = Buffer.alloc(0);
    this.mode = false;
    this.seenMode = false;
    this.oscCount = 0;
  }

  feed(chunk) {
    const out = [];
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    // Keep the buffer bounded if a malformed OSC never terminates.
    if (this.buf.length > 1024 * 1024) this.buf = this.buf.subarray(this.buf.length - 4096);
    let i = 0;
    while (i < this.buf.length) {
      const esc = this.buf.indexOf(0x1b, i);
      if (esc < 0) { i = this.buf.length; break; }
      const rest = this.buf.subarray(esc);
      // CSI ?5522h / l (8 bytes)
      const modeSeq = rest.length >= 8 ? rest.subarray(0, 8).toString('latin1') : null;
      if (modeSeq === '\x1b[?5522h' || modeSeq === '\x1b[?5522l') {
        this.mode = modeSeq.endsWith('h');
        this.seenMode = true;
        out.push({ type: 'mode', enabled: this.mode });
        i = esc + 8;
        continue;
      }
      if (rest.length >= 2 && rest[1] === 0x5d) { // OSC
        // Is it OSC 52 (clipboard write)?
        if (rest.length < 5) { i = esc; break; }
        if (rest.subarray(0, 5).toString('latin1') === '\x1b]52;') {
          let end = -1, consume = 0;
          for (let j = 5; j < rest.length; j++) {
            if (rest[j] === 0x07) { end = j; consume = j + 1; break; }
            if (rest[j] === 0x1b && j + 1 < rest.length && rest[j + 1] === 0x5c) { end = j; consume = j + 2; break; }
            if (rest[j] === 0x1b && j + 1 >= rest.length) { end = -2; break; }
          }
          if (end === -2 || (end < 0 && rest.length < 65536)) { i = esc; break; }
          if (end < 0) { i = esc + 1; continue; }
          const body = rest.subarray(5, end).toString('latin1');
          out.push({ type: 'osc52', body });
          i = esc + consume;
          continue;
        }
        // Is it OSC 5522? Need at least "\x1b]5522;"
        if (rest.length < 7) { i = esc; break; } // wait for more
        const prefix = rest.subarray(0, 7).toString('latin1');
        if (prefix === '\x1b]5522;') {
          let end = -1, consume = 0;
          for (let j = 7; j < rest.length; j++) {
            if (rest[j] === 0x07) { end = j; consume = j + 1; break; }
            if (rest[j] === 0x1b && j + 1 < rest.length && rest[j + 1] === 0x5c) { end = j; consume = j + 2; break; }
            if (rest[j] === 0x1b && j + 1 >= rest.length) { end = -2; break; }
          }
          if (end === -2 || (end < 0 && rest.length < 65536)) { i = esc; break; } // incomplete, keep tail
          if (end < 0) { i = esc + 1; continue; } // runaway, skip ESC
          const body = rest.subarray(7, end).toString('latin1');
          this.oscCount++;
          out.push({ type: 'osc5522', body });
          i = esc + consume;
          continue;
        }
        // Some other OSC: skip to its terminator to avoid seeing ESC inside it as new.
        let end = -1;
        for (let j = 2; j < rest.length; j++) {
          if (rest[j] === 0x07) { end = j + 1; break; }
          if (rest[j] === 0x1b && j + 1 < rest.length && rest[j + 1] === 0x5c) { end = j + 2; break; }
        }
        if (end < 0) { i = esc; break; }
        i = esc + end;
        continue;
      }
      if (rest.length === 1) { i = esc; break; }
      if (rest[1] === 0x5b) { // CSI
        let end = -1;
        for (let j = 2; j < rest.length; j++) {
          if (rest[j] >= 0x40 && rest[j] <= 0x7e) { end = j + 1; break; }
        }
        if (end < 0) { i = esc; break; }
        i = esc + end;
        continue;
      }
      i = esc + 1;
    }
    this.buf = this.buf.subarray(i);
    return out;
  }
}

function parseMetadata(body) {
  const sep = body.indexOf(';');
  const metaRaw = sep < 0 ? body : body.slice(0, sep);
  const payload = sep < 0 ? '' : body.slice(sep + 1);
  const meta = new Map();
  for (const part of metaRaw.split(':')) {
    const eq = part.indexOf('=');
    if (eq > 0) meta.set(part.slice(0, eq), part.slice(eq + 1));
  }
  return { meta, payload };
}

module.exports = { Osc5522Tap, parseMetadata };
