// Enigma I (Wehrmacht / Luftwaffe) simulation core.
// Pure logic, no DOM. Every figure in the article is driven by this module.

export const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const N = 26;

export const mod = (a, n = N) => ((a % n) + n) % n;
export const L = (i) => ALPHA[mod(i)];
export const idx = (ch) => ALPHA.indexOf(ch.toUpperCase());

export const ROTORS = {
  I:   { wiring: 'EKMFLGDQVZNTOWYHXUSPAIBRCJ', notch: 'Q' },
  II:  { wiring: 'AJDKSIRUXBLHWTMCQGZNPYFVOE', notch: 'E' },
  III: { wiring: 'BDFHJLCPRTXVZNYEIWGAKMUSQO', notch: 'V' },
  IV:  { wiring: 'ESOVPZJAYQUIRHXLNFTGKDCMWB', notch: 'J' },
  V:   { wiring: 'VZBRGITYUPSDNHLXAWMJQOFECK', notch: 'Z' },
};

export const REFLECTORS = {
  B: 'YRUHQSLDPXNGOKMIEBFZCWVJAT',
  C: 'FVPJIAOYEDRZXWGCTKUQSBNMHL',
};

// Keyboard / lampboard layout of the German machine (QWERTZ).
export const KEY_ROWS = ['QWERTZUIO', 'ASDFGHJK', 'PYXCVBNML'];

function wiringArrays(str) {
  const fwd = [...str].map(idx);
  const inv = new Array(N);
  fwd.forEach((o, i) => (inv[o] = i));
  return { fwd, inv };
}

export class Rotor {
  constructor(name, pos = 0, ring = 0) {
    this.setType(name);
    this.pos = pos;   // letter showing in the window, 0..25
    this.ring = ring; // Ringstellung, 0..25
  }
  setType(name) {
    const spec = ROTORS[name];
    this.name = name;
    const w = wiringArrays(spec.wiring);
    this.fwd = w.fwd;
    this.inv = w.inv;
    this.notch = idx(spec.notch);
  }
  // Rotation of the wiring core relative to the machine frame.
  get shift() { return mod(this.pos - this.ring); }
  atNotch() { return this.pos === this.notch; }
  forward(c) { const s = this.shift; return mod(this.fwd[mod(c + s)] - s); }
  backward(c) { const s = this.shift; return mod(this.inv[mod(c + s)] - s); }
}

export function parsePlugboard(text) {
  const map = [...Array(N).keys()];
  const pairs = [];
  const used = new Set();
  const tokens = (text || '').toUpperCase().replace(/[^A-Z]+/g, ' ').trim().split(' ').filter(Boolean);
  for (const t of tokens) {
    if (t.length !== 2) continue;
    const a = idx(t[0]), b = idx(t[1]);
    if (a === b || used.has(a) || used.has(b)) continue;
    used.add(a); used.add(b);
    map[a] = b; map[b] = a;
    pairs.push([a, b]);
  }
  return { map, pairs };
}

export class Enigma {
  constructor(opts = {}) {
    const o = Object.assign({
      rotors: ['I', 'II', 'III'], // left, middle, right
      positions: [0, 0, 0],
      rings: [0, 0, 0],
      reflector: 'B',
      plugs: [],
    }, opts);
    this.rotors = o.rotors.map((n, i) => new Rotor(n, o.positions[i], o.rings[i]));
    this.setReflector(o.reflector);
    this.plug = [...Array(N).keys()];
    for (const [a, b] of o.plugs) this.connect(a, b);
  }
  setReflector(name) {
    this.reflectorName = name;
    this.reflector = [...REFLECTORS[name]].map(idx);
  }
  connect(a, b) {
    this.disconnect(a); this.disconnect(b);
    if (a === b) return;
    this.plug[a] = b; this.plug[b] = a;
  }
  disconnect(a) {
    const b = this.plug[a];
    this.plug[a] = a; this.plug[b] = b;
  }
  plugPairs() {
    const out = [];
    this.plug.forEach((b, a) => { if (b > a) out.push([a, b]); });
    return out;
  }
  get positions() { return this.rotors.map((r) => r.pos); }
  set positions(p) { p.forEach((v, i) => (this.rotors[i].pos = mod(v))); }

