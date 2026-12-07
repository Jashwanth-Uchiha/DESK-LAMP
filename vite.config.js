import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5173, strictPort: true },
  // Source maps are not published: they would expose the full source and comments on the live site.
  build: { outDir: 'dist', sourcemap: false },
});
