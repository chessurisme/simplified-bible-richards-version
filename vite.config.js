import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

// Lists which books are added (a folder in public/books/<id>/ with a chapter 1 file).
// The app reads it with:  import available from 'virtual:books';
function books() {
  const ID = 'virtual:books';
  const dir = resolve('public/books');
  const list = () =>
    existsSync(dir)
      ? readdirSync(dir, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .filter((d) => readdirSync(resolve(dir, d.name)).some((f) => / 0*1$/.test(f)))
          .map((d) => d.name)
      : [];
  return {
    name: 'bible-books',
    resolveId: (id) => (id === ID ? '\0' + ID : null),
    load: (id) => (id === '\0' + ID ? `export default ${JSON.stringify(list())};` : null),
    // add a book while `npm run dev` is running → the page reloads with it
    configureServer(server) {
      server.watcher.add(dir);
      const reload = (file) => {
        if (!file.startsWith(dir)) return;
        const mod = server.moduleGraph.getModuleById('\0' + ID);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('addDir', reload).on('unlinkDir', reload);
    },
  };
}

export default defineConfig({
  plugins: [
    books(),
    VitePWA({
      // Ask before switching to a new version (shows "A new version is ready · Refresh").
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/favicon.svg', 'icons/favicon-32.png', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'New World Translation Simplified Edition',
        short_name: 'Bible',
        description: 'A simple, quiet Bible reader.',
        id: '/',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#ffffff',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // Workbox: save the whole app and every chapter, so it all works offline.
      workbox: {
        globPatterns: [
          '**/*.{html,js,css,svg,png,md}',
          'fonts/MiSans/MiSansLatin-{Regular,Medium,Semibold}.woff2',
          'fonts/Monomakh/*.woff2',
        ],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
      },
    }),
  ],
});
