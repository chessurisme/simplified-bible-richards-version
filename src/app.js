import { SECTIONS, BOOKS, findBook, bookPath } from './books.js';
import { drawIcons, icon } from './icons.js';
import bookList from 'virtual:books'; // made by vite.config.js from public/books/
import { registerSW } from 'virtual:pwa-register'; // Workbox, via vite-plugin-pwa
import * as LG from './liquid-glass.js'; // Kyle's Liquid Glass UI kit
import * as UF from './user-font.js'; // your own font for the verses (… menu)

// Pages (in the address bar after #):
//   #/                      book tiles
//   #/genesis               chapter tiles
//   #/genesis/1             verse tiles
//   #/genesis/1/read        chapter text
//   #/genesis/1/read/5      chapter text, jump to verse 5

const app = document.getElementById('app');
const tools = document.getElementById('dock'); // the floating bar at the bottom

const available = new Set(bookList); // book ids that have files
const cache = new Map(); // "genesis/1" -> parsed chapter
let cleanup = null; // stops listeners from the last page

// ---------- saved settings ----------
const store = {
  get(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  },
};
let focusMode = store.get('focusMode', false);
let bookmark = store.get('bookmark', null); // { book, ch, v } for a verse, { book, ch } for a whole chapter
let lastRead = store.get('lastRead', null); // { book, ch } — the last chapter you opened
let theme = store.get('theme', 'system'); // 'system' | 'light' | 'dark'
let haptics = store.get('haptics', true); // a small buzz when you tap a button

// ---------- dark mode ----------
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const dark = theme === 'dark' || (theme === 'system' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#2b3131' : '#ffffff');
}
applyTheme();
darkQuery.addEventListener('change', applyTheme);

// ---------- helpers ----------
// Quiet Motion loader: a breathing dot and a flowing line.
const LOADING = `<div class="loading" role="status" aria-label="Loading"><i class="dot"></i><div class="line"></div></div>`;

const esc = (s) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// *word* or _word_ → italic; \* (a footnote star) → *
const inline = (s) =>
  esc(s)
    .replace(/(^|[^\\])\*(?!\*)([^*\\]+)\*/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_([^_]+)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/\\\*/g, '*')
    .replace(/\n/g, '<br>');

// The floating bar at the bottom changes with the page:
//   browsing → Home, Search, More (theme, haptics, refresh, bookmark)
//   reading  → Home, Focus mode, More (theme, text size, haptics, refresh, bookmark)
//   focus    → just a back chevron (leaves focus mode)
// The buttons share one glass capsule (from the Liquid Glass kit). The More menu grows out of its button.
let dockTab = 'home';
let dockHtml = '';
let moreMenu = null; // opens / closes the More menu
function paintDock() {
  const link = (tab, href, ic, label) =>
    `<a class="dock-btn" href="${href}" aria-label="${label}" title="${label}"${dockTab === tab ? ' aria-current="page"' : ''}>${icon(ic)}</a>`;
  const moreBtn = `<button class="dock-btn" id="more-btn" aria-label="More options" title="More" aria-haspopup="true">${icon('ellipsis')}</button>`;
  let html;
  if (dockTab === 'read' && focusMode) {
    html = `<button class="dock-btn dock-solo" data-lg data-lg-press data-focus-off aria-label="Leave focus mode" title="Leave focus mode">${icon('chevron-left')}</button>`;
  } else if (dockTab === 'read') {
    // Home sits in the middle, with Focus and More on the sides.
    html = `<div class="dock-bar" data-lg>
      <button class="dock-btn" data-focus-on aria-label="Focus mode" title="Focus mode">${icon('circle')}</button>
      ${link('home', '#/', 'house', 'Home')}${moreBtn}
    </div>${moreMenuHtml()}`;
  } else if (dockTab === 'start') {
    // The home page (book tiles): Refresh instead of More, so no menu opens here (Kyle's ask).
    const refreshBtn = `<button class="dock-btn" data-refresh aria-label="Refresh" title="Refresh">${icon('rotate-cw')}</button>`;
    html = `<div class="dock-bar" data-lg>${link('search', '#/search', 'search', 'Search')}${link('start', '#/', 'house', 'Home')}${refreshBtn}</div>`;
  } else {
    // Home sits in the middle, with Search and More on the sides.
    html = `<div class="dock-bar" data-lg>${link('search', '#/search', 'search', 'Search')}${link('home', '#/', 'house', 'Home')}${moreBtn}</div>${moreMenuHtml()}`;
  }
  if (html === dockHtml) return; // nothing changed: keep the glass as it is
  dockHtml = html;
  moreMenu?.close();
  tools.innerHTML = html;
  drawIcons(tools);
  LG.sweep();
  LG.init(tools);
  const btn = document.getElementById('more-btn');
  const panel = document.getElementById('more-panel');
  moreMenu = null;
  if (btn && panel) {
    // the open menu sits in the middle, just above the bar
    moreMenu = LG.menu(btn, panel, (w, h) => ({ x: (tools.clientWidth - w) / 2, y: -h - 13 }));
    LG.segmented(panel.querySelector('.lg-seg'), {
      onSelect: (_, b) => {
        theme = b.dataset.themeSet;
        store.set('theme', theme);
        applyTheme();
        panel.querySelector('[data-theme-icon]').innerHTML = icon(themeIcon(), 18);
        drawIcons(panel.querySelector('[data-theme-icon]'));
      },
    });
  }
}
const themeIcon = () => (theme === 'dark' ? 'moon' : theme === 'light' ? 'sun' : 'monitor');
function setTop(title, tab) {
  dockTab = tab;
  paintDock();
  document.title = title === 'Bible' ? 'New World Translation Simplified Edition' : `${title} · NWT Simplified Edition`;
}

// The small floating label at the top of a reading page ("Genesis 3").
// It shows when you scroll up and hides when you scroll down.
// Tap it to pick another chapter.
const where = document.createElement('a');
where.className = 'where';
where.id = 'where';
where.setAttribute('aria-label', 'Pick a chapter');
where.setAttribute('data-lg-press', '');
where.innerHTML = `<span class="where-t"></span>${icon('chevron-down', 16)}`;
document.body.append(where);
drawIcons(where);
LG.add(where);
function setWhere(book, n) {
  where.href = `#/${book.id}`;
  where.title = `${book.name} ${n} · pick a chapter`;
  where.querySelector('.where-t').textContent = `${book.name} ${n}`;
}

function render(html) {
  app.innerHTML = html;
  drawIcons(app);
  LG.sweep(); // let go of the glass from the last page
  LG.init(app);
  app.classList.remove('enter', 'from-left', 'from-right');
  void app.offsetWidth; // restart the fade-in
  app.classList.add('enter');
  if (slideDir && html !== LOADING) {
    app.classList.add(slideDir > 0 ? 'from-right' : 'from-left');
    slideDir = 0;
  }
}

