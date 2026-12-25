// Writes public/licenses.txt: Bedrock's own licence and those of all code that ends up in the packages. MIT and ISC ask
// for that. Run it after a package gets a new version (tests/unit/copies.unit.ts notices): node scripts/make-licenses.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const PARTS = ['react', 'react-dom', 'scheduler', 'zod', 'lucide-react', 'wxt', '@wxt-dev/browser', 'tailwindcss'];
/** One project. The first comes without the file. */
const SAME = { wxt: '@wxt-dev/browser' };
const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n').trim();

/** The same text is written once, with all the names it is for. */
const names = new Map([[read('../LICENSE'), ['Bedrock']]]);
for (const part of PARTS) {
  const folder = `node_modules/${SAME[part] ?? part}`;
  const file = readdirSync(folder).find((name) => /^licen[cs]e(\.\w+)?$/i.test(name));
  if (!file) throw new Error(`${part} has no licence file`);
  const text = read(`${folder}/${file}`);
  names.set(text, [...(names.get(text) ?? []), `${part} ${JSON.parse(read(`node_modules/${part}/package.json`)).version}`]);
}
const line = '-'.repeat(80);
const parts = [...names].map(([text, of]) => `${of.join(', ')}\n${line}\n\n${text}\n`);
writeFileSync('public/licenses.txt', `The licences of the code in this extension. Those of the fonts are in the folder "fonts".\n\n\n${parts.join('\n\n')}`);
console.log(`public/licenses.txt: ${[...names.values()].flat().join(', ')}`);
