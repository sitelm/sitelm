import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

export default defineConfig({
  plugins: [preact()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    minify: 'esbuild',
    lib: {
      entry: 'src/index.tsx',
      name: 'SiteLMWidget',
      formats: ['iife'],
      fileName: () => 'widget.js',
    },
  },
});
