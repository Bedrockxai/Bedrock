import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const newest = (path: string): number => {
  const stat = statSync(path);
  if (!stat.isDirectory()) return stat.mtimeMs;
  return Math.max(0, ...readdirSync(path).filter((name) => name !== 'dist').map((name) => newest(join(path, name))));
};

const BUILDS = [
  { made: '.output/chrome-mv3-test/manifest.json', from: ['src', 'entrypoints', 'public', 'wxt.config.ts', 'package-lock.json'], how: 'node scripts/build-all.mjs --only-test' },
  { made: '.output/firefox-mv3-test/manifest.json', from: ['src', 'entrypoints', 'public', 'wxt.config.ts', 'package-lock.json'], how: 'node scripts/build-all.mjs --only-test' },
  { made: 'tests/pages/dist/pages/react.html', from: ['tests/pages', 'package-lock.json'], how: 'node scripts/build-pages.mjs' },
];

/** A test of an old build says nothing about the code. Stops with the command that helps. */
export function checkFresh() {
  for (const { made, from, how } of BUILDS) {
    if (!existsSync(made)) throw new Error(`${made} is missing. Run: ${how}`);
    const built = statSync(made).mtimeMs;
    const changed = from.filter((path) => newest(path) > built);
    if (changed.length) throw new Error(`${made} is older than ${changed.join(', ')}. Run: ${how}`);
  }
}
