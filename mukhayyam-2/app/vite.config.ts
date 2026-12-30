import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'

// Each build has its own id. A different id offers an update after launch.
const BUILD_ID = new Date().toISOString()
// One line saying what this update brings: shown in the «new update» bar on the devices. Change it with every release.
const RELEASE_NOTE = readFileSync(new URL('./release-note.txt', import.meta.url), 'utf8').trim()

export default defineConfig({
  // Older phones (Android 7-9 whose web engine was never updated) must still run the site: write the code the way they read it.
  build: { target: ['chrome80', 'safari13'] },
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  plugins: [
    react(),
    {
      name: 'm2-version-file',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: BUILD_ID, note: RELEASE_NOTE }) })
      },
    },
    VitePWA({
      // Only user-requested updates activate the waiting worker.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.png', 'apple-touch-icon.png', 'logo.webp'],
      // The big install icons are read by the system when installing, not by the pages.
      includeManifestIcons: false,
      manifest: {
        name: 'مخيم 2 · أبناء فارس أبو زايد',
        short_name: 'مخيم 2',
        description: 'تقارير التوليد والتوزيع، والمهام الميدانية، والحضور لمكتب مخيم 2',
        lang: 'ar',
        dir: 'rtl',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#F3F1EE',
        theme_color: '#8E1B2B',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,png,webp,svg}'],
        // The Excel library is big and only the manager's reports page uses it: fetched on first use, then kept.
        // The install icons are read by the system when installing, not by the pages.
        globIgnores: ['**/exceljs*.js', '**/sw-rescue.js', '**/icon-512.png', '**/icon-maskable-512.png', '**/mukhayyam2.apk', 'version.json'],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/exceljs.*\.js$/,
            handler: 'CacheFirst',
            options: { cacheName: 'm2-excel', expiration: { maxEntries: 2 } },
          },
        ],
        importScripts: ['sw-rescue.js'],
        // An open page keeps its own copy (and its lazily loaded screens) until it is refreshed.
        skipWaiting: false,
        clientsClaim: true,
        // The page is kept under «/», never «/index.html»: Cloudflare answers that address with a redirect, and a
        // browser refuses a redirected page (ERR_FAILED, with internet on) whenever the saved copy is missing.
        manifestTransforms: [(entries) => ({ manifest: entries.map((e) => (e.url === 'index.html' ? { ...e, url: '/' } : e)), warnings: [] })],
        navigateFallback: '/',
        // The Android app file and the app-link proof are real files, never the app page.
        navigateFallbackDenylist: [/\.apk$/, /^\/\.well-known\//, /^\/version\.json$/],
      },
    }),
  ],
})
