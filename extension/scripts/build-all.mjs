// Builds every version in one go, two at a time.
//   (nothing)     the four versions for the stores
//   --test        those and the versions that the browser tests load
//   --only-test   only the versions that the browser tests load
//   --check       only the versions with which a person tries real sites (docs/TEST_MATRIX.md)
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const STORE = ['chrome', 'edge', 'firefox', 'safari'].map((browser) => [browser]);
const TEST = ['chrome', 'firefox'].map((browser) => [browser, 'test']);
const CHECK = ['chrome', 'firefox'].map((browser) => [browser, 'check']);

const [first, browser, mode] = process.argv.slice(2);
if (first === '--one') {
  const { build } = await import('wxt');
  const nothing = () => undefined;
  // Only problems are printed
  const logger = { debug: nothing, log: nothing, info: nothing, success: nothing, warn: console.warn, error: console.error, fatal: console.error, level: 1 };
  await build({ browser, ...(mode ? { mode } : {}), logger });
  process.exit();
}

const args = process.argv.slice(2);
const wrong = args.filter((a) => !['--test', '--only-test', '--check'].includes(a));
if (wrong.length) {
  console.error(`Unknown option: ${wrong.join(' ')}`);
  process.exit(1);
}
const jobs = args.includes('--check') ? CHECK : args.includes('--only-test') ? TEST : args.includes('--test') ? [...STORE, ...TEST] : STORE;

/** Each build has a process of its own, because WXT keeps its settings for the whole process. */
function run([name, kind]) {
  const started = Date.now();
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--one', name, ...(kind ? [kind] : [])], { stdio: ['ignore', 'pipe', 'pipe'] });
  let said = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (said += chunk));
  return new Promise((done) => {
    child.on('exit', (code) => {
      const title = `${name}${kind ? ` (${kind})` : ''}`;
      // A warning usually means that something was left out of the build, so it does not pass
      const warnings = said.split('\n').filter((line) => /\bwarn/i.test(line));
      const good = code === 0 && !warnings.length;
      console.log(good ? `${title}: ${((Date.now() - started) / 1000).toFixed(1)} s` : `${title} FAILED\n${code === 0 ? warnings.join('\n') : said}`);
      if (!good) process.exitCode = 1;
      done();
    });
  });
}

const waiting = [...jobs];
await Promise.all(
  [1, 2].map(async () => {
    for (let job = waiting.shift(); job; job = waiting.shift()) await run(job);
  }),
);
