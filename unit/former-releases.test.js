// A reader of release 1.1.2 gets the new index.html with whatever the cache of that release holds
// under the same address, because its worker looks a file up by the whole address. These tests
// keep the new page away from the script and the style sheets of that release.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));

// The addresses that the worker of 1.1.2 has in its cache, and the SHA-256 of the files that the
// page still asks for under them, as they are in the tag v1.1.2.
//
// Before one of these files may change, give it a new address everywhere: a query, such as
// "puzzles.js?v=2" in the import of src/app.js, in the list of sw.js and in the tests that load
// it. Then remove it from this list. A new digest here would hide the mix of two releases.
const KEPT = {
  'assets/icons/icon-192.png': 'c9e6e589f3b1965de8e4f200394389fe4551f2bf860984ec3480ec589d3ae7b8',
  'assets/icons/icon-512.png': '8c6183c24e2f6f3f940bf5288241a1a7618d6dc5e59947e31fce2babef965684',
  'assets/screenshots/gameplay.png': '6af22f359713dbec49cf382085df37c6533346a49d6748360af54df01f388b1a',
  'manifest.webmanifest': '746fef8d40eaa87058810873f13dd888efe7aa8014ae737c8ca5312176b5d464',
  'src/puzzles.js': 'd75c3bda7d79b182335113a2c5d1668305080ae8d9945798bdb19fa618218bdd',
};
const REPLACED = ['src/app.js', 'src/styles.css', 'src/professional.css'];

// A clone may hold a text with CRLF line ends. The site serves it with LF.
function digestOf(path) {
  const bytes = read(path);
  const served = path.endsWith('.png')
    ? bytes
    : Buffer.from(bytes.toString('latin1').replaceAll('\r\n', '\n'), 'latin1');
  return createHash('sha256').update(served).digest('hex');
}

test('the page asks for its script and its style sheets under addresses that 1.1.2 does not hold', () => {
  const page = read('index.html').toString('utf8');
  const addresses = [...page.matchAll(/\s(?:href|src)="([^"]+\.(?:js|css)[^"]*)"/g)].map((match) => match[1]);
  assert.deepEqual(addresses.map((address) => address.split('?')[0]).sort(), [...REPLACED].sort());
  for (const address of addresses) {
    assert.match(address, /\?v=\d+$/, address);
  }
});

for (const [path, digest] of Object.entries(KEPT)) {
  test(`${path} is the file of release 1.1.2, which may answer for it`, () => {
    assert.equal(digestOf(path), digest, `${path} has changed: give it a new address first`);
  });
}