// A glass banner that drops in from the top (Liquid Glass kit). Swipe it up to close it.
// toast('Saved') or toast('New version', { label: 'Refresh', onClick, stay: true })
let toastTimer;
let toastOn = false;
const toastEl = document.createElement('div');
toastEl.id = 'toast';
toastEl.className = 'lg-toast';
toastEl.setAttribute('role', 'status');
toastEl.innerHTML = '<span class="lg-toast__text"></span><span class="toast-act"></span>';
toastEl.style.visibility = 'hidden';
document.body.append(toastEl);
LG.add(toastEl);
const toastY = new LG.Spring(-140, {
  response: 0.46,
  damping: 0.78,
  precision: 0.1,
  onUpdate: (v) => (toastEl.style.transform = `translateY(${v.toFixed(1)}px)`),
});
function toast(text, action) {
  toastEl.querySelector('.lg-toast__text').textContent = text;
  const act = toastEl.querySelector('.toast-act');
  act.innerHTML = '';
  toastEl.classList.toggle('has-btn', !!action?.label);
  if (action?.label) {
    const btn = document.createElement('button');
    btn.className = 'lg-btn lg-btn--sm lg-btn--plain';
    btn.textContent = action.label;
    btn.onclick = () => {
      hideToast();
      action.onClick();
    };
    act.append(btn);
  }
  if (!toastOn) {
    toastOn = true;
    toastY.onRest = null;
    toastEl.style.visibility = '';
    if (toastY.value < -100) toastY.jump(-140);
    toastY.to(0, { response: 0.46, damping: 0.78 });
  }
  clearTimeout(toastTimer);
  if (!action?.stay) toastTimer = setTimeout(hideToast, 2200);
}
function hideToast(vel = 0) {
  clearTimeout(toastTimer);
  if (!toastOn) return;
  toastOn = false;
  toastY.onRest = () => (toastEl.style.visibility = 'hidden');
  toastY.to(-140, { response: 0.32, damping: 1, velocity: vel });
}
{
  // swipe the banner up to close it
  const tr = new LG.Tracker();
  let id = null;
  let sy = 0;
  toastEl.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    id = e.pointerId;
    toastEl.setPointerCapture(id);
    sy = e.clientY;
    tr.reset();
    tr.add(0, e.clientY);
  });
  toastEl.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    tr.add(0, e.clientY);
    const dy = e.clientY - sy;
    toastY.jump(dy > 0 ? LG.rubberband(dy, 120) : dy);
  });
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    tr.add(0, e.clientY);
    const vy = tr.velocity()[1];
    if (toastY.value + LG.project(vy) < -40) hideToast(vy);
    else toastY.to(0, { velocity: vy });
  };
  toastEl.addEventListener('pointerup', up);
  toastEl.addEventListener('pointercancel', up);
}

function rememberRead(bookId, ch) {
  lastRead = { book: bookId, ch: Number(ch) };
  store.set('lastRead', lastRead);
}

// Load a chapter early (when the browser is free) so the next tap feels instant.
const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
function prefetch(book, n) {
  if (!book || n < 1 || n > book.chapters) return;
  idle(() => loadChapter(book, n).catch(() => {}));
}

const bookmarkLabel = (bm) => `${findBook(bm.book)?.name ?? bm.book} ${bm.ch}${bm.v ? `:${bm.v}` : ''}`;
const bookmarkHref = (bm) => `#/${bm.book}/${bm.ch}/read${bm.v ? `/${bm.v}` : ''}`;
const isChapterMark = (bookId, n) => !!bookmark && !bookmark.v && bookmark.book === bookId && bookmark.ch === n;

// The chapter after this one: same book, or chapter 1 of the next added book.
function nextChapter(book, n) {
  if (n < book.chapters) return { book, n: n + 1 };
  const i = BOOKS.indexOf(book);
  const next = BOOKS.slice(i + 1).find((b) => available.has(b.id));
  return next ? { book: next, n: 1 } : null;
}

// The chapter before this one: same book, or the last chapter of the book before.
function prevChapter(book, n) {
  if (n > 1) return { book, n: n - 1 };
  const i = BOOKS.indexOf(book);
  const prev = BOOKS.slice(0, i).reverse().find((b) => available.has(b.id));
  return prev ? { book: prev, n: prev.chapters } : null;
}

// The next / last added book (for swiping on the chapter tiles page).
const nextBook = (book) => BOOKS.slice(BOOKS.indexOf(book) + 1).find((b) => available.has(b.id)) || null;
const prevBook = (book) => BOOKS.slice(0, BOOKS.indexOf(book)).reverse().find((b) => available.has(b.id)) || null;

// Swipe left / right anywhere on the screen. onSwipe(1) = swiped left (go forward),
// onSwipe(-1) = swiped right (go back). can(dir) says if there is a page that way.
// The page moves a little with your finger, so you can feel the swipe.
// Up/down scrolling, pinches, text selection and the menus do not count.
let slideDir = 0; // which side the next page slides in from
function listenSwipe(onSwipe, can = () => true) {
  let start = null;
  let side = false; // true once the finger is clearly moving sideways
  let dx = 0;
  const reset = (animate) => {
    app.style.transition = animate ? `transform var(--response) var(--ease), opacity var(--response) var(--ease)` : '';
    app.style.transform = '';
    app.style.opacity = '';
  };
  const onStart = (e) => {
    const t = e.touches[0];
    const skip = e.touches.length !== 1 || e.target.closest('.dock, .menu, .hl-bar, input, textarea, #toast, .lg-switch, .lg-slider, .lg-seg');
    start = skip ? null : { x: t.clientX, y: t.clientY, at: Date.now() };
    side = false;
    dx = 0;
  };
  const onMove = (e) => {
    if (!start) return;
    if (e.touches.length !== 1 || !getSelection().isCollapsed) return (start = null), reset(true);
    const t = e.touches[0];
    dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (!side) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) return (start = null); // scrolling up/down
      if (Math.abs(dx) < 12) return;
      side = true;
      app.style.transition = 'none';
    }
    const dir = dx < 0 ? 1 : -1;
    const pull = can(dir) ? 0.35 : 0.08; // stiff at the first / last book
    app.style.transform = `translateX(${dx * pull}px)`;
    app.style.opacity = String(1 - Math.min(Math.abs(dx) / 900, 0.25));
  };
  const onEnd = () => {
    if (!start) return;
    const fast = Date.now() - start.at < 800;
    start = null;
    const dir = dx < 0 ? 1 : -1;
    const far = Math.abs(dx) > (fast ? 55 : 120); // a quick flick or a long drag
    if (side && far && can(dir) && getSelection().isCollapsed) {
      reset(false);
      onSwipe(dir);
    } else if (side) reset(true);
  };
  const opts = { passive: true };
  document.addEventListener('touchstart', onStart, opts);
  document.addEventListener('touchmove', onMove, opts);
  document.addEventListener('touchend', onEnd, opts);
  document.addEventListener('touchcancel', onEnd, opts);
  cleanup = () => {
    reset(false);
    document.removeEventListener('touchstart', onStart, opts);
    document.removeEventListener('touchmove', onMove, opts);
    document.removeEventListener('touchend', onEnd, opts);
    document.removeEventListener('touchcancel', onEnd, opts);
  };
}

// Go to a page, sliding it in from the side you swiped toward.
function slideTo(href, dir) {
  if (!href) return;
  slideDir = dir;
  location.hash = href;
}

// ---------- read one chapter file ----------
// Verses are written like: **1** text **2** text
// Lines with no number (poems) belong to the verse before them.
function parseChapter(md) {
  const body = md
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n');
  const paras = body
    .split(/\n\s*\n/)
    .map((p) => p.replace(/[ \t]+$/gm, '').trim())
    .filter(Boolean);

  const out = [];
  let current = 0;
  let maxVerse = 0;
  let prevPoem = false;
  const SHORT = 110; // a poem line is short; a longer paragraph with no number is plain text
  const numbered = (p) => /^\*\*\s*\d/.test(p);
  for (const [i, p] of paras.entries()) {
    // Text before verse 1 (like Psalm titles: "A song of David") is a superscription.
    if (current === 0 && !/\*\*\s*\d+\s*\*\*/.test(p)) {
      out.push({ parts: [{ verse: 0, text: p.replace(/\s*\n\s*/g, ' '), start: false }], poem: false, sup: true });
      continue;
    }
    // split gives: [textBefore, num, text, num, text, ...]
    const bits = p.split(/\*\*\s*(\d+)\s*\*\*/);
    const parts = [];
    if (bits[0].trim()) parts.push({ verse: current, text: bits[0].trim(), start: false });
    for (let i = 1; i < bits.length; i += 2) {
      current = Number(bits[i]);
      maxVerse = Math.max(maxVerse, current);
      parts.push({ verse: current, text: (bits[i + 1] || '').trim(), start: true });
    }
    // A footnote line like "\*Verse 30: ..." or "_(a cubit is ...)_" is a small note.
    const note = /^\\\*|^_[^_]+_$/.test(p);
    // A paragraph that starts mid-verse (no number) is a poem line when it is short
    // and sits next to other short lines. A long one just goes on with the verse
    // in a new paragraph (like "He said:" and then the words he said).
    const prev = paras[i - 1] ?? '';
    const next = paras[i + 1] ?? '';
    const poem =
      p.includes('\n') ||
      (!note &&
        !numbered(p) &&
        p.length <= SHORT &&
        (prevPoem || prev.length <= SHORT + 20 || (next && next.length <= SHORT + (numbered(next) ? 20 : 0))));
    prevPoem = poem;
    out.push({ parts, poem, note });
  }
  return { paras: out, verses: maxVerse };
}

