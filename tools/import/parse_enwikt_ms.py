"""English Wiktionary dump -> Malay translations of English words, and Malay entries with English glosses.
Adapted from ItDict's parse_enwikt_it.py (which came from ChiDict's translations.py) with the target language set to Malay.

  python3 -I parse_enwikt_ms.py enwiktionary-....xml.bz2 OUTDIR [--pages ms-pages.xml]

--pages also keeps the relevant pages as a small .xml, which can be given instead of the dump for quick reruns.
Output in OUTDIR:
  en-ms.jsonl    [english, pos, sense hint, [[malay, note], ...]]
  enwikt.jsonl   {k, pos, ipa, root, alt, en:[{def, tag, of}], ex:[{ms, en}], syn, ant, der:[[word, gloss]], comp:[[word, gloss]]}
Jawi is skipped everywhere. Needs ../ItDict and ../EnDict next to this repository (block-wise bz2 reading, template expansion)."""
import html, json, multiprocessing as mp, os, re, sys
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../ItDict/tools/import'))
from parse_enwikt_it import blocks, split, args, plain, show, It, HEAD, POS, ARG, INLINE, STEP

POS = {**POS, 'Classifier': 'clf', 'Infix': 'infix', 'Circumfix': 'affix', 'Affix': 'affix', 'Root': 'root'}
OTHER = re.compile(r'[^\W\d_a-zA-ZÀ-ɏḀ-ỿ]')  # letters outside the Latin script: Jawi, Rencong ...
latin = lambda s: not OTHER.search(s)
T = re.compile(r'\{\{tt?\+?\|ms\|(' + ARG + r')\}\}')
TEXT = re.compile(r"^[\w'’.,!?/ ‐‑–()…-]+$")
tidy = lambda s: re.sub(r'\s+', ' ', plain(INLINE.sub('', s)).replace('’', "'")).strip()
good = lambda w, k='': bool(w) and w != k and len(w) <= 60 and latin(w) and TEXT.match(w) and ':' not in w and re.search(r'[A-Za-z]', w)

# {{ms-der|21|310+221}}: affix numbers, from Module:ms-derivations
AFFIX = {21: 'peN-', 22: 'pe-', 23: 'ke-', 24: 'pra-', 31: '-an', 32: '-Man', 33: '-is', 34: '-isme', 40: 'ke-an', 121: '-', 131: 'se-', 132: 'ke-', 140: '-an', 150: 'ke-an', 210: 'peR-', 221: '-kan', 222: '-i',
 310: 'meN-', 320: 'di-', 330: 'teR-', 340: 'beR-', 350: 'mempeR-', 360: 'dipeR-', 420: '-', 430: 'se-', 440: '-an'}
RULES = [(r'N#([lmnrwy])', r'\1'), (r'N#([bf])', r'm\1'), (r'N#p', 'm'), (r'N#t', 'n'), (r'N#([cdjz])', r'n\1'), (r'N#([gh])', r'ng\1'), (r'N#kh?', 'ng'), (r'N#s', 'ny'), (r'R#r', 'r'), (r'aM', 'w')]
def affixed(w, a):
    if a == '-': return w + '-' + w
    w = a.replace('-', '#' + w)
    w = re.sub(r'N#([^aeiou#]*)([aeiou])([^aeiou]*)$', r'nge\1\2\3', w) if len(re.findall('[aeiou]', w.split('#')[1])) == 1 else w
    for x, y in RULES: w = re.sub(x, y, w)
    return w.replace('N#', 'ng').replace('R#', 'r').replace('M', 'm').replace('#', '')
def ms_der(k, p):
    for x in p:
        a, _, g = x.partition(':')
        if ':' in g: f, _, g = g.partition(':')
        else: f = ''
        a = a.strip()
        if re.fullmatch(r'[\d+]+', a):
            w = k
            try:
                for n in a.split('+'): w = affixed(w, AFFIX[int(n)])
            except (KeyError, ValueError): continue
            yield f or w, g, 1
        elif a: yield a, g, 0

def gloss(s):
    g, r = show(s)
    return '' if r.bad or len(g) > 200 or not latin(g) or not re.search('[A-Za-z]', g) else g

