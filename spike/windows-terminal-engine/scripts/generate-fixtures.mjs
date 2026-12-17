// Generates deterministic byte fixtures for replay into both terminal adapters.
// Run from the spike directory: node scripts/generate-fixtures.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, '..', 'fixtures');
mkdirSync(fixtures, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
// 64x32 PNG: left half red, right half green, top/bottom bands blue-ish so placement/cropping is visible.
function makePng(w, h) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const p = row + 1 + x * 4;
      let r, g, b;
      if (x < w / 2) { r = 240; g = 40; b = 40; } else { r = 40; g = 220; b = 60; }
      if (y < h / 2) { b = 230; } else { b = 120; }
      raw[p] = r; raw[p + 1] = g; raw[p + 2] = b; raw[p + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const png = makePng(64, 32);
writeFileSync(join(fixtures, 'fixture-quadrants.png'), png);

// Synthetic "screenshot" with unique pure-magenta/yellow/cyan blocks so OMP thumbnails
// are distinguishable from UI chrome pixels in screenshots.
function makeScreenshotPng(w, h) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const p = row + 1 + x * 4;
      let r, g, b;
      const top = y < h * 0.15;
      if (top) { r = 245; g = 245; b = 245; }
      else if (x < w / 2 && y < h / 2) { r = 255; g = 0; b = 255; }
      else if (x >= w / 2 && y < h / 2) { r = 255; g = 255; b = 0; }
      else if (x < w / 2) { r = 0; g = 255; b = 255; }
      else { r = 255; g = 60; b = 0; }
      if ((x + y) % 29 === 0 && !top) { r = 255; g = 255; b = 255; }
      raw[p] = r; raw[p + 1] = g; raw[p + 2] = b; raw[p + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}
writeFileSync(join(fixtures, 'generated-screenshot.png'), makeScreenshotPng(240, 150));
const b64 = png.toString('base64');

function transmit(id, data, mime = 'image/png') {
  const chunkSize = 4096;
  let out = '';
  for (let at = 0; at < data.length; at += chunkSize) {
    const more = at + chunkSize < data.length ? 1 : 0;
    const ctrl = at === 0 ? `a=t,f=100,q=2,i=${id},m=${more}` : `q=2,m=${more}`;
    out += `\x1b_G${ctrl};${data.slice(at, at + chunkSize)}\x1b\\`;
  }
  return out;
}
function placement(cmd) { return `\x1b_G${cmd}\x1b\\`; }
const DIACRITICS = [0x0305, 0x030d, 0x030e, 0x0310, 0x0312, 0x033d, 0x033e, 0x033f];
function placeholderRows({ id, placementId, cols, rows, startRow, startCol }) {
  const r = (id >> 16) & 255, g = (id >> 8) & 255, b = id & 255;
  const pr = (placementId >> 16) & 255, pg = (placementId >> 8) & 255, pb = placementId & 255;
  let out = `\x1b[38;2;${r};${g};${b}m\x1b[58:2::${pr}:${pg}:${pb}m`;
  for (let row = 0; row < rows; row++) {
    // Absolute cursor placement keeps every row of the placeholder grid aligned in the same columns.
    out += `\x1b[${startRow + row};${startCol}H`;
    const rowMark = String.fromCodePoint(DIACRITICS[row]);
    for (let col = 0; col < cols; col++) {
      out += '\u{10EEEE}' + rowMark + String.fromCodePoint(DIACRITICS[col]);
    }
  }
  out += '\x1b[39;59m';
  return out;
}

const clear = '\x1b[2J\x1b[H\x1b[0m';

// 1. Ordinary Kitty placement (OMP-style direct row-band placements, multiple placements per image).
{
  let out = clear + 'TEXT-BEFORE\r\n';
  out += transmit(101, b64);
  out += '\x1b[6;10H';
  // OMP emits one placement row per image row, same image id, distinct placement ids.
  for (let row = 0; row < 3; row++) {
    const y = Math.floor((32 * row) / 3), bottom = Math.floor((32 * (row + 1)) / 3);
    out += placement(`a=p,q=2,C=1,i=101,p=${1 + row},x=0,y=${y},w=64,h=${Math.max(1, bottom - y)},c=6,r=1`);
  }
  out += '\x1b[12;4HCURSOR-HERE';
  out += '\x1b[?25h';
  writeFileSync(join(fixtures, 'ordinary-kitty.bin'), Buffer.from(out, 'utf8'));
}

// 2. Unicode placeholder placement (U=1 virtual placement + U+10EEEE cells), like OMP inline cells.
{
  let out = clear + 'PLACEHOLDER-TOP\r\n';
  out += transmit(202, b64);
  // A virtual placement has no cursor display effect; put the cursor far away first so a
  // terminal that ignores U=1 and paints a direct placement lands in the wrong cells.
  out += '\x1b[16;60H';
  out += placement('a=p,U=1,q=2,i=202,p=5,c=6,r=3');
  out += '\x1b[3;4H';
  out += placeholderRows({ id: 202, placementId: 5, cols: 6, rows: 3, startRow: 3, startCol: 4 });
  out += '\x1b[8;4HTEXT-AFTER-PLACEHOLDER';
  out += '\x1b[?25h';
  writeFileSync(join(fixtures, 'placeholder-u1.bin'), Buffer.from(out, 'utf8'));
}

// 3. Deletion: before shows an image; after deletes it and keeps surrounding text.
{
  const head = clear + 'KEEP-TEXT\r\n' + transmit(303, b64) + '\x1b[5;5H' +
    placement('a=p,q=2,C=1,i=303,p=1,x=0,y=0,w=64,h=32,c=6,r=3');
  writeFileSync(join(fixtures, 'delete-before.bin'), Buffer.from(head + '\x1b[10;2HBEFORE-END', 'utf8'));
  writeFileSync(join(fixtures, 'delete-after.bin'), Buffer.from(head +
    placement('a=d,d=I,i=303,q=2') + '\x1b[10;2HBEFORE-END\x1b[12;2HAFTER-DELETE', 'utf8'));
}

// 4. Text/cursor positioning + SGR colors.
{
  let out = clear + '\x1b[31mRED\x1b[0m \x1b[1;32mGREEN\x1b[0m\r\n';
  out += '\x1b[4;12HCURSOR-AT-4-12\x1b[6;3H末尾\r\n';
  out += '\x1b[9;1HLAST-LINE';
  out += '\x1b[?25h';
  writeFileSync(join(fixtures, 'text-cursor.bin'), Buffer.from(out, 'utf8'));
}

// 5. Terminal-generated replies (queries) — must arrive through the automatic-reply path, never human input.
{
  const out = '\x1b[c' + // DA1
    '\x1b[6n' + // CPR
    '\x1b_Gi=77,a=q,f=24,s=1,v=1,t=d;AAAA\x1b\\' + // kitty query
    '\x1b[>0q'; // XTVERSION
  writeFileSync(join(fixtures, 'replies.bin'), Buffer.from(out, 'utf8'));
}

// 6. Small workload for measurement: text + repeated images (bounded).
{
  let out = clear;
  for (let i = 0; i < 12; i++) {
    out += `\x1b[${(i % 20) + 1};1Hline ${i} ${'x'.repeat(40)}\r\n`;
    if (i % 4 === 0) {
      const id = 400 + i;
      out += transmit(id, b64) + placement(`a=p,q=2,C=1,i=${id},p=1,x=0,y=0,w=64,h=32,c=6,r=3`);
    }
  }
  out += '\x1b[24;1HWORKLOAD-END\x1b[?25h';
  writeFileSync(join(fixtures, 'workload.bin'), Buffer.from(out, 'utf8'));
}

// 7. Enable SGR mouse tracking (button-event) to exercise mouse press/drag/wheel reports.
{
  const out = '\x1b[?1002h\x1b[?1006h\x1b[?25h';
  writeFileSync(join(fixtures, 'mouse-enable.bin'), Buffer.from(out, 'utf8'));
}

// 8. OSC 52 clipboard write (host should update clipboard on program request).
{
  const text = 'plug-osc52-ok';
  const payload = Buffer.from(text, 'utf8').toString('base64');
  const out = `\x1b]52;c;${payload}\x07`;
  writeFileSync(join(fixtures, 'osc52.bin'), Buffer.from(out, 'utf8'));
}

const manifest = {
  pngSha256Note: 'fixture-quadrants.png shared by kitty fixtures',
  fixtures: [
    { name: 'ordinary-kitty', file: 'ordinary-kitty.bin' },
    { name: 'placeholder-u1', file: 'placeholder-u1.bin' },
    { name: 'delete-before', file: 'delete-before.bin' },
    { name: 'delete-after', file: 'delete-after.bin' },
    { name: 'text-cursor', file: 'text-cursor.bin' },
    { name: 'replies', file: 'replies.bin' },
    { name: 'workload', file: 'workload.bin' },
    { name: 'mouse-enable', file: 'mouse-enable.bin' },
    { name: 'osc52', file: 'osc52.bin' },
  ],
};
writeFileSync(join(fixtures, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('fixtures written to', fixtures);
