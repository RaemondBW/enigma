import './github.js';
// The machine page: set up an Enigma, see it work, send a message.
import { idx, parsePlugboard, decodeKey } from './enigma.js';
import { machineFigure } from './fig-machine.js';
import { el } from './ui.js';

const presets = [
  {
    id: 'bletchley',
    title: 'Greetings from Bletchley Park',
    note: 'A short message, with the key sheet it was sent with. Follow the sheet one step at a time to set up the machine, or skip straight to decoding.',
    sheet: {
      rotors: ['II', 'V', 'III'], reflector: 'B', rings: [12, 0, 23], positions: [idx('B'), idx('E'), idx('Q')],
      plugs: parsePlugboard('AD CN ET FL GI JV KZ PU QY WX').pairs,
    },
    cipher: 'FIWNFFREQMHYZCBSTKXYLCOZZZQUM',
  },
  {
    id: 'challenge',
    title: 'A longer challenge',
    note: 'A longer message with a different key sheet: rotors IV I V, unusual ring settings and ten cables.',
    sheet: {
      rotors: ['IV', 'I', 'V'], reflector: 'B', rings: [6, 17, 3], positions: [idx('B'), idx('L'), idx('Q')],
      plugs: parsePlugboard('AT BL DF GJ HM NW OP QY RZ VX').pairs,
    },
    cipher: 'QVODSGBLZYKMXEXOBFNUFJXIYNZGLTDLBVEQOAXFTKTCYDIOFYZ',
  },
];

// Settings and message shared through the link: #k=II.V.III-B-MAX-BEQ-ADCN…&m=CODE
function readLink() {
  const h = new URLSearchParams(location.hash.slice(1));
  const sheet = h.get('k') ? decodeKey(h.get('k')) : null;
  const cipher = (h.get('m') || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (!sheet && !cipher) return null;
  return { sheet, cipher };
}

const fig = document.getElementById('fig-machine');
const panel = document.getElementById('panel');
try {
  machineFigure(fig, {
    initial: { rotors: ['I', 'II', 'III'] },
    hint: false,
    panel,
    guide: { presets, fromLink: readLink() },
  });
  panel.append(el('p', { class: 'panel-foot' },
    'Rotor and reflector wirings are those of the Enigma I (rotors I–V, reflectors B and C). The mechanics are simplified for clarity, but the cipher is exact: a message from this page decodes on any faithful Enigma I simulator. ',
    el('a', { href: 'index.html' }, 'Read how Enigma works →')));
} catch (err) {
  console.error(err);
  fig.append(el('p', { class: 'fig-error' }, 'The machine could not be displayed: ' + err.message));
}
