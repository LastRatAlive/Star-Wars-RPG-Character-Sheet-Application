import { defineConfig } from 'vite'

// Builds the Obsidian plugin (obsidian/) into dist-obsidian/: copy both files into
// <vault>/.obsidian/plugins/campaign-console/.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist-obsidian', target: 'es2022', minify: false,
    lib: { entry: 'obsidian/main.ts', formats: ['cjs'], fileName: () => 'main.js' },
    rollupOptions: { external: ['obsidian'], output: { exports: 'default' } },
  },
  plugins: [{
    name: 'manifest',
    async generateBundle() {
      const { readFile } = await import('node:fs/promises')
      this.emitFile({ type: 'asset', fileName: 'manifest.json', source: await readFile('obsidian/manifest.json') })
    },
  }],
})
