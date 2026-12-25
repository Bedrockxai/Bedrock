// Looks through the finished packages for things that must never be in them. Run after a build.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const FORBIDDEN = [
  ['a provider key', /gsk_[A-Za-z0-9_-]{30,}|sk-or-v1-[a-f0-9]{40,}|hf_[A-Za-z0-9]{25,}|sk-(?:live|test|proj|ant)-[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{35}|rzp_live_[A-Za-z0-9]{10,}/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['a sign-in token', /eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}/],
  ['eval', /(?<![\w$.])eval\s*\(/],
  ['new Function', /new\s+Function\s*\(/],
  ['a script from another address', /<script[^>]+src=["'](?:https?:)?\/\/|importScripts\(\s*["']https?:|import\(\s*["']https?:/],
  ['a source map', /sourceMappingURL=/],
  ['an address on this machine', /127\.0\.0\.1|localhost/],
  ['the test build', /tests\/|mock-api|__TEST_BUILD__/],
  ['the check of real sites', /check\.html|checker\.js|check build/i],
];

let bad = 0;
for (const browser of ['chrome', 'edge', 'firefox', 'safari']) {
  const dir = `.output/${browser}-mv3`;
  if (!existsSync(dir)) {
    console.error(`Build first: ${dir} is missing`);
    process.exit(1);
  }
  const before = bad;
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
  for (const file of files) {
    if (file.endsWith('.map')) {
      console.error(`${file}: a source map`);
      bad++;
    }
    if (!/\.(js|html|css|json)$/.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    for (const [name, pattern] of FORBIDDEN) {
      const hit = pattern.exec(text);
      if (!hit) continue;
      console.error(`${file}: ${name}: ...${text.slice(Math.max(0, hit.index - 40), hit.index + 60).replace(/\s+/g, ' ')}...`);
      bad++;
    }
  }
  console.log(`${bad === before ? 'ok  ' : 'BAD '} ${browser}: ${files.length} files`);
}
process.exit(bad ? 1 : 0);
