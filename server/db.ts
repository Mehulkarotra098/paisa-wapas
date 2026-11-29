import { DatabaseSync } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import pg from 'pg';
import { AppError } from './errors.js';

/**
 * Storage for demo state. Two engines behind one async interface:
 * - SQLite (node:sqlite) on a laptop and in tests: one local file, no network.
 * - Postgres (Neon) for the hosted link, where every request may land on a different server instance.
 *
 * Code always calls `ctx.db`. Inside `tx(...)` the same calls run on the transaction automatically
 * (AsyncLocalStorage), so a helper can never slip outside the transaction by accident.
 * Transactions are serialized, like SQLite's single writer: Postgres takes one advisory lock per transaction.
 */
export interface Db {
  readonly kind: 'sqlite' | 'postgres';
  get(sql: string, ...params: unknown[]): Promise<unknown>;
  all(sql: string, ...params: unknown[]): Promise<unknown[]>;
  run(sql: string, ...params: unknown[]): Promise<{ changes: number }>;
  tx<T>(fn: () => Promise<T>): Promise<T>;
  /** resolves once the schema is in place (Postgres creates it on first use, under a lock) */
  ready(): Promise<void>;
  close(): Promise<void>;
}

const TABLES = `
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
  id @@SERIAL@@,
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
CREATE INDEX IF NOT EXISTS checkout_refs_run ON checkout_refs(run_id);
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
CREATE TABLE IF NOT EXISTS rail_plans (
  run_id TEXT PRIMARY KEY REFERENCES runs(id),
  plan TEXT NOT NULL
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
CREATE INDEX IF NOT EXISTS timings_owner ON timings(owner_sid, started_at);
`;

export const SQLITE_SCHEMA = TABLES.replace('@@SERIAL@@', 'INTEGER PRIMARY KEY AUTOINCREMENT');
export const PG_SCHEMA = TABLES.replace('@@SERIAL@@', 'BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY');

/** 2 = rail plans moved from server memory into the database (additive). */
export const SCHEMA_VERSION = '2';

/* ---------------- SQLite ---------------- */
class SqliteDb implements Db {
  readonly kind = 'sqlite' as const;
  private chain: Promise<unknown> = Promise.resolve();
  private inTx = new AsyncLocalStorage<true>();
  constructor(private raw: DatabaseSync) {}

  /** Outside a transaction, wait for any running transaction; inside one, run straight away. */
  private exec<T>(f: () => T): Promise<T> {
    if (this.inTx.getStore()) {
      try {
        return Promise.resolve(f());
      } catch (e) {
        return Promise.reject(e);
      }
    }
    return this.chain.then(f);
  }
  get(sql: string, ...params: unknown[]) {
    return this.exec(() => this.raw.prepare(sql).get(...(params as never[])) as unknown);
  }
  all(sql: string, ...params: unknown[]) {
    return this.exec(() => this.raw.prepare(sql).all(...(params as never[])) as unknown[]);
  }
  run(sql: string, ...params: unknown[]) {
    return this.exec(() => ({ changes: Number(this.raw.prepare(sql).run(...(params as never[])).changes) }));
  }
  tx<T>(fn: () => Promise<T>): Promise<T> {
    if (this.inTx.getStore()) return fn(); // already inside: join the outer transaction
    const run = () =>
      this.inTx.run(true, async () => {
        this.raw.exec('BEGIN IMMEDIATE');
        try {
          const out = await fn();
          this.raw.exec('COMMIT');
          return out;
        } catch (e) {
          this.raw.exec('ROLLBACK');
          throw e;
        }
      });
    const p = this.chain.then(run);
    this.chain = p.catch(() => undefined);
    return p;
  }
  async ready() {}
  async close() {
    await this.chain;
    this.raw.close();
  }
}

export function openSqlite(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const raw = new DatabaseSync(path);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  raw.exec(SQLITE_SCHEMA);
  const row = raw.prepare('SELECT value FROM meta WHERE key = ?').get('schema_version') as { value: string } | undefined;
  if (!row) raw.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('schema_version', SCHEMA_VERSION);
  else if (row.value === '1') raw.prepare('UPDATE meta SET value = ? WHERE key = ?').run(SCHEMA_VERSION, 'schema_version'); // additive
  else if (row.value !== SCHEMA_VERSION) throw new Error(`Demo DB schema ${row.value} does not match ${SCHEMA_VERSION}. Run npm run seed:reset.`);
  return new SqliteDb(raw);
}

/* ---------------- Postgres ---------------- */
// COUNT(*) and identity ids are int8: small enough here to read as numbers.
pg.types.setTypeParser(20, (v: string) => Number.parseInt(v, 10));

/** `?` placeholders (shared with SQLite) become $1, $2 … ; quoted literals are left alone. */
export function toPgParams(sql: string): string {
  let n = 0;
  let quoted = false;
  let out = '';
  for (const ch of sql) {
    if (ch === "'") quoted = !quoted;
    out += ch === '?' && !quoted ? `$${++n}` : ch;
  }
  return out;
}

const TX_LOCK = 7_302_026; // one writer at a time, like SQLite
const MIGRATE_LOCK = 7_302_027;

