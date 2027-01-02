// The entries of a language file that may read as the English ones do: names and words that a
// language writes as English does. "all" holds for every language. Add an entry under a language
// with the reason.
export const SAME_AS_ENGLISH = {
  all: [
    // The name of the game.
    'document.title',
    'header.name',
  ],
  es: [
    // "Pro" is the Spanish word too.
    'level.pro',
    // A comma stands between two numbers of a list, here and wherever else this entry is named.
    'cell.candidates.list',
  ],
  'zh-Hans': [],
  ar: [],
  de: ['cell.candidates.list'],
  hi: ['cell.candidates.list'],
  th: ['cell.candidates.list'],
  pl: [
    // "Pro" and "Menu" are Polish words too.
    'level.pro',
    'result.menu',
    'cell.candidates.list',
  ],
  fr: [
    // "Expert", "Pro", "Notes", "Pause" and "Menu" are French words too.
    'level.expert',
    'level.pro',
    'tools.notes',
    'tools.pause',
    'result.menu',
    'cell.candidates.list',
  ],
  ru: ['cell.candidates.list'],
  ja: [],
};
