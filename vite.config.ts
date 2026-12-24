import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const root = import.meta.dirname;
const certDir = resolve(root, '.cert');
const keyPath = resolve(certDir, 'localhost.key');
const certPath = resolve(certDir, 'localhost.crt');
const apiPort = process.env.API_PORT || '3002';

const https =
  existsSync(keyPath) && existsSync(certPath)
    ? {
        key: readFileSync(keyPath),
        cert: readFileSync(certPath),
      }
    : undefined;

export default defineConfig({
  plugins: [react()],
  server: {
    host: 'localhost',
    port: 3001,
    strictPort: true,
    https,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(root, 'index.html'),
        commands: resolve(root, 'commands.html'),
      },
    },
  },
});
