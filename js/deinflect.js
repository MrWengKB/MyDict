/*
 * Malay affixes: finds the possible root words (kata dasar) behind membaca, perjalanan, dimakannya, buah-buahan ...
 * Rules only, no dictionary and no other library. The caller keeps the candidates that exist in the dictionary.
 * Used by the website and by tools/import/merge_dict.mjs. After a change run: node tools/test-deinflect.mjs
 */
(function (root) {
  'use strict';
  const V = 'aeiou', vowel = s => V.includes(s[0]);
  // possible start of a word: one consonant or a usual group, then a vowel
  const WORD = /^(?:ng|ny|sy|kh|gh|sw|kw|ps|s?[bcdfgkpt][rl]|s[klmnpt]|[^aeiou-])?[aeiou]/;
  const syllables = s => (s.match(/[aeiou]+/g) || []).length;

  /** meN- and peN-: the nasal depends on the first letter, and p, t, s, k disappear */
  function nasal(s, p, label, out) {
    if (!s.startsWith(p)) return;
    const put = (rest, as) => { if (rest) out.push([rest, as || label]); };
    const r = s.slice(2);
    if (/^(?:[lrwy]|m|n)/.test(r)) put(r, p + '-');                                   // me-lihat, me-nanti, me-nyanyi
    if (r[0] === 'm' && r.length > 1) { const x = r.slice(1); if (vowel(x)) put('p' + x, p + 'm-'); else if (/^[bfpv]/.test(x)) put(x, p + 'm-'); }
    if (r.startsWith('ny') && vowel(r.slice(2) || '-')) put('s' + r.slice(2), p + 'ny-');
    else if (r.startsWith('ng') && r.length > 2) {
      const x = r.slice(2);
      if (vowel(x)) { put('k' + x, p + 'ng-'); put(x, p + 'ng-'); if (x[0] === 'e' && syllables(x) === 2 && !vowel(x.slice(1))) put(x.slice(1), p + 'nge-'); }
      else if (/^[ghkq]/.test(x)) put(x, p + 'ng-');
    } else if (r[0] === 'n') { const x = r.slice(1); if (x && vowel(x)) put('t' + x, p + 'n-'); else if (/^[cdjstz]/.test(x)) put(x, p + 'n-'); }
  }
  function prefixes(s) {
    const out = [], take = (p, label, ok) => { const r = s.slice(p.length); if (s.startsWith(p) && r && (!ok || ok.test(r))) out.push([r, label || p + '-']); };
    nasal(s, 'me', 'me-', out);
    nasal(s, 'pe', 'pe-', out);
    take('ber'); take('be', 'ber-', /^(?:r|[^aeiou]er)/); take('bel', 'ber-', /^ajar/);
    take('ter'); take('te', 'ter-', /^(?:r|[^aeiou]er)/);
    take('per'); take('pe', 'per-', /^r/); take('pel', 'per-', /^ajar/); take('pe', 'pe-', /^[^aeioulmnrwy]/);
    take('di'); take('se'); take('ke');
    return out;
  }
  const SUFFIX = [['kan', '-kan'], ['an', '-an'], ['i', '-i']];
  const CLITIC = [['lah', '-lah'], ['kah', '-kah'], ['tah', '-tah'], ['pun', '-pun']], OWNER = [['nya', '-nya'], ['ku', '-ku'], ['mu', '-mu']];
  const cut = (s, list) => list.filter(([e]) => s.endsWith(e) && s.length > e.length + 1).map(([e, l]) => [s.slice(0, -e.length).replace(/-$/, ''), l]);
  const CIRCUM = /^(?:ke|pe.*|per|ber)-$/; // with -an they are one affix: ke- -an

  /** Reduplication: buku-buku, buah-buahan, berjalan-jalan, tolong-menolong, sebaik-baiknya → the part without affixes */
  function single(s) {
    const i = s.indexOf('-');
    if (i < 2 || s.indexOf('-', i + 1) > 0) return null;
    const a = s.slice(0, i), b = s.slice(i + 1);
    if (a === b) return a;
    const n = Math.min(a.length, b.length);
    if (b.startsWith(a) && b.length - a.length <= 6) return [a, b.slice(a.length)];   // buah-buahan: buah + an
    if (a.endsWith(b) && b.length > 2) return [b, '', a.slice(0, -b.length)];          // berjalan-jalan
    for (let k = n; k > 2; k--) if (a.endsWith(b.slice(0, k))) return [b.slice(0, k), b.slice(k), a.slice(0, -k)]; // kebudak-budakan
    const inner = []; nasal(b, 'me', 'me-', inner);
    return inner.some(x => x[0] === a) ? a : null;                          // tolong-menolong
  }

  /**
   * Every root the word could come from, cheapest first: [{ base, steps, cost }].
   * steps are the affixes from the outside in, for example ['di-', '-kan']. cost counts them; a circumfix counts once.
   */
  function candidates(word) {
    const q = word.toLowerCase(), found = new Map();
    const keep = (base, steps) => {
      if (base === q || base.length < 2 || !WORD.test(base)) return;
      const pre = steps.filter(x => x.endsWith('-')), cost = steps.length - (steps.includes('-an') && pre.length && CIRCUM.test(pre.at(-1)) ? 1 : 0);
      if (!(found.get(base)?.cost <= cost)) found.set(base, { base, steps, cost });
    };
    const seen = new Set();
    function strip(s, steps, stage, depth) {
      const id = s + '|' + stage;
      if (depth > 5 || seen.has(id)) return;
      seen.add(id);
      if (steps.length) keep(s, steps);
      if (stage < 1) for (const [r, l] of cut(s, CLITIC)) strip(r, [...steps, l], 1, depth + 1);
      if (stage < 2) {
        for (const [r, l] of cut(s, OWNER)) strip(r, [...steps, l], 2, depth + 1);
        for (const p of ['ku', 'kau']) if (s.startsWith(p) && s.length > p.length + 2) strip(s.slice(p.length), [...steps, p + '-'], 2, depth + 1);
      }
      const x = single(s);
      if (typeof x === 'string') return strip(x, [...steps, 'ganda'], 2, depth + 1);
      if (x) strip((x[2] || '') + x[0] + x[1], [...steps, 'ganda'], 2, depth + 1);
      if (s.includes('-')) return;
      if (stage < 3) for (const [r, l] of cut(s, SUFFIX)) if (!(l === '-i' && vowel(r.at(-1)) && r.at(-1) === 'i')) strip(r, [...steps, l], 3, depth + 1);
      // at most three prefixes: mem-per-..., di-per-..., ke-ter-...
      if (steps.filter(l => l.endsWith('-')).length < 3) for (const [r, l] of prefixes(s)) if (r.length > 1 && WORD.test(r)) strip(r, [...steps, l], stage, depth + 1);
    }
    strip(q, [], 0, 0);
    return [...found.values()].sort((a, b) => a.cost - b.cost || b.base.length - a.base.length);
  }

  const api = { candidates };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Deinflect = api;
})(typeof self !== 'undefined' ? self : this);
