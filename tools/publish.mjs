/*
 * Builds data/ (what the website reads) from dict/ (the master data). Correct dict/, then run:
 *
 *   node tools/publish.mjs                          checks dict/, builds data/, prints coverage
 *   node tools/publish.mjs --dict DIR --out DIR     other folders, for trial runs
 *   node tools/publish.mjs --without wn             leaves out a source (several with commas); EXCLUDE below does it for good
 *
 * Needs ../EnDict (its word list decides which English words from definitions become search keys).
 * Also writes js/norm.js from tools/norm.mjs, except with --out.
 *
 * ── dict/ ─────────────────────────────────────────────────────────────
 *   words/*.jsonl    one entry per line, in the file of its first letter (other.jsonl for digits):
 *     id     ms_ + headword; unique, never changes
 *     k      headword;  pos  codes from POS below, the main one first;  ipa
 *     root   kata dasar of an affixed word;  forms  its affixed forms, when it is itself a root;  comp  compounds and phrases
 *     alt    other spellings;  norm  extra search keys (rarely needed: the keys are worked out here)
 *     ms     Malay definitions [{def, pos, tag:[…], of, src}];  en  English glosses [{def, note, pos, tag, of, src}]
 *            pos only when the entry has several; of: the word this is another spelling or form of; note: which sense
 *     syn, ant    word lists;  ex  examples [{ms, en, s, src}], s = number of the Malay definition it belongs to, from 0
 *     pri    how common the word is, 0-99 (from its use in definitions and examples)
 *   en-ms/*.jsonl    {en, pos, gloss, ms:[[word, note], …], src, tag}
 *   removed.txt      ids of deleted entries, one per line, so that an import does not bring them back
 *
 * ── data/ (js/app.js reads it as described here) ──────────────────────
 * An entry is known by its line number in words.txt, from 0. Strings are ordered with cmp() (plain < and >).
 *   index.json   loaded first: version (hash; other files are fetched with ?v=version), words, mb, labels, src, coverage,
 *                starts (first line of each s/ file), estarts (first key of each en/ file). The file for x is the last one with start <= x
 *   words.txt    one line per entry, sorted by key(headword), the commoner first:
 *                headword ⇥ part of speech ⇥ pri ⇥ m, e or b (has Malay, English, both) ⇥ other spellings ⇥ affixed forms without an entry
 *                lists are separated with "|"; empty columns at the end are left out
 *   s/N.json     array of entries, as in dict/ without id, norm and pri
 *   en/N.json    { key: {w, g, t} }, key = enKey(English)
 *                w  [[English, pos, gloss, [word, …], source number (0 enwikt, 1 wn, 2 manual), tags], …]
 *                   word: line number, or [line, note], or [text, note] when there is no entry
 *                g  entries with a gloss that is exactly this word;  t  entries whose gloss contains it (at most 20); both without those in w
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { key, lower, enKey, cmp } from './norm.mjs';

const EXCLUDE = [];
const SRC = { mswikt: 'Wikikamus (Melayu)', enwikt: 'Wiktionary (English)', wn: 'Wordnet Bahasa', manual: 'MyDict' };
const POS = {
  noun: ['Kata nama', 'noun'], name: ['Kata nama khas', 'proper noun'], verb: ['Kata kerja', 'verb'], adj: ['Kata adjektif', 'adjective'], adv: ['Kata adverba', 'adverb'], pron: ['Kata ganti nama', 'pronoun'], det: ['Kata penentu', 'determiner'],
  num: ['Kata bilangan', 'numeral'], clf: ['Penjodoh bilangan', 'classifier'], prep: ['Kata sendi nama', 'preposition'], conj: ['Kata hubung', 'conjunction'], particle: ['Kata tugas', 'particle'], intj: ['Kata seru', 'interjection'], contr: ['Kependekan', 'contraction'], participle: ['Partisipel', 'participle'],
  phrase: ['Frasa', 'phrase'], abbrev: ['Singkatan', 'abbreviation'], prefix: ['Awalan', 'prefix'], suffix: ['Akhiran', 'suffix'], infix: ['Sisipan', 'infix'], affix: ['Imbuhan', 'affix'], root: ['Akar kata', 'root'], character: ['Huruf', 'letter'], symbol: ['Simbol', 'symbol'],
};
const ROOT = path.resolve(import.meta.dirname, '..'), SHARD_CHARS = 60_000;
const uniq = a => [...new Set(a)];
const fail = m => { console.error(m); process.exit(1); };

const opt = { '--without': '', '--dict': path.join(ROOT, 'dict'), '--out': path.join(ROOT, 'data') };
for (let i = 2; i < process.argv.length; i += 2) {
  if (!(process.argv[i] in opt) || !process.argv[i + 1]) fail('Usage: node tools/publish.mjs [--without SOURCE,…] [--dict DIR] [--out DIR]');
  opt[process.argv[i]] = process.argv[i + 1];
}
const DICT = path.resolve(opt['--dict']), OUT = path.resolve(opt['--out']);
const without = new Set([...EXCLUDE, ...opt['--without'].split(',').filter(Boolean)]);
for (const s of without) if (!(s in SRC)) fail(`No source called ${s}`);

function* rows(dir) {
  for (const f of fs.readdirSync(path.join(DICT, dir)).filter(f => f.endsWith('.jsonl')).sort()) {
    let n = 0;
    for (const l of fs.readFileSync(path.join(DICT, dir, f), 'utf8').split('\n')) { n++; if (!l) continue; const at = `${dir}/${f}:${n}`; let r; try { r = JSON.parse(l); } catch (e) { fail(`${at} is not valid JSON: ${e.message}`); } yield [r, at]; }
  }
}

/* ---------- read and check ---------- */

