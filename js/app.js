/* MyDict. No server code and no libraries: everything is read from the static files in data/ (format: see tools/publish.mjs). */
'use strict';

const $ = id => document.getElementById(id);
const input = $('q'), box = $('suggest'), page = $('page'), tabs = $('modes');
const HOME = page.innerHTML, TITLE = document.title;
const ENDICT = 'https://endict.mrwengkb.com/#';
const HINT = { all: 'Melayu atau Inggeris', mm: 'Perkataan Melayu', me: 'Malay word', em: 'English word' };
const LANGS = { all: ['ms', 'en'], mm: ['ms'], me: ['en'], em: ['ms', 'en'] };
const HAS = { ms: 'mb', en: 'eb' }; // letters of the fourth column in words.txt
let mode = 'all';
/** Interface text: English in MS-EN, which is mostly for English speakers, Malay everywhere else */
const t = (ms, en) => (mode === 'me' ? en : ms);

let meta = null; // data/index.json
let lines = null; // data/words.txt, sorted by key()
let others = null; // key of another spelling → line numbers
let affixed = null; // key of an affixed form without an entry → [[form, line number of its root], …]
let ready;

/* ---------- data ---------- */

async function get(url, type = 'json') {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return r[type]();
}
const data = (file, type) => get(`data/${file}?v=${meta.version}`, type);

function load() {
  ready = (async () => {
    meta = await get('data/index.json');
    lines = (await data('words.txt', 'text')).split('\n');
    others = new Map(); affixed = new Map();
    const put = (map, k, v) => { if (!map.has(k)) map.set(k, []); map.get(k).push(v); };
    lines.forEach((line, i) => {
      const [, , , , more, forms] = line.split('\t');
      if (more) for (const x of more.split('|')) put(others, key(x), i);
      if (forms) for (const x of forms.split('|')) put(affixed, key(x), [x, i]);
    });
  })();
  ready.catch(() => {});
  return ready;
}

const head = i => lines[i].slice(0, lines[i].indexOf('\t'));
const col = (i, n) => lines[i].split('\t')[n] || '';
const freq = i => +col(i, 2) || 0;
const has = (i, langs) => langs.some(l => HAS[l].includes(col(i, 3)));

// shards: starts holds the first key of each file
const shards = new Map();
async function shard(dir, starts, x) {
  let lo = 0, hi = starts.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (starts[mid] <= x) lo = mid + 1; else hi = mid; }
  const n = lo - 1;
  if (n < 0) return { n: -1, rows: {} };
  const id = dir + n;
  if (!shards.has(id)) {
    const p = data(`${dir}/${n}.json`);
    p.catch(() => shards.delete(id));
    shards.set(id, p);
  }
  return { n, rows: await shards.get(id) };
}
async function entry(i) {
  const s = await shard('s', meta.starts, i);
  return s.rows[i - meta.starts[s.n]];
}
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : null);
const english = async k => own((await shard('en', meta.estarts, k)).rows, k);

/* ---------- lookup ---------- */

