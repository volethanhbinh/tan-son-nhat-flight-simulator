import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { hmr: false, watch: { ignored: ['**/.cache/**'] } },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 },
});
