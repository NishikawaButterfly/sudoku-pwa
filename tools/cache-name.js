import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { createContext, runInContext } from 'node:vm';

const WORKER = 'sw.js';
const TEXTS = ['.css', '.html', '.js', '.json', '.webmanifest'];
const PICTURES = ['.png'];
const DIGEST_LENGTH = 16;
const NAME = /(?<=^const CACHE_NAME = `\$\{CACHE_PREFIX\})[^`]*(?=`;$)/gm;

// What the worker in a folder says: the prefix and the name of its cache, and the list of its files.
export function readWorker(root) {
  const context = createContext({ self: { addEventListener() {} } });
  runInContext(readFileSync(join(root, WORKER), 'utf8'), context);
  const [prefix, name, list] = runInContext('[CACHE_PREFIX, CACHE_NAME, APP_SHELL]', context);
  return { prefix, name, list: [...list] };
}

// The path of each file in the list, once and in the order of the code units.
// The addresses ./ and ./index.html are one file.
export function storedFiles(root) {
  const paths = readWorker(root).list
    .map((address) => new URL(address, 'https://page.test/').pathname.slice(1) || 'index.html');
  return [...new Set(paths)].sort();
}

// A clone may hold a text with CRLF line ends. The site serves it with LF.
function readAsServed(root, file) {
  const bytes = readFileSync(join(root, file));
  const type = extname(file);
  if (PICTURES.includes(type)) return bytes;
  if (TEXTS.includes(type)) return Buffer.from(bytes.toString('latin1').replaceAll('\r\n', '\n'), 'latin1');
  throw new Error(`Add the type of ${file} to the texts or to the pictures in tools/cache-name.js`);
}

// The prefix, and the start of the SHA-256 of all the files: for each one its path, its length in
// bytes and its content, with a zero byte after the path and after the length.
export function cacheNameOf(root) {
  const hash = createHash('sha256');
  for (const file of storedFiles(root)) {
    const content = readAsServed(root, file);
    hash.update(`${file}\0${content.length}\0`).update(content);
  }
  return `${readWorker(root).prefix}${hash.digest('hex').slice(0, DIGEST_LENGTH)}`;
}

// Returns whether the name in the worker had to change.
export function writeCacheName(root) {
  const name = cacheNameOf(root);
  const { prefix, name: former } = readWorker(root);
  if (name === former) return false;

  const path = join(root, WORKER);
  const text = readFileSync(path, 'utf8');
  const places = text.match(NAME)?.length ?? 0;
  if (places !== 1) throw new Error(`${WORKER} has ${places} lines with the name of the cache instead of one`);
  writeFileSync(path, text.replace(NAME, name.slice(prefix.length)));
  return true;
}
