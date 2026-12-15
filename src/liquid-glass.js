/*! Liquid Glass UI 1.0 — Kyle's glass kit, trimmed for the Bible app. MIT License.
 *
 * What is here (from the kit):
 *   - the glass material: a bent, frosted backdrop with a tint, a bevel, a rim of light and a glow
 *     (Chrome/Edge/Android bend what is behind; Safari and Firefox get the frosted look)
 *   - springs, the "press" grow + glow, and squash-and-stretch
 *   - switch, slider, segmented control and a menu that grows out of its button
 *
 * The kit's mirror engine, sheets, alerts, Control Center slider and the WebGL melt demo are left
 * out: the app has no pictures behind its glass, so they would only add weight.
 */
const W = window;
const D = document;
const ROOT = D.documentElement;
const NS = 'http://www.w3.org/2000/svg';
const RM = W.matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const UA = navigator.userAgent;

/* ---------- What can this browser do? ---------- */
// Only Chromium can run an SVG filter on what is *behind* an element.
export const chromium = /(?:Chrome|Chromium)\/\d+/.test(UA) && !/CriOS|FxiOS|EdgiOS/.test(UA);
// Kyle (2026-12-15): "No more live glass, just frosted please."
// So every browser uses the frosted look. To bring the bent "live" glass back on Chrome,
// change false to: chromium && !!(W.CSS && CSS.supports('backdrop-filter', 'url(#a)'))
export const canLive = false;

/* ---------- One frame loop for every spring and job ---------- */
const springs = new Set();
const jobs = new Map();
let raf = 0;
let last = 0;
function frame(now) {
  const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
  last = now;
  springs.forEach((s) => s._step(dt));
  const run = [...jobs.values()];
  jobs.clear();
  run.forEach((f) => f(now));
  if (springs.size || jobs.size) raf = requestAnimationFrame(frame);
  else {
    raf = 0;
    last = 0;
  }
}
const kick = () => {
  if (!raf) raf = requestAnimationFrame(frame);
};
const later = (key, fn) => {
  jobs.set(key, fn);
  kick();
};

/* ---------- Spring (Apple style: response + damping ratio) ---------- */
export class Spring {
  constructor(v = 0, o = {}) {
    this.value = this.target = v;
    this.velocity = 0;
    this.response = o.response ?? 0.35;
    this.damping = o.damping ?? 1;
    this.precision = o.precision ?? 0.001;
    this.onUpdate = o.onUpdate;
    this.onRest = o.onRest;
  }
  get moving() {
    return springs.has(this);
  }
  to(t, o) {
    if (o) {
      if (o.response != null) this.response = o.response;
      if (o.damping != null) this.damping = o.damping;
      if (o.velocity != null) this.velocity = o.velocity;
    }
    this.target = t;
    if (RM.matches) {
      this.jump(t);
      this.onRest && this.onRest(this);
      return this;
    }
    springs.add(this);
    kick();
    return this;
  }
  jump(v) {
    this.value = this.target = v;
    this.velocity = 0;
    springs.delete(this);
    this.onUpdate && this.onUpdate(v, this);
    return this;
  }
  _step(dt) {
    const w = (2 * Math.PI) / Math.max(0.02, this.response);
    const k = w * w;
    const c = 2 * this.damping * w;
    let n = Math.max(1, Math.ceil(dt * 240));
    const h = dt / n;
    const t = this.target;
    let x = this.value;
    let v = this.velocity;
    while (n--) {
      v += (-k * (x - t) - c * v) * h;
      x += v * h;
    }
    const p = this.precision;
    if (Math.abs(x - t) < p && Math.abs(v) < p * 12) {
      this.value = t;
      this.velocity = 0;
      springs.delete(this);
      this.onUpdate && this.onUpdate(t, this);
      this.onRest && this.onRest(this);
      return;
    }
    this.value = x;
    this.velocity = v;
    this.onUpdate && this.onUpdate(x, this);
  }
}

/* ---------- Gesture helpers ---------- */
export class Tracker {
  // remembers the last 100 ms of pointer moves to measure speed
  constructor() {
    this.s = [];
  }
  add(x, y, t = performance.now()) {
    this.s.push([x, y, t]);
    while (this.s.length > 2 && t - this.s[0][2] > 100) this.s.shift();
  }
  velocity() {
    const s = this.s;
    if (s.length < 2) return [0, 0];
    const a = s[0];
    const b = s[s.length - 1];
    const dt = (b[2] - a[2]) / 1000;
    return dt > 0.002 ? [(b[0] - a[0]) / dt, (b[1] - a[1]) / dt] : [0, 0];
  }
  reset() {
    this.s.length = 0;
  }
}
// the further past an edge, the less it follows (iOS rubber band)
export const rubberband = (o, dim, c = 0.55) => (o * dim * c) / (dim + c * Math.abs(o));
// where a flick would come to rest (Apple's deceleration rate)
export const project = (v, d = 0.998) => ((v / 1000) * d) / (1 - d);

