<img src="assets/icon.svg" width="64" height="64" alt="">

# Enigma

A working, mechanically simulated Enigma I (three rotors, reflector, stepping pawls, ring
settings, plugboard) that runs in the browser.

- **`index.html` — the explainer** (the front page). A step-by-step article, from a single
  battery-and-lamp circuit up to the full machine.
- **`machine.html` — the machine.** Set it up one part at a time, with each setting shown working
  inside a 3D machine (with an x-ray view of the wiring) and explained in a pop-up. Then type a
  message and share the code, or a link that carries the settings too. It also comes with stock
  messages to decode, such as "Greetings from Bletchley Park".
- `how-it-works.html` redirects to `index.html`, and old share links to `index.html#k=…` are
  forwarded to the machine.

It's a static site with no build step, ready for GitHub Pages (`.nojekyll` included). ES modules
need to be served over HTTP:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

- `js/enigma.js` — the cipher and stepping logic (rotors I–V, reflectors B/C, plugboard, double step, share-key format)
- `js/app.js` — the machine page (presets, share-link parsing)
- `js/github.js` — the star count on the GitHub link
- `js/fig-machine.js` — the 3D machine and its guided setup
- `js/main.js` — the explainer page's figures
- `js/diagram.js` — 2D "unrolled" wiring diagrams
- `js/three-common.js` — WebGL viewport and the procedural rotor model
- `js/fig-*.js` — the other figures
- `vendor/three.module.min.js` — three.js r169 (MIT)

Share links look like `machine.html#k=II.V.III-B-MAX-BEQ-ADCNET…&m=CODE`
(rotors - reflector - ring letters - start letters - plug pairs, then the message).

Tests for the cipher core: `node test/enigma.test.mjs && node test/historical.test.mjs`
(the second decrypts an authentic 1941 message and cross-checks against an independent simulator).
