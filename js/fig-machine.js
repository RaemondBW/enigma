import { THREE, Viewport, buildRotor, buildDisc, MAT, STEP, labelTexture, ROTOR_DIM as D } from './three-common.js';
import { Enigma, Rotor, KEY_ROWS, ALPHA, ROTORS, REFLECTORS, L, idx, mod, parsePlugboard, encodeKey } from './enigma.js';
import { el, button, slider, registerKeys, ease, clamp } from './ui.js';

const PITCH = 0.66;           // key / lamp spacing
const S = 0.52;               // rotor scale
const ROTOR_X = [-0.74, 0, 0.74];
const ROTOR_Y = 0.12, ROTOR_Z = -2.35;
const CASE = { x0: -3.4, x1: 3.4, z0: -3.3, z1: 3.15, y0: -1.75 };
const PLUG_Z = CASE.z1 + 0.01;
const REFL_X = ROTOR_X[0] - 0.327; // its contacts press against the left rotor's, as on the real machine
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const rowX = (i, len) => (i - (len - 1) / 2) * PITCH;

// Camera views. Each frames a box of the machine (world units) from a
// direction; the distance is worked out to fit whatever the window shape is.
const CAM = {
  home: { yaw: 0.3, pitch: 0.62, distance: 13.4, target: [-0.95, -0.75, 0.2] },
  whole: { yaw: 0.3, pitch: 0.62, box: [[-6.05, -1.8, -3.3], [3.4, 0.95, 3.2]] },
  machine: { yaw: 0.22, pitch: 0.7, box: [[-3.4, -1.8, -3.3], [3.4, 0.9, 3.2]] },
  box: { yaw: 0.42, pitch: 0.66, box: [[-6.05, -1.8, -3.3], [3.4, 1.9, 3.2]] },
  rings: { yaw: 0.42, pitch: 0.62, box: [[-1.75, -0.6, -3.1], [1.35, 1.2, -1.6]] },
  windows: { yaw: 0.0, pitch: 0.95, box: [[-1.7, -0.4, -3.2], [1.4, 1.25, -1.4]] },
  plugs: { yaw: 0.16, pitch: 0.24, box: [[-3.45, -1.75, 2.4], [3.45, -0.05, 3.3]] },
  hero: { yaw: 0.3, pitch: 0.5, box: [[-6.05, -1.8, -2.2], [3.4, 0.2, 3.2]] },
};

const STAGES = ['Plugboard', 'Rotor R', 'Rotor M', 'Rotor L', 'Reflector', 'Rotor L', 'Rotor M', 'Rotor R', 'Plugboard'];

