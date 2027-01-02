import { test as base, expect } from '@playwright/test';

import {
  CODES, fileOf, GAME_KEY, LANGUAGE_FILES, LANGUAGE_KEY, LANGUAGES, sentencesOf, store,
  storeUnfinishedGame, textsOf, tooWide, unfinishedGame, visitEachView, waitForText,
} from './language-page.js';

const TEXT_UNAVAILABLE = 'The text of the page could not be loaded. Reload the page.';
const [OPEN, CLOSE] = ['\u27e6', '\u27e7'];
// The marks that keep the direction of a value in a sentence that reads from right to left.
const ISOLATES = /[\u2068\u2069]/g;
const WIDE = { width: 1280, height: 900 };
const NARROW = { width: 360, height: 740 };

// A test answers for a language file here, and a service worker would ask for it unseen.
base.use({ serviceWorkers: 'block' });

// What the browser reports. A test that lets a file fail says which reports it expects.
const test = base.extend({
  reports: [async ({ page }, use) => {
    const reports = [];
    page.on('pageerror', (error) => reports.push(`${error.name}: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') reports.push(message.text());
    });
    await use(reports);
    const unexpected = reports.filter((report) => !(reports.fileFails && report.includes('Failed to load resource')));
    expect(unexpected).toEqual([]);
  }, { auto: true }],
});

const select = (page) => page.locator('#languageSelect');
const stored = (page, key) => page.evaluate((name) => localStorage.getItem(name), key);
const marked = (sentences) => Object.fromEntries(
  Object.entries(sentences).map(([key, sentence]) => [key, `${OPEN}${sentence}${CLOSE}`]),
);

// Every language but English becomes the English sentences between two marks. So these tests need
// no translation, and a text without the marks did not come from a language file.
async function usePseudoLanguage(page, change = {}) {
  const english = await sentencesOf(page, 'en');
  const pseudo = { ...marked(english), ...change };
  await page.route(LANGUAGE_FILES, async (route) => {
    if (route.request().url().endsWith(fileOf('en'))) await route.fallback();
    else await route.fulfill({ json: pseudo });
  });
  return { english, pseudo };
}

async function startGame(page, address = '/', level = 'easy') {
  await page.goto(address);
  await waitForText(page);
  await page.locator(`[data-level="${level}"]`).click();
  await expect(page.locator('.cell')).toHaveCount(81);
}

// The texts with a letter outside the marks.
const withoutMarks = (texts) => texts.filter(({ text }) => {
  let depth = 0;
  return [...text].some((character) => {
    if (character === OPEN) depth += 1;
    if (character === CLOSE) depth -= 1;
    return depth === 0 && /\p{L}/u.test(character);
  });
});

// A pattern for each English sentence that the language writes in another way.
function englishSentences(english, language) {
  return Object.entries(english)
    .filter(([key, sentence]) => language[key] !== sentence)
    // An entry without a word, such as the comma of a list, is in no language.
    .filter(([, sentence]) => /\p{L}/u.test(sentence.replace(/\{[A-Za-z0-9]+\}/g, '')))
    // The texts of the page are compared with plain spaces.
    .map(([, sentence]) => new RegExp(`^${sentence
      .replace(/\s+/g, ' ')
      .split(/\{[A-Za-z0-9]+\}/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.+')}$`, 'u'));
}

// --- Each language -----------------------------------------------------------------------------

for (const [code, name, direction] of LANGUAGES) {
  test(`${code}: the page opens in the language of the address`, async ({ page }) => {
    const sentences = await sentencesOf(page, code);
    await page.goto(`/?lang=${code}`);
    await waitForText(page, code);

    await expect(page.locator('html')).toHaveAttribute('dir', direction);
    await expect(page).toHaveTitle(sentences['document.title']);
    await expect(page.locator('#menuTitle')).toHaveText(sentences['menu.title']);
    await expect(page.locator('[data-level="hard"]')).toContainText(sentences['level.hard']);
    await expect(select(page)).toHaveValue(code);
    await expect(select(page).locator('option:checked')).toHaveText(name);
    await expect(page.locator('label[for="languageSelect"]')).toHaveText(sentences['language.label']);
  });

  if (code !== 'en') {
    test(`${code}: no English sentence is left on any view`, async ({ page }) => {
      const patterns = englishSentences(await sentencesOf(page, 'en'), await sentencesOf(page, code));
      await visitEachView(page, `/?lang=${code}`, async (view) => {
        const left = (await textsOf(page)).filter(({ text }) => {
          const plain = text.replaceAll(ISOLATES, '');
          return patterns.some((pattern) => pattern.test(plain));
        });
        expect(left, view).toEqual([]);
      });
    });
  }

  test(`${code}: no view is wider than a narrow and a wide window`, async ({ page }) => {
    await sentencesOf(page, code);
    await visitEachView(page, `/?lang=${code}`, async (view) => {
      for (const size of [NARROW, { width: 375, height: 800 }, WIDE]) {
        await page.setViewportSize(size);
        expect(await tooWide(page), `${view} at ${size.width}`).toEqual([]);
      }
    });
  });

  test(`${code}: the choice is kept after a reload`, async ({ page }) => {
    const sentences = await sentencesOf(page, code);
    // The browser prefers another language, so that English too has to be a choice.
    await page.addInitScript((tag) => {
      Object.defineProperty(navigator, 'languages', { get: () => [tag] });
    }, code === 'en' ? 'xx' : 'en');
    if (code === 'en') {
      await usePseudoLanguage(page);
      await store(page, { [LANGUAGE_KEY]: 'es' });
    }
    await page.goto('/');
    await waitForText(page, code === 'en' ? 'es' : 'en');

    await select(page).selectOption(code);
    await expect(page.locator('#menuTitle')).toHaveText(sentences['menu.title']);
    expect(await stored(page, LANGUAGE_KEY)).toBe(code);

    await page.reload();
    await waitForText(page, code);
    await expect(page.locator('#menuTitle')).toHaveText(sentences['menu.title']);
  });

  test(`${code}: the address wins over the stored choice and the browser`, async ({ page }) => {
    await sentencesOf(page, code);
    const other = code === 'de' ? 'en' : 'de';
    await store(page, { [LANGUAGE_KEY]: other });
    await page.goto(`/?lang=${code}`);
    await waitForText(page, code);
    // An address is not a choice.
    expect(await stored(page, LANGUAGE_KEY)).toBe(other);
  });

  test(`${code}: the language of the browser is used when nothing else is chosen`, async ({ page }) => {
    await sentencesOf(page, code);
    const tag = { 'zh-Hans': 'zh-TW', en: 'en-GB', es: 'es-MX', ar: 'ar-EG', fr: 'fr-CA' }[code] ?? code;
    await page.addInitScript((languages) => {
      Object.defineProperty(navigator, 'languages', { get: () => languages });
    }, ['it-IT', tag, 'ko']);
    await page.goto('/');
    await waitForText(page, code);
  });
}

// --- Where the text comes from -----------------------------------------------------------------

test('every text on every view comes from the language file or is data', async ({ page }) => {
  await usePseudoLanguage(page);
  await visitEachView(page, '/?lang=es', async (view) => {
    const texts = await textsOf(page);
    expect(texts.filter(({ text }) => text.includes(OPEN)).length, view).toBeGreaterThan(20);
    expect(withoutMarks(texts), view).toEqual([]);
    expect(withoutMarks([{ text: await page.title() }]), view).toEqual([]);
  });
});

test('every notice and every shared text comes from the language file', async ({ page }) => {
  const { pseudo } = await usePseudoLanguage(page);
  await page.addInitScript(() => {
    window.shared = [];
    navigator.share = async (content) => { window.shared.push(content); };
  });
  await storeUnfinishedGame(page);
  await page.goto('/?lang=es');
  await waitForText(page);
  const toast = page.locator('#toast');

  await page.locator('#shareGameButton').click();
  await page.locator('#continueButton').click();
  await page.locator('#undoButton').click();
  await expect(toast).toHaveText(pseudo['toast.nothing_to_undo']);
  await page.locator('#notesButton').click();
  await expect(toast).toHaveText(pseudo['toast.notes_on']);
  await page.locator('#notesButton').click();
  await expect(toast).toHaveText(pseudo['toast.notes_off']);
  await page.locator('#hintButton').click();
  await expect(toast).toHaveText(pseudo['toast.hint']);
  for (let step = 0; step < 2; step += 1) await page.locator('#hintButton').click();
  await page.locator('#shareResultButton').click();

  const shared = await page.evaluate(() => window.shared);
  expect(shared).toHaveLength(2);
  expect(shared[0]).toEqual({
    title: pseudo['document.title'], text: pseudo['share.game'], url: expect.stringContaining('/?lang=es'),
  });
  expect(shared[1].text).toContain(pseudo['level.easy']);
  for (const { title, text } of shared) expect(withoutMarks([{ text: title }, { text }])).toEqual([]);

  await page.evaluate(() => { navigator.share = async () => { throw new Error('refused'); }; });
  await page.locator('#shareResultButton').click();
  await expect(toast).toHaveText(pseudo['toast.share_failed']);

  await page.evaluate(() => {
    navigator.share = undefined;
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => { window.copied = text; } },
    });
  });
  await page.locator('#shareResultButton').click();
  await expect(toast).toHaveText(pseudo['toast.copied']);
  expect(await page.evaluate(() => window.copied)).toBe(shared[1].text);
});

test('a notice for a saved game that is invalid or cannot be written is in the language', async ({ page }) => {
  const { pseudo } = await usePseudoLanguage(page);
  await store(page, { [GAME_KEY]: 'not a game' });
  await page.goto('/?lang=es');
  await waitForText(page);
  await page.locator('#continueButton').click();
  await expect(page.locator('#toast')).toHaveText(pseudo['toast.invalid']);

  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('full'); }; });
  await page.locator('[data-level="easy"]').click();
  await expect(page.locator('#toast')).toHaveText(pseudo['toast.not_saved']);
});

test('the name of a level comes from its identifier, and the saved game keeps the identifier', async ({ page }) => {
  const { pseudo } = await usePseudoLanguage(page);
  await startGame(page, '/?lang=ar', 'pro');
  await expect(page.locator('#levelBadge')).toHaveText(pseudo['level.pro']);
  expect(JSON.parse(await stored(page, GAME_KEY)).level).toBe('pro');
});

test('a level without a name in the file is shown by its identifier', async ({ page }) => {
  const english = await sentencesOf(page, 'en');
  delete english['level.pro'];
  await page.route(`**${fileOf('en')}`, (route) => route.fulfill({ json: english }));
  await page.goto('/');
  await waitForText(page);
  await expect(page.locator('[data-level="pro"]')).toHaveText(/^pro\s*27 clues$/);
  await page.locator('[data-level="pro"]').click();
  await expect(page.locator('#levelBadge')).toHaveText('pro');
});

test('a game saved by release 1.1.2 continues in every language', async ({ page }) => {
  await usePseudoLanguage(page);
  const { saved } = unfinishedGame();
  for (const code of CODES) {
    await storeUnfinishedGame(page);
    await page.goto(`/?lang=${code}`);
    await waitForText(page, code);
    await page.locator('#continueButton').click();
    await expect(page.locator('.cell')).toHaveCount(81);
    const { level, values, notes, mistakes } = JSON.parse(await stored(page, GAME_KEY));
    expect({ level, values, notes, mistakes }, code).toEqual({
      level: saved.level, values: saved.values, notes: saved.notes, mistakes: saved.mistakes,
    });
    await page.goto('about:blank');
  }
});

// --- The page in English -----------------------------------------------------------------------

const LINES_OF_THE_MENU = [
  'Progressive Web App', 'Choose a level',
  'Quick games, touch-friendly controls and automatic progress saving on this device.',
  '▶ Continue game', '↗ Share game',
  'Easy', '42 clues', 'Medium', '36 clues', 'Hard', '32 clues', 'Expert', '29 clues', 'Pro', '27 clues',
  'Master', '25 clues',
  'Tip: select a cell and then choose a number. Enable Notes to record candidates.',
];
const LINES_OF_THE_DIALOGS = {
  question: [
    'Start a new game?',
    'You have an unfinished Easy game at 40:12. Only one game can be saved.',
    'Keep the Easy game', 'Delete it and play Master',
  ],
  exit: [
    'Return to menu', 'You can save this game and continue it later.', 'Save and exit', 'Delete game', 'Cancel',
  ],
  help: [
    'How to play',
    'Goal: complete every row, column and 3 × 3 box with the numbers 1 to 9 without repeats.',
    'Select a cell and choose a number.', 'Use Notes to record candidates.',
    'Hint completes one cell correctly.', 'Your game is saved automatically.',
    'On a keyboard, use the number keys, the arrow keys, Home, End, Delete and N while a cell has the focus.',
    'Got it',
  ],
};

const linesOf = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean);

