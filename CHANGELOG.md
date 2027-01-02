# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.2.0] - 2027-01-02

### Added

- The page can be read in eleven languages: English, Spanish, simplified Chinese,
  Arabic, German, Hindi, Thai, Polish, French, Russian and Japanese. A selector on
  the menu and below the game changes the language without losing the game, and
  `?lang=` in the address, the last choice or the browser decides it at the start.
  The title and the descriptions that search engines read, and the web manifest,
  stay in English.

### Changed

- A notice that is too long for one line goes on in a second one. It was cut at the
  edge of a narrow screen.
- The script and the two style sheets have new addresses, so that a browser that
  still has release 1.1.2 does not run the new page with its former files.
- The name of the cache in `sw.js` ends with a digest of the files of the page,
  which `npm run cache` writes. The unit tests fail when a file has changed and
  the name has not, because the change would never reach a browser that has the
  game (#18).

### Fixed

- A visit runs the page, the script and the style sheets of one release. The first
  visit after a release showed the new page with the former script. A release now
  takes over once every tab of the game is closed (#16).

## [1.1.2] - 2026-12-26

### Fixed

- A second tab no longer saves an older copy over the game. The tab that started
  or continued it last plays it, and any other goes back to the menu and says
  why (#11).
- "Play again" asks before it replaces a game that another tab has saved (#11).

## [1.1.1] - 2026-12-26

### Fixed

- Choosing a level while an unfinished game is saved asks before the new game
  replaces it. One wrong tap lost the game (#4).
- In a double tap on a level, the second tap no longer lands on the button that
  deletes the saved game. Such a button waits half a second (#8).
- The keys of the game act only while the board has the focus, and combinations
  with Ctrl, Alt and Cmd are left to the browser. On the menu they played the
  saved game out of sight (#5).
- When the browser cannot save a game, "Save and exit" keeps it open and says
  so (#5).

## [1.1.0] - 2026-08-03

### Changed

- The official demo moved to GitHub Pages, which publishes `main`. The game did
  not change.

## [1.0.0] - 2026-08-01

First stable release.

### Added

- Six levels with 24 puzzles, each with exactly one solution.
- Candidate notes, hints, undo and a saved game.
- Installation as an app, and offline play.

[Unreleased]: https://github.com/NishikawaButterfly/sudoku-pwa/compare/v1.2.0...HEAD
[1.2.0]: https://github.com/NishikawaButterfly/sudoku-pwa/compare/v1.1.2...v1.2.0
[1.1.2]: https://github.com/NishikawaButterfly/sudoku-pwa/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/NishikawaButterfly/sudoku-pwa/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/NishikawaButterfly/sudoku-pwa/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/NishikawaButterfly/sudoku-pwa/releases/tag/v1.0.0
