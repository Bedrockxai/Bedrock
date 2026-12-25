// Makes the files for the stores: node scripts/package.mjs
//   .output/bedrock-<version>-chrome.zip, -edge.zip, -firefox.zip and -sources.zip (Mozilla wants the source as well)
//
// With --verify it also does what a reviewer at Mozilla does: unpacks the source into an empty folder, builds it there
// and compares the result with the package, file by file.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

const OUT = resolve('.output');
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const zip = (kind, folder = OUT) => join(folder, `bedrock-${version}-${kind}.zip`);
const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

function run(command, args, cwd) {
  return new Promise((done, fail) => {
    // On Windows npm is a script and not a program
    const [program, all] = command === 'npm' && process.platform === 'win32' ? ['cmd.exe', ['/d', '/c', command, ...args]] : [command, args];
    const child = spawn(program, all, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let said = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (said += chunk));
    child.on('error', fail);
    child.on('exit', (code) => (code === 0 ? done(said) : fail(new Error(`${command} ${args.join(' ')} failed\n${said.slice(-3000)}`))));
  });
}

/** Windows brings a tar that knows zip files. Other systems have unzip. */
function unpack(file, folder) {
  mkdirSync(folder, { recursive: true });
  return process.platform === 'win32' ? run(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', file, '-C', folder]) : run('unzip', ['-q', file, '-d', folder]);
}

const filesIn = (folder) =>
  new Map(
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => join(f.parentPath, f.name))
      .map((path) => [relative(folder, path).replaceAll('\\', '/'), hash(path)]),
  );

const pack = (browser, cwd) => run(process.execPath, ['node_modules/wxt/bin/wxt.mjs', 'zip', '-b', browser], cwd);
for (const browser of ['chrome', 'edge', 'firefox']) await pack(browser, process.cwd());

if (process.argv.includes('--verify')) {
  const place = mkdtempSync(join(tmpdir(), 'bedrock-package-'));
  try {
    const source = join(place, 'source');
    await unpack(zip('sources'), source);
    await run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], source);
    await pack('firefox', source);
    await unpack(zip('firefox'), join(place, 'ours'));
    await unpack(zip('firefox', join(source, '.output')), join(place, 'theirs'));
    const [ours, theirs] = [filesIn(join(place, 'ours')), filesIn(join(place, 'theirs'))];
    const different = [...new Set([...ours.keys(), ...theirs.keys()])].filter((name) => ours.get(name) !== theirs.get(name));
    if (!ours.size || different.length) throw new Error(`Built from the source, these files are different: ${different.join(', ')}`);
    console.log(`Built again from the source zip: all ${ours.size} files are the same.\n`);
  } finally {
    rmSync(place, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

for (const kind of ['chrome', 'edge', 'firefox', 'sources']) {
  const path = zip(kind);
  console.log(`${relative(process.cwd(), path)}  ${(readFileSync(path).length / 1024).toFixed(0)} KB  sha256 ${hash(path)}`);
}

// Nobody should send something to a store without knowing this
const untested = readFileSync('docs/TEST_MATRIX.md', 'utf8')
  .split('\n')
  .map((line) => line.split('|').map((cell) => cell.trim()))
  .filter(([, , state, chrome]) => state === 'New chat' && chrome === 'not tested')
  .map(([, site]) => site);
if (untested.length) console.log(`\nNobody has tried Bedrock yet on: ${untested.join(', ')}. Do that first (docs/TEST_MATRIX.md, "Trying a site yourself").`);