test('the page in English reads as it did before it had a choice', async ({ page }) => {
  await visitEachView(page, '/', async (view) => {
    if (view === 'menu') {
      // Capital letters by the style sheet are not in the text.
      const lines = await page.locator('#menuScreen').evaluate((menu) => {
        const copy = menu.cloneNode(true);
        copy.querySelector('#languagePicker')?.remove();
        copy.querySelector('.eyebrow').style.textTransform = 'none';
        menu.after(copy);
        const text = copy.innerText;
        copy.remove();
        return text;
      });
      expect(linesOf(lines)).toEqual(LINES_OF_THE_MENU);
      await expect(page.locator('header')).toContainText('Tap, play and resume at any time');
      await expect(page.getByRole('button', { name: 'Open help' })).toBeVisible();
    }
    if (view === 'game') {
      await expect(page.locator('#levelBadge')).toHaveText('Easy');
      await expect(page.locator('#mistakes')).toHaveText('Mistakes: 1');
      await expect(page.locator('.toolbar')).toHaveText(/^\s*↶Undo\s*⌫Erase\s*✎Notes\s*💡Hint\s*⏸Pause\s*$/u);
      await expect(page.getByRole('grid', { name: 'Nine by nine Sudoku board' })).toBeVisible();
      await expect(page.getByLabel('Enter number 1', { exact: true })).toHaveCount(1);
      await expect(page.locator('.footer-line')).toHaveText('Your game is saved automatically in this browser.');
    }
    if (view === 'pause') expect(linesOf(await page.locator('#pauseCover').innerText())).toEqual(['Game paused', 'Continue']);
    if (LINES_OF_THE_DIALOGS[view]) {
      expect(linesOf(await page.locator('#modal').innerText()), view).toEqual(LINES_OF_THE_DIALOGS[view]);
    }
    if (view === 'result') {
      const lines = linesOf(await page.locator('#modal').innerText());
      expect(lines.slice(0, 2)).toEqual(['🏆', 'Completed!']);
      expect(lines[2]).toMatch(/^Easy Sudoku completed in 40:\d\d\. Mistakes:\s1\. Hints:\s0\.$/);
      expect(lines.slice(3)).toEqual(['Share result', 'Play again', 'Menu']);
    }
  });
});

