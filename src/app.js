import { SECTIONS, BOOKS, findBook, chapterPath } from './books.js';
import { drawIcons, icon } from './icons.js';

// Pages (in the address bar after #):
//   #/                      book tiles
//   #/genesis               chapter tiles
//   #/genesis/1             verse tiles
//   #/genesis/1/read        chapter text
//   #/genesis/1/read/5      chapter text, jump to verse 5

const app = document.getElementById('app');
const topTitle = document.getElementById('top-title');
const backBtn = document.getElementById('back-btn');
const tools = document.getElementById('top-tools');

const available = new Set(); // book ids that have files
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
let bookmark = store.get('bookmark', null); // { book, ch, v }
let theme = store.get('theme', 'system'); // 'system' | 'light' | 'dark'
let menuReading = false; // is the … menu showing reading options?

// ---------- dark mode ----------
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const dark = theme === 'dark' || (theme === 'system' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#121212' : '#ffffff');
}
applyTheme();
darkQuery.addEventListener('change', applyTheme);

// ---------- helpers ----------
// Quiet Motion loader: a breathing dot and a flowing line.
const LOADING = `<div class="loading" role="status" aria-label="Loading"><i class="dot"></i><div class="line"></div></div>`;

const esc = (s) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const inline = (s) => esc(s).replace(/\*(?!\*)([^*]+)\*/g, '<em>$1</em>').replace(/\n/g, '<br>');

function setTop(title, backHref, toolsHtml = '') {
  topTitle.textContent = title;
  backBtn.hidden = !backHref;
  if (backHref) backBtn.href = backHref;
  tools.innerHTML = toolsHtml;
  drawIcons(tools);
  document.title = title === 'Bible' ? 'Simplified Bible' : `${title} · Simplified Bible`;
}

function render(html) {
  app.innerHTML = html;
  drawIcons(app);
  app.classList.remove('enter');
  void app.offsetWidth; // restart the fade-in
  app.classList.add('enter');
}

let toastTimer;
// toast('Saved') or toast('New version', { label: 'Refresh', onClick, stay: true })
function toast(text, action) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  el.textContent = text;
  if (action) {
    const btn = document.createElement('button');
    btn.textContent = action.label;
    btn.onclick = () => {
      el.hidden = true;
      action.onClick();
    };
    el.append(btn);
  }
  el.hidden = false;
  clearTimeout(toastTimer);
  if (!action?.stay) toastTimer = setTimeout(() => (el.hidden = true), 1800);
}

const bookmarkLabel = (bm) => `${findBook(bm.book)?.name ?? bm.book} ${bm.ch}:${bm.v}`;
const bookmarkHref = (bm) => `#/${bm.book}/${bm.ch}/read/${bm.v}`;

// ---------- find which books have files ----------
async function checkBooks() {
  if (!navigator.onLine) {
    store.get('books', []).forEach((id) => available.add(id));
    if (available.size) return;
  }
  let online = false;
  await Promise.all(
    BOOKS.map(async (book) => {
      try {
        const res = await fetch(chapterPath(book, 1), { method: 'HEAD' });
        online = true;
        if (res.ok) available.add(book.id);
      } catch {}
    }),
  );
  // Offline? Use the list from last time.
  if (online) store.set('books', [...available]);
  else store.get('books', []).forEach((id) => available.add(id));
}

// The chapter after this one: same book, or chapter 1 of the next added book.
function nextChapter(book, n) {
  if (n < book.chapters) return { book, n: n + 1 };
  const i = BOOKS.indexOf(book);
  const next = BOOKS.slice(i + 1).find((b) => available.has(b.id));
  return next ? { book: next, n: 1 } : null;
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
  for (const p of paras) {
    // split gives: [textBefore, num, text, num, text, ...]
    const bits = p.split(/\*\*\s*(\d+)\s*\*\*/);
    const parts = [];
    if (bits[0].trim()) parts.push({ verse: current, text: bits[0].trim(), start: false });
    for (let i = 1; i < bits.length; i += 2) {
      current = Number(bits[i]);
      maxVerse = Math.max(maxVerse, current);
      parts.push({ verse: current, text: (bits[i + 1] || '').trim(), start: true });
    }
    // A paragraph with line breaks, or one that starts mid-verse, is a poem.
    const poem = !/^\*\*\s*\d/.test(p) || p.includes('\n');
    out.push({ parts, poem });
  }
  return { paras: out, verses: maxVerse };
}

async function loadChapter(book, n) {
  const key = `${book.id}/${n}`;
  if (cache.has(key)) return cache.get(key);
  const res = await fetch(chapterPath(book, n));
  if (!res.ok) throw new Error('missing');
  const data = parseChapter(await res.text());
  cache.set(key, data);
  return data;
}