// Each book is one file (/books/<id>.json) with all its chapters, saved for offline.
const bookFiles = new Map(); // "genesis" -> Promise<{ "1": md, ... }>
function loadBook(book) {
  if (!bookFiles.has(book.id)) {
    const p = fetch(bookPath(book)).then((res) => {
      if (!res.ok) throw new Error('missing');
      return res.json();
    });
    p.catch(() => bookFiles.delete(book.id)); // try again next time (e.g. back online)
    bookFiles.set(book.id, p);
  }
  return bookFiles.get(book.id);
}

async function loadChapter(book, n) {
  const key = `${book.id}/${n}`;
  if (cache.has(key)) return cache.get(key);
  let md;
  try {
    md = (await loadBook(book))[n];
  } catch (err) {
    // No file and no internet: say so, instead of "not added yet".
    throw new Error(navigator.onLine ? 'missing' : 'offline');
  }
  if (md == null) throw new Error('missing');
  const data = parseChapter(md);
  cache.set(key, data);
  return data;
}

// One chapter: its title and its text.
// heads (focus mode only): the chapter's outline, [[verse, title], ...].
// Each title goes right before the verse it starts at.
function textHtml(ch, heads = []) {
  const left = [...heads];
  let html = '';
  for (const p of ch.paras) {
    const open = `<p class="para${p.poem ? ' poem' : ''}${p.sup ? ' super' : ''}${p.note ? ' note' : ''}">`;
    let spans = [];
    for (const part of p.parts) {
      if (part.start && left.length && left[0][0] <= part.verse) {
        if (spans.length) html += `${open}${spans.join(' ')}</p>`;
        spans = [];
        while (left.length && left[0][0] <= part.verse) html += outlineHead(...left.shift());
      }
      spans.push(
        `<span class="v" data-v="${part.verse}">${
          part.start ? `<sup class="vn">${part.verse}</sup>` : ''
        }${inline(part.text)}</span>`,
      );
    }
    if (spans.length) html += `${open}${spans.join(' ')}</p>`;
  }
  return html;
}

// ---------- outline (focus mode) ----------
// public/outlines.json: { "genesis": { "1": [[1, "Creation of heavens and earth"], ...] } }
// Only the first level of each chapter's outline, from the NWT "Outline of Contents".
let outlines = null;
let outlineData = {}; // the loaded outlines (for redrawing a chapter after a highlight)
function loadOutlines() {
  outlines ??= fetch(`${import.meta.env.BASE_URL}outlines.json`)
    .then((res) => (res.ok ? res.json() : {}))
    .catch(() => {
      outlines = null; // try again next time
      return {};
    });
  return outlines;
}

function outlineHead(v, title) {
  return `<div class="ol-head" data-v="${v}"><span class="ol-title">${title}</span>${outlineMarkBtn(v)}</div>`;
}

// Ribbon at the right of an outline title: bookmark the verse it starts at.
function outlineMarkBtn(v, spot) {
  const on = !!spot && isVerseMark(spot.book, spot.ch, v);
  const label = on ? 'Remove bookmark' : 'Bookmark this part';
  return `<button class="icon-btn sm ol-mark${on ? ' on' : ''}" data-ol-mark aria-pressed="${on}" aria-label="${label}" title="${label}">${icon(on ? 'bookmark-check' : 'bookmark', 18)}</button>`;
}
const isVerseMark = (bookId, n, v) => !!bookmark && bookmark.book === bookId && bookmark.ch === Number(n) && bookmark.v === Number(v);

// Show which outline ribbon is the saved bookmark.
function paintOutlineMarks(section) {
  section.querySelectorAll('.ol-head').forEach((h) => {
    h.querySelector('[data-ol-mark]').outerHTML = outlineMarkBtn(h.dataset.v, { book: section.dataset.book, ch: section.dataset.ch });
    drawIcons(h);
  });
}

function chapterHtml(book, n, ch, heads) {
  return `
    <section class="chap" data-book="${book.id}" data-ch="${n}">
      <header class="read-head">
        <a class="kicker" href="#/${book.id}/${n}">${icon('chevron-left', 16)}<span>${book.name}</span></a>
        <h1>Chapter ${n}</h1>
        ${chapterMarkBtn(book.id, n)}
      </header>
      <div class="text">${textHtml(ch, heads)}</div>
    </section>`;
}

// Ribbon under the chapter title: bookmark the whole chapter.
function chapterMarkBtn(bookId, n) {
  const on = isChapterMark(bookId, n);
  const label = on ? 'Remove chapter bookmark' : 'Bookmark this chapter';
  return `<button class="icon-btn sm ch-mark${on ? ' on' : ''}" data-ch-mark aria-pressed="${on}" aria-label="${label}" title="${label}">${icon(on ? 'bookmark-check' : 'bookmark', 18)}</button>`;
}

// Briefly light up a verse (used when you jump to a verse).
function flashVerse(root, v) {
  const spans = root.querySelectorAll(`.v[data-v="${v}"]`);
  if (!spans.length) return;
  spans[0].scrollIntoView({ block: 'center' });
  spans.forEach((s) => s.classList.add('hl'));
  setTimeout(() => spans.forEach((s) => s.classList.remove('hl')), 1600);
}

// ---------- pages ----------
function booksPage() {
  setTop('Bible', 'start'); // the home page has its own bar: Search · Home · Refresh
  const sections = SECTIONS.map(
    (s) => `
      <section class="group">
        <h2 class="group-title">${icon('library', 18)}<span>${s.title}</span></h2>
        <div class="grid books">
          ${s.books
            .map((b) =>
              available.has(b.id)
                ? `<a class="tile${lastRead?.book === b.id ? ' last' : ''}" data-group="${b.group}" href="#/${b.id}" title="${b.name}">${b.abbr}<span class="sr-only"> ${b.name}</span></a>`
                : `<span class="tile off" data-group="${b.group}" title="${b.name} (not added yet)">${b.abbr}<span class="sr-only"> ${b.name}, not added yet</span></span>`,
            )
            .join('')}
        </div>
      </section>`,
  ).join('');
  const last = lastRead && available.has(lastRead.book) ? lastRead : null;
  const mark = bookmark && available.has(bookmark.book) ? bookmark : null;
  const resume =
    last || mark
      ? `<div class="resume-row${last && mark ? '' : ' single'}">
          ${
            last
              ? `<a data-lg data-lg-press class="wide-btn resume lg-btn--prominent" href="#/${last.book}/${last.ch}/read">${icon('book-open-text')}<span>Continue · ${findBook(last.book).name} ${last.ch}</span></a>`
              : ''
          }
          ${
            mark
              ? `<a data-lg data-lg-press class="wide-btn resume quiet" href="${bookmarkHref(mark)}">${icon('bookmark-check')}<span>${bookmarkLabel(mark)}</span></a>`
              : ''
          }
        </div>`
      : '';
  render(`
    <header class="hero hero-home">
      <h1>New World Translation</h1>
      <p class="edition">Simplified Edition</p>
    </header>
    ${resume}
    ${sections}
  `);
}

function chaptersPage(book) {
  setTop(book.name, 'home');
  const tiles = Array.from(
    { length: book.chapters },
    (_, i) =>
      `<a class="tile num${lastRead?.book === book.id && lastRead.ch === i + 1 ? ' last' : ''}${bookmark?.book === book.id && bookmark.ch === i + 1 ? ' marked' : ''}" href="#/${book.id}/${i + 1}">${i + 1}</a>`,
  ).join('');
  render(`
    <header class="hero">
      <a class="crumb" href="#/">${icon('chevron-left', 16)}<span>All books</span></a>
      <h1>${book.name}</h1>
    </header>
    <div class="grid nums">${tiles}</div>
  `);

  // Swipe left / right to go to the next / last book.
  const next = nextBook(book);
  const prev = prevBook(book);
  listenSwipe(
    (dir) => {
      const to = dir > 0 ? next : prev;
      if (to) slideTo(`#/${to.id}`, dir);
    },
    (dir) => !!(dir > 0 ? next : prev),
  );
}

