// Builds every version in one go.
//   (nothing)     the four versions for the stores
//   --test        those and the versions that the browser tests load
//   --only-test   only the versions that the browser tests load
import { build } from 'wxt';

const STORE = ['chrome', 'edge', 'firefox', 'safari'].map((browser) => ({ browser }));
const TEST = ['chrome', 'firefox'].map((browser) => ({ browser, mode: 'test' }));

const known = new Set(['--test', '--only-test']);
const args = process.argv.slice(2);
const wrong = args.filter((a) => !known.has(a));
if (wrong.length) {
  console.error(`Unknown option: ${wrong.join(' ')}`);
  process.exit(1);
}
const jobs = args.includes('--only-test') ? TEST : args.includes('--test') ? [...STORE, ...TEST] : STORE;

for (const job of jobs) {
  const started = Date.now();
  await build({ ...job, logger: quiet() });
  console.log(`${job.browser}${job.mode ? ` (${job.mode})` : ''}: ${((Date.now() - started) / 1000).toFixed(1)} s`);
}

/** Only problems are printed. */
function quiet() {
  const nothing = () => undefined;
  return { debug: nothing, log: nothing, info: nothing, success: nothing, warn: console.warn, error: console.error, fatal: console.error, level: 1 };
}