// One chapter: its title and its text.
function textHtml(ch) {
  return ch.paras
    .map(
      (p) =>
        `<p class="para${p.poem ? ' poem' : ''}">${p.parts
          .map(
            (part) =>
              `<span class="v" data-v="${part.verse}">${
                part.start ? `<sup class="vn">${part.verse}</sup>` : ''
              }${inline(part.text)}</span>`,
          )
          .join(' ')}</p>`,
    )
    .join('');
}

function chapterHtml(book, n, ch) {
  return `
    <section class="chap" data-book="${book.id}" data-ch="${n}">
      <header class="read-head">
        <p class="kicker">${icon('book-open', 16)}<span>${book.name}</span></p>
        <h1>Chapter ${n}</h1>
      </header>
      <div class="text">${textHtml(ch)}</div>
    </section>`;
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
  setTop('Bible', null, moreMenuHtml(false));
  const sections = SECTIONS.map(
    (s) => `
      <section class="group">
        <h2 class="group-title">${icon('library', 18)}<span>${s.title}</span></h2>
        <div class="grid books">
          ${s.books
            .map((b) =>
              available.has(b.id)
                ? `<a class="tile" href="#/${b.id}" title="${b.name}" aria-label="${b.name}">${b.abbr}</a>`
                : `<span class="tile off" title="${b.name} (not added yet)" aria-label="${b.name}, not added yet">${b.abbr}</span>`,
            )
            .join('')}
        </div>
      </section>`,
  ).join('');
  const resume =
    bookmark && available.has(bookmark.book)
      ? `<a class="wide-btn resume" href="${bookmarkHref(bookmark)}">${icon('bookmark-check')}<span>Continue reading · ${bookmarkLabel(bookmark)}</span></a>`
      : '';
  render(`
    <header class="hero">
      <h1>Simplified Bible</h1>
    </header>
    ${resume}
    ${sections}
    <p class="note">${icon('lock', 14)}<span>Faded tiles are books that are not added yet.</span></p>
  `);
}

function chaptersPage(book) {
  setTop(book.name, '#/', moreMenuHtml(false));
  const tiles = Array.from(
    { length: book.chapters },
    (_, i) => `<a class="tile num" href="#/${book.id}/${i + 1}">${i + 1}</a>`,
  ).join('');
  render(`
    <header class="hero">
      <h1>${book.name}</h1>
    </header>
    <div class="grid nums">${tiles}</div>
  `);
}

async function versesPage(book, n) {
  setTop(`${book.name} ${n}`, `#/${book.id}`, moreMenuHtml(false));
  render(LOADING);
  let ch;
  try {
    ch = await loadChapter(book, n);
  } catch {
    return missingPage(book, n);
  }
  const tiles = Array.from(
    { length: ch.verses },
    (_, i) => `<a class="tile num" href="#/${book.id}/${n}/read/${i + 1}">${i + 1}</a>`,
  ).join('');
  render(`
    <header class="hero">
      <h1>${book.name} ${n}</h1>
    </header>
    <a class="wide-btn" href="#/${book.id}/${n}/read">${icon('book-open-text')}<span>Read whole chapter</span></a>
    <div class="grid nums">${tiles}</div>
  `);
}

