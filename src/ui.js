/* UI parts for the Bible app: springs, a menu that grows out of its button, a switch,
 * a slider and a segmented control.
 *
 * Plain solid surfaces only (Kyle, 2026-12-15: "remove all liquid glass, just basic tiles").
 * No blur, no see-through layers, no moving light, no lens or squash effects:
 * every surface is a solid card drawn by plain CSS (see ui.css).
 */
const W = window;
const D = document;
const RM = W.matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
let uid = 0;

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

/* ---------- Surface: a solid card ---------- */
// Just a class: ui.css gives it a solid fill, a thin edge and a soft shadow.
// Pressing is plain CSS (:active), so no script runs per tap.
const registry = new Set();
export const add = (el) => {
  if (!el) return null;
  el.classList.add('lg');
  registry.add(el);
  return el;
};

// Forget surfaces whose element left the page (the app redraws pages).
export function sweep() {
  registry.forEach((el) => {
    if (!el.isConnected) registry.delete(el);
  });
}

/* ---------- Parts ---------- */
// Switch: drag the knob or tap to flip it
export function switchUI(sw) {
  if (!sw || sw._lg) return sw && sw._lg;
  const knob = sw.querySelector('.lg-switch__knob');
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
  });
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    tr.add(e.clientX, 0);
    const vx = tr.velocity()[0];
    set(moved ? X.value + project(vx) > travel() / 2 : !on, vx);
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

// Slider: drag the thumb, or use the arrow keys
export function sliderUI(sl) {
  if (!sl || sl._lg) return sl && sl._lg;
  const thumb = sl.querySelector('.lg-slider__thumb');
  const fill = sl.querySelector('.lg-slider__fill');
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
  });
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    P.to(xOf(val), { response: 0.3, damping: 0.7 });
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

// Segmented control: a solid pill that slides to the picked option (tap it or drag it)
export function segmented(root, o = {}) {
  if (!root || root._lg) return root && root._lg;
  const items = [...root.querySelectorAll('[role=tab], [role=radio]')];
  const pill = root.querySelector('.lg-seg__pill');
  let idx = Math.max(
    0,
    items.findIndex((b) => b.getAttribute('aria-selected') === 'true' || b.getAttribute('aria-checked') === 'true'),
  );
  let drag = false;
  let id = null;
  let sx = 0;
  let s0 = 0;
  let moved = false;
  const tr = new Tracker();
  const xOf = (i) => items[i].offsetLeft + (items[i].offsetWidth - pill.offsetWidth) / 2;
  const X = new Spring(0, {
    response: 0.38,
    damping: 0.76,
    precision: 0.05,
    onUpdate: (v) => {
      pill.style.translate = v.toFixed(2) + 'px 0';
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
  const done = () => {
    if (keys.some((k) => sp[k].moving)) return;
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

// Give every [data-lg] inside root the solid card look, and wire up switches, sliders and segmented controls.
export function init(root = D) {
  root.querySelectorAll('[data-lg]').forEach(add);
  root.querySelectorAll('.lg-switch').forEach(switchUI);
  root.querySelectorAll('.lg-slider').forEach(sliderUI);
}
