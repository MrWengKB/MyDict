/*
 * Merges the parsed sources into master data.
 *   node tools/import/merge_dict.mjs PARSED OUT [--only b]    builds OUT/words, OUT/en-ms from the parsed files; never touches dict/
 *   node tools/import/merge_dict.mjs --apply OUT [DICT]       adds OUT to dict/ (or DICT)
 *
 * --apply only adds entries that dict/ lacks, and fills fields that are empty in an existing entry; nothing is overwritten.
 * Entries listed in dict/removed.txt (one id per line) are not brought back.
 *
 * PARSED holds mswikt.jsonl, enwikt.jsonl, en-ms.jsonl, wn-words.jsonl, wn-senses.jsonl.
 * Order of trust: Malay Wiktionary for Malay, English Wiktionary for English, Wordnet Bahasa only where both have nothing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fold, key, enKey, cmp } from '../norm.mjs';
import { uniq, count, tidy } from './lib.mjs';
const { candidates } = createRequire(import.meta.url)('../../js/deinflect.js');

const ROOT = path.resolve(import.meta.dirname, '../..');
const readJ = f => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
const letter = k => { const c = key(k)[0]; return /[a-z]/.test(c || '') ? c : 'other'; };
function writeShards(dir, rows, by, order) {
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const m = new Map(); for (const r of rows) { const l = letter(by(r)); (m.get(l) || m.set(l, []).get(l)).push(r); }
  for (const [l, a] of m) fs.writeFileSync(path.join(dir, l + '.jsonl'), a.sort(order).map(r => JSON.stringify(r)).join('\n') + '\n');
}
const readShards = dir => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')).sort().flatMap(f => readJ(path.join(dir, f))) : []);
const wordOrder = (a, b) => cmp(key(a.k), key(b.k)) || cmp(a.k, b.k);
const senseId = r => [r.en, r.pos || '', r.gloss || ''].join('\t');
const senseOrder = (a, b) => cmp(enKey(a.en), enKey(b.en)) || cmp(a.en, b.en);

const argv = process.argv.slice(2);
if (argv[0] === '--apply') {
  const [, from, to = path.join(ROOT, 'dict')] = argv;
  const removed = new Set(fs.existsSync(path.join(to, 'removed.txt')) ? fs.readFileSync(path.join(to, 'removed.txt'), 'utf8').split('\n').map(s => s.trim()).filter(Boolean) : []);
  const have = readShards(path.join(to, 'words')), byId = new Map(have.map(r => [r.id, r])), stat = {};
  for (const r of readShards(path.join(from, 'words'))) {
    if (removed.has(r.id)) { count(stat, 'skipped: removed by hand'); continue; }
    const old = byId.get(r.id);
    if (!old) { have.push(r); count(stat, 'entries added'); continue; }
    for (const f in r) if (old[f] === undefined || Array.isArray(old[f]) && !old[f].length) {
      if (f === 'ex' && old.ms?.length) r.ex = r.ex.map(({ s, ...x }) => x); // sense numbers belong to the other list
      old[f] = r[f]; count(stat, 'fields filled');
    }
  }
  const senses = readShards(path.join(to, 'en-ms')), known = new Set(senses.map(senseId));
  for (const r of readShards(path.join(from, 'en-ms'))) if (!known.has(senseId(r)) && !removed.has('en:' + senseId(r))) { senses.push(r); count(stat, 'English senses added'); }
  writeShards(path.join(to, 'words'), have, r => r.k, wordOrder);
  writeShards(path.join(to, 'en-ms'), senses, r => enKey(r.en), senseOrder);
  console.log(stat);
  process.exit(0);
}

const [dir, out] = argv, only = argv[2] === '--only' ? argv[3] : '';
if (!out) { console.error('Usage: see the top of this file'); process.exit(1); }
const src = f => readJ(path.join(dir, f + '.jsonl')), stat = {};
const mswikt = src('mswikt'), enwikt = src('enwikt'), enms = src('en-ms'), wnWords = src('wn-words'), wnSenses = src('wn-senses');

const E = new Map();
const entry = k => E.get(k) || E.set(k, { k, pos: [], ms: [], en: [], syn: [], ant: [], ex: [], alt: [], forms: new Map(), comp: new Map(), wikt: 0 }).get(k);
const addPos = (e, p) => { if (p && !e.pos.includes(p)) e.pos.push(p); };
const same = s => fold(s).replace(/[^a-z0-9]+/g, '');
const put = (list, d) => { if (!list.some(x => same(x.def) === same(d.def))) list.push(tidy(d)); };

/* ---------- the two Wiktionaries ---------- */

