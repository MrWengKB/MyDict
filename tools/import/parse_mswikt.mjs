/*
 * Malay Wiktionary → Malay definitions, examples, synonyms and derived words.
 *   node tools/import/parse_mswikt.mjs raw-wiktextract-data.jsonl.gz mswiktionary-….xml.bz2 OUT.jsonl
 * Definitions come from kaikki.org's extraction; the derived words with their own definitions, and the root of an affixed word,
 * are read from the wikitext because the extraction leaves them out. So are the 686 words whose Malay part sits on a page of its own
 * (Wikikamus:ms/buku), which the extraction misses altogether. Jawi is skipped everywhere.
 *
 * Output: {k, pos, ipa, root, ms:[{def, tag, of}], ex:[{ms, s}], syn, ant, en:[[english, sense]], der:[[word, [definition, …]]], comp:[…]}
 */
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { fold } from '../norm.mjs';
import { lines, writer, uniq, count, tidy } from './lib.mjs';

const [src, xml, dest] = process.argv.slice(2);
if (!dest) { console.error('Usage: see the top of this file'); process.exit(1); }

const POS = { noun: 'noun', verb: 'verb', adj: 'adj', name: 'name', adv: 'adv', prefix: 'prefix', suffix: 'suffix', num: 'num', pron: 'pron', phrase: 'phrase', proverb: 'phrase', intj: 'intj', conj: 'conj', classifier: 'clf', clf: 'clf', symbol: 'symbol', abbrev: 'abbrev', prep: 'prep', particle: 'particle', infix: 'infix', character: 'character' };
const TITLE = { 'kata sendi nama': 'prep', 'kata tugas': 'particle', 'kata tanya': 'pron' };
// kaikki turns the labels into English; back to Malay. Labels missing here are left out
const TAG = {
  figuratively: 'kiasan', slang: 'slanga', impolite: 'kasar', transitive: 'transitif', informal: 'tidak formal', archaic: 'arkaik', obsolete: 'usang', polite: 'sopan', neologism: 'neologisme', offensive: 'menyinggung', humorous: 'jenaka', euphemistic: 'eufemisme', literally: 'harfiah', metonymically: 'metonimi', Malaysia: 'Malaysia', ironic: 'ironi',
  Islam: 'Islam', physics: 'fizik', chemistry: 'kimia', anatomy: 'anatomi', mathematics: 'matematik', biology: 'biologi', medicine: 'perubatan', linguistics: 'linguistik', literature: 'sastera', 'organic-chemistry': 'kimia organik', politics: 'politik', law: 'undang-undang', sports: 'sukan', engineering: 'kejuruteraan', computing: 'pengkomputeran', geometry: 'geometri', religion: 'agama', Christianity: 'Kristian', grammar: 'tatabahasa', education: 'pendidikan', geology: 'geologi', music: 'muzik', biochemistry: 'biokimia', 'musical-instrument': 'alat muzik', botany: 'botani', astronomy: 'astronomi', military: 'ketenteraan', geography: 'geografi', economy: 'ekonomi', ecology: 'ekologi', philosophy: 'falsafah', electricity: 'elektrik', agriculture: 'pertanian', immunology: 'imunologi', finance: 'kewangan', sciences: 'sains', electronic: 'elektronik', soccer: 'bola sepak', algebra: 'algebra', automotive: 'automotif', meteorology: 'meteorologi', chess: 'catur', pathology: 'patologi', taxonomy: 'taksonomi', carpentry: 'pertukangan kayu', phonetics: 'fonetik', 'social-media': 'media sosial', 'computer-sciences': 'sains komputer', statistics: 'statistik', photography: 'fotografi', mythology: 'mitologi', transport: 'pengangkutan', Sufism: 'tasawuf', commerce: 'perdagangan', typography: 'tipografi', microbiology: 'mikrobiologi', Hinduism: 'Hindu', astrology: 'astrologi', cooking: 'masakan', communications: 'komunikasi', epidemiology: 'epidemiologi', accounting: 'perakaunan', genetics: 'genetik', logic: 'logik', thermodynamics: 'termodinamik', aviation: 'penerbangan', printing: 'percetakan', psychology: 'psikologi', history: 'sejarah', architecture: 'seni bina',
};
const RAW = { basahan: 'bahasa basahan', 'tak transitif': 'tak transitif', siak: 'Siak', riau: 'Riau', kampar: 'Kampar', bangkinang: 'Bangkinang', 'rokan hulu': 'Rokan Hulu', kiasa: 'kiasan', lama: 'lama', harafiah: 'harfiah', Kimia: 'kimia', Fizik: 'fizik', Dialek: 'dialek', Melayu: '', khusus: '', '1924-1972': 'ejaan 1924–1972' };
const LATIN = s => !/[^\p{Script=Latin}\P{L}]/u.test(s);
const tagsOf = x => uniq([...(x.tags || []).map(t => TAG[t]), ...(x.topics || []).map(t => TAG[t]), ...(x.raw_tags || []).map(t => RAW[t] ?? t)].filter(t => t && t.length < 32 && LATIN(t) && !/[{}|[\]]/.test(t))).slice(0, 4);
const term = s => (s || '').normalize('NFC').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
const wordy = (w, k) => w && w !== k && w.length <= 50 && /^[\p{Script=Latin}][\p{Script=Latin}\p{M}' .,-]*$/u.test(w) && w.split(' ').length <= 5;

function cleanDef(s, k) {
  let d = term(s).replace(/&nbsp;/g, ' ').replace(/\*/g, '').replace(/\(\s*\)/g, '').replace(/\s+([,;.:)])/g, '$1').replace(/^[:,;.=\s]+|[:;,\s]+$/g, '').trim();
  if (!LATIN(d)) d = d.replace(/\s*[(/]?[^\p{Script=Latin}\P{L}][^()]*\)?/gu, '').trim();
  if (d.length > 600) d = d.slice(0, 600).replace(/\s\S*$/, '') + ' …';
  return /\p{L}{2}/u.test(d) && fold(d) !== fold(k) && !/[{}|]|\[\[|<\w|^\(sila lihat|Ralat Lua|Lua error/i.test(d) ? d[0].toUpperCase() + d.slice(1) : '';
}
function example(list, s) {
  const out = [];
  for (const e of list || []) {
    const t = term(e.text).replace(/^["“'](.*)["”']$/, '$1');
    if (t.length < 8 || t.length > 180 || !/ /.test(t) || !LATIN(t) || /[{}|<>[\]=]|http/.test(t)) continue;
    out.push({ ms: t[0].toUpperCase() + t.slice(1), s }); // the "translation" is Jawi or standard Malay, not English
  }
  return out.slice(0, 3);
}

/* ---------- wikitext: derived words and roots ---------- */

const DERIVED = /^(?:Kata terbitan|Terbitan|Terbitan kata|Kata majmuk|Kata variasi|Perkataan terbitan|Kata berimbuhan)$/i;
function wiki(s) {
  const tags = [];
  let d = s.replace(/<!--.*?-->|<ref[^<>]*\/>|<ref[^<>]*>.*?<\/ref>/g, '')
    .replace(/\{\{(?:lb|konteks|label|context)\|(?:ms\|)?([^{}]*)\}\}/g, (_, x) => { tags.push(...x.split('|').filter(y => y !== '_' && !y.includes('='))); return ''; })
    .replace(/\{\{(?:l|m|pautan|link|taxlink|w)\|(?:ms\|)?([^{}|]*)(?:\|([^{}|]*))?[^{}]*\}\}/g, (_, a, b) => b || a)
    .replace(/\[\[(?:[^[\]|]*\|)?([^[\]|]*)\]\]/g, '$1').replace(/'{2,}/g, '');
  return { d, tags };
}
function derived(k, text) {
  const der = [], comp = []; let root = '', sect = '', cur = null, inPos = false;
  const put = w => { cur = [w, []]; (w.includes(' ') ? comp : der).push(cur); };
  for (const line of text.split('\n')) {
    const h = line.match(/^={3,}\s*(.*?)\s*=+\s*$/);
    if (h) { sect = h[1]; cur = null; inPos = /^(?:Kata|Takrifan|Adverba)/i.test(sect) && !DERIVED.test(sect); continue; }
    if (!root) {
      const m = line.match(/\{\{(apitan|awalan|akhiran|imbuhan|prefix|pre|suffix|suf|confix|affix|af|circumfix|imbuh)\|ms\|([^{}]*)\}\}/);
      if (m) {
        let p = m[2].split('|').filter(x => !x.includes('=')).map(term).filter(Boolean);
        if (/^(?:apitan|confix|circumfix)$/.test(m[1])) p = p.length === 3 ? [p[1]] : p;
        else if (/^(?:awalan|prefix|pre)$/.test(m[1])) p = p.slice(1);
        else if (/^(?:akhiran|suffix|suf)$/.test(m[1])) p = p.slice(0, 1);
        p = p.filter(x => !/^-|-$/.test(x));
        if (p.length === 1 && wordy(p[0], k)) root = p[0];
      }
    }
    if (!DERIVED.test(sect) && !inPos) continue;
    const s = line.match(/^(\*+|\*?[:#]+)\s*(.*)$/);
    if (!s) continue;
    const { d, tags } = wiki(s[2]);
    if (s[1] === '*') {
      cur = null;
      const c = d.indexOf(':'), names = (c < 0 ? d : d.slice(0, c)).replace(/\([^()]*\)/g, ' ').split(/,|\/| atau /).map(term).filter(w => wordy(w, k));
      if (!names.length || c < 0 && (inPos || /[.;]/.test(d)) || inPos && !names.every(w => fold(w).includes(fold(k).slice(1, 4)))) continue;
      for (const w of names) {
        put(w.replace(/\.$/, ''));
        for (const x of c < 0 ? [] : d.slice(c + 1).split(';')) { const y = cleanDef(x, w); if (y) cur[1].push(tags.length ? { def: y, tag: tags.map(t => RAW[t] ?? t).filter(Boolean) } : { def: y }); }
      }
    } else if (cur && (s[1] === '**' || /^\*?[:#]/.test(s[1])) && !inPos | s[1] === '**') { const y = cleanDef(d, cur[0]); if (y) cur[1].push(tags.length ? { def: y, tag: tags } : { def: y }); }
  }
  return { der, comp, root };
}

/* Definitions straight from the wikitext, for the pages kaikki does not see; the same shape as its records */
const HEAD = { 'kata nama': 'noun', 'kata benda': 'noun', 'kata kerja': 'verb', 'kata sifat': 'adj', 'kata adjektif': 'adj', adverba: 'adv', 'kata adverba': 'adv', 'kata nama khas': 'name', frasa: 'phrase', peribahasa: 'phrase', 'kata sendi nama': 'prep', 'kata arah': 'prep', 'kata hubung': 'conj', 'kata ganti nama': 'pron', 'kata seru': 'intj', 'penjodoh bilangan': 'clf', 'kata bilangan': 'num', partikel: 'particle', awalan: 'prefix', akhiran: 'suffix', singkatan: 'abbrev', 'ms-kn': 'noun', 'ms-kk': 'verb', 'ms-ks': 'adj', 'ms-adj': 'adj', 'ms-noun': 'noun', 'ms-verb': 'verb' };
const OF = { 'abbreviation of': 'Singkatan bagi', 'singkatan bagi': 'Singkatan bagi', 'sylabbr of': 'Singkatan bagi', 'initialism of': 'Singkatan bagi', 'alt sp': 'Ejaan lain bagi', 'alternative spelling of': 'Ejaan lain bagi', 'pron sp': 'Ejaan lain bagi', 'alt form': 'Bentuk lain bagi', 'synonym of': 'Sinonim bagi', 'contraction of': 'Kependekan bagi', 'short for': 'Kependekan bagi', 'clipping of': 'Kependekan bagi' };
function pageSenses(k, text) {
  const recs = [], ipa = []; let cur = null, sense = null, pos = '', sect = '';
  const args = x => x.split('|').slice(1).filter(y => !/^\w+=/.test(y)).map(y => y.trim());
  const plain = x => wiki(x).d.replace(/\{\{(?:n-g|ng|gloss|penerang)\|(?:ms\|)?([^{}|]*)[^{}]*\}\}/g, '$1').replace(/\{\{[^{}]*\}\}/g, '');
  for (const line of text.split('\n')) {
    const h = line.match(/^={2,}\s*(.*?)\s*=+\s*$/);
    if (h) { sect = h[1].toLowerCase(); sense = null; const p = HEAD[sect]; if (p) pos = p; if (p || /^(?:takrifan|etimologi \d|bahasa)/.test(sect)) cur = null; continue; }
    const head = line.match(/^\{\{(ms-\w+)|^\{\{(?:head|inti|kepala)\|ms\|([^|{}]*)/);
    if (head) { const p = HEAD[(head[1] || head[2]).trim().toLowerCase()]; if (p) pos = p; cur = null; }
    for (const m of line.matchAll(/^\*.*?\{\{(?:IPA|AFA)\|ms\|([^{}|]*)/g)) if (!/Siak|Riau|Johor|Kelantan|Terengganu|Kedah|Perak/.test(line)) ipa.push([/baku/i.test(line), m[1]]);
    if (/^(?:terjemahan|rujukan|sebutan|etimologi$|pautan|bacaan|kata terbitan|terbitan|perkataan setara)/.test(sect)) {
      const en = /^terjemahan/.test(sect) && line.match(/^\*\s*(?:Bahasa )?Inggeris:(.*)/i);
      if (en && recs[0]) for (const m of en[1].matchAll(/\{\{tt?[+-]*\|en\|([^{}|]*)/g)) recs[0].translations.push({ lang_code: 'en', word: m[1].replace(/[[\]]/g, '') });
      continue;
    }
    const d = line.match(/^#\s*([^#:*].*)$/);
    if (d) {
      let def = d[1], of = '';
      const { tags } = wiki(def);
      const t = def.match(/\{\{([^{}|]+)\|(?:ms\|)?([^{}]*)\}\}/g)?.map(x => x.slice(2, -2)).find(x => OF[x.split('|')[0].trim()]);
      if (t) { of = args(t).filter(x => x && x !== 'ms')[0] || ''; of = of.replace(/[[\]]/g, ''); def = of ? OF[t.split('|')[0].trim()] + ' ' + of : ''; } else def = plain(def);
      if (!cur) recs.push(cur = { word: k, lang_code: 'ms', pos, senses: [], synonyms: [], sounds: [], translations: [] });
      cur.senses.push(sense = { glosses: def ? [def] : [], raw_tags: tags.map(x => x.trim()).filter(Boolean), examples: [], alt_of: of ? [{ word: of }] : [] });
      continue;
    }
    if (sense && /^#+[:*]/.test(line)) {
      for (const m of line.matchAll(/\{\{(?:cp|ux|uxi)\|ms\|([^{}]*)/g)) { const x = args('|' + plain(m[1]))[0]; if (x) sense.examples.push({ text: x }); }
      for (const m of line.matchAll(/\{\{syn\|ms\|([^{}]*)/g)) cur.synonyms.push(...args('|' + m[1]).map(word => ({ word: word.replace(/[[\]]|<.*/g, '') })));
    }
  }
  ipa.sort((a, b) => b[0] - a[0]);
  if (recs[0] && ipa[0]) recs[0].sounds = [{ ipa: ipa[0][1] }];
  return recs;
}
const extra = new Map(), own = [];
{
  const un = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&');
  let page = [], on = false;
  for await (const l of readline.createInterface({ input: spawn('bzcat', [xml]).stdout })) {
    if (l.includes('<page>')) { page = []; on = true; }
    if (on) page.push(l);
    if (!l.includes('</page>')) continue;
    on = false;
    const t = page.join('\n'), sub = t.match(/<title>Wikikamus:ms\/(.*?)<\/title>\s*<ns>4<\/ns>/)?.[1], title = sub || t.match(/<title>(.*?)<\/title>\s*<ns>0<\/ns>/)?.[1], body = title && un(t.slice(t.indexOf('<text')).replace(/^<text[^>]*>/, '').split('</text>')[0]);
    if (!title || !LATIN(title)) continue;
    const k = term(un(title));
    if (sub) { const s = body.split(/^(?===[^=])/m).filter(x => !/^==\s*Bahasa (?!Melayu|\{\{bahasa\|ms)/.test(x)).join('\n'); extra.set(k, derived(k, s)); own.push(...pageSenses(k, s)); continue; }
    for (const s of body.split(/^(?===[^=])/m)) if (/^==\s*(?:Bahasa Melayu|Melayu)\s*==/.test(s)) extra.set(k, derived(k, s));
  }
}

/* ---------- kaikki ---------- */

const out = writer(dest), stat = {}, seen = new Set();
const mine = new Set(own.map(r => r.word));
async function* records() {
  yield* own;
  for await (const l of lines(src)) if (/"lang_code": ?"ms"/.test(l)) { const r = JSON.parse(l); if (!mine.has(term(r.word))) yield r; }
}
console.log({ 'records from pages of their own': own.length, words: mine.size });
for await (const r of records()) {
  const k = term(r.word);
  if (r.lang_code !== 'ms' || !LATIN(k) || k.length > 60 || !/\p{L}/u.test(k)) { count(stat, 'skipped: Jawi or no letters'); continue; }
  const ms = [], ex = [];
  for (const x of r.senses || []) {
    const def = x.glosses?.length && !(x.tags || []).includes('error-lua-exec') ? cleanDef(x.glosses.at(-1), k) : '';
    if (!def) { count(stat, 'senses without a definition'); continue; }
    const of = term((x.form_of || x.alt_of || [])[0]?.word);
    ex.push(...example(x.examples, ms.length));
    ms.push(tidy({ def, tag: tagsOf(x), of: of && of !== k && LATIN(of) ? of : '' }));
  }
  const rel = a => uniq((r[a] || []).map(x => term(x.word)).filter(w => wordy(w, k) && w.split(' ').length <= 4));
  const ipas = (r.sounds || []).filter(x => x.ipa && x.ipa.length < 60);
  const s = ipas.find(x => /baku/i.test((x.raw_tags || []).join())) || ipas.find(x => !x.raw_tags) || ipas[0];
  const e = seen.has(k) ? null : extra.get(k); seen.add(k);
  const en = (r.translations || []).filter(t => t.lang_code === 'en' && /^[A-Za-z][\w' -]{0,40}$/.test(t.word || '')).map(t => [t.word.trim(), cleanDef(t.sense || '', '')]);
  const o = tidy({ k, pos: TITLE[(r.pos_title || '').toLowerCase()] || POS[r.pos] || '', ipa: s ? s.ipa.trim().replace(/^(?![/[])(.*)$/, '/$1/') : '', ms, ex, syn: rel('synonyms'), ant: rel('antonyms'), en, root: extra.get(k)?.root, der: e?.der, comp: e?.comp });
  if (!o.ms && !o.der && !o.comp && !o.en) { count(stat, 'empty'); continue; }
  out.put(o);
  count(stat, 'records'); count(stat, 'definitions', ms.length); count(stat, 'examples', ex.length); count(stat, 'with root', o.root ? 1 : 0); count(stat, 'derived words', (e?.der.length || 0)); count(stat, 'of them with a definition', (e?.der || []).filter(x => x[1].length).length); count(stat, 'compounds', e?.comp.length || 0); count(stat, 'compounds with a definition', (e?.comp || []).filter(x => x[1].length).length); count(stat, 'English', en.length);
}
out.end();
console.log(stat);
