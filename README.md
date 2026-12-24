# MyDict

A free Malay dictionary website: https://mydict.mrwengkb.com

It searches Malay → Malay, Malay → English and English → Malay, with Malay first. Affixed words lead to their root (membaca → baca), and spellings from before 1972 are understood (boekoe → buku). It works offline (PWA). The site is purely static, with no server program.

| Path | Contents |
| --- | --- |
| `js/app.js` | Search, ranking, pages, suggestions, offline saving |
| `js/norm.js` | Search normalization (case, accents, old spellings), written from `tools/norm.mjs` by `publish.mjs` |
| `js/deinflect.js` | Malay affix rules: finds the root of an affixed word; check with `node tools/test-deinflect.mjs` |
| `js/forms.js` | English lemmatization, copied from `../EnDict/js/forms.js` |
| `sw.js` | Offline support; update its `FILES` list when page scripts are added or removed |
| `dict/` | Master data; make all corrections here |
| `data/` | Generated from `dict/` by `tools/publish.mjs`; do not edit by hand |
| `tools/publish.mjs` | Validates `dict/`, builds `data/` and prints coverage; the file formats are described at the top |
| `tools/test-lookup.mjs` | Checks common searches: `node tools/test-lookup.mjs` |
| `tools/import/` | Data import scripts |

Raw data is kept next to the repository in `../MyDict-raw/`. Sources and licences are listed in `LICENSE-DATA.md`. `publish.mjs` needs `../EnDict` to check English words.

## Links

`/#word` opens the results for a word. English words in definitions link to EnDict's `/#word`.
