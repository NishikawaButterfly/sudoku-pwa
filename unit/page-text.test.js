// Every sentence of the page comes from a language file. These tests read the page and its scripts
// as text and refuse a sentence that stands in them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const SCRIPTS = ['src/app.js', 'src/i18n.js', 'sw.js'];

// The sentences that a script may hold, each with its reason.
const SENTENCES_OF_A_SCRIPT = {
  // Without the English file there is no other place that this sentence could come from.
  'The text of the page could not be loaded. Reload the page.': 'src/app.js',
};

// Words with a capital that are not text of the page: names of keys, of classes and of an error.
const NAMES = new Set([
  'AbortError', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'Backspace', 'Delete', 'End',
  'Escape', 'Home', 'Tab',
]);

// The names of the languages stand in the selector, each one in its own language.
const LANGUAGE_NAMES = new Set([
  'English', 'Español', '简体中文', 'العربية', 'Deutsch', 'हिन्दी', 'ไทย', 'Polski', 'Français', 'Русский',
  '日本語',
]);

// The string literals of a script, without its comments. The fixed parts of a template count.
function stringsOf(script) {
  const token = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)"|`((?:\\.|[^`\\])*)`/g;
  const found = [];
  for (const [, single, double, template] of script.matchAll(token)) {
    if (template !== undefined) found.push(...template.split(/\$\{[^}]*\}/));
    else if (single !== undefined || double !== undefined) found.push(single ?? double);
  }
  return found.filter((text) => text.trim() !== '');
}

// Two words with a space between them, a word with a capital, or a letter of another script.
function readsAsText(text) {
  return /\p{L}{2,}[,.:;!?]?\s+\p{L}{2,}/u.test(text)
    || /^\s*[,.]?\s*\p{Lu}\p{Ll}+\b/u.test(text)
    || /[^\p{ASCII}]/u.test(text.replaceAll(/\p{Emoji}|\p{S}|\p{P}/gu, '')) && /\p{L}/u.test(text);
}

// A sentence that is put together from a translation and a word of the script. The word can be
// too short to read as text: `now ${t('game.saved')}`.
function gluedTexts(script) {
  const call = String.raw`\b(?:t|sentenceOf|levelName|listOf|translator\.(?:t|plural))\(`;
  const code = script.replaceAll(/^\s*\/\/.*$/gm, '');
  const templates = (code.match(/`(?:\\.|[^`\\])*`/g) ?? []).filter((template) => (
    new RegExp(String.raw`\$\{\s*${call}`).test(template)
    && /\p{L}/u.test(template.slice(1, -1).replaceAll(/\$\{[^}]*\}/g, ''))
  ));
  const sums = code.match(new RegExp(String.raw`\+\s*${call}[^\n]*|${call}[^()\n]*\)\s*\+[^\n]*`, 'g')) ?? [];
  return [...templates, ...sums];
}

test('the search finds a word that is joined to a translation', () => {
  for (const script of [
    'a = `now ${t(key)}`;', 'a = `${levelName(level)} game`;', "a = 'now ' + t(key);", "a = t(key) + ' now';",
  ]) {
    assert.equal(gluedTexts(script).length, 1, script);
  }
  for (const script of ['a = `level.${level}`;', 'a = `${t(key)}: ${t(other)}`;', 'a = t(key);', 'a = format(key) + 1;']) {
    assert.deepEqual(gluedTexts(script), [], script);
  }
});

for (const path of SCRIPTS) {
  test(`${path} joins no word to a translation`, () => {
    assert.deepEqual(gluedTexts(read(path)), []);
  });
}

test('the search finds the literals of a script and tells a sentence from a name', () => {
  const script = `
    // A comment with 'a quoted sentence' in it.
    const a = 'Copied to clipboard'; const b = "Hint"; const c = \`Row \${row}, column \${column}\`;
    const d = 'src/app.js?v=2';
  `;
  assert.deepEqual(stringsOf(script), ['Copied to clipboard', 'Hint', 'Row ', ', column ', 'src/app.js?v=2']);
  for (const text of ['Copied to clipboard', 'Hint', 'Row ', 'Filas', 'कक्ष']) {
    assert.equal(readsAsText(text), true, text);
  }
  for (const text of ['data-i18n', '.cell', 'src/app.js?v=2', 'toast.hint', 'aria-label', '▶', '']) {
    assert.equal(readsAsText(text), false, text);
  }
});