// ---------- the "More" menu (…) ----------
function moreMenuHtml(reading = menuReading) {
  menuReading = reading;
  const themeBtn = (value, ic, label) =>
    `<button data-theme-set="${value}" aria-pressed="${theme === value}" aria-label="${label}" title="${label}">${icon(ic, 16)}</button>`;
  return `
    <div class="more">
      <button class="icon-btn" id="more-btn" aria-label="More options" title="More options" aria-haspopup="true" aria-expanded="false">${icon('ellipsis')}</button>
      <div class="more-panel" id="more-panel" hidden>
        <div class="more-row">
          <span class="lbl">${icon(theme === 'dark' ? 'moon' : theme === 'light' ? 'sun' : 'monitor', 18)}<span>Theme</span></span>
          <span class="seg" role="group" aria-label="Theme">
            ${themeBtn('system', 'monitor', 'Match my device')}${themeBtn('light', 'sun', 'Light')}${themeBtn('dark', 'moon', 'Dark')}
          </span>
        </div>
        ${
          reading
            ? `<div class="more-row">
          <span class="lbl">${icon('a-arrow-up', 18)}<span>Text size</span></span>
          <span class="stepper">
            <button class="icon-btn sm" data-size-step="-1" aria-label="Smaller text">${icon('minus', 16)}</button>
            <output id="size-out">${SIZES[sizeIndex]}</output>
            <button class="icon-btn sm" data-size-step="1" aria-label="Bigger text">${icon('plus', 16)}</button>
          </span>
        </div>
        <label class="more-row">
          <span class="lbl">${icon('focus', 18)}<span>Focus mode</span></span>
          <input type="checkbox" class="switch" id="focus-switch" ${focusMode ? 'checked' : ''} />
        </label>
        <p class="more-hint">${
          focusMode
            ? 'One long read. Chapters keep coming as you scroll.'
            : 'Turn on for one long read with no verse numbers.'
        }</p>`
            : ''
        }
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
  const panel = document.getElementById('more-panel');
  const btn = document.getElementById('more-btn');
  if (!panel) return;
  panel.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
}

tools.addEventListener('click', (e) => {
  if (e.target.closest('#more-btn')) {
    setMenu(document.getElementById('more-panel').hidden);
    return;
  }
  const pick = e.target.closest('[data-theme-set]');
  if (pick) {
    theme = pick.dataset.themeSet;
    store.set('theme', theme);
    applyTheme();
    tools.innerHTML = moreMenuHtml();
    drawIcons(tools);
    setMenu(true);
    return;
  }
  const step = e.target.closest('[data-size-step]');
  if (step) {
    sizeIndex = Math.min(SIZES.length - 1, Math.max(0, sizeIndex + Number(step.dataset.sizeStep)));
    store.set('textSize', sizeIndex);
    applySize();
    document.getElementById('size-out').textContent = SIZES[sizeIndex];
    return;
  }
  if (e.target.closest('.more-row.link')) setMenu(false);
});

tools.addEventListener('change', (e) => {
  if (e.target.id !== 'focus-switch') return;
  focusMode = e.target.checked;
  store.set('focusMode', focusMode);
  route(); // redraw the chapter in the new mode
});

// close the menu when you click away or press Escape
document.addEventListener('click', (e) => {
  if (!e.target.closest('.more')) setMenu(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') setMenu(false);
});

// ---------- bookmark ----------
// Set from the highlight bar. A small ribbon shows next to the saved verse.
function setBookmark(bm) {
  bookmark = bm;
  if (bm) store.set('bookmark', bm);
  else localStorage.removeItem('bookmark');
  tools.innerHTML = moreMenuHtml(); // so "Go to bookmark" is up to date
  drawIcons(tools);
  app.querySelectorAll('.chap').forEach(paintBookmark);
}

function paintBookmark(section) {
  section.querySelectorAll('.bm-flag').forEach((f) => f.remove());
  if (!bookmark || keyOf(section) !== `${bookmark.book}/${bookmark.ch}`) return;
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
  setTop(`${book.name} ${n}`, `#/${book.id}/${n}`, moreMenuHtml(true));
  render(LOADING);
  let ch;
  try {
    ch = await loadChapter(book, n);
  } catch {
    return missingPage(book, n);
  }
  return focusMode ? focusRead(book, n, ch, verse) : normalRead(book, n, ch, verse);
}

// Normal mode: one chapter, verse numbers, arrows to the next chapter.
function normalRead(book, n, ch, verse) {
  const prev = n > 1 ? `#/${book.id}/${n - 1}/read` : null;
  const next = n < book.chapters ? `#/${book.id}/${n + 1}/read` : null;

  render(`
    <article class="reader">
      ${chapterHtml(book, n, ch)}
      <nav class="pager">
        ${prev ? `<a class="pg" href="${prev}">${icon('chevron-left')}<span>Chapter ${n - 1}</span></a>` : '<span></span>'}
        <a class="pg up" href="#top" data-top aria-label="Back to top" title="Back to top">${icon('arrow-up')}</a>
        ${next ? `<a class="pg" href="${next}"><span>Chapter ${n + 1}</span>${icon('chevron-right')}</a>` : '<span></span>'}
      </nav>
    </article>
  `);
  app.querySelectorAll('.chap').forEach(paintHighlights);

  if (verse) flashVerse(app, verse);
  else window.scrollTo({ top: 0 });
}