// squash and stretch along the direction of movement, like a drop of water
export function stretch(el, o = {}) {
  const max = o.max ?? 0.3;
  const gain = o.gain ?? 1 / 2400;
  let ang = 0;
  const amt = new Spring(0, {
    response: 0.4,
    damping: 0.5,
    precision: 0.0004,
    onUpdate: (a) => {
      if (Math.abs(a) < 0.0006) {
        el.style.transform = '';
        return;
      }
      const s = (1 + a).toFixed(4);
      const q = (1 / (1 + a)).toFixed(4);
      el.style.transform =
        o.axis === 'x' ? `scale(${s},${q})` : o.axis === 'y' ? `scale(${q},${s})` : `rotate(${ang}rad) scale(${s},${q}) rotate(${-ang}rad)`;
    },
  });
  return {
    feed(vx, vy) {
      const sp = Math.hypot(vx, vy);
      if (sp > 40) ang = Math.atan2(vy, vx);
      amt.to(Math.min(max, sp * gain), { response: 0.16, damping: 1 });
    },
    release() {
      amt.to(0, { response: 0.5, damping: 0.42 });
    },
    spring: amt,
  };
}

/* ---------- Light: one direction for all glass ---------- */
// The rim light turns to face your finger or mouse.
const light = { x: -0.55, y: -0.83 };
const lightJob = () => later('light', writeLight);
const LX = new Spring(light.x, { response: 0.7, precision: 0.0005, onUpdate: lightJob });
const LY = new Spring(light.y, { response: 0.7, precision: 0.0005, onUpdate: lightJob });
function writeLight() {
  let x = LX.value;
  let y = LY.value;
  const m = Math.hypot(x, y) || 1;
  x /= m;
  y /= m;
  light.x = x;
  light.y = y;
  lightVals = [x.toFixed(3), y.toFixed(3), (Math.atan2(x, -y) * 57.2958).toFixed(1) + 'deg'];
  lit.forEach(paintLight);
  for (const g of grids) paintLight(g);
}
// Speed: the light is written ONLY on the glass and on the tile grids, not on the whole page.
// (Setting it on <html> made the browser re-check every word of a chapter on every mouse move.)
let lightVals = null;
const lit = new Set(); // glass elements
const grids = D.getElementsByClassName('grid'); // tile grids (live list, always up to date)
function paintLight(el) {
  if (!lightVals) return;
  const s = el.style;
  s.setProperty('--lg-lx', lightVals[0]);
  s.setProperty('--lg-ly', lightVals[1]);
  s.setProperty('--lg-angle', lightVals[2]);
}
function aim(px, py) {
  let dx = px - W.innerWidth / 2;
  let dy = py - W.innerHeight * 0.4;
  const m = Math.hypot(dx, dy);
  if (m < 2) return;
  dx /= m;
  dy /= m;
  LX.to(dx * 0.7 - 0.105);
  LY.to(dy * 0.7 - 0.28); // lean toward "from above"
}
W.addEventListener('pointermove', (e) => aim(e.clientX, e.clientY), { passive: true });
W.addEventListener('pointerdown', (e) => aim(e.clientX, e.clientY), { passive: true });
writeLight();