const declared = new Map(); // word → [root, how sure]
const root = (w, r, sure) => { if (r && r !== w && !(declared.get(w)?.[1] >= sure)) declared.set(w, [r, sure]); };
for (const r of mswikt) {
  const e = entry(r.k); e.wikt = 1; addPos(e, r.pos);
  e.ipa ||= r.ipa;
  const at = [];
  (r.ms || []).forEach((d, i) => { put(e.ms, { ...d, pos: r.pos, src: 'mswikt' }); at[i] = e.ms.findIndex(x => same(x.def) === same(d.def)); });
  for (const x of r.ex || []) if (!e.ex.some(y => same(y.ms) === same(x.ms))) e.ex.push({ ms: x.ms, src: 'mswikt', s: at[x.s] });
  e.syn.push(...(r.syn || [])); if ((r.ant || []).length <= 6) e.ant.push(...(r.ant || [])); // long antonym lists there are thesaurus pages put in the wrong place
  root(r.k, r.root, 2);
}
const proper = new Set(enms.map(r => r[0]).filter(w => /^[A-Z][a-z]+$/.test(w)));
for (const r of enwikt) {
  const e = entry(r.k); e.wikt = 1; addPos(e, r.pos);
  e.ipa ||= r.ipa;
  for (const d of r.en || []) if (/^(?:adj|adv|verb|conj|prep)$/.test(r.pos) && /^[A-Z][a-z]/.test(d.def) && !proper.has(d.def.match(/^\w+/)[0])) d.def = d.def[0].toLowerCase() + d.def.slice(1);
  for (const d of r.en || []) put(e.en, { ...d, pos: r.pos, src: 'enwikt' });
  for (const x of r.ex || []) if (!e.ex.some(y => same(y.ms) === same(x.ms))) e.ex.push({ ...x, src: 'enwikt' });
  e.syn.push(...(r.syn || [])); e.ant.push(...(r.ant || [])); e.alt.push(...(r.alt || []));
  root(r.k, r.root, 3);
}
for (const r of mswikt) for (const [en, sense] of r.en || []) { const e = entry(r.k); if (!e.en.length || e.en.every(x => x.src === 'mswikt')) put(e.en, { def: (r.pos === 'verb' && !/^to /.test(en) ? 'to ' : '') + en, note: sense, src: 'mswikt' }); }

