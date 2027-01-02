import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { test as base, expect } from '@playwright/test';

import { createSite, HOST } from './site.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PAGE_FILES = ['index.html', 'manifest.webmanifest', 'sw.js', 'src', 'assets'];
const CACHE_NUMBER = /(?<=\$\{CACHE_PREFIX\}v)\d+/;
const NOTICE = 'An update is ready for your next visit';
// An update waits for the browser to look for it, which takes longer than a change of the page.
const UPDATE = { timeout: 20_000 };

// What release() below changes, as a page shows it.
const FORMER_RELEASE = { page: null, script: null, style: '', title: 'Choose a level' };
const NEXT_RELEASE = { page: 'next', script: 'next', style: 'next', title: 'Choose a level' };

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

      async copyPageOf(tag) {
        await rm(folder, { recursive: true, force: true });
        await mkdir(folder);
        const archive = execFileSync('git', ['archive', '--format=tar', tag, ...PAGE_FILES], {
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

      // The new script writes a text that the new page no longer has.
      async release() {
        await site.change('index.html', (text) => text
          .replace('<html ', '<html data-page="next" ')
          .replace('>Choose a level</h2>', '></h2>'));
        await site.change('src/app.js', (text) => `${text}
document.documentElement.dataset.script = 'next';
document.getElementById('menuTitle').textContent = 'Choose a level';
`);
        await site.change('src/styles.css', (text) => `${text}\n:root { --release: next; }\n`);
        await site.change('sw.js', (text) => text.replace(CACHE_NUMBER, (number) => Number(number) + 1));
      },

      remove: (name) => rm(join(folder, name)),

      async cacheName() {
        const [number] = (await readFile(join(folder, 'sw.js'), 'utf8')).match(CACHE_NUMBER);
        return `sudoku-instant-v${number}`;
      },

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

function releaseOf(page) {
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

const continueButton = (page) => page.getByRole('button', { name: 'Continue game' });

test('a visit runs the files of one release', async ({ page, context, site }) => {
  const former = await site.cacheName();
  await firstVisit(page, site);
  expect(await releaseOf(page)).toEqual(FORMER_RELEASE);

  await site.release();
  const next = await site.cacheName();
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

  await site.copyPage();
  await page.reload();
  await expect(page.locator('#toast')).toHaveText(NOTICE, UPDATE);
  await play(page, page.locator('[data-level="easy"]'));

  await closeEveryPage(context);
  await waitForTheOnlyCache(context, site, await site.cacheName());
  const later = await context.newPage();
  await later.goto(site.url);
  expect(await later.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated');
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

  await page.goto(`${site.url}?lang=es`);
  await play(page, page.locator('[data-level="easy"]'));

  await page.goto(`${site.url}?source=pwa`);
  await play(page, continueButton(page));
});
