import { test, expect } from '@playwright/test';

const STORAGE_KEY = 'sudoku-instantaneo-state-v2';

async function startGame(page, level = 'easy') {
  await page.goto('/');
  await page.locator(`[data-level="${level}"]`).click();
  await expect(page.locator('.cell')).toHaveCount(81);
}

async function savedGame(page) {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);
}

// The clock is saved too, and it runs on during a test.
async function savedMoves(page) {
  const { values, notes, mistakes, hints } = await savedGame(page);
  return { values, notes, mistakes, hints };
}

const GAME_KEYS = ['5', 'n', '7', 'Backspace', 'Delete', 'ArrowRight', 'ArrowDown', 'Home', 'End'];

async function openMenuWithSavedGame(page, level, elapsed) {
  await page.goto('/');
  await page.evaluate(async ([key, savedLevel, seconds]) => {
    const { PUZZLES } = await import('/src/puzzles.js');
    const item = PUZZLES[savedLevel][0];
    const puzzle = [...item.p].map(Number);
    localStorage.setItem(key, JSON.stringify({
      version: 3,
      level: savedLevel,
      puzzle,
      solution: [...item.s].map(Number),
      values: puzzle,
      notes: Array.from({ length: 81 }, () => []),
      elapsed: seconds,
      mistakes: 0,
      hints: 0,
    }));
  }, [STORAGE_KEY, level, elapsed]);
  await page.reload();
}

async function continueInAnotherTab(context) {
  const tab = await context.newPage();
  await tab.goto('/');
  await tab.getByRole('button', { name: 'Continue game' }).click();
  return tab;
}

// Returns the key that wins the game.
async function continueGameWithOneCellLeft(page) {
  await page.goto('/');
  const answer = await page.evaluate(async (key) => {
    const { PUZZLES } = await import('/src/puzzles.js');
    const item = PUZZLES.easy[0];
    const puzzle = [...item.p].map(Number);
    const solution = [...item.s].map(Number);
    const index = puzzle.findIndex((value) => value === 0);
    const values = [...solution];
    values[index] = 0;
    localStorage.setItem(key, JSON.stringify({
      version: 3,
      level: 'easy',
      puzzle,
      solution,
      values,
      notes: Array.from({ length: 81 }, () => []),
      elapsed: 12,
      mistakes: 0,
      hints: 0,
    }));
    return solution[index];
  }, STORAGE_KEY);
  await page.reload();
  await page.getByRole('button', { name: 'Continue game' }).click();
  return String(answer);
}

