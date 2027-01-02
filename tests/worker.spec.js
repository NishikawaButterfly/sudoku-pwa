import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { test as base, expect } from '@playwright/test';

import { readWorker, writeCacheName } from '../tools/cache-name.js';
import { createSite, HOST } from './site.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PAGE_FILES = ['index.html', 'manifest.webmanifest', 'sw.js', 'src', 'assets'];
const NOTICE = 'An update is ready for your next visit';
// An update waits for the browser to look for it, which takes longer than a change of the page.
const UPDATE = { timeout: 20_000 };

// The page as it was published before it had a choice of language, with the worker that answers
// every file from the cache of one release.
const BEFORE_THE_LANGUAGES = 'ad65564da21ed373fc92cf1b6e9ad01a13c5f8ed';

// What release() below changes, as a page shows it.
const FORMER_RELEASE = { page: null, script: null, style: '', title: 'Choose a level' };
const NEXT_RELEASE = { page: 'next', script: 'next', style: 'next', title: 'Pick a level' };

// A copy of the page that a test can change, on a port of its own. As on GitHub Pages, the page is
// in a folder of the site and the browser may keep a file for ten minutes.
const test = base.extend({
  site: async ({}, use) => {
    const root = await mkdtemp(join(tmpdir(), 'sudoku-pwa-'));
    const folder = join(root, 'sudoku-pwa');
    const headers = { 'Cache-Control': 'max-age=600', Vary: 'Accept-Encoding' };
    const server = createSite(root, headers);
    await new Promise((listening) => server.listen(0, HOST, listening));
    const origin = `http://${HOST}:${server.address().port}`;

    const site = {
      headers,
      url: `${origin}/sudoku-pwa/`,
      outside: `${origin}/outside.html`,

      async copyPage() {
        await rm(folder, { recursive: true, force: true });
        await mkdir(folder);
        for (const name of PAGE_FILES) {
          await cp(join(ROOT, name), join(folder, name), { recursive: true });
        }
      },

      async copyPageOf(commit) {
        await rm(folder, { recursive: true, force: true });
        await mkdir(folder);
        const archive = execFileSync('git', ['archive', '--format=tar', commit, ...PAGE_FILES], {
          cwd: ROOT,
          maxBuffer: 2 ** 26,
        });
        execFileSync('tar', ['-xf', '-'], { cwd: folder, input: archive });
      },

      async change(name, edit) {
        const text = await readFile(join(folder, name), 'utf8');
        const changed = edit(text);
        if (changed === text) throw new Error(`The test did not change ${name}`);
        await writeFile(join(folder, name), changed);
      },

      // The page, its script, a style sheet and the English sentences change together.
      async release() {
        await site.change('index.html', (text) => text.replace('<html ', '<html data-page="next" '));
        await site.change('src/app.js', (text) => (
          `${text}\ndocument.documentElement.dataset.script = 'next';\n`
        ));
        await site.change('src/locales/en.json', (text) => text.replace('"Choose a level"', '"Pick a level"'));
        await site.change('src/styles.css', (text) => `${text}\n:root { --release: next; }\n`);
        if (!writeCacheName(folder)) throw new Error('The release did not change the name of the cache');
      },

      remove: (name) => rm(join(folder, name)),

      cacheName: () => readWorker(folder).name,

      listedFiles: () => readWorker(folder).list.map((file) => file.replace('./', '')).sort(),

      async stop() {
        if (!server.listening) return;
        const closed = new Promise((done) => server.close(done));
        server.closeAllConnections();
        await closed;
      },
    };

    await writeFile(join(root, 'outside.html'), '<!doctype html><title>Outside the game</title>');
    await site.copyPage();
    await use(site);
    await site.stop();
    await rm(root, { recursive: true, force: true });
  },
});

test.describe.configure({ timeout: 60_000 });

async function firstVisit(page, site) {
  await page.goto(site.url);
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
}