/* ---------- Bend profiles: the shape of the glass rim ---------- */
const PROFILES = {
  squircle: (t) => Math.pow(1 - Math.pow(1 - t, 4), 0.25),
  circle: (t) => Math.sqrt(1 - (1 - t) * (1 - t)),
  lip: (t) => {
    const c = Math.pow(1 - Math.pow(1 - Math.min(1, t * 2), 4), 0.25);
    const s = t < 0.5 ? 0 : (t - 0.5) * 2;
    return c * (1 - 0.32 * s * s * (3 - 2 * s));
  },
};
const luts = new Map();
// For each spot on the rim: how far a ray of light shifts after it enters the glass (Snell's law, n = 1.5).
function getLUT(name) {
  let l = luts.get(name);
  if (l) return l;
  const f = PROFILES[name] || PROFILES.squircle;
  const N = 256;
  const e = 1 / N;
  let max = 0;
  l = new Float32Array(N + 1);
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = Math.max(0, t - e);
    const b = Math.min(1, t + e);
    const slope = (f(b) - f(a)) / (b - a);
    const th = Math.atan(Math.abs(slope));
    const ph = Math.asin(Math.sin(th) / 1.5);
    const d = (0.35 + f(t)) * Math.tan(th - ph) * Math.sign(slope);
    l[i] = d;
    if (Math.abs(d) > max) max = Math.abs(d);
  }
  for (let i = 0; i <= N; i++) l[i] /= max || 1;
  luts.set(name, l);
  return l;
}
// bend vector at one point of a rounded box (x, y in CSS px)
function fieldAt(p, lut, x, y, out) {
  const cx = p.w / 2;
  const cy = p.h / 2;
  const px = x - cx;
  const py = y - cy;
  const r = p.r;
  const qx = Math.abs(px) - (cx - r);
  const qy = Math.abs(py) - (cy - r);
  let dist;
  let nx;
  let ny;
  if (qx > 0 && qy > 0) {
    const l = Math.sqrt(qx * qx + qy * qy);
    dist = r - l;
    nx = qx / l;
    ny = qy / l;
  } else if (qx > qy) {
    dist = r - qx;
    nx = 1;
    ny = 0;
  } else {
    dist = r - qy;
    nx = 0;
    ny = 1;
  }
  if (px < 0) nx = -nx;
  if (py < 0) ny = -ny;
  let dx = 0;
  let dy = 0;
  if (dist > 0 && dist < p.bezel) {
    const t = (dist / p.bezel) * 256;
    const i = t | 0;
    const f = t - i;
    const m = (lut[i] * (1 - f) + lut[Math.min(256, i + 1)] * f) * p.bend;
    dx = -nx * m;
    dy = -ny * m; // look inward
  }
  if (p.zoom) {
    dx -= px * p.zoom;
    dy -= py * p.zoom;
  }
  out[0] = dx;
  out[1] = dy;
  return dist;
}
// the bend map as an image: red = move sideways, green = move up/down, gray = stay
const mapC = D.createElement('canvas');
const mapX = mapC.getContext('2d');
function makeMap(p) {
  const w = Math.max(1, Math.round(p.w));
  const h = Math.max(1, Math.round(p.h));
  const lut = getLUT(p.profile);
  const vx = new Float32Array(w * h);
  const vy = new Float32Array(w * h);
  const v = [0, 0];
  let max = 0.5;
  for (let j = 0, k = 0; j < h; j++)
    for (let i = 0; i < w; i++, k++) {
      fieldAt(p, lut, i + 0.5, j + 0.5, v);
      vx[k] = v[0];
      vy[k] = v[1];
      const a = Math.max(Math.abs(v[0]), Math.abs(v[1]));
      if (a > max) max = a;
    }
  mapC.width = w;
  mapC.height = h;
  const img = mapX.createImageData(w, h);
  const d = img.data;
  const s = 127.5 / max;
  for (let k = 0, o = 0; k < w * h; k++, o += 4) {
    d[o] = 127.5 + vx[k] * s;
    d[o + 1] = 127.5 + vy[k] * s;
    d[o + 2] = 128;
    d[o + 3] = 255;
  }
  mapX.putImageData(img, 0, 0);
  return { url: mapC.toDataURL(), max };
}

// Speed: buttons of the same size share one bend map, so a page redraw does not
// build (and PNG-encode) the same map again. Keeps the last 24.
const mapCache = new Map();
function cachedMap(key, p) {
  let m = mapCache.get(key);
  if (m) {
    mapCache.delete(key);
  } else {
    m = makeMap(p);
    if (mapCache.size >= 24) mapCache.delete(mapCache.keys().next().value);
  }
  mapCache.set(key, m);
  return m;
}

const LOOK = 0.1; // 0 = clear, 1 = tinted (the kit's "Tint" slider)
const blurOf = (p) => p.frost + LOOK * 7;
let uid = 0;
let defsEl = null;
const registry = new Map();
const defs = () => {
  if (!defsEl) {
    const s = D.createElementNS(NS, 'svg');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('width', '0');
    s.setAttribute('height', '0');
    s.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    defsEl = D.createElementNS(NS, 'defs');
    s.appendChild(defsEl);
    D.body.appendChild(s);
  }
  return defsEl;
};
const cm = (i, v, r) => `<feColorMatrix in="${i}" type="matrix" values="${v}" result="${r}"/>`;

