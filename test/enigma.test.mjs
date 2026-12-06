import assert from 'node:assert/strict';
import { Enigma, L } from '../js/enigma.js';

// Known vector: I-II-III, B, rings AAA, start AAA
let e = new Enigma();
assert.equal(e.encodeString('AAAAA'), 'BDZGO');

// Reciprocity
e = new Enigma({ positions: [3, 11, 20] });
const ct = e.encodeString('HELLOWORLD');
e.positions = [3, 11, 20];
assert.equal(e.encodeString(ct), 'HELLOWORLD');

// Double stepping: ADU -> ADV -> AEW -> BFX
e = new Enigma({ positions: [0, 3, 20] });
const seq = [];
for (let i = 0; i < 3; i++) { e.step(); seq.push(e.positions.map(L).join('')); }
assert.deepEqual(seq, ['ADV', 'AEW', 'BFX']);

// Ring settings + plugboard vector (I-II-III, rings BBB, start AAA): known 'AAAAA' -> 'EWTYX'
e = new Enigma({ rings: [1, 1, 1] });
assert.equal(e.encodeString('AAAAA'), 'EWTYX');

// No letter ever encrypts to itself
e = new Enigma();
for (let i = 0; i < 2000; i++) { const c = i % 26; assert.notEqual(e.press(c).out, c); }
console.log('all enigma tests passed');

// Share-link key encoding round-trips, and rejects junk
import { encodeKey, decodeKey, parsePlugboard as pp, idx as ix } from '../js/enigma.js';
const key = { rotors: ['II', 'V', 'III'], reflector: 'B', rings: [12, 0, 23], positions: [1, 4, 16], plugs: pp('AD CN ET').pairs };
const enc = encodeKey(key);
assert.equal(enc, 'II.V.III-B-MAX-BEQ-ADCNET');
assert.deepEqual(decodeKey(enc), key);
assert.equal(decodeKey('II.II.III-B-AAA-AAA-'), null);
assert.equal(decodeKey('I.II.III-Z-AAA-AAA-'), null);
assert.equal(decodeKey('I.II.III-B-AAA-AAA-AA'), null);
assert.deepEqual(decodeKey('I.II.III-B-AAA-AAA-').plugs, []);
console.log('key encoding tests passed');