const FIELDS = new Set(['id', 'k', 'pos', 'ipa', 'root', 'forms', 'comp', 'alt', 'norm', 'ms', 'en', 'syn', 'ant', 'ex', 'pri']);
const JAWI = /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff\u4e00-\u9fff]/;
const words = [], ids = new Map();
let dropped = 0;
for (const [r, at] of rows('words')) {
  if (typeof r.id !== 'string' || !r.id || typeof r.k !== 'string' || !r.k) fail(`${at}: id or headword is missing`);
  if (r.k !== r.k.trim() || r.k !== r.k.normalize('NFC')) fail(`${at}: the headword has spaces around it or is not NFC`);
  for (const f in r) if (!FIELDS.has(f)) fail(`${at}: unknown field ${f}`);
  if (ids.has(r.id)) fail(`${at}: id "${r.id}" is already used at ${ids.get(r.id)}`);
  ids.set(r.id, at);
  for (const a of ['pos', 'forms', 'comp', 'alt', 'norm', 'ms', 'en', 'syn', 'ant', 'ex']) if (!Array.isArray(r[a] ??= [])) fail(`${at}: ${a} must be a list`);
  if (/[\t\n|]/.test([r.k, ...r.alt, ...r.norm, ...r.forms].join(''))) fail(`${at}: tab or | in a word`);
  if (JAWI.test(JSON.stringify(r))) fail(`${at}: Jawi or Chinese script`);
  for (const p of r.pos) if (!(p in POS)) fail(`${at}: unknown part of speech ${p}`);
  if (r.pri !== undefined && !(Number.isInteger(r.pri) && r.pri >= 0 && r.pri <= 99)) fail(`${at}: pri must be 0-99`);
  for (const a of ['ms', 'en']) for (const d of r[a]) {
    if (!d.def || !(d.src in SRC)) fail(`${at}: a definition in ${a} has no def or a wrong src`);
    if (d.tag && !Array.isArray(d.tag)) fail(`${at}: tag must be a list`);
    if (d.pos && !(d.pos in POS)) fail(`${at}: unknown part of speech ${d.pos}`);
  }
  for (const x of r.ex) { if (!x.ms || !(x.src in SRC)) fail(`${at}: an example has no ms or a wrong src`); if (x.s !== undefined && !r.ms[x.s]) fail(`${at}: an example belongs to definition ${x.s}, which does not exist`); }
  if (r.root === r.k) fail(`${at}: root is the word itself`);
  if (without.size) {
    const ok = d => !without.has(d.src), to = new Map(); let n = 0;
    r.ms.forEach((d, i) => { if (ok(d)) to.set(i, n++); });
    r.ms = r.ms.filter(ok); r.en = r.en.filter(ok); r.ex = r.ex.filter(ok);
    for (const x of r.ex) if (x.s !== undefined && (x.s = to.get(x.s)) === undefined) delete x.s;
  }
  if (!r.ms.length && !r.en.length) { if (!without.size) fail(`${at}: no definition at all`); dropped++; continue; }
  r.pri ??= 0;
  r.key = key(r.k); // empty for signs such as @; those come first and are found by their exact spelling
  words.push(r);
}
if (!words.length) fail('dict/words/ has no entries');
words.sort((a, b) => cmp(a.key, b.key) || b.pri - a.pri || cmp(a.k, b.k) || cmp(a.id, b.id));
const byK = new Map(), byKey = new Map();
words.forEach((r, i) => { if (!byK.has(r.k)) byK.set(r.k, i); if (!byKey.has(r.key)) byKey.set(r.key, i); });