/* ---------- Glass: one element of glass ---------- */
class Glass {
  constructor(el) {
    this.el = el;
    this.id = ++uid;
    this.mode = '';
    this.p = null;
    el.classList.add('lg');
    const fx = D.createElement('span');
    fx.className = 'lg-fx';
    fx.setAttribute('aria-hidden', 'true');
    fx.innerHTML =
      '<span class="lg-fx__tint"></span><span class="lg-fx__bevel"></span><span class="lg-fx__rim"></span><span class="lg-fx__glow"></span>';
    el.insertBefore(fx, el.firstChild);
    this.fx = fx;
    registry.set(el, this);
    lit.add(el);
    paintLight(el);
    if (el.hasAttribute('data-lg-press')) press(this);
    ro.observe(el);
    this.refresh(true);
  }
  params() {
    const el = this.el;
    const cs = getComputedStyle(el);
    const num = (n, d) => {
      const v = parseFloat(cs.getPropertyValue(n));
      return isFinite(v) ? v : d;
    };
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const br = cs.borderTopLeftRadius;
    let r = parseFloat(br) || 0;
    if (br.indexOf('%') > -1) r = (r / 100) * Math.min(w, h);
    r = Math.min(r, w / 2, h / 2);
    let bezel = num('--lg-bezel', NaN);
    if (!isFinite(bezel)) bezel = clamp(Math.min(w, h) * 0.32, 6, 30);
    bezel = Math.max(1, Math.min(bezel, w / 2, h / 2));
    let bend = num('--lg-bend', NaN);
    if (!isFinite(bend)) bend = bezel * 0.9;
    return {
      w,
      h,
      r,
      bezel,
      bend,
      rainbow: num('--lg-rainbow', 0.3),
      frost: num('--lg-frost', 1.5),
      zoom: num('--lg-zoom', 0),
      sat: num('--lg-saturate', 1.5),
      profile: cs.getPropertyValue('--lg-profile').trim() || 'squircle',
    };
  }
  refresh(full) {
    if (!this.el.isConnected) return;
    const p = this.params();
    this.p = p;
    // While the glass moves or changes size, it uses the cheap frosted look (held);
    // the bent "live" look comes back once it stops. Bending every frame made animations lag.
    const m = canLive && !this.held && this.el.getAttribute('data-lg-mode') !== 'frost' ? 'live' : 'frost';
    if (m !== this.mode) {
      this.teardown();
      this.mode = m;
      this.el.setAttribute('data-lg-engine', m);
      full = true;
    }
    if (p.w && p.h) {
      if (m === 'live') this.live(full);
      else this.frost();
    }
  }
  scheduleRefresh() {
    if (this.held && this.mode === 'frost') return; // nothing to redo while moving
    later('r' + this.id, () => this.refresh());
  }
  hold(on) {
    if (!canLive || this.held === on) return;
    this.held = on;
    this.refresh(true);
  }
  // Live engine: an SVG filter bends whatever is behind the glass (Chromium only).
  live(full) {
    const p = this.p;
    let f = this.filter;
    if (!f) {
      f = D.createElementNS(NS, 'filter');
      f.id = 'lgf' + this.id;
      [
        ['x', '0'],
        ['y', '0'],
        ['width', '100%'],
        ['height', '100%'],
        ['color-interpolation-filters', 'sRGB'],
      ].forEach((a) => f.setAttribute(a[0], a[1]));
      defs().appendChild(f);
      this.filter = f;
      full = true;
    }
    const key = [p.w, p.h, p.r, p.bezel, p.bend, p.zoom, p.profile].join(',');
    const now = performance.now();
    if (key !== this.mapKey) {
      if (mapCache.has(key) || full || !this.map || now - (this.mapT || 0) > 70) {
        this.map = cachedMap(key, p);
        this.mapKey = key;
        this.mapT = now;
      } else {
        clearTimeout(this.mapTO);
        this.mapTO = setTimeout(() => this.scheduleRefresh(), 90);
      }
    }
    const blur = blurOf(p);
    const k = p.rainbow * 0.16;
    const S = this.map.max * 2;
    const IN = blur > 0.05 ? 's' : 'SourceGraphic';
    const dm = (sc, res) =>
      `<feDisplacementMap in="${IN}" in2="m" scale="${sc.toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="${res}"/>`;
    let html =
      (blur > 0.05 ? `<feGaussianBlur in="SourceGraphic" stdDeviation="${blur.toFixed(2)}" result="s"/>` : '') +
      `<feImage href="${this.map.url}" x="0" y="0" width="${p.w}" height="${p.h}" preserveAspectRatio="none" result="m"/>`;
    html +=
      k > 0.001
        ? dm(S * (1 + k), 'dr') +
          cm('dr', '1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0', 'r') +
          dm(S, 'dg') +
          cm('dg', '0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0', 'g') +
          dm(S * (1 - k), 'db') +
          cm('db', '0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0', 'b') +
          '<feComposite in="r" in2="g" operator="arithmetic" k2="1" k3="1" result="rg"/><feComposite in="rg" in2="b" operator="arithmetic" k2="1" k3="1" result="d"/>'
        : dm(S, 'd');
    html += `<feColorMatrix in="d" type="saturate" values="${p.sat}"/>`;
    if (html !== this.fhtml) {
      f.innerHTML = html;
      this.fhtml = html;
    }
    const v = `url(#${f.id})`;
    if (this.el.style.backdropFilter !== v) {
      this.el.style.backdropFilter = v;
      this.el.style.webkitBackdropFilter = v;
    }
  }
  // Frost engine: blur, tint and shine with no bending (Safari, Firefox).
  frost() {
    const p = this.p;
    const v = `blur(${(blurOf(p) + 3).toFixed(1)}px) saturate(${p.sat})`;
    if (this.fv !== v) {
      this.fv = v;
      this.el.style.backdropFilter = v;
      this.el.style.webkitBackdropFilter = v;
    }
  }
  teardown() {
    if (this.filter) {
      this.filter.remove();
      this.filter = null;
      this.fhtml = '';
      this.mapKey = '';
      this.map = null;
    }
    this.fv = '';
    this.el.style.backdropFilter = this.el.style.webkitBackdropFilter = '';
  }
  destroy() {
    this.teardown();
    clearTimeout(this.mapTO);
    ro.unobserve(this.el);
    registry.delete(this.el);
    lit.delete(this.el);
    this.fx.remove();
    this.el.classList.remove('lg');
  }
}

