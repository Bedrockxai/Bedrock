// Runs every check. Things that do not depend on each other run at the same time. The browser tests come last and alone,
// because they and the unit tests use two workers each, and more than two would be too much for a small machine.
//   node scripts/check.mjs           everything
//   node scripts/check.mjs --quick   without the browser tests
import { spawn } from 'node:child_process';

const quick = process.argv.includes('--quick');

function run(name, command, args) {
  const started = Date.now();
  return new Promise((done) => {
    let out = '';
    const child = spawn(process.execPath, [command, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => {
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      const summary = out.split('\n').map((l) => l.trim()).filter((l) => /^(Tests|Test Files)\s|\d+ (passed|failed)|^(ok|OVER)\s/.test(l)).join('\n     ');
      console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${name} (${seconds} s)${summary ? `\n     ${summary}` : ''}`);
      if (code !== 0) console.log(out.slice(-6000));
      done(code === 0);
    });
  });
}

const bin = (path) => `node_modules/${path}`;
const steps = [
  [['types and WXT files', bin('wxt/bin/wxt.mjs'), ['prepare']]],
  [
    ['lint', bin('oxlint/bin/oxlint'), ['.']],
    ['types', bin('typescript/bin/tsc'), ['--noEmit']],
    ['build', 'scripts/build-all.mjs', ['--test']],
    ['test pages', 'scripts/build-pages.mjs', []],
  ],
  [
    ['unit tests and coverage', bin('vitest/vitest.mjs'), ['run', '--maxWorkers=2', '--coverage']],
    ['size', 'scripts/check-size.mjs', []],
    ['bundle', 'scripts/check-bundle.mjs', []],
  ],
  ...(quick ? [] : [[['browser tests', bin('@playwright/test/cli.js'), ['test']]]]),
];

for (const step of steps) {
  const results = await Promise.all(step.map((s) => run(...s)));
  if (results.includes(false)) process.exit(1);
}
