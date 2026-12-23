import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// files.json: what is in this build, for the Mac app (apps/mac), which keeps a copy of the
// live site and has to know every file and whether its own copy is older. The service
// worker's files are left out: the Mac app has no use for one.
function fileList(): Plugin {
  let out = 'dist'
  return {
    name: 'hissypad-file-list',
    apply: 'build',
    configResolved(config) { out = config.build.outDir.startsWith('/') ? config.build.outDir : join(config.root, config.build.outDir) },
    closeBundle() {
      // Nor the lander's pictures and robots.txt: the Mac app never shows the lander.
      const skip = /^(files\.json|build\.json|sw\.js|registerSW\.js|workbox-.*\.js|manifest\.webmanifest|drop-demo\.html|robots\.txt|sitemap\.xml|lander\/.*)$/
      const files: string[] = []
      const walk = (dir: string, under: string) => {
        for (const name of readdirSync(dir).sort()) {
          const path = under ? `${under}/${name}` : name
          if (statSync(join(dir, name)).isDirectory()) walk(join(dir, name), path)
          else if (!skip.test(path) && !name.endsWith('.map')) files.push(path)
        }
      }
      try { walk(out, '') } catch { return }
      const hash = createHash('sha256')
      for (const path of files) hash.update(path).update(readFileSync(join(out, path)))
      writeFileSync(join(out, 'files.json'), JSON.stringify({ version: hash.digest('hex').slice(0, 16), built: Date.now(), files }))
    },
  }
}

// The build's name in a crash report: the commit Render built (RENDER_GIT_COMMIT), or CI's.
process.env.VITE_RELEASE ??= process.env.RENDER_GIT_COMMIT ?? process.env.GITHUB_SHA ?? ''

// What Settings says at its foot (src/platform/build.ts): the commit and when this was built.
const BUILD = { commit: process.env.VITE_RELEASE || null, built: Date.now() }

// build.json: the same two things as a file of the site, which a page asks for to learn
// whether the site has a newer build than it is (Settings' foot). The service worker does
// not keep it (it is no .js or .html), and render.yaml lets the Mac app's page read it.
function buildFile(): Plugin {
  return {
    name: 'hissypad-build-file',
    apply: 'build',
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'build.json', source: JSON.stringify(BUILD) }) },
  }
}

export default defineConfig({
  define: { __BUILD__: JSON.stringify(BUILD) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/apple-touch-icon.png', 'favicon.svg', 'icons/favicon-64.png'],
      manifest: {
        name: 'HissyPad',
        short_name: 'HissyPad',
        description: 'One freeform outline. The top is what matters next.',
        start_url: '/',
        display: 'standalone',
        background_color: '#f7f4ec',
        theme_color: '#f7f4ec',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // The installed app is in Android's share sheet: what is shared opens the capture
        // page (capture.html, src/capture), which sends it to the Inbox.
        share_target: { action: '/capture.html', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } },
      },
      // The capture page is its own file, never the app: with a query string on it the
      // service worker would not find it among its files and would answer with index.html.
      // The lander's pictures are not kept for offline: whoever has the app has left the lander.
      workbox: { globPatterns: ['**/*.{js,css,html,png,svg,woff2}'], globIgnores: ['lander/**'], navigateFallbackDenylist: [/^\/capture\.html/, /^\/(privacy|terms|signin|admin|connect)\.html/] },
    }),
    buildFile(),
    fileList(),
  ],
  // The Hours screens (packages/ui) are React Native: on the web that is react-native-web.
  resolve: { alias: { 'react-native': 'react-native-web' }, dedupe: ['react', 'react-dom', 'react-native-web', 'zustand'] },
  // Five pages: the app, the capture page a bookmarklet or a share opens, the sign-in
  // page the phone and the Mac app open (signin.html, with Turnstile), the page another site
  // sends a person to for a connection (connect.html) and the admin's list of accounts
  // (admin.html), which nothing links to.
  // Source maps are published beside the scripts (the code is public anyway): a crash report's
  // stack is read back to the source through them. The service worker and files.json leave them out.
  build: { sourcemap: true, rollupOptions: { input: { main: 'index.html', capture: 'capture.html', signin: 'signin.html', connect: 'connect.html', admin: 'admin.html' } } },
  server: { port: 5180 },
})
