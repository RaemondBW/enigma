// Fill in the star count on the GitHub link in the top-right corner.
// The count is cached for an hour, so page views don't use up the API's
// rate limit (60 requests an hour per visitor without a token).
const REPO = 'RaemondBW/enigma';
const KEY = 'gh-stars:' + REPO;

function show(n) {
  for (const box of document.querySelectorAll('.gh-stars')) {
    box.querySelector('.gh-count').textContent = n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n);
    box.hidden = false;
    box.closest('.gh-link').setAttribute('aria-label', `Source code on GitHub, ${n} star${n === 1 ? '' : 's'}`);
  }
}

let cached = null;
try { cached = JSON.parse(localStorage.getItem(KEY)); } catch { /* storage blocked */ }
if (cached && typeof cached.n === 'number') show(cached.n);
if (!cached || Date.now() - cached.t > 3600e3) {
  fetch('https://api.github.com/repos/' + REPO, { headers: { Accept: 'application/vnd.github+json' } })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((d) => {
      if (typeof d.stargazers_count !== 'number') return;
      show(d.stargazers_count);
      try { localStorage.setItem(KEY, JSON.stringify({ n: d.stargazers_count, t: Date.now() })); } catch { /* ignore */ }
    })
    .catch(() => { /* offline or rate-limited: the link still works without a count */ });
}
