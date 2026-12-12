// Makes the finished website in dist/ (this is what Vercel puts online).
//   npm run build
// 1) builds sw.js with Workbox, 2) copies only the files the site needs.
import { cpSync, rmSync, mkdirSync, readdirSync } from 'node:fs';

await import('./build-sw.mjs');

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
const files = ['index.html', 'manifest.webmanifest', 'sw.js', ...readdirSync('.').filter((f) => /^workbox-.*\.js$/.test(f))];
for (const f of files) cpSync(f, `dist/${f}`);
cpSync('src', 'dist/src', { recursive: true });
cpSync('public', 'dist/public', { recursive: true });
console.log('dist/ ready:', files.length, 'files + src/ + public/');
