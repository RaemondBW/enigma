// Authentic wartime traffic: Operation Barbarossa, 7 July 1941 (SS-Totenkopf
// Division to LVI A.K.), broken by Frode Weierud and Geoff Sullivan.
// Settings and decrypt as published in Dirk Rijmenants' Enigma Sim manual.
import { Enigma, idx, parsePlugboard } from '../js/enigma.js';

const settings = {
  rotors: ['II', 'IV', 'V'], reflector: 'B',
  rings: [...'BUL'].map(idx),
  plugs: parsePlugboard('AV BS CG DL FU HZ IN KM OW RX').pairs,
};
const strip = (s) => s.replace(/\s+/g, '');
const parts = [
  {
    grund: 'WXC', encKey: 'KCH', key: 'BLA', kenngruppe: 'RFUGZ',
    cipher: `EDPUD NRGYS ZRCXN UYTPO MRMBO FKTBZ REZKM LXLVE FGUEY SIOZV EQMIK UBPMM YLKLT TDEIS MDICA
             GYKUA CTCDO MOHWX MUUIA UBSTS LRNBZ SZWNR FXWFY SSXJZ VIJHI DISHP RKLKA YUPAD TXQSP INQMA
             TLPIF SVKDA SCTAC DPBOP VHJK`,
    plain: `AUFKL XABTE ILUNG XVONX KURTI NOWAX KURTI NOWAX NORDW ESTLX SEBEZ XSEBE ZXUAF FLIEG ERSTR
            ASZER IQTUN GXDUB ROWKI XDUBR OWKIX OPOTS CHKAX OPOTS CHKAX UMXEI NSAQT DREIN ULLXU HRANG
            ETRET ENXAN GRIFF XINFX RGTX`,
  },
  {
    grund: 'CRS', encKey: 'YPJ', key: 'LSD', kenngruppe: 'FNJAU',
    cipher: `SFBWD NJUSE GQOBH KRTAR EEZMW KPPRB XOHDR OEQGB BGTQV PGVKB VVGBI MHUSZ YDAJQ IROAX SSSNR
             EHYGG RPISE ZBOVM QIEMM ZCYSG QDGRE RVBIL EKXYQ IRGIR QNRDN VRXCY YTNJR`,
    plain: `DREIG EHTLA NGSAM ABERS IQERV ORWAE RTSXE INSSI EBENN ULLSE QSXUH RXROE MXEIN SXINF RGTXD
            REIXA UFFLI EGERS TRASZ EMITA NFANG XEINS SEQSX KMXKM XOSTW XKAME NECXK`,
  },
];

let fail = 0;
const check = (label, got, want) => {
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n     got  ${got}\n     want ${want}`}`);
};
parts.forEach((p, i) => {
  // Step 1: the message key is enciphered at the Grundstellung in the header.
  const k = new Enigma({ ...settings, positions: [...p.grund].map(idx) }).encodeString(p.encKey);
  check(`Barbarossa part ${i + 1}: ${p.encKey} at ${p.grund} -> message key`, k, p.key);
  // Step 2: decrypt the body at the message key (the Kenngruppe is not enciphered).
  const dec = new Enigma({ ...settings, positions: [...k].map(idx) }).encodeString(strip(p.cipher));
  check(`Barbarossa part ${i + 1}: decrypt (${strip(p.cipher).length} letters)`, dec, strip(p.plain));
  // And the reverse: enciphering the plaintext reproduces the wartime ciphertext.
  const enc = new Enigma({ ...settings, positions: [...k].map(idx) }).encodeString(strip(p.plain));
  check(`Barbarossa part ${i + 1}: re-encipher`, enc, strip(p.cipher));
});
if (fail) { console.error(`${fail} historical check(s) failed`); process.exit(1); }
console.log('historical message tests passed');

// Cross-check against an independent simulator (py-enigma 0.1): every rotor,
// both reflectors, ring settings, ten plug cables, 60 key presses each.
// Format: rotors, reflector, ring letters, start letters, plugs, output for 60 A's.
const vectors = [
  ["I II III","B","KEM","UBC","RD LS BQ GV CN UW YO IT AM PF","ZOFDGOZFLHYKNJVLLPNDNVLQKOOJBKDVUXHZCMXKITQZISHFMUEYPZPLPPHI"],
  ["IV V I","C","USB","SSM","BH ZR EJ NV WD UI TK CX PQ FA","CXOZXONBGTVSLMTTHFYQDODXDSWZIRXVWYTSWQYJXTZFDKLIFLUMVHXXBGNM"],
  ["V IV III","B","RWC","SBT","GP VR NK OS TL JD MC QW BE HX","HMQCDFITROTIPRGZIDYFHBVYPJYZDJRMMGFRUEUZXBGSDTUOQNLNESMEWIGD"],
  ["III V II","C","XOJ","TCD","QN FK EP YB CW ZL XJ HM OS IR","VPJZTCYDVSOQVDWGFNZDVMLFVZEFJGTCPSMOPISKWZQPYDWMBRRRZHNHSSVR"],
  ["V I IV","B","PWV","CBX","WJ US VO YM LA XF CT BH QD ER","LKSGWFVTOHZOJWDHGONHMDDMDDERSTPCOOMCBVBTYUQOFJMQSXPDLHOJBDOK"],
  ["II III V","C","XHM","MPC","FO MR IE NW VT LK GD CB PJ XZ","HIYMQFMFYHQGNNTLRFNCJDGMDISMDLUURJMIGZMKGBEJFPXGRKBJZZGPIRXE"],
];
let vfail = 0;
for (const [r, refl, rg, p, pl, want] of vectors) {
  const got = new Enigma({ rotors: r.split(' '), reflector: refl, rings: [...rg].map(idx), positions: [...p].map(idx),
    plugs: parsePlugboard(pl).pairs }).encodeString('A'.repeat(60));
  if (got !== want) { vfail++; console.log('FAIL', r, refl, rg, p, '\n  got  ' + got + '\n  want ' + want); }
}
if (vfail) { console.error(vfail + ' cross-check vector(s) failed'); process.exit(1); }
console.log('cross-check vectors passed');
