import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { fileURLToPath } from 'node:url';

// Two builds from the same screens:
//   npm run build        -> REAL app, talks to JFM's Supabase database
//   npm run build:demo   -> DEMO page, dummy data in memory, one single HTML file
export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  return {
    plugins: demo ? [react(), viteSingleFile()] : [react()],
    resolve: {
      alias: {
        '@api': fileURLToPath(new URL(demo ? './src/demoApi.js' : './src/realApi.js', import.meta.url)),
      },
    },
    build: {
      // Older Android web engines (POS machines) understand this level of JavaScript
      target: 'es2018',
      outDir: demo ? 'dist-demo' : 'dist',
      // Real build: two pages. "/" = Jalan Admin (phones), "/pos/" = Jalan POS (counter)
      rollupOptions: demo ? undefined : {
        input: {
          admin: fileURLToPath(new URL('./index.html', import.meta.url)),
          pos: fileURLToPath(new URL('./pos/index.html', import.meta.url)),
        },
      },
    },
  };
});
