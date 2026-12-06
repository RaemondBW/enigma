import * as THREE from '../vendor/three.module.min.js';
import { animator } from './ui.js';
import { ALPHA, N } from './enigma.js';

export { THREE };
export const STEP = (2 * Math.PI) / N;

// ---------------------------------------------------------------------------
// Viewport: renderer + camera orbiting a target, rendered only on demand.
// ---------------------------------------------------------------------------
export class Viewport {
  constructor(container, { aspect = 0.62, maxHeight = 640, yaw = 0.5, pitch = 0.45, distance = 8, target = [0, 0, 0], fov = 30, minPitch = -0.2, maxPitch = 1.35, fill = false, zoom = false, minDistance = 2, maxDistance = 40 } = {}) {
    this.container = container;
    this.aspect = aspect;
    this.maxHeight = maxHeight;
    this.fill = fill;           // size to the container instead of a fixed aspect ratio
    this.zoom = zoom;           // wheel and pinch zoom (only where it can't hijack page scrolling)
    this.minDistance = minDistance;
    this.maxDistance = maxDistance;
    this.framing = null;        // the last framed view: re-fitted when the window changes shape
    this.userMoved = false;     // ...unless the user has dragged or zoomed since
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.append(this.renderer.domElement);
    this.renderer.domElement.classList.add('gl');
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 200);
    this.orbit = { yaw, pitch, distance, target: new THREE.Vector3(...target), minPitch, maxPitch };
    this.updaters = [];
    this.dirty = true;
    this.pickables = [];
    this.onPick = null;      // (object, event) => bool handled
    this.onRelease = null;