async function releaseOf(page) {
  await expect(page.locator('#menuTitle')).not.toBeEmpty();
  return page.evaluate(() => ({
    page: document.documentElement.dataset.page ?? null,
    script: document.documentElement.dataset.script ?? null,
    style: getComputedStyle(document.documentElement).getPropertyValue('--release').trim(),
    title: document.getElementById('menuTitle').textContent,
  }));
}

async function closeEveryPage(context) {
  await Promise.all(context.pages().map((page) => page.close()));
}

// Asks from a page that no worker controls, so that the question does not hold the former one.
async function waitForTheOnlyCache(context, site, name) {
  const outside = await context.newPage();
  await outside.goto(site.outside);
  await expect.poll(() => outside.evaluate(async (scope) => {
    const registration = await navigator.serviceWorker.getRegistration(scope);
    return {
      active: registration.active?.state,
      waiting: registration.waiting?.state,
      caches: await caches.keys(),
    };
  }, site.url), UPDATE).toEqual({ active: 'activated', waiting: undefined, caches: [name] });
}

async function play(page, button) {
  await button.click();
  await expect(page.locator('#gameScreen')).toHaveClass(/active/);
  await expect(page.locator('.cell')).toHaveCount(81);
}

const continueButton = (page) => page.locator('#continueButton');

// What a reader sees of this page in English, and the addresses of its script and style sheets.
function pageOf(page) {
  return page.evaluate(() => ({
    lang: document.documentElement.lang,
    title: document.getElementById('menuTitle').textContent,
    level: document.querySelector('[data-level="easy"]').textContent.replace(/\s+/g, ' ').trim(),
    tools: [...document.querySelectorAll('.tool')].map((tool) => tool.textContent.replace(/[^A-Za-z]/g, '')),
    empty: [...document.querySelectorAll('[data-i18n]')].filter((element) => !element.textContent).length,
    styles: [...document.styleSheets].map((sheet) => sheet.cssRules.length > 0),
    selector: document.querySelectorAll('#languageSelect option').length,
    files: [...document.querySelectorAll('script[src], link[rel="stylesheet"]')]
      .map((element) => new URL(element.src || element.href))
      .map(({ pathname, search }) => `${pathname.split('/').pop()}${search ? ' with a query' : ''}`).sort(),
  }));
}

const WHOLE_PAGE = {
  lang: 'en',
  title: 'Choose a level',
  level: expect.stringMatching(/^Easy ?42 clues$/),
  tools: ['Undo', 'Erase', 'Notes', 'Hint', 'Pause'],
  empty: 0,
  styles: [true, true],
  selector: 11,
  files: ['app.js with a query', 'professional.css with a query', 'styles.css with a query'],
};

// The files that the browser holds for the game, each as the worker looks it up.
async function storedFiles(page) {
  return page.evaluate(async () => {
    const names = await caches.keys();
    const requests = await Promise.all(names.map(async (name) => (await caches.open(name)).keys()));
    return requests.flat().map(({ url }) => url.slice(new URL('./', location.href).href.length)).sort();
  });
}

test('a visit runs the files of one release', async ({ page, context, site }) => {
  const former = site.cacheName();
  await firstVisit(page, site);
  expect(await releaseOf(page)).toEqual(FORMER_RELEASE);

  await site.release();
  const next = site.cacheName();
  expect(next).not.toBe(former);
  await page.reload();
  expect(await releaseOf(page)).toEqual(FORMER_RELEASE);
  await expect(page.locator('#toast')).toHaveText(NOTICE, UPDATE);

  // The new worker waits, also through a reload.
  await page.reload();
  expect(await releaseOf(page)).toEqual(FORMER_RELEASE);
  expect(await page.evaluate(() => caches.keys())).toEqual([former, next]);

  await closeEveryPage(context);
  await waitForTheOnlyCache(context, site, next);
  const later = await context.newPage();
  await later.goto(site.url);
  expect(await releaseOf(later)).toEqual(NEXT_RELEASE);
});