const ro = new ResizeObserver((es) =>
  es.forEach((e) => {
    const g = registry.get(e.target);
    if (g) g.scheduleRefresh();
  }),
);
// The app re-checks its glass when you switch dark/light (the tint color changes).
new MutationObserver(() => registry.forEach((g) => g.scheduleRefresh())).observe(ROOT, {
  attributes: true,
  attributeFilter: ['data-theme'],
});

/* ---------- Touch: the glass grows and glows from your finger ---------- */
function press(g) {
  const el = g.el;
  const S = new Spring(1, {
    response: 0.3,
    damping: 0.6,
    precision: 0.0004,
    onUpdate: (v) => {
      el.style.scale = Math.abs(v - 1) < 0.0005 ? '' : v.toFixed(4);
    },
  });
  const G = new Spring(0, { response: 0.25, precision: 0.002, onUpdate: (v) => el.style.setProperty('--glow', v.toFixed(3)) });
  const amt = () => parseFloat(getComputedStyle(el).getPropertyValue('--lg-press')) || 1.06;
  const at = (e) => {
    const r = el.getBoundingClientRect();
    el.style.setProperty('--gx', (((e.clientX - r.left) / r.width) * 100).toFixed(1) + '%');
    el.style.setProperty('--gy', (((e.clientY - r.top) / r.height) * 100).toFixed(1) + '%');
  };
  let id = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    id = e.pointerId;
    at(e);
    S.to(amt(), { response: 0.22, damping: 0.65 });
    G.to(1, { response: 0.14 });
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId === id) at(e);
  });
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    S.to(1, { response: 0.42, damping: 0.48 });
    G.to(0, { response: 0.55 });
  };
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => el.addEventListener(t, up));
  el.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
      el.style.setProperty('--gx', '50%');
      el.style.setProperty('--gy', '50%');
      S.to(amt(), { response: 0.2 });
      G.to(0.8, { response: 0.12 });
      setTimeout(() => {
        S.to(1, { response: 0.42, damping: 0.48 });
        G.to(0, { response: 0.5 });
      }, 140);
    }
  });
}

export const add = (el) => (el ? registry.get(el) || new Glass(el) : null);
export const refresh = (el) => registry.get(el)?.refresh(true);

// Glass whose element left the page (the app redraws pages) is let go.
export function sweep() {
  registry.forEach((g, el) => {
    if (!el.isConnected) g.destroy();
  });
}