// Derived words and compounds, with their definitions. They get entries of their own when something is known about them
const TAIL = /^(?:a?nda|nya|wan|man|wati|iah|i?wi|isme|is|isasi|si)$/, FRONT = /^(?:pra|pasca|eka|dwi|tri|maha|juru|tata|anti|swa|pro|sub|supra|nyah?|ko)-?$/;
const shape = (w, r) => (w.includes('-') || w.startsWith(r) && TAIL.test(w.slice(r.length)) || w.endsWith(r) && FRONT.test(w.slice(0, -r.length)) || candidates(w).some(c => c.base === fold(r)));
const guess = (w, g) => (/^to /.test(g || '') || /^(?:me|ber|di|ter)[a-z]{4}|[a-z]{3}kan$/.test(w) && !/an$/.test(w.replace(/kan$/, '')) ? 'verb' : /^(?:pe[a-z]{3,}|ke[a-z]{3,}an)$|[a-z]{3}an$/.test(w) ? 'noun' : '');
for (const [list, lang] of [[mswikt, 'ms'], [enwikt, 'en']]) for (const r of list) for (const [field, to] of [['der', 'forms'], ['comp', 'comp']]) for (const [names, d] of r[field] || []) for (const w of names.split(/ \/ /)) {
  if (w.length > 50 || /^[^\p{L}]/u.test(w)) continue;
  const lone = to === 'forms' && !shape(w, r.k); // other related words listed there
  if (lone && !/^\p{Ll}+$/u.test(w)) continue;
  entry(r.k)[to].set(w, 1);
  if (to === 'forms' && !lone) root(w, r.k, 1);
  if (!d?.length) continue;
  const e = entry(w); e.wikt = 1;
  if (lang === 'ms' && !e.ms.some(x => x.main)) for (const x of d) put(e.ms, { ...x, src: 'mswikt' });
  if (lang === 'en' && !e.en.length) put(e.en, { def: d, src: 'enwikt' });
  if (!e.pos.length) addPos(e, guess(w, lang === 'en' ? d : ''));
}

/* ---------- English → Malay ---------- */

const senses = [], covered = new Set(), back = new Map(); // back: Malay word → [[english, hint, pos]]
for (const [en, pos, gloss, list] of enms) {
  const ms = list.filter(([w]) => key(w));
  if (!ms.length || en.length > 60) continue;
  const old = senses.find && senses.at(-1);
  if (old && senseId(old) === senseId({ en, pos, gloss })) { for (const m of ms) if (!old.ms.some(x => x[0] === m[0])) old.ms.push(m); }
  else senses.push(tidy({ en, pos, gloss, ms, src: 'enwikt' }));
  covered.add(enKey(en) + '\t' + pos).add(enKey(en) + '\t');
  for (const [w] of ms) (back.get(w) || back.set(w, []).get(w)).push([en, gloss, pos]);
}
// a definition says nothing if its only words are the English word itself
for (const [w, l] of back) {
  const e = entry(w); e.tr = l.length;
  if (e.en.length) continue;
  const seen = new Set();
  for (const [en, hint, pos] of l) {
    if (seen.has(en) || e.en.length >= 6) continue; seen.add(en);
    put(e.en, { def: (pos === 'verb' ? 'to ' : '') + en, note: hint && hint.length <= 70 && enKey(hint) !== enKey(en) ? hint : '', pos, src: 'enwikt' });
    if (!e.wikt || !e.pos.length) addPos(e, pos);
  }
  count(stat, 'English glosses taken from translation tables');
}
const wnTerm = new Map();
for (const [en, pos, def, rank, ms] of wnSenses) {
  if (rank > 3 || covered.has(enKey(en) + '\t' + pos)) continue;
  const id = en + '\t' + pos; (wnTerm.get(id) || wnTerm.set(id, []).get(id)).push([rank, def, ms]);
}
for (const [id, l] of wnTerm) {
  const [en, pos] = id.split('\t');
  for (const [, def, ms] of l.sort((a, b) => a[0] - b[0]).slice(0, 4)) { let g = def.split(';')[0]; if (g.length > 110) g = g.slice(0, 110).replace(/\s\S*$/, '') + ' …'; senses.push({ en, pos, gloss: g, ms: ms.map(w => [w]), src: 'wn' }); }
}

/* ---------- Wordnet Bahasa, where the rest has nothing ---------- */

