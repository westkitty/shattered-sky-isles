import { defineConfig } from 'vite';

export default defineConfig({
  base: '/shattered-sky-isles/',
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2022',
    chunkSizeWarningLimit: 3200
  },
  optimizeDeps: {
    exclude: ['@dimforge/rapier3d-compat']
  }
});