test('a cell says in one sentence what it holds', async ({ page }) => {
  await storeUnfinishedGame(page);
  await page.goto('/');
  await waitForText(page);
  await page.locator('#continueButton').click();
  const { cells, saved } = unfinishedGame();
  const given = saved.puzzle.findIndex((value) => value > 0);
  const right = saved.values.findIndex((value, index) => !saved.puzzle[index] && value === saved.solution[index]);
  const place = (index) => `Row ${Math.floor(index / 9) + 1}, column ${index % 9 + 1}`;
  const label = (index) => page.locator(`[data-index="${index}"]`);

  await expect(label(given)).toHaveAttribute('aria-label', `${place(given)}, number ${saved.values[given]}, given clue`);
  await expect(label(right)).toHaveAttribute('aria-label', `${place(right)}, number ${saved.values[right]}`);
  await expect(label(cells.wrong))
    .toHaveAttribute('aria-label', `${place(cells.wrong)}, number ${saved.values[cells.wrong]}, incorrect`);
  await expect(label(cells.empty)).toHaveAttribute('aria-label', `${place(cells.empty)}, empty`);
  await expect(label(cells.noted))
    .toHaveAttribute('aria-label', `${place(cells.noted)}, empty, candidates ${saved.notes[cells.noted].join(', ')}`);
});

