// Helpers shared by the import scripts
import fs from 'node:fs';
import zlib from 'node:zlib';
import readline from 'node:readline';

/** Read a file line by line; .gz is unpacked */
export function lines(f) {
  let s = fs.createReadStream(f, { highWaterMark: 1 << 20 });
  if (f.endsWith('.gz')) s = s.pipe(zlib.createGunzip({ chunkSize: 1 << 20 }));
  return readline.createInterface({ input: s, crlfDelay: Infinity });
}
/** JSONL written as it grows */
export function writer(f) {
  const fd = fs.openSync(f, 'w');
  let buf = [], size = 0;
  const flush = () => { if (buf.length) fs.writeSync(fd, buf.join('\n') + '\n'); buf = []; size = 0; };
  return {
    put(o) { const s = typeof o === 'string' ? o : JSON.stringify(o); buf.push(s); size += s.length; if (size > 4e6) flush(); },
    end() { flush(); fs.closeSync(fd); },
  };
}
export const uniq = a => [...new Set(a)];
export const count = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
/** Drop empty fields */
export const tidy = o => { for (const k of Object.keys(o)) if (o[k] == null || o[k] === '' || (Array.isArray(o[k]) && !o[k].length)) delete o[k]; return o; };
