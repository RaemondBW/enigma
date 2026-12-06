import { Enigma, KEY_ROWS, ALPHA, L, idx } from './enigma.js';
import { el, canvas2d, registerKeys, button, controls, miniKeyboard } from './ui.js';
import { COL, getFont, roundRect } from './diagram.js';

const CABLE = ['#7d6a8f', '#4f8a6e', '#b4683e', '#4f6f9e', '#9a7b2f', '#8f4f6a', '#5d7f86', '#7b8a3f', '#a0563a', '#6a5aa0', '#3f7f7f', '#8a6a4a', '#6a8a5a'];

export function plugboardFigure(fig) {
  const enigma = new Enigma({ plugs: [[idx('A'), idx('Q')], [idx('E'), idx('M')], [idx('T'), idx('X')]] });
  const host = el('div', { class: 'canvas-host' });
  fig.append(host);
  const cv = canvas2d(host, (w) => (w < 560 ? 0.78 : 0.44), { maxHeight: 420, minHeight: 260 });
  const st = { sel: null, pressed: null, path: null, hover: null };
  cv.onResize = () => draw();

  const flow = el('div', { class: 'flow' });
  fig.append(flow);

  function sockets() {
    const { w, h } = cv;
    const sx = Math.min(w / 9.6, 80);
    const sy = Math.min(h / 4.2, sx * 1.15);
    const pos = new Array(26);
    KEY_ROWS.forEach((row, ri) => {
      const x0 = w / 2 - ((row.length - 1) * sx) / 2;
      [...row].forEach((ch, ci) => { pos[idx(ch)] = { x: x0 + ci * sx, y: sy * 0.75 + ri * sy }; });
    });
    return { pos, sx, sy, r: Math.min(sx * 0.32, 20) };
  }

  function draw() {
    const { ctx, w, h } = cv;
    ctx.clearRect(0, 0, w, h);
    const S = sockets();
    const font = getFont();
    // Board
    ctx.beginPath();
    roundRect(ctx, 6, 6, w - 12, h - 12, 10);
    ctx.fillStyle = '#2b2a28';
    ctx.fill();
    // Sockets
    const pathA = st.path ? [st.path[0], st.path[1]] : null;
    const pathB = st.path ? [st.path[8], st.path[9]] : null;
    for (let i = 0; i < 26; i++) {
      const p = S.pos[i];
      const on = st.sel === i;
      const inF = pathA && pathA.includes(i), inB = pathB && pathB.includes(i);
      ctx.fillStyle = inF ? COL.fwd : inB ? COL.back : on ? '#ffd04a' : '#d8d1c2';
      ctx.font = `600 ${Math.round(S.r * 0.8)}px ${font}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ALPHA[i], p.x, p.y - S.r * 1.25);
      ctx.beginPath();
      roundRect(ctx, p.x - S.r * 0.9, p.y - S.r * 0.55, S.r * 1.8, S.r * 1.1, S.r * 0.4);
      ctx.fillStyle = on ? '#5a4a1a' : st.hover === i ? '#4a4844' : '#3a3936';
      ctx.fill();
      for (const dx of [-0.42, 0.42]) {
        ctx.beginPath();
        ctx.arc(p.x + dx * S.r, p.y, S.r * 0.22, 0, Math.PI * 2);
        ctx.fillStyle = '#0d0d0c';
        ctx.fill();
      }
    }
    // Cables
    const pairs = enigma.plugPairs();
    pairs.forEach(([a, b], k) => {
      const A = S.pos[a], B = S.pos[b];
      const P = st.path;
      const hot = !P ? null
        : (P[0] === a || P[0] === b) && P[0] !== P[1] ? 'f'
        : (P[8] === a || P[8] === b) && P[8] !== P[9] ? 'b' : null;
      const color = hot === 'f' ? COL.fwd : hot === 'b' ? COL.back : CABLE[k % CABLE.length];
      const sag = Math.max(40, Math.hypot(B.x - A.x, B.y - A.y) * 0.45);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(A.x, A.y + 3);
      ctx.bezierCurveTo(A.x, A.y + sag + 3, B.x, B.y + sag + 3, B.x, B.y + 3);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(A.x, A.y);
      ctx.bezierCurveTo(A.x, A.y + sag, B.x, B.y + sag, B.x, B.y);
      ctx.stroke();
      for (const P of [A, B]) {
        ctx.beginPath();
        roundRect(ctx, P.x - S.r * 0.75, P.y - S.r * 0.45, S.r * 1.5, S.r * 0.9, S.r * 0.3);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    });
  }

  function hitTest(e) {
    const rect = cv.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const S = sockets();
    for (let i = 0; i < 26; i++) {
      const p = S.pos[i];
      if (Math.abs(x - p.x) < S.sx * 0.45 && y > p.y - S.r * 1.8 && y < p.y + S.r) return i;
    }
    return null;
  }
  cv.canvas.addEventListener('pointerdown', (e) => {
    const i = hitTest(e);
    if (i === null) { st.sel = null; draw(); return; }
    if (st.sel === null) {
      if (enigma.plug[i] !== i) { enigma.disconnect(i); renderFlow(); }
      else st.sel = i;
    } else if (st.sel === i) st.sel = null;
    else {
      if (enigma.plugPairs().length >= 13 && enigma.plug[i] === i) { st.sel = null; draw(); return; }
      enigma.connect(st.sel, i);
      st.sel = null;
      renderFlow();
    }
    draw();
  });
  cv.canvas.addEventListener('pointermove', (e) => {
    const i = hitTest(e);
    if (i !== st.hover) { st.hover = i; cv.canvas.style.cursor = i === null ? '' : 'pointer'; draw(); }
  });

  function renderFlow() {
    flow.innerHTML = '';
    const pairs = enigma.plugPairs().map(([a, b]) => L(a) + L(b)).join(' ');
    if (!st.path) {
      flow.append(el('span', { class: 'muted' }, pairs ? `Cables: ${pairs}. ` : 'No cables. '), el('span', { class: 'muted' }, 'Press a letter key to send current through.'));
      return;
    }
    const p = st.path;
    const chip = (t, c) => el('span', { class: 'chip ' + (c || '') }, t);
    const arrow = (t) => el('span', { class: 'arrow' }, t);
    flow.append(
      chip('key ' + L(p[0]), 'c-fwd'), arrow('plugboard'), chip(L(p[1]), 'c-fwd'),
      arrow('rotors & reflector'), chip(L(p[8]), 'c-back'), arrow('plugboard'), chip('lamp ' + L(p[9]), 'c-back lit'),
    );
  }

  const onKey = (k, type) => {
    if (type === 'down') {
      const r = enigma.press(k);
      st.path = r.path;
    } // on key up the path stays lit until the next key
    renderFlow();
    draw();
  };
  registerKeys(host, onKey);
  miniKeyboard(fig, onKey);

  const ctl = controls(fig);
  const row = el('div', { class: 'btn-row' });
  ctl.append(row);
  button(row, 'Remove all cables', () => { enigma.plug = [...Array(26).keys()]; renderFlow(); draw(); }, 'ghost');
  button(row, 'Ten random cables', () => {
    enigma.plug = [...Array(26).keys()];
    const letters = [...Array(26).keys()].sort(() => Math.random() - 0.5);
    for (let i = 0; i < 20; i += 2) enigma.connect(letters[i], letters[i + 1]);
    renderFlow(); draw();
  }, 'ghost');
  renderFlow();
  draw();
}
