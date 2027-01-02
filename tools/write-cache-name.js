import { fileURLToPath } from 'node:url';

import { cacheNameOf, readWorker, writeCacheName } from './cache-name.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const options = process.argv.slice(2);

if (options.some((option) => option !== '--check')) {
  console.error('Usage: npm run cache, or npm run cache:check');
  process.exitCode = 2;
} else if (options.length === 0) {
  const changed = writeCacheName(ROOT);
  console.log(`The cache in sw.js ${changed ? 'now has' : 'already had'} the name ${readWorker(ROOT).name}`);
} else if (readWorker(ROOT).name === cacheNameOf(ROOT)) {
  console.log(`The name of the cache in sw.js is current: ${cacheNameOf(ROOT)}`);
} else {
  console.error(`The name of the cache in sw.js is ${readWorker(ROOT).name} and has to be ${cacheNameOf(ROOT)}: run "npm run cache"`);
  process.exitCode = 1;
}