for (const path of SCRIPTS) {
  test(`${path} holds no sentence of the page`, () => {
    const left = stringsOf(read(path)).filter((text) => (
      readsAsText(text)
      && SENTENCES_OF_A_SCRIPT[text] !== path
      && !NAMES.has(text)
      && !(path === 'src/i18n.js' && LANGUAGE_NAMES.has(text))
    ));
    assert.deepEqual(left, []);
  });
}

test('each sentence that a script may hold is in it once', () => {
  for (const [sentence, path] of Object.entries(SENTENCES_OF_A_SCRIPT)) {
    assert.equal(stringsOf(read(path)).filter((text) => text === sentence).length, 1, sentence);
  }
});

test('no script writes a text as markup', () => {
  for (const path of SCRIPTS) {
    assert.doesNotMatch(read(path), /innerHTML|outerHTML|insertAdjacentHTML|document\.write/, path);
  }
});

// The title, the description and the og tags are in the head, for a program that does not run the
// script. The sentence for a browser without scripts is the only one of the body.
test('index.html holds no sentence but the one for a browser without scripts', () => {
  const body = read('index.html').match(/<body[^>]*>([\s\S]*)<\/body>/)[1];
  const plain = body.match(/<noscript>([^<]*)<\/noscript>/);
  assert.equal(plain?.[1], 'This game requires JavaScript.');

  const tags = body.replace(plain[0], '').replaceAll(/<!--[\s\S]*?-->/g, '');
  const texts = tags.split(/<[^>]*>/).map((text) => text.trim()).filter((text) => /\p{L}/u.test(text));
  assert.deepEqual(texts, []);
  const attributes = [...tags.matchAll(/\s(?:aria-label|aria-description|aria-valuetext|title|alt|placeholder)="[^"]*"/g)];
  assert.deepEqual(attributes.map(([attribute]) => attribute.trim()), []);
});

test('the title and the descriptions of the page stay in English', () => {
  const head = read('index.html').match(/<head>([\s\S]*)<\/head>/)[1];
  assert.match(head, /<title>Sudoku Instant<\/title>/);
  assert.match(head, /name="description" content="An accessible Sudoku PWA with six levels, /);
  assert.match(head, /property="og:description" content="A fast, installable Sudoku game /);
});

const keysOf = (messages) => new Set(Object.keys(messages).map((key) => key.split('#')[0]));

// The entries that index.html names, and every literal of the script that is the name of an entry.
function keysInUse(known) {
  const page = [...read('index.html').matchAll(/\sdata-i18n="([^"]+)"/g)].map((match) => match[1]);
  const labels = [...read('index.html').matchAll(/\sdata-i18n-attr="[a-z-]+:([^"]+)"/g)].map((match) => match[1]);
  const script = stringsOf(read('src/app.js')).filter((text) => known.has(text));
  return { named: [...page, ...labels], used: new Set([...page, ...labels, ...script]) };
}

test('every entry that index.html names is in the English file', () => {
  const known = keysOf(JSON.parse(read('src/locales/en.json')));
  const { named } = keysInUse(known);
  assert.ok(named.length > 20);
  assert.deepEqual(named.filter((key) => !known.has(key)), []);
});

test('every name of an entry in the script is in the English file', () => {
  const known = keysOf(JSON.parse(read('src/locales/en.json')));
  const areas = new Set([...known].map((key) => key.split('.')[0]));
  const names = stringsOf(read('src/app.js'))
    .filter((text) => /^[a-z]+(\.[a-z_]+)+$/.test(text) && areas.has(text.split('.')[0]));
  assert.ok(names.length > 30);
  assert.deepEqual(names.filter((name) => !known.has(name)), []);
});

test('every entry of the English file is in use', async () => {
  const { PUZZLES } = await import('../src/puzzles.js');
  const known = keysOf(JSON.parse(read('src/locales/en.json')));
  const { used } = keysInUse(known);
  // The script puts the name of a level together from the identifier of the level.
  for (const level of Object.keys(PUZZLES)) {
    assert.ok(known.has(`level.${level}`), level);
    used.add(`level.${level}`);
  }
  assert.deepEqual([...known].filter((key) => !used.has(key)), []);
});
