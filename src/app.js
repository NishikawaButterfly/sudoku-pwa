import {
  FALLBACK_LANGUAGE,
  LANGUAGES,
  chooseLanguage,
  createTranslator,
  languageFileOf,
  piecesOf,
  readStoredLanguage,
  storeLanguage,
} from './i18n.js';
import { PUZZLES } from './puzzles.js';

const STORAGE_KEY = 'sudoku-instantaneo-state-v2';
const STATE_VERSION = 3;
const HISTORY_LIMIT = 100;
const DOUBLE_TAP_MS = 500;
// The one sentence that does not come from a language file: it says that there is none.
const TEXT_UNAVAILABLE = 'The text of the page could not be loaded. Reload the page.';
// The saved game names the tab that plays it.
const TAB_ID = Math.random().toString(36).slice(2);

const byId = (id) => document.getElementById(id);
const menuScreen = byId('menuScreen');
const gameScreen = byId('gameScreen');
const boardElement = byId('board');
const numberPad = byId('numberPad');
const modal = byId('modal');
const modalContent = byId('modalContent');
const appElement = byId('main');
const languagePicker = byId('languagePicker');
const languageSelect = byId('languageSelect');
const languageNote = byId('languageNote');
const toast = byId('toast');

let game = null;
let gameClaimed = false;
let selected = -1;
let notesMode = false;
let paused = false;
let completed = false;
let timerId = null;
let history = [];
let lastFocusedElement = null;
let modalDismissible = true;

// The sentences of each language file that was read, and the ones in use. There is no translator
// until the English file has arrived, and nothing of the page can be used before.
const languageFiles = new Map();
let english = null;
let translator = null;
let languageRequests = 0;
let toastKey = null;

// What the sentence of an element needs besides the name of its entry, which is in data-i18n for
// the text and in data-i18n-attr for an attribute. So a change of language draws it again.
const textDetails = new WeakMap();
const labelDetails = new WeakMap();

const t = (key, values, options) => translator.t(key, values, options);

// A value can be a function, for one that has a translation of its own.
function sentenceOf(key, { count, values = {}, fallback } = {}) {
  const current = Object.fromEntries(
    Object.entries(values).map(([name, value]) => [name, typeof value === 'function' ? value() : value]),
  );
  if (count !== undefined) return translator.plural(key, count, current);
  return fallback !== undefined && !translator.has(key) ? fallback : t(key, current);
}

function drawText(element) {
  const key = element.dataset.i18n;
  const details = textDetails.get(element) ?? {};
  if (!details.strong) {
    element.textContent = sentenceOf(key, details);
    return;
  }
  // A sentence with words in bold: each placeholder becomes an element.
  element.replaceChildren(...piecesOf(t(key)).map(({ text, name }) => {
    if (!name) return text;
    const value = details.values[name]();
    if (!details.strong.includes(name)) return value;
    const strong = document.createElement('strong');
    strong.textContent = value;
    return strong;
  }));
}

function drawLabel(element) {
  const [attribute, key] = element.dataset.i18nAttr.split(':');
  element.setAttribute(attribute, sentenceOf(key, labelDetails.get(element)));
}

function writeText(element, key, details = {}) {
  element.dataset.i18n = key;
  textDetails.set(element, details);
  drawText(element);
}

function writeLabel(element, key, details = {}) {
  element.dataset.i18nAttr = `aria-label:${key}`;
  labelDetails.set(element, details);
  drawLabel(element);
}

// A level is known by its identifier, in the script and in the saved game. Only its name is text.
const levelKey = (level) => `level.${level}`;
const levelName = (level) => sentenceOf(levelKey(level), { fallback: level });

function readSavedGame() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeSavedGame(value) {
  try {
    localStorage.setItem(STORAGE_KEY, value);
    return true;
  } catch {
    showToast('toast.not_saved');
    return false;
  }
}

function removeSavedGame() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage may be disabled. The current game can still continue in memory.
  }
}

function readLastPuzzle(level) {
  try {
    return Number(sessionStorage.getItem(`last-${level}`));
  } catch {
    return Number.NaN;
  }
}