/* ---------- write ---------- */

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const hash = crypto.createHash('sha256'), bytes = {};
function save(name, text) {
  const f = path.join(OUT, name);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
  hash.update(name).update(text);
  const part = name.split('/')[0];
  bytes[part] = (bytes[part] || 0) + Buffer.byteLength(text);
}
/** items: [start, JSON text] in order; returns the start of each file */
function shard(dir, items, open, close) {
  const starts = [];
  let buf = [], size = 0, first;
  const flush = () => { if (!buf.length) return; save(`${dir}/${starts.length}.json`, open + buf.join(',\n') + close); starts.push(first); buf = []; size = 0; };
  for (const [start, s] of items) {
    if (size && size + s.length > SHARD_CHARS) flush();
    if (!buf.length) first = start;
    buf.push(s); size += s.length;
  }
  flush();
  return starts;
}

const formSeen = new Set();
save('words.txt', words.map(r => {
  const seen = new Set([r.key]), more = [];
  for (const x of [...r.alt, ...r.norm]) { const k = key(x); if (k && !seen.has(k) && !byKey.has(k)) { seen.add(k); more.push(x); } }
  const forms = r.forms.filter(f => key(f) && !byKey.has(key(f)) && !seen.has(key(f)));
  forms.forEach(f => formSeen.add(f));
  return [r.k, r.pos[0] || '', r.pri, r.ms.length ? (r.en.length ? 'b' : 'm') : 'e', more.join('|'), forms.join('|')].join('\t').trimEnd();
}).join('\n'));
const starts = shard('s', words.map((r, i) => {
  const { id, norm, pri, key: _, ...e } = r;
  for (const k in e) if (Array.isArray(e[k]) && !e[k].length) delete e[k];
  return [i, JSON.stringify(e)];
}), '[', ']');