test('starts a playable game and saves the entered value', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/Sudoku Instant/);
  await expect(page.locator('[data-level]')).toHaveCount(6);

  await page.locator('[data-level="easy"]').click();
  await expect(page.locator('.cell')).toHaveCount(81);
  await expect(page.locator('.number')).toHaveCount(9);

  const editable = page.locator('.cell:not(.given)').first();
  const index = Number(await editable.getAttribute('data-index'));
  const initial = await savedGame(page);
  const answer = initial.solution[index];

  await editable.click();
  await page.keyboard.press(String(answer));

  const persisted = await savedGame(page);
  expect(persisted.values[index]).toBe(answer);
  await expect(page.locator(`[data-index="${index}"]`)).toHaveText(String(answer));
});
test('supports notes and keeps the timer stopped while paused', async ({ page }) => {
  await startGame(page, 'medium');
  const editable = page.locator('.cell:not(.given)').first();
  await editable.click();
  await page.getByRole('button', { name: 'Notes' }).click();
  await expect(page.getByRole('button', { name: 'Notes' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('1');
  await expect(editable).toContainText('1');

  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByText('Game paused')).toBeVisible();
  const pausedAt = await page.locator('#timer').textContent();
  await page.waitForTimeout(1_200);
  await expect(page.locator('#timer')).toHaveText(pausedAt);
});

test('restores a saved game from the menu', async ({ page }) => {
  await startGame(page);
  const editable = page.locator('.cell:not(.given)').first();
  const index = Number(await editable.getAttribute('data-index'));
  const initial = await savedGame(page);
  const answer = initial.solution[index];

  await editable.click();
  await page.keyboard.press(String(answer));
  await page.getByRole('button', { name: 'Return to menu' }).click();
  await page.getByRole('button', { name: 'Save and exit' }).click();
  await page.getByRole('button', { name: 'Continue game' }).click();

  await expect(page.locator(`[data-index="${index}"]`)).toHaveText(String(answer));
});

test('asks before a new game replaces the saved one', async ({ page }) => {
  await openMenuWithSavedGame(page, 'master', 2412);
  const saved = await savedGame(page);
  const dialog = page.getByRole('dialog');

  await page.locator('[data-level="easy"]').click();
  await expect(dialog).toContainText('Master');
  await expect(dialog).toContainText('40:12');
  await expect(dialog.getByRole('button', { name: 'Keep the Master game' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Keep the Master game' }).click();
  await expect(page.locator('#menuScreen')).toHaveClass(/active/);
  expect(await savedGame(page)).toEqual(saved);

  await page.locator('[data-level="easy"]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#menuScreen')).toHaveClass(/active/);
  expect(await savedGame(page)).toEqual(saved);

  await page.locator('[data-level="easy"]').click();
  await dialog.getByRole('button', { name: 'Delete it and play Easy' }).click();
  await expect(page.locator('#levelBadge')).toHaveText('Easy');
  expect((await savedGame(page)).level).toBe('easy');
});

test('the second tap of a double tap does not delete the saved game', async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 412, height: 839 });
  await openMenuWithSavedGame(page, 'easy', 180);
  const saved = await savedGame(page);
  const remove = page.getByRole('button', { name: 'Delete it and play' });

  // A point of the menu that belongs to a level and that this button covers.
  await page.locator('[data-level="hard"]').click();
  const covered = await remove.boundingBox();
  await page.keyboard.press('Escape');
  const point = await page.evaluate(({ x, y, width, height }) => {
    const points = Array.from({ length: Math.floor(height) }, (_, row) => [x + width / 4, y + row]);
    const onLevels = points.filter((at) => document.elementFromPoint(...at)?.closest('[data-level]'));
    return onLevels[Math.floor(onLevels.length / 2)] ?? null;
  }, covered);
  expect(point).not.toBeNull();

  // Time stands still, so a slow machine cannot use up the half second.
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.mouse.dblclick(...point);

  await expect(page.getByRole('dialog')).toContainText('You have an unfinished Easy game');
  expect(await savedGame(page)).toEqual(saved);
});

test('a button that deletes the game waits for half a second', async ({ page }) => {
  await page.clock.install();
  await startGame(page);
  await page.clock.pauseAt(Date.now() + 60_000);
  const save = page.getByRole('button', { name: 'Save and exit' });
  const remove = page.getByRole('button', { name: 'Delete game' });

  await page.getByRole('button', { name: 'Return to menu' }).click();
  await expect(save).toBeEnabled();
  await expect(save).toBeFocused();
  await expect(remove).toBeDisabled();
  await page.clock.runFor(499);
  await expect(remove).toBeDisabled();

  await page.clock.runFor(1);
  await expect(remove).toBeEnabled();
  await expect(save).toBeFocused();
  await remove.click();
  await expect(page.locator('#menuScreen')).toHaveClass(/active/);
  expect(await savedGame(page)).toBeNull();
});

test('starts a level at once when no game would be lost', async ({ page }) => {
  await page.goto('/');
  await page.evaluate((key) => localStorage.setItem(key, 'not a game'), STORAGE_KEY);
  await page.reload();

  await page.locator('[data-level="hard"]').click();

  await expect(page.locator('#levelBadge')).toHaveText('Hard');
  expect((await savedGame(page)).level).toBe('hard');
});

test('removes malformed saved data instead of rendering a broken board', async ({ page }) => {
  await page.goto('/');
  await page.evaluate((key) => {
    localStorage.setItem(key, JSON.stringify({
      level: 'easy',
      puzzle: [0],
      solution: [1],
      values: [0],
      notes: [[]],
      elapsed: 0,
      mistakes: 0,
      hints: 0,
    }));
  }, STORAGE_KEY);
  await page.reload();

  await page.getByRole('button', { name: 'Continue game' }).click();
  await expect(page.getByText('The saved game was invalid and has been removed')).toBeVisible();
  await expect(page.locator('#menuScreen')).toHaveClass(/active/);
  expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBeNull();
});

test('does not change the game through an open dialog', async ({ page }) => {
  await startGame(page);
  const editable = page.locator('.cell:not(.given)').first();
  const index = Number(await editable.getAttribute('data-index'));
  await editable.click();
  const before = await savedGame(page);

  await page.getByRole('button', { name: 'Open help' }).click();
  await page.keyboard.press('1');
  const after = await savedGame(page);

  expect(after.values[index]).toBe(before.values[index]);
  await expect(page.getByRole('heading', { name: 'How to play' })).toBeVisible();
});

test('marks wrong entries, ignores repeated no-ops and restores state with undo', async ({ page }) => {
  await startGame(page);
  const editable = page.locator('.cell:not(.given)').first();
  const index = Number(await editable.getAttribute('data-index'));
  const initial = await savedGame(page);
  const wrongAnswer = initial.solution[index] % 9 + 1;

  await editable.click();
  await page.keyboard.press(String(wrongAnswer));
  await expect(page.locator(`[data-index="${index}"]`)).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#mistakes')).toHaveText('Mistakes: 1');

  await page.keyboard.press(String(wrongAnswer));
  await expect(page.locator('#mistakes')).toHaveText('Mistakes: 1');

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator(`[data-index="${index}"]`)).toHaveText('');
  await expect(page.locator('#mistakes')).toHaveText('Mistakes: 0');
});

