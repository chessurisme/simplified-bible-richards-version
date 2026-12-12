// Builds sw.js (the offline helper) with Workbox.
// Run with:  npm run build
// Run it again after you add fonts, icons, or new Lucide icons.
// (New Bible books do NOT need a rebuild: chapters are saved as you read.)
import { generateSW } from 'workbox-build';
import { readFileSync } from 'node:fs';

// Only the Lucide icon files the app really uses (not all 4,000+).
const iconFiles = [...readFileSync('src/icons.js', 'utf8').matchAll(/from '\.\.\/(node_modules\/lucide\/[^']+)'/g)].map(
  (m) => m[1],
);
const lucideBase = ['node_modules/lucide/dist/esm/defaultAttributes.mjs'];

const { count, size, warnings } = await generateSW({
  globDirectory: '.',
  swDest: 'sw.js',
  // Files that rarely change: saved on install, so the app opens offline.
  globPatterns: [
    'public/icons/*.{png,svg}',
    'public/fonts/MiSans/MiSansLatin-{Regular,Medium,Semibold}.woff2',
    'public/fonts/Monomakh/*.ttf',
    'manifest.webmanifest',
    ...iconFiles,
    ...lucideBase,
  ],
  globIgnores: ['**/*.map'],
  // Wait for the reader to say "refresh" before a new version takes over.
  skipWaiting: false,
  clientsClaim: true,
  cleanupOutdatedCaches: true,
  sourcemap: false,
  runtimeCaching: [
    {
      // The page, the app code and the chapter text: try the network first so you
      // always get the newest version, fall back to the saved copy when offline.
      urlPattern: ({ request, sameOrigin, url }) =>
        sameOrigin &&
        (request.mode === 'navigate' ||
          request.destination === 'script' ||
          request.destination === 'style' ||
          url.pathname.endsWith('.md')),
      handler: 'NetworkFirst',
      options: {
        cacheName: 'bible-app',
        networkTimeoutSeconds: 3,
        expiration: { maxEntries: 2000 },
      },
    },
    {
      // Anything else from this site (images, other fonts): saved copy first.
      urlPattern: ({ sameOrigin }) => sameOrigin,
      handler: 'StaleWhileRevalidate',
      options: { cacheName: 'bible-static', expiration: { maxEntries: 200 } },
    },
  ],
});

warnings.forEach((w) => console.warn(w));
console.log(`sw.js ready: ${count} files saved for offline (${(size / 1024).toFixed(0)} KB).`);