async function versesPage(book, n) {
  setTop(`${book.name} ${n}`, 'home');
  render(LOADING);
  let ch;
  try {
    ch = await loadChapter(book, n);
  } catch (err) {
    return missingPage(book, n, err);
  }
  const tiles = Array.from(
    { length: ch.verses },
    (_, i) => `<a class="tile num" href="#/${book.id}/${n}/read/${i + 1}">${i + 1}</a>`,
  ).join('');
  render(`
    <header class="hero">
      <a class="crumb" href="#/${book.id}">${icon('chevron-left', 16)}<span>${book.name}</span></a>
      <h1>${book.name} ${n}</h1>
    </header>
    <a data-lg data-lg-press class="wide-btn" href="#/${book.id}/${n}/read">${icon('book-open-text')}<span>Read whole chapter</span></a>
    <div class="grid nums">${tiles}</div>
  `);

  // Swipe left / right to go to the next / last chapter (into the next book too).
  const after = nextChapter(book, n);
  const before = prevChapter(book, n);
  listenSwipe(
    (dir) => {
      const to = dir > 0 ? after : before;
      if (to) slideTo(`#/${to.book.id}/${to.n}`, dir);
    },
    (dir) => !!(dir > 0 ? after : before),
  );
}

// ---------- search ----------
// Type a book ("gen", "1 cor") or a verse ("John 3:16", "ps 23").
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
function findBooks(text) {
  const q = norm(text);
  if (!q) return [];
  const starts = BOOKS.filter((b) => norm(b.name).startsWith(q) || norm(b.abbr).startsWith(q) || b.id.replace(/-/g, '').startsWith(q));
  const inside = BOOKS.filter((b) => !starts.includes(b) && norm(b.name).includes(q));
  return [...starts, ...inside];
}
function searchResults(raw) {
  const q = raw.trim();
  if (!q) return `<p class="note">${icon('search', 14)}<span>Type a book, or a verse like John 3:16.</span></p>`;
  const m = q.match(/^(.*?)\s*(\d+)(?:\s*[:.]\s*(\d+))?$/);
  let books = m && m[1] ? findBooks(m[1]) : [];
  let ch = 0;
  let v = 0;
  if (books.length) {
    ch = Number(m[2]);
    v = Number(m[3]) || 0;
  } else books = findBooks(q);
  if (!books.length) return `<p class="note">${icon('search', 14)}<span>No book matches “${esc(q)}”.</span></p>`;
  const top = books[0];
  const go =
    ch && available.has(top.id) && ch <= top.chapters
      ? `<a data-lg data-lg-press class="wide-btn" href="#/${top.id}/${ch}/read${v ? `/${v}` : ''}">${icon('book-open-text')}<span>Read ${top.name} ${ch}${v ? `:${v}` : ''}</span></a>`
      : ch && !available.has(top.id)
        ? `<p class="note">${icon('lock', 14)}<span>${top.name} is not added yet.</span></p>`
        : '';
  const tiles = books
    .map((b) =>
      available.has(b.id)
        ? `<a class="tile" data-group="${b.group}" href="#/${b.id}" title="${b.name}">${b.abbr}<span class="sr-only"> ${b.name}</span></a>`
        : `<span class="tile off" data-group="${b.group}" title="${b.name} (not added yet)">${b.abbr}<span class="sr-only"> ${b.name}, not added yet</span></span>`,
    )
    .join('');
  return `${go}<div class="grid">${tiles}</div>`;
}
function searchPage(q = '') {
  setTop('Search', 'search');
  render(`
    <header class="hero"><h1>Search</h1></header>
    <form class="search-box lg-search" data-lg role="search">
      ${icon('search', 18)}
      <input id="q" type="search" placeholder="Book or verse, like John 3:16" aria-label="Search books and verses"
        autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" value="${esc(q)}" />
    </form>
    <div id="results">${searchResults(q)}</div>
  `);
  const input = app.querySelector('#q');
  const out = app.querySelector('#results');
  input.addEventListener('input', () => {
    out.innerHTML = searchResults(input.value);
    drawIcons(out);
    history.replaceState(null, '', `#/search${input.value ? `/${encodeURIComponent(input.value)}` : ''}`);
  });
  app.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const first = out.querySelector('a.wide-btn, a.tile');
    if (first) location.hash = first.getAttribute('href');
  });
  input.focus({ preventScroll: true });
}

// ---------- the "More" menu (…) ----------
function moreMenuHtml() {
  const themeBtn = (value, ic, label) =>
    `<button type="button" role="radio" data-theme-set="${value}" aria-checked="${theme === value}" aria-label="${label}" title="${label}">${icon(ic, 16)}</button>`;
  return `
      <div class="lg-menu more-panel" id="more-panel" data-lg role="group" aria-label="More options">
        <div class="lg-menu__items more-items">
        <div class="more-row">
          <span class="lbl"><span data-theme-icon>${icon(themeIcon(), 18)}</span><span>Theme</span></span>
          <span class="lg-seg" role="radiogroup" aria-label="Theme">
            <span class="lg-seg__pill"><span class="lg-solid"></span></span>
            ${themeBtn('system', 'monitor', 'Match my device')}${themeBtn('light', 'sun', 'Light')}${themeBtn('dark', 'moon', 'Dark')}
          </span>
        </div>
        ${
          dockTab === 'read'
            ? `<div class="more-row">
          <span class="lbl">${icon('a-arrow-up', 18)}<span>Text size</span></span>
          <output class="more-meta" id="size-out">${SIZES[sizeIndex]}</output>
        </div>
        <div class="more-slider">
          ${icon('a-arrow-down', 16)}
          <div class="lg-slider" id="size-slider" role="slider" tabindex="0" aria-label="Text size" aria-valuemin="0" aria-valuemax="${SIZES.length - 1}" aria-valuenow="${sizeIndex}" aria-valuetext="${SIZES[sizeIndex]} pixels">
            <span class="lg-slider__track"><span class="lg-slider__fill"></span></span>
            <span class="lg-slider__thumb"><span class="lg-solid"></span><span class="lg-replica"></span></span>
          </div>
          ${icon('a-arrow-up', 20)}
        </div>
        <label class="more-row link" title="Pick a font file from your device">
          <span class="lbl">${icon('type', 18)}<span>Verse font</span></span>
          <span class="more-meta font-name" id="font-name">${esc(UF.fontName || 'MiSans')}</span>
          <input type="file" id="font-file" class="sr-only" accept="${FONT_TYPES}" />
        </label>
        <button class="more-row link" data-font-reset${UF.fontName ? '' : ' hidden'}>
          <span class="lbl">${icon('undo-2', 18)}<span>Use MiSans again</span></span>
        </button>`
            : ''
        }
        <div class="more-row">
          <span class="lbl" id="haptics-label">${icon('vibrate', 18)}<span>Haptics</span></span>
          <button type="button" class="lg-switch" role="switch" aria-checked="${haptics}" aria-labelledby="haptics-label" data-haptics>
            <span class="lg-switch__track"></span>
            <span class="lg-switch__knob"><span class="lg-solid"></span><span class="lg-replica"></span></span>
          </button>
        </div>
        <div class="more-sep"></div>
        <button class="more-row link" data-refresh>
          <span class="lbl">${icon('rotate-cw', 18)}<span>Refresh</span></span>
        </button>
        ${
          bookmark
            ? `<div class="more-sep"></div>
               <a class="more-row link" href="${bookmarkHref(bookmark)}">
                 <span class="lbl">${icon('bookmark-check', 18)}<span>Go to bookmark</span></span>
                 <span class="more-meta">${bookmarkLabel(bookmark)}</span>
               </a>`
            : ''
        }
        </div>
      </div>`;
}

function setMenu(open) {
  if (!moreMenu) return;
  if (open) moreMenu.open();
  else moreMenu.close();
}