ROOTS = re.compile(r'\{\{(?:af|affix|confix|con|pre|prefix|suf|suffix|circumfix|surf)\|ms\|(' + ARG + r')\}\}')
def etymology(line, k):
    """{{af|ms|per-|jalan|-an}} -> jalan. Only when exactly one part is not an affix"""
    m = ROOTS.search(line)
    if not m: return ''
    kind = re.match(r'\{\{(\w+)', m[0])[1]; p = [tidy(x) for x in args(m[1])[0]]
    p = [x for x in p if x]
    if kind in ('pre', 'prefix'): p = p[1:] if len(p) > 1 else []
    elif kind in ('suf', 'suffix'): p = p[:1]
    elif kind in ('con', 'confix'): p = p[1:2] if len(p) == 3 else []
    p = [x for x in p if not x.startswith('-') and not x.endswith('-')]
    return p[0].lstrip('*') if len(p) == 1 and good(p[0], k) and p[0][0] != '*' else ''

FORM = {'alternative form of', 'alt form', 'alt form of', 'altform', 'alternative spelling of', 'alt sp', 'obsolete spelling of', 'obsolete form of', 'dated form of', 'dated spelling of', 'archaic form of', 'archaic spelling of', 'superseded spelling of', 'nonstandard spelling of', 'nstd sp', 'nstd form', 'pron sp', 'misspelling of', 'alternative case form of', 'apheretic form of', 'syncopic form of', 'rare form of', 'rare spelling of', 'obs form', 'obs sp', 'informal spelling of', 'eye dialect of', 'dated sp', 'dated form', 'arch sp', 'arch form'}
class Ms(It):
    def tmpl(self, m):
        low = m[1].split('|')[0].strip().lower(); p, kw = args(m[1]); p = p[1:]; a = lambda i: INLINE.sub('', p[i]).strip() if i < len(p) else ''
        if low in ('nstd form', 'nstd sp', 'nonstandard form of', 'nonstandard spelling of'): return 'nonstandard form of ' + a(1)
        if low in ('acronym of', 'sylabbr of', 'syllabic abbreviation of', 'contraction of', 'clipping of', 'apheretic form of', 'syncopic form of', 'initialism of', 'init of', 'abbreviation of', 'abbr of'):
            t = kw.get('t') or a(3); return {'init of': 'initialism of', 'abbr of': 'abbreviation of', 'sylabbr of': 'syllabic abbreviation of'}.get(low, low) + ' ' + (a(2) or a(1)) + (f' ({t})' if t else '')
        if low in ('inflection of', 'infl of', 'verb form of'):
            t = [{'pasv': 'passive', 'pass': 'passive', 'actv': 'active', 'act': 'active', '3': 'third-person', 'form': 'formal', 'bare form': 'bare form', '': ''}.get(x, x) for x in p[3:]]
            return ' '.join(x for x in t if x) + ' of ' + (a(2) or a(1))
        if low == 'latn-def': return f'name of the letter {a(2)}' if a(1) == 'name' else f'letter number {a(2)} of the Malay alphabet' + (f', called {a(3)}' if a(3) else '')
        if low in ('tcl', 'transclude'): return kw.get('t') or a(1)
        if low == 'u': return a(0)
        return super().tmpl(m)

