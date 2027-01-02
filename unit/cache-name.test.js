import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { cacheNameOf, readWorker, storedFiles, writeCacheName } from '../tools/cache-name.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const FILES = storedFiles(ROOT);

const isPicture = (file) => file.endsWith('.png');
const toLf = (text) => text.replaceAll('\r\n', '\n');
const toCrlf = (text) => toLf(text).replaceAll('\n', '\r\n');

// A copy of the worker, its files and the command, which a test can change.
// The worker has LF line ends there, also when this clone has CRLF.
function copyOfThePage(t) {
  const root = mkdtempSync(join(tmpdir(), 'sudoku-pwa-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of ['package.json', 'tools', 'sw.js', ...FILES]) {
    cpSync(join(ROOT, name), join(root, name), { recursive: true });
  }
  const worker = readFileSync(join(root, 'sw.js'), 'latin1');
  writeFileSync(join(root, 'sw.js'), toLf(worker), 'latin1');
  return root;
}

// The bytes as latin1, so that a picture is written back as it was.
function change(root, file, edit) {
  const text = readFileSync(join(root, file), 'latin1');
  const changed = edit(text);
  assert.notEqual(changed, text, `The test did not change ${file}`);
  writeFileSync(join(root, file), changed, 'latin1');
}

function runScript(root, name, option = '') {
  const script = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts[name];
  assert.ok(script, `package.json has no script with the name ${name}`);
  return spawnSync(`${script} ${option}`, { cwd: root, encoding: 'utf8', shell: true });
}

test('the name of the cache in sw.js is the one of the present files', () => {
  assert.equal(
    readWorker(ROOT).name,
    cacheNameOf(ROOT),
    'The name of the cache in sw.js does not follow from the files of the page: run "npm run cache"',
  );
});

test('the name is the prefix of the former caches and a digest', () => {
  assert.match(cacheNameOf(ROOT), /^sudoku-instant-[0-9a-f]{16}$/);
});

test('a change of any one file changes the name', (t) => {
  const root = copyOfThePage(t);
  const names = new Set([cacheNameOf(root)]);
  for (const file of FILES) {
    change(root, file, (text) => `${text}\n`);
    names.add(cacheNameOf(root));
    cpSync(join(ROOT, file), join(root, file));
  }
  assert.equal(names.size, FILES.length + 1);
  assert.equal(cacheNameOf(root), cacheNameOf(ROOT));
});

test('two files that exchange their contents change the name', (t) => {
  const root = copyOfThePage(t);
  cpSync(join(ROOT, 'src/styles.css'), join(root, 'src/professional.css'));
  cpSync(join(ROOT, 'src/professional.css'), join(root, 'src/styles.css'));
  assert.notEqual(cacheNameOf(root), cacheNameOf(ROOT));
});

test('a file that joins or leaves the list changes the name', (t) => {
  const joined = copyOfThePage(t);
  writeFileSync(join(joined, 'src/more.js'), '');
  change(joined, 'sw.js', (text) => text.replace("  './src/puzzles.js',\n", "$&  './src/more.js',\n"));
  assert.deepEqual(storedFiles(joined), [...FILES, 'src/more.js'].sort());

  const left = copyOfThePage(t);
  change(left, 'sw.js', (text) => text.replace("  './src/puzzles.js',\n", ''));
  assert.deepEqual(storedFiles(left), FILES.filter((file) => file !== 'src/puzzles.js'));

  assert.equal(new Set([ROOT, joined, left].map(cacheNameOf)).size, 3);
});

test('CRLF line ends in the texts do not change the name', (t) => {
  const root = copyOfThePage(t);
  for (const file of ['sw.js', ...FILES.filter((name) => !isPicture(name))]) {
    writeFileSync(join(root, file), toCrlf(readFileSync(join(root, file), 'latin1')), 'latin1');
    assert.ok(readFileSync(join(root, file), 'latin1').includes('\r\n'), `${file} has no CRLF`);
  }
  assert.equal(cacheNameOf(root), cacheNameOf(ROOT));
});

test('a picture is read as it is, also where its bytes look like a line end', (t) => {
  for (const picture of FILES.filter(isPicture)) {
    const root = copyOfThePage(t);
    change(root, picture, (text) => text.replace('\r\n', '\n'));
    assert.notEqual(cacheNameOf(root), cacheNameOf(ROOT), picture);
  }
});

test('a file of a type that is not known is refused', (t) => {
  const root = copyOfThePage(t);
  writeFileSync(join(root, 'src/more.bin'), '');
  change(root, 'sw.js', (text) => text.replace("'./src/puzzles.js'", "'./src/more.bin'"));
  assert.throws(() => cacheNameOf(root), /src\/more\.bin/);
});

test('a worker without the line of the name is refused', (t) => {
  const root = copyOfThePage(t);
  change(root, 'src/app.js', (text) => `${text}\n`);
  change(root, 'sw.js', (text) => text.replace('const CACHE_NAME =', 'var CACHE_NAME ='));
  assert.throws(() => writeCacheName(root), /0 lines with the name of the cache/);
});

for (const [ends, edit] of [['LF', toLf], ['CRLF', toCrlf]]) {
  test(`the command changes the line of the name alone, with ${ends} line ends`, (t) => {
    const root = copyOfThePage(t);
    const worker = () => readFileSync(join(root, 'sw.js'), 'latin1');
    writeFileSync(join(root, 'sw.js'), edit(worker()), 'latin1');
    change(root, 'src/app.js', (text) => `${text}\n`);
    const former = worker();

    const stale = runScript(root, 'cache:check');
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /npm run cache/);
    assert.equal(worker(), former);

    assert.equal(runScript(root, 'cache').status, 0);
    const written = worker();
    assert.equal(readWorker(root).name, cacheNameOf(root));
    const lines = former.split('\n');
    const changed = written.split('\n').filter((line, index) => line !== lines[index]);
    assert.equal(written.split('\n').length, lines.length);
    assert.equal(changed.length, 1);
    assert.match(changed[0], /^const CACHE_NAME = /);

    assert.equal(runScript(root, 'cache:check').status, 0);
    assert.equal(runScript(root, 'cache').status, 0);
    assert.equal(worker(), written);
  });
}

test('the command refuses an option that it does not know', (t) => {
  const root = copyOfThePage(t);
  change(root, 'src/app.js', (text) => `${text}\n`);
  const former = readFileSync(join(root, 'sw.js'), 'utf8');
  assert.equal(runScript(root, 'cache', '--chekc').status, 2);
  assert.equal(readFileSync(join(root, 'sw.js'), 'utf8'), former);
});
