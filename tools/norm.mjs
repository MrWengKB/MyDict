/*
 * Search normalization, shared by publish.mjs, the import scripts and the website.
 * js/norm.js is the same code without the exports; publish.mjs writes it. No Node modules here.
 */

/** Lower case, one kind of quote, hyphen and space; accents stay */
export const lower = s => s.normalize('NFC').toLowerCase().replace(/[’‘ʼʻ`´]/g, "'").replace(/[‐‑–]/g, '-').replace(/\s+/g, ' ').trim();

/** Accents removed as well: bĕrjalan → berjalan, pengaéh → pengaeh */
export const fold = s => lower(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ə/g, 'e');

/** Index key for sorting, sharding and lookup: letters and digits only. kupu-kupu, kupu kupu → kupukupu */
export const key = s => fold(s).replace(/[^\p{L}\p{N}]+/gu, '');

/** How query q matches word k: 0 the same, 1 different case, 2 the same after removing accents, hyphens and spaces, -1 not at all */
export function level(q, k) {
  if (q === k) return 0;
  if (lower(q) === lower(k)) return 1;
  return key(q) && key(q) === key(k) ? 2 : -1;
}

/** Old spellings → possible modern ones, most likely first: boekoe → buku, djalan → jalan, chuchi → cuci, kampong → kampung, puteh → putih */
export function modern(q) {
  const s = fold(q), out = [], add = x => { if (x !== s && !out.includes(x)) out.push(x); };
  const dutch = x => x.replace(/oe/g, 'u').replace(/tj/g, 'c').replace(/dj/g, '\u0001').replace(/nj/g, 'ny').replace(/sj/g, 'sy').replace(/\u0001/g, 'j');
  const british = x => x.replace(/ch/g, 'c').replace(/sh/g, 'sy').replace(/dz/g, 'z').replace(/dh/g, 'd').replace(/th/g, 's');
  const y = x => x.replace(/(?<!d)j/g, 'y'); // Dutch j is modern y: saja → saya; only together with other old letters
  const last = x => x.replace(/o(?=(?:ng|[bdhkmnprst])(?:-|$))/g, 'u').replace(/e(?=(?:ng|[hkmnprst])(?:-|$))/g, 'i');
  const numeral = x => x.replace(/^(.+)2$/, '$1-$1').replace(/^(.+)2(an|nya|kan|i)$/, '$1-$1$2'); // orang2 → orang-orang
  const base = [s, numeral(s)];
  for (const b of base) {
    add(b); add(dutch(b)); add(british(b)); add(dutch(british(b)));
    if (/oe|dj|tj|nj|sj/.test(b)) add(dutch(y(b)));
    for (const x of [b, dutch(b), british(b), dutch(british(b))]) add(last(x));
    if (/oe|dj|tj/.test(b)) add(last(dutch(y(b))));
  }
  return out;
}

/** English key: lower case, no accents; to go → go, the house → house */
export const enKey = s => fold(s).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/^(?:to be|to|an?|the) (?=.)/, '');

/** String order used in every index */
export const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