// Focus mode: one long scroll, no verse numbers, no arrows.
// The next chapter loads by itself when you get near the end.
function focusRead(book, n, ch, verse) {
  document.body.classList.add('focus-on');
  render(`
    <article class="reader focus" id="long">${chapterHtml(book, n, ch)}</article>
    <div class="sentinel" id="sentinel">${LOADING}</div>
  `);
  const long = document.getElementById('long');
  const sentinel = document.getElementById('sentinel');
  let last = { book, n };
  let busy = false;

  long.querySelectorAll('.chap').forEach(paintHighlights);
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
        long.insertAdjacentHTML('beforeend', chapterHtml(nxt.book, nxt.n, c));
        drawIcons(long);
        paintHighlights(long.lastElementChild);
        last = nxt;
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
  let lastY = scrollY;
  let ticking = false;
  let shown = `${book.id}/${n}`;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const y = scrollY;
      const down = y > lastY + 4;
      const up = y < lastY - 4;
      if (down && y > 89) {
        document.body.classList.add('bar-hidden');
        setMenu(false);
      } else if (up || y <= 89) {
        document.body.classList.remove('bar-hidden');
      }
      lastY = y;

      const current = [...long.querySelectorAll('.chap')].filter((c) => c.getBoundingClientRect().top < 144).pop();
      if (!current) return;
      const key = `${current.dataset.book}/${current.dataset.ch}`;
      if (key === shown) return;
      shown = key;
      const b = findBook(current.dataset.book);
      topTitle.textContent = `${b.name} ${current.dataset.ch}`;
      document.title = `${b.name} ${current.dataset.ch} · Simplified Bible`;
      backBtn.href = `#/${b.id}/${current.dataset.ch}`;
      history.replaceState(null, '', `#/${b.id}/${current.dataset.ch}/read`);
    });
  };
  addEventListener('scroll', onScroll, { passive: true });

  cleanup = () => {
    io.disconnect();
    removeEventListener('scroll', onScroll);
    document.body.classList.remove('focus-on', 'bar-hidden');
  };
}

function missingPage(book, n) {
  render(`
    <header class="hero">
      <h1>${book.name} ${n}</h1>
      <p class="sub">${icon('lock', 18)}<span>This chapter is not added yet.</span></p>
    </header>
    <a class="wide-btn" href="#/${book.id}">${icon('arrow-left')}<span>Back to chapters</span></a>
  `);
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

let current = null; // { section, s, e, active, fromMark }

// all text pieces in a chapter, skipping verse numbers
function textNodes(textEl) {
  const out = [];
  const walker = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT);
  for (let node; (node = walker.nextNode()); ) {
    if (!node.parentElement.closest('.vn')) out.push(node);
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
  section.querySelector('.text').innerHTML = textHtml(ch);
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
  let top = rect.top - h - 8;
  if (top < 63) top = rect.bottom + 8; // not enough room above: show below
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

// Arrow keys: ← → go to the last / next chapter (normal reading mode).
document.addEventListener('keydown', (e) => {
  if (focusMode || e.altKey || e.ctrlKey || e.metaKey || e.target.closest('input, textarea')) return;
  const pg = e.key === 'ArrowLeft' ? app.querySelector('.pager > a.pg:first-child')
    : e.key === 'ArrowRight' ? app.querySelector('.pager > a.pg:last-child')
    : null;
  if (pg && !pg.classList.contains('up')) location.hash = pg.getAttribute('href');
});

// ---------- install + offline (Workbox service worker) ----------
async function setupOffline() {
  if (!('serviceWorker' in navigator)) return;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    location.reload();
  });
  try {
    const reg = await navigator.serviceWorker.register('sw.js');
    const offerUpdate = (worker) =>
      toast('A new version is ready.', {
        label: 'Refresh',
        stay: true,
        onClick: () => worker.postMessage({ type: 'SKIP_WAITING' }),
      });
    if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(worker);
      });
    });
    await navigator.serviceWorker.ready;
    saveBooksForOffline();
  } catch (err) {
    console.warn('Offline mode is off:', err);
  }
}

// Quietly save every chapter once, so the whole Bible works offline.
// Runs again only when a new book is added.
async function saveBooksForOffline() {
  const list = [...available].sort().join(',');
  if (!list || store.get('savedOffline', '') === list) return;
  const urls = BOOKS.filter((b) => available.has(b.id)).flatMap((b) =>
    Array.from({ length: b.chapters }, (_, i) => chapterPath(b, i + 1)),
  );
  let failed = 0;
  for (let i = 0; i < urls.length; i += 8) {
    await new Promise((r) => (window.requestIdleCallback || setTimeout)(r));
    const res = await Promise.all(urls.slice(i, i + 8).map((u) => fetch(u).then(() => true, () => false)));
    failed += res.filter((ok) => !ok).length;
  }
  if (!failed) store.set('savedOffline', list);
}

// ---------- router ----------
async function route() {
  hideBar();
  if (cleanup) cleanup();
  cleanup = null;
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [bookId, chap, mode, verse] = parts;
  const book = bookId && findBook(bookId);
  if (!book || !available.has(book.id)) return booksPage(), window.scrollTo({ top: 0 });
  const n = Number(chap);
  if (!n || n < 1 || n > book.chapters) return chaptersPage(book), window.scrollTo({ top: 0 });
  if (mode !== 'read') return versesPage(book, n).then(() => window.scrollTo({ top: 0 }));
  return readPage(book, n, Number(verse) || 0);
}

window.addEventListener('hashchange', route);
drawIcons(document.querySelector('.topbar'));
app.innerHTML = LOADING;
checkBooks().then(() => {
  route();
  setupOffline();
});