const wnOf = new Map();
for (const r of wnWords) (wnOf.get(r.k) || wnOf.set(r.k, []).get(r.k)).push(r);
for (const [k, l] of wnOf) {
  const old = E.get(k);
  l.sort((a, b) => b.n - a.n);
  if (old?.en.length) { if (!old.syn.length) old.syn.push(...l.filter(r => !old.pos.length || old.pos.includes(r.pos)).flatMap(r => r.syn)); old.n = l[0].n; continue; }
  if (k.split(' ').length > 4 || /[\d()/]/.test(k)) continue;
  // English words left untranslated in the source
  if (!old && l.every(r => r.en.flat().some(x => enKey(x) === enKey(k)) && (k.includes(' ') || !/^[a-z]+(?:a|i|o|u|in|ik|el|er|um|on|an|at|or|is|us|ma|il|it|al|ar|ir|ol|en|em)$/.test(k)))) { count(stat, 'left out: untranslated in Wordnet Bahasa'); continue; }
  const e = entry(k); e.n = l[0].n;
  for (const r of l.slice(0, 3)) { if (!e.pos.length || !e.wikt) addPos(e, r.pos); for (const x of r.en.slice(0, l.length > 1 ? 2 : 4)) put(e.en, { def: (r.pos === 'verb' ? 'to ' : '') + x.join(', '), pos: r.pos, src: 'wn' }); if (!e.syn.length) e.syn.push(...r.syn); }
  count(stat, 'English glosses from Wordnet Bahasa');
}

/* ---------- roots ---------- */

for (const [k, e] of E) if (!e.ms.length && !e.en.length && !e.forms.size && !e.comp.size) E.delete(k);
const solid = k => { const e = E.get(k); return e && (e.ms.length || e.en.length); };
// Rules alone find too much (menteri is not me- + teri), so they need a word that is already known well and an affix that fits the part of speech
const VERB = /^(?:me|mem|men|meny|meng|menge|di|ber|ter|per)-$/, common = k => { const e = E.get(k); return e?.wikt && e.en.length && !e.en.every(d => d.src === 'wn'); };
function infer(k, e) {
  if (k.includes(' ') || k !== k.toLowerCase() || k.length < 6 && !k.includes('-')) return '';
  const p = e.pos[0];
  const ok = candidates(k).filter(c => {
    if (c.base.length < 4 || c.cost > 2 || !common(c.base) || c.steps.some(s => /^-(?:lah|kah|tah|pun|ku|mu)$|^(?:ku|kau)-$/.test(s))) return false;
    if (/^(?:name|prefix|suffix|character|symbol|num)$/.test(E.get(c.base).pos[0]) && c.base !== 'satu') return false;
    if (c.steps.includes('ganda')) return true;
    const pre = c.steps.filter(s => s.endsWith('-')), suf = c.steps.filter(s => s.startsWith('-'));
    if (pre.length && VERB.test(pre[0]) && (p === 'verb' || p === 'adj' && /^(?:ber|ter|me)/.test(pre[0]))) return true;
    if (p === 'verb' && !pre.length && suf[0] === '-kan') return true;
    if (p === 'noun' && suf.includes('-an') && (pre.length || c.base.length >= 4)) return true;
    return p === 'noun' && /^pe(?:m|n|ny|ng|nge)-$/.test(pre[0] || '') && !suf.length;
  });
  // pelawaan: pelawa + -an, not pe- + lawa + -an. When a longer word fits as cheaply, that one is the root or none is
  const best = ok[0] && candidates(k).filter(c => c.cost <= ok[0].cost && solid(c.base))[0];
  return best && best.base !== ok[0].base && best.cost === ok[0].cost ? '' : ok[0]?.base || '';
}
// Corrections by hand: the rules or the sources give a wrong root or none. '' = not an affixed word
const FIX = { terapi: '', pelawaan: 'pelawa', berikan: 'beri', memberikan: 'beri', diberikan: 'beri', mengetahui: 'tahu', diketahui: 'tahu', ketahui: 'tahu', penghiburan: 'hibur', penganan: '', memalu: 'palu', rumikan: 'Rumi', merumikan: 'Rumi', perumian: 'Rumi', menyekutukan: 'sekutu', bersekutu: 'sekutu', persekutuan: 'sekutu', kemajuan: 'maju',
  ...Object.fromEntries('terbang padu maju merana percuma pepatah sekutu peluang berakan sekala pesawat kemudi semarak beringin sejati mogok baku yang mentua se- ku- să- dwi- Rumi'.split(' ').map(x => [x, ''])),
  ...Object.fromEntries('mematikan mati|mengelak elak|mengelakkan elak|mengemas kemas|menyekutukan sekutu|pengamiran kamir|pemalaman palam|berbunga bunga|bercorak corak|bergayutan gayut|berhibur hibur|berkitar kitar|berlagak lagak|bersifat sifat|bersikap sikap|bertakung takung|bertanding tanding|dikehendaki hendak|dipakai pakai|disesuaikan sesuai|kegemaran gemar|kelesuan lesu|kesimpulan simpul|melafazkan lafaz|melampaui lampau|memancarkan pancar|mematuhi patuh|membangkitkan bangkit|memerangkap perangkap|memproses proses|memuji puji|memujuk pujuk|memulihkan pulih|menakjubkan takjub|mencatat catat|mencela cela|mencemarkan cemar|mencetuskan cetus|mengadakan ada|mengamalkan amal|mengendalikan kendali|mengerikan ngeri|mengetuk ketuk|menggandakan ganda|mengiktiraf iktiraf|mengukir ukir|meniru tiru|menstabilkan stabil|menuntut tuntut|menuturkan tutur|menyelidiki selidik|merancang rancang|merangsang rangsang|meratap ratap|merendah-rendahkan rendah|pedagang dagang|peleburan lebur|pelukis lukis|pembayaran bayar|pengembaraan embara|pengendalian kendali|penggantian ganti|penghuni huni|penghuraian hurai|penyebaran sebar|penyelidikan selidik|penyesuaian sesuai|penyiaran siar|perancangan rancang|percakapan cakap|perindustrian industri|perjamuan jamu|perselisihan selisih|persiaran siar|pertalian tali|perundangan undang|pesawah sawah|petanda tanda'.split('|').map(x => x.split(' '))) };