function lowerBound(k) {
  let lo = 0, hi = lines.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (key(head(mid)) < k) lo = mid + 1; else hi = mid; }
  return lo;
}
/** Headwords (or other spellings) equal to q: [[line, level]]; level() is in norm.js, 3 is another spelling */
function exact(q) {
  const k = key(q), out = [];
  for (let i = k ? lowerBound(k) : 0; i < lines.length && key(head(i)) === k; i++) {
    const l = k ? level(q, head(i)) : head(i) === q ? 0 : -1; // signs such as @ have an empty key
    if (l >= 0) out.push([i, l]);
  }
  for (const i of k && others.get(k) || []) out.push([i, 3]);
  return out.sort((a, b) => a[1] - b[1] || freq(b[0]) - freq(a[0]));
}
const known = w => exact(w).find(x => x[1] <= 1)?.[0];
const NOROOT = /^(?:name|abbrev|contr|prefix|suffix|infix|affix|character|symbol)$/;
/** Roots of an affixed word that has no entry: [{ form, i, steps }], from the lists of the roots, else by the affix rules */
function roots(q) {
  const listed = (affixed.get(key(q)) || []).map(([form, i]) => ({ form, i, steps: steps(form, head(i)) }));
  if (listed.length) return listed.sort((a, b) => freq(b.i) - freq(a.i));
  if (q.includes(' ')) return [];
  const w = lower(q), out = [];
  for (const c of Deinflect.candidates(w)) {
    if (c.base.length < 3 || out.length && c.cost > out[0].cost + 1) continue;
    const i = known(c.base);
    if (i === undefined || NOROOT.test(col(i, 1)) || out.some(x => x.i === i)) continue;
    out.push({ form: w, i, steps: c.steps, cost: c.cost });
  }
  // fewest affixes first, then the commoner word; a rare word needs to be the only one
  out.sort((a, b) => a.cost - b.cost || freq(b.i) - freq(a.i));
  return out.filter((x, n) => !n || x.cost === out[0].cost && freq(x.i) >= 20).slice(0, 2);
}
const steps = (w, base) => Deinflect.candidates(w).find(c => c.base === lower(base))?.steps || [];
/** Words an entry leads on to: its root, and the word it is only another spelling or form of. [[line, affixes], …] */
async function related(i) {
  const e = await entry(i), out = [], r = e.root && known(e.root), defs = [...(e.ms || []), ...(e.en || [])];
  if (r >= 0) out.push([r, steps(e.k, e.root)]);
  if (defs.every(d => d.of)) for (const d of defs.slice(0, 2)) { const t = known(d.of); if (t >= 0 && t !== i && !out.some(x => x[0] === t)) out.push([t, []]); }
  return out;
}
/** Spelling before 1972: boekoe → buku. Used when nothing else is found: { word, ids or roots } */
function old(q) {
  for (const w of modern(q)) { const ids = exact(w).filter(x => x[1] <= 1).map(x => x[0]); if (ids.length) return { word: w, ids, from: [] }; }
  for (const w of modern(q)) { const from = roots(w); if (from.length) return { word: w, ids: [], from }; }
  return null;
}
const OLD = /oe|dj|tj|nj|sj|ch|[a-z]2/i; // letters that point to the old spelling
/** Everything the query can stand for, in this order: headwords, affixed forms, old spellings */
function find(q) {
  const ex = exact(q);
  if (ex.length) return { ex, from: [], old: null };
  const first = OLD.test(q) ? old(q) : null, from = first ? [] : roots(q);
  return { ex, from, old: first || (from.length ? null : old(q)) };
}
function prefix(q, max, langs) {
  const k = key(q), hits = [];
  if (!k) return hits;
  for (let i = lowerBound(k); i < lines.length && key(head(i)).startsWith(k); i++) if (has(i, langs)) hits.push(i);
  return hits.sort((a, b) => freq(b) - freq(a)).slice(0, max);
}
// built on first use: these need one pass over every headword
let keys = null, folded = null;
function substring(q, langs) {
  const k = key(q);
  keys ||= lines.map((_, i) => key(head(i)));
  const hits = [];
  for (let i = 0; i < keys.length; i++) if (keys[i].indexOf(k) > 0 && has(i, langs)) hits.push(i);
  return hits.sort((a, b) => freq(b) - freq(a) || keys[a].length - keys[b].length);
}
function wildcard(q, langs) {
  folded ||= lines.map((_, i) => fold(head(i)));
  const re = new RegExp('^' + fold(q).split(/([?*])/).map(p => (p === '?' ? '.' : p === '*' ? '.*' : p.replace(/[.+^${}()|[\]\\]/g, '\\$&'))).join('') + '$', 'u');
  const hits = [];
  for (let i = 0; i < lines.length; i++) if (re.test(folded[i]) && has(i, langs)) hits.push(i);
  return hits.sort((x, y) => freq(y) - freq(x) || folded[x].length - folded[y].length);
}

