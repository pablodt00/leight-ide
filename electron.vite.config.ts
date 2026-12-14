import { defineConfig } from 'electron-vite'

// Preact needs no plugin: tsconfig.web.json sets jsxImportSource.
// A sandboxed preload must be CommonJS.
export default defineConfig({
  main: {},
  preload: {
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } },
  },
  renderer: { build: { minify: 'oxc' } },
})