/* ---------- Parts ---------- */
// Switch: the knob turns into a clear lens while you hold it
export function switchUI(sw) {
  if (!sw || sw._lg) return sw && sw._lg;
  const knob = sw.querySelector('.lg-switch__knob');
  add(knob);
  const travel = () => sw.clientWidth - knob.offsetWidth - 4;
  let on = sw.getAttribute('aria-checked') === 'true';
  let id = null;
  let sx = 0;
  let s0 = 0;
  let moved = false;
  const X = new Spring(0, {
    response: 0.32,
    damping: 0.74,
    precision: 0.05,
    onUpdate: (v) => {
      knob.style.translate = v.toFixed(2) + 'px 0';
    },
  });
  const S = new Spring(1, {
    response: 0.28,
    damping: 0.6,
    precision: 0.0005,
    onUpdate: (v) => {
      knob.style.scale = Math.abs(v - 1) < 0.0005 ? '' : v.toFixed(4);
    },
  });
  const st = stretch(knob, { axis: 'x', max: 0.22 });
  const tr = new Tracker();
  X.jump(on ? travel() : 0);
  function set(v, vel = 0) {
    on = v;
    sw.setAttribute('aria-checked', String(v));
    X.to(v ? travel() : 0, { velocity: vel });
    sw.dispatchEvent(new Event('change', { bubbles: true }));
  }
  sw.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    id = e.pointerId;
    sw.setPointerCapture(id);
    sx = e.clientX;
    s0 = X.value;
    moved = false;
    tr.reset();
    tr.add(e.clientX, 0);
    sw.classList.add('is-lens');
    S.to(1.42, { response: 0.24, damping: 0.66 });
  });
  sw.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    tr.add(e.clientX, 0);
    const dx = e.clientX - sx;
    if (Math.abs(dx) > 3) moved = true;
    const T = travel();
    let x = s0 + dx;
    if (x < 0) x = -rubberband(-x, 30);
    else if (x > T) x = T + rubberband(x - T, 30);
    X.jump(x);
    st.feed(tr.velocity()[0], 0);
  });
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    tr.add(e.clientX, 0);
    const vx = tr.velocity()[0];
    set(moved ? X.value + project(vx) > travel() / 2 : !on, vx);
    st.release();
    S.to(1, { response: 0.36, damping: 0.55 });
    sw.classList.remove('is-lens');
  };
  sw.addEventListener('pointerup', up);
  sw.addEventListener('pointercancel', up);
  sw.addEventListener('click', (e) => {
    if (e.detail === 0) set(!on); // keyboard and screen readers
  });
  new ResizeObserver(() => X.jump(on ? travel() : 0)).observe(sw);
  return (sw._lg = {
    get on() {
      return on;
    },
    set: (v) => set(!!v),
  });
}

// Slider: the thumb becomes a magnifier while you drag
export function sliderUI(sl) {
  if (!sl || sl._lg) return sl && sl._lg;
  const thumb = sl.querySelector('.lg-slider__thumb');
  const fill = sl.querySelector('.lg-slider__fill');
  add(thumb);
  const min = +(sl.getAttribute('aria-valuemin') || 0);
  const max = +(sl.getAttribute('aria-valuemax') || 100);
  let val = +(sl.getAttribute('aria-valuenow') || 50);
  let id = null;
  const span = () => sl.clientWidth - thumb.offsetWidth;
  const P = new Spring(0, {
    response: 0.3,
    damping: 0.86,
    precision: 0.05,
    onUpdate: (x) => {
      thumb.style.translate = x.toFixed(2) + 'px 0';
      fill.style.width = Math.max(0, x + thumb.offsetWidth / 2).toFixed(1) + 'px';
    },
  });
  const S = new Spring(1, {
    response: 0.26,
    damping: 0.62,
    precision: 0.0005,
    onUpdate: (v) => {
      thumb.style.scale = Math.abs(v - 1) < 0.0005 ? '' : v.toFixed(4);
    },
  });
  const st = stretch(thumb, { axis: 'x', max: 0.2, gain: 1 / 3000 });
  const tr = new Tracker();
  const xOf = (v) => ((v - min) / (max - min)) * span();
  function set(v, emit = true) {
    val = clamp(Math.round(v), min, max);
    sl.setAttribute('aria-valuenow', val);
    if (emit) sl.dispatchEvent(new CustomEvent('input', { bubbles: true, detail: val }));
  }
  P.jump(xOf(val));
  const fromX = (cx) => {
    const r = sl.getBoundingClientRect();
    return ((cx - r.left - thumb.offsetWidth / 2) / span()) * (max - min) + min;
  };
  sl.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    id = e.pointerId;
    sl.setPointerCapture(id);
    tr.reset();
    tr.add(e.clientX, 0);
    sl.classList.add('is-lens');
    S.to(1.5, { response: 0.24, damping: 0.66 });
    set(fromX(e.clientX));
    P.to(xOf(val), { response: 0.22, damping: 0.9 });
  });
  sl.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    tr.add(e.clientX, 0);
    const raw = fromX(e.clientX);
    set(raw);
    const sp = span();
    let x = ((raw - min) / (max - min)) * sp;
    if (x < 0) x = -rubberband(-x, 24);
    else if (x > sp) x = sp + rubberband(x - sp, 24);
    P.jump(x);
    st.feed(tr.velocity()[0], 0);
  });
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    P.to(xOf(val), { response: 0.3, damping: 0.7 });
    st.release();
    S.to(1, { response: 0.36, damping: 0.55 });
    sl.classList.remove('is-lens');
  };
  sl.addEventListener('pointerup', up);
  sl.addEventListener('pointercancel', up);
  sl.addEventListener('keydown', (e) => {
    const step = Math.max(1, (max - min) / 20);
    const map = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step };
    if (e.key in map) {
      e.preventDefault();
      set(val + map[e.key]);
      P.to(xOf(val));
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      set(e.key === 'Home' ? min : max);
      P.to(xOf(val));
    }
  });
  new ResizeObserver(() => P.jump(xOf(val))).observe(sl);
  return (sl._lg = {
    get value() {
      return val;
    },
    set: (v) => {
      set(v, false);
      P.to(xOf(val));
    },
  });
}

