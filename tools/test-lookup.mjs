/*
 * Checks common searches against data/, with the website's own code (js/app.js) and a stand-in for the page.
 *   node tools/test-lookup.mjs              runs the checks
 *   node tools/test-lookup.mjs WORD …       shows what a search finds
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');
const node = () => ({ value: '', innerHTML: '', children: [], style: {}, addEventListener() {}, setAttribute() {}, append() {}, replaceChildren() {}, removeAttribute() {} });
const ctx = vm.createContext({
  console, URL, setTimeout, clearTimeout, navigator: {}, scrollTo() {}, addEventListener() {}, matchMedia: () => ({}), location: { hash: '', protocol: 'file:', hostname: '' },
  document: { title: '', getElementById: node, createElement: node, addEventListener() {} },
  fetch: async u => { const s = fs.readFileSync(path.join(ROOT, u.split('?')[0]), 'utf8'); return { ok: true, json: async () => JSON.parse(s), text: async () => s }; },
});
ctx.self = ctx;
for (const f of ['norm', 'deinflect', 'forms', 'app']) vm.runInContext(fs.readFileSync(path.join(ROOT, `js/${f}.js`), 'utf8'), ctx, { filename: f + '.js' });
const run = s => vm.runInContext(s, ctx);
await run('ready');
const call = (f, ...a) => run(f)(...a), head = i => call('head', i);
const texts = l => l.map(x => { const w = [x].flat()[0]; return typeof w === 'number' ? head(w) : w; });

/** Headwords a Malay search leads to, in the order shown; with the words they lead on to */
async function malay(q) {
  const f = call('find', q), out = [];
  for (const i of [...f.ex.map(x => x[0]), ...f.from.map(x => x.i), ...(f.old ? [...f.old.ids, ...f.old.from.map(x => x.i)] : [])]) out.push(head(i), ...(await call('related', i)).map(x => head(x[0])));
  return [...new Set(out)];
}
/** Malay words an English search leads to, base forms included */
async function english(q) {
  const k = call('enKey', q), out = [];
  for (const b of [k, ...run('Forms').candidates(k).map(c => c.base)]) out.push(...((await call('english', b))?.w || []).flatMap(w => texts(w[3])));
  return [...new Set(out)];
}

const asked = process.argv.slice(2);
if (asked.length) {
  for (const q of asked) {
    console.log(`\n=== ${q}`);
    if (call('isWild', q)) { const w = call('wildcard', q, ['ms', 'en']); console.log(w.length, w.slice(0, 20).map(head).join(' ')); continue; }
    const f = call('find', q);
    console.log('Malay  ', (await malay(q)).join(' '), f.from.length ? '(affixed form)' : f.old ? `(old spelling: ${f.old.word})` : '');
    console.log('prefix ', call('prefix', q, 10, ['ms', 'en']).map(head).join(' '));
    console.log('English', (await english(q)).slice(0, 20).join(', '));
  }
  process.exit(0);
}

let bad = 0;
const ok = (name, v) => { if (!v) { bad++; console.log('WRONG: ' + name); } };
const pairs = s => s.trim().split(/\s+/).map(x => x.split('>'));
// the word itself comes first
for (const q of 'baca membaca rumah makan buku ikan guru air kupu-kupu Malaysia pelajaran cinta'.split(' ')) { const r = await malay(q); ok(`${q} first (${r})`, r[0] === q); }
ok('MAKAN finds makan', (await malay('MAKAN'))[0] === 'makan');
ok('kupu kupu finds kupu-kupu', (await malay('kupu kupu')).includes('kupu-kupu'));
// affixed forms lead to the root, with or without an entry of their own
for (const [q, r] of pairs(`membaca>baca dibaca>baca pembaca>baca bacaan>baca membacakan>baca dibacakannya>baca menulis>tulis penulisan>tulis menyapu>sapu mengambil>ambil mengirim>kirim memukul>pukul
  memakan>makan dimakannya>makan makanlah>makan berjalan>jalan perjalanan>jalan berjalan-jalan>jalan keadaan>ada kebesaran>besar rumahku>rumah rumah-rumah>rumah bukunya>buku mengetahui>tahu diketahui>tahu memberikan>beri
  mempelajari>ajar belajar>ajar terbesar>besar sebesar>besar kubaca>baca kaubaca>baca pekerjaan>kerja mengecat>cat menyanyikan>nyanyi tolong-menolong>tolong penerbangan>terbang kemajuan>maju buah-buahan>buah`)) { const l = await malay(q); ok(`${q} → ${r} (${l})`, l.includes(r)); }
// old spellings
for (const [q, r] of pairs('boekoe>buku djalan>jalan membatja>baca chuchi>cuci kampong>kampung puteh>putih orang2>orang boelan>bulan tjinta>cinta doenia>dunia ayer>air')) { const l = await malay(q); ok(`${q} → ${r} (${l})`, l.includes(r)); }
// a menteri is not somebody who does teri
for (const [q, r] of pairs('menteri>teri terbang>bang penerbangan>bang terapi>rapi berikan>ikan')) ok(`${q} is not from ${r}`, !(await malay(q)).includes(r));
for (const [q, r] of pairs('house>rumah running>lari went>pergi cats>kucing books>buku children>anak beautiful>cantik water>air eat>makan ate>makan read>baca bigger>besar teacher>guru fish>ikan love>cinta year>tahun')) { const l = await english(q); ok(`${q} → ${r} (${l.slice(0, 12)})`, l.includes(r)); }
ok('to eat → makan', (await english('to eat')).includes('makan'));
for (const [q, r] of pairs('ma?an>makan b*a>baca *kan>makan per*an>perjalanan')) ok(`${q} has ${r}`, call('wildcard', q, ['ms', 'en']).map(head).includes(r));
// common words have both kinds of definitions
for (const q of 'baca buku ikan makan air tahun abang'.split(' ')) { const e = await call('entry', call('known', q)); ok(`${q} has Malay and English definitions`, e.ms?.length && e.en?.length); }
// every file can be read and its start agrees with index.json
const { starts, estarts, words } = run('meta'), read = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
let n = 0;
starts.forEach((s, i) => { const a = read(`s/${i}.json`); ok(`s/${i}`, s === n && a.every((e, j) => e.k === head(s + j))); n += a.length; });
ok('number of entries', n === words);
estarts.forEach((s, i) => { const k = Object.keys(read(`en/${i}.json`)); ok(`en/${i}`, k.includes(s) && k.every(x => x >= s && (i + 1 === estarts.length || x < estarts[i + 1]))); });
const norm = f => fs.readFileSync(path.join(ROOT, f), 'utf8').split('*/').slice(1).join('*/').replace(/^export /gm, '');
ok('js/norm.js is up to date', norm('js/norm.js') === norm('tools/norm.mjs'));
console.log(bad ? `${bad} wrong` : 'All passed');
process.exit(bad ? 1 : 0);