tools.addEventListener('click', (e) => {
  if (e.target.closest('#more-btn')) {
    setMenu(!moreMenu?.isOpen);
    return;
  }
  if (e.target.closest('[data-theme-set], [data-haptics], .lg-slider')) return; // handled below
  if (e.target.closest('[data-refresh]')) return refreshApp(e.target.closest('[data-refresh]'));
  if (e.target.closest('[data-font-reset]')) return resetFont();
  if (e.target.closest('[data-focus-on]')) return setFocus(true);
  if (e.target.closest('[data-focus-off]')) return setFocus(false);
  if (e.target.closest('a.more-row.link')) setMenu(false);
});
// Haptics switch (the glass switch sends "change")
tools.addEventListener('change', (e) => {
  if (e.target.id === 'font-file') return pickFont(e.target);
  const sw = e.target.closest('[data-haptics]');
  if (!sw) return;
  haptics = sw.getAttribute('aria-checked') === 'true';
  store.set('haptics', haptics);
  if (haptics) buzz();
});
// Text size slider (the glass slider sends "input" with the step number)
tools.addEventListener('input', (e) => {
  if (e.target.id === 'size-slider' && e.detail !== sizeIndex) setSize(e.detail);
});

// Focus mode on (circle) / off (chevron): redraw the chapter you are on.
function setFocus(on) {
  focusMode = on;
  store.set('focusMode', on);
  route();
}

// ---------- your own verse font ----------
// Any font file works: .ttf, .otf, .woff, .woff2. (Phones name font files in many ways,
// so the list is wide; a file that is not a font is turned away with a message.)
const FONT_TYPES =
  '.ttf,.otf,.woff,.woff2,.ttc,font/ttf,font/otf,font/woff,font/woff2,font/collection,font/sfnt,application/font-sfnt,application/x-font-ttf,application/x-font-otf,application/font-woff,application/vnd.ms-opentype';
function paintFontRow() {
  const name = document.getElementById('font-name');
  if (name) name.textContent = UF.fontName || 'MiSans';
  const again = tools.querySelector('[data-font-reset]');
  if (again) again.hidden = !UF.fontName;
}
async function pickFont(input) {
  const file = input.files?.[0];
  input.value = ''; // so picking the same file again still works
  if (!file) return;
  try {
    const name = await UF.useFile(file);
    toast(`Verse font: ${name}. Saved for offline.`);
    store.set('highlightsUsed', true); // ask the browser to keep the app's saved data
    keepData();
  } catch (err) {
    toast(
      err.message === 'big' ? 'That file is too big (25 MB at most).'
        : err.message === 'bad' ? 'That file is not a font we can use.'
          : 'Could not save the font.',
    );
  }
  paintFontRow();
}
async function resetFont() {
  await UF.reset();
  paintFontRow();
  toast('Verse font: MiSans');
}

// close the menu when you click away or press Escape
document.addEventListener('click', (e) => {
  if (e.isTrusted && !e.target.closest('#more-panel, #more-btn')) setMenu(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') setMenu(false);
});

// ---------- bookmark ----------
// Set from the highlight bar. A small ribbon shows next to the saved verse.
function setBookmark(bm) {
  bookmark = bm;
  if (bm) store.set('bookmark', bm), store.set('highlightsUsed', true), keepData();
  else localStorage.removeItem('bookmark');
  paintDock(); // so "Go to bookmark" is up to date
  app.querySelectorAll('.chap').forEach(paintBookmark);
  app.querySelectorAll('.chap').forEach(paintOutlineMarks);
  app.querySelectorAll('.chap').forEach((sec) => {
    const btn = sec.querySelector('[data-ch-mark]');
    if (!btn) return;
    btn.outerHTML = chapterMarkBtn(sec.dataset.book, Number(sec.dataset.ch));
    drawIcons(sec.querySelector('.read-head'));
  });
}

// Tap the ribbon under a chapter title → bookmark (or un-bookmark) that chapter.
app.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-ch-mark]');
  if (!btn) return;
  const sec = btn.closest('.chap');
  const spot = { book: sec.dataset.book, ch: Number(sec.dataset.ch) };
  if (isChapterMark(spot.book, spot.ch)) {
    setBookmark(null);
    toast('Bookmark removed');
  } else {
    setBookmark(spot);
    toast(`Bookmarked ${bookmarkLabel(spot)}`);
  }
});

// Tap the ribbon at the right of an outline title → bookmark (or un-bookmark) where that part starts.
app.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-ol-mark]');
  if (!btn) return;
  const sec = btn.closest('.chap');
  const spot = { book: sec.dataset.book, ch: Number(sec.dataset.ch), v: Number(btn.closest('.ol-head').dataset.v) };
  if (isVerseMark(spot.book, spot.ch, spot.v)) {
    setBookmark(null);
    toast('Bookmark removed');
  } else {
    setBookmark(spot);
    toast(`Bookmarked ${bookmarkLabel(spot)}`);
  }
});

function paintBookmark(section) {
  section.querySelectorAll('.bm-flag').forEach((f) => f.remove());
  if (!bookmark?.v || keyOf(section) !== `${bookmark.book}/${bookmark.ch}`) return;
  const first = section.querySelector(`.v[data-v="${bookmark.v}"]`);
  if (!first) return;
  first.insertAdjacentHTML(
    'afterbegin',
    `<span class="bm-flag" title="Your bookmark" aria-label="Bookmark">${icon('bookmark', 14)}</span>`,
  );
  drawIcons(first);
}

// ---------- reading ----------
async function readPage(book, n, verse) {
  setTop(`${book.name} ${n}`, 'read');
  setWhere(book, n);
  render(LOADING);
  let ch;
  try {
    ch = await loadChapter(book, n);
  } catch (err) {
    return missingPage(book, n, err);
  }
  // A saved verse font loads from this device in a moment; wait for it (at most 0.6 s)
  // so the text does not jump from one font to the other.
  if (UF.fontName) {
    const at = location.hash;
    await Promise.race([UF.ready, new Promise((ok) => setTimeout(ok, 600))]);
    if (location.hash !== at) return;
  }
  rememberRead(book.id, n);
  document.body.classList.add('reading');
  if (!focusMode) return normalRead(book, n, ch, verse);
  const at = location.hash;
  const outline = await loadOutlines();
  outlineData = outline;
  if (location.hash !== at) return; // moved to another page meanwhile
  return focusRead(book, n, ch, verse, outline);
}

// Normal mode: one chapter, verse numbers, arrows to the next chapter.
function normalRead(book, n, ch, verse) {
  // At the end of a book, the arrows and swipes go on to the next book.
  const before = prevChapter(book, n);
  const after = nextChapter(book, n);
  const label = (c) => (c.book === book ? `Chapter ${c.n}` : `${c.book.name} ${c.n}`);
  const prev = before && `#/${before.book.id}/${before.n}/read`;
  const next = after && `#/${after.book.id}/${after.n}/read`;

  render(`
    <article class="reader">
      ${chapterHtml(book, n, ch)}
      <nav class="pager">
        ${prev ? `<a data-lg data-lg-press class="pg" href="${prev}">${icon('chevron-left')}<span>${label(before)}</span></a>` : '<span></span>'}
        <a data-lg data-lg-press class="pg up" href="#top" data-top aria-label="Back to top" title="Back to top">${icon('arrow-up')}</a>
        ${next ? `<a data-lg data-lg-press class="pg" href="${next}"><span>${label(after)}</span>${icon('chevron-right')}</a>` : '<span></span>'}
      </nav>
    </article>
  `);
  app.querySelectorAll('.chap').forEach(paintHighlights);

  if (verse) flashVerse(app, verse);
  else window.scrollTo({ top: 0 });
  if (after) prefetch(after.book, after.n);
  if (before) prefetch(before.book, before.n);

  // Swipe left / right on a phone to go to the next / last chapter (or book).
  listenSwipe((dir) => slideTo(dir > 0 ? next : prev, dir), (dir) => !!(dir > 0 ? next : prev));
}