// Segmented control: a glass pill that slides, stretches and turns into a lens when dragged
export function segmented(root, o = {}) {
  if (!root || root._lg) return root && root._lg;
  const items = [...root.querySelectorAll('[role=tab], [role=radio]')];
  const pill = root.querySelector('.lg-seg__pill');
  add(pill);
  let idx = Math.max(
    0,
    items.findIndex((b) => b.getAttribute('aria-selected') === 'true' || b.getAttribute('aria-checked') === 'true'),
  );
  let drag = false;
  let id = null;
  let sx = 0;
  let s0 = 0;
  let moved = false;
  const st = stretch(pill, { axis: 'x', max: 0.24, gain: 1 / 2600 });
  const tr = new Tracker();
  const S = new Spring(1, {
    response: 0.26,
    damping: 0.62,
    precision: 0.0005,
    onUpdate: (v) => {
      pill.style.scale = Math.abs(v - 1) < 0.0005 ? '' : v.toFixed(4);
    },
  });
  const xOf = (i) => items[i].offsetLeft + (items[i].offsetWidth - pill.offsetWidth) / 2;
  const X = new Spring(0, {
    response: 0.38,
    damping: 0.76,
    precision: 0.05,
    onUpdate: (v, s) => {
      pill.style.translate = v.toFixed(2) + 'px 0';
      if (!drag) st.feed(s.velocity, 0);
    },
    onRest: () => {
      if (!drag) st.release();
    },
  });
  const nearest = (x) => {
    let b = 0;
    let bd = 1e9;
    items.forEach((_, i) => {
      const d = Math.abs(xOf(i) - x);
      if (d < bd) {
        bd = d;
        b = i;
      }
    });
    return b;
  };
  const mark = (b, on) => b.setAttribute(b.getAttribute('role') === 'radio' ? 'aria-checked' : 'aria-selected', String(on));
  function layout() {
    pill.style.width = items[idx].offsetWidth + 'px';
    X.jump(xOf(idx));
  }
  function select(i, vel = 0, user = true) {
    i = clamp(i, 0, items.length - 1);
    const changed = i !== idx;
    idx = i;
    items.forEach((b, j) => {
      mark(b, j === i);
      b.tabIndex = j === i ? 0 : -1;
    });
    X.to(xOf(i), { velocity: vel });
    if (changed && user && o.onSelect) o.onSelect(i, items[i]);
  }
  function lens(onOff) {
    root.classList.toggle('is-lens', onOff);
    S.to(onOff ? o.lens || 1.14 : 1, onOff ? { response: 0.24, damping: 0.66 } : { response: 0.38, damping: 0.55 });
    pill.style.setProperty('--lg-zoom', onOff ? '0.14' : '');
    refresh(pill);
  }
  root.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    id = e.pointerId;
    sx = e.clientX;
    s0 = X.value;
    moved = false;
    tr.reset();
    tr.add(e.clientX, 0);
    const b = e.target.closest('[role=tab], [role=radio]');
    drag = b === items[idx];
    if (drag) {
      root.setPointerCapture(id);
      lens(true);
    }
  });
  root.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    tr.add(e.clientX, 0);
    if (Math.abs(e.clientX - sx) > 4) moved = true;
    if (!drag) return;
    const lo = xOf(0);
    const hi = xOf(items.length - 1);
    let x = s0 + e.clientX - sx;
    if (x < lo) x = lo - rubberband(lo - x, 50);
    else if (x > hi) x = hi + rubberband(x - hi, 50);
    X.jump(x);
    st.feed(tr.velocity()[0], 0);
    const n = nearest(x);
    items.forEach((b, j) => b.classList.toggle('is-near', j === n));
  });
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    tr.add(e.clientX, 0);
    const vx = tr.velocity()[0];
    if (drag) {
      drag = false;
      lens(false);
      st.release();
      items.forEach((b) => b.classList.remove('is-near'));
      select(nearest(X.value + project(vx) * 0.25), vx);
    } else if (!moved) {
      const b = e.target.closest('[role=tab], [role=radio]');
      if (b && items.includes(b)) select(items.indexOf(b));
    }
  };
  root.addEventListener('pointerup', up);
  root.addEventListener('pointercancel', up);
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[role=tab], [role=radio]');
    if (e.detail === 0 && b) select(items.indexOf(b));
  });
  root.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (d) {
      e.preventDefault();
      select(idx + d);
      items[idx].focus();
    }
  });
  items.forEach((b, j) => {
    b.tabIndex = j === idx ? 0 : -1;
  });
  layout();
  new ResizeObserver(layout).observe(root);
  return (root._lg = {
    select: (i, user = false) => select(i, 0, user),
    get index() {
      return idx;
    },
  });
}

