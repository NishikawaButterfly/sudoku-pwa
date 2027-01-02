import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { readWorker, storedFiles } from '../tools/cache-name.js';

const ROOT = new URL('../', import.meta.url);
const FOLDER = fileURLToPath(ROOT);
const read = (path) => readFileSync(new URL(path, ROOT), 'utf8');

// The path from the root of the repository, or null for an address of another site.
function pathOf(reference, from = '') {
  const url = new URL(reference, new URL(from, 'https://page.test/'));
  return url.origin === 'https://page.test' ? url.pathname.slice(1) || 'index.html' : null;
}

const REFERENCES = {
  html: (text) => [...text.matchAll(/\s(?:href|src)="([^"]+)"/g)].map((match) => match[1]),
  js: (text) => [...text.matchAll(/\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]),
  css: (text) => [...text.matchAll(/(?:url\(\s*|@import\s+)['"]?([^'")\s]+)/g)].map((match) => match[1]),
  webmanifest: (text) => {
    const { start_url: start, icons, screenshots } = JSON.parse(text);
    return [start, ...[...icons, ...screenshots].map(({ src }) => src)];
  },
};

// The page, every file that it names, and every file that those name.
function filesOfThePage() {
  const files = new Set(['index.html']);
  for (const file of files) {
    const references = REFERENCES[file.split('.').pop()]?.(read(file)) ?? [];
    for (const path of references.map((reference) => pathOf(reference, file))) {
      if (path) files.add(path);
    }
  }
  return [...files];
}

test('the worker stores every file that the page asks for', () => {
  const stored = new Set(storedFiles(FOLDER));
  const files = filesOfThePage();

  // One file of each kind, so that a search that finds nothing does not pass.
  for (const known of ['src/styles.css', 'src/app.js', 'src/puzzles.js', 'assets/icons/icon-512.png']) {
    assert.ok(files.includes(known), `${known} was not found in the page`);
  }
  assert.deepEqual(files.filter((file) => !stored.has(file)), []);
});

// Each address is looked up in the cache as it is, so the page needs both of its own.
test('the worker stores the page under both of its addresses', () => {
  const { list } = readWorker(FOLDER);
  assert.deepEqual(list.filter((address) => pathOf(address) === 'index.html'), ['./', './index.html']);
});

test('every file that the worker stores exists', () => {
  assert.deepEqual(storedFiles(FOLDER).filter((file) => !existsSync(new URL(file, ROOT))), []);
});
