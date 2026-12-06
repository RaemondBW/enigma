import { THREE, Viewport, buildRotor, ROTOR_DIM as D, STEP, labelTexture, polar } from './three-common.js';
import { Rotor, L, mod, N } from './enigma.js';
import { el, slider, controls } from './ui.js';

// A single rotor you can spin and look inside.
// mode 'wiring': rotation + see-through sliders.
// mode 'ring'  : ring setting + position sliders.
export function rotorFigure(fig, { mode = 'wiring' } = {}) {
  const host = el('div', { class: 'gl-host' });
  fig.append(host);
  const vp = new Viewport(host, {
    aspect: 0.6, yaw: mode === 'ring' ? 0.75 : 0.95, pitch: 0.38, distance: 5.6, target: [0, 0.05, 0], fov: 30,
  });
  const model = new Rotor('I');
  const rotor = buildRotor({ wiring: model.fwd, notch: model.notch, showWires: true });
  vp.scene.add(rotor.root);

  // Fixed reference: a pointer over the window and labels on the fixed
  // contacts at the top (frame contact A) on both sides.
  const ptr = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.15, 16), new THREE.MeshStandardMaterial({ color: 0xd0402c }));
  ptr.rotation.x = Math.PI;
  ptr.position.set((D.ringX0 + D.ringX1) / 2, D.ringR + 0.18, 0);
  vp.scene.add(ptr);
  const mkLabel = (txt, color) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(txt, { fg: '#fff', bg: color, circle: true, size: 96 }), depthTest: false }));
    s.scale.setScalar(0.2);
    vp.scene.add(s);
    return s;
  };
  const inLabel = mkLabel('in', '#e0603a');
  inLabel.position.copy(polar(0, D.contactR, D.ratchetX1 + 0.4));
  const outLabel = mkLabel('out', '#3d7cc9');
  vp.scene.add(outLabel);

  const dim = new THREE.MeshStandardMaterial({ color: 0xb8865a, roughness: 0.5, metalness: 0.4 });
  const hot = new THREE.MeshStandardMaterial({ color: 0xe0603a, emissive: 0x6a1a00, roughness: 0.4 });
  const hotPin = new THREE.MeshStandardMaterial({ color: 0xe0603a, emissive: 0x6a1a00 });
  const outPin = new THREE.MeshStandardMaterial({ color: 0x3d7cc9, emissive: 0x0a2350 });
  const brass = rotor.pins[0].material;

  const st = { pos: 0, ring: 0, see: mode === 'ring' ? 0.75 : 0.0 };
  const readout = el('div', { class: 'readout' });

  function update() {
    model.pos = Math.round(st.pos) % N;
    model.ring = st.ring;
    rotor.set(st.pos, st.ring);
    rotor.setTransparency(st.see);
    // Which physical wire sits at the fixed "in" contact (frame position A)?
    const shift = st.pos - st.ring;
    const k = mod(Math.round(shift));
    rotor.wires.children.forEach((w) => (w.material = w.userData.k === k ? hot : dim));
    rotor.pins.forEach((p, i) => (p.material = i === k ? hotPin : brass));
    rotor.plates.forEach((p, i) => (p.material = i === model.fwd[k] ? outPin : brass));
    const outFrame = mod(model.fwd[k] - Math.round(shift));
    const aOut = (model.fwd[k] - shift) * STEP;
    outLabel.position.copy(polar(aOut, D.contactR, D.notchX0 - 0.4));
    outLabel.visible = st.see > 0.02;
    inLabel.visible = st.see > 0.02;
    const frac = Math.abs(st.pos - Math.round(st.pos)) < 0.02;
    readout.innerHTML = '';
    readout.append(...[
      el('span', { class: 'chip' }, 'window ', el('b', {}, L(Math.round(st.pos)))),
      mode === 'ring' ? el('span', { class: 'chip' }, 'ring setting ', el('b', {}, L(st.ring) + ' (' + String(st.ring + 1).padStart(2, '0') + ')')) : null,
      frac ? el('span', { class: 'chip' }, 'signal in at ', el('b', { class: 'c-fwd' }, 'A'), ' leaves at ', el('b', { class: 'c-back' }, L(outFrame))) : el('span', { class: 'chip muted' }, 'between positions, no contact'),
    ].filter(Boolean));
    vp.kick();
  }

  fig.append(readout);
  const ctl = controls(fig);
  if (mode === 'wiring') {
    slider(ctl, { label: 'rotation', min: 0, max: 26, step: 0.01, value: 0, format: (v) => L(Math.round(v)), onInput: (v) => { st.pos = v; update(); } });
    slider(ctl, { label: 'see-through', min: 0, max: 1, step: 0.01, value: st.see, onInput: (v) => { st.see = v; update(); } });
  } else {
    slider(ctl, { label: 'ring setting', min: 0, max: 25, step: 1, value: 0, format: (v) => L(v), onInput: (v) => { st.ring = v; update(); } });
    slider(ctl, { label: 'position', min: 0, max: 25, step: 1, value: 0, format: (v) => L(v), onInput: (v) => { st.pos = v; update(); } });
  }
  update();
}