/* ---------- page pieces ---------- */

function el(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null && v !== false) node.setAttribute(k, v === true ? '' : v);
  node.append(...kids.flat().filter(x => x != null && x !== false && x !== ''));
  return node;
}
const url = w => '#' + encodeURIComponent(w);
const link = (w, lang) => el('a', { href: url(w), lang }, w);
const joined = (nodes, sep) => nodes.flatMap((n, i) => (i ? [sep, n] : [n]));
const button = (text, fn) => { const b = el('button', { type: 'button', class: 'more' }, text); b.addEventListener('click', fn); return b; };
const tip = (...kids) => el('p', { class: 'form' }, ...kids);
const posName = (code, l = 0) => meta.labels.pos[code]?.[l] || code;
const wordLink = w => (known(w) === undefined ? el('span', { lang: 'ms' }, w) : link(w, 'ms'));

const STOP = new Set('a an the to of in on at by for from with and or as is are be been was were it its that this which who whom whose one ones oneself someone something somebody sb sth etc not no into onto up out off over than then very so such any some other esp eg ie'.split(' '));
/** English words in a gloss link to EnDict */
const enText = s => s.split(/([A-Za-z][A-Za-z'’-]*[A-Za-z])/).map((w, i) => (i % 2 && !STOP.has(w.toLowerCase()) ? el('a', { class: 'x', href: ENDICT + encodeURIComponent(w), rel: 'noopener' }, w) : w));
/** "Singkatan bagi X": X, the word the definition points to, becomes a link */
function pointed(d, text) {
  const at = d.of ? d.def.lastIndexOf(d.of) : -1;
  if (!d.of) return text(d.def);
  return at < 0 ? [...text(d.def), ' → ', wordLink(d.of)] : [...text(d.def.slice(0, at)), wordLink(d.of), ...text(d.def.slice(at + d.of.length))].filter(x => x !== '');
}

function example(x) {
  return el('div', { class: 'ex' }, el('p', { lang: 'ms' }, x.ms), x.en && el('p', { class: 'tr', lang: 'en' }, x.en));
}
function examples(list, first = 1) {
  if (!list.length) return [];
  const rest = list.slice(first);
  return [...list.slice(0, first).map(example), rest.length ? el('details', { class: 'morex' }, el('summary', {}, `${t('Contoh lain', 'More examples')} (${rest.length})`), ...rest.map(example)) : null];
}
function wordList(title, list, first = 24) {
  if (!list?.length) return null;
  const item = w => el('li', {}, wordLink(w)), ul = el('ul', { class: 'words' }, ...list.slice(0, first).map(item));
  const sec = el('section', {}, el('h2', {}, title), ul);
  if (list.length > first) { const b = button(`${t('Tunjuk semua', 'Show all')} (${list.length})`, () => { ul.append(...list.slice(first).map(item)); b.remove(); }); sec.append(b); }
  return sec;
}
/** (pen- -an) */
const affixes = list => (list.length ? el('span', { class: 'say' }, ` (${[...list.filter(s => s.endsWith('-')), ...list.filter(s => !/-/.test(s)).map(() => t('kata ganda', 'reduplication')), ...list.filter(s => s.startsWith('-')).reverse()].join(' ')})`) : null); // prefixes first

function entryView(e, langs) {
  const a = el('article', {}, el('h1', { class: e.k.length > 16 ? 'long' : null, lang: 'ms' }, e.k));
  if (e.pos?.length) a.append(el('p', { class: 'meta' }, ...(mode === 'me' ? [] : [e.pos.map(p => posName(p)).join(', '), ' ']), el('span', { class: mode === 'me' ? null : 'say', lang: 'en' }, e.pos.map(p => posName(p, 1)).join(', '))));
  if (e.ipa) a.append(el('p', { class: 'ipa' }, e.ipa));
  if (e.root) a.append(el('p', { class: 'meta' }, t('Kata dasar: ', 'Root word: '), wordLink(e.root)));
  if (e.alt?.length) a.append(el('p', { class: 'meta' }, t('Juga: ', 'Also: '), ...joined(e.alt.map(wordLink), ', ')));

  const placed = new Set();
  if (langs.includes('ms') && e.ms?.length) {
    const items = e.ms.map((d, s) => {
      const ex = (e.ex || []).filter(x => x.s === s);
      ex.forEach(x => placed.add(x));
      return el('li', {}, el('p', { class: 'def', lang: 'ms' }, [d.pos && d.pos !== e.ms[s - 1]?.pos && posName(d.pos), ...(d.tag || [])].filter(Boolean).map(t => el('span', { class: 'tag' }, t)), ...pointed(d, s => [s])), ...examples(ex));
    });
    a.append(el('section', {}, el('h2', {}, 'Takrif'), el('ol', {}, ...items)));
  }
  if (langs.includes('en') && e.en?.length) {
    const items = e.en.map((d, s) => el('li', {}, el('p', { class: 'def' },
      d.pos && d.pos !== e.en[s - 1]?.pos && el('span', { class: 'tag', lang: 'en' }, posName(d.pos, 1)),
      el('span', { lang: 'en' }, ...pointed(d, enText)),
      d.tag?.length ? el('span', { class: 'say', lang: 'en' }, ` (${d.tag.join(', ')})`) : null,
      d.note && !(mode === 'me' && d.src === 'mswikt') ? el('span', { class: 'say' }, ` [${d.note}]`) : null)));
    a.append(el('section', { class: 'lang-en' }, el('h2', {}, t('Inggeris ', ''), el('span', { lang: 'en' }, 'English')), el('ol', {}, ...items)));
  }
  const loose = (e.ex || []).filter(x => !placed.has(x) && (langs.includes('ms') || x.en));
  if (loose.length) a.append(el('section', {}, el('h2', {}, t('Contoh', 'Examples')), ...examples(loose, 3).filter(Boolean)));
  for (const s of [wordList(t('Sinonim', 'Synonyms'), e.syn), wordList(t('Antonim', 'Antonyms'), e.ant), wordList(t('Kata terbitan', 'Derived words'), e.forms), wordList(t('Kata majmuk dan frasa', 'Compounds and phrases'), e.comp, 16)]) if (s) a.append(s);
  const src = [...new Set([...(e.ms || []), ...(e.en || []), ...(e.ex || [])].map(d => d.src))].filter(Boolean);
  if (src.length) a.append(el('p', { class: 'out say' }, t('Sumber: ', 'Sources: '), src.map(s => meta.src[s] || s).join(', ')));
  return a;
}
const fits = (e, langs) => langs.some(l => e[l]?.length);

const row = i => el('li', {}, link(head(i), 'ms'));
function group(title, ids, first = 20, step = 100) {
  if (!ids.length) return null;
  const ul = el('ul', { class: 'words' }), sec = el('section', { class: 'group' }, el('h2', {}, title, el('span', { class: 'count' }, ids.length)), ul);
  let shown = 0;
  const more = button(t('Tunjuk lagi', 'Show more'), () => add(step));
  const add = n => { ul.append(...ids.slice(shown, shown + n).map(row)); shown += n; more.hidden = shown >= ids.length; };
  add(first);
  sec.append(more);
  return sec;
}

/* ---------- Malay → Malay / English ---------- */

async function malay(q, langs) {
  const f = find(q), list = [], shownIds = new Set();
  const full = async (ids, max) => {
    let n = 0;
    for (const i of ids) {
      if (n >= max || shownIds.has(i)) continue;
      const e = await entry(i);
      if (!fits(e, langs)) continue;
      shownIds.add(i); n++;
      list.push(entryView(e, langs));
    }
  };
  const arrow = (a, i, st) => el('span', {}, el('span', { lang: 'ms' }, a), ' → ', link(head(i), 'ms'), affixes(st));
  const direct = f.ex.filter(x => x[1] <= 1).map(x => x[0]);

  // ranking: the word itself, its root, words that differ in accents or hyphens, then prefix and substring
  await full(direct, 6);
  const next = [], hints = [];
  for (const i of direct.slice(0, 6)) for (const [r, st] of await related(i)) {
    if (next.includes(r) || direct.includes(r)) continue;
    next.push(r);
    hints.push(arrow(head(i), r, st));
  }
  if (hints.length) list.unshift(tip(...joined(hints, ', ')));
  await full(next, 3);
  /** the words found, then their roots: dimakannya → dimakan → makan */
  const onward = async ids => { await full(ids, 3); for (const i of ids.slice(0, 2)) await full((await related(i)).map(x => x[0]), 2); };
  if (f.from.length) { list.push(tip(...joined(f.from.map(x => arrow(x.form, x.i, x.steps)), ', '))); await onward(f.from.map(x => x.i)); }
  if (f.old) {
    const { word: w, ids, from } = f.old;
    list.push(tip(t('Ejaan lama: ', 'Old spelling: '), el('span', { lang: 'ms' }, q), ' → ', ids.length ? link(head(ids[0]), 'ms') : el('span', { lang: 'ms' }, w), ...from.flatMap(x => [' → ', link(head(x.i), 'ms'), affixes(x.steps)])));
    await onward([...ids, ...from.map(x => x.i)]);
  }
  await full(f.ex.filter(x => x[1] > 1).map(x => x[0]), 4);

  const hit = shownIds.size > 0, taken = new Set([...shownIds, ...f.ex.map(x => x[0])]);
  const pre = prefix(q, 300, langs).filter(i => !taken.has(i));
  pre.forEach(i => taken.add(i));
  const mid = q.length >= 3 && pre.length < 8 ? substring(q, langs).filter(i => !taken.has(i)).slice(0, 300) : [];
  return { list: hit ? list : [], hit, direct: direct.length > 0 && hit, guessed: !f.ex.length, more: [group(t('Bermula dengan', 'Starting with'), pre, hit ? 12 : 30), group(t('Mengandungi', 'Containing'), mid, hit ? 8 : 20)].filter(Boolean) };
}

/* ---------- English → Malay ---------- */

const FORM_MS = { 'past tense of': 'kala lampau bagi', 'past participle of': 'past participle bagi', 'plural of': 'bentuk jamak bagi', 'present tense of': 'kala kini bagi', '-ing form of': 'bentuk -ing bagi', 'comparative of': 'bentuk komparatif bagi', 'superlative of': 'bentuk superlatif bagi', 'possessive of': 'bentuk milik bagi', 'negative form of': 'bentuk nafi bagi' };

function target(t) {
  const [w, note] = [t].flat();
  return el('li', {}, typeof w === 'number' ? link(head(w), 'ms') : el('span', { lang: 'ms' }, w), note ? el('span', { class: 'say' }, ` (${note})`) : null);
}
function englishPage(name, e, first) {
  const a = el('article', {}, el('h1', { lang: 'en' }, e.w?.[0][0] || name));
  const byPos = new Map();
  for (const w of e.w || []) { if (!byPos.has(w[1])) byPos.set(w[1], []); byPos.get(w[1]).push(w); }
  // after "went", the verb "go" comes before the board game
  const sections = [...byPos].sort((x, y) => !!first?.includes(y[0]) - !!first?.includes(x[0]));
  for (const [pos, list] of sections) {
    // senses with a description first; translations without one are merged into one line
    const named = list.filter(w => w[2]), rest = list.filter(w => !w[2]);
    const items = named.map(([, , gloss, terms, , tags]) => el('li', {}, el('p', { class: 'gloss', lang: 'en' }, gloss, tags ? ` (${tags.join(', ')})` : ''), el('ul', { class: 'words' }, ...terms.map(target))));
    if (rest.length) {
      const seen = new Set(), terms = rest.flatMap(w => w[3]).filter(t => { const s = JSON.stringify(t); return !seen.has(s) && seen.add(s); });
      items.push(el('li', {}, named.length ? el('p', { class: 'gloss' }, 'Terjemahan lain') : null, el('ul', { class: 'words' }, ...terms.map(target))));
    }
    a.append(el('section', {}, el('h2', {}, pos ? [posName(pos), ' ', el('span', { lang: 'en' }, posName(pos, 1))] : 'Terjemahan'), el('ol', { class: 'trans' }, ...items)));
  }
  for (const s of [group(`Perkataan lain yang bermaksud “${name}”`, e.g || [], 20), group(`Maksudnya mengandungi “${name}”`, e.t || [], e.w || e.g ? 8 : 20)]) if (s) a.append(s);
  a.append(el('p', { class: 'out' }, el('a', { href: ENDICT + encodeURIComponent(name), rel: 'noopener' }, `Cari “${name}” dalam EnDict`)));
  return a;
}
/** The word itself plus its base forms (went → go) */
async function fromEnglish(q) {
  const k = enKey(q), list = [];
  if (!k) return { list, hit: false };
  const e = await english(k), bases = [];
  if (/^[a-z'-]+$/.test(k)) {
    for (const c of Forms.candidates(k)) {
      if (bases.some(b => b.base === c.base)) continue;
      const b = await english(c.base);
      // a base must have translations for the right part of speech: "us" is not a plural of "u"
      const pos = { n: ['noun', 'name'], v: ['verb'], a: ['adj', 'adv'] }[c.pos];
      if (b?.w?.some(w => !w[1] || pos.includes(w[1]))) bases.push({ ...c, e: b, pos });
      if (bases.length === 2) break;
    }
  }
  if (e?.w) list.push(englishPage(k, e));
  for (const b of bases) list.push(tip(el('span', { lang: 'en' }, k), ` ialah ${FORM_MS[b.label] || b.label} `, link(b.base, 'en')), englishPage(b.base, b.e, b.pos));
  if (e && !e.w) list.push(englishPage(k, e));
  // strong: real translations, not only words whose gloss mentions the query
  return { list, hit: !!(e?.w || e?.g || bases.length), strong: !!(e?.w || bases.length) };
}

/* ---------- suggestions ---------- */

let options = [], active = -1;
const clean = s => s.normalize('NFC').replace(/\s+/g, ' ').trim();
const isWild = s => /[?*]/.test(s) && /\p{L}/u.test(s);

async function suggest() {
  const q = clean(input.value);
  if (!q) return close();
  await ready;
  const list = [], langs = LANGS[mode];
  const push = (w, note) => { if (list.length < 9 && !list.some(o => o.word === w && !note)) list.push({ word: w, note }); };
  const add = i => push(head(i));
  if (isWild(q)) wildcard(q, langs).slice(0, 8).forEach(add);
  else {
    if (mode !== 'em') {
      const f = find(q);
      f.ex.slice(0, 3).forEach(x => add(x[0]));
      f.from.forEach(x => push(head(x.i), `← ${x.form}`));
      if (f.old) [...f.old.ids, ...f.old.from.map(x => x.i)].slice(0, 2).forEach(i => push(head(i), t('ejaan lama', 'old spelling')));
      prefix(q, mode === 'all' ? 6 : 9, langs).forEach(add);
    }
    const k = enKey(q);
    if ((mode === 'em' || mode === 'all') && k && /^[a-z0-9 '.-]+$/.test(k)) {
      const { rows } = await shard('en', meta.estarts, k).catch(() => ({ rows: {} }));
      const en = Object.keys(rows).filter(x => x.startsWith(k) && (rows[x].w || rows[x].g))
        .sort((a, b) => (b === k) - (a === k) || !!rows[b].w - !!rows[a].w || a.length - b.length).slice(0, mode === 'em' ? 9 : 3);
      if (mode === 'all') list.length = Math.min(list.length, 9 - en.length);
      en.forEach(x => push(x, 'EN'));
    }
  }
  if (clean(input.value) !== q) return;
  options = list;
  active = -1;
  box.replaceChildren(...options.map((o, n) => {
    const li = el('li', { id: 'opt' + n, role: 'option', 'aria-selected': 'false', lang: o.note === 'EN' ? 'en' : 'ms' }, o.word, ' ', o.note ? el('span', { class: 'note' }, o.note) : null);
    li.addEventListener('mousedown', ev => ev.preventDefault());
    li.addEventListener('click', () => go(o.word));
    return li;
  }));
  const open = options.length > 0 && document.activeElement === input;
  box.hidden = !open;
  input.setAttribute('aria-expanded', String(open));
  input.removeAttribute('aria-activedescendant');
}
function close() {
  box.hidden = true;
  active = -1;
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
}
function move(step) {
  if (box.hidden || !options.length) return;
  active = (active + step + options.length + (active < 0 && step < 0 ? 1 : 0)) % options.length;
  [...box.children].forEach((li, n) => li.setAttribute('aria-selected', String(n === active)));
  box.children[active].scrollIntoView({ block: 'nearest' });
  input.setAttribute('aria-activedescendant', 'opt' + active);
}
const hint = () => suggest().catch(err => console.warn(err));
input.addEventListener('input', hint);
input.addEventListener('focus', () => { if (input.value && clean(input.value) !== clean(current())) hint(); });
input.addEventListener('blur', close);
input.addEventListener('keydown', ev => {
  if (ev.isComposing || ev.keyCode === 229) return;
  if (ev.key === 'ArrowDown') { ev.preventDefault(); move(1); }
  else if (ev.key === 'ArrowUp') { ev.preventDefault(); move(-1); }
  else if (ev.key === 'Escape' && !box.hidden) { ev.preventDefault(); close(); }
});
$('search').addEventListener('submit', ev => {
  ev.preventDefault();
  const w = active >= 0 ? options[active].word : clean(input.value);
  if (w) go(w);
});

/* ---------- routing ---------- */

function current() {
  try { return decodeURIComponent(location.hash.slice(1)); } catch { return ''; }
}
function go(w) {
  close();
  input.blur();
  if (current() === w) show().catch(fail); else location.hash = url(w);
}
function setMode(m) {
  mode = m;
  for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.mode === m));
  input.placeholder = HINT[m];
  $('go').textContent = t('Cari', 'Search');
  tabs.children[0].textContent = t('Semua', 'All');
  if (current()) show().catch(fail);
}
tabs.addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) setMode(b.dataset.mode); });