function writeLastPuzzle(level, index) {
  try {
    sessionStorage.setItem(`last-${level}`, String(index));
  } catch {
    // Puzzle selection still works when session storage is unavailable.
  }
}

function formatTime(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function cloneNotes(notes) {
  return notes.map((entry) => [...entry]);
}

function isIntegerBetween(value, minimum, maximum) {
  return Number.isInteger(value) && value >= minimum && value <= maximum;
}

function isValidSolution(solution) {
  if (!Array.isArray(solution) || solution.length !== 81) return false;
  if (!solution.every((value) => isIntegerBetween(value, 1, 9))) return false;

  const units = [];
  for (let row = 0; row < 9; row += 1) {
    units.push(solution.slice(row * 9, row * 9 + 9));
  }
  for (let column = 0; column < 9; column += 1) {
    units.push(Array.from({ length: 9 }, (_, row) => solution[row * 9 + column]));
  }
  for (let boxRow = 0; boxRow < 3; boxRow += 1) {
    for (let boxColumn = 0; boxColumn < 3; boxColumn += 1) {
      const unit = [];
      for (let row = 0; row < 3; row += 1) {
        for (let column = 0; column < 3; column += 1) {
          unit.push(solution[(boxRow * 3 + row) * 9 + boxColumn * 3 + column]);
        }
      }
      units.push(unit);
    }
  }
  return units.every((unit) => new Set(unit).size === 9);
}

function normalizeSavedGame(saved) {
  if (!saved || typeof saved !== 'object') return null;
  if (!Object.prototype.hasOwnProperty.call(PUZZLES, saved.level)) return null;
  if (!Array.isArray(saved.puzzle) || saved.puzzle.length !== 81) return null;
  if (!Array.isArray(saved.values) || saved.values.length !== 81) return null;
  if (!saved.puzzle.every((value) => isIntegerBetween(value, 0, 9))) return null;
  if (!saved.values.every((value) => isIntegerBetween(value, 0, 9))) return null;
  if (!isValidSolution(saved.solution)) return null;
  if (!isIntegerBetween(saved.elapsed, 0, 31_536_000)) return null;
  if (!isIntegerBetween(saved.mistakes, 0, 1_000_000)) return null;
  if (!isIntegerBetween(saved.hints, 0, 81)) return null;

  const notes = saved.notes ?? Array.from({ length: 81 }, () => []);
  if (!Array.isArray(notes) || notes.length !== 81) return null;
  const normalizedNotes = [];
  for (let index = 0; index < 81; index += 1) {
    if (saved.puzzle[index] && saved.puzzle[index] !== saved.solution[index]) return null;
    if (saved.puzzle[index] && saved.values[index] !== saved.puzzle[index]) return null;
    const entry = notes[index];
    if (!Array.isArray(entry) || !entry.every((value) => isIntegerBetween(value, 1, 9))) return null;
    const unique = [...new Set(entry)].sort((a, b) => a - b);
    if (unique.length !== entry.length) return null;
    normalizedNotes.push(saved.values[index] ? [] : unique);
  }

  return {
    version: STATE_VERSION,
    level: saved.level,
    puzzle: [...saved.puzzle],
    solution: [...saved.solution],
    values: [...saved.values],
    notes: normalizedNotes,
    elapsed: saved.elapsed,
    mistakes: saved.mistakes,
    hints: saved.hints,
  };
}

function storedGame() {
  try {
    return normalizeSavedGame(JSON.parse(readSavedGame()));
  } catch {
    return null;
  }
}

function chooseLevel(level) {
  const saved = storedGame();
  if (!saved) {
    newGame(level);
    return;
  }

  // The first button gets the focus, so it is the one that loses nothing.
  const savedLevel = () => levelName(saved.level);
  openModal([
    dialogTitle('replace.title'),
    paragraph('replace.text', { values: { level: savedLevel, time: formatTime(saved.elapsed) } }),
    dialogActions(
      dialogButton('keepGameButton', 'primary', 'replace.keep', closeModal, { values: { level: savedLevel } }),
      dialogButton('replaceGameButton', 'danger', 'replace.delete', () => {
        closeModal();
        newGame(level);
      }, { values: { level: () => levelName(level) } }),
    ),
  ]);
}

function newGame(level) {
  const available = PUZZLES[level];
  if (!available?.length) return;
  const previous = readLastPuzzle(level);
  let index = Math.floor(Math.random() * available.length);
  if (available.length > 1 && index === previous) index = (index + 1) % available.length;
  writeLastPuzzle(level, index);

  const item = available[index];
  game = {
    version: STATE_VERSION,
    level,
    puzzle: [...item.p].map(Number),
    solution: [...item.s].map(Number),
    values: [...item.p].map(Number),
    notes: Array.from({ length: 81 }, () => []),
    elapsed: 0,
    mistakes: 0,
    hints: 0,
  };

  selected = game.puzzle.findIndex((value) => value === 0);
  notesMode = false;
  paused = false;
  completed = false;
  history = [];
  showGame();
  render();
  claimGame();
  startTimer();
  focusBoard();
}

function showGame() {
  menuScreen.classList.remove('active');
  menuScreen.setAttribute('aria-hidden', 'true');
  gameScreen.classList.add('active');
  gameScreen.removeAttribute('aria-hidden');
  writeText(byId('levelBadge'), levelKey(game.level), { fallback: game.level });
  byId('pauseCover').hidden = true;
  // Below the board, so that the selector takes no place from it.
  gameScreen.append(languagePicker);
}

function showMenu() {
  // A game left in memory here would still answer to Escape, and be saved again on leaving the page.
  game = null;
  stopTimer();
  gameScreen.classList.remove('active');
  gameScreen.setAttribute('aria-hidden', 'true');
  menuScreen.classList.add('active');
  menuScreen.removeAttribute('aria-hidden');
  menuScreen.prepend(languagePicker);
  updateContinueButton();
  const target = byId('continueButton').hidden
    ? document.querySelector('[data-level="easy"]')
    : byId('continueButton');
  target?.focus({ preventScroll: true });
}

function updateContinueButton() {
  byId('continueButton').hidden = !readSavedGame();
}

function saveGame() {
  if (!game || completed) return true;
  if (leaveIfAnotherTabPlays()) return false;
  const saved = writeSavedGame(JSON.stringify({
    ...game,
    version: STATE_VERSION,
    notes: cloneNotes(game.notes),
    tab: TAB_ID,
  }));
  gameClaimed ||= saved;
  updateContinueButton();
  return saved;
}

// One game can be saved, and several tabs can show it. It belongs to the tab that
// started or continued it last. Any other holds an older copy and must not save it.
function claimGame() {
  gameClaimed = false;
  saveGame();
}

function leaveIfAnotherTabPlays() {
  if (!gameClaimed || savedBy() === TAB_ID) return false;
  closeModal({ force: true });
  showMenu();
  showToastWhenVisible('toast.other_tab');
  return true;
}

function savedBy() {
  try {
    return JSON.parse(readSavedGame())?.tab;
  } catch {
    return undefined;
  }
}

function loadGame() {
  const saved = storedGame();
  if (!saved) {
    removeSavedGame();
    updateContinueButton();
    showToast('toast.invalid');
    return;
  }

  game = saved;
  selected = game.puzzle.findIndex((value, index) => !value && !game.values[index]);
  if (selected < 0) selected = game.puzzle.findIndex((value) => value === 0);
  notesMode = false;
  paused = false;
  completed = false;
  history = [];
  showGame();
  render();
  claimGame();
  startTimer();
  focusBoard();
}

function startTimer() {
  stopTimer();
  timerId = window.setInterval(() => {
    if (!game || paused || completed) return;
    game.elapsed += 1;
    byId('timer').textContent = formatTime(game.elapsed);
    if (game.elapsed % 5 === 0) saveGame();
  }, 1000);
}

function stopTimer() {
  if (!timerId) return;
  clearInterval(timerId);
  timerId = null;
}

function render() {
  renderBoard();
  renderNumberPad();
  byId('timer').textContent = formatTime(game.elapsed);
  writeText(byId('mistakes'), 'game.mistakes', { values: { count: game.mistakes } });
  byId('notesButton').classList.toggle('active', notesMode);
  byId('notesButton').setAttribute('aria-pressed', String(notesMode));
}

// One whole sentence for each kind of cell.
function describeCell(cell, index) {
  const number = game.values[index];
  const values = { row: Math.floor(index / 9) + 1, column: index % 9 + 1, number };
  if (game.puzzle[index]) {
    writeLabel(cell, 'cell.given', { values });
  } else if (number) {
    writeLabel(cell, number === game.solution[index] ? 'cell.filled' : 'cell.incorrect', { values });
  } else if (game.notes[index].length) {
    const candidates = [...game.notes[index]];
    writeLabel(cell, 'cell.candidates', { values: { ...values, candidates: () => listOf(candidates) } });
  } else {
    writeLabel(cell, 'cell.empty', { values });
  }
}

// The language says what stands between two numbers of a list.
function listOf(numbers) {
  return numbers.map(String)
    .reduce((list, next) => t('cell.candidates.list', { list, next }, { isolate: false }));
}

function renderBoard() {
  const restoreBoardFocus = boardHasFocus();
  boardElement.replaceChildren();

  for (let row = 0; row < 9; row += 1) {
    const rowElement = document.createElement('div');
    rowElement.className = 'board-row';
    rowElement.setAttribute('role', 'row');

    for (let column = 0; column < 9; column += 1) {
      const index = row * 9 + column;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cell';
      button.dataset.index = String(index);
      button.id = `cell-${index}`;
      button.tabIndex = index === selected ? 0 : -1;
      button.setAttribute('role', 'gridcell');
      button.setAttribute('aria-rowindex', String(row + 1));
      button.setAttribute('aria-colindex', String(column + 1));
      button.setAttribute('aria-selected', String(index === selected));

      if (column === 2 || column === 5) button.classList.add('box-right');
      if (row === 2 || row === 5) button.classList.add('box-bottom');
      if (game.puzzle[index]) button.classList.add('given');

      const value = game.values[index];
      if (value) {
        button.textContent = String(value);
      } else if (game.notes[index].length) {
        const notes = document.createElement('span');
        notes.className = 'notes';
        notes.setAttribute('aria-hidden', 'true');
        for (let number = 1; number <= 9; number += 1) {
          const note = document.createElement('span');
          note.textContent = game.notes[index].includes(number) ? String(number) : '';
          notes.appendChild(note);
        }
        button.appendChild(notes);
      }

      describeCell(button, index);
      button.addEventListener('click', () => selectCell(index));
      rowElement.appendChild(button);
    }
    boardElement.appendChild(rowElement);
  }

  applyHighlights();
  if (restoreBoardFocus) focusBoard();
}

function boardHasFocus() {
  return boardElement.contains(document.activeElement);
}

function focusBoard() {
  boardElement.querySelector(`[data-index="${selected}"]`)?.focus({ preventScroll: true });
}

function selectCell(index) {
  if (paused || completed || !modal.hidden) return;
  selected = index;
  applyHighlights();
  boardElement.querySelector(`[data-index="${selected}"]`)?.focus();
}

function applyHighlights() {
  const cells = [...boardElement.querySelectorAll('.cell')];
  cells.forEach((cell, index) => {
    cell.classList.remove('peer', 'same', 'selected', 'wrong');
    cell.tabIndex = index === selected ? 0 : -1;
    cell.setAttribute('aria-selected', String(index === selected));
    cell.removeAttribute('aria-invalid');
  });
  if (selected < 0 || !cells[selected]) return;

  const selectedRow = Math.floor(selected / 9);
  const selectedColumn = selected % 9;
  const selectedBox = Math.floor(selectedRow / 3) * 3 + Math.floor(selectedColumn / 3);
  const selectedValue = game.values[selected];

  cells.forEach((cell, index) => {
    const row = Math.floor(index / 9);
    const column = index % 9;
    const box = Math.floor(row / 3) * 3 + Math.floor(column / 3);
    if (index !== selected && (row === selectedRow || column === selectedColumn || box === selectedBox)) {
      cell.classList.add('peer');
    }
    if (selectedValue && index !== selected && game.values[index] === selectedValue) {
      cell.classList.add('same');
    }
    if (!game.puzzle[index] && game.values[index] && game.values[index] !== game.solution[index]) {
      cell.classList.add('wrong');
      cell.setAttribute('aria-invalid', 'true');
    }
  });

  cells[selected].classList.add('selected');
}

function snapshot() {
  history.push({
    values: [...game.values],
    notes: cloneNotes(game.notes),
    mistakes: game.mistakes,
    hints: game.hints,
  });
  if (history.length > HISTORY_LIMIT) history.shift();
}

function interactionBlocked() {
  return !game || paused || completed || !modal.hidden;
}

function enterNumber(number) {
  if (interactionBlocked() || selected < 0 || game.puzzle[selected]) return;

  if (notesMode) {
    snapshot();
    const notes = game.notes[selected];
    const position = notes.indexOf(number);
    if (position >= 0) notes.splice(position, 1);
    else notes.push(number);
    notes.sort((a, b) => a - b);
    game.values[selected] = 0;
  } else {
    if (game.values[selected] === number) return;
    snapshot();
    game.values[selected] = number;
    game.notes[selected] = [];
    const correct = number === game.solution[selected];
    if (!correct) game.mistakes += 1;
    else removePeerNote(selected, number);
  }

  render();
  saveGame();
  checkWin();
}

function removePeerNote(index, number) {
  const row = Math.floor(index / 9);
  const column = index % 9;

  for (let other = 0; other < 81; other += 1) {
    const otherRow = Math.floor(other / 9);
    const otherColumn = other % 9;
    const sameBox = Math.floor(otherRow / 3) === Math.floor(row / 3)
      && Math.floor(otherColumn / 3) === Math.floor(column / 3);
    if (otherRow !== row && otherColumn !== column && !sameBox) continue;
    const position = game.notes[other].indexOf(number);
    if (position >= 0) game.notes[other].splice(position, 1);
  }
}

function erase() {
  if (interactionBlocked() || selected < 0 || game.puzzle[selected]) return;
  if (!game.values[selected] && !game.notes[selected].length) return;
  snapshot();
  game.values[selected] = 0;
  game.notes[selected] = [];
  render();
  saveGame();
}

function undo() {
  if (interactionBlocked() || !history.length) {
    if (!interactionBlocked()) showToast('toast.nothing_to_undo');
    return;
  }
  const previous = history.pop();
  game.values = previous.values;
  game.notes = previous.notes;
  game.mistakes = previous.mistakes;
  game.hints = previous.hints;
  render();
  saveGame();
}

function hint() {
  if (interactionBlocked()) return;
  const candidates = [];
  for (let index = 0; index < 81; index += 1) {
    if (!game.puzzle[index] && game.values[index] !== game.solution[index]) candidates.push(index);
  }
  if (!candidates.length) return;

  const index = selected >= 0 && candidates.includes(selected)
    ? selected
    : candidates[Math.floor(Math.random() * candidates.length)];

  snapshot();
  game.values[index] = game.solution[index];
  game.notes[index] = [];
  game.hints += 1;
  selected = index;
  removePeerNote(index, game.values[index]);
  render();
  showToast('toast.hint');
  saveGame();
  checkWin();
}

function renderNumberPad() {
  const focusedNumber = Number(document.activeElement?.dataset?.number);
  numberPad.replaceChildren();
  for (let number = 1; number <= 9; number += 1) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'number';
    button.dataset.number = String(number);
    button.textContent = String(number);
    writeLabel(button, 'pad.number', { values: { number } });
    const complete = game.solution.every((value, index) => value !== number || game.values[index] === number);
    button.classList.toggle('completed', complete);
    button.disabled = complete;
    button.addEventListener('click', () => enterNumber(number));
    numberPad.appendChild(button);
  }
  if (isIntegerBetween(focusedNumber, 1, 9)) {
    const button = numberPad.querySelector(`[data-number="${focusedNumber}"]`);
    if (button.disabled) focusBoard();
    else button.focus();
  }
}

