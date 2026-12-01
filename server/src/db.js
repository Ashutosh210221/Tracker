import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

// node:sqlite is a built-in Node module (stable enough for this, though
// Node still labels it experimental as of this writing — it'll print one
// harmless warning line on startup). Using it instead of a package like
// better-sqlite3 means zero native compilation step for anyone cloning
// this project: no build tools, no platform-specific binaries, it just
// works wherever Node itself works.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(path.join(dataDir, 'safezone.db'));

// Deliberately narrow: this table holds only the durable "pairing" —
// who's in the session and what code/tokens/radius it uses. It does NOT
// have columns for live GPS coordinates, connection status, or alert
// state. Those stay in-memory only (see sessionStore.js) so that the
// original privacy property — no location trail ever touches disk —
// holds even with this persistence layer added on top.
db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    code TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    last_activity INTEGER NOT NULL,
    radius_meters REAL NOT NULL,
    watcher_token TEXT NOT NULL,
    sharer_token TEXT
  )
`);
