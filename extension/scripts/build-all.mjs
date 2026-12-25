// Builds every version in one go. --test also builds the versions that the browser tests load.
import { build } from 'wxt';

const jobs = ['chrome', 'edge', 'firefox', 'safari'].map((browser) => ({ browser }));
if (process.argv.includes('--test')) jobs.push({ browser: 'chrome', mode: 'test' }, { browser: 'firefox', mode: 'test' });
if (process.argv.includes('--only-test')) jobs.splice(0, 4);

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