// Focus mode: one long scroll, no verse numbers, no arrows.
// The next chapter loads by itself when you get near the end.
function focusRead(book, n, ch, verse, outline = {}) {
  const headsOf = (b, c) => outline[b.id]?.[c] || [];
  document.body.classList.add('focus-on');
  render(`
    <article class="reader focus" id="long">${chapterHtml(book, n, ch, headsOf(book, n))}</article>
    <div class="sentinel" id="sentinel">${LOADING}</div>
  `);
  const long = document.getElementById('long');
  const sentinel = document.getElementById('sentinel');
  let last = { book, n };
  let busy = false;
  const chaps = [...long.querySelectorAll('.chap')]; // kept up to date, so scrolling stays light
  const after = nextChapter(book, n);
  if (after) prefetch(after.book, after.n);

  long.querySelectorAll('.chap').forEach(paintHighlights);
  long.querySelectorAll('.chap').forEach(paintOutlineMarks);
  if (verse) flashVerse(long, verse);
  else window.scrollTo({ top: 0 });

  async function loadMore() {
    if (busy) return;
    busy = true;
    const nxt = nextChapter(last.book, last.n);
    let ok = false;
    if (nxt) {
      try {
        const c = await loadChapter(nxt.book, nxt.n);
        long.insertAdjacentHTML('beforeend', chapterHtml(nxt.book, nxt.n, c, headsOf(nxt.book, nxt.n)));
        drawIcons(long);
        paintHighlights(long.lastElementChild);
        paintOutlineMarks(long.lastElementChild);
        chaps.push(long.lastElementChild);
        last = nxt;
        const later = nextChapter(nxt.book, nxt.n);
        if (later) prefetch(later.book, later.n);
        ok = true;
      } catch {}
    }
    if (!ok) {
      io.disconnect();
      sentinel.innerHTML = `<p class="end">${icon('check', 16)}<span>The end of ${last.book.name}</span></p>`;
      drawIcons(sentinel);
    }
    busy = false;
    // still near the bottom? keep going
    if (ok && sentinel.getBoundingClientRect().top < innerHeight + 900) loadMore();
  }
  const io = new IntersectionObserver((es) => es[0].isIntersecting && loadMore(), {
    rootMargin: '0px 0px 900px 0px',
  });
  io.observe(sentinel);

  // As you scroll: update the title, and tuck the top bar away while reading down.
  let ticking = false;
  let shown = `${book.id}/${n}`;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      let current = null;
      for (let i = chaps.length - 1; i >= 0; i--) {
        if (chaps[i].getBoundingClientRect().top < 144) {
          current = chaps[i];
          break;
        }
      }
      if (!current) return;
      const key = `${current.dataset.book}/${current.dataset.ch}`;
      if (key === shown) return;
      shown = key;
      const b = findBook(current.dataset.book);
      document.title = `${b.name} ${current.dataset.ch} · NWT Simplified Edition`;
      setWhere(b, current.dataset.ch);
      history.replaceState(null, '', `#/${b.id}/${current.dataset.ch}/read`);
      rememberRead(b.id, current.dataset.ch);
    });
  };
  addEventListener('scroll', onScroll, { passive: true });

  cleanup = () => {
    io.disconnect();
    removeEventListener('scroll', onScroll);
    document.body.classList.remove('focus-on');
  };
}

function missingPage(book, n, err) {
  const offline = err?.message === 'offline';
  render(`
    <header class="hero">
      <h1>${book.name} ${n}</h1>
      <p class="sub">${icon(offline ? 'wifi-off' : 'lock', 18)}<span>${
        offline ? 'This book isn’t saved yet. Connect to the internet once to save it.' : 'This chapter is not added yet.'
      }</span></p>
    </header>
    ${offline ? `<button data-lg data-lg-press class="wide-btn" type="button" data-retry>${icon('rotate-cw')}<span>Try again</span></button>` : ''}
    <a data-lg data-lg-press class="wide-btn" href="#/${book.id}">${icon('arrow-left')}<span>Back to chapters</span></a>
  `);
  app.querySelector('[data-retry]')?.addEventListener('click', route);
}

// ---------- highlighter ----------
// Select words → a small bar shows 6 colors and Copy.
// Tap a highlight → change its color, or tap the same color to remove it.
// Saved per chapter as character spots in the text (verse numbers not counted):
//   { "genesis/1": [{ s: 10, e: 42, c: "yellow" }] }
const COLORS = ['yellow', 'orange', 'green', 'blue', 'purple', 'pink'];
let highlights = store.get('highlights', {});

const bar = document.createElement('div');
bar.className = 'hl-bar';
bar.id = 'hl-bar';
bar.setAttribute('role', 'toolbar');
bar.setAttribute('aria-label', 'Highlight');
bar.hidden = true;
bar.setAttribute('data-lg', '');
bar.innerHTML = `
  ${COLORS.map(
    (c) => `<button class="swatch ${c}" data-color="${c}" aria-label="${c} highlight" title="${c[0].toUpperCase() + c.slice(1)}"></button>`,
  ).join('')}
  <span class="sep" aria-hidden="true"></span>
  <button class="icon-btn sm" data-act="copy" aria-label="Copy" title="Copy">${icon('copy', 18)}</button>
  <button class="icon-btn sm" data-act="bookmark" aria-label="Bookmark this verse" title="Bookmark">${icon('bookmark', 18)}</button>
  <button class="icon-btn sm" data-act="remove" aria-label="Remove highlight" title="Remove highlight" hidden>${icon('eraser', 18)}</button>`;
document.body.append(bar);
drawIcons(bar);
LG.add(bar);

let current = null; // { section, s, e, active, fromMark }
const coarse = matchMedia('(pointer: coarse)').matches; // touch screen?

// all text pieces in a chapter, skipping verse numbers
function textNodes(textEl) {
  const out = [];
  const walker = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT);
  for (let node; (node = walker.nextNode()); ) {
    if (!node.parentElement.closest('.vn, .ol-head')) out.push(node);
  }
  return out;
}

// turn a spot on the page into a number: how many letters from the start
function offsetOf(textEl, container, offset) {
  const point = document.createRange();
  point.setStart(container, offset);
  let total = 0;
  for (const node of textNodes(textEl)) {
    if (node === container) return total + offset;
    if (point.comparePoint(node, 0) === 1) return total;
    total += node.length;
  }
  return total;
}

function wrapRange(textEl, s, e, color) {
  let pos = 0;
  for (const node of textNodes(textEl)) {
    const a = pos;
    const b = pos + node.length;
    pos = b;
    if (b <= s || a >= e) continue;
    let target = node;
    const from = Math.max(s, a) - a;
    const to = Math.min(e, b) - a;
    if (to < target.length) target.splitText(to);
    if (from > 0) target = target.splitText(from);
    if (!target.length) continue;
    const mark = document.createElement('mark');
    mark.className = `hl-mark ${color}`;
    mark.dataset.s = s;
    mark.dataset.e = e;
    target.replaceWith(mark);
    mark.append(target);
  }
}

const keyOf = (section) => `${section.dataset.book}/${section.dataset.ch}`;

function paintHighlights(section) {
  if (!section) return;
  const textEl = section.querySelector('.text');
  for (const h of highlights[keyOf(section)] || []) wrapRange(textEl, h.s, h.e, h.c);
  paintBookmark(section);
}

function repaint(section) {
  const ch = cache.get(keyOf(section));
  if (!ch) return;
  // In focus mode, keep the outline titles when the text is redrawn.
  const heads = section.closest('.focus') ? outlineData[section.dataset.book]?.[section.dataset.ch] || [] : [];
  section.querySelector('.text').innerHTML = textHtml(ch, heads);
  if (heads.length) paintOutlineMarks(section);
  paintHighlights(section);
}

// cut [s, e) out of a highlight; may leave 0, 1 or 2 pieces
function cut(h, s, e) {
  if (h.e <= s || h.s >= e) return [h];
  const parts = [];
  if (h.s < s) parts.push({ ...h, e: s });
  if (h.e > e) parts.push({ ...h, s: e });
  return parts;
}