test('keeps a completed game terminal and its result dialog non-dismissible', async ({ page }) => {
  const answer = await continueGameWithOneCellLeft(page);
  // A press on a completed number must not take the keys from the board.
  await page.locator('.number:disabled').first().click({ force: true });
  await page.keyboard.press(answer);

  await expect(page.getByRole('heading', { name: 'Completed!' })).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBeNull();

  await page.keyboard.press('Escape');
  await page.keyboard.press('Backspace');
  await expect(page.getByRole('heading', { name: 'Completed!' })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('beforeunload')));
  expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBeNull();

  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.locator('[data-level="easy"]').click();
  await expect(page.locator('#gameScreen')).toHaveClass(/active/);
});

test('leaves the saved game alone when keys are pressed on the menu', async ({ page }) => {
  await startGame(page);
  const editable = page.locator('.cell:not(.given)').first();
  const index = Number(await editable.getAttribute('data-index'));
  await editable.click();
  await page.keyboard.press(String((await savedGame(page)).solution[index]));
  await page.getByRole('button', { name: 'Return to menu' }).click();
  await page.getByRole('button', { name: 'Save and exit' }).click();
  await expect(page.locator('#menuScreen')).toHaveClass(/active/);
  const saved = await savedGame(page);

  for (const key of [...GAME_KEYS, 'Escape']) await page.keyboard.press(key);

  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await savedGame(page)).toEqual(saved);
});

