import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const unix = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const HEAD = /^\/\/ @ts-nocheck[^\n]*\n\/\*\*\n \* A copy[^\n]*\n \* Source: (\S+) of ([^,]+), [^\n]+\n \* sha256: ([0-9a-f]{64})\n \*\/\n/;

/** Not in our own list, but parts of them are in the packages. `wxt` comes without its licence, the other half has it. */
const INSIDE = ['scheduler', '@wxt-dev/browser', 'tailwindcss'];

describe('public/licenses.txt', () => {
  const text = unix('public/licenses.txt');
  const { dependencies } = JSON.parse(unix('package.json')) as { dependencies: Record<string, string> };

  it.each([...Object.keys(dependencies), ...INSIDE])('has the licence of %s', (name) => {
    const folder = `node_modules/${name}`;
    const { version } = JSON.parse(unix(`${folder}/package.json`)) as { version: string };
    expect(text).toContain(`${name} ${version}`);
    expect(text).toContain(unix(`${folder}/LICENSE`).trim());
  });

  it('has our own', () => {
    expect(text).toContain(unix('../LICENSE').trim());
  });
});

describe.each(readdirSync('src/vendor'))('src/vendor/%s', (name) => {
  const text = unix(`src/vendor/${name}`);
  const [head = '', source = '', of = '', hash = ''] = HEAD.exec(text) ?? [];
  const body = text.slice(head.length);

  it('was not changed here', () => {
    expect(createHash('sha256').update(body).digest('hex')).toBe(hash);
  });

  it('is the same as its source', () => {
    // The app is not in this repository. scripts/sync-copies.mjs --check compares it on a machine that has it
    if (of === 'the website') expect(unix(`../${source}`)).toBe(body);
    else expect(of).toBe('the Bedrock app');
  });
});