test('the shared texts in English are those of before', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.share = undefined;
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => { window.copied = text; } },
    });
  });
  const copied = () => page.evaluate(() => window.copied);
  await storeUnfinishedGame(page);
  await page.goto('/');
  await waitForText(page);
  await page.locator('#shareGameButton').click();
  await expect.poll(copied).toBe(`🧩 Play Sudoku Instant: ${page.url()}`);

  await page.locator('#continueButton').click();
  for (let step = 0; step < 3; step += 1) await page.locator('#hintButton').click();
  await page.locator('#shareResultButton').click();
  await expect.poll(copied)
    .toMatch(/^🧩 Easy Sudoku completed in 40:\d\d\. Mistakes: 1\. Hints: 3\. Can you beat it\?$/u);
});

// --- The selector ------------------------------------------------------------------------------

test('the selector has a label and lists the eleven languages, each in its own', async ({ page }) => {
  await page.goto('/');
  await waitForText(page);
  const options = await select(page).locator('option').evaluateAll((all) => (
    all.map((option) => [option.value, option.textContent, option.lang])
  ));
  expect(options).toEqual(LANGUAGES.map(([code, name]) => [code, name, code]));
  const label = page.locator('label[for="languageSelect"]');
  await expect(label).toBeVisible();
  await expect(label).toHaveText('Language');
  await expect(label.locator('svg[aria-hidden="true"]')).toHaveCount(1);
  await expect(page.getByLabel('Language')).toBeVisible();
});

test('the selector is used with the keyboard alone', async ({ page }) => {
  const { pseudo } = await usePseudoLanguage(page);
  await page.goto('/');
  await waitForText(page);
  for (let step = 0; step < 4; step += 1) {
    await page.keyboard.press('Tab');
    if (await select(page).evaluate((element) => element === document.activeElement)) break;
  }
  await expect(select(page)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.locator('#menuTitle')).toHaveText(pseudo['menu.title']);
  await expect(select(page)).toBeFocused();
});

test('the selector opens during a game and takes no place from the board', async ({ page }) => {
  await page.setViewportSize(NARROW);
  await startGame(page);
  const board = page.locator('#board');
  const place = () => board.evaluate((element) => {
    const { top, left, width, height } = element.getBoundingClientRect();
    return { top: top + window.scrollY, left, width, height };
  });
  const show = (display) => page.locator('#languagePicker').evaluate((element, value) => {
    element.style.display = value;
  }, display);
  // A phone held upright, and one on its side, where the board stands beside the tools.
  for (const size of [{ width: NARROW.height, height: NARROW.width }, NARROW]) {
    await page.setViewportSize(size);
    const withSelector = await place();
    await show('none');
    expect(withSelector, `at ${size.width}`).toEqual(await place());
    await show('');
  }

  // The board has the focus here, and it keeps the focus from a press on any other control.
  await select(page).click();
  await expect(select(page)).toBeFocused();
  expect((await select(page).boundingBox()).height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('#modal')).toBeHidden();
  await expect(page.locator('#gameScreen')).toHaveClass(/active/);
});

