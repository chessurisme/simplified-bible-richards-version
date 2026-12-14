import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Lists which books are added (a folder in public/books/<id>/ with a chapter 1 file).
// The app reads it with:  import available from 'virtual:books';
//
// It also joins each book's chapter .md files into ONE file: /books/<id>.json
// ({ "1": "...md...", "2": "..." }). So the app saves 66 book files for offline,
// not 1,189 chapter files. You still write and edit the .md files like before.
function books() {
  const ID = 'virtual:books';
  const dir = resolve('public/books');
  // "Genesis 01" → 1, "Psalm 119" → 119
  const bookJson = (id) => {
    const out = {};
    for (const d of readdirSync(resolve(dir, id), { withFileTypes: true })) {
      const n = d.isDirectory() && d.name.match(/(\d+)$/);
      const file = n && resolve(dir, id, d.name, d.name + '.md');
      if (file && existsSync(file)) out[Number(n[1])] = readFileSync(file, 'utf8');
    }
    return JSON.stringify(out);
  };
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
    // build: write dist/books/<id>.json for every book
    generateBundle() {
      for (const id of list()) this.emitFile({ type: 'asset', fileName: `books/${id}.json`, source: bookJson(id) });
    },
    // add a book while `npm run dev` is running → the page reloads with it
    configureServer(server) {
      // dev: make /books/<id>.json on the fly, so edits show up right away
      server.middlewares.use((req, res, next) => {
        const m = req.url?.match(/^\/books\/([a-z0-9-]+)\.json(\?|$)/);
        if (!m || !list().includes(m[1])) return next();
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(bookJson(m[1]));
      });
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
      // Workbox: save the whole app and every book, so it all works offline.
      // Books are the joined /books/<id>.json files (the single .md files are not saved).
      // A file is only downloaded again when it changes, so fixing one chapter
      // re-downloads just that one book.
      workbox: {
        globPatterns: [
          '*.html',
          'assets/*.{js,css}',
          'books/*.json',
          'outlines.json', // focus-mode outline titles
          // (the app icons in the manifest are added by the plugin on its own)
          'icons/{favicon.svg,favicon-32.png,apple-touch-icon.png}',
          'fonts/MiSans/MiSansLatin-{Regular,Medium,Semibold}.woff2',
          'fonts/Monomakh/*.woff2',
        ],
        maximumFileSizeToCacheInBytes: 2 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        // The first time, take over the open page right away, so it works offline
        // without a reload. (New versions still wait for the Refresh tap.)
        clientsClaim: true,
        navigateFallback: 'index.html',
      },
    }),
  ],
});
