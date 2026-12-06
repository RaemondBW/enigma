// Small DOM helpers shared by all figures.

// Safari ignores maximum-scale for pinches; block page zoom there too (the 3D
// figures handle their own pinch-to-zoom through pointer events).
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('gesturechange', (e) => e.preventDefault());

export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const c of children) if (c != null) e.append(c);
  return e;
}

// A Ciechanowski-style slider: thin track, round knob.
export function slider(parent, { label, min = 0, max = 1, step = 0.001, value = 0, format, onInput }) {
  const out = el('span', { class: 'slider-value' });
  const input = el('input', { type: 'range', min, max, step, value });
  const wrap = el('label', { class: 'slider' }, el('span', { class: 'slider-label' }, label), input, out);
  const update = (fire = true) => {
    const v = parseFloat(input.value);
    input.style.setProperty('--p', ((v - min) / (max - min)) * 100 + '%');
    out.textContent = format ? format(v) : '';
    if (fire && onInput) onInput(v);
  };
  input.addEventListener('input', () => update());
  parent.append(wrap);
  update(false);
  return {
    input,
    get value() { return parseFloat(input.value); },
    set(v, fire = false) {
      input.value = v;
      input.style.setProperty('--p', ((v - min) / (max - min)) * 100 + '%');
      out.textContent = format ? format(parseFloat(input.value)) : '';
      if (fire) onInput && onInput(parseFloat(input.value));
    },
  };
}

export function button(parent, text, onClick, cls = '') {
  const b = el('button', { class: 'btn ' + cls, type: 'button' }, text);
  b.addEventListener('click', onClick);
  parent.append(b);
  return b;
}

export function controls(fig) {
  const c = el('div', { class: 'controls' });
  fig.append(c);
  return c;
}

// HiDPI 2D canvas that tracks its container's width.
export function canvas2d(container, aspect, { maxHeight = Infinity, minHeight = 0 } = {}) {
  const canvas = el('canvas');
  container.append(canvas);
  const ctx = canvas.getContext('2d');
  const state = { canvas, ctx, w: 0, h: 0, dpr: 1, onResize: null };
  const resize = () => {
    const w = container.clientWidth;
    const a = typeof aspect === 'function' ? aspect(w) : aspect;
    const h = Math.max(minHeight, Math.min(maxHeight, Math.round(w * a)));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    Object.assign(state, { w, h, dpr });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    state.onResize && state.onResize();
  };
  new ResizeObserver(resize).observe(container);
  resize();
  return state;
}

// Runs `frame(dt)` on rAF only while the element is on screen. `frame`
// returns true while it still wants more frames; call `kick()` to wake it.
export function animator(element, frame) {
  let visible = false, running = false, last = 0;
  const tick = (t) => {
    const dt = Math.min(0.05, (t - last) / 1000 || 0);
    last = t;
    const more = frame(dt);
    if (more && visible) requestAnimationFrame(tick);
    else running = false;
  };
  const kick = () => {
    if (!running && visible) {
      running = true;
      last = performance.now();
      requestAnimationFrame(tick);
    }
  };
  new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
    if (visible) kick();
  }, { rootMargin: '100px' }).observe(element);
  return { kick, get visible() { return visible; } };
}

// Physical keyboard input goes to whichever interactive figure is closest to
// the middle of the viewport.
const keyTargets = [];
export function registerKeys(element, handler) {
  keyTargets.push({ element, handler });
}
function pickTarget() {
  const mid = window.innerHeight / 2;
  let best = null, bestD = Infinity;
  for (const t of keyTargets) {
    const r = t.element.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) continue;
    const d = Math.abs((r.top + r.bottom) / 2 - mid);
    if (d < bestD) { bestD = d; best = t; }
  }
  return best;
}
const held = new Map();
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = (document.activeElement && document.activeElement.tagName) || '';
  if (tag === 'INPUT' && document.activeElement.type !== 'range') return;
  if (tag === 'SELECT' || tag === 'TEXTAREA') return;
  const k = e.key.toUpperCase();
  if (k.length !== 1 || k < 'A' || k > 'Z') return;
  e.preventDefault();
  if (e.repeat || held.has(k)) return;
  const t = pickTarget();
  if (!t) return;
  held.set(k, t);
  t.handler(k.charCodeAt(0) - 65, 'down');
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toUpperCase();
  const t = held.get(k);
  if (!t) return;
  held.delete(k);
  t.handler(k.charCodeAt(0) - 65, 'up');
});
window.addEventListener('blur', () => {
  for (const [k, t] of held) t.handler(k.charCodeAt(0) - 65, 'up');
  held.clear();
});

export const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const lerp = (a, b, t) => a + (b - a) * t;

// Read a CSS custom property so canvases follow the light/dark theme.
export function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// On-screen QWERTZ keyboard for touch devices.
export function miniKeyboard(parent, handler) {
  const box = el('div', { class: 'mini-kb' });
  for (const row of ['QWERTZUIO', 'ASDFGHJK', 'PYXCVBNML']) {
    const r = el('div', { class: 'mini-kb-row' });
    for (const ch of row) {
      const k = ch.charCodeAt(0) - 65;
      const b = el('button', { type: 'button', class: 'mini-key' }, ch);
      let down = false;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); down = true; b.classList.add('down'); handler(k, 'down'); });
      const up = () => { if (!down) return; down = false; b.classList.remove('down'); handler(k, 'up'); };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      r.append(b);
    }
    box.append(r);
  }
  parent.append(box);
  return box;
}