class PgDb implements Db {
  readonly kind = 'postgres' as const;
  private inTx = new AsyncLocalStorage<pg.PoolClient>();
  private init?: Promise<void>;
  constructor(readonly pool: pg.Pool) {}

  private q(sql: string, params: unknown[]) {
    const client = this.inTx.getStore();
    return (client ?? this.pool).query(toPgParams(sql), params);
  }
  async get(sql: string, ...params: unknown[]) {
    return (await this.q(sql, params)).rows[0] as unknown;
  }
  async all(sql: string, ...params: unknown[]) {
    return (await this.q(sql, params)).rows as unknown[];
  }
  async run(sql: string, ...params: unknown[]) {
    return { changes: (await this.q(sql, params)).rowCount ?? 0 };
  }
  async tx<T>(fn: () => Promise<T>): Promise<T> {
    if (this.inTx.getStore()) return fn();
    const client = await this.pool.connect();
    try {
      // one round trip: open, bound the wait, take the writer lock
      await client.query(`BEGIN; SET LOCAL lock_timeout = '8s'; SET LOCAL statement_timeout = '15s'; SELECT pg_advisory_xact_lock(${TX_LOCK});`);
      const out = await this.inTx.run(client, fn);
      await client.query('COMMIT');
      return out;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }
  ready() {
    this.init ??= this.migrate().catch((e) => {
      this.init = undefined; // try again on the next request
      throw e;
    });
    return this.init;
  }
  private async migrate() {
    try {
      const r = await this.pool.query('SELECT value FROM meta WHERE key = $1', ['schema_version']);
      if (r.rows[0]?.value === SCHEMA_VERSION) return;
    } catch (e) {
      if ((e as { code?: string }).code !== '42P01') throw e; // 42P01 = no tables yet
    }
    const client = await this.pool.connect();
    try {
      // concurrent cold starts wait here instead of racing CREATE TABLE
      await client.query(`BEGIN; SELECT pg_advisory_xact_lock(${MIGRATE_LOCK});`);
      await client.query(PG_SCHEMA);
      const r = await client.query('SELECT value FROM meta WHERE key = $1', ['schema_version']);
      const v = r.rows[0]?.value as string | undefined;
      if (!v) await client.query('INSERT INTO meta (key, value) VALUES ($1, $2)', ['schema_version', SCHEMA_VERSION]);
      else if (v !== SCHEMA_VERSION) throw new Error(`Hosted DB schema ${v} does not match ${SCHEMA_VERSION}.`);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }
  async close() {
    await this.pool.end();
  }
}

export function openPostgres(url: string, opts: { max?: number } = {}): PgDb {
  const pool = new pg.Pool({
    // Neon hands out sslmode=require; pg already verifies fully, so say so explicitly
    connectionString: url.replace(/sslmode=(require|prefer|verify-ca)/, 'sslmode=verify-full'),
    max: opts.max ?? 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 8_000,
  });
  pool.on('error', (e) => console.error('[paisa-wapas] idle database client error:', e.message));
  return new PgDb(pool);
}
export type { PgDb };

/* ---------------- helpers ---------------- */
export function tx<T>(db: Db, fn: () => Promise<T>): Promise<T> {
  return db.tx(fn);
}

export function nowIso() {
  return new Date().toISOString();
}

export async function readState<T>(db: Db, runId: string, module: string): Promise<{ version: number; doc: T }> {
  const row = (await db.get('SELECT version, doc FROM state WHERE run_id = ? AND module = ?', runId, module)) as { version: number; doc: string } | undefined;
  if (!row) throw new AppError('NOT_FOUND', 404, 'This demo scene was not found. Start a fresh run from the demo console.');
  return { version: row.version, doc: JSON.parse(row.doc) as T };
}

export async function writeState(db: Db, runId: string, module: string, expectedVersion: number, doc: unknown): Promise<number> {
  const res = await db.run('UPDATE state SET version = version + 1, doc = ? WHERE run_id = ? AND module = ? AND version = ?', JSON.stringify(doc), runId, module, expectedVersion);
  if (res.changes !== 1) throw new AppError('CONCURRENT_UPDATE', 409, 'Something changed at the same moment. Try again.', true);
  return expectedVersion + 1;
}

export async function insertState(db: Db, runId: string, module: string, doc: unknown) {
  await db.run('INSERT INTO state (run_id, module, version, doc) VALUES (?, ?, 1, ?)', runId, module, JSON.stringify(doc));
}

export async function logEvent(db: Db, runId: string, actor: string, type: string, data: Record<string, unknown> = {}) {
  await db.run('INSERT INTO events (run_id, actor, type, data, created_at) VALUES (?, ?, ?, ?, ?)', runId, actor, type, JSON.stringify(data), nowIso());
}

export async function insertReceipt(db: Db, runId: string, id: string, module: string, sourceId: string, amountPaise: number, doc: unknown) {
  await db.run(
    'INSERT INTO receipts (id, run_id, module, source_id, amount_paise, doc, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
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
export async function claimProviderEvent(db: Db, runId: string, providerRef: string, outcome: string): Promise<boolean> {
  const res = await db.run(
    'INSERT INTO provider_events (run_id, provider_ref, outcome, applied_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
    runId,
    providerRef,
    outcome,
    nowIso(),
  );
  return res.changes === 1;
}
