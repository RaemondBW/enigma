// Unrolled wiring diagrams. Letters are rows, current flows right -> left
// from the keys, through the rotors, into the reflector and back.
import { el, canvas2d, animator, registerKeys, button, controls } from './ui.js';
import { mod } from './enigma.js';

export const COL = {
  fwd: '#e0603a',
  back: '#3d7cc9',
  wire: '#d6d0c4',
  wireDark: '#b7ae9e',
  ink: '#2b2925',
  muted: '#8f887c',
  paper: '#f3eee3',
  body: '#ebe4d6',
  bodyAlt: '#e2d9c8',
  frame: '#cfc6b4',
  lampOff: '#e9e4d9',
  lampOn: '#ffd04a',
  keyFill: '#2d2c2a',
};

const wrapDelta = (d, n) => { d = mod(d, n); return d > n / 2 ? d - n : d; };

export class PathDiagram {
  // opts:
  //  n, labels: string of n letters
  //  rotors: [{ fwd:[], notch, name, pos, ring }] in drawing order (right->left)
  //  reflector: array | null   (null => lamps on the far left)
  //  plug: array | null        (live reference, may be mutated from outside)
  //  stepping: 'none' | 'odometer' | 'enigma'
  //  compact: for small letter counts
  constructor(fig, opts) {
    this.o = Object.assign({ stepping: 'none', plug: null, reflector: null, showStripes: true, tape: true, controls: true, titles: true }, opts);
    const n = this.o.n;
    this.n = n;
    this.labels = this.o.labels;
    this.rotors = this.o.rotors.map((r) => {
      const inv = new Array(n);
      r.fwd.forEach((o, i) => (inv[o] = i));
      return Object.assign({ pos: 0, ring: 0, notch: -1 }, r, { inv, disp: (r.pos || 0) - (r.ring || 0) });
    });
    this.pressed = null;
    this.lit = null; // the last key pressed stays lit until the next one
    this.tapeIn = '';
    this.tapeOut = '';
    this.highlight = true;

    this.host = el('div', { class: 'canvas-host' });
    fig.append(this.host);
    const rowsAspect = n > 10 ? (w) => (w < 560 ? 1.25 : 0.62) : (w) => (w < 560 ? 0.85 : 0.42);
    this.cv = canvas2d(this.host, rowsAspect, { maxHeight: n > 10 ? 640 : 340, minHeight: n > 10 ? 420 : 240 });
    this.cv.onResize = () => this.draw();
    this.anim = animator(this.host, (dt) => this.tick(dt));
    this.installPointer();
    registerKeys(this.host, (k, type) => {
      if (k >= n) return;
      if (type === 'down') this.down(k); else this.up(k);
    });
    if (this.o.tape) {
      this.tapeEl = el('div', { class: 'tape' });
      fig.append(this.tapeEl);
      this.renderTape();
    }
    this.draw();
  }

  shift(r) { return r.pos - r.ring; }

