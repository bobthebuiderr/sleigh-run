import { defineConfig } from 'vite';

/* Relative base so the production bundle in dist/ can be served from any
   sub-path (or opened from a static file server) without URL rewriting. */
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
  },
  server: {
    port: 5173,
    strictPort: false,
  },
});
