import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';

// Same layout as Telos: sources and the one HTML document in src/, assets (skier, logo) in public/.
export default defineConfig({
  root: 'src',
  plugins: [react()],
  publicDir: '../public',
  clearScreen: false,
  // where `python -m backend` runs from when the Tauri app starts it (backendProcess.js)
  define: { __REPO_ROOT__: JSON.stringify(resolve(__dirname, '..')) },
  server: { port: 1421, strictPort: true },
  test: {
    environment: 'jsdom',
    include: ['**/*.test.{js,jsx}'],
    setupFiles: ['./test-setup.js'],
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: { input: { index: resolve(__dirname, 'src/index.html') } },
  },
});
