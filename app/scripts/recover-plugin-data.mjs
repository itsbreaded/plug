import fs from 'node:fs';
import path from 'node:path';
import { AppStorage } from '../src/main/storage.ts';

const [home, id, legacyFile] = process.argv.slice(2);
if (!home || !id || !legacyFile || !path.isAbsolute(home) ||
  !fs.existsSync(path.join(home, 'data', legacyFile))) {
  throw new Error('Usage: node scripts/recover-plugin-data.mjs <absolute app home> <plugin ID> <legacy JSON filename>');
}

const storage = new AppStorage({ appHome: home, bundledDir: home });
storage.recoverLegacyPluginData(id, legacyFile);
console.log(`Recovered storage for ${id}. The legacy file is preserved.`);
