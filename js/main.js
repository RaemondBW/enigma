import './github.js';
import { ROTORS, REFLECTORS, Rotor, idx, parsePlugboard } from './enigma.js';
import { PathDiagram, positionSteppers } from './diagram.js';
import { el, button, controls } from './ui.js';
import { rotorFigure } from './fig-rotor3d.js';
import { steppingFigure } from './fig-stepping.js';
import { plugboardFigure } from './fig-plugboard.js';
import { machineFigure } from './fig-machine.js';

const $ = (id) => document.getElementById(id);
const safe = (name, fn) => {
  if (!$(name)) return;
  try { fn(); } catch (err) {
    console.error(name, err);
    const f = $(name);
    if (f) f.append(el('p', { class: 'fig-error' }, 'This figure could not be displayed: ' + err.message));
  }
};

const MINI = 'ABCDEF';
const MINI_WIRING = [3, 5, 0, 4, 1, 2];   // A->D, B->F, C->A, ...
const MINI_REFLECTOR = [3, 5, 4, 0, 2, 1]; // A<->D, B<->F, C<->E

// The whole machine, at the top of the page
safe('fig-machine', () => {
  const fig = $('fig-machine');
  machineFigure(fig, { initial: { rotors: ['I', 'II', 'III'] }, hero: true, hint: false, aspect: 0.44 });
  fig.append(el('figcaption', {},
    'The Enigma I. Drag to look around, and click a key to light a lamp. ',
    el('a', { href: 'machine.html' }, 'Set one up and send a message →')));
});

// Fixed scrambler
safe('fig-fixed', () => {
  new PathDiagram($('fig-fixed'), {
    n: 6, labels: MINI,
    rotors: [{ fwd: MINI_WIRING, name: 'Wiring' }],
    showStripes: false,
  });
});

// Rotating scrambler
safe('fig-mini-rotor', () => {
  const fig = $('fig-mini-rotor');
  const d = new PathDiagram(fig, {
    n: 6, labels: MINI,
    rotors: [{ fwd: MINI_WIRING, name: 'Rotor' }],
    stepping: 'odometer',
  });
  const ctl = controls(fig);
  positionSteppers(ctl, d);
  button(ctl, 'Clear', () => d.clearTape(), 'ghost');
});

// Single rotor in 3D
safe('fig-rotor', () => rotorFigure($('fig-rotor'), { mode: 'wiring' }));

// Rotor + reflector, six letters
safe('fig-mini-reflector', () => {
  const fig = $('fig-mini-reflector');
  const d = new PathDiagram(fig, {
    n: 6, labels: MINI,
    rotors: [{ fwd: MINI_WIRING, name: 'Rotor' }],
    reflector: MINI_REFLECTOR, reflectorName: 'Reflector',
    stepping: 'none',
  });
  const ctl = controls(fig);
  positionSteppers(ctl, d);
  const lab = el('label', { class: 'check' }, el('input', { type: 'checkbox' }), ' step the rotor on each key press');
  lab.querySelector('input').addEventListener('change', (e) => { d.o.stepping = e.target.checked ? 'odometer' : 'none'; });
  ctl.append(lab);
  button(ctl, 'Clear', () => d.clearTape(), 'ghost');
});

// Full signal path, 26 letters
safe('fig-path', () => {
  const fig = $('fig-path');
  const mk = (name) => { const r = new Rotor(name); return { fwd: r.fwd, notch: r.notch, name: 'Rotor ' + name, pos: 0 }; };
  const d = new PathDiagram(fig, {
    n: 26, labels: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    rotors: [mk('III'), mk('II'), mk('I')], // right -> left
    reflector: [...REFLECTORS.B].map(idx), reflectorName: 'Reflector B',
    entry: true,
    stepping: 'enigma',
  });
  const ctl = controls(fig);
  positionSteppers(ctl, d);
  button(ctl, 'Set to A A U', () => d.setPositions([20, 0, 0]), 'ghost');
  button(ctl, 'Clear', () => d.clearTape(), 'ghost');
});

// Stepping mechanism
safe('fig-stepping', () => steppingFigure($('fig-stepping')));

// Ring setting
safe('fig-ring', () => rotorFigure($('fig-ring'), { mode: 'ring' }));

// Plugboard
safe('fig-plugboard', () => plugboardFigure($('fig-plugboard')));