const rootOf = new Map();
for (const [k, e] of E) {
  const d = declared.get(k);
  if (d && (solid(d[0]) || E.has(d[0])) && !/\s/.test(k)) { rootOf.set(k, d[0]); count(stat, 'roots given by the sources'); }
  else { const r = infer(k, e); if (r) { rootOf.set(k, r); count(stat, 'roots found by rule'); if (process.env.SHOW) console.log(k, r); } }
}
for (const [k, [r]] of declared) if (!E.has(k) && E.has(r)) rootOf.set(k, r);
const affixOf = (w, r) => candidates(w).some(c => c.base === fold(r));
for (const [k, r] of rootOf) if (affixOf(r, k)) rootOf.delete(k); // lompat is not made from melompat
for (const [k, r] of Object.entries(FIX)) if (!r) rootOf.delete(k); else if (E.has(r)) rootOf.set(k, r);
/** pembelajaran → belajar → ajar. Goes on only from an affixed word: putus is not made from utus */
const base = k => {
  const seen = new Set([k]);
  let r = rootOf.get(k);
  if (!affixOf(k, r) && !k.includes('-')) return r;
  for (;;) {
    const n = rootOf.get(r);
    if (!n || seen.has(n) || !affixOf(r, n) || E.get(r)?.pos[0] === 'noun' && !/an$|^pe/.test(r)) return r;
    seen.add(n); r = n;
  }
};
const finalRoot = new Map([...rootOf.keys()].map(k => [k, FIX[k] || base(k)]));
for (const [k, r] of finalRoot) if (r && E.has(r) && !k.includes(' ')) E.get(r).forms.set(k, 1);

/* ---------- how common a word is: how often the definitions and examples use it ---------- */