test('plays with the keyboard only while the board has the focus', async ({ page }) => {
  await startGame(page);
  const selectedCell = page.locator('.cell[aria-selected="true"]');
  await expect(selectedCell).toBeFocused();
  await page.keyboard.press('5');
  const before = await savedMoves(page);

  for (let step = 0; step < 4; step += 1) await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Hint' })).toBeFocused();
  for (const key of GAME_KEYS) await page.keyboard.press(key);

  await expect(page.getByRole('button', { name: 'Hint' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Notes' })).toHaveAttribute('aria-pressed', 'false');
  expect(await savedMoves(page)).toEqual(before);

  await selectedCell.click();
  await page.keyboard.press('Delete');
  await expect(selectedCell).toHaveText('');
});

test('leaves key combinations to the browser', async ({ page }) => {
  await startGame(page);
  const before = await savedMoves(page);
  const selected = await page.locator('.cell[aria-selected="true"]').getAttribute('data-index');

  // Made here, because dispatchEvent returns false for a key that the game took from the browser.
  const handled = await page.evaluate((keys) => ['ctrlKey', 'altKey', 'metaKey'].flatMap((modifier) => (
    [...keys, 'Escape'].filter((key) => !document.activeElement.dispatchEvent(
      new KeyboardEvent('keydown', { key, [modifier]: true, bubbles: true, cancelable: true }),
    )).map((key) => `${modifier} ${key}`)
  )), GAME_KEYS);

  expect(handled).toEqual([]);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('.cell[aria-selected="true"]')).toHaveAttribute('data-index', selected);
  expect(await savedMoves(page)).toEqual(before);
});

test('keeps the focus on the board when the tools are clicked', async ({ page }) => {
  await startGame(page);
  const selectedCell = page.locator('.cell[aria-selected="true"]');

  await page.locator('.cell:not(.given)').nth(1).click();
  await expect(selectedCell).toBeFocused();
  for (const name of ['Notes', 'Notes', 'Hint', 'Undo', 'Erase']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(selectedCell).toBeFocused();
  }
  await page.locator('.number:enabled').first().click();
  await expect(selectedCell).toBeFocused();

  await page.getByRole('button', { name: 'Open help' }).click();
  await page.getByRole('button', { name: 'Got it' }).click();
  await expect(selectedCell).toBeFocused();

  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(selectedCell).toBeFocused();
});

test('stays in a game that cannot be saved', async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('The storage is full', 'QuotaExceededError');
    };
  });

  await page.getByRole('button', { name: 'Return to menu' }).click();
  await page.getByRole('button', { name: 'Save and exit' }).click();

  await expect(page.getByText('The game could not be saved')).toBeVisible();
  await expect(page.locator('#gameScreen')).toHaveClass(/active/);
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('a tab left open does not write its older copy over the game', async ({ page, context }) => {
  await startGame(page);
  const other = await continueInAnotherTab(context);
  const cell = other.locator('.cell:not(.given)').first();
  const index = Number(await cell.getAttribute('data-index'));
  const answer = (await savedGame(other)).solution[index];
  await cell.click();
  await other.keyboard.press(String(answer));

  // A page saves its game as it is left.
  await page.goto('about:blank');

  expect((await savedGame(other)).values[index]).toBe(answer);
});

test('gives the game to the tab that continued it last', async ({ page, context }) => {
  await startGame(page);
  await page.getByRole('button', { name: 'Return to menu' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();

  const other = await continueInAnotherTab(context);

  await expect(page.locator('#menuScreen')).toHaveClass(/active/);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText('The saved game changed in another tab')).toBeVisible();

  await page.getByRole('button', { name: 'Continue game' }).click();
  await expect(page.locator('#gameScreen')).toHaveClass(/active/);
  await expect(other.locator('#menuScreen')).toHaveClass(/active/);
});

test('a hidden tab says that it lost the game once it is seen again', async ({ page, context }) => {
  await startGame(page);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await continueInAnotherTab(context);
  await expect(page.locator('#menuScreen')).toHaveClass(/active/);
  await expect(page.locator('#toast')).not.toHaveClass(/visible/);

  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });

  await expect(page.locator('#toast')).toHaveClass(/visible/);
});

test('a game deleted in one tab is not saved again by another', async ({ page, context }) => {
  await startGame(page);
  const other = await continueInAnotherTab(context);
  await other.getByRole('button', { name: 'Return to menu' }).click();
  await other.getByRole('button', { name: 'Delete game' }).click();

  await page.goto('about:blank');

  expect(await savedGame(other)).toBeNull();
});

test('the menu offers a game that another tab has saved', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Continue game' })).toBeHidden();

  await startGame(await context.newPage());

  await expect(page.getByRole('button', { name: 'Continue game' })).toBeVisible();
});

test('"Play again" asks before it replaces the game of another tab', async ({ page, context }) => {
  await page.keyboard.press(await continueGameWithOneCellLeft(page));
  await expect(page.getByRole('heading', { name: 'Completed!' })).toBeVisible();
  const other = await context.newPage();
  await startGame(other, 'hard');

  await page.getByRole('button', { name: 'Play again' }).click();

  await expect(page.getByRole('heading', { name: 'Start a new game?' })).toBeVisible();
  expect((await savedGame(other)).level).toBe('hard');
});

test('supports roving keyboard navigation across the grid', async ({ page }) => {
  await startGame(page);
  await page.locator('[data-index="0"]').click();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-index="1"]')).toBeFocused();
  await expect(page.locator('[data-index="1"]')).toHaveAttribute('tabindex', '0');
  await expect(page.locator('[data-index="0"]')).toHaveAttribute('tabindex', '-1');
});