COLS = r'\{\{(col\d?|der\d|rel\d|ms-der|col-auto)\|(' + ARG + r')\}\}'
DERIVED = {'Derived terms', 'Affixations', 'Affixed terms', 'Compounds', 'Related terms', 'Phrases', 'Idioms'}
def malay(text):
    m = re.search(r'<title>(.*?)</title>\s*<ns>0</ns>', text)
    if not m or '==Malay==' not in text: return []
    k = html.unescape(m[1]).replace('’', "'"); body = html.unescape(re.split(r'<text[^>]*>', text, maxsplit=1)[-1].split('</text>')[0])
    if ':' in k or len(k) > 60 or not latin(k): return []
    body = re.split(r'(?m)^==\s*Malay\s*==\s*$', body)
    if len(body) < 2: return []
    body = re.sub(r'<!--.*?-->|<ref[^<>]*/>|<ref[^<>]*>.*?</ref>|\{\{ref\|(?:[^{}]|\{\{[^{}]*\}\})*\}\}', '', re.split(r'(?m)^==[^=]', body[-1])[0], flags=re.S)
    out, cur, sect = [], None, ''; ipa = root = ''; alt = []
    new = lambda pos: {'k': k, 'pos': pos, 'ipa': ipa, 'root': root, 'alt': list(alt), 'en': [], 'ex': [], 'syn': [], 'ant': [], 'der': [], 'comp': []}
    # templates that run over several lines
    for part in re.split(r'(?m)^(?==)', body):
        h = HEAD.match(part.split('\n')[0]); sect = h[2] if h else ''
        for t, a in re.findall(COLS, part):
            p, kw = args(a); title = kw.get('title', '')
            if t == 'ms-der': items = list(ms_der(k, p)); title = ''
            else:
                if not p or p[0] != 'ms' or sect not in DERIVED and not re.match('Affix|Redup|Compound|Idiom|Phrase', title): continue
                items = []
                for x in p[1:]:
                    g = re.search(r'<t:((?:[^<>]|<[^<>]*>)*)>', x)
                    for w in tidy(x).split(','): items.append((w.strip(), g[1] if g else '', None))
            if not out: out.append(new(''))  # a page-level record that holds the lists
            for w, g, d in items:
                w = tidy(w)
                if not good(w, k) or w[0] == '-' or w[-1] == '-': continue
                if d is None:
                    if sect == 'Related terms' and not title: continue
                    d = 1 if re.match('Affix|Redup', title) else 0 if title or sect == 'Compounds' else ' ' not in w
                out[0]['der' if d and ' ' not in w else 'comp'].append([w, gloss(g) if g else ''])
    sect = ''
    for line in body.split('\n'):
        h = HEAD.match(line)
        if h:
            sect = re.sub(r'\s*\d+$', '', h[2])
            if sect == 'Etymology' and re.search(r'\d$', h[2]): ipa = root = ''; cur = None
            if sect in POS: cur = new(POS[sect]); out.append(cur)
            continue
        if sect == 'Etymology' and not root: root = etymology(line, k)
        if '{{IPA|ms|' in line and not ipa:
            for x in re.findall(r'\{\{IPA\|ms\|([^{}]*)\}\}', line):
                v = [y for y in (INLINE.sub('', y).strip() for y in x.split('|')) if y[:1] in ('/', '[') and y[-1:] in ('/', ']') and len(y) < 60]
                if v:
                    ipa = v[0]
                    for c in out:
                        if c is cur: c['ipa'] = ipa
                    break
        if sect == 'Alternative forms':
            for x in re.findall(r'\{\{(?:alt|alter|l)\|ms\|([^{}]*)\}\}', line):
                for y in split(x.split('||')[0]):
                    y = tidy(y)
                    if good(y, k) and '=' not in y: alt.append(y)
            if cur and cur['en']: cur['alt'] += [y for y in alt if y not in cur['alt']]
        if not cur: continue
        if sect in POS:
            d = re.match(r'(#+)([:*]*)\s*(.*)$', line)
            if not d: continue
            if not d[2]:
                cur['last'] = None
                g, r = show(d[3], Ms())
                if r.bad or not latin(g) or not re.search('[A-Za-z]', g) or len(g) > 400: continue
                g = re.sub(r'^(A|An|The|To)(?= )', lambda m: m[0].lower(), re.sub(r'(?<!\.\w)(?<!etc)(?<!\.\.)\.$', '', g))
                e = {'def': g, 'tag': [x for y in r.labels for x in re.split(r',\s*', y) if x and len(x) < 40 and latin(x)][:4]}
                f = re.search(r'\{\{([^{}|]+)\|ms\|([^{}|]+)', d[3])
                if f and good(tidy(f[2]), k):
                    if f[1].strip().lower() in FORM: e['of'] = tidy(f[2])
                    elif f[1].strip().lower() in ('inflection of', 'infl of', 'verb form of', 'plural of'): e['of'] = tidy(f[2]); cur['root'] = cur['root'] or e['of']
                if not e['tag']: del e['tag']
                cur['last'] = len(cur['en']); cur['en'].append(e)
            elif cur.get('last') is not None:
                for x in re.finditer(r'\{\{(ux[ia]?|usex|syn|synonyms|ant|antonyms)\|ms\|(' + ARG + r')\}\}', d[3]):
                    p, kw = args(x[2])
                    if x[1][0] == 'u':
                        a = show(p[0])[0] if p else ''; en = kw.get('t') or kw.get('translation') or (p[1] if len(p) > 1 else ''); en = show(en)[0] if en else ''
                        if a and latin(a + en) and len(a) <= 160 and len(en) <= 200: cur['ex'].append({'ms': a, **({'en': en} if en else {})})
                    else: cur['syn' if x[1][0] == 's' else 'ant'] += [y for y in map(tidy, p) if good(y, k) and not y.startswith('Thesaurus')]
        elif sect in ('Synonyms', 'Antonyms') and line.startswith('*'):
            for x in re.findall(r'\{\{(?:l|m|link|syn|ant)\|ms\|([^|{}]*)', line):
                y = tidy(x)
                if good(y, k): cur['syn' if sect[0] == 'S' else 'ant'].append(y)
        elif sect in ('Derived terms', 'Related terms', 'Affixations', 'Affixed terms', 'Compounds') and line.startswith('*') and sect != 'Related terms':
            for x in re.finditer(r'\{\{(?:l|m|link)\|ms\|(' + ARG + r')\}\}', line):
                p, kw = args(x[1]); w = tidy(p[0]) if p else ''; g = kw.get('t') or kw.get('gloss') or (p[2] if len(p) > 2 else '')
                if good(w, k): cur['der' if ' ' not in w and sect != 'Compounds' else 'comp'].append([w, gloss(g) if g else ''])
    res = []
    for c in out:
        c.pop('last', None)
        for a in ('syn', 'ant', 'alt'): c[a] = list(dict.fromkeys(y for y in c[a] if y != k))
        if c['en'] or c['der'] or c['comp']: res.append({a: v for a, v in c.items() if v})
    return res