// Menu: grows out of its button like one drop changing shape.
// place(w, h, button) says where the open menu goes (in the menu's parent's coordinates).
export function menu(btn, m, place) {
  add(m);
  const items = m.querySelector('.lg-menu__items');
  const host = m.parentElement;
  const keys = ['x', 'y', 'w', 'h', 'r'];
  const sp = {};
  const mid = ++uid;
  let open = false;
  const apply = () => {
    const s = m.style;
    s.left = sp.x.value.toFixed(1) + 'px';
    s.top = sp.y.value.toFixed(1) + 'px';
    s.width = Math.max(1, sp.w.value).toFixed(1) + 'px';
    s.height = Math.max(1, sp.h.value).toFixed(1) + 'px';
    s.borderRadius = Math.max(0, sp.r.value).toFixed(1) + 'px';
  };
  // the menu and the glass inside it (switch knob, slider thumb)
  const g = { hold: (on) => holdIn(m, on) };
  const done = () => {
    if (keys.some((k) => sp[k].moving)) return;
    g?.hold(false); // stopped: bend the glass again
    if (!open) {
      m.classList.remove('is-open');
      btn.style.opacity = '';
    }
  };
  keys.forEach((k) => {
    sp[k] = new Spring(0, { response: 0.4, damping: 0.8, precision: 0.1, onUpdate: () => later('m' + mid, apply), onRest: done });
  });
  const rel = (el) => {
    const a = el.getBoundingClientRect();
    const b = host.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    return { x: a.left + a.width / 2 - b.left - w / 2, y: a.top + a.height / 2 - b.top - h / 2, w, h };
  };
  function show() {
    if (open) return;
    open = true;
    g?.hold(true);
    const b = rel(btn);
    keys.forEach((k) => sp[k].jump(k === 'r' ? b.h / 2 : b[k]));
    apply();
    m.classList.add('is-open');
    btn.style.opacity = '0';
    btn.setAttribute('aria-expanded', 'true');
    const w = items.offsetWidth;
    const h = items.offsetHeight;
    const t = { ...place(w, h, b), w, h, r: 24 };
    items.style.transformOrigin = `${t.x + w / 2 < b.x + b.w / 2 ? 'right' : 'center'} ${t.y < b.y ? 'bottom' : 'top'}`;
    keys.forEach((k) => sp[k].to(t[k], { response: 0.42, damping: 0.78 }));
    requestAnimationFrame(() => m.classList.add('is-shown'));
  }
  function hide() {
    if (!open) return;
    open = false;
    m.classList.remove('is-shown');
    if (!btn.isConnected) return;
    g?.hold(true);
    const b = rel(btn);
    keys.forEach((k) => sp[k].to(k === 'r' ? b.h / 2 : b[k], { response: 0.34, damping: 0.92 }));
    btn.setAttribute('aria-expanded', 'false');
  }
  btn.setAttribute('aria-expanded', 'false');
  return {
    open: show,
    close: hide,
    get isOpen() {
      return open;
    },
  };
}

// While `el` slides or fades (a CSS transition on it), its glass (inside it, or itself)
// uses the cheap frosted look, and bends again when it stops. Used for the bottom bar
// and the top label, which slide away while you scroll.
export const holdIn = (el, on) => registry.forEach((g, gel) => el.contains(gel) && g.hold(on));
export function holdWhileMoving(el) {
  let n = 0;
  const set = (on) => holdIn(el, on);
  el.addEventListener('transitionrun', (e) => e.target === el && n++ === 0 && set(true));
  const off = (e) => e.target === el && n > 0 && --n === 0 && set(false);
  el.addEventListener('transitionend', off);
  el.addEventListener('transitioncancel', off);
}

// Turn every [data-lg] inside root into glass, and wire up switches, sliders and segmented controls.
export function init(root = D) {
  root.querySelectorAll('[data-lg]').forEach(add);
  for (const g of grids) paintLight(g); // new tiles get the light right away
  root.querySelectorAll('.lg-switch').forEach(switchUI);
  root.querySelectorAll('.lg-slider').forEach(sliderUI);
}
