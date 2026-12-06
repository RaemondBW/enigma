import { THREE, Viewport, buildRotor, buildDisc, ROTOR_DIM as D, STEP, MAT } from './three-common.js';
import { Enigma, L, mod } from './enigma.js';
import { el, slider, button, controls, registerKeys, ease, clamp, lerp } from './ui.js';

// Pawl kinematics, all in world units (rotor radius = 1).
const TIP_OUT = 1.12;          // retracted
const RIM_R = 1.03;            // notch ring rim, made to stand well proud of the ratchet teeth here
const TIP_RIM = RIM_R;         // riding on a notch ring rim: held clear of the ratchet teeth
const TIP_IN = 0.82;           // fallen into a notch / onto the ratchet
const Y_REST = -0.08;
const Y_TOP = TIP_IN * Math.sin(STEP);
const IN_PHASE = 0.3;

const PAWL_COLORS = [0x3d7cc9, 0x3d7cc9, 0x3d7cc9];

export function steppingFigure(fig, { positions = [0, 3, 20] } = {}) {
  const host = el('div', { class: 'gl-host' });
  fig.append(host);
  const vp = new Viewport(host, { aspect: 0.56, yaw: 0.42, pitch: 0.62, distance: 9.5, target: [0.1, -0.2, 0.3], fov: 28 });

  const enigma = new Enigma({ rotors: ['I', 'II', 'III'], positions });
  const xs = [-1.3, 0, 1.3];
  const rotors = enigma.rotors.map((r, i) => {
    const m = buildRotor({ notch: r.notch, wheel: false, notchColor: 0xc9a254, notchMark: 0x3d7cc9, rimR: RIM_R });
    m.root.position.x = xs[i];
    vp.scene.add(m.root);
    return m;
  });
  // Reflector (left) and entry wheel (right)
  const refl = buildDisc({ radius: 1.02, width: 0.4, x0: -2.45, color: 0x3a3a3a });
  const etw = buildDisc({ radius: 0.98, width: 0.35, x0: 2.02, color: 0x3a3a3a });
  vp.scene.add(refl, etw);
  // Axle
  vp.scene.add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 5.6, 16).rotateZ(Math.PI / 2), MAT.steel()));

  // Window pointers above each alphabet ring
  const ptrMat = new THREE.MeshStandardMaterial({ color: 0xd0402c, roughness: 0.5 });
  xs.forEach((x) => {
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 16), ptrMat);
    c.rotation.x = Math.PI;
    c.position.set(x + (D.ringX0 + D.ringX1) / 2, D.ringR + 0.2, 0);
    vp.scene.add(c);
  });

  // Pawls: pawl i sits between rotor i's ratchet and rotor i+1's notch ring.
  const pawls = [0, 1, 2].map((i) => {
    const xa = xs[i] + D.ratchetX0 + 0.01;
    const xb = i < 2 ? xs[i + 1] + D.notchX1 - 0.01 : 2.0;
    const w = xb - xa;
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: PAWL_COLORS[i], roughness: 0.35, metalness: 0.6 });
    // A wide tip at the top (it spans the ratchet and the next rotor's notch
    // ring) on a thin arm, so you can see where the tip meets each part.
    const tip = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, 0.16), mat);
    tip.position.set(0, -0.06, 0.08);
    g.add(tip);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.3, 0.08), mat);
    arm.position.set(0, -0.72, 0.14);
    g.add(arm);
    // pivot stub
    const pivot = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, w + 0.12, 16).rotateZ(Math.PI / 2), MAT.steel());
    pivot.position.set(0, -1.32, 0.05);
    g.add(pivot);
    g.position.x = (xa + xb) / 2;
    vp.scene.add(g);
    // Where the tip lands on the notch ring rim: lights up red when the rim
    // holds the pawl off the ratchet.
    let block = null;
    if (i < 2) {
      block = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 10), new THREE.MeshStandardMaterial({ color: 0xd0402c, emissive: 0xd0402c, emissiveIntensity: 0.6 }));
      block.position.set(xb - (xa + xb) / 2 - 0.05, 0, -0.02);
      block.visible = false;
      g.add(block);
    }
    return { g, mat, block, target: TIP_IN };
  });
  // The bar that lifts all pawls, driven by the key lever.
  const lifter = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.12, 0.5), MAT.darkSteel());
  vp.scene.add(lifter);

  // --- state ---
  const st = { t: 0, committed: false, plan: null, auto: null };

  function planPress() {
    st.plan = enigma.stepPlan();
    st.plan.pawls.forEach((on, i) => {
      // pawl 0 (for L) rides on M's notch ring, pawl 1 on R's, pawl 2 on nothing
      pawls[i].target = on ? TIP_IN : TIP_RIM;
    });
  }
  function commit() {
    enigma.step();
    st.committed = true;
    st.plan = null;
    readout();
  }

  function pose() {
    const t = st.t;
    let rotProgress = 0;
    pawls.forEach((p) => {
      let r, y;
      if (!st.committed) {
        r = lerp(TIP_OUT, p.target, ease(t / IN_PHASE));
        y = Y_REST + (Y_TOP - Y_REST) * ease((t - IN_PHASE) / (1 - IN_PHASE));
      } else {
        r = t > 1 - IN_PHASE ? lerp(p.target, TIP_OUT, ease((1 - t) / IN_PHASE)) : TIP_OUT;
        y = Y_REST + (Y_TOP - Y_REST) * ease(t / (1 - IN_PHASE));
      }
      p.g.position.y = y;
      p.g.position.z = r;
      p.mat.color.setHex(st.plan || st.committed ? (p.target === TIP_IN ? 0xe0603a : 0x8a9097) : 0x8a9097);
      if (p.block) p.block.visible = !!(st.plan || st.committed) && p.target === TIP_RIM && Math.abs(r - TIP_RIM) < 0.03;
      if (!st.committed && p.target === TIP_IN && y > 0) rotProgress = Math.asin(clamp(y / TIP_IN, 0, 1)) / STEP;
    });
    lifter.position.set(0.1, pawls[0].g.position.y - 1.45, 1.0);
    enigma.rotors.forEach((r, i) => {
      const moving = st.plan && !st.committed && st.plan.moves[i];
      rotors[i].set(r.pos + (moving ? clamp(rotProgress, 0, 1) : 0), 0);
    });
    vp.kick();
  }

  // Auto animation for clicks / keyboard
  vp.addUpdater((dt) => {
    if (!st.auto) return false;
    const speed = 1 / (st.auto.dur * speedSlider.value);
    if (st.auto.dir > 0) {
      if (st.t === 0 && !st.committed && !st.plan) planPress();
      st.t = Math.min(1, st.t + dt * speed);
      if (st.t >= 1 && !st.committed) commit();
      if (st.t >= 1 && st.auto.release) st.auto = { dir: -1, dur: st.auto.dur };
    } else {
      st.t = Math.max(0, st.t + -dt * speed);
      if (st.t <= 0) { st.committed = false; st.plan = null; st.auto = null; readout(); }
    }
    travel.set(st.t);
    pose();
    return !!st.auto;
  });

  function press(release = true) {
    if (st.auto && st.auto.dir > 0) return;
    if (st.committed) { st.t = 0; st.committed = false; st.plan = null; }
    st.auto = { dir: 1, dur: 0.5, release };
    vp.kick();
  }
  function releaseKey() {
    if (st.auto && st.auto.dir > 0) { st.auto.release = true; return; }
    if (st.t > 0) { st.auto = { dir: -1, dur: 0.5 }; vp.kick(); }
  }

  // --- controls ---
  const panel = el('div', { class: 'readout stepping-readout' });
  fig.append(panel);
  const ctl = controls(fig);
  const travel = slider(ctl, {
    label: 'key travel', min: 0, max: 1, step: 0.001, value: 0,
    onInput: (v) => {
      if (st.auto) return;
      if (!st.committed && !st.plan && v > 0) planPress();
      if (!st.committed && v >= 1) commit();
      st.t = v;
      if (v <= 0) { st.committed = false; st.plan = null; }
      pose(); readout();
    },
  });
  const speedSlider = slider(ctl, { label: 'slow motion', min: 1, max: 8, step: 0.01, value: 2.5, format: (v) => v.toFixed(1) + '×' });
  const btns = el('div', { class: 'btn-row' });
  ctl.append(btns);
  const pressBtn = button(btns, 'Press a key', () => {});
  pressBtn.addEventListener('pointerdown', () => press(false));
  pressBtn.addEventListener('pointerup', releaseKey);
  pressBtn.addEventListener('pointerleave', releaseKey);
  button(btns, 'Set to A D U', () => setPositions([0, 3, 20]), 'ghost');
  button(btns, 'Reset to A A A', () => setPositions([0, 0, 0]), 'ghost');

  function setPositions(p) {
    st.auto = null; st.t = 0; st.committed = false; st.plan = null;
    enigma.positions = p;
    history.length = 0; lastShown = '';
    travel.set(0);
    pose(); readout();
  }

  const history = [];
  let lastShown = '';
  function readout() {
    const pos = enigma.positions;
    const key = pos.join();
    if (key !== lastShown) { history.push(pos.map(L).join('')); lastShown = key; if (history.length > 9) history.shift(); }
    panel.innerHTML = '';
    const win = el('div', { class: 'windows' });
    ['left', 'middle', 'right'].forEach((name, i) => {
      const r = enigma.rotors[i];
      const up = el('button', { class: 'nudge', type: 'button', 'aria-label': 'advance ' + name }, '▲');
      const dn = el('button', { class: 'nudge', type: 'button', 'aria-label': 'back ' + name }, '▼');
      up.onclick = () => { const p = enigma.positions; p[i] = mod(p[i] + 1); setPositions(p); };
      dn.onclick = () => { const p = enigma.positions; p[i] = mod(p[i] - 1); setPositions(p); };
      const atNotch = r.atNotch();
      win.append(el('div', { class: 'win' + (atNotch ? ' notch' : '') }, up,
        el('div', { class: 'letter' }, L(r.pos)), dn,
        el('div', { class: 'cap' }, `${r.name} · notch ${L(r.notch)}`)));
    });
    panel.append(win);
    const plan = enigma.stepPlan();
    const names = ['left', 'middle', 'right'];
    const moving = names.filter((_, i) => plan.moves[i]);
    panel.append(el('div', { class: 'plan' },
      el('span', { class: 'muted' }, 'next key press moves: '),
      el('b', {}, moving.join(' + ')),
      plan.pawls[0] ? el('span', { class: 'tag hot' }, 'double step') : null));
    if (history.length) panel.append(el('div', { class: 'hist' }, el('span', { class: 'muted' }, 'history: '), history.join(' → ')));
  }

  registerKeys(host, (k, type) => { if (type === 'down') press(false); else releaseKey(); });
  pose();
  readout();
}