def english(text):
    m = re.search(r'<title>(.*?)</title>\s*<ns>0</ns>', text)
    if not m or '|ms|' not in text or '==English==' not in text and '/translations' not in m[1]: return []
    word = html.unescape(m[1]).removesuffix('/translations'); body = html.unescape(re.split(r'<text[^>]*>', text, maxsplit=1)[-1])
    pos = hint = ''; lang = 'English' if '/translations' in m[1] else ''
    ms, out = [], []
    def done():
        if ms and hint != 'CHECK': out.append([word, pos, hint, list(ms)])
        ms.clear()
    for line in body.split('\n'):
        h = HEAD.match(line)
        if h:
            done()
            if len(h[1]) == 2: lang = h[2]
            elif h[2] in POS: pos = POS[h[2]]
            hint = ''
        elif line.startswith(('{{trans-top', '{{checktrans-top')):
            done(); p = [x for x in split(line[2:].split('}}')[0])[1:] if not re.match(r'\s*\w+=', x)]
            hint = 'CHECK' if line.startswith('{{check') else (show(p[0])[0] if p else '')
        elif lang == 'English' and '|ms|' in line:
            last = -1
            for x in T.finditer(line):
                p, kw = args(x[1])
                if not p: continue
                w = tidy(kw.get('alt') or p[0])
                if not good(w): last = -1; continue
                n = re.match(r'\s*,?\s*\{\{(?:q|qualifier|qual|i|qf)\|([^{}]*)\}\}', line[x.end():]); note = plain(n[1].replace('|', ', ')) if n else ''
                joined = last >= 0 and re.fullmatch(r' +', line[last:x.start()]) and ms  # two templates side by side are one phrase
                last = x.end()
                if joined and len(ms[-1][0]) + len(w) < 60: ms[-1][0] += ' ' + w; continue
                if not any(y[0] == w for y in ms): ms.append([w, note] if note and len(note) < 40 and latin(note) else [w])
    done()
    return out

want = lambda p: '==Malay==' in p or '|ms|' in p and ('==English==' in p or '/translations' in p)
def pages(s):
    keep = [p for p in s.split('</page>') if '<page>' in p and want(p)]
    return [r for p in keep for r in english(p)], [r for p in keep for r in malay(p)], ''.join(p + '</page>' for p in keep)
def work(a):
    data = b''.join(blocks(*a)).decode('utf-8', 'surrogateescape'); i = data.find('<page>'); j = data.rfind('</page>') + 7
    if i < 0 or j < 7 or j < i: return data, None, None
    return data[:i], data[j:], pages(data[i:j])

if __name__ == '__main__':
    src, dest = sys.argv[1:3]; small = sys.argv[4] if len(sys.argv) > 4 else ''
    fix = lambda s: s.encode('utf-8', 'surrogateescape').decode('utf-8', 'replace')
    files = [open(os.path.join(dest, f), 'w') for f in ('en-ms.jsonl', 'enwikt.jsonl')]; keep = open(small, 'w') if small else None; n = [0, 0]
    def put(rows):
        for i in (0, 1):
            for r in rows[i]: files[i].write(fix(json.dumps(r, ensure_ascii=False)) + '\n')
            n[i] += len(rows[i])
        if keep: keep.write(fix(rows[2]))
    with mp.Pool() as pool:
        if src.endswith('.xml'):
            t = open(src, encoding='utf-8').read().split('</page>')
            for rows in pool.imap(pages, ['</page>'.join(t[i:i + 500]) + '</page>' for i in range(0, len(t), 500)]): put(rows)
        else:
            tail = ''
            for head, rest, rows in pool.imap(work, [(src, s) for s in range(0, os.path.getsize(src), STEP)]):
                if rest is None: tail += head; continue
                put(pages(tail + head)); put(rows); tail = rest
    print('English senses with Malay translations', n[0], '| Malay records', n[1])
