import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the package, its lock and the changelog state the same version', () => {
  const { version } = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  // The first heading with a date: the last release.
  const release = read('CHANGELOG.md').match(/^## \[([\d.]+)\] - \d{4}-\d{2}-\d{2}$/m);

  assert.deepEqual([lock.version, lock.packages[''].version, release?.[1]], [version, version, version]);
});