function checkWin() {
  if (!game?.values.every((value, index) => value === game.solution[index])) return;
  completed = true;
  stopTimer();
  removeSavedGame();
  updateContinueButton();
  window.setTimeout(showWinModal, 150);
}

function showWinModal() {
  const { level, mistakes, hints } = game;
  const values = { level: () => levelName(level), time: formatTime(game.elapsed), mistakes, hints };
  const trophy = document.createElement('div');
  trophy.className = 'trophy';
  trophy.setAttribute('aria-hidden', 'true');
  trophy.textContent = '🏆';
  openModal([
    trophy,
    dialogTitle('result.title'),
    paragraph('result.text', { values }),
    dialogActions(
      dialogButton('shareResultButton', 'primary', 'result.share', () => (
        shareText(sentenceOf('share.result', { values }))
      )),
      dialogButton('newGameButton', 'secondary', 'result.again', () => {
        closeModal({ force: true });
        showMenu();
        chooseLevel(level);
      }),
      dialogButton('menuButton', 'secondary', 'result.menu', () => {
        closeModal({ force: true });
        showMenu();
      }),
    ),
  ], { dismissible: false });
}

function togglePause(forceResume = false) {
  if (!game || completed || !modal.hidden) return;
  paused = forceResume ? false : !paused;
  byId('pauseCover').hidden = !paused;
  if (!paused) {
    saveGame();
    if (game) focusBoard();
  } else {
    byId('resumeButton').focus();
  }
}

