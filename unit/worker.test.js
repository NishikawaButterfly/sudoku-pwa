import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { readWorker, storedFiles } from '../tools/cache-name.js';

const ROOT = new URL('../', import.meta.url);
const FOLDER = fileURLToPath(ROOT);
const SITE = 'https://page.test/';
const read = (path) => readFileSync(new URL(path, ROOT), 'utf8');

// The whole address of a reference, with its query, or null for an address of another site.
function addressOf(reference, from = SITE) {
  const url = new URL(reference, from);
  return url.origin === new URL(SITE).origin ? url.href : null;
}

// The path from the root of the repository.
const pathOf = (address) => new URL(address).pathname.slice(1) || 'index.html';

const REFERENCES = {
  html: (text) => [...text.matchAll(/\s(?:href|src)="([^"]+)"/g)].map((match) => match[1]),
  js: (text) => [...text.matchAll(/\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]),
  css: (text) => [...text.matchAll(/(?:url\(\s*|@import\s+)['"]?([^'")\s]+)/g)].map((match) => match[1]),
  webmanifest: (text) => {
    const { start_url: start, icons, screenshots } = JSON.parse(text);
    return [start, ...[...icons, ...screenshots].map(({ src }) => src)];
  },
};

// The page, every address that it names, and every address that those files name.
function addressesOfThePage() {
  const addresses = new Set([addressOf('./index.html')]);
  for (const address of addresses) {
    const path = pathOf(address);
    const references = REFERENCES[path.split('.').pop()]?.(read(path)) ?? [];
    for (const named of references.map((reference) => addressOf(reference, address))) {
      // A link to a place in the page, such as #main, is the page.
      if (named) addresses.add(named.split('#')[0]);
    }
  }
  return [...addresses];
}

const storedAddresses = () => new Set(readWorker(FOLDER).list.map((file) => addressOf(file)));

// The worker looks an address up as it is, so a query that differs is a file that is missing.
test('the worker stores every address that the page asks for', () => {
  const stored = storedAddresses();
  const addresses = addressesOfThePage();

  // One file of each kind, so that a search that finds nothing does not pass.
  const paths = addresses.map(pathOf);
  for (const known of ['src/styles.css', 'src/app.js', 'src/i18n.js', 'src/puzzles.js', 'assets/icons/icon-512.png']) {
    assert.ok(paths.includes(known), `${known} was not found in the page`);
  }
  assert.deepEqual(addresses.filter((address) => !stored.has(address)), []);
});

// The script puts these addresses together, so they do not stand in it as text.
test('the worker stores the file of each language', async () => {
  const { LANGUAGES, languageFileOf } = await import('../src/i18n.js');
  const stored = storedAddresses();
  assert.ok(LANGUAGES.length > 0);
  assert.deepEqual(
    LANGUAGES.map(({ code }) => languageFileOf(code)).filter((file) => !stored.has(addressOf(file))),
    [],
  );
});

test('the worker stores nothing that the page does not ask for', async () => {
  const { LANGUAGES, languageFileOf } = await import('../src/i18n.js');
  const asked = new Set([
    ...addressesOfThePage(),
    ...LANGUAGES.map(({ code }) => addressOf(languageFileOf(code))),
  ]);
  assert.deepEqual([...storedAddresses()].filter((address) => !asked.has(address)), []);
});

// Each address is looked up in the cache as it is, so the page needs both of its own.
test('the worker stores the page under both of its addresses', () => {
  const { list } = readWorker(FOLDER);
  assert.deepEqual(
    list.filter((address) => pathOf(addressOf(address)) === 'index.html'),
    ['./', './index.html'],
  );
});

test('every file that the worker stores exists', () => {
  assert.deepEqual(storedFiles(FOLDER).filter((file) => !existsSync(new URL(file, ROOT))), []);
});