test('a change of language in a game keeps the game, the time, the notes and the cell', async ({ page }) => {
  const { english, pseudo } = await usePseudoLanguage(page);
  await page.clock.install();
  await storeUnfinishedGame(page);
  await page.goto('/');
  await waitForText(page);
  await page.locator('#continueButton').click();
  const { cells } = unfinishedGame();
  await page.locator(`[data-index="${cells.empty}"]`).click();
  await page.keyboard.press('n');
  await page.keyboard.press('4');
  await page.clock.pauseAt(Date.now() + 60_000);

  const state = () => page.evaluate((key) => {
    const { values, notes, mistakes, hints, level } = JSON.parse(localStorage.getItem(key));
    return {
      game: { values, notes, mistakes, hints, level },
      time: document.querySelector('#timer').textContent,
      digits: [...document.querySelectorAll('.cell')].map((cell) => cell.textContent),
      cells: [...document.querySelectorAll('.cell')].map((cell) => cell.className),
      selected: document.querySelector('.cell[aria-selected="true"]').dataset.index,
      notes: document.querySelector('#notesButton').getAttribute('aria-pressed'),
    };
  }, GAME_KEY);
  const before = await state();
  expect(before.selected).toBe(String(cells.empty));
  expect(before.game.notes[cells.empty]).toEqual([4]);
  await page.evaluate(() => { window.sameDocument = true; });

  await select(page).selectOption('ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  expect(await state()).toEqual(before);
  expect(await page.evaluate(() => window.sameDocument)).toBe(true);
  expect(withoutMarks(await textsOf(page))).toEqual([]);
  await expect(page.locator('#notesButton')).toContainText(pseudo['tools.notes']);

  // The time runs on, and the steps before the change can still be undone.
  await page.clock.runFor(2_000);
  await expect(page.locator('#timer')).not.toHaveText(before.time);
  await page.locator('#undoButton').click();
  await expect(page.locator(`[data-index="${cells.empty}"]`)).toHaveText('');

  await select(page).selectOption('en');
  await expect(page.locator('#notesButton')).toHaveText(`✎${english['tools.notes']}`);
  await expect(page.locator(`[data-index="${cells.wrong}"]`)).toHaveAttribute('aria-label', /, incorrect$/);
});

test('a paused game stays paused through a change of language', async ({ page }) => {
  const { pseudo } = await usePseudoLanguage(page);
  await startGame(page);
  await page.locator('#pauseButton').click();
  const time = await page.locator('#timer').textContent();

  await select(page).selectOption('ja');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  await expect(page.locator('#pauseCover')).toBeVisible();
  await expect(page.locator('#resumeButton')).toHaveText(pseudo['pause.resume']);
  await page.waitForTimeout(1_200);
  await expect(page.locator('#timer')).toHaveText(time);
});

test('another tab keeps its language and its game', async ({ page, context }) => {
  await usePseudoLanguage(page);
  await startGame(page);
  const other = await context.newPage();
  await usePseudoLanguage(other);
  await other.goto('/');
  await waitForText(other, 'en');
  await select(other).selectOption('de');
  await expect(other.locator('html')).toHaveAttribute('lang', 'de');

  await page.waitForTimeout(300);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#gameScreen')).toHaveClass(/active/);
  await expect(page.locator('#modal')).toBeHidden();
  await page.locator('.cell:not(.given)').first().click();
  await page.keyboard.press('1');
  await expect(page.locator('#gameScreen')).toHaveClass(/active/);

  await page.reload();
  await waitForText(page, 'de');
});

test('a dialog opened while a language is on its way is drawn again in it', async ({ page }) => {
  const { pseudo } = await usePseudoLanguage(page);
  let answer;
  const asked = new Promise((resolve) => { answer = resolve; });
  await page.route(`**${fileOf('fr')}`, async (route) => {
    await asked;
    await route.fulfill({ json: pseudo });
  });
  await page.goto('/');
  await waitForText(page);
  await select(page).selectOption('fr');
  await page.locator('#helpButton').click();
  await expect(page.locator('#modalTitle')).toHaveText('How to play');

  answer();
  await expect(page.locator('#modalTitle')).toHaveText(pseudo['help.title']);
  expect(withoutMarks(await textsOf(page))).toEqual([]);
  await expect(page.locator('#closeHelpButton')).toBeFocused();
});

// --- A file that cannot be read -----------------------------------------------------------------

const usable = (page) => page.evaluate(() => (
  [...document.querySelectorAll('a[href], button, select, input')]
    .filter((control) => !control.disabled && control.checkVisibility({ visibilityProperty: true }))
    .map((control) => `${control.tagName.toLowerCase()}#${control.id}`)
));

test('nothing can be used before the text has arrived', async ({ page }) => {
  const english = await sentencesOf(page, 'en');
  await storeUnfinishedGame(page);
  let answer;
  const waiting = new Promise((resolve) => { answer = resolve; });
  await page.route(`**${fileOf('en')}`, async (route) => {
    await waiting;
    await route.fallback();
  });
  const asked = page.waitForRequest(`**${fileOf('en')}`);
  await page.goto('/', { waitUntil: 'load' });
  await asked;

  expect(await usable(page)).toEqual([]);
  for (const key of ['Escape', 'n', '5', 'Enter']) await page.keyboard.press(key);
  const shown = await page.locator('body').innerText();
  expect(shown).not.toMatch(/\p{L}/u);

  answer();
  await waitForText(page, 'en');
  await expect(page.locator('#menuTitle')).toHaveText(english['menu.title']);
  await expect(page.locator('#helpButton')).toBeEnabled();
  await expect(page.locator('.skip-link')).toHaveText(english['skip.link']);
});

test('no English sentence is shown while the file of the language is on its way', async ({ page }) => {
  const { pseudo } = await usePseudoLanguage(page);
  let answer;
  const waiting = new Promise((resolve) => { answer = resolve; });
  await page.route(`**${fileOf('es')}`, async (route) => {
    await waiting;
    await route.fulfill({ json: pseudo });
  });
  const asked = page.waitForRequest(`**${fileOf('es')}`);
  await page.goto('/?lang=es', { waitUntil: 'load' });
  await asked;
  expect(await usable(page)).toEqual([]);
  expect(await page.locator('body').innerText()).not.toMatch(/\p{L}/u);

  answer();
  await waitForText(page, 'es');
  await expect(page.locator('#menuTitle')).toHaveText(pseudo['menu.title']);
});

test('without the English file the page says so in one sentence, and a reload recovers', async ({ page, reports }) => {
  reports.fileFails = true;
  const english = await sentencesOf(page, 'en');
  await storeUnfinishedGame(page);
  const saved = await stored(page, GAME_KEY);
  await page.route(`**${fileOf('en')}`, (route) => route.fulfill({ status: 503, body: '' }));
  await page.goto('/');
  await expect(page.getByText(TEXT_UNAVAILABLE)).toBeVisible();

  expect(await usable(page)).toEqual([]);
  const texts = (await textsOf(page)).map(({ text }) => text).filter((text) => /\p{L}/u.test(text));
  expect(texts.filter((text) => text !== 'Sudoku Instant')).toEqual([TEXT_UNAVAILABLE]);
  await expect(page.locator('#menuScreen')).toBeHidden();
  expect(await stored(page, LANGUAGE_KEY)).toBeNull();
  expect(await stored(page, GAME_KEY)).toBe(saved);

  await page.unroute(`**${fileOf('en')}`);
  await page.reload();
  await waitForText(page, 'en');
  await expect(page.getByText(TEXT_UNAVAILABLE)).toHaveCount(0);
  await expect(page.locator('#menuTitle')).toHaveText(english['menu.title']);
  await page.locator('#continueButton').click();
  await expect(page.locator('#gameScreen')).toHaveClass(/active/);
});

const FAULTS = {
  'a 404': (route) => route.fulfill({ status: 404, body: 'Not found' }),
  'a body that is not JSON': (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '<html>' }),
  'a body that is not a list of sentences': (route) => route.fulfill({ json: ['a', 'b'] }),
  'a failed request': (route) => route.abort(),
};

