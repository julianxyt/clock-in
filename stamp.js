// Writes a fingerprint of the app's files into sw.js, so phones pick up changes.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const dir = new URL('public/', import.meta.url), sw = new URL('sw.js', dir);
const LINE = /const VERSION = '.*';/;

export function fingerprint() {
  const hash = createHash('sha256');
  for (const f of readdirSync(dir).sort()) {
    hash.update(f + '\0').update(f === 'sw.js' ? readFileSync(sw, 'utf8').replace(LINE, '') : readFileSync(new URL(f, dir)));
  }
  return hash.digest('hex').slice(0, 12);
}
export const stamped = () => LINE.exec(readFileSync(sw, 'utf8'))[0].split("'")[1];
if (import.meta.main) {
  writeFileSync(sw, readFileSync(sw, 'utf8').replace(LINE, `const VERSION = '${fingerprint()}';`));
  console.log(`Stamped version ${stamped()}`);
}