function setHighlight(section, s, e, color) {
  const key = keyOf(section);
  const list = (highlights[key] || []).flatMap((h) => cut(h, s, e));
  if (color) list.push({ s, e, c: color });
  list.sort((x, y) => x.s - y.s);
  if (list.length) highlights[key] = list;
  else delete highlights[key];
  store.set('highlights', highlights);
  if (!store.get('highlightsUsed', false)) store.set('highlightsUsed', true), keepData();
  repaint(section);
}

function plainText(textEl, s, e) {
  let pos = 0;
  let out = '';
  for (const node of textNodes(textEl)) {
    const a = pos;
    pos += node.length;
    if (pos <= s || a >= e) continue;
    out += node.data.slice(Math.max(s, a) - a, Math.min(e, pos) - a);
  }
  return out.replace(/\s+/g, ' ').trim();
}

function verseAt(textEl, at) {
  let pos = 0;
  for (const node of textNodes(textEl)) {
    pos += node.length;
    if (pos > at) return Number(node.parentElement.closest('.v')?.dataset.v) || 1;
  }
  return 1;
}

function showBar(rect) {
  bar.querySelectorAll('.swatch').forEach((b) => {
    const on = b.dataset.color === current.active;
    b.classList.toggle('on', on);
    b.setAttribute('aria-label', on ? `Remove ${b.dataset.color} highlight` : `${b.dataset.color} highlight`);
  });
  bar.querySelector('[data-act="remove"]').hidden = !current.active;
  const bmBtn = bar.querySelector('[data-act="bookmark"]');
  const on = isBookmarked(current);
  bmBtn.classList.toggle('on', on);
  bmBtn.title = on ? 'Remove bookmark' : 'Bookmark';
  bmBtn.setAttribute('aria-label', on ? 'Remove bookmark' : 'Bookmark this verse');
  bmBtn.innerHTML = icon(on ? 'bookmark-check' : 'bookmark', 18);
  drawIcons(bmBtn);
  bar.hidden = false;
  const w = bar.offsetWidth;
  const h = bar.offsetHeight;
  const left = Math.min(innerWidth - w - 8, Math.max(8, rect.left + rect.width / 2 - w / 2));
  // On phones the system's own copy menu sits above the words, so put ours below.
  const below = coarse && rect.bottom + h + 13 < innerHeight - 89; // stay clear of the bottom bar
  let top = below ? rect.bottom + 13 : rect.top - h - 8;
  if (top < 13) top = rect.bottom + 8; // not enough room above: show below
  bar.style.left = `${left}px`;
  bar.style.top = `${top}px`;
}

function spotOf(cur) {
  const section = cur.section;
  return {
    book: section.dataset.book,
    ch: Number(section.dataset.ch),
    v: verseAt(section.querySelector('.text'), cur.s),
  };
}
function isBookmarked(cur) {
  if (!bookmark) return false;
  const spot = spotOf(cur);
  return bookmark.book === spot.book && bookmark.ch === spot.ch && bookmark.v === spot.v;
}

function hideBar() {
  bar.hidden = true;
  current = null;
}

// When you select words, show the bar above them.
let selTimer;
document.addEventListener('selectionchange', () => {
  clearTimeout(selTimer);
  selTimer = setTimeout(() => {
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) {
      if (current && !current.fromMark) hideBar();
      return;
    }
    const range = sel.getRangeAt(0);
    const el = (n) => (n.nodeType === 1 ? n : n.parentElement);
    const textEl = el(range.startContainer)?.closest('.text');
    if (!textEl || textEl !== el(range.endContainer)?.closest('.text')) return hideBar();
    const s = offsetOf(textEl, range.startContainer, range.startOffset);
    const e = offsetOf(textEl, range.endContainer, range.endOffset);
    if (e <= s) return hideBar();
    const section = textEl.closest('.chap');
    const same = (highlights[keyOf(section)] || []).find((h) => h.s <= s && h.e >= e);
    current = { section, s, e, active: same?.c ?? null, fromMark: false };
    showBar(range.getBoundingClientRect());
  }, 120);
});

// Tap a highlight to change or remove it.
app.addEventListener('click', (e) => {
  const mark = e.target.closest('mark.hl-mark');
  if (!mark || !getSelection().isCollapsed) return;
  const section = mark.closest('.chap');
  const s = Number(mark.dataset.s);
  const end = Number(mark.dataset.e);
  current = { section, s, e: end, active: [...mark.classList].find((c) => COLORS.includes(c)), fromMark: true };
  showBar(mark.getBoundingClientRect());
});

// Keep the selection when pressing a button on the bar.
bar.addEventListener('pointerdown', (e) => e.preventDefault());

bar.addEventListener('click', async (e) => {
  if (!current) return;
  const { section, s, e: end } = current;
  const swatch = e.target.closest('[data-color]');
  if (swatch) {
    const color = swatch.dataset.color;
    setHighlight(section, s, end, color === current.active ? null : color);
    getSelection().removeAllRanges();
    hideBar();
    return;
  }
  if (e.target.closest('[data-act="bookmark"]')) {
    if (isBookmarked(current)) {
      setBookmark(null);
      toast('Bookmark removed');
    } else {
      const spot = spotOf(current);
      setBookmark(spot);
      toast(`Bookmarked ${bookmarkLabel(spot)}`);
    }
    getSelection().removeAllRanges();
    hideBar();
    return;
  }
  if (e.target.closest('[data-act="remove"]')) {
    setHighlight(section, s, end, null);
    getSelection().removeAllRanges();
    hideBar();
    toast('Highlight removed');
    return;
  }
  if (e.target.closest('[data-act="copy"]')) {
    const textEl = section.querySelector('.text');
    const book = findBook(section.dataset.book);
    const v1 = verseAt(textEl, s);
    const v2 = verseAt(textEl, end - 1);
    const ref = `${book.name} ${section.dataset.ch}:${v1}${v2 !== v1 ? `-${v2}` : ''}`;
    try {
      await navigator.clipboard.writeText(`${plainText(textEl, s, end)} (${ref})`);
      toast(`Copied ${ref}`);
    } catch {
      toast('Could not copy');
    }
    getSelection().removeAllRanges();
    hideBar();
  }
});

// Click away or press Escape to close the bar. Scrolling moves it with the text.
document.addEventListener('pointerdown', (e) => {
  if (current?.fromMark && !e.target.closest('.hl-bar, mark.hl-mark')) hideBar();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') hideBar();
});
addEventListener(
  'scroll',
  () => {
    if (!current) return;
    if (current.fromMark) return hideBar();
    const sel = getSelection();
    if (sel.rangeCount) showBar(sel.getRangeAt(0).getBoundingClientRect());
  },
  { passive: true },
);

// ---------- text size ----------
// Text sizes grow by small steps; 16 and 21 come from the golden type scale.
const SIZES = [16, 18, 21, 24, 26];
let sizeIndex = Math.min(SIZES.length - 1, Math.max(0, Number(store.get('textSize', 1)) || 0));
function applySize() {
  document.documentElement.style.setProperty('--read-size', `${SIZES[sizeIndex]}px`);
}
applySize();

app.addEventListener('click', (e) => {
  if (e.target.closest('[data-top]')) {
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
});

// ---------- no zooming ----------
// The app has its own text size (… menu), so page zoom is turned off.
// Ctrl/⌘ + wheel or + / − change the reading text size instead.
function setSize(i) {
  sizeIndex = Math.min(SIZES.length - 1, Math.max(0, i));
  store.set('textSize', sizeIndex);
  applySize();
  const out = document.getElementById('size-out');
  if (out) out.textContent = SIZES[sizeIndex];
  const slider = document.getElementById('size-slider');
  if (slider) {
    slider.setAttribute('aria-valuetext', `${SIZES[sizeIndex]} pixels`);
    if (slider._lg && slider._lg.value !== sizeIndex) slider._lg.set(sizeIndex);
  }
}
const stepSize = (step) => setSize(sizeIndex + step);
addEventListener(
  'wheel',
  (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    if (document.body.classList.contains('reading')) stepSize(e.deltaY < 0 ? 1 : -1);
  },
  { passive: false },
);
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey)) return;
  const step = { '=': 1, '+': 1, '-': -1, _: -1, 0: 0 }[e.key];
  if (step === undefined) return;
  e.preventDefault();
  if (step && document.body.classList.contains('reading')) stepSize(step);
});
// iPhone / iPad pinch
['gesturestart', 'gesturechange'].forEach((type) => document.addEventListener(type, (e) => e.preventDefault()));