    this.addLights();
    this.resize();
    new ResizeObserver(() => { this.resize(); this.kick(); }).observe(container);
    this.anim = animator(container, (dt) => this.frame(dt));
    this.installPointer();
  }
  addLights() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xffffff, 0x8a8070, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(4, 8, 6);
    s.add(key);
    const rim = new THREE.DirectionalLight(0xdfe8ff, 1.1);
    rim.position.set(-6, 3, -5);
    s.add(rim);
    const fill = new THREE.DirectionalLight(0xfff4e0, 0.6);
    fill.position.set(-2, -3, 6);
    s.add(fill);
  }
  resize() {
    const w = Math.max(1, this.container.clientWidth);
    let h;
    if (this.fill) h = Math.max(1, this.container.clientHeight);
    else {
      const a = w < 560 ? Math.max(this.aspect, this.minSmallAspect ?? 0.85) : this.aspect;
      h = Math.min(this.maxHeight, Math.round(w * a));
    }
    this.renderer.setSize(w, h);
    // A panel floating over the left edge: render a wider frame and show only its
    // right-hand part, so the centre of view sits in the middle of the free area.
    const il = Math.min(Math.max(0, this.insetLeft || 0), w * 0.6);
    this.camera.aspect = (w + il) / h;
    if (il) this.camera.setViewOffset(w + il, h, 0, 0, w, h); else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.dirty = true;
    // Keep the framed parts in view when the window changes shape.
    if (this.framing && !this.userMoved) {
      const o = this.fitOrbit(this.framing);
      if (this.fly) Object.assign(this.fly.to, { distance: o.distance, target: new THREE.Vector3(...o.target) });
      else { this.orbit.distance = o.distance; this.orbit.target.set(...o.target); }
    }
  }
  // The orbit that looks at `box` ([[x0,y0,z0],[x1,y1,z1]]) from yaw/pitch, as
  // close as possible while every corner stays inside the frame.
  fitOrbit({ yaw, pitch, box, margin = 0.06 }) {
    const min = new THREE.Vector3(...box[0]), max = new THREE.Vector3(...box[1]);
    const c = min.clone().add(max).multiplyScalar(0.5);
    const corners = [];
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) corners.push(new THREE.Vector3(x, y, z));
    const cam = this.camera.clone();
    const dir = new THREE.Vector3(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw));
    const v = new THREE.Vector3();
    const lim = 1 - margin;
    // Keep clear of controls floating over the bottom of the canvas.
    const h = this.renderer.domElement.clientHeight || 1;
    const floor = -1 + margin + 2 * (this.insetBottom || 0) / h;
    const w = this.renderer.domElement.clientWidth || 1;
    const left = -1 + margin + 2 * Math.min(Math.max(0, this.insetLeft || 0), w * 0.6) / w;
    const fits = (d) => {
      cam.position.copy(c).addScaledVector(dir, d);
      cam.lookAt(c);
      cam.updateMatrixWorld();
      for (const p of corners) {
        v.copy(p).applyMatrix4(cam.matrixWorldInverse);
        if (v.z > -0.3) return false;
        v.copy(p).project(cam);
        if (v.x > lim || v.x < left || v.y > lim || v.y < floor) return false;
      }
      return true;
    };
    let lo = 0.5, hi = 120;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
    return { yaw, pitch, distance: hi, target: [c.x, c.y, c.z] };
  }
  // Fly to a framed view (see fitOrbit) and remember it for later resizes.
  flyToFit(view, dur = 1.1) {
    this.framing = view;
    this.userMoved = false;
    this.flyTo(this.fitOrbit(view), dur);
  }
  updateCamera() {
    const o = this.orbit;
    const cp = Math.cos(o.pitch);
    this.camera.position.set(
      o.target.x + o.distance * cp * Math.sin(o.yaw),
      o.target.y + o.distance * Math.sin(o.pitch),
      o.target.z + o.distance * cp * Math.cos(o.yaw),
    );
    this.camera.lookAt(o.target);
  }
  installPointer() {
    const dom = this.renderer.domElement;
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let drag = null;
    const touches = new Map(); // pointerId -> {x, y}, for pinch zoom
    let pinch = null;
    const spread = () => { const [a, b] = [...touches.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    const setDistance = (d) => {
      this.orbit.distance = Math.max(this.minDistance, Math.min(this.maxDistance, d));
      this.fly = null;
      this.userMoved = true;
      this.kick();
    };
    if (this.zoom) {
      dom.addEventListener('wheel', (e) => {
        e.preventDefault();
        const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        setDistance(this.orbit.distance * Math.exp(dy * 0.0015));
      }, { passive: false });
    }
    const pick = (e) => {
      const r = dom.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      const hits = ray.intersectObjects(this.pickables, true);
      for (const h of hits) {
        let o = h.object;
        while (o && !o.userData.pick) o = o.parent;
        if (o) return o;
      }
      return null;
    };
    dom.addEventListener('pointerdown', (e) => {
      if (this.zoom && e.pointerType === 'touch') {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.size === 2) {
          if (drag && drag.picked && this.onRelease) this.onRelease(e);
          drag = null;
          pinch = { spread: spread(), distance: this.orbit.distance };
          dom.setPointerCapture(e.pointerId);
          return;
        }
      }
      const hit = this.pickables.length ? pick(e) : null;
      if (hit && this.onPick && this.onPick(hit, e)) {
        dom.setPointerCapture(e.pointerId);
        drag = { picked: true };
        return;
      }
      this.fly = null;
      drag = { x: e.clientX, y: e.clientY, yaw: this.orbit.yaw, pitch: this.orbit.pitch };
      dom.setPointerCapture(e.pointerId);
      dom.classList.add('dragging');
    });
    dom.addEventListener('pointermove', (e) => {
      if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && touches.size === 2) { setDistance(pinch.distance * pinch.spread / spread()); return; }
      if (!drag) {
        if (this.pickables.length) dom.style.cursor = pick(e) ? 'pointer' : '';
        return;
      }
      if (drag.picked) return;
      const s = 4 / dom.clientWidth;
      this.orbit.yaw = drag.yaw - (e.clientX - drag.x) * s;
      this.orbit.pitch = Math.max(this.orbit.minPitch, Math.min(this.orbit.maxPitch, drag.pitch + (e.clientY - drag.y) * s));
      this.userMoved = true;
      this.kick();
    });
    const up = (e) => {
      touches.delete(e.pointerId);
      if (pinch) { if (touches.size < 2) pinch = null; drag = null; dom.classList.remove('dragging'); return; }
      if (drag && drag.picked && this.onRelease) this.onRelease(e);
      drag = null;
      dom.classList.remove('dragging');
    };
    dom.addEventListener('pointerup', up);
    dom.addEventListener('pointercancel', up);
    dom.style.touchAction = this.zoom ? 'none' : 'pan-y';
  }
  // Updaters return true while they are still animating.
  addUpdater(fn) { this.updaters.push(fn); }
  kick() { this.dirty = true; this.anim && this.anim.kick(); }
  // Smoothly move the camera to a new orbit.
  flyTo({ yaw, pitch, distance, target }, dur = 0.9) {
    const o = this.orbit;
    this.fly = {
      from: { yaw: o.yaw, pitch: o.pitch, distance: o.distance, target: o.target.clone() },
      to: { yaw: yaw ?? o.yaw, pitch: pitch ?? o.pitch, distance: distance ?? o.distance, target: target ? new THREE.Vector3(...target) : o.target.clone() },
      t: 0, dur,
    };
    // take the short way round
    const d = this.fly.to.yaw - this.fly.from.yaw;
    this.fly.to.yaw = this.fly.from.yaw + Math.atan2(Math.sin(d), Math.cos(d));
    this.kick();
  }
  frame(dt) {
    let busy = false;
    if (this.fly) {
      const f = this.fly;
      f.t = Math.min(1, f.t + dt / f.dur);
      const e = f.t * f.t * (3 - 2 * f.t);
      const o = this.orbit;
      o.yaw = f.from.yaw + (f.to.yaw - f.from.yaw) * e;
      o.pitch = f.from.pitch + (f.to.pitch - f.from.pitch) * e;
      o.distance = f.from.distance + (f.to.distance - f.from.distance) * e;
      o.target.lerpVectors(f.from.target, f.to.target, e);
      this.dirty = true;
      if (f.t >= 1) this.fly = null; else busy = true;
    }
    for (const u of this.updaters) busy = u(dt) || busy;
    if (busy || this.dirty) {
      this.updateCamera();
      this.renderer.render(this.scene, this.camera);
      this.dirty = false;
    }
    return busy;
  }
}

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------
export const MAT = {
  bakelite: () => new THREE.MeshStandardMaterial({ color: 0x1d1c1b, roughness: 0.45, metalness: 0.05 }),
  steel: () => new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.32, metalness: 0.85 }),
  darkSteel: () => new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.4, metalness: 0.8 }),
  brass: () => new THREE.MeshStandardMaterial({ color: 0xc9a254, roughness: 0.3, metalness: 0.9 }),
  copper: () => new THREE.MeshStandardMaterial({ color: 0xc87a4a, roughness: 0.35, metalness: 0.7 }),
  wood: () => new THREE.MeshStandardMaterial({ color: 0x7a5233, roughness: 0.7, metalness: 0.0 }),
  paint: (c = 0x2a2b2c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, metalness: 0.15 }),
};

