// Pictures of the page in each language, for a person to look at. CI keeps them as an artifact.
import { join } from 'node:path';

import { test, expect } from '@playwright/test';

import { CODES, sentencesOf, visitEachView } from './language-page.js';

const FOLDER = process.env.SUDOKU_PICTURES;
const VIEWS = ['menu', 'question', 'game', 'help', 'result'];

// The page would say "Offline mode is unavailable" over the picture, so the worker is allowed here.
for (const code of CODES) {
  test(`${code}: a picture of each view is taken`, async ({ page }, testInfo) => {
    await sentencesOf(page, code);
    const taken = [];
    await visitEachView(page, `/?lang=${code}`, async (view) => {
      if (!VIEWS.includes(view)) return;
      await expect(page.locator('#toast')).not.toHaveClass(/visible/);
      await page.evaluate(() => {
        document.activeElement?.blur();
        window.scrollTo(0, 0);
      });
      const name = `${code}-${testInfo.project.name}-${VIEWS.indexOf(view) + 1}-${view}.png`;
      const path = FOLDER ? join(FOLDER, name) : testInfo.outputPath(name);
      await page.screenshot({ path, fullPage: ['menu', 'game'].includes(view), animations: 'disabled' });
      taken.push(view);
    });
    expect(taken.sort()).toEqual([...VIEWS].sort());
  });
}