  // ------------------------------------------------------------------ model
  step() {
    const R = this.rotors;
    const n = this.n;
    if (this.o.stepping === 'odometer') {
      R[0].pos = mod(R[0].pos + 1, n);
    } else if (this.o.stepping === 'enigma') {
      const [r, m, l] = R;
      const p2 = r.pos === r.notch, p3 = m.pos === m.notch;
      if (p3) { m.pos = mod(m.pos + 1, n); l.pos = mod(l.pos + 1, n); }
      else if (p2) m.pos = mod(m.pos + 1, n);
      r.pos = mod(r.pos + 1, n);
    }
  }
  // Rows at each interface, right to left and back.
  trace(c) {
    const n = this.n;
    const rows = [c];
    let x = c;
    if (this.o.plug) { x = this.o.plug[x]; rows.push(x); }
    for (const r of this.rotors) { const s = this.shift(r); x = mod(r.fwd[mod(x + s, n)] - s, n); rows.push(x); }
    if (this.o.reflector) {
      x = this.o.reflector[x]; rows.push(x);
      for (let i = this.rotors.length - 1; i >= 0; i--) { const r = this.rotors[i]; const s = this.shift(r); x = mod(r.inv[mod(x + s, n)] - s, n); rows.push(x); }
      if (this.o.plug) { x = this.o.plug[x]; rows.push(x); }
    }
    return { rows, out: x };
  }
  setPositions(p) {
    this.lit = null;
    p.forEach((v, i) => { const r = this.rotors[i]; r.pos = mod(v, this.n); r.disp = this.shift(r); });
    this.onChange && this.onChange();
    this.kick();
  }
  down(c) {
    if (this.pressed !== null) this.up(this.pressed);
    this.step();
    this.pressed = c;
    this.lit = c;
    this.pressedAt = performance.now();
    const { out } = this.trace(c);
    this.tapeIn += this.labels[c];
    this.tapeOut += this.labels[out];
    this.renderTape();
    this.onChange && this.onChange();
    this.kick();
  }
  up() {
    this.pressed = null;
    this.kick();
  }
  clearTape() { this.tapeIn = this.tapeOut = ''; this.lit = null; this.renderTape(); this.kick(); }
  renderTape() {
    if (!this.tapeEl) return;
    const grp = (s) => s.replace(/(.{5})/g, '$1 ').trim();
    this.tapeEl.innerHTML = '';
    this.tapeEl.append(
      el('div', { class: 'tape-row' }, el('span', { class: 'tape-label' }, 'typed'), el('span', { class: 'tape-text c-fwd' }, grp(this.tapeIn) || '·')),
      el('div', { class: 'tape-row' }, el('span', { class: 'tape-label' }, 'lit'), el('span', { class: 'tape-text c-back' }, grp(this.tapeOut) || '·')),
    );
  }
  settled() { return this.rotors.every((r) => Math.abs(wrapDelta(this.shift(r) - r.disp, this.n)) < 1e-3); }

  kick() { this.anim.kick(); }
  tick(dt) {
    let busy = false;
    for (const r of this.rotors) {
      const d = wrapDelta(this.shift(r) - r.disp, this.n);
      if (Math.abs(d) > 1e-3) {
        const v = 7 * dt;
        r.disp += Math.sign(d) * Math.min(Math.abs(d), v);
        busy = true;
      } else r.disp = this.shift(r);
    }
    this.draw();
    return busy;
  }

  // ----------------------------------------------------------------- layout
  layout() {
    const { w, h } = this.cv;
    const n = this.n;
    const top = this.o.titles ? 40 : 14, bottom = 14;
    const rh = (h - top - bottom) / n;
    const small = w < 560;
    const cols = [];
    const keyW = small ? 30 : 44;
    const gap = small ? 10 : Math.min(34, w * 0.035);
    // Right-hand column: keys (+ lamps when there is a reflector)
    const keysW = this.o.reflector ? keyW * 2 : keyW;
    let x = w - 6 - keysW;
    cols.push({ type: 'keys', x, w: keysW });
    const units = [];
    if (this.o.plug) units.push({ type: 'plug', weight: 0.7, title: 'Plugboard' });
    if (this.o.entry) units.push({ type: 'entry', weight: 0.25, title: small ? 'ETW' : 'Entry' });
    this.rotors.forEach((r, i) => units.push({ type: 'rotor', i, weight: 1, title: r.name }));
    if (this.o.reflector) units.push({ type: 'reflector', weight: 0.8, title: this.o.reflectorName || 'Reflector' });
    else units.push({ type: 'lamps', weight: 0, fixed: keyW, title: 'Lamps' });
    const fixed = units.reduce((s, u) => s + (u.fixed || 0), 0);
    const totalW = x - 6 - fixed - gap * units.length;
    const sumW = units.reduce((s, u) => s + u.weight, 0);
    for (const u of units) {
      const uw = u.fixed || (totalW * u.weight) / sumW;
      x -= gap + uw;
      cols.push(Object.assign(u, { x, w: uw }));
    }
    return { top, rh, cols, small };
  }
  rowY(L, r) { return L.top + (r + 0.5) * L.rh; }