// ---------------------------------------------------------------------------
// Geometry helpers. Convention for every rotating part: the axis is world X,
// and an angle `a` is measured from the top (+Y) towards the front (+Z).
// A part rotated by `rotation.x = -k * STEP` brings its feature at
// a = k * STEP up to the top.
// ---------------------------------------------------------------------------
export function polarShape(fn, samples) {
  const shape = new THREE.Shape();
  for (let i = 0; i <= samples; i++) {
    const [a, r] = fn(i / samples);
    const X = -r * Math.sin(a), Y = r * Math.cos(a);
    if (i === 0) shape.moveTo(X, Y); else shape.lineTo(X, Y);
  }
  return shape;
}
export function polarPoints(pts) {
  const shape = new THREE.Shape();
  pts.forEach(([a, r], i) => {
    const X = -r * Math.sin(a), Y = r * Math.cos(a);
    if (i === 0) shape.moveTo(X, Y); else shape.lineTo(X, Y);
  });
  return shape;
}
// Extrude a polar shape along +X from x0 to x0 + depth.
export function extrudeX(shape, depth, x0 = 0, bevel = 0) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4,
  });
  g.rotateY(Math.PI / 2);
  g.translate(x0, 0, 0);
  g.computeVertexNormals();
  return g;
}
export function cylinderX(r, len, x0 = 0, seg = 64, open = false) {
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, open);
  g.rotateZ(-Math.PI / 2);
  g.translate(x0 + len / 2, 0, 0);
  return g;
}
export const polar = (a, r, x = 0) => new THREE.Vector3(x, r * Math.cos(a), r * Math.sin(a));