// ---------- reading progress line ----------
const progress = document.createElement('div');
progress.className = 'progress-line';
progress.setAttribute('aria-hidden', 'true');
document.body.append(progress);
let progTick = false;
addEventListener(
  'scroll',
  () => {
    if (progTick || !document.body.classList.contains('reading')) return;
    progTick = true;
    requestAnimationFrame(() => {
      progTick = false;
      const max = document.documentElement.scrollHeight - innerHeight;
      progress.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
    });
  },
  { passive: true },
);

// Tuck the bottom bar away while scrolling down; bring it back on the way up.
let dockY = scrollY;
let dockTick = false;
addEventListener(
  'scroll',
  () => {
    if (dockTick) return;
    dockTick = true;
    requestAnimationFrame(() => {
      dockTick = false;
      const y = scrollY;
      const nearEnd = y + innerHeight > document.documentElement.scrollHeight - 55;
      if (y > dockY + 4 && y > 89 && !nearEnd) {
        document.body.classList.add('bar-hidden');
        setMenu(false);
      } else if (y < dockY - 4 || y <= 89 || nearEnd) {
        document.body.classList.remove('bar-hidden');
      }
      // The top label: show on the way up, hide on the way down.
      // Near the top the chapter title is on screen, so the label is not needed.
      if (y <= 144) document.body.classList.remove('where-on');
      else if (y < dockY - 4) document.body.classList.add('where-on');
      else if (y > dockY + 4) document.body.classList.remove('where-on');
      dockY = y;
    });
  },
  { passive: true },
);

// Arrow keys: ← → go to the last / next chapter (normal reading mode),
// or the last / next book on the chapter tiles page.
document.addEventListener('keydown', (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest('input, textarea')) return;
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const onBook = parts.length === 1 && findBook(parts[0]);
  if (onBook && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    const to = dir > 0 ? nextBook(onBook) : prevBook(onBook);
    if (to) slideTo(`#/${to.id}`, dir);
    return;
  }
  if (focusMode) return;
  const pg = e.key === 'ArrowLeft' ? app.querySelector('.pager > a.pg:first-child')
    : e.key === 'ArrowRight' ? app.querySelector('.pager > a.pg:last-child')
    : null;
  if (pg && !pg.classList.contains('up')) location.hash = pg.getAttribute('href');
});

// ---------- install + offline (Workbox, through vite-plugin-pwa) ----------
// Every book is saved when the app is first opened, so it all works offline.
// When a new version is online, ask before switching (so nothing jumps while reading).
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const updateSW = registerSW({
  onNeedRefresh() {
    toast('A new version is ready.', { label: 'Refresh', stay: true, onClick: () => updateSW(true) });
  },
  onOfflineReady() {
    savingDone = true;
    toast('Saved. You can read offline now.');
    keepData();
  },
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    watchSaving(reg);
    // Look for a new version each time you come back to the app, and every 30 minutes.
    // (An app on the Home Screen does not check very often on its own.)
    // Any change (code, look or books) makes a new version, and this finds it.
    let lastCheck = Date.now();
    const check = () => {
      if (!navigator.onLine || reg.installing || Date.now() - lastCheck < 60 * 1000) return;
      lastCheck = Date.now();
      reg.update().catch(() => {});
    };
    setInterval(check, 30 * 60 * 1000);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
  },
});

// First visit: show "Saving for offline… 40%" while the books download.
let savingDone = false;
async function watchSaving(reg) {
  if (navigator.serviceWorker.controller || !reg.installing || !window.caches) return; // already saved before
  const urls = bookList.map((id) => new URL(`books/${id}.json`, location.origin + import.meta.env.BASE_URL).href);
  let shown = -1;
  while (!savingDone && reg.installing) {
    let have = 0;
    for (const name of await caches.keys()) {
      if (!name.includes('precache')) continue;
      const keys = await (await caches.open(name)).keys();
      const saved = new Set(keys.map((r) => r.url.split('?')[0]));
      have = urls.filter((u) => saved.has(u)).length;
    }
    const pct = Math.round((have / Math.max(urls.length, 1)) * 100);
    if (pct !== shown && !savingDone) toast(`Saving books for offline… ${pct}%`, { stay: true });
    shown = pct;
    await new Promise((ok) => setTimeout(ok, 600));
  }
  // Stopped without finishing (e.g. the internet dropped): hide the note; it tries again next visit.
  if (!savingDone && toastEl.textContent.startsWith('Saving books')) hideToast();
}

// Ask the browser to keep our saved books, highlights and bookmark,
// even when the phone is low on space. Asked once you use the app for real
// (opened from the Home Screen, or after a highlight or bookmark).
let askedKeep = false;
function keepData() {
  if (askedKeep || !navigator.storage?.persist) return;
  if (!standalone && !store.get('highlightsUsed', false)) return;
  askedKeep = true;
  navigator.storage.persisted().then((yes) => yes || navigator.storage.persist()).catch(() => {});
}
keepData();

// iPhone/iPad in Safari: a one-time tip to add the app to the Home Screen.
// Safari can clear a site's saved data after 7 days without a visit; a Home Screen app keeps it.
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (isIOS && !standalone && !store.get('homeTipSeen', false) && store.get('lastRead', null)) {
  setTimeout(() => {
    store.set('homeTipSeen', true);
    toast('Tip: tap Share, then “Add to Home Screen” to keep the Bible saved offline.', {
      label: 'Got it',
      stay: true,
      onClick: () => {},
    });
  }, 4000);
}

// ---------- haptics ----------
// A tiny buzz when you tap a button or tile.
// Android: navigator.vibrate. iPhone (iOS 18+): tapping a hidden switch makes the phone tick.
let tick;
function buzz() {
  if (navigator.vibrate) return navigator.vibrate(8);
  if (!tick) {
    tick = document.createElement('label');
    tick.setAttribute('aria-hidden', 'true');
    tick.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none';
    tick.innerHTML = '<input type="checkbox" switch tabindex="-1">';
    document.body.append(tick);
  }
  tick.click();
}
document.addEventListener(
  'click',
  (e) => {
    if (!haptics || !e.isTrusted || e.target.closest('[data-haptics]')) return;
    if (e.target.closest('button, a[href], .tile, [role="button"]')) buzz();
  },
  true,
);

// Refresh button: get the newest version (code, look and books), then reload the page.
// It waits until the new version is fully downloaded, so the reload really shows it.
async function refreshApp(btn) {
  btn.classList.add('spin');
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      if (!reg.waiting && navigator.onLine) await reg.update();
      const nw = reg.installing;
      if (nw) {
        toast('Getting the new version…', { stay: true });
        await new Promise((ok) => {
          nw.addEventListener('statechange', () => nw.state !== 'installing' && ok());
          setTimeout(ok, 60 * 1000);
        });
      }
      if (reg.waiting) {
        // Switch to the new version, then reload once it has taken over.
        navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        setTimeout(() => location.reload(), 4000); // just in case
        return;
      }
    }
  } catch {}
  location.reload();
}

// ---------- router ----------
async function route() {
  hideBar();
  if (cleanup) cleanup();
  cleanup = null;
  document.body.classList.remove('reading');
  progress.style.transform = 'scaleX(0)';
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  document.body.classList.remove('bar-hidden', 'where-on');
  if (parts[0] === 'search') return searchPage(decodeURIComponent(parts[1] || '')), window.scrollTo({ top: 0 });
  const [bookId, chap, mode, verse] = parts;
  const book = bookId && findBook(bookId);
  if (!book || !available.has(book.id)) return booksPage(), window.scrollTo({ top: 0 });
  const n = Number(chap);
  if (!n || n < 1 || n > book.chapters) return chaptersPage(book), window.scrollTo({ top: 0 });
  if (mode !== 'read') return versesPage(book, n).then(() => window.scrollTo({ top: 0 }));
  return readPage(book, n, Number(verse) || 0);
}

window.addEventListener('hashchange', route);

route();