const none = typed => el('article', {}, el('h1', { class: 'long' }, typed), el('p', { class: 'def' }, t('Tiada hasil. ', ''), el('span', { class: t('say', null), lang: 'en' }, 'No results.')),
  mode === 'all' ? el('p', { class: 'say' }, 'Gunakan ? untuk satu huruf atau * untuk beberapa huruf yang tidak pasti.') : el('p', {}, button(t('Cari dalam semua arah', 'Search in all directions'), () => setMode('all'))));

let seen = 0;
async function show() {
  const mine = ++seen, typed = current(), q = clean(typed), m = mode, langs = LANGS[m];
  close();
  page.lang = q ? t('ms', 'en') : 'ms'; // the home page stays in Malay
  if (!q) {
    page.innerHTML = HOME;
    input.value = '';
    document.title = TITLE;
    return;
  }
  input.value = typed;
  document.title = typed + ' · MyDict';
  const wait = setTimeout(() => { if (mine === seen) page.replaceChildren(el('p', { class: 'say' }, t('Memuatkan kamus …', 'Loading the dictionary …'))); }, 250);
  let list = [];
  try {
    await ready;
    if (isWild(q)) {
      list = [group(`${t('Hasil untuk', 'Results for')} “${q}”`, wildcard(q, langs), 60)].filter(Boolean);
    } else if (m === 'em') {
      list = (await fromEnglish(q)).list;
    } else {
      const ms = await malay(q, langs), en = m === 'all' ? await fromEnglish(q) : { list: [], hit: false };
      if (en.strong && ms.direct) {
        const at = el('div', { class: 'second' }, el('h2', {}, `Inggeris → Melayu: ${q}`), ...en.list);
        list = [tip(`“${q}” juga perkataan Inggeris. `, button('Pergi ke carian Inggeris', () => at.scrollIntoView())), ...ms.list, at, ...ms.more];
      } else if (en.strong) list = [...en.list, ...(ms.guessed ? [] : ms.list), ...ms.more]; // "making" is not a Malay word with affixes
      else if (en.hit && !ms.hit) list = [...en.list, ...ms.more];
      else list = [...ms.list, ...en.list, ...ms.more];
    }
  } finally { clearTimeout(wait); }
  if (mine !== seen) return;
  page.replaceChildren(...(list.length ? list : [none(typed)]));
  scrollTo(0, 0);
}

