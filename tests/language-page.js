// What the browser tests of the languages share: the languages, a game that shows each kind of
// cell, a walk through every view, and a reader of every text of the page.
import { expect } from '@playwright/test';

import { PUZZLES } from '../src/puzzles.js';

// The code, the name in the selector and the direction of each language, in the order of the selector.
export const LANGUAGES = [
  ['en', 'English', 'ltr'],
  ['es', 'Español', 'ltr'],
  ['zh-Hans', '简体中文', 'ltr'],
  ['ar', 'العربية', 'rtl'],
  ['de', 'Deutsch', 'ltr'],
  ['hi', 'हिन्दी', 'ltr'],
  ['th', 'ไทย', 'ltr'],
  ['pl', 'Polski', 'ltr'],
  ['fr', 'Français', 'ltr'],
  ['ru', 'Русский', 'ltr'],
  ['ja', '日本語', 'ltr'],
];
export const CODES = LANGUAGES.map(([code]) => code);
export const LANGUAGE_KEY = 'sudoku-instant.lang';
export const GAME_KEY = 'sudoku-instantaneo-state-v2';
export const LANGUAGE_FILES = '**/src/locales/*.json';

export const fileOf = (code) => `/src/locales/${code}.json`;

// The sentences of a language, as the site serves them.
export async function sentencesOf(page, code) {
  const response = await page.request.get(fileOf(code));
  expect(response.status(), `the file of ${code}`).toBe(200);
  return response.json();
}

// A game that release 1.1.2 could have saved. It has clues, right numbers, a wrong number, a cell
// with candidates and an empty one, and three right answers finish it.
export function unfinishedGame() {
  const item = PUZZLES.easy[0];
  const puzzle = [...item.p].map(Number);
  const solution = [...item.s].map(Number);
  const [wrong, noted, empty] = puzzle.flatMap((value, index) => (value ? [] : [index]));
  const values = [...solution];
  values[wrong] = solution[wrong] % 9 + 1;
  values[noted] = 0;
  values[empty] = 0;
  const notes = Array.from({ length: 81 }, () => []);
  notes[noted] = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((number) => number % 2 || number === solution[noted]);
  return {
    cells: { wrong, noted, empty },
    saved: {
      version: 3, level: 'easy', puzzle, solution, values, notes, elapsed: 2412, mistakes: 1, hints: 0,
    },
  };
}

// The storage is written from a file of the site that runs no script.
export async function store(page, entries) {
  await page.goto('/robots.txt');
  await page.evaluate((pairs) => {
    for (const [key, value] of pairs) localStorage.setItem(key, value);
  }, Object.entries(entries));
}

export const storeUnfinishedGame = (page) => (
  store(page, { [GAME_KEY]: JSON.stringify(unfinishedGame().saved) })
);

// The selector can be used from the moment that the page has its text.
export async function waitForText(page, code) {
  expect(await page.locator('#languageSelect').count(), 'the selector of the language').toBe(1);
  await expect(page.locator('#languageSelect')).toBeEnabled();
  if (code) await expect(page.locator('html')).toHaveAttribute('lang', code);
}

export async function finishGame(page) {
  const { cells, saved } = unfinishedGame();
  for (const index of Object.values(cells)) {
    await page.locator(`[data-index="${index}"]`).click();
    await page.keyboard.press(String(saved.solution[index]));
  }
  await expect(page.locator('#shareResultButton')).toBeVisible();
}

// Opens every view of the page in turn, and calls visit with the name of each one.
export async function visitEachView(page, address, visit) {
  await storeUnfinishedGame(page);
  await page.goto(address);
  await waitForText(page);
  await visit('menu');

  await page.locator('[data-level="master"]').click();
  await expect(page.locator('#replaceGameButton')).toBeEnabled();
  await visit('question');
  await page.locator('#keepGameButton').click();

  await page.locator('#continueButton').click();
  await expect(page.locator('.cell')).toHaveCount(81);
  await visit('game');

  await page.locator('#pauseButton').click();
  await expect(page.locator('#pauseCover')).toBeVisible();
  await visit('pause');
  await page.locator('#resumeButton').click();

  await page.locator('#backButton').click();
  await expect(page.locator('#deleteExitButton')).toBeEnabled();
  await visit('exit');
  await page.locator('#cancelExitButton').click();

  await page.locator('#helpButton').click();
  await expect(page.locator('#closeHelpButton')).toBeVisible();
  await visit('help');
  await page.locator('#closeHelpButton').click();

  await finishGame(page);
  await visit('result');
}

// Every text of the document, drawn or not, and every attribute that a reader sees or hears.
// The names in the selector are in their own languages, and the sentence for a browser without
// scripts is never shown here.
export function textsOf(page) {
  return page.evaluate(() => {
    const found = [];
    const add = (where, text) => {
      const value = (text ?? '').replace(/\s+/g, ' ').trim();
      if (value) found.push({ where, text: value });
    };
    const name = (element) => `${element.tagName.toLowerCase()}#${element.id}.${element.className}`;
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      // A sentence can hold an element, so a paragraph is read as a whole.
      if (!parent.closest('script, style, noscript, option, p, li')) add(`text of ${name(parent)}`, node.nodeValue);
    }
    document.querySelectorAll('p, li').forEach((element) => add(`text of ${name(element)}`, element.textContent));
    const attributes = [
      'title', 'aria-label', 'aria-valuetext', 'aria-description', 'alt', 'placeholder', 'label',
    ];
    for (const element of document.querySelectorAll('*')) {
      for (const attribute of attributes) {
        if (element.hasAttribute(attribute)) add(`${attribute} of ${name(element)}`, element.getAttribute(attribute));
      }
    }
    return found;
  });
}

// What is drawn past an edge of the window, and what is wider than its own box.
export async function tooWide(page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const found = [];
    for (const element of document.body.querySelectorAll('*')) {
      if (element.closest('.skip-link, .toast, option')) continue;
      const box = element.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const name = `${element.tagName.toLowerCase()}#${element.id}.${element.className}`;
      if (box.left < -1 || box.right > width + 1) found.push(`${name} is past an edge`);
      if (element.matches('button, label, h1, h2, p, li, .badge, .stat, .modal-box')
        && element.scrollWidth > element.clientWidth + 1 && element.clientWidth) {
        found.push(`${name} is wider than its box`);
      }
    }
    if (document.documentElement.scrollWidth > width) found.push('the document is wider than the window');
    return found;
  });
}
