/*
 * Wordnet Bahasa (Malaysian part) aligned with Princeton WordNet 3.0 → English glosses, English → Malay senses, synonyms.
 *   node tools/import/parse_wordnet_bahasa.mjs omw-zsm.xml omw-en.xml OUT-words.jsonl OUT-senses.jsonl
 *
 * The Malay words were mostly assigned through bilingual dictionaries, so a word carries stray senses. A sense is trusted more when
 * its English word is common in that sense and turns up in several synsets of the same Malay word; weak ones are dropped.
 *
 * OUT-words.jsonl   {k, pos, en:[[english, …], …], syn:[…], n:number of synsets}
 * OUT-senses.jsonl  [english, pos, definition, rank of the sense for this word (0 first), [malay, …]]
 */
import { lines, writer, uniq, count } from './lib.mjs';

const [zsm, eng, wordsOut, sensesOut] = process.argv.slice(2);
if (!sensesOut) { console.error('Usage: see the top of this file'); process.exit(1); }
const POS = { n: 'noun', v: 'verb', a: 'adj', s: 'adj', r: 'adv' };
const un = s => s.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/_/g, ' ').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').normalize('NFC').trim();
const id = s => s.replace(/^omw-\w+-/, '').replace(/-s$/, '-a');

const english = new Map(), def = new Map(), lex = new Map(); // synset → [[word, rank]]
let cur = '', set = '';
for await (const l of lines(eng)) {
  let m;
  if ((m = l.match(/<Lemma writtenForm="([^"]*)"/))) cur = un(m[1]);
  else if ((m = l.match(/<Sense [^>]*synset="([^"]*)"/))) { const s = id(m[1]), n = +(l.match(/ n="(\d+)"/)?.[1] || 1) - 1; (english.get(s) || english.set(s, []).get(s)).push([cur, n]); }
  else if ((m = l.match(/<Synset id="([^"]*)"/))) { set = id(m[1]); lex.set(set, l.match(/lexfile="([^"]*)"/)?.[1]); }
  else if ((m = l.match(/<Definition[^>]*>([^<]*)</)) && !def.has(set)) def.set(set, un(m[1]));
}
const senseCount = {}; // words with more senses are the more common ones: happy before euphoric
for (const l of english.values()) for (const [e] of l) senseCount[e] = (senseCount[e] || 0) + 1;
const common = e => Math.min(senseCount[e] || 0, 8) - (e.includes(' ') ? 2 : 0);
for (const l of english.values()) l.sort((a, b) => a[1] - b[1]);
const words = new Map(), members = new Map();
let w = null;
for await (const l of lines(zsm)) {
  let m;
  if ((m = l.match(/<Lemma writtenForm="([^"]*)" partOfSpeech="(\w)"/))) { const k = un(m[1]), p = POS[m[2]]; w = words.get(k + '\t' + p) || words.set(k + '\t' + p, { k, pos: p, ss: [] }).get(k + '\t' + p); }
  else if ((m = l.match(/<Sense [^>]*synset="([^"]*)"/)) && w) w.ss.push(id(m[1]));
}
const stat = {}, out = writer(wordsOut), scoreOf = new Map();
for (const x of words.values()) {
  const seen = {}; // English word → number of synsets of this Malay word that contain it
  for (const s of x.ss) for (const [e] of english.get(s) || []) seen[e] = (seen[e] || 0) + 1;
  x.scored = x.ss.map(s => [s, Math.max(0, ...(english.get(s) || []).map(([e, n]) => seen[e] / (1 + n)))]).filter(y => y[1] > 0).sort((a, b) => b[1] - a[1]);
  const top = x.scored[0]?.[1] || 0;
  x.keep = x.scored.filter(y => y[1] >= top * 0.3 && y[1] >= 0.2).slice(0, 6).map(y => y[0]);
  for (const s of x.keep) (members.get(s) || members.set(s, []).get(s)).push(x.k);
  for (const [s, v] of x.scored) scoreOf.set(x.k + '\t' + s, v / top / (1 + Math.log2(x.ss.length)));
}
for (const x of words.values()) {
  if (!x.keep.length) { count(stat, 'words without a usable sense'); continue; }
  // names that are written as in English add nothing
  const en = x.keep.map(s => english.get(s).filter(([e, n]) => n <= 4).sort((a, b) => common(b[0]) - b[1] - common(a[0]) + a[1]).map(e => e[0]).slice(0, 3)).filter(l => l.length);
  const person = x.keep.every(s => lex.get(s) === 'noun.person') && en.flat().every(e => /^\p{Lu}/u.test(e));
  if (!en.length || /^\p{Lu}/u.test(x.k) && (person || en.some(l => l.includes(x.k)))) { count(stat, 'names of people, names as in English'); continue; }
  const share = {};
  for (const s of x.keep) for (const y of members.get(s)) if (y !== x.k) share[y] = (share[y] || 0) + 1;
  const syn = x.ss.length > 6 ? [] : Object.entries(share).filter(([y, n]) => n > 1 || x.keep.length === 1 && members.get(x.keep[0]).length <= 4).sort((a, b) => b[1] - a[1]).map(y => y[0]).slice(0, 8);
  const seen = new Set(), rows = [];
  for (const l of en) { const f = l.filter(e => !seen.has(e)); f.forEach(e => seen.add(e)); if (f.length) rows.push(f); }
  out.put({ k: x.k, pos: x.pos, en: rows.slice(0, 4), syn, n: x.ss.length });
  count(stat, 'words'); if (syn.length) count(stat, 'with synonyms');
}
out.end();
const senses = writer(sensesOut);
for (const [s, l] of english) {
  const ms = uniq(members.get(s) || []);
  if (!ms.length || /^noun\.person$/.test(lex.get(s)) && l.every(e => /^\p{Lu}/u.test(e[0]))) continue;
  ms.sort((a, b) => scoreOf.get(b + '\t' + s) - scoreOf.get(a + '\t' + s));
  for (const [e, n] of l) if (n <= 4) { senses.put([e, POS[s.at(-1)], def.get(s) || '', n, ms.slice(0, 6)]); count(stat, 'English senses'); }
}
senses.end();
console.log(stat);