test('a reader of release 1.1.2 goes over to this one', async ({ page, context, site }) => {
  await site.copyPageOf('v1.1.2');
  await firstVisit(page, site);

  // The worker of 1.1.2 gives the new page and, from its cache, every file that it has under the
  // same address. The page must be whole all the same.
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await site.copyPage();
  await page.reload();
  await expect(page.locator('#menuTitle')).toHaveText('Choose a level');
  expect(await pageOf(page)).toEqual(WHOLE_PAGE);
  await expect(page.locator('#toast')).toHaveText(NOTICE, UPDATE);
  await play(page, page.locator('[data-level="easy"]'));
  await expect(page.locator('#levelBadge')).toHaveText('Easy');
  expect(errors).toEqual([]);

  await closeEveryPage(context);
  await waitForTheOnlyCache(context, site, site.cacheName());
  const later = await context.newPage();
  await later.goto(site.url);
  expect(await later.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated');
  await expect(later.locator('#menuTitle')).toHaveText('Choose a level');
  expect(await pageOf(later)).toEqual(WHOLE_PAGE);
  expect(await storedFiles(later)).toEqual(site.listedFiles());
  await play(later, continueButton(later));
});

test('a reader of the page without languages goes over to this one', async ({ page, context, site }) => {
  await site.copyPageOf(BEFORE_THE_LANGUAGES);
  await firstVisit(page, site);

  // The worker of that page answers with its own release whole, in English.
  await site.copyPage();
  await page.reload();
  await expect(page.locator('#menuTitle')).toHaveText('Choose a level');
  await expect(page.locator('#languageSelect')).toHaveCount(0);
  await expect(page.locator('#toast')).toHaveText(NOTICE, UPDATE);
  await play(page, page.locator('[data-level="easy"]'));

  await closeEveryPage(context);
  await waitForTheOnlyCache(context, site, site.cacheName());
  const later = await context.newPage();
  await later.goto(site.url);
  await expect(later.locator('#menuTitle')).toHaveText('Choose a level');
  expect(await pageOf(later)).toEqual(WHOLE_PAGE);
  expect(await storedFiles(later)).toEqual(site.listedFiles());
  await play(later, continueButton(later));
});

test('a release with a missing file leaves the former one in place', async ({ page, context, site }) => {
  await firstVisit(page, site);
  await site.release();
  await site.remove('src/professional.css');

  const outcome = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return new Promise((resolve) => {
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker.addEventListener('statechange', () => resolve(worker.state), { once: true });
      });
      registration.update().catch(() => {});
    });
  });
  expect(outcome).toBe('redundant');

  await closeEveryPage(context);
  const later = await context.newPage();
  await later.goto(site.url);
  expect(await releaseOf(later)).toEqual(FORMER_RELEASE);
});

test('the game plays without a network after one visit', async ({ page, context, site }) => {
  // No file may come from the browser's own cache.
  site.headers['Cache-Control'] = 'no-store';
  await firstVisit(page, site);
  await context.setOffline(true);
  await site.stop();

  await page.goto(`${site.url}?lang=en`);
  await play(page, page.locator('[data-level="easy"]'));

  await page.goto(`${site.url}?source=pwa`);
  await play(page, continueButton(page));
});

test('the page opens in another language and changes it without a network', async ({ page, context, site }) => {
  const sentences = async (code) => JSON.parse(await readFile(join(ROOT, `src/locales/${code}.json`), 'utf8'));
  const [arabic, japanese] = [await sentences('ar'), await sentences('ja')];
  site.headers['Cache-Control'] = 'no-store';
  await firstVisit(page, site);
  await context.setOffline(true);
  await site.stop();

  await page.goto(`${site.url}?lang=ar`);
  await expect(page.locator('#menuTitle')).toHaveText(arabic['menu.title']);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await play(page, page.locator('[data-level="easy"]'));

  await page.locator('#languageSelect').selectOption('ja');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  await expect(page.locator('#notesButton')).toContainText(japanese['tools.notes']);
  await page.goto(site.url);
  await expect(page.locator('#menuTitle')).toHaveText(japanese['menu.title']);
  await play(page, continueButton(page));
});
