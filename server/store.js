import fs from 'node:fs';
import path from 'node:path';
import { INITIAL_DB } from './seed.js';
import { StoreCore, cloneDb } from './store-core.js';

export {
  VALID_THEME_IDS,
  VALID_LAYOUT_STYLES,
  VALID_FONT_STYLES,
  VALID_RADIUS_STYLES,
  VALID_ORDER_STATUSES,
  VALID_PAYMENT_METHODS,
  EDIT_WINDOW_MS,
  slugify,
  sanitizePublicVenue,
} from './store-core.js';

function readDiskDb(dbPath) {
  const dir = path.dirname(dbPath);
  fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(dbPath)) {
    try {
      const raw = fs.readFileSync(dbPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.venues) && Array.isArray(parsed.menuItems)) {
        return parsed;
      }
    } catch {
      // Re-seed if corrupt
    }
  }
  const seeded = cloneDb(INITIAL_DB);
  writeDiskDb(dbPath, seeded);
  return seeded;
}

function writeDiskDb(dbPath, nextDb) {
  const dir = path.dirname(dbPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${dbPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(nextDb, null, 2), 'utf8');
  fs.renameSync(tmpPath, dbPath);
}

export class Store extends StoreCore {
  constructor(dbPath) {
    super(readDiskDb(dbPath), (nextDb) => writeDiskDb(dbPath, nextDb));
    this.dbPath = dbPath;
  }
}