for (const [fault, answer] of Object.entries(FAULTS)) {
  test(`${fault} leaves the page in the language in use, and the next choice asks again`, async ({ page, reports }) => {
    reports.fileFails = true;
    const { pseudo } = await usePseudoLanguage(page);
    await store(page, { [LANGUAGE_KEY]: 'es' });
    let asked = 0;
    await page.route(`**${fileOf('ar')}`, async (route) => {
      asked += 1;
      await answer(route);
    });
    await page.goto('/');
    await waitForText(page, 'es');
    const note = page.locator('#languageNote');
    await expect(note).toBeHidden();

    for (const times of [1, 2]) {
      await select(page).selectOption('ar');
      await expect(note).toHaveText(pseudo['language.unavailable']);
      await expect(select(page)).toHaveValue('es');
      await expect(page.locator('html')).toHaveAttribute('lang', 'es');
      await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
      expect(await stored(page, LANGUAGE_KEY)).toBe('es');
      await expect.poll(() => asked).toBe(times);
    }

    await page.unroute(`**${fileOf('ar')}`);
    await select(page).selectOption('ar');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(note).toBeHidden();
    expect(await stored(page, LANGUAGE_KEY)).toBe('ar');
  });
}

// A screen reader announces a change of a region that it already knows.
test('the empty note is there for a screen reader and takes no room', async ({ page }) => {
  const expectEmptyNote = async () => {
    await expect(page.getByRole('status').and(page.locator('#languageNote'))).toHaveCount(1);
    await expect(page.locator('#languageNote')).toHaveText('');
    const heights = await page.locator('#languagePicker').evaluate((picker) => (
      [picker, picker.querySelector('select')].map((element) => element.getBoundingClientRect().height)
    ));
    expect(heights[0]).toBeCloseTo(heights[1], 1);
  };
  await page.goto('/');
  await waitForText(page, 'en');
  await expectEmptyNote();
  await page.locator('[data-level="easy"]').click();
  await expect(page.locator('#gameScreen #languagePicker')).toBeVisible();
  await expectEmptyNote();
});