// English → Malay
const enSense = new Map(), used = new Map(), reached = new Set();
let groups = 0, targets = 0, unlinked = 0;
for (const [r, at] of rows('en-ms')) {
  if (!r.en || !Array.isArray(r.ms) || !r.ms.length || r.ms.some(x => !Array.isArray(x) || !x[0])) fail(`${at}: English word or translations missing`);
  if (!(r.src in SRC)) fail(`${at}: wrong src`);
  if (r.pos && !(r.pos in POS)) fail(`${at}: unknown part of speech ${r.pos}`);
  if (JAWI.test(JSON.stringify(r))) fail(`${at}: Jawi or Chinese script`);
  if (without.has(r.src)) continue;
  const k = enKey(r.en);
  if (!k) continue;
  groups++;
  const u = used.get(k) || used.set(k, new Set()).get(k);
  const ms = r.ms.map(([w, note]) => {
    targets++;
    const i = byK.get(w) ?? byKey.get(key(w));
    if (i === undefined) { unlinked++; return note ? [w, note] : [w, '']; }
    u.add(i); reached.add(i);
    return note ? [i, note] : i;
  });
  const row = [r.en, r.pos || '', r.gloss || '', ms, { enwikt: 0, wn: 1 }[r.src] ?? 2];
  if (r.tag?.length) row.push(r.tag);
  (enSense.get(k) || enSense.set(k, []).get(k)).push(row);
}
const STOP = new Set("a an the to of in on at by for from with and or as is be it its that this which one's one oneself someone something sb sth etc e.g i.e esp not no into up out off over his her their your my who whose whom was were are been has have had used very any all some more most other such than when where person people type kind form forms alternative synonym abbreviation initialism obsolete spelling".split(' '));
const ENDICT = path.resolve(ROOT, '../EnDict/data/words.txt');
if (!fs.existsSync(ENDICT)) fail(`Needs ${ENDICT}`);
const enSet = new Set(fs.readFileSync(ENDICT, 'utf8').split('\n').map(l => enKey(l.replace(/\d$/, ''))));
// keys taken out of glosses must be words of EnDict, so that scraps of a sentence do not become keys
const inEn = k => enSense.has(k) || enSet.has(k) || enSet.has(k.replace(/-/g, ' ')) || enSet.has(k.replace(/-/g, ''));
const splitGloss = d => d.def.replace(/\([^()]*\)/g, ' ').split(/[;,:]/).map(x => enKey(x.replace(/ (?:sth|sb)\.?(?=\s|$)/g, ''))).filter(x => x && /[a-z]/.test(x));
const put = (map, k, i, score) => { let m = map.get(k); if (!m) map.set(k, m = new Map()); if (!(m.get(i) >= score)) m.set(i, score); };
const enGloss = new Map(), enToken = new Map();
words.forEach((r, i) => r.en.forEach((d, s) => { if (!d.of) splitGloss(d).forEach((k, j) => {
  const parts = k.split(/[^\p{L}\p{N}'-]+/u).filter(Boolean), score = r.pri - Math.min(s, 6) * 4 - Math.min(j, 4) * 2 - (d.src === 'wn' ? 15 : 0);
  if (parts.length <= 5 && inEn(k)) put(enGloss, k, i, score);
  if (parts.length > 1 && parts.length <= 6) for (const t of new Set(parts)) if (t.length > 2 && !STOP.has(t) && inEn(t)) put(enToken, t, i, score - parts.length * 3);
}); }));
const best = (m, not, max) => [...m].filter(x => !not.has(x[0])).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, max).map(x => x[0]);
const none = new Set();
const estarts = shard('en', uniq([...enSense.keys(), ...enGloss.keys(), ...enToken.keys()]).sort(cmp).map(k => {
  const e = {}, w = enSense.get(k), u = used.get(k) || none, g = enGloss.get(k), t = enToken.get(k);
  if (w) e.w = w.sort((a, b) => a[4] - b[4] || (a[0].toLowerCase() !== a[0]) - (b[0].toLowerCase() !== b[0])); // stable: Wiktionary first, then names after words
  if (g) { const l = best(g, u, 40); if (l.length) e.g = l; }
  if (t) { const l = best(t, new Set([...u, ...(g ? g.keys() : [])]), 20); if (l.length && (w || g || l.length > 1 || k.length > 3)) e.t = l; }
  return Object.keys(e).length ? [k, JSON.stringify(k) + ':' + JSON.stringify(e)] : null;
}).filter(Boolean), '{', '}');

/* ---------- coverage ---------- */

const n = f => words.filter(f).length;
const affixed = r => r.root;
const c = {
  words: words.length, ms: n(r => r.ms.length), en: n(r => r.en.length), both: n(r => r.ms.length && r.en.length), wnOnly: n(r => !r.ms.length && r.en.every(d => d.src === 'wn')),
  root: n(affixed), rootLinked: n(r => r.root && byK.has(r.root)), roots: n(r => r.forms.length), forms: words.reduce((a, r) => a + r.forms.length, 0), formsOnly: formSeen.size,
  ipa: n(r => r.ipa), ex: n(r => r.ex.length), exEn: n(r => r.ex.some(x => x.en)), syn: n(r => r.syn.length), ant: n(r => r.ant.length), comp: n(r => r.comp.length),
  enMs: { terms: enSense.size, senses: groups, targets, unlinked, words: reached.size, glossOnly: [...enGloss.keys()].filter(k => !enSense.has(k)).length },
};
const version = hash.digest('hex').slice(0, 10), total = Object.values(bytes).reduce((a, b) => a + b);
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version, words: words.length, mb: Math.round(total / 1e6), bytes, labels: { pos: POS }, src: SRC, coverage: c, starts, estarts }));
if (OUT === path.join(ROOT, 'data')) fs.writeFileSync(path.join(ROOT, 'js/norm.js'), fs.readFileSync(path.join(ROOT, 'tools/norm.mjs'), 'utf8').replace(/^export /gm, '').replace(/^ \* js\/norm\.js is the same.*\n/m, ' * Written by tools/publish.mjs from tools/norm.mjs; do not edit this copy.\n'));

const pct = (x, of = c.words) => `${x} (${(x / of * 100).toFixed(1)}%)`;
console.log(`Version ${version}, ${(total / 1e6).toFixed(1)} MB; files: ${starts.length} for entries, ${estarts.length} for English
Entries        ${c.words}${without.size ? `, without ${[...without].join(', ')} (${dropped} entries less)` : ''}
MS-MS          ${pct(c.ms)}
MS-EN          ${pct(c.en)}, of them ${c.wnOnly} only from Wordnet Bahasa
both           ${pct(c.both)}
EN-MS          ${c.enMs.terms} English terms, ${c.enMs.senses} senses, ${c.enMs.targets} translations (${pct(c.enMs.unlinked, c.enMs.targets)} without an entry), ${c.enMs.words} Malay entries reached; ${c.enMs.glossOnly} more terms from glosses
Roots          ${pct(c.root)} of the entries have a root, ${pct(c.rootLinked, c.root)} of the roots are entries; ${c.roots} roots list ${c.forms} affixed forms, ${c.formsOnly} of them without an entry of their own
IPA ${pct(c.ipa)}; examples ${pct(c.ex)}, ${c.exEn} with English; synonyms ${pct(c.syn)}; antonyms ${pct(c.ant)}; compounds ${pct(c.comp)}
Bytes`, bytes);
