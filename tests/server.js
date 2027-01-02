import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSite, HOST } from './site.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env.PORT || 4173);

createSite(ROOT, { 'Cache-Control': 'no-store' }).listen(PORT, HOST, () => {
  console.log(`Sudoku PWA available at http://${HOST}:${PORT}`);
});