// Texture for the outside of a cylinder (cylinderX) with `labels[k]` drawn
// at angle k * STEP + offset. Glyphs read correctly from the front/top.
export function ringTexture(labels, { bg = '#efe9dc', fg = '#1a1a1a', height = 96, font = '600 64px "Iowan Old Style", Georgia, serif', offset = 0, ticks = false } = {}) {
  const n = labels.length;
  const W = 2048, H = height;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.fillStyle = fg;
  g.strokeStyle = fg;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let k = 0; k < n; k++) {
    const a = k * ((2 * Math.PI) / n) + offset;
    let u = (a / (2 * Math.PI) - 0.25) % 1;
    if (u < 0) u += 1;
    for (const du of [-1, 0, 1]) {
      const x = (u + du) * W;
      if (x < -100 || x > W + 100) continue;
      g.save();
      g.translate(x, H / 2);
      g.rotate(-Math.PI / 2);
      g.fillText(labels[k], 0, 4);
      g.restore();
      if (ticks) {
        const xt = x + W / n / 2;
        g.globalAlpha = 0.35;
        g.fillRect(xt - 1, 0, 2, H);
        g.globalAlpha = 1;
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function labelTexture(text, { size = 128, bg = null, fg = '#fff', font = null, circle = false, ring = null } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (bg) {
    g.fillStyle = bg;
    if (circle) { g.beginPath(); g.arc(size / 2, size / 2, size / 2, 0, 7); g.fill(); }
    else g.fillRect(0, 0, size, size);
  }
  if (ring) {
    g.strokeStyle = ring; g.lineWidth = size * 0.06;
    g.beginPath(); g.arc(size / 2, size / 2, size / 2 - size * 0.05, 0, 7); g.stroke();
  }
  g.fillStyle = fg;
  g.font = font || `600 ${Math.round(size * 0.56)}px "Helvetica Neue", Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, size / 2, size / 2 + size * 0.04);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------------------
// Rotor model.
// Left side (-X): notch ring, thumbwheel, alphabet ring.
// Right side (+X): ratchet with 26 teeth, then 26 spring pins.
// The signal enters on the right and leaves on the left.
// ---------------------------------------------------------------------------
export const ROTOR_DIM = {
  bodyR: 1.0,
  x0: -0.42, x1: 0.45,       // body span
  ringR: 1.03, ringX0: -0.42, ringX1: -0.08,
  wheelR: 1.2, wheelX0: -0.53, wheelX1: -0.42,
  notchR: 0.95, notchRoot: 0.8, notchX0: -0.63, notchX1: -0.53,
  ratchetTip: 0.9, ratchetRoot: 0.76, ratchetX0: 0.45, ratchetX1: 0.55,
  contactR: 0.55,
  pawlAngle: Math.PI / 2,     // pawls touch the rotors at the front
};

// Options for the stepping figure: `wheel: false` leaves out the thumbwheel (it
// plays no part in stepping and hides the notch ring), `notchColor` paints the
// notch ring, and `notchMark` puts a coloured block in the bottom of the notch.
export function buildRotor({ wiring = null, notch = 16, showWires = false, wireColor = 0xd36b3a, letters = true, contactsLabels = false, wheel: withWheel = true, notchColor = null, notchMark = null, rimR = ROTOR_DIM.notchR } = {}) {
  const D = ROTOR_DIM;
  const root = new THREE.Group();
  const core = new THREE.Group(); // wiring, body, ratchet, pins, thumbwheel
  const ring = new THREE.Group(); // alphabet ring + notch ring
  root.add(core, ring);

  // Body
  const bodyMat = MAT.bakelite();
  const body = new THREE.Mesh(cylinderX(D.bodyR, D.x1 - D.x0, D.x0, 96), bodyMat);
  core.add(body);
  // Faces of the body as separate discs so we can make the body see-through.
  // Thumbwheel
  const wheel = polarShape((t) => {
    const a = t * 2 * Math.PI;
    return [a, D.wheelR - 0.035 * (0.5 + 0.5 * Math.cos(a * 52))];
  }, 52 * 8);
  const wheelMesh = new THREE.Mesh(extrudeX(wheel, D.wheelX1 - D.wheelX0, D.wheelX0), MAT.bakelite());
  if (withWheel) core.add(wheelMesh);

  // Ratchet: a sawtooth whose radial walls face increasing angle, so a pawl
  // moving up at the front pushes the rotor around by one tooth.
  const phase = (Math.PI / 2) % STEP; // a wall sits exactly at the pawl at rest
  const rpts = [];
  for (let j = 0; j < N; j++) {
    const a0 = j * STEP + phase, a1 = (j + 1) * STEP + phase;
    rpts.push([a0, D.ratchetRoot], [a1 - 0.004, D.ratchetTip]);
  }
  const ratchet = new THREE.Mesh(extrudeX(polarPoints(rpts), D.ratchetX1 - D.ratchetX0, D.ratchetX0), MAT.steel());
  core.add(ratchet);
  // Hub on the right face
  core.add(new THREE.Mesh(cylinderX(0.7, 0.08, D.ratchetX1 - 0.02), MAT.bakelite()));
  const keepOpaque = new Set();
  // Pins (right) and plates (left)
  const pinGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.09, 12); pinGeo.rotateZ(-Math.PI / 2);
  const plateGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.02, 16); plateGeo.rotateZ(-Math.PI / 2);
  const brass = MAT.brass();
  const pins = [], plates = [];
  for (let k = 0; k < N; k++) {
    const p = new THREE.Mesh(pinGeo, brass);
    p.position.copy(polar(k * STEP, D.contactR, D.ratchetX1 + 0.1));
    core.add(p); pins.push(p); keepOpaque.add(p);
    const q = new THREE.Mesh(plateGeo, brass);
    q.position.copy(polar(k * STEP, D.contactR, D.notchX0 - 0.005));
    core.add(q); plates.push(q); keepOpaque.add(q);
  }

  // Internal wires: right contact k -> left contact wiring[k]
  const wires = new THREE.Group();
  if (wiring) {
    const wm = new THREE.MeshStandardMaterial({ color: wireColor, roughness: 0.4, metalness: 0.3 });
    for (let k = 0; k < N; k++) {
      const a0 = k * STEP, a1 = wiring[k] * STEP;
      let da = a1 - a0;
      if (da > Math.PI) da -= 2 * Math.PI;
      if (da < -Math.PI) da += 2 * Math.PI;
      const xr = D.ratchetX1 + 0.05, xl = D.notchX0;
      const pts = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const s = t * t * (3 - 2 * t);
        const r = D.contactR - 0.25 * Math.sin(Math.PI * t) * (0.4 + 0.6 * Math.abs(da) / Math.PI) - 0.004 * k;
        pts.push(polar(a0 + da * s, r, xr + (xl - xr) * t));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.012, 6), wm);
      tube.userData.k = k;
      wires.add(tube);
    }
    core.add(wires);
  }
  wires.visible = showWires;

  // Alphabet ring
  const ringTex = ringTexture(letters ? [...ALPHA] : ALPHA.split('').map(() => ''), { ticks: true });
  const ringMesh = new THREE.Mesh(cylinderX(D.ringR, D.ringX1 - D.ringX0, D.ringX0, 128, true),
    new THREE.MeshStandardMaterial({ map: ringTex, roughness: 0.55, metalness: 0.0, side: THREE.FrontSide }));
  ring.add(ringMesh);
  // Ring edges
  const edgeMat = MAT.steel();
  ring.add(new THREE.Mesh(cylinderX(D.ringR + 0.012, 0.02, D.ringX1 - 0.02, 96), edgeMat));
  // Notch ring with one notch, centred on angle (pawlAngle + notch*STEP)
  const beta = D.pawlAngle + notch * STEP;
  const half = STEP * 0.55;
  const npts = [];
  const S = 26 * 12;
  for (let i = 0; i <= S; i++) {
    const a = (i / S) * 2 * Math.PI;
    let d = Math.atan2(Math.sin(a - beta), Math.cos(a - beta));
    npts.push([a, Math.abs(d) < half ? D.notchRoot : rimR]);
  }
  const notchMat = notchColor === null ? MAT.steel() : new THREE.MeshStandardMaterial({ color: notchColor, roughness: 0.35, metalness: 0.7 });
  // A ring, not a disc: the open middle leaves the contacts and wires in view.
  const ringShape = (pts) => {
    const sh = polarPoints(pts);
    const hole = new THREE.Path();
    hole.absarc(0, 0, 0.68, 0, Math.PI * 2, true);
    sh.holes.push(hole);
    return sh;
  };
  const notchMesh = new THREE.Mesh(extrudeX(ringShape(npts), D.notchX1 - D.notchX0, D.notchX0), notchMat);
  ring.add(notchMesh);
  if (notchColor !== null) keepOpaque.add(notchMesh); // stays solid under x-ray so it can be seen
  let mark = null;
  if (notchMark !== null) {
    const depth = rimR - D.notchRoot;
    mark = new THREE.Mesh(new THREE.BoxGeometry(D.notchX1 - D.notchX0 + 0.02, depth * 0.55, 2 * D.notchRoot * Math.tan(half) * 0.9),
      new THREE.MeshStandardMaterial({ color: notchMark, roughness: 0.5, emissive: notchMark, emissiveIntensity: 0.25 }));
    const place = (b) => {
      mark.position.copy(polar(b, D.notchRoot + depth * 0.27, (D.notchX0 + D.notchX1) / 2));
      mark.rotation.set(b, 0, 0);
    };
    place(beta);
    mark.userData.place = place;
    ring.add(mark);
    keepOpaque.add(mark);
  }

  // Marker dot on the core next to contact "A" (used by the ring-setting figure)
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 }));
  dot.position.copy(polar(0, D.bodyR + 0.005, D.x1 - 0.12));
  core.add(dot);

  const api = {
    root, core, ring, body, wires, pins, plates, ringMesh, wheelMesh, notchMesh, ratchet, dot,
    set(pos, ringSetting = 0) {
      ring.rotation.x = -pos * STEP;
      core.rotation.x = -(pos - ringSetting) * STEP;
    },
    setNotch(n) {
      const old = notchMesh.geometry;
      const beta2 = D.pawlAngle + n * STEP;
      const pts2 = [];
      for (let i = 0; i <= S; i++) {
        const a = (i / S) * 2 * Math.PI;
        const d = Math.atan2(Math.sin(a - beta2), Math.cos(a - beta2));
        pts2.push([a, Math.abs(d) < half ? D.notchRoot : rimR]);
      }
      notchMesh.geometry = extrudeX(ringShape(pts2), D.notchX1 - D.notchX0, D.notchX0);
      old.dispose();
      if (mark) mark.userData.place(beta2);
    },
    setTransparency(t) {
      root.traverse((m) => {
        if (!m.isMesh || keepOpaque.has(m) || m === dot) return;
        let w = m.parent;
        while (w && w !== wires && w !== root) w = w.parent;
        if (w === wires) return;
        const k = m === ringMesh ? 0.7 : 0.88;
        const was = m.material.transparent;
        m.material.transparent = t > 0.001;
        m.material.opacity = 1 - t * k;
        m.material.depthWrite = t < 0.3;
        if (was !== m.material.transparent) m.material.needsUpdate = true;
      });
      wires.visible = t > 0.02;
    },
  };
  return api;
}

// A stationary contact disc (entry wheel / reflector style).
export function buildDisc({ radius = 1.0, width = 0.35, x0 = 0, color = 0x2a2a2a, pins = 'none' } = {}) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(cylinderX(radius, width, x0, 96), MAT.paint(color)));
  if (pins !== 'none') {
    const pinGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.08, 10); pinGeo.rotateZ(-Math.PI / 2);
    const brass = MAT.brass();
    for (let k = 0; k < N; k++) {
      const p = new THREE.Mesh(pinGeo, brass);
      p.position.copy(polar(k * STEP, ROTOR_DIM.contactR, pins === 'left' ? x0 - 0.03 : x0 + width + 0.03));
      g.add(p);
    }
  }
  return g;
}
