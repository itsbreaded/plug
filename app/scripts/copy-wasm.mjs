import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(appDir, 'node_modules', '@wterm', 'ghostty', 'wasm', 'ghostty-vt.wasm');
const destDir = path.join(appDir, 'src', 'renderer', 'public');
const dest = path.join(destDir, 'ghostty-vt.wasm');
fs.mkdirSync(destDir, { recursive: true });
if (!fs.existsSync(src)) {
  console.error(`ghostty-vt.wasm not found at ${src}; run npm install first`);
  process.exit(1);
}
fs.copyFileSync(src, dest);
console.log(`copied ghostty-vt.wasm -> ${path.relative(appDir, dest)}`);
