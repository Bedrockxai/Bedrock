import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** Builds the pages with real editors that the browser tests type into. */
export default defineConfig({
  root: 'tests/pages',
  base: '/pages/',
  plugins: [react()],
  build: {
    outDir: 'dist/pages',
    emptyOutDir: true,
    rolldownOptions: { input: ['native', 'react', 'prosemirror', 'lexical'].map((name) => `tests/pages/${name}.html`) },
  },
});