// panel: when given, the machine fills `fig` (full screen) and every control
// (guide, message box) goes into this element beside it instead of below.
export function machineFigure(fig, { settings = false, initial = {}, hint = true, example = null, guide = null, aspect = 0.7, panel = null, hero = false } = {}) {
  const host = el('div', { class: 'gl-host machine' + (panel ? ' fill' : '') });
  fig.append(host);
  const side = panel || fig;
  const vp = new Viewport(host, Object.assign({ aspect, maxHeight: 760, fov: 30, minPitch: 0.05, maxPitch: 1.45, fill: !!panel, zoom: !!panel, minDistance: 2.5, maxDistance: 30 }, CAM.home));
  if (panel) vp.flyToFit(CAM.whole, 0.01);
  else if (hero) { vp.minSmallAspect = 0.62; vp.resize(); vp.flyToFit(CAM.hero, 0.01); }
  const enigma = new Enigma(initial);
  const scene = vp.scene;
  const xrayParts = []; // meshes that fade with the x-ray slider

  // ---------------------------------------------------------------- case
  const cw = CASE.x1 - CASE.x0, cd = CASE.z1 - CASE.z0, ch = -CASE.y0;
  const box = new THREE.Mesh(new THREE.BoxGeometry(cw, ch, cd), MAT.wood());
  box.position.set(0, CASE.y0 / 2 - 0.02, (CASE.z0 + CASE.z1) / 2);
  scene.add(box); xrayParts.push(box);
  const deckShape = new THREE.Shape();
  deckShape.moveTo(CASE.x0 + 0.08, CASE.z0 + 0.08);
  deckShape.lineTo(CASE.x1 - 0.08, CASE.z0 + 0.08);
  deckShape.lineTo(CASE.x1 - 0.08, CASE.z1 - 0.08);
  deckShape.lineTo(CASE.x0 + 0.08, CASE.z1 - 0.08);
  deckShape.closePath();
  const hx0 = -1.6, hx1 = 1.5, hz0 = ROTOR_Z - 0.68, hz1 = ROTOR_Z + 0.68;
  const hole = new THREE.Path();
  hole.moveTo(hx0, hz0); hole.lineTo(hx0, hz1); hole.lineTo(hx1, hz1); hole.lineTo(hx1, hz0); hole.closePath();
  deckShape.holes.push(hole);
  const deckGeo = new THREE.ExtrudeGeometry(deckShape, { depth: 0.06, bevelEnabled: false });
  deckGeo.rotateX(Math.PI / 2);
  const deck = new THREE.Mesh(deckGeo, MAT.paint(0x2c2d2e));
  scene.add(deck); xrayParts.push(deck);
  const wellFloor = new THREE.Mesh(new THREE.PlaneGeometry(hx1 - hx0, hz1 - hz0).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 1 }));
  wellFloor.position.set((hx0 + hx1) / 2, -0.012, ROTOR_Z);
  scene.add(wellFloor); xrayParts.push(wellFloor);
  [[hz0 - 0.03, hz0], [hz1, hz1 + 0.03]].forEach(([c0, c1]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(hx1 - hx0, 0.05, c1 - c0), MAT.darkSteel());
    m.position.set((hx0 + hx1) / 2, 0.03, (c0 + c1) / 2);
    scene.add(m);
  });

  // ---------------------------------------------------------------- rotors (rebuilt when the rotor type changes)
  const wireDim = new THREE.MeshStandardMaterial({ color: 0xb8865a, roughness: 0.5, metalness: 0.4 });
  const glowFwd = new THREE.MeshStandardMaterial({ color: 0xe0603a, emissive: 0xc03a10, emissiveIntensity: 0.9, roughness: 0.4 });
  const glowBack = new THREE.MeshStandardMaterial({ color: 0x3d7cc9, emissive: 0x1a4fa0, emissiveIntensity: 0.9, roughness: 0.4 });
  // Every rotor is a physical object. Three sit on the spindle in the
  // machine; the others wait in the wooden box beside it.
  const ROTOR_NAMES = Object.keys(ROTORS);
  const REFL_NAMES = Object.keys(REFLECTORS);
  const BOX = { x: -5.25, w: 1.5, z0: -3.3, z1: 2.15, h: 0.72 };
  const BOX_Y = CASE.y0 - 0.02;
  const boxRotorZ = (k) => -2.85 + k * 0.74;
  const boxReflZ = (k) => 0.95 + k * 0.66;
  {
    const wood = MAT.wood();
    const add = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wood); m.position.set(x, y, z); scene.add(m); };
    const zc = (BOX.z0 + BOX.z1) / 2, L = BOX.z1 - BOX.z0;
    add(BOX.w, 0.08, L, BOX.x, BOX_Y + 0.04, zc);
    add(BOX.w, BOX.h, 0.06, BOX.x, BOX_Y + BOX.h / 2, BOX.z0);
    add(BOX.w, BOX.h, 0.06, BOX.x, BOX_Y + BOX.h / 2, BOX.z1);
    add(0.06, BOX.h, L, BOX.x - BOX.w / 2, BOX_Y + BOX.h / 2, zc);
    add(0.06, BOX.h, L, BOX.x + BOX.w / 2, BOX_Y + BOX.h / 2, zc);
    for (let k = 0; k < ROTOR_NAMES.length; k++) add(BOX.w, BOX.h * 0.6, 0.03, BOX.x, BOX_Y + BOX.h * 0.3, boxRotorZ(k) + 0.37);
    const felt = new THREE.Mesh(new THREE.BoxGeometry(BOX.w - 0.1, 0.02, L - 0.1), new THREE.MeshStandardMaterial({ color: 0x5a2f2a, roughness: 1 }));
    felt.position.set(BOX.x, BOX_Y + 0.09, zc);
    scene.add(felt);
  }
  const nameTag = (text, wide = false) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(text, { bg: '#f4efe0', fg: '#1d1c1a', size: 128, circle: true, font: `700 ${wide ? 30 : 60}px "Iowan Old Style", Georgia, serif` }), depthTest: false }));
    sp.renderOrder = 10;
    return sp;
  };
  const models = {};
  ROTOR_NAMES.forEach((name, k) => {
    const r = new Rotor(name);
    const m = buildRotor({ wiring: r.fwd, notch: r.notch, notchColor: 0xc9a254, notchMark: 0x3d7cc9 });
    m.wires.children.forEach((w) => (w.material = wireDim));
    // White dot on the core next to the ring, marking the core's contact "A".
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 10), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x777777, roughness: 0.3 }));
    dot.position.set(D.ringX1 + 0.07, D.bodyR * Math.cos(0) + 0.01, 0);
    m.core.add(dot);
    m.aDot = dot;
    m.dot.visible = false; // the generic marker from buildRotor; this one sits right by the letters
    m.root.scale.setScalar(S);
    m.root.userData.pick = { type: 'rotorModel', name };
    const tag = nameTag(name);
    tag.position.set(0, 1.7, 0);
    tag.scale.setScalar(0.48);
    m.root.add(tag);
    Object.assign(m, { name, home: V3(BOX.x, BOX_Y + 0.1 + S * D.wheelR, boxRotorZ(k)), slot: undefined, anim: null });
    scene.add(m.root);
    vp.pickables.push(m.root);
    models[name] = m;
  });
  const refls = {};
  REFL_NAMES.forEach((name, k) => {
    const g = buildDisc({ radius: 1.02, width: 0.45, x0: -0.5, color: 0x3a3a3a, pins: 'right' });
    g.scale.setScalar(S);
    g.userData.pick = { type: 'reflModel', name };
    const tag = nameTag('UKW ' + name, true);
    tag.position.set(-0.8, 1.65, 0);
    tag.scale.setScalar(0.62);
    g.add(tag);
    const m = { root: g, name, home: V3(BOX.x, BOX_Y + 0.1 + S * 1.02, boxReflZ(k)), slot: undefined, anim: null };
    g.traverse((o) => o.isMesh && xrayParts.push(o));
    scene.add(g);
    vp.pickables.push(g);
    refls[name] = m;
  });
  const slotModel = (i) => models[enigma.rotors[i].name];
  const LIFT_Y = 1.7;
  function moveTo(m, to, ry, animate) {
    if (!animate) { m.root.position.copy(to); m.root.rotation.y = ry; m.anim = null; return; }
    m.anim = { from: m.root.position.clone(), fromRy: m.root.rotation.y, to, ry, t: 0 };
  }
  // Put every rotor and reflector where the settings say it belongs.
  function placeParts(animate = true) {
    for (const m of Object.values(models)) {
      const s = enigma.rotors.findIndex((r) => r.name === m.name);
      if (s === m.slot) continue;
      m.slot = s;
      if (s >= 0) moveTo(m, V3(ROTOR_X[s], ROTOR_Y, ROTOR_Z), 0, animate);
      else { moveTo(m, m.home, Math.PI / 2, animate); m.set(0, 0); }
    }
    for (const m of Object.values(refls)) {
      const s = m.name === enigma.reflectorName ? 0 : -1;
      if (s === m.slot) continue;
      m.slot = s;
      if (s === 0) moveTo(m, V3(REFL_X, ROTOR_Y, ROTOR_Z), 0, animate);
      else moveTo(m, m.home, Math.PI / 2, animate);
    }
    vp.kick();
  }
  vp.addUpdater((dt) => {
    let busy = false;
    for (const m of [...Object.values(models), ...Object.values(refls)]) {
      const a = m.anim;
      if (!a) continue;
      a.t = Math.min(1, a.t + dt / 1.4);
      const t = a.t;
      const lift = ease(t / 0.3), travel = ease((t - 0.3) / 0.4), drop = ease((t - 0.7) / 0.3);
      const y = t < 0.7 ? a.from.y + (LIFT_Y - a.from.y) * lift : LIFT_Y + (a.to.y - LIFT_Y) * drop;
      m.root.position.set(a.from.x + (a.to.x - a.from.x) * travel, y, a.from.z + (a.to.z - a.from.z) * travel);
      m.root.rotation.y = a.fromRy + (a.ry - a.fromRy) * travel;
      if (t >= 1) m.anim = null; else busy = true;
    }
    return busy;
  });
  const anyMoving = () => [...Object.values(models), ...Object.values(refls)].some((m) => m.anim);

  const etw = buildDisc({ radius: 0.98, width: 0.4, x0: 0.62, color: 0x3a3a3a });
  etw.scale.setScalar(S); etw.position.set(ROTOR_X[2], ROTOR_Y, ROTOR_Z);
  scene.add(etw);
  etw.traverse((o) => o.isMesh && xrayParts.push(o));
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.2, 12).rotateZ(Math.PI / 2), MAT.steel());
  axle.position.set(-0.1, ROTOR_Y, ROTOR_Z);
  scene.add(axle);
  const ptrMat = new THREE.MeshStandardMaterial({ color: 0xd0402c });
  ROTOR_X.forEach((x) => {
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.1, 12), ptrMat);
    c.rotation.x = Math.PI;
    c.position.set(x + S * (D.ringX0 + D.ringX1) / 2, ROTOR_Y + S * D.ringR + 0.1, ROTOR_Z);
    scene.add(c);
  });

  // ---------------------------------------------------------------- lamps
  const lamps = new Array(26);
  const lampPos = new Array(26);
  const lampBase = new THREE.CylinderGeometry(0.25, 0.27, 0.06, 32);
  const lampGlass = new THREE.CylinderGeometry(0.21, 0.21, 0.02, 32).rotateY(Math.PI / 2);
  const lampZ = [-1.18, -0.6, -0.02];
  const lampPlate = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.04, 1.75), MAT.paint(0x1b1c1d));
  lampPlate.position.set(0, 0.02, (lampZ[0] + lampZ[2]) / 2);
  scene.add(lampPlate); xrayParts.push(lampPlate);
  KEY_ROWS.forEach((row, ri) => {
    [...row].forEach((ch, i) => {
      const x = rowX(i, row.length);
      const g = new THREE.Group();
      g.position.set(x, 0.03, lampZ[ri]);
      g.add(new THREE.Mesh(lampBase, MAT.darkSteel()));
      const tex = labelTexture(ch, { bg: '#f4efe0', fg: '#1d1c1a', size: 128, circle: true });
      const mat = new THREE.MeshStandardMaterial({ map: tex, color: 0x4a4740, emissive: 0xffb02a, emissiveMap: tex, emissiveIntensity: 0, roughness: 0.15 });
      const glass = new THREE.Mesh(lampGlass, [MAT.darkSteel(), mat, MAT.darkSteel()]);
      glass.position.y = 0.035;
      g.add(glass);
      scene.add(g);
      lamps[idx(ch)] = { mat, glow: 0 };
      lampPos[idx(ch)] = V3(x, 0, lampZ[ri]);
    });
  });
  const lampLight = new THREE.PointLight(0xffc04a, 0, 2.2, 1.5);
  scene.add(lampLight);

  // ---------------------------------------------------------------- keys
  const keys = new Array(26);
  const keyPos = new Array(26);
  const keyZ = [0.82, 1.48, 2.14];
  const capGeo = new THREE.CylinderGeometry(0.23, 0.23, 0.07, 36).rotateY(Math.PI / 2);
  const rimGeo = new THREE.TorusGeometry(0.235, 0.025, 8, 36).rotateX(Math.PI / 2);
  const stemGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.4, 8);
  const chrome = MAT.steel();
  KEY_ROWS.forEach((row, ri) => {
    [...row].forEach((ch, i) => {
      const x = rowX(i, row.length);
      const g = new THREE.Group();
      g.position.set(x, 0, keyZ[ri]);
      const cap = new THREE.Group();
      // the stem hangs from the cap and slides down into the deck with it
      const stem = new THREE.Mesh(stemGeo, chrome);
      stem.position.y = -0.235;
      cap.add(stem);
      const tex = labelTexture(ch, { bg: '#151515', fg: '#f2efe6', size: 128, circle: true });
      const side = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.4 });
      cap.add(new THREE.Mesh(capGeo, [side, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35 }), side]));
      const rim = new THREE.Mesh(rimGeo, chrome);
      rim.position.y = 0.02;
      cap.add(rim);
      cap.position.y = 0.34;
      g.add(cap);
      g.userData.pick = { type: 'key', i: idx(ch) };
      scene.add(g);
      vp.pickables.push(g);
      keys[idx(ch)] = { cap, travel: 0 };
      keyPos[idx(ch)] = V3(x, 0, keyZ[ri]);
    });
  });

  // ---------------------------------------------------------------- plugboard (front face)
  const sockets = new Array(26);
  const plugPanel = new THREE.Mesh(new THREE.BoxGeometry(cw - 0.5, 1.45, 0.04), MAT.paint(0x26272a));
  plugPanel.position.set(0, -0.86, PLUG_Z + 0.02);
  scene.add(plugPanel); xrayParts.push(plugPanel);
  const plugRowsY = [-0.38, -0.84, -1.3];
  const holeGeo = new THREE.CylinderGeometry(0.038, 0.038, 0.03, 12).rotateX(Math.PI / 2);
  const holeMat = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 1 });
  const padGeo = new THREE.BoxGeometry(0.34, 0.2, 0.02);
  KEY_ROWS.forEach((row, ri) => {
    [...row].forEach((ch, i) => {
      const x = rowX(i, row.length);
      const y = plugRowsY[ri];
      const g = new THREE.Group();
      g.position.set(x, y, PLUG_Z + 0.05);
      const padMat = new THREE.MeshStandardMaterial({ color: 0x3b3c40, roughness: 0.6, metalness: 0.3 });
      g.add(new THREE.Mesh(padGeo, padMat));
      for (const dx of [-0.08, 0.08]) {
        const h = new THREE.Mesh(holeGeo, holeMat);
        h.position.set(dx, 0, 0.005);
        g.add(h);
      }
      const label = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), new THREE.MeshBasicMaterial({ map: labelTexture(ch, { fg: '#d9d3c4', size: 64 }), transparent: true }));
      label.position.set(0, 0.17, 0);
      g.add(label);
      g.userData.pick = { type: 'socket', i: idx(ch) };
      scene.add(g);
      vp.pickables.push(g);
      sockets[idx(ch)] = { padMat, pos: V3(x, y, PLUG_Z + 0.06) };
    });
  });
  const cableGroup = new THREE.Group();
  scene.add(cableGroup);
  const cables = new Map(); // letter -> { mats, color }
  const CABLE_COLORS = [0x7d6a8f, 0x4f8a6e, 0xb4683e, 0x4f6f9e, 0x9a7b2f, 0x8f4f6a, 0x5d7f86, 0x7b8a3f, 0xa0563a, 0x6a5aa0, 0x3f7f7f, 0x8a6a4a, 0x6a8a5a];
  function rebuildCables() {
    for (const c of [...cableGroup.children]) { cableGroup.remove(c); c.geometry && c.geometry.dispose(); }
    cables.clear();
    enigma.plugPairs().forEach(([a, b], k) => {
      const A = sockets[a].pos, B = sockets[b].pos;
      const color = CABLE_COLORS[k % CABLE_COLORS.length];
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
      const span = A.distanceTo(B);
      const sag = 0.35 + span * 0.22;
      const curve = new THREE.CubicBezierCurve3(
        A.clone().add(V3(0, 0, 0.12)),
        A.clone().add(V3(0, -sag, 0.35 + span * 0.05)),
        B.clone().add(V3(0, -sag, 0.35 + span * 0.05)),
        B.clone().add(V3(0, 0, 0.12)),
      );
      const meshes = [new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.028, 8), mat)];
      for (const P of [A, B]) {
        const plug = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.14), mat);
        plug.position.copy(P).add(V3(0, 0, 0.07));
        meshes.push(plug);
      }
      meshes.forEach((m) => cableGroup.add(m));
      const entry = { meshes, mat };
      cables.set(a, entry); cables.set(b, entry);
    });
    vp.kick();
  }

  // ---------------------------------------------------------------- the signal path, drawn inside the case
  const pathGroup = new THREE.Group();
  pathGroup.visible = false; // only shown with the x-ray slider
  scene.add(pathGroup);
  const contact = (x, row, r = D.contactR) => {
    const a = row * STEP;
    return V3(x, ROTOR_Y + S * r * Math.cos(a), ROTOR_Z + S * r * Math.sin(a));
  };
  const X_ETW_L = ROTOR_X[2] + S * 0.62, X_ETW_R = ROTOR_X[2] + S * 1.02;
  const X_REFL_R = REFL_X + S * -0.05;
  const X_L_PLATE = ROTOR_X[0] + S * D.notchX0;
  function tube(points, mat, r = 0.022, group = pathGroup) {
    const p = new THREE.CurvePath();
    for (let i = 0; i < points.length - 1; i++) if (points[i].distanceToSquared(points[i + 1]) > 1e-8) p.add(new THREE.LineCurve3(points[i], points[i + 1]));
    const m = new THREE.Mesh(new THREE.TubeGeometry(p, Math.max(8, points.length * 12), r, 5, false), mat);
    group.add(m);
    return m;
  }
  // Every letter has three wires: key -> socket, socket <-> entry wheel, socket -> lamp.
  const keyRoute = (c) => {
    const k = keyPos[c], s0 = sockets[c].pos;
    return [V3(k.x, 0.1, k.z), V3(k.x, -0.9, k.z), V3(k.x, -0.9, 2.9), V3(s0.x, s0.y, 2.9), V3(s0.x, s0.y, 3.1)];
  };
  const etwRoute = (c) => {
    const s0 = sockets[c].pos, e = contact(X_ETW_R, c);
    const xr = X_ETW_R + 0.18 + (c % 13) * 0.014, yf = -1.5 + Math.floor(c / 13) * 0.04;
    return [V3(s0.x, s0.y, 3.1), V3(s0.x, s0.y, 2.85), V3(s0.x, yf, 2.85), V3(xr, yf, 2.85), V3(xr, yf, ROTOR_Z), V3(xr, e.y, e.z), e, contact(X_ETW_L, c)];
  };
  const lampRoute = (c) => {
    const s0 = sockets[c].pos, lp = lampPos[c];
    return [V3(s0.x, s0.y, 3.1), V3(s0.x, s0.y, 2.7), V3(lp.x, -0.7, 2.7), V3(lp.x, -0.7, lp.z), V3(lp.x, 0.0, lp.z)];
  };
  // Inside the reflector each pair of contacts is joined by a wire that goes
  // into the disc, crosses over and comes back out. Every pair turns at its own
  // depth, spread across the whole thickness of the disc, so the wires don't
  // overlap and can be seen through it with x-ray.
  const reflDepth = (a, b) => {
    const pairs = [];
    enigma.reflector.forEach((y, x) => { if (y > x) pairs.push(x); });
    const i = Math.max(0, pairs.indexOf(Math.min(a, b)));
    return X_REFL_R - S * (0.05 + (0.33 * i) / Math.max(1, pairs.length - 1));
  };
  const reflRoute = (a, b) => {
    const xd = reflDepth(a, b);
    return [contact(X_L_PLATE, a), contact(X_REFL_R, a), contact(xd, a), contact(xd, a, 0.42), contact(xd, b, 0.42), contact(xd, b), contact(X_REFL_R, b), contact(X_L_PLATE, b)];
  };

  // The whole wiring harness, drawn faintly when the case is see-through.
  const harness = new THREE.Group();
  harness.visible = false;
  scene.add(harness);
  const harnessMat = new THREE.MeshStandardMaterial({ color: 0xa9845c, roughness: 0.6, metalness: 0.3, transparent: true, opacity: 0.7 });
  const reflHarness = new THREE.Group();
  harness.add(reflHarness);
  for (let c = 0; c < 26; c++) {
    tube(keyRoute(c), harnessMat, 0.007, harness);
    tube(etwRoute(c), harnessMat, 0.007, harness);
    tube(lampRoute(c), harnessMat, 0.007, harness);
  }
  function rebuildReflHarness() {
    for (const c of [...reflHarness.children]) { reflHarness.remove(c); c.geometry.dispose(); }
    enigma.reflector.forEach((b2, a2) => { if (b2 > a2) tube(reflRoute(a2, b2), wireDim, 0.008, reflHarness); });
  }
  rebuildReflHarness();

  function clearPath() {
    for (const c of [...pathGroup.children]) { pathGroup.remove(c); c.geometry.dispose(); }
    Object.values(models).forEach((m) => m.wires.children.forEach((w) => (w.material = wireDim)));
    for (const { mat } of new Set(cables.values())) mat.emissive.setHex(0x000000);
  }
  function showPath(p) {
    clearPath();
    if (!p) { vp.kick(); return; }
    tube(keyRoute(p[0]), glowFwd);
    if (p[1] !== p[0]) cables.get(p[0]).mat.emissive.setHex(0x8a2a08);
    tube(etwRoute(p[1]), glowFwd);
    const R = enigma.rotors;
    [[2, p[1]], [1, p[2]], [0, p[3]]].forEach(([i, row]) => {
      slotModel(i).wires.children[mod(row + R[i].shift)].material = glowFwd;
    });
    const rr = reflRoute(p[4], p[5]);
    const mid = rr[3].clone().lerp(rr[4], 0.5);
    tube([rr[0], rr[1], rr[2], rr[3], mid], glowFwd);
    tube([mid, rr[4], rr[5], rr[6], rr[7]], glowBack);
    [[0, p[5]], [1, p[6]], [2, p[7]]].forEach(([i, row]) => {
      slotModel(i).wires.children[R[i].inv[mod(row + R[i].shift)]].material = glowBack;
    });
    tube(etwRoute(p[8]).reverse(), glowBack);
    if (p[9] !== p[8]) cables.get(p[8]).mat.emissive.setHex(0x0d3478);
    tube(lampRoute(p[9]), glowBack);
    vp.kick();
  }

  // ---------------------------------------------------------------- x-ray
  let xray = 0;
  let rotorMix = 1; // how far the rotors fade relative to the case (per setup step)
  function setXray(t) {
    xray = t;
    for (const m of xrayParts) {
      const was = m.material.transparent;
      m.material.transparent = t > 0.001;
      m.material.opacity = 1 - t * 0.88;
      m.material.depthWrite = t < 0.3;
      if (was !== m.material.transparent) m.material.needsUpdate = true;
    }
    Object.values(models).forEach((m) => m.setTransparency(t * rotorMix));
    pathGroup.visible = t > 0.02;
    harness.visible = t > 0.02;
    harnessMat.opacity = Math.min(0.75, t);
    vp.kick();
  }
  placeParts(false);

  // ---------------------------------------------------------------- state & animation
  // mode: 'type'  – keys step the rotors and add to the message
  //       'probe' – setting up: keys still step the rotors and light a lamp,
  //                 like the real machine, but aren't added to the message
  let mode = 'type';
  const st = { key: null, source: 'key', t: 0, plan: null, committed: false, lit: null, path: null, releaseQueued: false, selSocket: null };
  const tapeIn = [], tapeOut = [];
  let msgStart = null;
  let msgIn = null;
  let auto = null;
  let autoBtn = null;
  let probe = null;
  const listeners = [];
  const changed = () => listeners.forEach((f) => f());

  const ringDisp = enigma.rotors.map((r) => r.ring);
  const ringLift = [0, 0, 0];
  let ringsOut = 0; // > 0 while the ring step is open: rings sit slightly pulled out
  function showRotors() {
    enigma.rotors.forEach((r, i) => {
      const p = st.plan && !st.committed && st.plan.moves[i] ? ease(clamp((st.t - 0.15) / 0.7)) : 0;
      const m = slotModel(i);
      m.set(r.pos + p, ringDisp[i]);
      m.ring.position.x = -0.5 * Math.max(ease(ringLift[i]), ringsOut * 0.25);
    });
    // The reflector sits flush against the left rotor: slide it aside while that ring is pulled out.
    const rf = refls[enigma.reflectorName];
    if (rf && !rf.anim && rf.slot === 0) rf.root.position.x = REFL_X - S * 0.5 * Math.max(ease(ringLift[0]), ringsOut * 0.25);
  }
  vp.addUpdater((dt) => {
    let busy = false;
    enigma.rotors.forEach((r, i) => {
      let d = mod(r.ring - ringDisp[i]);
      if (d > 13) d -= 26;
      const moving = Math.abs(d) > 1e-3;
      // lift the ring first, then turn the core, then drop the ring back
      if (moving) {
        ringLift[i] = Math.min(1, ringLift[i] + dt * 4);
        if (ringLift[i] >= 1) ringDisp[i] += Math.sign(d) * Math.min(Math.abs(d), dt * Math.max(6, Math.abs(d) * 3));
        busy = true;
      } else {
        ringDisp[i] = r.ring;
        if (ringLift[i] > 0) { ringLift[i] = Math.max(0, ringLift[i] - dt * 3); busy = true; }
      }
    });
    if (busy) showRotors();
    return busy;
  });
  function light(path) {
    st.path = path;
    st.lit = path ? path[9] : null;
    showPath(path);
  }

  function keyDown(k, source = 'key') {
    if (st.key !== null) finishPress();
    if (source !== 'auto') stopAuto();
    if (mode === 'type' && tapeIn.length === 0) msgStart = enigma.positions;
    st.key = k; st.source = source; st.t = 0; st.committed = false; st.releaseQueued = false;
    st.plan = enigma.stepPlan();
    st.before = alphabet();
    light(null); // the previous lamp goes out as soon as the next key goes down
    vp.kick();
  }
  function finishPress() {
    if (!st.committed && st.key !== null) commit();
    keyUp(true);
  }
  function commit() {
    enigma.step();
    st.committed = true;
    const path = enigma.trace(st.key);
    light(path);
    st.lastBefore = st.before;
    if (mode === 'probe') { probe = st.key; renderWindows(); changed(); return; } // setting up: not part of the message
    tapeIn.push(L(st.key)); tapeOut.push(L(path[9]));
    if (st.source !== 'text' && msgIn) msgIn.value += L(st.key);
    renderTape();
    renderWindows();
    changed();
  }
  function keyUp(immediate = false) {
    if (st.key === null) return;
    if (!st.committed && !immediate) { st.releaseQueued = true; return; }
    st.key = null; st.plan = null; // the lamp stays lit until the next key press
    vp.kick();
  }
  function tap(k, source) {
    keyDown(k, source);
    setTimeout(() => { if (st.key === k && st.source === source) keyUp(); }, 170);
  }
  function recompute(letters) {
    st.key = null; st.plan = null; st.committed = false;
    if (msgStart) enigma.positions = msgStart;
    tapeIn.length = tapeOut.length = 0;
    let last = null;
    if (!letters.length) msgStart = null;
    else {
      msgStart = enigma.positions;
      for (const ch of letters) {
        st.lastBefore = alphabet();
        const r = enigma.press(idx(ch));
        tapeIn.push(ch); tapeOut.push(L(r.out));
        last = r.path;
      }
    }
    light(last);
    renderTape(); renderWindows(); changed(); vp.kick();
  }
  // Settings changed: re-run the message, or refresh the test current.
  function resettle() {
    if (mode === 'probe') { if (probe !== null) light(enigma.trace(probe)); }
    else if (tapeIn.length) recompute(tapeIn.join(''));
    else light(null);
    changed();
  }
  function newMessage(rewind = false) {
    stopAuto();
    st.key = null; st.plan = null; st.committed = false;
    if (rewind && msgStart) enigma.positions = msgStart;
    msgStart = null;
    tapeIn.length = tapeOut.length = 0;
    st.lastBefore = null;
    if (msgIn) msgIn.value = '';
    light(null);
    renderTape(); renderWindows(); changed(); vp.kick();
  }
  function stopAuto() {
    if (!auto) return;
    clearInterval(auto.timer);
    auto = null;
    if (autoBtn) autoBtn.textContent = 'Auto-type it';
  }
  function autoType(text) {
    stopAuto();
    const letters = text.toUpperCase().replace(/[^A-Z]/g, '');
    let i = 0;
    auto = { timer: setInterval(() => {
      if (i >= letters.length) { stopAuto(); return; }
      tap(idx(letters[i++]), 'auto');
    }, 320) };
    if (autoBtn) autoBtn.textContent = 'Stop';
  }
  // What every key would light right now (without stepping).
  function alphabet() { return [...Array(26).keys()].map((c) => enigma.encode(c)); }

  vp.addUpdater((dt) => {
    let busy = false;
    if (st.key !== null && !st.committed) {
      st.t = Math.min(1, st.t + dt / 0.16);
      if (st.t >= 1) { commit(); if (st.releaseQueued) keyUp(true); }
      busy = true;
    }
    for (let k = 0; k < 26; k++) {
      const K = keys[k];
      const want = st.key === k ? (st.committed ? 1 : st.t) : 0;
      if (Math.abs(K.travel - want) > 1e-3) {
        K.travel += (want - K.travel) * Math.min(1, dt * (want > K.travel ? 60 : 25));
        busy = true;
      } else K.travel = want;
      K.cap.position.y = 0.34 - 0.2 * K.travel;
    }
    for (let k = 0; k < 26; k++) {
      const Lp = lamps[k];
      const want = st.lit === k ? 1 : 0;
      if (Math.abs(Lp.glow - want) > 1e-3) {
        Lp.glow += (want - Lp.glow) * Math.min(1, dt * (want ? 30 : 12));
        busy = true;
      } else Lp.glow = want;
      Lp.mat.emissiveIntensity = Lp.glow * 2.2;
      Lp.mat.color.setRGB(0.07 + 0.93 * Lp.glow, 0.065 + 0.9 * Lp.glow, 0.055 + 0.75 * Lp.glow);
    }
    if (st.lit !== null) {
      const p = lampPos[st.lit];
      lampLight.position.set(p.x, 0.5, p.z);
      lampLight.intensity = 2.5 * lamps[st.lit].glow;
    } else lampLight.intensity = 0;
    showRotors();
    return busy;
  });

  // ---------------------------------------------------------------- picking
  function nudge(i, d) {
    if (st.key !== null && !st.committed) return;
    if (mode === 'type' && tapeIn.length) newMessage(false); // turning a rotor by hand starts a new message
    enigma.rotors[i].pos = mod(enigma.rotors[i].pos + d);
    renderWindows(); resettle(); vp.kick();
  }
  vp.onPick = (obj, e) => {
    const p = obj.userData.pick;
    if (p.type === 'key') { if (inputAllowed()) keyDown(p.i); return true; }
    if (p.type === 'rotorModel') {
      if (anyMoving()) return true;
      const m = models[p.name];
      if (m.slot >= 0) nudge(m.slot, e.shiftKey ? -1 : 1); // in the machine: turn it
      else { setRotorType(selectedSlot, p.name); selectedSlot = (selectedSlot + 1) % 3; afterPartsChange(); } // in the box: put it in
      return true;
    }
    if (p.type === 'reflModel') { setReflectorName(p.name); afterPartsChange(); return true; }
    if (p.type === 'socket') {
      const i = p.i;
      if (st.selSocket === null) {
        if (enigma.plug[i] !== i) { enigma.disconnect(i); plugsChanged(); }
        else { st.selSocket = i; sockets[i].padMat.color.setHex(0xc9a24a); }
      } else {
        sockets[st.selSocket].padMat.color.setHex(0x3b3c40);
        if (st.selSocket !== i && enigma.plugPairs().length < 13) { enigma.connect(st.selSocket, i); plugsChanged(); }
        st.selSocket = null;
      }
      vp.kick();
      return true;
    }
    return false;
  };
  vp.onRelease = () => keyUp();
  let inputAllowed = () => true;
  const machineApi = {};
  registerKeys(host, (k, type) => { if (type === 'down') { if (inputAllowed()) keyDown(k); } else keyUp(); });

  // ---------------------------------------------------------------- DOM: x-ray, windows, message, output
  const xctl = el('div', { class: 'controls xray-row' });
  (panel ? host : fig).append(xctl);
  const xraySlider = slider(xctl, { label: 'x-ray', min: 0, max: 1, step: 0.01, value: 0, format: (v) => (v < 0.02 ? 'off' : Math.round(v * 100) + '%'), onInput: setXray });
  // Ease the x-ray (and how much the rotors fade with it) to a step's level.
  let xTween = null;
  function easeXray(to, mix = 1, dur = 0.7) {
    xTween = { from: xray, to, mixFrom: rotorMix, mixTo: mix, k: 0, dur };
    vp.kick();
  }
  xraySlider.input.addEventListener('input', () => { if (xTween) { rotorMix = xTween.mixTo; xTween = null; setXray(xraySlider.value); } });
  vp.addUpdater((dt) => {
    if (!xTween) return false;
    const w = xTween;
    w.k = Math.min(1, w.k + dt / w.dur);
    const e = ease(w.k);
    rotorMix = w.mixFrom + (w.mixTo - w.mixFrom) * e;
    const v = w.from + (w.to - w.from) * e;
    xraySlider.set(v);
    setXray(v);
    if (w.k >= 1) xTween = null;
    return !!xTween;
  });
  if (panel) {
    const re = el('button', { type: 'button', class: 'btn ghost small recentre', title: 'Frame this step again' }, 'Re-centre');
    re.onclick = () => { if (vp.framing) vp.flyToFit(vp.framing, 0.8); };
    xctl.append(re);
    // frame the machine above these floating controls
    new ResizeObserver(() => { vp.insetBottom = xctl.offsetHeight + 12; vp.resize(); vp.kick(); }).observe(xctl);
  }
  xctl.append(el('span', { class: 'xray-hint' }, 'Fade the case to see the current flow inside: ', el('span', { class: 'c-fwd' }, 'in'), ' and ', el('span', { class: 'c-back' }, 'back out'), '.'));

  const info = el('div', { class: 'machine-info' });
  side.append(info);
  const windows = el('div', { class: 'windows small' });
  const msgBox = el('div', { class: 'message' });
  info.append(windows, msgBox);
  msgIn = el('textarea', {
    class: 'message-in', rows: '2', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'characters',
    placeholder: 'Type or paste a message here…', 'aria-label': 'message to encrypt or decrypt',
  });
  const outText = el('div', { class: 'message-out', 'aria-live': 'polite' });
  const copyBtn = el('button', { class: 'btn ghost small', type: 'button' }, 'Copy');
  msgBox.append(el('div', { class: 'message-label' }, 'Keys pressed'), msgIn, el('div', { class: 'message-label' }, 'Lamps lit', copyBtn), outText);
  msgIn.addEventListener('input', () => {
    stopAuto();
    const letters = msgIn.value.toUpperCase().replace(/[^A-Z]/g, '');
    const done = tapeIn.join('') + (st.key !== null && !st.committed ? L(st.key) : '');
    if (letters === done) return;
    if (letters.length === done.length + 1 && letters.startsWith(done)) tap(idx(letters[letters.length - 1]), 'text');
    else recompute(letters);
  });
  copyBtn.addEventListener('click', () => {
    const t = tapeOut.join('').replace(/(.{5})/g, '$1 ').trim();
    if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => { copyBtn.textContent = 'Copied'; setTimeout(() => (copyBtn.textContent = 'Copy'), 1200); }, () => {});
  });
  const windowBoxes = [windows];
  function renderWindows() {
    for (const box of windowBoxes) {
      box.innerHTML = '';
      enigma.rotors.forEach((r, i) => {
        const up = el('button', { class: 'nudge', type: 'button', 'aria-label': 'next letter' }, '▲');
        const dn = el('button', { class: 'nudge', type: 'button', 'aria-label': 'previous letter' }, '▼');
        up.onclick = () => nudge(i, 1);
        dn.onclick = () => nudge(i, -1);
        box.append(el('div', { class: 'win' }, up, el('div', { class: 'letter' }, L(r.pos)), dn, el('div', { class: 'cap' }, r.name)));
      });
    }
  }
  function renderTape() {
    const t = tapeOut.join('').replace(/(.{5})/g, '$1 ').trim();
    outText.textContent = t || '·';
    outText.classList.toggle('empty', !t);
  }
  const btns = el('div', { class: 'btn-row' });
  info.append(btns);
  button(btns, 'Clear', () => newMessage(false), 'ghost');
  button(btns, 'Rewind rotors', () => newMessage(true), 'ghost').title = 'Clear the message and turn the rotors back to where it started';
  if (hint) info.append(el('div', { class: 'hint' }, 'Type on your keyboard, click the keys, or use the message box. Drag to look around. Click a rotor to turn it, or two plug sockets to connect a cable.'));

  // ---------------------------------------------------------------- settings helpers
  let plugInputs = [];
  let syncSettingsUI = () => {};
  function syncPlugText() {
    const t = enigma.plugPairs().map(([a, b]) => L(a) + L(b)).join(' ');
    plugInputs.forEach((i) => { if (document.activeElement !== i) i.value = t; });
  }
  function plugsChanged() { rebuildCables(); syncPlugText(); resettle(); }
  let selectedSlot = 0;
  function setRotorType(i, name) {
    const other = enigma.rotors.findIndex((o, j) => j !== i && o.name === name);
    if (other >= 0) enigma.rotors[other].setType(enigma.rotors[i].name);
    enigma.rotors[i].setType(name);
    placeParts();
  }
  function setReflectorName(n) {
    enigma.setReflector(n);
    rebuildReflHarness();
    placeParts();
  }
  function afterPartsChange() { syncSettingsUI(); renderWindows(); resettle(); }
  function applyConfig(cfg, parts = ['rotors', 'rings', 'plugs', 'positions']) {
    if (mode === 'type') newMessage(false);
    if (parts.includes('rotors')) { cfg.rotors.forEach((n, i) => { if (enigma.rotors[i].name !== n) setRotorType(i, n); }); setReflectorName(cfg.reflector); }
    if (parts.includes('rings')) cfg.rings.forEach((v, i) => (enigma.rotors[i].ring = v));
    if (parts.includes('positions')) enigma.positions = cfg.positions;
    if (parts.includes('plugs')) { enigma.plug = [...Array(26).keys()]; cfg.plugs.forEach(([a, b]) => enigma.connect(a, b)); rebuildCables(); }
    syncPlugText(); syncSettingsUI(); renderWindows(); resettle();
    vp.kick();
  }
  const letterOpts = (sel) => [...ALPHA].map((c, i) => el('option', Object.assign({ value: i }, i === sel ? { selected: '' } : {}), `${String(i + 1).padStart(2, '0')} · ${c}`));
  const uiSyncers = [];
  function rotorControls() {
    const grid = el('div', { class: 'settings-grid' });
    grid.append(el('div', { class: 's-head' }, ''), ...['Left', 'Middle', 'Right'].map((t) => el('div', { class: 's-head' }, t)));
    grid.append(el('div', { class: 's-label' }, 'Rotor'));
    const sels = enigma.rotors.map((r, i) => {
      const s = el('select', { 'aria-label': ['left', 'middle', 'right'][i] + ' rotor' });
      Object.keys(ROTORS).forEach((n) => s.append(el('option', { value: n }, n)));
      s.addEventListener('change', () => { setRotorType(i, s.value); afterPartsChange(); });
      grid.append(s);
      return s;
    });
    grid.append(el('div', { class: 's-label' }, 'Reflector'));
    const refSel = el('select', { 'aria-label': 'reflector' });
    Object.keys(REFLECTORS).forEach((n) => refSel.append(el('option', { value: n }, 'UKW-' + n)));
    refSel.addEventListener('change', () => { setReflectorName(refSel.value); resettle(); });
    grid.append(refSel);
    uiSyncers.push(() => { sels.forEach((s, i) => (s.value = enigma.rotors[i].name)); refSel.value = enigma.reflectorName; });
    return grid;
  }
  // Slots in the machine + the box of rotors, each card showing its wiring.
  function rotorPicker() {
    const wrap = el('div', { class: 'picker' });
    const slotsEl = el('div', { class: 'picker-slots' });
    const boxEl = el('div', { class: 'picker-box' });
    const reflEl = el('div', { class: 'picker-refl' });
    wrap.append(
      el('div', { class: 'picker-label' }, 'In the machine, left to right'), slotsEl,
      el('div', { class: 'picker-label' }, 'The rotor box'), boxEl,
      el('div', { class: 'picker-label' }, 'Reflector'), reflEl,
    );
    const SVGNS = 'http://www.w3.org/2000/svg';
    const wiringSvg = (fwd) => {
      const svg = document.createElementNS(SVGNS, 'svg');
      svg.setAttribute('viewBox', '0 0 158 40');
      svg.setAttribute('class', 'mini-wiring');
      let d = '';
      fwd.forEach((o, i) => { d += `M${3 + i * 6} 3C${3 + i * 6} 20 ${3 + o * 6} 20 ${3 + o * 6} 37`; });
      const path = document.createElementNS(SVGNS, 'path');
      path.setAttribute('d', d);
      svg.append(path);
      return svg;
    };
    const render = () => {
      slotsEl.innerHTML = '';
      ['Left', 'Middle', 'Right'].forEach((t, i) => {
        const b = el('button', { type: 'button', class: 'slot' + (i === selectedSlot ? ' sel' : '') },
          el('span', { class: 'slot-name' }, t), el('span', { class: 'slot-rotor' }, enigma.rotors[i].name));
        b.onclick = () => { selectedSlot = i; render(); };
        slotsEl.append(b);
      });
      boxEl.innerHTML = '';
      for (const name of ROTOR_NAMES) {
        const r = new Rotor(name);
        const where = enigma.rotors.findIndex((x) => x.name === name);
        const card = el('button', { type: 'button', class: 'rotor-card' + (where >= 0 ? ' used' : '') },
          el('span', { class: 'rc-name' }, name),
          wiringSvg(r.fwd),
          el('span', { class: 'rc-map' }, [0, 1, 2].map((c) => ALPHA[c] + '→' + ALPHA[r.fwd[c]]).join(' ') + ' …'),
          el('span', { class: 'rc-where' }, where >= 0 ? 'in ' + ['left', 'middle', 'right'][where] + ' slot' : 'in the box'));
        card.onclick = () => {
          if (anyMoving()) return;
          setRotorType(selectedSlot, name);
          selectedSlot = (selectedSlot + 1) % 3;
          afterPartsChange();
        };
        boxEl.append(card);
      }
      reflEl.innerHTML = '';
      for (const n of REFL_NAMES) {
        const b = el('button', { type: 'button', class: 'refl-btn' + (enigma.reflectorName === n ? ' on' : '') }, 'UKW-' + n);
        b.onclick = () => { setReflectorName(n); afterPartsChange(); };
        reflEl.append(b);
      }
    };
    uiSyncers.push(render);
    render();
    return wrap;
  }
  // For each rotor: a strip with the ring's letters on top and the core's
  // contacts underneath, offset by the ring setting.
  function ringPicker() {
    const wrap = el('div', { class: 'ringpick' });
    const rows = enigma.rotors.map((_, i) => {
      const row = el('div', { class: 'rp-row' });
      wrap.append(row);
      return row;
    });
    const render = () => {
      enigma.rotors.forEach((r, i) => {
        const row = rows[i];
        row.innerHTML = '';
        const dec = el('button', { type: 'button', class: 'nudge big', 'aria-label': 'ring setting down' }, '◀');
        const inc = el('button', { type: 'button', class: 'nudge big', 'aria-label': 'ring setting up' }, '▶');
        dec.onclick = () => { r.ring = mod(r.ring - 1); resettle(); vp.kick(); };
        inc.onclick = () => { r.ring = mod(r.ring + 1); resettle(); vp.kick(); };
        const head = el('div', { class: 'rp-head' },
          el('span', { class: 'rp-name' }, ['Left', 'Middle', 'Right'][i] + ' · rotor ' + r.name),
          el('span', { class: 'rp-set' }, dec, el('b', {}, String(r.ring + 1).padStart(2, '0')), el('span', { class: 'muted' }, ' = ' + L(r.ring)), inc));
        row.append(head, ringStrip(r));
        const coreAt = mod(r.pos - r.ring);
        row.append(el('div', { class: 'rp-note' },
          'Dot (core contact A) under ', el('b', {}, L(r.ring)), '. The window shows ', el('b', {}, L(r.pos)),
          ', but the wiring underneath is turned to ', el('b', {}, L(coreAt)),
          r.ring ? ` (where it would be at window ${L(coreAt)} with ring 01).` : ' (ring 01: letters and wiring agree).'));
      });
    };
    uiSyncers.push(render);
    listeners.push(render);
    render();
    return wrap;
  }
  function ringStrip(r) {
    const NS = 'http://www.w3.org/2000/svg';
    const W = 26 * 13;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} 58`);
    svg.setAttribute('class', 'ring-strip');
    const add = (tag, attrs, text) => {
      const e = document.createElementNS(NS, tag);
      for (const k in attrs) e.setAttribute(k, attrs[k]);
      if (text != null) e.textContent = text;
      svg.append(e);
      return e;
    };
    const x = (i) => i * 13 + 6.5;
    // ring: letters, the window letter and the notch
    add('rect', { x: 0, y: 2, width: W, height: 20, rx: 4, class: 'rs-ring' });
    add('rect', { x: x(r.pos) - 6.5, y: 2, width: 13, height: 20, class: 'rs-window' });
    add('rect', { x: x(r.notch) - 6.5, y: 0, width: 13, height: 3, class: 'rs-notch' });
    for (let i = 0; i < 26; i++) add('text', { x: x(i), y: 16, class: 'rs-letter' + (i === r.pos ? ' win' : '') }, ALPHA[i]);
    // core: contacts, shifted by the ring setting. Core contact k sits under letter k + ring.
    add('rect', { x: 0, y: 32, width: W, height: 20, rx: 4, class: 'rs-core' });
    for (let k = 0; k < 26; k++) {
      const col = mod(k + r.ring);
      add('circle', { cx: x(col), cy: 42, r: k === 0 ? 4.5 : 2, class: k === 0 ? 'rs-dot' : 'rs-pin' });
    }
    const under = mod(r.pos); // column of the window
    add('line', { x1: x(under), y1: 22, x2: x(under), y2: 32, class: 'rs-link' });
    return svg;
  }
  function ringControls() {
    const grid = el('div', { class: 'settings-grid' });
    grid.append(el('div', { class: 's-head' }, ''), ...['Left', 'Middle', 'Right'].map((t) => el('div', { class: 's-head' }, t)));
    grid.append(el('div', { class: 's-label' }, 'Ring setting'));
    const sels = enigma.rotors.map((r, i) => {
      const s = el('select', { 'aria-label': ['left', 'middle', 'right'][i] + ' ring setting' }, ...letterOpts(r.ring));
      s.addEventListener('change', () => { enigma.rotors[i].ring = +s.value; resettle(); vp.kick(); });
      grid.append(s);
      return s;
    });
    uiSyncers.push(() => sels.forEach((s, i) => (s.value = enigma.rotors[i].ring)));
    return grid;
  }
  function plugControls() {
    const input = el('input', { type: 'text', spellcheck: 'false', autocomplete: 'off', placeholder: 'e.g. AV BS CG DL', 'aria-label': 'plugboard pairs' });
    const apply = () => {
      const { pairs } = parsePlugboard(input.value);
      enigma.plug = [...Array(26).keys()];
      pairs.forEach(([a, b]) => enigma.connect(a, b));
      rebuildCables(); resettle();
    };
    input.addEventListener('input', apply);
    input.addEventListener('change', () => { apply(); syncPlugText(); });
    plugInputs.push(input);
    return el('label', { class: 'field grow' }, el('span', {}, 'Cables (pairs of letters)'), input);
  }
  function positionControls() {
    const box = el('div', { class: 'windows' });
    windowBoxes.push(box);
    renderWindows();
    return box;
  }
  syncSettingsUI = () => uiSyncers.forEach((f) => f());

  if (settings) {
    const panel = el('div', { class: 'settings' });
    fig.append(panel);
    panel.append(rotorControls(), ringControls());
    const row2 = el('div', { class: 'settings-row' });
    row2.append(plugControls());
    panel.append(row2);
  }

  // ---------------------------------------------------------------- guided setup
  if (guide) buildGuide();
  function buildGuide() {
    let target = null;   // a key sheet to follow, or null when you choose your own settings
    let incoming = null; // { title, cipher, note } – a message waiting to be decoded
    let source = 'own';  // 'own' | preset id | 'link'
    mode = 'probe';
    probe = idx('A');
    const g = el('div', { class: 'guide' });
    side.insertBefore(g, info); // instructions sit right under (or beside) the machine

    // ---------------- start bar: your own settings or a ready-made message
    const startBar = el('div', { class: 'startbar' });
    const banner = el('div', { class: 'banner' });
    g.append(startBar, banner);
    const presets = guide.presets || [];
    function renderStart() {
      startBar.innerHTML = '';
      startBar.append(el('span', { class: 'sb-label' }, 'Start with'));
      const mk = (id, label, fn) => {
        const b = el('button', { type: 'button', class: 'sb-btn' + (source === id ? ' on' : '') }, label);
        b.onclick = fn;
        startBar.append(b);
      };
      mk('own', 'Your own settings', () => useOwn());
      presets.forEach((p) => mk(p.id, p.title, () => usePreset(p)));
      if (source === 'link') mk('link', 'Message from a friend', () => {});
      banner.innerHTML = '';
      if (source === 'own') {
        banner.append(el('span', {}, 'Choose any settings you like, step by step, then type a message. You get a code and a link to send to a friend.'));
      } else if (panel) {
        banner.append(el('span', {}, target ? 'Follow the key sheet on the left, one step at a time.' : 'Read the note on the left, then set up the machine.'));
      } else if (incoming) {
        banner.append(el('span', {}, incoming.note || ''));
        if (target) button(banner, 'Skip the setup and decode it', () => { applyConfig(target); go(4); }, 'small');
      }
    }
    function useOwn() {
      target = null; incoming = null; source = 'own';
      renderStart(); go(0);
    }
    function usePreset(p) {
      target = p.sheet; incoming = { title: p.title, cipher: p.cipher, note: p.note }; source = p.id;
      renderStart(); go(0);
    }

    // ---------------- key sheet: the one you follow, or the one you're making
    const sheetEl = el('div', { class: 'keysheet' });
    g.append(sheetEl);
    // On the full-screen page the note and the key sheet lie on a sheet of paper
    // to the left of the machine; the camera frames the machine beside it.
    let dock = null, noteEl = null;
    if (panel) {
      dock = el('div', { class: 'sheet-dock' });
      const tab = el('button', { type: 'button', class: 'sheet-tab', 'aria-expanded': 'true' });
      const paper = el('div', { class: 'paper' });
      noteEl = el('div', { class: 'paper-note' });
      const close = el('button', { type: 'button', class: 'paper-close', 'aria-label': 'Put the sheet away' }, '×');
      paper.append(close, noteEl, sheetEl);
      dock.append(tab, paper);
      host.append(dock);
      const roomy = () => host.clientWidth >= 720 && host.clientHeight >= 420;
      let open = roomy();
      const setOpen = (o) => {
        open = o;
        dock.classList.toggle('open', o);
        tab.setAttribute('aria-expanded', String(o));
        tab.textContent = target ? 'Key sheet' : incoming ? 'Note' : 'Your key sheet';
        if (dock.fit) dock.fit();
      };
      dock.refreshTab = () => setOpen(open);
      tab.onclick = () => setOpen(true);
      close.onclick = () => setOpen(false);
      setOpen(open);
      let wasRoomy = roomy();
      const fit = () => {
        const r = roomy();
        if (r !== wasRoomy) { wasRoomy = r; setOpen(r); }
        // beside the machine when there's room; over it (no inset) on small screens
        const want = open && r ? paper.offsetWidth + 16 : 0;
        if (want !== (vp.insetLeft || 0)) { vp.insetLeft = want; vp.resize(); vp.kick(); }
      };
      const ro = new ResizeObserver(fit);
      ro.observe(host); ro.observe(paper);
      dock.fit = fit;
    }
    const fmtRings = (r) => r.map((v) => String(v + 1).padStart(2, '0')).join(' ');
    const fmtPlugs = (p) => p.map(([a, b]) => L(a) + L(b)).join(' ') || 'none';
    const current = () => ({
      rotors: enigma.rotors.map((r) => r.name), reflector: enigma.reflectorName,
      rings: enigma.rotors.map((r) => r.ring), positions: mode === 'type' && msgStart ? msgStart : enigma.positions,
      plugs: enigma.plugPairs(),
    });
    function renderSheet() {
      const sh = target || current();
      sheetEl.innerHTML = '';
      if (noteEl) {
        noteEl.innerHTML = '';
        if (incoming) {
          noteEl.append(el('div', { class: 'paper-kicker' }, source === 'link' ? 'Message from a friend' : 'Message'),
            el('div', { class: 'paper-title' }, incoming.title), el('p', {}, incoming.note || ''));
          if (target) button(noteEl, 'Skip the setup and decode it', () => { applyConfig(target); go(4); }, 'small');
        }
        dock.refreshTab();
      }
      const head = el('div', { class: 'keysheet-head' },
        el('div', { class: 'keysheet-title' }, target ? 'Key sheet to follow' : incoming ? 'Settings not included · your machine' : 'Your key sheet'),
        target ? null : el('span', { class: 'keysheet-sub' }, incoming ? 'Ask the sender for theirs and set these to match.' : 'Whoever reads your message needs exactly these settings.'));
      if (!target) {
        const rb = el('button', { type: 'button', class: 'btn ghost small' }, 'Random settings');
        rb.onclick = () => { applyConfig(randomKey()); go(steps.length - 1); }; // settings done: straight to typing
        head.append(rb);
      }
      sheetEl.append(head);
      const row = el('div', { class: 'keysheet-row' });
      sheetEl.append(row);
      const cols = [
        ['rotors', 'Walzenlage', 'rotors', `${sh.reflector} · ${sh.rotors.join(' ')}`],
        ['rings', 'Ringstellung', 'ring settings', fmtRings(sh.rings)],
        ['plugs', 'Steckerverbindungen', 'plugboard', fmtPlugs(sh.plugs)],
        ['positions', 'Grundstellung', 'start position', sh.positions.map(L).join(' ')],
      ];
      for (const [k, de, en, val] of cols) {
        const ok = target && checks[k]();
        const c = el('button', { type: 'button', class: 'ks-cell' + (steps[cur].key === k ? ' on' : '') + (ok ? ' ok' : '') },
          el('div', { class: 'ks-de' }, de), el('div', { class: 'ks-en' }, en), el('div', { class: 'ks-val mono' }, val),
          el('div', { class: 'ks-check' }, ok ? '✓ set' : ''));
        c.onclick = () => go(steps.findIndex((x) => x.key === k));
        row.append(c);
      }
    }
    function randomKey() {
      const names = [...ROTOR_NAMES].sort(() => Math.random() - 0.5).slice(0, 3);
      const letters = [...Array(26).keys()].sort(() => Math.random() - 0.5);
      const plugs = [];
      for (let i = 0; i < 20; i += 2) plugs.push([letters[i], letters[i + 1]]);
      const r = () => Math.floor(Math.random() * 26);
      return { rotors: names, reflector: 'B', rings: [r(), r(), r()], positions: [r(), r(), r()], plugs };
    }

    const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
    const pairKey = ([a, b]) => Math.min(a, b) + '-' + Math.max(a, b);
    const checks = {
      rotors: () => !!target && same(enigma.rotors.map((r) => r.name), target.rotors) && enigma.reflectorName === target.reflector,
      rings: () => !!target && same(enigma.rotors.map((r) => r.ring), target.rings),
      plugs: () => {
        if (!target) return false;
        const want = new Set(target.plugs.map(pairKey));
        const have = enigma.plugPairs().map(pairKey);
        return have.length === want.size && have.every((h) => want.has(h));
      },
      positions: () => !!target && same(mode === 'type' && msgStart ? msgStart : enigma.positions, target.positions),
    };
    const plugScore = () => {
      const want = new Set(target.plugs.map(pairKey));
      return enigma.plugPairs().filter((p) => want.has(pairKey(p))).length;
    };

    // ---------------- message step: decode an incoming message, write your own, share it
    const msgStep = el('div', { class: 'msg-step' });
    const cipherSlot = el('div', { class: 'msg-step' }); // the message to type, shown above the keys-pressed box
    let shareWithKey = true;
    function renderMsgStep() {
      msgStep.innerHTML = '';
      cipherSlot.innerHTML = '';
      if (incoming) {
        const card = el('div', { class: 'cipher-inline' },
          el('div', { class: 'ci-title' }, 'Message to decode: ' + incoming.title),
          el('div', { class: 'cipher-text mono' }, incoming.cipher.replace(/(.{5})/g, '$1 ').trim()));
        const row = el('div', { class: 'btn-row' });
        card.append(row);
        autoBtn = button(row, auto ? 'Stop' : 'Auto-type it', () => { if (auto) { stopAuto(); return; } newMessage(true); autoType(incoming.cipher); });
        button(row, 'Rewind and clear', () => newMessage(true), 'ghost');
        cipherSlot.append(card);
      }
      const share = el('div', { class: 'share' });
      msgStep.append(share);
      // Typing the incoming code lights up the plain text. That's a decoded
      // message, not a new code to send, so it gets no share link.
      const typed = tapeIn.join('');
      if (incoming && typed && incoming.cipher.startsWith(typed)) {
        const whole = typed.length === incoming.cipher.length;
        share.append(el('div', { class: 'ci-title' }, 'Decoded message'),
          el('div', { class: 'cipher-text mono' }, tapeOut.join('').replace(/(.{5})/g, '$1 ').trim()),
          el('p', { class: 'muted small' }, (whole ? 'That\'s the whole message. ' : `${typed.length} of ${incoming.cipher.length} letters so far. `) +
            'To send a reply, press Rewind and clear and type your answer: the lamps give you a new code and a link to send.'));
        return;
      }
      const code = tapeOut.join('');
      share.append(el('div', { class: 'ci-title' }, 'Send a message'));
      if (!code) {
        share.append(el('p', { class: 'muted small' }, panel ? 'Type in the box above, on your keyboard, or tap the keys on the machine. The lamps that light are your coded message.' : 'Type something in the box under the machine (or on your keyboard). The lamps that light are your coded message.'));
        if (!incoming) button(share, 'Rewind rotors to the start', () => newMessage(true), 'ghost small');
        return;
      }
      const start = msgStart || enigma.positions;
      const key = Object.assign(current(), { positions: start });
      const url = location.href.split('#')[0] + '#' + (shareWithKey ? 'k=' + encodeKey(key) + '&' : '') + 'm=' + code;
      const linkIn = el('input', { type: 'text', readonly: '', value: url, class: 'share-link', 'aria-label': 'share link' });
      const chk = el('label', { class: 'check' }, el('input', Object.assign({ type: 'checkbox' }, shareWithKey ? { checked: '' } : {})), ' put the settings in the link too');
      chk.querySelector('input').onchange = (e) => { shareWithKey = e.target.checked; renderMsgStep(); };
      const copy = (text, b, label) => {
        const done = () => { b.textContent = 'Copied'; setTimeout(() => (b.textContent = label), 1300); };
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, () => { linkIn.select(); });
        else { linkIn.select(); document.execCommand('copy'); done(); }
      };
      const row = el('div', { class: 'btn-row' });
      const b1 = button(row, 'Copy link', () => copy(url, b1, 'Copy link'));
      const grouped = code.replace(/(.{5})/g, '$1 ').trim();
      const b2 = button(row, 'Copy code only', () => copy(grouped, b2, 'Copy code only'), 'ghost');
      button(row, 'Rewind and clear', () => newMessage(true), 'ghost');
      share.append(
        el('div', { class: 'cipher-text mono' }, grouped),
        linkIn, chk, row,
        el('p', { class: 'muted small' }, shareWithKey
          ? 'The link opens this page with your settings and the code loaded, ready to decode.'
          : `The link only carries the code. Give your friend the key sheet some other way (rotors ${key.reflector} · ${key.rotors.join(' ')}, rings ${fmtRings(key.rings)}, plugs ${fmtPlugs(key.plugs)}, start ${key.positions.map(L).join(' ')}), the way real operators got theirs on paper in advance.`),
      );
    }

    const steps = [
      {
        key: 'rotors', cam: CAM.box, title: 'Rotors', xray: [0.55, 1], // see each rotor's wiring
        affects: [1, 2, 3, 4, 5, 6, 7],
        short: `Choose three of the five rotors and the order they go in. Click a slot, then a rotor, on a card below or in the box on the machine.`,
        text: `On a real Enigma you open the lid, lift the three rotors off their spindle, and choose new ones from the wooden box that comes with the machine. There are five rotors, numbered I to V. They look the same from the outside, but each has its own pattern of 26 wires inside, drawn on the cards below. Click a slot, then a rotor (on a card, or in the box itself) to put it in. Every letter passes through all three twice, so swapping one changes almost the whole alphabet underneath. The reflector at the far left can be swapped the same way, but it rarely was. Most units only ever used B.`,
        controls: rotorPicker,
        status: () => target
          ? (checks.rotors() ? null : `The sheet says ${target.rotors.join(' ')} with reflector ${target.reflector}.`)
          : `Your machine: rotors ${enigma.rotors.map((r) => r.name).join(' ')}, reflector ${enigma.reflectorName}.`,
      },
      {
        key: 'rings', cam: CAM.rings, title: 'Rings', xray: [0.6, 0.3], // rotors mostly solid: letters, dot and notch readable
        affects: [1, 2, 3, 5, 6, 7],
        short: `Set where each lettered ring is clipped onto its rotor's wiring. Turn the rings with the arrows.`,
        text: `Each rotor is really two parts: the wiring core (the black body with the brass contacts and the wires) and the lettered ring around it, held on by a spring clip. The ring setting is which of 26 positions you clip the ring in, i.e. how far the letters are turned relative to the wires. The white dot marks the core's contact A. At setting 01 it sits under the letter A, at 03 under C. The window only ever shows the ring, but the current only goes through the core. So after changing the setting, the same window letter means a different wiring position, and every rotor stage lands on a different wire. The turnover notch is cut into the brass notch ring fixed to the lettered ring (the notch is marked in blue), so it moves with the letters, not with the wires.`,
        controls: ringPicker,
        status: () => target
          ? (checks.rings() ? null : `The sheet says ${fmtRings(target.rings)}.`)
          : `Your ring settings: ${fmtRings(enigma.rotors.map((r) => r.ring))}.`,
      },
      {
        key: 'plugs', cam: CAM.plugs, title: 'Plugboard', xray: [0.7, 0.5], // the wires behind the front panel
        affects: [0, 8],
        short: `Plug cables between pairs of letters to swap them. Type the pairs, or click two sockets on the front of the machine.`,
        text: `Behind each socket on the front panel are two wires: one from that letter's key and one to the entry wheel. Without a cable, a spring connects them straight through. Plugging in a cable between two sockets crosses them over, so the two letters swap, once before the current enters the rotors and again after it comes back. The army used ten cables. Type the pairs, or click two sockets on the machine.`,
        controls: plugControls,
        status: () => target
          ? (checks.plugs() ? null : `${plugScore()} of ${target.plugs.length} cables match the sheet.`)
          : `${enigma.plugPairs().length} cable${enigma.plugPairs().length === 1 ? '' : 's'} plugged in.`,
      },
      {
        key: 'positions', cam: CAM.windows, title: 'Start position', xray: [0.35, 0], // solid rotors: the window letters are clear
        affects: [1, 2, 3, 5, 6, 7],
        short: `Turn the rotors until the windows show the starting letters. Use the arrows, or click the rotors on the machine.`,
        text: `Finally, turn each rotor by its thumbwheel until the windows show the starting letters. From here on the rotors move by themselves: every key press turns the right rotor one step, and the others now and then. Whoever decodes your message has to start from exactly the same letters. Use the arrows, or click the rotors on the machine.`,
        controls: positionControls,
        status: () => target
          ? (checks.positions() ? null : `The windows should read ${target.positions.map(L).join(' ')}.`)
          : `Your start position: ${enigma.positions.map(L).join(' ')}.`,
      },
      {
        key: 'type', cam: panel ? CAM.whole : CAM.home, title: 'Message', xray: [0.25, 0.5], // mostly solid: the lamps carry the result, a hint of the current inside
        affects: [],
        short: `Type your message. The lamps that light are the code. Use X instead of a space.`,
        text: `Now type. Every key press turns the rotors, then sends current through the machine, and the lamps spell out the coded message. The Enigma is its own inverse, so typing a coded message into a machine with the same settings gives back the original. There are no spaces or punctuation: operators typed X instead of a space.`,
        controls: () => msgStep,
        status: () => null,
      },
    ];

    const nav = el('ol', { class: 'guide-nav' });
    const body = el('div', { class: 'guide-body' });
    const live = el('div', { class: 'guide-live' });
    const actions = el('div', { class: 'guide-actions' });
    if (panel) g.append(nav, body, actions, live); // the current step first, the details after it; the sheet is on the left
    else g.append(nav, body, live, actions);
    const navItems = steps.map((s, i) => {
      const li = el('li', {}, el('button', { type: 'button' }, el('span', { class: 'n' }, String(i + 1)), s.title));
      li.querySelector('button').onclick = () => go(i);
      nav.append(li);
      return li;
    });
    // On the full-screen page each step shows a short instruction; the full
    // explanation opens in a dialog, so the panel stays short on phones.
    let explain = null;
    if (panel) {
      explain = el('dialog', { class: 'explain', 'aria-labelledby': 'explain-title' });
      const close = el('button', { type: 'button', class: 'explain-close', 'aria-label': 'Close' }, '×');
      close.onclick = () => explain.close();
      explain.addEventListener('click', (e) => { if (e.target === explain) explain.close(); }); // click outside
      explain.append(close, el('div', { class: 'explain-kicker' }), el('h2', { id: 'explain-title', tabindex: '-1', autofocus: '' }), el('div', { class: 'explain-body' }),
        el('p', { class: 'explain-foot' }, el('a', { href: 'index.html' }, 'Read the full illustrated explanation →')));
      document.body.append(explain);
    }
    function openExplain(i) {
      const s = steps[i];
      explain.querySelector('.explain-kicker').textContent = `Step ${i + 1} of ${steps.length}`;
      explain.querySelector('h2').textContent = s.title;
      const b = explain.querySelector('.explain-body');
      b.innerHTML = '';
      const sents = s.text.split(/(?<=\.) (?=[A-Z])/);
      const paras = [];
      sents.forEach((sent, k) => { if (k % 3 === 0) paras.push([]); paras[paras.length - 1].push(sent); });
      if (paras.length > 1 && paras[paras.length - 1].length === 1) paras[paras.length - 2].push(...paras.pop()); // no one-line tail
      paras.forEach((p) => b.append(el('p', {}, p.join(' '))));
      explain.showModal();
      explain.scrollTop = 0;
    }
    const stepEls = steps.map((s, i) => {
      const c = s.controls();
      const intro = panel
        ? el('p', {}, s.short, ' ', el('button', { type: 'button', class: 'more-link', onclick: () => openExplain(i) }, 'How this works'))
        : el('p', {}, s.text);
      return { s, el: el('div', { class: 'guide-step' }, intro, c, el('div', { class: 'guide-status' })) };
    });
    stepEls.forEach((x) => body.append(x.el));
    if (panel) { // the message box belongs to the last step
      const typeEl = stepEls[stepEls.length - 1].el;
      typeEl.insertBefore(info, typeEl.children[1]);
      typeEl.insertBefore(cipherSlot, info); // the message to type comes first, then the keys you press
    } else msgStep.parentNode.insertBefore(cipherSlot, msgStep);
    syncSettingsUI();
    syncPlugText();

    const backBtn = button(actions, '← Back', () => go(cur - 1), 'ghost');
    const autoSet = button(actions, 'Set it for me', () => { applyConfig(target, [steps[cur].key]); }, 'ghost');
    const nextBtn = button(actions, 'Next →', () => go(cur + 1));

    const alphaEl = el('div', { class: 'alpha' });
    const pathEl = el('div', { class: 'path-strip' });
    live.append(
      el('div', { class: 'live-label' }, el('span', { class: 'live-title' }, 'What each key would light right now'), el('span', { class: 'live-sub' }, '')),
      alphaEl,
      el('div', { class: 'live-label' }, el('span', { class: 'live-title' }, 'How the highlighted letter gets there')),
      pathEl,
    );
    let cur = 0;
    let snapshot = null;
    const visited = new Set([0]);

    function go(i) {
      i = clamp(i, 0, steps.length - 1);
      const typing = steps[i].key === 'type';
      if (typing && mode !== 'type') {
        mode = 'type';
        st.key = null;
        newMessage(false);
      } else if (!typing && mode !== 'probe') {
        stopAuto();
        mode = 'probe';
        if (msgStart) enigma.positions = msgStart; // put the rotors back where the setup left them
        newMessage(false);
        renderWindows();
      }
      cur = i;
      visited.add(i);
      snapshot = alphabet();
      if (steps[i].cam.box) vp.flyToFit(steps[i].cam, 1.1); else vp.flyTo(steps[i].cam, 1.1);
      ringsOut = steps[i].key === 'rings' ? 1 : 0;
      showRotors();
      if (steps[i].xray) easeXray(...steps[i].xray);
      if (mode === 'probe') light(enigma.trace(probe));
      update();
    }

    let lastCode = null;
    function update() {
      const s = steps[cur];
      stepEls.forEach((x, j) => x.el.classList.toggle('on', j === cur));
      navItems.forEach((li, j) => {
        li.classList.toggle('on', j === cur);
        li.classList.toggle('done', j < 4 && (target ? checks[steps[j].key]() : visited.has(j) && j !== cur));
      });
      renderSheet();
      const msg = s.status();
      const statusEl = stepEls[cur].el.querySelector('.guide-status');
      const ok = target && !msg && s.key !== 'type';
      statusEl.textContent = ok ? '✓ Matches the key sheet.' : msg || '';
      statusEl.classList.toggle('ok', !!ok);
      statusEl.classList.toggle('info', !target);
      if (s.key === 'type' && target && !tapeIn.length && !['rotors', 'rings', 'plugs', 'positions'].every((k) => checks[k]())) {
        statusEl.textContent = 'Some settings don\'t match the key sheet yet, so the message will come out as gibberish. Try it, then go back and fix them.';
      }
      const code = tapeOut.join('') + '|' + shareWithKey + '|' + !!incoming + '|' + !!auto;
      if (s.key === 'type' && code !== lastCode) { lastCode = code; renderMsgStep(); }
      backBtn.disabled = cur === 0;
      nextBtn.disabled = cur === steps.length - 1;
      autoSet.style.display = s.key === 'type' || !target ? 'none' : '';
      msgIn.disabled = mode !== 'type';
      msgIn.placeholder = mode === 'type' ? 'Type your message here, or on your keyboard…' : 'Set up the machine first, then go to step 5 to type';
      g.classList.toggle('typing', mode === 'type');
      renderLive();
    }

    function renderLive() {
      const now = alphabet();
      const ref = mode === 'type' ? st.lastBefore : snapshot;
      const focus = mode === 'type' ? (st.path ? st.path[0] : null) : probe;
      const sub = live.querySelector('.live-sub');
      sub.textContent = mode === 'type'
        ? (tapeIn.length ? 'highlighted letters changed with the last key press' : 'type a letter to see it change')
        : 'highlighted letters changed in this step · click a letter to trace it without turning the rotors';
      alphaEl.innerHTML = '';
      for (let c = 0; c < 26; c++) {
        const changedCell = ref && ref[c] !== now[c];
        const cell = el('button', { type: 'button', class: 'a-cell' + (changedCell ? ' changed' : '') + (c === focus ? ' focus' : '') },
          el('span', { class: 'a-in' }, ALPHA[c]), el('span', { class: 'a-out' }, ALPHA[now[c]]));
        cell.onclick = () => {
          if (mode === 'probe') { probe = c; light(enigma.trace(c)); renderLive(); vp.kick(); }
          else tap(c, 'key');
        };
        alphaEl.append(cell);
      }
      pathEl.innerHTML = '';
      const p = mode === 'probe' ? enigma.trace(probe) : st.path;
      if (!p) { pathEl.append(el('span', { class: 'muted' }, 'Press a key to trace its path.')); return; }
      const names = [...STAGES];
      const rn = enigma.rotors.map((r) => r.name);
      names[1] = names[7] = 'Rotor ' + rn[2];
      names[2] = names[6] = 'Rotor ' + rn[1];
      names[3] = names[5] = 'Rotor ' + rn[0];
      names[4] = 'Reflector ' + enigma.reflectorName;
      const affects = mode === 'probe' ? steps[cur].affects : [];
      pathEl.append(el('span', { class: 'p-letter key' }, el('small', {}, 'key'), ALPHA[p[0]]));
      for (let i = 0; i < 9; i++) {
        pathEl.append(el('span', { class: 'p-stage' + (affects.includes(i) ? ' hot' : '') }, names[i]));
        pathEl.append(el('span', { class: 'p-letter' + (i === 8 ? ' lamp' : '') + (i < 4 ? ' fwd' : ' back') }, i === 8 ? el('small', {}, 'lamp') : null, ALPHA[p[i + 1]]));
      }
    }

    inputAllowed = () => true; // keys always work: they step the rotors even during setup
    listeners.push(() => update());
    light(enigma.trace(probe));

    // A shared link: settings and/or a coded message in the URL.
    const fromLink = guide.fromLink;
    if (fromLink && fromLink.cipher) {
      source = 'link';
      target = fromLink.sheet || null;
      incoming = {
        title: 'from a friend', cipher: fromLink.cipher,
        note: target
          ? 'Someone sent you an Enigma message, along with their settings. Set up your machine to match, one step at a time, or skip straight to decoding.'
          : 'Someone sent you an Enigma message, but not the settings. Ask them for their key sheet, set up the machine below, then type the code in step 5.',
      };
    } else if (fromLink && fromLink.sheet) {
      applyConfig(fromLink.sheet);
    }
    renderStart();
    go(0);
    machineApi.guide = { useOwn, usePreset, go };
  }

  // ---------------------------------------------------------------- example message card
  if (example) {
    const card = el('div', { class: 'cipher-card' });
    fig.append(card);
    const c = example.cfg;
    card.append(
      el('div', { class: 'cipher-title' }, example.title || 'An intercepted message'),
      el('div', { class: 'cipher-settings' },
        el('span', {}, el('b', {}, 'Rotors'), c.rotors.join(' ')),
        el('span', {}, el('b', {}, 'Rings'), c.rings.map((v) => String(v + 1).padStart(2, '0')).join(' ')),
        el('span', {}, el('b', {}, 'Start'), c.positions.map(L).join(' ')),
        el('span', {}, el('b', {}, 'Reflector'), c.reflector),
        el('span', {}, el('b', {}, 'Plugboard'), c.plugs.map(([a, b]) => L(a) + L(b)).join(' ') || 'none')),
      el('div', { class: 'cipher-text mono' }, example.cipher.replace(/(.{5})/g, '$1 ').trim()),
    );
    if (example.note) card.append(el('p', { class: 'cipher-note' }, example.note));
    const row = el('div', { class: 'btn-row' });
    card.append(row);
    button(row, 'Load these settings', () => { applyConfig(c); msgIn.focus({ preventScroll: true }); });
    autoBtn = button(row, 'Auto-type it', () => {
      if (auto) { stopAuto(); return; }
      applyConfig(c);
      autoType(example.cipher);
    }, 'ghost');
  }

  rebuildCables();
  renderWindows();
  renderTape();
  showRotors();
  return Object.assign(machineApi, { enigma, load: applyConfig, autoType, kick: () => vp.kick() });
}