function confirmBackToMenu() {
  if (!game || completed) return;
  openModal([
    dialogTitle('exit.title'),
    paragraph('exit.text'),
    dialogActions(
      dialogButton('saveExitButton', 'primary', 'exit.save', () => {
        closeModal();
        if (saveGame()) showMenu();
      }),
      dialogButton('deleteExitButton', 'danger', 'exit.delete', () => {
        if (leaveIfAnotherTabPlays()) return;
        removeSavedGame();
        closeModal();
        showMenu();
      }),
      dialogButton('cancelExitButton', 'secondary', 'exit.cancel', closeModal),
    ),
  ]);
}

function showHelp() {
  const help = document.createElement('div');
  help.className = 'help';
  const list = document.createElement('ul');
  list.append(
    textElement('li', 'help.select'),
    textElement('li', 'help.notes', { values: { notes: () => t('tools.notes') }, strong: ['notes'] }),
    textElement('li', 'help.hint', { values: { hint: () => t('tools.hint') }, strong: ['hint'] }),
    textElement('li', 'help.saved'),
    textElement('li', 'help.keyboard'),
  );
  help.append(
    paragraph('help.goal', { values: { label: () => t('help.goal.label') }, strong: ['label'] }),
    list,
  );
  openModal([
    dialogTitle('help.title'),
    help,
    dialogActions(dialogButton('closeHelpButton', 'primary', 'help.close', closeModal)),
  ]);
}