  // ---------------------------------------------------------------- drawing
  draw() {
    const { ctx, w, h } = this.cv;
    const n = this.n;
    ctx.clearRect(0, 0, w, h);
    const Lay = this.layout();
    this.lay = Lay;
    const { cols, rh, top } = Lay;
    const yOf = (r) => this.rowY(Lay, r);
    const live = this.lit !== null && this.settled() && this.highlight;
    const path = live ? this.trace(this.lit) : null;
    const lw = Math.max(1, Math.min(2, rh / 9));

    // Fixed wiring between columns
    ctx.lineWidth = 1;
    for (let i = 0; i < cols.length - 1; i++) {
      const a = cols[i], b = cols[i + 1];
      ctx.strokeStyle = COL.wire;
      ctx.beginPath();
      for (let r = 0; r < n; r++) { const y = yOf(r); ctx.moveTo(a.x, y); ctx.lineTo(b.x + b.w, y); }
      ctx.stroke();
    }

    // Columns
    for (const c of cols) {
      if (c.type === 'rotor') this.drawRotor(ctx, c, Lay);
      else if (c.type === 'reflector') this.drawReflector(ctx, c, Lay);
      else if (c.type === 'plug') this.drawPlug(ctx, c, Lay);
      else if (c.type === 'entry') this.drawEntry(ctx, c, Lay);
    }

    // Highlighted path
    if (path) this.drawPath(ctx, Lay, path.rows, lw * 1.6);

    // Keys & lamps
    this.drawKeys(ctx, cols[0], Lay, path);
    const lampsCol = cols.find((c) => c.type === 'lamps');
    if (lampsCol) this.drawLampColumn(ctx, lampsCol, Lay, path);

    // Titles
    if (this.o.titles) {
      ctx.fillStyle = COL.muted;
      ctx.font = `${Lay.small ? 11 : 13}px ${getFont()}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      for (const c of cols) {
        let t = c.title || (c.type === 'keys' ? (this.o.reflector ? (Lay.small ? 'Lamp Key' : 'Lamps  Keys') : 'Keys') : '');
        if (c.type === 'rotor') {
          const r = this.rotors[c.i];
          ctx.fillStyle = COL.ink;
          ctx.font = `600 ${Lay.small ? 12 : 14}px ${getFont()}`;
          ctx.fillText(this.labels[mod(Math.round(r.disp + r.ring), n)], c.x + c.w / 2, top - 22);
          ctx.font = `${Lay.small ? 11 : 13}px ${getFont()}`;
          ctx.fillStyle = COL.muted;
        }
        ctx.fillText(t, c.x + c.w / 2, top - 6);
      }
    }
  }

  drawRotor(ctx, c, Lay) {
    const r = this.rotors[c.i];
    const n = this.n;
    const { top, rh } = Lay;
    const H = n * rh;
    ctx.save();
    ctx.beginPath();
    roundRect(ctx, c.x, top, c.w, H, 6);
    ctx.fillStyle = COL.body;
    ctx.fill();
    ctx.clip();
    const s = r.disp;
    // Stripes so the rotation is visible
    if (this.o.showStripes) {
      for (let k = 0; k < n; k++) {
        for (const m of [-1, 0, 1]) {
          const y = top + (mod(k - s, n) + m * n) * rh;
          if (y > top + H || y + rh < top) continue;
          if (k === 0) { ctx.fillStyle = 'rgba(224,96,58,0.13)'; ctx.fillRect(c.x, y, c.w, rh); }
          else if (k % 2) { ctx.fillStyle = COL.bodyAlt; ctx.fillRect(c.x, y, c.w, rh); }
        }
      }
    }
    // Wires
    ctx.strokeStyle = COL.wireDark;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const ya = top + (k - s + 0.5) * rh;
      const yb = ya + wrapDelta(r.fwd[k] - k, n) * rh;
      for (let m = -2; m <= 2; m++) {
        const off = m * n * rh;
        const y0 = mod(ya - top, H) + top + off; // keep copies near the box
        const dy = yb - ya;
        if (Math.max(y0, y0 + dy) < top - rh || Math.min(y0, y0 + dy) > top + H + rh) continue;
        sCurve(ctx, c.x + c.w, y0, c.x, y0 + dy);
      }
    }
    ctx.stroke();
    // Contacts on both faces
    ctx.fillStyle = COL.ink;
    for (let k = 0; k < n; k++) {
      for (const m of [-1, 0, 1]) {
        const y = top + (mod(k - s, n) + 0.5 + m * n) * rh;
        if (y < top || y > top + H) continue;
        ctx.fillRect(c.x + c.w - 3, y - 1, 3, 2);
        ctx.fillRect(c.x, y - 1, 3, 2);
      }
    }
    ctx.restore();
    ctx.strokeStyle = COL.frame;
    ctx.lineWidth = 1;
    ctx.beginPath();
    roundRect(ctx, c.x + 0.5, top + 0.5, c.w - 1, H - 1, 6);
    ctx.stroke();
  }

  reflectorDepths() {
    if (this._depths) return this._depths;
    const n = this.n, R = this.o.reflector;
    const pairs = [];
    for (let a = 0; a < n; a++) if (R[a] > a) pairs.push([a, R[a]]);
    // Greedy interval colouring so nested pairs get different depths.
    pairs.sort((p, q) => (p[1] - p[0]) - (q[1] - q[0]));
    const depth = new Array(n).fill(0);
    const placed = [];
    let maxD = 0;
    for (const [a, b] of pairs) {
      let d = 0;
      while (placed.some((p) => p.d === d && !(p.b < a || p.a > b))) d++;
      placed.push({ a, b, d });
      depth[a] = depth[b] = d;
      maxD = Math.max(maxD, d);
    }
    return (this._depths = { depth, maxD });
  }
  reflectorX(c, d, maxD) { return c.x + c.w - 8 - ((c.w - 16) * (d + 0.5)) / (maxD + 1); }

  drawReflector(ctx, c, Lay) {
    const n = this.n, R = this.o.reflector;
    const { top, rh } = Lay;
    ctx.beginPath();
    roundRect(ctx, c.x, top, c.w, n * rh, 6);
    ctx.fillStyle = COL.paper;
    ctx.fill();
    ctx.strokeStyle = COL.frame;
    ctx.stroke();
    const { depth, maxD } = this.reflectorDepths();
    ctx.strokeStyle = COL.wireDark;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let a = 0; a < n; a++) {
      if (R[a] < a) continue;
      const b = R[a];
      const xd = this.reflectorX(c, depth[a], maxD);
      const ya = this.rowY(Lay, a), yb = this.rowY(Lay, b);
      ctx.moveTo(c.x + c.w, ya); ctx.lineTo(xd, ya); ctx.lineTo(xd, yb); ctx.lineTo(c.x + c.w, yb);
    }
    ctx.stroke();
  }

  drawPlug(ctx, c, Lay) {
    const n = this.n, P = this.o.plug;
    const { top, rh } = Lay;
    ctx.beginPath();
    roundRect(ctx, c.x, top, c.w, n * rh, 6);
    ctx.fillStyle = COL.paper;
    ctx.fill();
    ctx.strokeStyle = COL.frame;
    ctx.stroke();
    ctx.lineWidth = 1;
    for (let a = 0; a < n; a++) {
      const b = P[a];
      ctx.strokeStyle = a === b ? COL.wire : '#7d6a8f';
      ctx.beginPath();
      sCurve(ctx, c.x + c.w, this.rowY(Lay, a), c.x, this.rowY(Lay, b));
      ctx.stroke();
    }
  }
  drawEntry(ctx, c, Lay) {
    const n = this.n;
    ctx.beginPath();
    roundRect(ctx, c.x, Lay.top, c.w, n * Lay.rh, 4);
    ctx.fillStyle = COL.paper; ctx.fill();
    ctx.strokeStyle = COL.frame; ctx.stroke();
    ctx.strokeStyle = COL.wire;
    ctx.beginPath();
    for (let r = 0; r < n; r++) { const y = this.rowY(Lay, r); ctx.moveTo(c.x, y); ctx.lineTo(c.x + c.w, y); }
    ctx.stroke();
  }

  drawPath(ctx, Lay, rows, lw) {
    const cols = Lay.cols;
    const y = (r) => this.rowY(Lay, r);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const seg = (color, fn) => { ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.beginPath(); fn(); ctx.stroke(); };
    // Forward: rows[0] at keys; then each unit consumes one transition.
    const units = cols.slice(1).filter((c) => c.type !== 'lamps');
    let i = 0; // index into rows
    let prevX = cols[0].x + cols[0].w * (this.o.reflector ? 0.75 : 0.5);
    const fwdUnits = units;
    // forward pass
    for (const u of fwdUnits) {
      const rIn = rows[i];
      seg(COL.fwd, () => { ctx.moveTo(prevX, y(rIn)); ctx.lineTo(u.x + u.w, y(rIn)); });
      if (u.type === 'reflector') {
        const { depth, maxD } = this.reflectorDepths();
        const xd = this.reflectorX(u, depth[rIn], maxD);
        const rOut = rows[i + 1];
        const mid = (y(rIn) + y(rOut)) / 2;
        seg(COL.fwd, () => { ctx.moveTo(u.x + u.w, y(rIn)); ctx.lineTo(xd, y(rIn)); ctx.lineTo(xd, mid); });
        seg(COL.back, () => { ctx.moveTo(xd, mid); ctx.lineTo(xd, y(rOut)); ctx.lineTo(u.x + u.w, y(rOut)); });
        i++;
        break;
      }
      if (u.type === 'entry') { seg(COL.fwd, () => { ctx.moveTo(u.x + u.w, y(rIn)); ctx.lineTo(u.x, y(rIn)); }); prevX = u.x; continue; }
      const rOut = rows[i + 1];
      this.unitSeg(ctx, u, Lay, rIn, rOut, COL.fwd, lw, false);
      prevX = u.x;
      i++;
      if (u.type === 'lamps') break;
    }
    if (!this.o.reflector) {
      // straight on to the lamps on the left
      const lamps = cols.find((c) => c.type === 'lamps');
      seg(COL.fwd, () => { ctx.moveTo(prevX, y(rows[i])); ctx.lineTo(lamps.x + lamps.w, y(rows[i])); });
      return;
    }
    // backward pass
    const back = fwdUnits.slice(0, fwdUnits.findIndex((u) => u.type === 'reflector')).reverse();
    let nextX = fwdUnits.find((u) => u.type === 'reflector');
    nextX = nextX.x + nextX.w;
    for (const u of back) {
      const rIn = rows[i];
      seg(COL.back, () => { ctx.moveTo(nextX, y(rIn)); ctx.lineTo(u.x, y(rIn)); });
      if (u.type === 'entry') { seg(COL.back, () => { ctx.moveTo(u.x, y(rIn)); ctx.lineTo(u.x + u.w, y(rIn)); }); nextX = u.x + u.w; continue; }
      const rOut = rows[i + 1];
      this.unitSeg(ctx, u, Lay, rIn, rOut, COL.back, lw, true);
      nextX = u.x + u.w;
      i++;
    }
    seg(COL.back, () => { ctx.moveTo(nextX, y(rows[i])); ctx.lineTo(cols[0].x + cols[0].w * 0.25, y(rows[i])); });
  }

  // Draw the highlighted wire through a rotor or plugboard.
  unitSeg(ctx, u, Lay, rIn, rOut, color, lw, backwards) {
    const y = (r) => this.rowY(Lay, r);
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    if (u.type === 'plug') {
      ctx.beginPath();
      if (!backwards) sCurve(ctx, u.x + u.w, y(rIn), u.x, y(rOut));
      else sCurve(ctx, u.x, y(rIn), u.x + u.w, y(rOut));
      ctx.stroke();
      return;
    }
    // Rotor: follow the actual (possibly wrapping) wire.
    const r = this.rotors[u.i];
    const n = this.n;
    const s = Math.round(r.disp);
    const H = n * Lay.rh, top = Lay.top;
    let k, ya, dy;
    if (!backwards) { k = mod(rIn + s, n); ya = y(rIn); dy = wrapDelta(r.fwd[k] - k, n) * Lay.rh; }
    else { k = mod(rOut + s, n); ya = y(rOut); dy = wrapDelta(r.fwd[k] - k, n) * Lay.rh; }
    ctx.save();
    ctx.beginPath();
    ctx.rect(u.x, top, u.w, H);
    ctx.clip();
    ctx.beginPath();
    for (const m of [-1, 0, 1]) sCurve(ctx, u.x + u.w, ya + m * H, u.x, ya + dy + m * H);
    ctx.stroke();
    ctx.restore();
  }

  drawKeys(ctx, c, Lay, path) {
    const n = this.n;
    const { rh } = Lay;
    const rad = Math.min(rh * 0.42, 15);
    const font = `600 ${Math.max(9, Math.round(rad * 1.05))}px ${getFont()}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const hasLamps = !!this.o.reflector;
    const kx = hasLamps ? c.x + c.w * 0.75 : c.x + c.w / 2;
    for (let r = 0; r < n; r++) {
      const y = this.rowY(Lay, r);
      const down = this.pressed === r;
      ctx.beginPath();
      ctx.arc(kx, y + (down ? 1 : 0), rad, 0, Math.PI * 2);
      ctx.fillStyle = down ? COL.fwd : COL.keyFill;
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = font;
      ctx.fillText(this.labels[r], kx, y + (down ? 1 : 0) + 0.5);
      if (hasLamps) this.drawLamp(ctx, c.x + c.w * 0.25, y, rad, r, path && path.out === r);
    }
  }
  drawLampColumn(ctx, c, Lay, path) {
    for (let r = 0; r < this.n; r++) this.drawLamp(ctx, c.x + c.w / 2, this.rowY(Lay, r), Math.min(Lay.rh * 0.42, 15), r, path && path.out === r);
  }
  drawLamp(ctx, x, y, rad, r, on) {
    if (on) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad * 2.6);
      g.addColorStop(0, 'rgba(255,208,74,0.85)');
      g.addColorStop(1, 'rgba(255,208,74,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, rad * 2.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fillStyle = on ? COL.lampOn : COL.lampOff;
    ctx.fill();
    ctx.strokeStyle = on ? '#c99a12' : COL.frame;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = on ? '#3a2a00' : COL.muted;
    ctx.font = `600 ${Math.max(9, Math.round(rad * 1.05))}px ${getFont()}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.labels[r], x, y + 0.5);
  }

  installPointer() {
    const cvs = this.cv.canvas;
    const hit = (e) => {
      const L = this.lay;
      if (!L) return null;
      const rect = cvs.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      const keys = L.cols[0];
      if (x < keys.x - 4) return null;
      const r = Math.floor((y - L.top) / L.rh);
      return r >= 0 && r < this.n ? r : null;
    };
    cvs.addEventListener('pointerdown', (e) => {
      const r = hit(e);
      if (r === null) return;
      cvs.setPointerCapture(e.pointerId);
      this.down(r);
      e.preventDefault();
    });
    const up = () => { if (this.pressed !== null) this.up(); };
    cvs.addEventListener('pointerup', up);
    cvs.addEventListener('pointercancel', up);
    cvs.addEventListener('pointermove', (e) => { cvs.style.cursor = hit(e) !== null ? 'pointer' : ''; });
  }
}

export function sCurve(ctx, x0, y0, x1, y1) {
  const mx = (x0 + x1) / 2;
  ctx.moveTo(x0, y0);
  ctx.bezierCurveTo(mx, y0, mx, y1, x1, y1);
}
export function roundRect(ctx, x, y, w, h, r) {
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
let _font;
export function getFont() {
  return _font || (_font = getComputedStyle(document.body).getPropertyValue('--ui-font').trim() || 'system-ui, sans-serif');
}

// Position steppers shown under a diagram: one ▲/▼ window per rotor.
export function positionSteppers(parent, diagram, order = null) {
  const box = el('div', { class: 'windows small' });
  parent.append(box);
  const idxs = order || diagram.rotors.map((_, i) => i).reverse(); // display left -> right
  const render = () => {
    box.innerHTML = '';
    for (const i of idxs) {
      const r = diagram.rotors[i];
      const up = el('button', { class: 'nudge', type: 'button', 'aria-label': 'next letter' }, '▲');
      const dn = el('button', { class: 'nudge', type: 'button', 'aria-label': 'previous letter' }, '▼');
      up.onclick = () => { diagram.lit = null; r.pos = mod(r.pos + 1, diagram.n); diagram.onChange && diagram.onChange(); diagram.kick(); };
      dn.onclick = () => { diagram.lit = null; r.pos = mod(r.pos - 1, diagram.n); diagram.onChange && diagram.onChange(); diagram.kick(); };
      box.append(el('div', { class: 'win' }, up, el('div', { class: 'letter' }, diagram.labels[r.pos]), dn, el('div', { class: 'cap' }, r.name)));
    }
  };
  const prev = diagram.onChange;
  diagram.onChange = () => { prev && prev(); render(); };
  render();
  return { render };
}
