import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { AppError } from './errors.js';

export type Db = DatabaseSync;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('viewer','presenter')),
  grants TEXT NOT NULL DEFAULT '[]',
  stage TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  scene TEXT NOT NULL CHECK (scene IN ('bakipay','ak-normal','ak-reversed','jod-normal','jod-mismatch')),
  owner_sid TEXT NOT NULL REFERENCES sessions(id),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','RESET')),
  created_at TEXT NOT NULL,
  reset_at TEXT
);
CREATE TABLE IF NOT EXISTS state (
  run_id TEXT NOT NULL REFERENCES runs(id),
  module TEXT NOT NULL CHECK (module IN ('bakipay','aajkikamai','jod')),
  version INTEGER NOT NULL,
  doc TEXT NOT NULL,
  PRIMARY KEY (run_id, module)
);
CREATE TABLE IF NOT EXISTS commands (
  run_id TEXT NOT NULL REFERENCES runs(id),
  scope TEXT NOT NULL,
  idem_key TEXT NOT NULL,
  actor TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  resource_id TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (run_id, scope, idem_key)
);
CREATE TABLE IF NOT EXISTS provider_events (
  run_id TEXT NOT NULL REFERENCES runs(id),
  provider_ref TEXT NOT NULL,
  outcome TEXT NOT NULL,
  applied_at TEXT NOT NULL,
  PRIMARY KEY (run_id, provider_ref)
);
CREATE TABLE IF NOT EXISTS receipts (
  id TEXT NOT NULL,
  run_id TEXT NOT NULL REFERENCES runs(id),
  module TEXT NOT NULL,
  source_id TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  doc TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (run_id, id),
  UNIQUE (run_id, module, source_id)
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id),
  actor TEXT NOT NULL,
  type TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_run ON events(run_id, id);
CREATE TABLE IF NOT EXISTS checkout_refs (
  ref TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id),
  customer_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mock_provider_txns (
  provider_ref TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id),
  rail TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  planned TEXT NOT NULL,
  final_outcome TEXT NOT NULL,
  queries INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS timings (
  id TEXT PRIMARY KEY,
  owner_sid TEXT NOT NULL REFERENCES sessions(id),
  run_id TEXT REFERENCES runs(id),
  scene TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('prototype','manual')),
  label TEXT NOT NULL CHECK (label IN ('Rehearsal','Live')),
  endpoint TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  elapsed_ms INTEGER,
  status TEXT NOT NULL CHECK (status IN ('RUNNING','COMPLETE','INCOMPLETE','INVALID')),
  operator TEXT,
  note TEXT
);
`;

export const SCHEMA_VERSION = '1';

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get('schema_version') as { value: string } | undefined;
  if (!row) db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('schema_version', SCHEMA_VERSION);
  else if (row.value !== SCHEMA_VERSION) throw new Error(`Demo DB schema ${row.value} does not match ${SCHEMA_VERSION}. Run npm run seed:reset.`);
  return db;
}

/** Synchronous transaction. node:sqlite is synchronous, so nothing else runs between BEGIN and COMMIT. */
export function tx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function nowIso() {
  return new Date().toISOString();
}

export function readState<T>(db: Db, runId: string, module: string): { version: number; doc: T } {
  const row = db.prepare('SELECT version, doc FROM state WHERE run_id = ? AND module = ?').get(runId, module) as
    | { version: number; doc: string }
    | undefined;
  if (!row) throw new AppError('NOT_FOUND', 404, 'This demo scene was not found. Start a fresh run from the demo console.');
  return { version: row.version, doc: JSON.parse(row.doc) as T };
}

export function writeState(db: Db, runId: string, module: string, expectedVersion: number, doc: unknown): number {
  const res = db
    .prepare('UPDATE state SET version = version + 1, doc = ? WHERE run_id = ? AND module = ? AND version = ?')
    .run(JSON.stringify(doc), runId, module, expectedVersion);
  if (res.changes !== 1) throw new AppError('CONCURRENT_UPDATE', 409, 'Something changed at the same moment. Try again.', true);
  return expectedVersion + 1;
}

export function insertState(db: Db, runId: string, module: string, doc: unknown) {
  db.prepare('INSERT INTO state (run_id, module, version, doc) VALUES (?, ?, 1, ?)').run(runId, module, JSON.stringify(doc));
}

export function logEvent(db: Db, runId: string, actor: string, type: string, data: Record<string, unknown> = {}) {
  db.prepare('INSERT INTO events (run_id, actor, type, data, created_at) VALUES (?, ?, ?, ?, ?)').run(
    runId,
    actor,
    type,
    JSON.stringify(data),
    nowIso(),
  );
}

export function insertReceipt(db: Db, runId: string, id: string, module: string, sourceId: string, amountPaise: number, doc: unknown) {
  db.prepare('INSERT INTO receipts (id, run_id, module, source_id, amount_paise, doc, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    id,
    runId,
    module,
    sourceId,
    amountPaise,
    JSON.stringify(doc),
    nowIso(),
  );
}

/** Records a provider outcome exactly once. Returns false if this provider event was already applied. */
export function claimProviderEvent(db: Db, runId: string, providerRef: string, outcome: string): boolean {
  const res = db
    .prepare('INSERT OR IGNORE INTO provider_events (run_id, provider_ref, outcome, applied_at) VALUES (?, ?, ?, ?)')
    .run(runId, providerRef, outcome, nowIso());
  return res.changes === 1;
}
