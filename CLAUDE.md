# MyDict

- **The master data is `dict/`** (one entry per line). Correct it there, then run `node tools/publish.mjs`. Never edit `data/` by hand, and do not regenerate `dict/` with `tools/import/` to make corrections.
- Corrected definitions get `"src":"manual"`. After deleting an entry, add its `id` to `dict/removed.txt` so a later import does not bring it back.
- An import of a new source only adds entries or language fields that `dict/` lacks. It never overwrites anything.
- Raw data and intermediate files live in `../MyDict-raw/`, never here: rsync ignores `.gitignore` and publishes everything in this folder.
- `js/norm.js` is written from `tools/norm.mjs` by `publish.mjs`. `js/forms.js` is a copy of `../EnDict/js/forms.js`.
- Malay first, English second, in both the content and the interface. No Chinese and no Jawi.
- Do not take content from Kamus Dewan (DBP), PRPM or KBBI.
- Keep the credits and licence notices (`LICENSE-DATA.md`, `about.html`).
- PWA only. Push straight to main, no pull requests.
