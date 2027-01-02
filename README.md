# Sudoku Instant

[![CI](https://github.com/NishikawaButterfly/sudoku-pwa/actions/workflows/ci.yml/badge.svg)](https://github.com/NishikawaButterfly/sudoku-pwa/actions/workflows/ci.yml)

A responsive, accessible Sudoku game you can install as a web app, built with semantic HTML, modern CSS and vanilla JavaScript. Six difficulty levels, candidate notes, hints, undo, keyboard controls, saved progress and offline play. No accounts, no runtime dependencies.

[**Play the live demo**](https://nishikawabutterfly.github.io/sudoku-pwa/)

![Sudoku Instant running on a mobile viewport](assets/screenshots/gameplay.png)

## Why this project exists

The first version was a standalone HTML file. Some mobile messaging apps opened that file inside a restricted document preview, where JavaScript controls could not run reliably.

This repository turns the game into a Progressive Web App delivered over HTTPS. It opens from a normal link, installs on supported devices and works offline once its app shell has been cached.

## Features

- 24 prevalidated puzzles across six difficulty levels
- Candidate notes, hint, erase, undo and pause
- Timer, mistake counter and a summary when you finish
- Automatic progress saving (saved state is strictly validated before it is restored)
- One saved game, played by one tab: the tab that started or continued it last
- Sharing through the native Web Share API, with a clipboard fallback
- Eleven languages, with a selector on the menu and below the game
- Full keyboard play: roving focus on the grid, arrow-key navigation, descriptive cell labels, and keys that play only while the board has the focus

The touch layout works on phones, tablets and desktop browsers. The app installs through a web manifest and keeps an offline cache that is isolated to this app. There are no accounts, no analytics, no ads and no external runtime services.

## Languages

The page can be read in English, Spanish (Español), simplified Chinese (简体中文), Arabic (العربية), German (Deutsch), Hindi (हिन्दी), Thai (ไทย), Polish (Polski), French (Français), Russian (Русский) and Japanese (日本語). The selector is at the top of the menu and, during a game, below the number pad, where it takes no room from the board. A change redraws every text at once and keeps the game, the timer, the notes and the selected cell; a paused game stays paused.

The page decides its language in this order:

1. `?lang=` in the address, with one of the codes `en`, `es`, `zh-Hans`, `ar`, `de`, `hi`, `th`, `pl`, `fr`, `ru` and `ja`.
2. The last choice in the selector, which the browser keeps under the key `sudoku-instant.lang`.
3. The first language of the browser that the page has. Any Chinese gives simplified Chinese.
4. English.

Each language is one file in `src/locales`, which the service worker stores with the rest of the release, so the language can be changed without a network. A language whose file cannot be read leaves the page as it is, with a note under the selector; choosing it again asks for the file again. When the English file itself cannot be read, the page shows one English sentence that asks for a reload, and its controls are off.

Good to know:

- Each tab keeps its language until it is loaded again. A choice in one tab does not change the text of another.
- Digits are Latin in every language: on the board, on the number pad, in the timer and in the counts.
- In Arabic the page is laid out from right to left. The board, the number pad and the timer keep left to right: a printed Sudoku has its first column on the left, the arrow keys move the way they point, and minutes stand before seconds.
- A saved game holds no text. It continues in any language, and the shared texts are in the language of the page.

What stays in English: the title and the descriptions in `index.html` that search engines and link previews read, the sentence for a browser without JavaScript, the web manifest with the name and the description of the installed app, this README and the changelog. The name Sudoku Instant is the same in every language.

The translations were written without a review by native speakers of each language. If a sentence is wrong or awkward, open an issue with the language, the English text and a better wording.

To change a sentence, edit its entry in `src/locales/en.json` and in the ten other files, then run `npm run cache`. A file holds the same entries as the English one, the same placeholders such as `{count}`, and one entry for each plural form of its language, such as `menu.clues#few`. The unit tests compare the files. An entry that reads as in English on purpose is listed in `unit/same-as-english.js`.

## Tests

Dependency-free Node tests check the puzzle data: every puzzle, its stored solution and its clue count, plus a bounded solver that confirms all 24 puzzles have exactly one solution. Other tests check that the service worker stores every address the page asks for, the file of each language among them, and that the name of its cache follows from those files. They also compare the language files with the English one, check how the page chooses its language, refuse a sentence that stands in `index.html` or in a script, and keep the files that release 1.1.2 may still answer with as they were. Playwright then plays through the app in desktop Chrome and a Pixel 7 viewport. The regression suite covers persistence, the question before a saved game is replaced, a game open in two tabs, corrupt saved state, notes, pause, mistakes, undo, modal isolation, keyboard navigation and the terminal completion state. It opens every view in each language, looks for English sentences that are left and for text that does not fit, and changes the language during a game. It also covers the service worker: the step from one release to the next, a release that cannot be stored whole, and play and a change of language without a network. GitHub Actions keeps pictures of the views in each language as an artifact for a person to look at. It runs everything on each push to `main` and each pull request.

> Difficulty labels are based on clue counts (42 to 25), not on a human-solving-technique rating.

## Architecture

```mermaid
flowchart LR
    UI["Semantic HTML + responsive CSS"] --> APP["Game controller (ES modules)"]
    APP --> DATA["Validated puzzle catalogue"]
    APP --> TEXT["Language files"]
    APP --> STORE["Browser localStorage"]
    SW["Service worker"] --> CACHE["Versioned app-shell cache"]
    TESTS["Node + Playwright tests"] --> APP
    TESTS --> DATA
```

The browser loads a static app shell. `src/app.js` owns game state and presentation; `src/puzzles.js` holds the generated puzzle/solution pairs; `src/i18n.js` chooses the language and fills in the sentences of `src/locales`, which reach the page as text and never as markup. Puzzles are precomputed, so generation and uniqueness checks never run in the browser. Progress stays in localStorage behind a strict boundary: malformed or inconsistent data is rejected instead of rendered, and a finished board is terminal, so it cannot be edited or silently saved again. The saved game names the tab that plays it, and a tab that finds another name there goes back to the menu instead of saving its older copy.

The service worker keeps each visit on one release. It stores all the files of a release in a cache of its own and answers the page, the scripts and the style sheets from there; only a file that is not stored comes from the network. So a release reaches a reader on a visit after the one that downloaded it: the new worker stores the new files in the background, the page says that an update is ready, and the new release takes over once every tab and window of the game is closed. A reload alone does not bring it. If one file of a release cannot be stored, the release before it stays and the browser tries again on a later visit. A browser that has the game looks for a release in `sw.js` alone, so the name of the cache there ends with a digest of the files. After each change of a file of the page, run `npm run cache`, which writes the name; without a new name the change never reaches such a browser. The unit tests refuse a stale name, and `npm run cache:check` only says whether it is current.

The worker looks a file up by its whole address, query included, and its list names each file as the page asks for it. The query in `src/app.js?v=2` and in the addresses of the two style sheets is there for browsers that still have release 1.1.2. The worker of that release takes the page from the network and every other file from its own cache, so without the query it would give the new page its former script and style sheets. The files that kept their address, such as `src/puzzles.js`, must stay as they were in that release, or get a new address when they change. A unit test holds them to it. That worker also keeps every file that it fetches for the new page. So a later release that changes the script, a style sheet, `src/i18n.js` or a language file gives that file a new address too, such as `?v=3`, for a reader who has not closed every tab since release 1.1.2.

A few other choices worth mentioning. There is no framework, which keeps the small codebase easy to audit and deploy as static files. The service worker caches only this app's same-origin assets and deletes only older caches under its own prefix, so it cannot touch caches that belong to other apps on the same origin. Local and CI tests use a Node server rather than relying on a system Python command.

## Project structure

```text
sudoku-pwa/
|-- .github/workflows/ci.yml
|-- assets/
|   |-- icons/
|   `-- screenshots/
|-- src/
|   |-- app.js
|   |-- i18n.js
|   |-- locales/          (one file for each language, en.json is the source)
|   |-- professional.css
|   |-- puzzles.js
|   `-- styles.css
|-- tests/
|   |-- language-page.js
|   |-- languages.spec.js
|   |-- pictures.spec.js
|   |-- run-e2e.js
|   |-- server.js
|   |-- site.js
|   |-- smoke.spec.js
|   `-- worker.spec.js
|-- unit/
|   |-- cache-name.test.js
|   |-- former-releases.test.js
|   |-- i18n.test.js
|   |-- locales.test.js
|   |-- page-text.test.js
|   |-- puzzles.test.js
|   |-- same-as-english.js
|   |-- version.test.js
|   `-- worker.test.js
|-- tools/
|   |-- cache-name.js
|   |-- capture-screenshot.js
|   |-- generate_puzzles.py
|   `-- write-cache-name.js
|-- index.html
|-- manifest.webmanifest
|-- playwright.config.js
|-- sw.js
|-- CHANGELOG.md
`-- README.md
```

## Run locally

Requirements: Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:4173`.

The service worker answers from its cache here too, so an edit does not show on a reload. While you work on the page, let the developer tools of the browser bypass the service worker.

## Run the tests

Install the Playwright browser once:

```bash
npx playwright install chromium
```

Then run the data and browser suites:

```bash
npm test
```

Two browser tests start from an earlier state of the page and read its files from git: release 1.1.2 from the tag `v1.1.2`, and the page as it was before it had languages from the commit `ad65564`. A shallow clone has to fetch both first, as `.github/workflows/ci.yml` does.

Individual commands:

```bash
npm run test:data
npm run test:e2e
```

## Puzzle generation

`tools/generate_puzzles.py` creates solved boards through randomized backtracking, removes clues and checks uniqueness before writing `src/puzzles.js`.

```bash
python tools/generate_puzzles.py --per-level 4 --seed 2026
npm run cache
```

The Node test suite validates the checked-in catalogue again, independently of the generator. A new catalogue needs a new address as well, as the section on the architecture explains; `unit/former-releases.test.js` says what to change.

## Privacy and security

Game state and the choice of language stay on your device. The app sends no gameplay data, includes no tracking scripts and never asks for an account. The site is served as plain static files from GitHub Pages. The local test server also prevents path traversal and serves explicit content types.

## Known limitations

- Difficulty is approximated by clue count, not by rated solving techniques.
- Progress lives in one browser profile; there is no sync across devices.
- One visual theme.
- The name and the description of the installed app, the title in search results and the preview of a shared link are in English.
- Each tab keeps its language until it is loaded again.
- Offline use only kicks in after the first successful online visit.
- A new release shows only after every tab and window of the game has been closed. A browser that still has release 1.1.2 is the exception: with a network it shows the new page on its next visit.

## Roadmap

Things I might add: dark mode, a daily challenge, privacy-preserving local statistics, automated accessibility audits, and an explicit update prompt when a new service worker is ready.

## License

Released under the [MIT License](LICENSE).