test('the note of a language that fails again is written again', async ({ page, reports }) => {
  reports.fileFails = true;
  const english = await sentencesOf(page, 'en');
  let answer = () => {};
  let waiting = null;
  await page.route(`**${fileOf('ar')}`, async (route) => {
    await waiting;
    await route.fulfill({ status: 503, body: '' });
  });
  await page.goto('/');
  await waitForText(page, 'en');
  const note = page.locator('#languageNote');
  await select(page).selectOption('ar');
  await expect(note).toHaveText(english['language.unavailable']);

  waiting = new Promise((resolve) => { answer = resolve; });
  await select(page).selectOption('ar');
  await expect(note).toHaveText('');
  answer();
  await expect(note).toHaveText(english['language.unavailable']);
});

test('a language of the address whose file cannot be read gives the page in English', async ({ page, reports }) => {
  reports.fileFails = true;
  const english = await sentencesOf(page, 'en');
  await page.route(`**${fileOf('de')}`, (route) => route.fulfill({ status: 503, body: '' }));
  await page.goto('/?lang=de');
  await waitForText(page, 'en');
  await expect(page.locator('#languageNote')).toHaveText(english['language.unavailable']);
  await expect(select(page)).toHaveValue('en');
  expect(await stored(page, LANGUAGE_KEY)).toBeNull();
});

// --- From right to left, and the scripts -------------------------------------------------------

const left = async (locator) => (await locator.boundingBox()).x;

test('in Arabic the page is mirrored, and the board, the number pad and the time are not', async ({ page }) => {
  await usePseudoLanguage(page, { 'game.mistakes': '\u0627\u0644\u0623\u062e\u0637\u0627\u0621: {count}' });
  await startGame(page, '/?lang=ar');

  expect(await left(page.locator('.logo'))).toBeGreaterThan(await left(page.locator('#helpButton')));
  expect(await left(page.locator('#backButton'))).toBeGreaterThan(await left(page.locator('#timer')));
  expect(await left(page.locator('#undoButton'))).toBeGreaterThan(await left(page.locator('#pauseButton')));

  expect(await left(page.locator('[data-index="0"]'))).toBeLessThan(await left(page.locator('[data-index="8"]')));
  expect(await left(page.locator('[data-number="1"]'))).toBeLessThan(await left(page.locator('[data-number="9"]')));
  for (const id of ['#board', '#numberPad', '#timer']) {
    await expect(page.locator(id)).toHaveCSS('direction', 'ltr');
  }
  await page.locator('[data-index="0"]').click();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-index="1"]')).toBeFocused();

  // An arrow that points back points to the right here.
  const mirrored = (selector) => page.locator(selector).evaluate((element) => (
    new DOMMatrix(getComputedStyle(element).transform).a
  ));
  expect(await mirrored('#backButton .directional')).toBe(-1);

  // The browser draws the count after the word, which is on its left.
  const drawn = await page.locator('#mistakes').evaluate((element) => {
    const node = [...element.childNodes].find((child) => child.nodeType === Node.TEXT_NODE);
    const box = (start, end) => {
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      return range.getBoundingClientRect();
    };
    const digit = node.nodeValue.indexOf('0');
    return { word: box(0, 1).left, digit: box(digit, digit + 1).right };
  });
  expect(drawn.digit).toBeLessThan(drawn.word);

  await select(page).selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  expect(await mirrored('#backButton .directional')).toBe(1);
  expect(await left(page.locator('.logo'))).toBeLessThan(await left(page.locator('#helpButton')));
});

test('an address that is copied in Arabic has no mark in it', async ({ page }) => {
  const { pseudo } = await usePseudoLanguage(page);
  await page.addInitScript(() => {
    navigator.share = undefined;
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => { window.copied = text; } },
    });
  });
  await page.goto('/?lang=ar');
  await waitForText(page, 'ar');
  await page.locator('#shareGameButton').click();
  await expect.poll(() => page.evaluate(() => window.copied))
    .toBe(pseudo['share.game.address'].replace('{address}', page.url()));
});

// A language can need more room than English. The pictures are in the report, for a person to look at.
for (const [code, direction] of [['de', 'ltr'], ['ar', 'rtl']]) {
  test(`every view has room for sentences that are longer by a third, ${direction}`, async ({ page }, testInfo) => {
    const english = await sentencesOf(page, 'en');
    await usePseudoLanguage(page, Object.fromEntries(Object.entries(english).map(([key, sentence]) => (
      [key, `${sentence}${'n'.repeat(Math.ceil(sentence.length / 3)).replace(/(.{7})(?=.)/g, '$1 ')}`]
    ))));
    await visitEachView(page, `/?lang=${code}`, async (view) => {
      const size = page.viewportSize();
      for (const viewport of [WIDE, NARROW]) {
        await page.setViewportSize(viewport);
        expect(await tooWide(page), `${view} at ${viewport.width}`).toEqual([]);
        const path = testInfo.outputPath(`${view}-${viewport.width}.png`);
        await page.screenshot({ path, animations: 'disabled' });
        await testInfo.attach(`${view} at ${viewport.width}`, { path });
      }
      await page.setViewportSize(size);
    });
  });
}

