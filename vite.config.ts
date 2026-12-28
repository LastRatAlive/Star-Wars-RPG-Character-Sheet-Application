import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// GitHub Pages serves the site from /<repo-name>/.
const base = process.env.PAGES_BASE ?? '/'

// The file Owlbear Rodeo installs the panel from. Its links need the site's folder, so it's made here.
function owlbearManifest(): Plugin {
  const text = JSON.stringify({
    name: 'Campaign Console', version: '1.0.0', manifest_version: 1,
    description: 'Turn order, dice results and how hurt everyone looks, from your campaign console.',
    icon: `${base}icon-192.png`,
    action: { title: 'Campaign Console', icon: `${base}favicon.svg`, popover: `${base}owlbear.html`, width: 340, height: 560 },
  }, null, 2)
  return {
    name: 'owlbear-manifest',
    configureServer: (server) => { server.middlewares.use(`${base}owlbear.json`, (_req, res) => { res.setHeader('Content-Type', 'application/json'); res.setHeader('Access-Control-Allow-Origin', '*'); res.end(text) }) },
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'owlbear.json', source: text }) },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), owlbearManifest()],
  base,
  build: { rollupOptions: { input: ['index.html', 'owlbear.html'] } },
})
