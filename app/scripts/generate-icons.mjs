// Generates derived app icons from resources/icon.png (master logo).
// Outputs resources/icon.ico (multi-size Windows icon) and src/renderer/public/icon.png.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = path.join(appDir, 'resources', 'icon.png');
const icoPath = path.join(appDir, 'resources', 'icon.ico');
const publicPngPath = path.join(appDir, 'src', 'renderer', 'public', 'icon.png');

function resize(src, size) {
  if (src.width === size && src.height === size) return src;
  const out = new PNG({ width: size, height: size });
  const scaleX = src.width / size;
  const scaleY = src.height / size;
  for (let y = 0; y < size; y++) {
    const sy0 = y * scaleY;
    const sy1 = Math.min(src.height, (y + 1) * scaleY);
    for (let x = 0; x < size; x++) {
      const sx0 = x * scaleX;
      const sx1 = Math.min(src.width, (x + 1) * scaleX);
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let total = 0;
      const iy0 = Math.floor(sy0);
      const iy1 = Math.ceil(sy1);
      const ix0 = Math.floor(sx0);
      const ix1 = Math.ceil(sx1);
      for (let sy = iy0; sy < iy1; sy++) {
        const wy = Math.min(sy1, sy + 1) - Math.max(sy0, sy);
        if (wy <= 0) continue;
        for (let sx = ix0; sx < ix1; sx++) {
          const wx = Math.min(sx1, sx + 1) - Math.max(sx0, sx);
          if (wx <= 0) continue;
          const w = wx * wy;
          const idx = (sy * src.width + sx) * 4;
          const alpha = src.data[idx + 3] / 255;
          r += src.data[idx] * alpha * w;
          g += src.data[idx + 1] * alpha * w;
          b += src.data[idx + 2] * alpha * w;
          a += alpha * w;
          total += w;
        }
      }
      const outA = total > 0 ? a / total : 0;
      const oi = (y * size + x) * 4;
      if (outA > 0) {
        out.data[oi] = Math.round(r / a);
        out.data[oi + 1] = Math.round(g / a);
        out.data[oi + 2] = Math.round(b / a);
      }
      out.data[oi + 3] = Math.round(outA * 255);
    }
  }
  return out;
}

function iconEntry(size, data) {
  const andRowBytes = Math.ceil(size / 32) * 4;
  const xorBytes = size * size * 4;
  const andBytes = andRowBytes * size;
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16);
  header.writeUInt32LE(xorBytes + andBytes, 20);
  const pixels = Buffer.alloc(xorBytes);
  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y;
    for (let x = 0; x < size; x++) {
      const si = (srcY * size + x) * 4;
      const di = (y * size + x) * 4;
      pixels[di] = data[si + 2];
      pixels[di + 1] = data[si + 1];
      pixels[di + 2] = data[si];
      pixels[di + 3] = data[si + 3];
    }
  }
  return Buffer.concat([header, pixels, Buffer.alloc(andBytes)]);
}

function buildIco(png) {
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const images = sizes.map((size) => {
    const resized = resize(png, size);
    const data = PNG.sync.write(resized, { colorType: 6 });
    // PNG compression is the standard 256px icon entry; smaller entries use DIB for shell compatibility.
    return { size, bytes: size === 256 ? data : iconEntry(size, resized.data) };
  });
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const directory = Buffer.alloc(images.length * 16);
  let offset = 6 + directory.length;
  images.forEach((image, i) => {
    const base = i * 16;
    directory[base] = image.size === 256 ? 0 : image.size;
    directory[base + 1] = image.size === 256 ? 0 : image.size;
    directory[base + 2] = 0;
    directory[base + 3] = 0;
    directory.writeUInt16LE(1, base + 4);
    directory.writeUInt16LE(32, base + 6);
    directory.writeUInt32LE(image.bytes.length, base + 8);
    directory.writeUInt32LE(offset, base + 12);
    offset += image.bytes.length;
  });
  return Buffer.concat([header, directory, ...images.map((image) => image.bytes)]);
}

if (!fs.existsSync(sourcePath)) {
  console.error(`Missing master logo at ${sourcePath}`);
  process.exit(1);
}
const source = PNG.sync.read(fs.readFileSync(sourcePath));
const publicPng = resize(source, 256);
fs.writeFileSync(publicPngPath, PNG.sync.write(publicPng, { colorType: 6 }));
fs.writeFileSync(icoPath, buildIco(source));
console.log(`Wrote ${path.relative(appDir, publicPngPath)} (${publicPng.width}x${publicPng.height})`);
console.log(`Wrote ${path.relative(appDir, icoPath)} (${fs.statSync(icoPath).size} bytes)`);