const styleOf = (locator) => locator.evaluate((element) => {
  const style = getComputedStyle(element);
  return {
    capitals: style.textTransform,
    spacing: Number.parseFloat(style.letterSpacing) || 0,
    slant: style.fontStyle,
    leading: Number.parseFloat(style.lineHeight) / Number.parseFloat(style.fontSize),
    fonts: style.fontFamily,
  };
});

for (const code of ['ar', 'hi', 'th', 'zh-Hans', 'ja']) {
  test(`${code}: no capitals, no spaced letters and no italics, and room between the lines`, async ({ page }) => {
    await usePseudoLanguage(page);
    await page.goto(`/?lang=${code}`);
    await waitForText(page, code);
    for (const selector of ['.eyebrow', 'h1', '#menuTitle', '.hero p', '.tip', '.level', '#languageSelect']) {
      const style = await styleOf(page.locator(selector).first());
      expect({ ...style, leading: 0, fonts: '' }, selector)
        .toEqual({ capitals: 'none', spacing: 0, slant: 'normal', leading: 0, fonts: '' });
      // The browser draws the one line of a select by itself.
      if (['ar', 'hi', 'th'].includes(code) && selector !== '#languageSelect') expect(style.leading, selector).toBeGreaterThanOrEqual(1.59);
    }
  });
}

for (const [code, own, foreign] of [['ja', 'Noto Sans JP', 'Noto Sans SC'], ['zh-Hans', 'Noto Sans SC', 'Noto Sans JP']]) {
  test(`${code}: the page asks for the letter shapes of the language`, async ({ page }) => {
    await usePseudoLanguage(page);
    await page.goto(`/?lang=${code}`);
    await waitForText(page, code);
    for (const selector of ['body', 'h1', '.level', '#languageSelect']) {
      const { fonts } = await styleOf(page.locator(selector).first());
      expect(fonts, selector).toContain(own);
      expect(fonts, selector).not.toContain(foreign);
      // The general family is the font of the system, which can be one of the other language.
      expect(fonts, selector).toContain('system-ui');
      expect(fonts.indexOf(own), selector).toBeLessThan(fonts.indexOf('system-ui'));
    }
  });
}

// What the browser drew with, and not what the style sheet asks for. CI installs these fonts.
for (const [code, family] of [['ja', 'Noto Sans CJK JP'], ['zh-Hans', 'Noto Sans CJK SC']]) {
  test(`${code}: the browser draws the letter shapes of the language`, async ({ page }) => {
    test.skip(!process.env.CI, 'The fonts of this computer are not known');
    await sentencesOf(page, code);
    await page.goto(`/?lang=${code}`);
    await waitForText(page, code);

    const session = await page.context().newCDPSession(page);
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    const { root } = await session.send('DOM.getDocument');
    for (const selector of ['#menuTitle', '.hero p', '[data-level="easy"] span']) {
      const { nodeId } = await session.send('DOM.querySelector', { nodeId: root.nodeId, selector });
      const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId });
      expect(fonts.map(({ familyName }) => familyName), selector).toEqual([family]);
    }
  });
}

test('the page in English keeps its capitals and its lines', async ({ page }) => {
  await page.goto('/');
  await waitForText(page, 'en');
  const eyebrow = await styleOf(page.locator('.eyebrow'));
  expect(eyebrow.capitals).toBe('uppercase');
  expect(eyebrow.spacing).toBeGreaterThan(0);
  await expect(page.locator('body')).toHaveCSS('line-height', 'normal');
  expect((await styleOf(page.locator('.hero p'))).leading).toBeCloseTo(1.5, 2);
  expect((await styleOf(page.locator('.tip'))).leading).toBeCloseTo(1.45, 2);
});

test('a long notice is shown whole on a narrow screen', async ({ page }) => {
  await usePseudoLanguage(page, { 'toast.nothing_to_undo': 'Es gibt keinen Schritt, der jetzt noch rückgängig gemacht werden kann' });
  await page.setViewportSize(NARROW);
  await startGame(page, '/?lang=de');
  await page.locator('#undoButton').click();
  const toast = page.locator('#toast');
  await expect(toast).toHaveClass(/visible/);
  const size = await toast.evaluate((element) => {
    const { left: start, right: end } = element.getBoundingClientRect();
    return { start, end, text: element.scrollWidth, box: element.clientWidth };
  });
  expect(size.text).toBeLessThanOrEqual(size.box);
  expect(size.start).toBeGreaterThanOrEqual(0);
  expect(size.end).toBeLessThanOrEqual(NARROW.width);
  // In the middle of the window, as a short one is.
  expect(Math.abs(size.start + size.end - NARROW.width)).toBeLessThanOrEqual(2);
});