  // Which rotors will move on the next key press. This is exactly what the
  // pawls do: pawl 1 always catches the right rotor's ratchet; pawl 2 only
  // falls in when the right rotor's notch is under it; pawl 3 only when the
  // middle rotor's notch is under it, and then it pushes the middle rotor
  // too (the infamous double step).
  stepPlan() {
    const [l, m, r] = this.rotors;
    const pawl2 = r.atNotch();
    const pawl3 = m.atNotch();
    return {
      pawls: [pawl3, pawl2, true], // engagement of pawl for L, M, R
      moves: [pawl3, pawl2 || pawl3, true],
    };
  }
  step() {
    const plan = this.stepPlan();
    plan.moves.forEach((mv, i) => { if (mv) this.rotors[i].pos = mod(this.rotors[i].pos + 1); });
    return plan;
  }

  // Signal path through the machine without stepping. Every value is a
  // contact index in the fixed frame of the machine (= letter on the
  // entry wheel, which is wired A-A, B-B, ... on the Enigma I).
  trace(c) {
    const [l, m, r] = this.rotors;
    const p = [];
    let x = c;
    p.push(x);                 // 0 key
    x = this.plug[x]; p.push(x); // 1 after plugboard
    x = r.forward(x); p.push(x); // 2 after right rotor
    x = m.forward(x); p.push(x); // 3 after middle rotor
    x = l.forward(x); p.push(x); // 4 after left rotor
    x = this.reflector[x]; p.push(x); // 5 after reflector
    x = l.backward(x); p.push(x); // 6
    x = m.backward(x); p.push(x); // 7
    x = r.backward(x); p.push(x); // 8
    x = this.plug[x]; p.push(x); // 9 lamp
    return p;
  }
  encode(c) { return this.trace(c)[9]; }
  press(c) {
    const plan = this.step();
    const path = this.trace(c);
    return { plan, path, out: path[9] };
  }
  encodeString(s) {
    let out = '';
    for (const ch of s.toUpperCase()) {
      const i = idx(ch);
      if (i < 0) continue;
      out += L(this.press(i).out);
    }
    return out;
  }
  clone() {
    const e = new Enigma({
      rotors: this.rotors.map((r) => r.name),
      positions: this.positions,
      rings: this.rotors.map((r) => r.ring),
      reflector: this.reflectorName,
    });
    e.plug = this.plug.slice();
    return e;
  }
}

// Compact text form of a full key, used in share links:
//   II.V.III-B-MAX-BEQ-ADCNETFLGIJVKZPUQYWX
//   rotors - reflector - ring letters - start letters - plug pairs
export function encodeKey({ rotors, reflector, rings, positions, plugs }) {
  return [rotors.join('.'), reflector, rings.map(L).join(''), positions.map(L).join(''), plugs.map(([a, b]) => L(a) + L(b)).join('')].join('-');
}
export function decodeKey(str) {
  const parts = (str || '').toUpperCase().split('-');
  if (parts.length !== 5) return null;
  const [r, reflector, rg, ps, pl] = parts;
  const rotors = r.split('.');
  if (rotors.length !== 3 || !rotors.every((n) => ROTORS[n]) || new Set(rotors).size !== 3) return null;
  if (!REFLECTORS[reflector]) return null;
  if (!/^[A-Z]{3}$/.test(rg) || !/^[A-Z]{3}$/.test(ps) || !/^([A-Z]{2}){0,13}$/.test(pl)) return null;
  const { pairs } = parsePlugboard(pl.replace(/(..)/g, '$1 '));
  if (pairs.length * 2 !== pl.length) return null;
  return { rotors, reflector, rings: [...rg].map(idx), positions: [...ps].map(idx), plugs: pairs };
}