// The parts of a dialog. Each text comes from the language file, by the name of its entry.
function textElement(tag, key, details) {
  const element = document.createElement(tag);
  writeText(element, key, details);
  return element;
}

const paragraph = (key, details) => textElement('p', key, details);

function dialogTitle(key) {
  const title = textElement('h2', key);
  title.id = 'modalTitle';
  return title;
}

function dialogButton(id, className, key, action, details) {
  const button = textElement('button', key, details);
  button.id = id;
  button.className = className;
  button.type = 'button';
  button.addEventListener('click', action);
  return button;
}

function dialogActions(...buttons) {
  const actions = document.createElement('div');
  actions.className = 'modal-actions';
  actions.append(...buttons);
  return actions;
}

function openModal(parts, { dismissible = true } = {}) {
  lastFocusedElement = document.activeElement;
  modalDismissible = dismissible;
  modalContent.replaceChildren(...parts);
  // A dialog can open right under the finger that asked for it. The second tap
  // of a double tap must not find a button that deletes the game.
  const dangerous = modalContent.querySelectorAll('.danger');
  dangerous.forEach((button) => { button.disabled = true; });
  setTimeout(() => dangerous.forEach((button) => { button.disabled = false; }), DOUBLE_TAP_MS);
  modal.hidden = false;
  appElement.inert = true;
  modal.querySelector('button')?.focus();
}

