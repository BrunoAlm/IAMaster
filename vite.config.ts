import { defineConfig } from 'vite';
import { resolve } from 'node:path';
export default defineConfig({
  root: 'src/renderer',
  base: './',
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  // The AudioWorklet must be a same-origin file: the CSP (script-src 'self') blocks data: modules.
  build: { outDir: '../../dist/renderer', emptyOutDir: false, assetsInlineLimit: (file) => (file.endsWith('capture-worklet.js') ? false : undefined) },
  resolve: { alias: { '@shared': resolve('src/shared') } },
});
