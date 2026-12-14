// Your own font for the verse text (… menu → Verse font).
//
// Pick any font file (.ttf, .otf, .woff, .woff2) from your device. The app keeps the file
// in IndexedDB on this device, so it still works offline and after you close the app.
// Only the verse text uses it; titles and buttons keep MiSans / Monomakh.
// "Use MiSans again" deletes the saved file.

const DB = 'bible-app';
const STORE = 'files';
const KEY = 'verse-font';
const FAMILY = 'Verse Font (yours)';
const NAME_KEY = 'verseFontName'; // localStorage: the font's name, so the menu can show it right away
const MAX = 25 * 1024 * 1024; // 25 MB is plenty for one font

let face = null;

export let fontName = (() => {
  try {
    return localStorage.getItem(NAME_KEY);
  } catch {
    return null;
  }
})();

function open() {
  return new Promise((ok, no) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
  });
}
// one small read or write in the font store
async function idb(mode, fn) {
  const db = await open();
  return new Promise((ok, no) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => {
      db.close();
      ok(req.result);
    };
    tx.onerror = tx.onabort = () => {
      db.close();
      no(tx.error);
    };
  });
}

// Turn the font bytes into a font the page can use, and point the verse text at it.
async function apply(data) {
  const f = new FontFace(FAMILY, data, { display: 'swap' });
  await f.load(); // fails if the file is not a font
  if (face) document.fonts.delete(face);
  document.fonts.add(f);
  face = f;
  document.documentElement.style.setProperty('--read-font', `"${FAMILY}", var(--sans)`);
}

function setName(name) {
  fontName = name;
  try {
    if (name) localStorage.setItem(NAME_KEY, name);
    else localStorage.removeItem(NAME_KEY);
  } catch {}
}

// At start: put the saved font back. `ready` settles when it is on (or when there is none).
export const ready = !fontName
  ? Promise.resolve()
  : idb('readonly', (s) => s.get(KEY))
      .then((rec) => (rec?.data ? apply(rec.data) : setName(null)))
      .catch(() => {}); // keep MiSans if anything goes wrong

// Use a font file the person picked. Returns the font's name.
export async function useFile(file) {
  if (!file) throw new Error('none');
  if (file.size > MAX) throw new Error('big');
  const data = await file.arrayBuffer();
  try {
    await apply(data.slice(0));
  } catch {
    throw new Error('bad');
  }
  const name = file.name.replace(/\.(ttf|otf|woff2?|ttc)$/i, '') || 'Your font';
  await idb('readwrite', (s) => s.put({ name, data, type: file.type, saved: Date.now() }, KEY));
  setName(name);
  return name;
}

// Back to MiSans: forget the saved font.
export async function reset() {
  if (face) document.fonts.delete(face);
  face = null;
  document.documentElement.style.removeProperty('--read-font');
  setName(null);
  await idb('readwrite', (s) => s.delete(KEY)).catch(() => {});
}