function fail(err) {
  console.error(err);
  page.replaceChildren(el('article', {}, el('p', { class: 'def' }, t('Kamus tidak dapat dimuatkan. Sila semak sambungan Internet.', 'The dictionary could not be loaded. Please check your Internet connection.')),
    button(t('Cuba lagi', 'Try again'), () => (lines ? show() : load().then(show)).catch(fail))));
}

addEventListener('hashchange', () => show().catch(fail));
document.addEventListener('keydown', ev => {
  if (ev.key === '/' && document.activeElement !== input) { ev.preventDefault(); input.focus(); input.select(); }
});

load();
show().catch(fail);

/* ---------- offline ---------- */

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(err => console.warn(err));
  offline().catch(err => console.warn(err));
}

async function offline() {
  const btn = $('offline');
  await ready;
  if (!window.caches) return;
  const name = 'mydict-data-' + meta.version;
  const files = ['words.txt', ...[['s', meta.starts], ['en', meta.estarts]].flatMap(([d, l]) => l.map((_, n) => `${d}/${n}.json`))]
    .map(f => new URL(`data/${f}?v=${meta.version}`, location.href).href);
  const have = async () => new Set((await (await caches.open(name)).keys()).map(r => r.url));
  const done = () => { btn.textContent = 'Tersedia di luar talian'; btn.disabled = true; };
  const label = `Simpan untuk luar talian (${meta.mb} MB)`;
  btn.textContent = label;
  btn.hidden = false;
  let got = await have();
  if (files.every(u => got.has(u))) return done();
  const save = async () => {
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      got = await have();
      const cache = await caches.open(name), todo = files.filter(f => !got.has(f));
      let left = todo.length;
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (todo.length) {
          await cache.add(todo.pop());
          left--;
          btn.textContent = `Menyimpan … ${Math.floor(100 * (1 - left / files.length))} %`;
        }
      }));
      navigator.storage?.persist?.();
      done();
    } catch (err) {
      console.warn(err);
      btn.disabled = false;
      btn.textContent = 'Penyimpanan terhenti. Ketik untuk sambung.';
    }
  };
  btn.addEventListener('click', save);
  addEventListener('appinstalled', save); // save automatically once installed as an app
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) save();
}

/* ---------- install ---------- */

let installer = null;
addEventListener('beforeinstallprompt', ev => {
  ev.preventDefault();
  installer = ev;
  $('install').hidden = false;
});
addEventListener('appinstalled', () => { $('install').hidden = true; });
$('install').addEventListener('click', () => {
  $('install').hidden = true; // the browser allows one prompt per event
  installer?.prompt();
  installer = null;
});