const uses = {};
const tally = (s, n = 1) => { for (const w of fold(s).match(/[a-z]+(?:-[a-z]+)*/g) || []) uses[w] = (uses[w] || 0) + n; };
for (const r of mswikt) { for (const d of r.ms || []) tally(d.def); for (const x of r.ex || []) tally(x.ms, 2); }
for (const r of enwikt) for (const x of r.ex || []) tally(x.ms, 3);
const formUse = r => { let n = 0; for (const f of r.forms.keys()) n += uses[fold(f)] || 0; return n; };
for (const e of E.values()) {
  const n = (uses[fold(e.k)] || 0) + formUse(e) * 0.3;
  let p = Math.log2(1 + n) * 6 + Math.min(e.tr || 0, 12) * 1.5 + Math.min(e.n || 0, 20) * 0.5 + (e.ms.length ? 6 : 0) + (e.en.some(d => d.src === 'enwikt') ? 6 : 0);
  if (e.k !== e.k.toLowerCase()) p *= 0.7;
  if ([...e.ms, ...e.en].every(d => d.of || (d.tag || []).some(t => /usang|arkaik|obsolete|archaic|pre-1972|ejaan|dialek|Siak|Pekanbaru|Rokan|Deli|Riau|Kampar/i.test(t)))) p *= 0.3;
  e.pri = Math.max(0, Math.min(99, Math.round(p)));
}

// "obsolete spelling of kampung": the word pointed to becomes a link
for (const e of E.values()) for (const d of e.en) {
  const m = !d.of && d.def.match(/^(?:[\w-]+ ){0,3}(?:spelling|form|abbreviation|clipping|contraction|synonym|initialism|acronym|reduplication|misspelling|plural) of ([^,;:(]+?)(?: \(.*\))?\.?$/);
  if (m && E.has(m[1]) && m[1] !== e.k) d.of = m[1];
}

/* ---------- output ---------- */

const rank = w => E.get(w)?.pri ?? -1, rows = [];
for (const e of E.values()) {
  if (!e.ms.length && !e.en.length) continue;
  const { k } = e, r = finalRoot.get(k), one = e.pos.length < 2;
  // the entry's own definitions first, then forms of other words
  const clean = l => l.slice(0, 24).map(({ pos, ...d }) => tidy(one || !pos ? d : { ...d, pos }));
  const word = w => w !== k && fold(w) !== fold(k);
  const forms = uniq([...e.forms.keys()]).filter(word).sort((a, b) => rank(b) - rank(a) || cmp(a, b)), comp = uniq([...e.comp.keys()]).filter(word).sort((a, b) => rank(b) - rank(a) || cmp(a, b));
  rows.push(tidy({
    id: 'ms_' + k.replace(/ /g, '_'), k, pos: e.pos, ipa: e.ipa, root: r && E.has(r) ? r : '', forms: forms.slice(0, 60), comp: comp.slice(0, 80), alt: uniq(e.alt).filter(w => w !== k).slice(0, 8),
    ms: clean(e.ms), en: clean(e.en), syn: uniq(e.syn).filter(word).slice(0, 15), ant: uniq(e.ant).filter(w => word(w) && !e.syn.includes(w)).slice(0, 6), ex: e.ex.slice(0, 10).map(x => tidy({ ...x })), pri: e.pri,
  }));
}
const pick = only ? rows.filter(r => letter(r.k) === only) : rows, pickEn = only ? senses.filter(r => letter(enKey(r.en)) === only) : senses;
// two entries never share an id
const ids = new Set(); for (const r of pick) { while (ids.has(r.id)) r.id += '_'; ids.add(r.id); }
writeShards(path.join(out, 'words'), pick, r => r.k, wordOrder);
writeShards(path.join(out, 'en-ms'), pickEn, r => enKey(r.en), senseOrder);
console.log(stat, { entries: pick.length, malay: pick.filter(r => r.ms).length, english: pick.filter(r => r.en).length, both: pick.filter(r => r.ms && r.en).length, wordnetOnly: pick.filter(r => !r.ms && r.en.every(d => d.src === 'wn')).length, root: pick.filter(r => r.root).length, withForms: pick.filter(r => r.forms).length, senses: pickEn.length });
