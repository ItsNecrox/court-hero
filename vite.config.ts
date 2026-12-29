import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  assetsInclude: ['**/*.glb'],
  server: {
    cors: true,
  },
  preview: {
    cors: true,
  },
  build: {
    chunkSizeWarningLimit: 1000,
  },
});
