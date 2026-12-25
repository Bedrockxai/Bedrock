// Measures the packages against the budgets of the brief. Run after a build. Fails when one is over.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const dir = process.argv[2] ?? '.output/chrome-mv3';
const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
const gz = (path) => gzipSync(readFileSync(path), { level: 9 }).length;

/** Every script a page loads before it can be used: its own tags and everything those import directly. */
function firstLoad(html) {
  const seen = new Set();
  const visit = (path) => {
    if (seen.has(path)) return;
    seen.add(path);
    for (const m of readFileSync(path, 'utf8').matchAll(/(?:from|import)\s*["'](\.[^"']+\.js)["']/g)) visit(join(path, '..', m[1]));
  };
  for (const m of readFileSync(join(dir, html), 'utf8').matchAll(/(?:src|href)="\/([^"]+\.js)"/g)) visit(join(dir, m[1]));
  return [...seen].reduce((sum, path) => sum + gz(path), 0);
}

const KB = 1024;
const rows = [
  ['Script in the page (gzip)', gz(join(dir, 'content-scripts/sites.js')), 25 * KB],
  ['Panel, first load (gzip)', firstLoad('sidepanel.html'), 180 * KB],
  ['Whole package (gzip, about the zip)', files.reduce((sum, f) => sum + (/\.(png|woff2)$/.test(f) ? statSync(f).size : gz(f)), 0), 2048 * KB],
];
let failed = false;
for (const [name, size, limit] of rows) {
  const ok = size <= limit;
  failed ||= !ok;
  console.log(`${ok ? 'ok  ' : 'OVER'} ${name}: ${(size / KB).toFixed(1)} KB of ${limit / KB} KB`);
}
process.exit(failed ? 1 : 0);
