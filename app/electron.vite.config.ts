import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import { loadWtermScript, terminalInput } from './scripts/wterm-input';

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['smol-toml'] })],
    resolve: { alias: { '@shared': resolve(__dirname, 'src/shared') } },
    build: {
      outDir: 'out/main',
      rollupOptions: { input: {
        index: resolve(__dirname, 'src/main/index.ts'),
        'automation-cli': resolve(__dirname, 'src/main/automation-cli.ts'),
      } },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@shared': resolve(__dirname, 'src/shared') } },
    build: {
      outDir: 'out/preload',
      rollupOptions: { input: resolve(__dirname, 'src/preload/index.ts') },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    publicDir: resolve(__dirname, 'src/renderer/public'),
    optimizeDeps: { exclude: ['@wterm/dom'] },
    plugins: [
      react(),
      { name: 'plug-wterm-dev-sources', apply: 'serve', load: loadWtermScript },
      { name: 'plug-terminal-input', enforce: 'pre', transform: terminalInput },
    ],
    resolve: { alias: { '@shared': resolve(__dirname, 'src/shared') } },
    build: {
      outDir: resolve(__dirname, 'out/renderer'),
      rollupOptions: { input: resolve(__dirname, 'src/renderer/index.html') },
    },
  },
});
