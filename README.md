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
- Full keyboard play: roving focus on the grid, arrow-key navigation, descriptive cell labels, and keys that play only while the board has the focus

The touch layout works on phones, tablets and desktop browsers. The app installs through a web manifest and keeps an offline cache that is isolated to this app. There are no accounts, no analytics, no ads and no external runtime services.

## Tests

Dependency-free Node tests check the puzzle data: every puzzle, its stored solution and its clue count, plus a bounded solver that confirms all 24 puzzles have exactly one solution. Other tests check that the service worker stores every file the page asks for, and that the name of its cache follows from those files. Playwright then plays through the app in desktop Chrome and a Pixel 7 viewport. The regression suite covers persistence, the question before a saved game is replaced, a game open in two tabs, corrupt saved state, notes, pause, mistakes, undo, modal isolation, keyboard navigation and the terminal completion state. It also covers the service worker: the step from one release to the next, a release that cannot be stored whole, and play without a network. GitHub Actions runs everything on each push to `main` and each pull request.

> Difficulty labels are based on clue counts (42 to 25), not on a human-solving-technique rating.

## Architecture

```mermaid
flowchart LR
    UI["Semantic HTML + responsive CSS"] --> APP["Game controller (ES modules)"]
    APP --> DATA["Validated puzzle catalogue"]
    APP --> STORE["Browser localStorage"]
    SW["Service worker"] --> CACHE["Versioned app-shell cache"]
    TESTS["Node + Playwright tests"] --> APP
    TESTS --> DATA
```

The browser loads a static app shell. `src/app.js` owns game state and presentation; `src/puzzles.js` holds the generated puzzle/solution pairs. Puzzles are precomputed, so generation and uniqueness checks never run in the browser. Progress stays in localStorage behind a strict boundary: malformed or inconsistent data is rejected instead of rendered, and a finished board is terminal, so it cannot be edited or silently saved again. The saved game names the tab that plays it, and a tab that finds another name there goes back to the menu instead of saving its older copy.

The service worker keeps each visit on one release. It stores all the files of a release in a cache of its own and answers the page, the scripts and the style sheets from there; only a file that is not stored comes from the network. So a release reaches a reader on a visit after the one that downloaded it: the new worker stores the new files in the background, the page says that an update is ready, and the new release takes over once every tab and window of the game is closed. A reload alone does not bring it. If one file of a release cannot be stored, the release before it stays and the browser tries again on a later visit. A browser that has the game looks for a release in `sw.js` alone, so the name of the cache there ends with a digest of the files. After each change of a file of the page, run `npm run cache`, which writes the name; without a new name the change never reaches such a browser. The unit tests refuse a stale name, and `npm run cache:check` only says whether it is current.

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
|   |-- professional.css
|   |-- puzzles.js
|   `-- styles.css
|-- tests/
|   |-- run-e2e.js
|   |-- server.js
|   |-- site.js
|   |-- smoke.spec.js
|   `-- worker.spec.js
|-- unit/
|   |-- cache-name.test.js
|   |-- puzzles.test.js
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

One browser test starts from release 1.1.2 and reads its files from the git tag `v1.1.2`. A shallow clone has to fetch that tag first.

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

The Node test suite validates the checked-in catalogue again, independently of the generator.

## Privacy and security

Game state stays on your device. The app sends no gameplay data, includes no tracking scripts and never asks for an account. The site is served as plain static files from GitHub Pages. The local test server also prevents path traversal and serves explicit content types.

## Known limitations

- Difficulty is approximated by clue count, not by rated solving techniques.
- Progress lives in one browser profile; there is no sync across devices.
- English only, one visual theme.
- Offline use only kicks in after the first successful online visit.
- A new release shows only after every tab and window of the game has been closed.

## Roadmap

Things I might add: dark mode, a daily challenge, privacy-preserving local statistics, translations, automated accessibility audits, and an explicit update prompt when a new service worker is ready.

## License

Released under the [MIT License](LICENSE).
