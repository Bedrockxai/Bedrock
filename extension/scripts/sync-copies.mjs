// Bedrock already has these files elsewhere. They are copied as they are and never changed here, so the extension
// cannot drift away from the website and the app without anyone noticing (tests/unit/copies.unit.ts).
//   node scripts/sync-copies.mjs           copies
//   node scripts/sync-copies.mjs --check   only says whether a source has changed
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const APP = resolve('../../bedrock-mobile');
const COPIES = [
  { from: 'src/lib/exportGenerators.ts', of: 'the website', base: resolve('..') },
  { from: 'src/lib/markdown.ts', of: 'the Bedrock app', base: APP },
  { from: 'src/lib/pace.ts', of: 'the Bedrock app', base: APP },
];

const check = process.argv.includes('--check');
let changed = 0;
for (const { from, of, base } of COPIES) {
  const source = resolve(base, from);
  const target = `src/vendor/${basename(from)}`;
  if (!existsSync(source)) {
    console.log(`skip ${from}: ${of} is not on this machine`);
    continue;
  }
  const text = readFileSync(source, 'utf8').replace(/\r\n/g, '\n');
  const hash = createHash('sha256').update(text).digest('hex');
  if (existsSync(target) && readFileSync(target, 'utf8').includes(hash)) {
    console.log(`same ${from}`);
    continue;
  }
  changed++;
  if (check) {
    console.log(`CHANGED ${from}`);
    continue;
  }
  // The app has no commits, so its copies are named by date
  const version = base === APP ? `as of ${new Date().toISOString().slice(0, 10)}` : `commit ${execFileSync('git', ['log', '-1', '--format=%h', '--', from], { cwd: base, encoding: 'utf8' }).trim()}`;
  const head = `// @ts-nocheck It is checked where it comes from.\n/**\n * A copy. Change the source, then run: node scripts/sync-copies.mjs\n * Source: ${from} of ${of}, ${version}\n * sha256: ${hash}\n */\n`;
  writeFileSync(target, head + text);
  console.log(`copied ${from}`);
}
process.exit(check && changed ? 1 : 0);