function closeModal({ force = false } = {}) {
  if (!modalDismissible && !force) return;
  modal.hidden = true;
  modalContent.replaceChildren();
  appElement.inert = false;
  lastFocusedElement?.focus();
}

function trapModalFocus(event) {
  const focusable = [...modal.querySelectorAll('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')];
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function showToast(key) {
  toastKey = key;
  // The worker can have something to say before the text has arrived. It is said then.
  if (!translator) return;
  toast.textContent = t(key);
  toast.classList.add('visible');
  clearTimeout(toast.timeoutId);
  toast.timeoutId = setTimeout(() => toast.classList.remove('visible'), 1800);
}

function showToastWhenVisible(key) {
  if (document.hidden) {
    document.addEventListener('visibilitychange', () => showToast(key), { once: true });
  } else {
    showToast(key);
  }
}

// The text to copy is another one where the address does not travel beside the text.
async function shareText(text, { url, copy = text } = {}) {
  try {
    if (navigator.share) {
      await navigator.share({ title: t('document.title'), text, ...(url ? { url } : {}) });
      return;
    }
    await navigator.clipboard.writeText(copy);
    showToast('toast.copied');
  } catch (error) {
    if (error?.name !== 'AbortError') showToast('toast.share_failed');
  }
}

function shareGame() {
  const url = window.location.href;
  // A mark around the address would become a part of it where it is pasted.
  const copy = t('share.game.address', { address: url }, { isolate: false });
  shareText(t('share.game'), { url, copy });
}

function moveSelection(key) {
  if (selected < 0) selected = 0;
  const row = Math.floor(selected / 9);
  const column = selected % 9;
  let next = selected;
  if (key === 'ArrowLeft' && column > 0) next -= 1;
  if (key === 'ArrowRight' && column < 8) next += 1;
  if (key === 'ArrowUp' && row > 0) next -= 9;
  if (key === 'ArrowDown' && row < 8) next += 9;
  if (key === 'Home') next = row * 9;
  if (key === 'End') next = row * 9 + 8;
  selectCell(next);
}

// Writes every text again in the language in use and keeps what the player has: no cell, button or
// dialog is made anew, so the game, the selected cell and the focus stay as they are.
function applyLanguage() {
  document.documentElement.lang = translator.code;
  document.documentElement.dir = translator.dir;
  document.title = t('document.title');
  document.querySelectorAll('[data-i18n]').forEach(drawText);
  document.querySelectorAll('[data-i18n-attr]').forEach(drawLabel);
  languageSelect.value = translator.code;
  if (toastKey) toast.textContent = toast.classList.contains('visible') ? t(toastKey) : '';
}

// The sentences of a language, from its file on this site. A file that failed is asked for again.
async function languageFile(code) {
  if (!languageFiles.has(code)) {
    const response = await fetch(languageFileOf(code));
    const sentences = response.ok ? await response.json() : null;
    if (!sentences || typeof sentences !== 'object' || Array.isArray(sentences)) throw new Error(code);
    languageFiles.set(code, sentences);
  }
  return languageFiles.get(code);
}

// Puts the page in a language. When its file cannot be read, the page stays as it is and says so.
async function useLanguage(code) {
  languageRequests += 1;
  const request = languageRequests;
  // A note that says the same again is a change only when it was empty before.
  languageNote.textContent = '';
  let sentences = null;
  try {
    sentences = await languageFile(code);
  } catch {
    sentences = null;
  }
  // The player has chosen another language in the meantime.
  if (request !== languageRequests) return false;
  if (sentences) translator = createTranslator(code, sentences, english);
  applyLanguage();
  languageNote.textContent = sentences ? '' : t('language.unavailable');
  return sentences !== null;
}

const browserStorage = () => window.localStorage;

function fillMenu() {
  document.querySelectorAll('[data-level]').forEach((button) => {
    const { level } = button.dataset;
    writeText(button.querySelector('span'), levelKey(level), { fallback: level });
    // Every puzzle of a level has the same count of clues. A unit test checks it.
    writeText(button.querySelector('small'), 'menu.clues', { count: PUZZLES[level][0].c });
  });
  writeText(byId('tip'), 'menu.tip', {
    values: { label: () => t('menu.tip.label'), notes: () => t('tools.notes') },
    strong: ['label'],
  });
}

async function start() {
  for (const { code, name } of LANGUAGES) {
    const option = document.createElement('option');
    option.value = code;
    option.lang = code;
    option.textContent = name;
    languageSelect.append(option);
  }
  try {
    english = await languageFile(FALLBACK_LANGUAGE);
  } catch {
    // Everything stays off. Nothing is kept, so a reload asks for the file again.
    byId('textUnavailable').textContent = TEXT_UNAVAILABLE;
    byId('textUnavailable').hidden = false;
    return;
  }

  const chosen = chooseLanguage({
    search: window.location.search,
    stored: readStoredLanguage(browserStorage),
    preferred: navigator.languages,
  });
  let sentences = english;
  let unavailable = false;
  if (chosen !== FALLBACK_LANGUAGE) {
    try {
      sentences = await languageFile(chosen);
    } catch {
      unavailable = true;
    }
  }
  translator = createTranslator(unavailable ? FALLBACK_LANGUAGE : chosen, sentences, english);
  fillMenu();
  applyLanguage();
  if (unavailable) languageNote.textContent = t('language.unavailable');

  document.querySelector('.skip-link').hidden = false;
  byId('helpButton').disabled = false;
  languageSelect.disabled = false;
  updateContinueButton();
  menuScreen.classList.add('active');
  if (toastKey) showToast(toastKey);
}

languageSelect.addEventListener('change', async () => {
  const code = languageSelect.value;
  if (await useLanguage(code)) storeLanguage(browserStorage, code);
});

document.querySelectorAll('[data-level]').forEach((button) => {
  button.addEventListener('click', () => chooseLevel(button.dataset.level));
});
byId('continueButton').addEventListener('click', loadGame);
byId('shareGameButton').addEventListener('click', shareGame);
byId('helpButton').addEventListener('click', showHelp);
byId('backButton').addEventListener('click', confirmBackToMenu);
byId('undoButton').addEventListener('click', undo);
byId('eraseButton').addEventListener('click', erase);
byId('notesButton').addEventListener('click', () => {
  if (interactionBlocked()) return;
  notesMode = !notesMode;
  render();
  showToast(notesMode ? 'toast.notes_on' : 'toast.notes_off');
});
byId('hintButton').addEventListener('click', hint);
byId('pauseButton').addEventListener('click', () => togglePause());
byId('resumeButton').addEventListener('click', () => togglePause(true));
modal.addEventListener('click', (event) => {
  if (event.target === modal && modalDismissible) closeModal();
});

// The press of a mouse or a finger would take the focus from the board, and the keys with it.
// The selector of the language does not open without the press.
document.addEventListener('mousedown', (event) => {
  if (boardHasFocus() && !event.target.closest('#languageSelect')) event.preventDefault();
});

document.addEventListener('keydown', (event) => {
  if (!modal.hidden) {
    if (event.key === 'Tab') trapModalFocus(event);
    if (event.key === 'Escape' && modalDismissible) closeModal();
    return;
  }
  if (!game || paused || completed) return;
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  // Escape closes the list of the selector there, not the game.
  if (event.target === languageSelect) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    confirmBackToMenu();
    return;
  }

  if (!boardHasFocus()) return;
  if (/^[1-9]$/.test(event.key)) {
    event.preventDefault();
    enterNumber(Number(event.key));
  } else if (event.key === 'Backspace' || event.key === 'Delete') {
    event.preventDefault();
    erase();
  } else if (event.key.toLowerCase() === 'n') {
    event.preventDefault();
    notesMode = !notesMode;
    render();
  } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    moveSelection(event.key);
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game && !paused && !completed) {
    paused = true;
    byId('pauseCover').hidden = false;
    saveGame();
  }
});

window.addEventListener('beforeunload', saveGame);

window.addEventListener('storage', (event) => {
  // There is no key when a tab clears the whole storage.
  if (event.key !== null && event.key !== STORAGE_KEY) return;
  if (!game) updateContinueButton();
  else if (!completed) leaveIfAnotherTabPlays();
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js')
      .then((registration) => {
        registration.addEventListener('updatefound', () => {
          const worker = registration.installing;
          worker?.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              showToast('toast.update');
            }
          });
        });
      })
      .catch(() => showToast('toast.offline'));
  });
}

menuScreen.removeAttribute('aria-hidden');
gameScreen.setAttribute('aria-hidden', 'true');
start();
