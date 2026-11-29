import { attachDatabasePool } from '@vercel/functions';
import { createApp } from './app.js';
import type { PgDb } from './db.js';

/**
 * Vercel Function entry (the public link). With DATABASE_URL (Neon, connected through the Vercel
 * Marketplace) all demo state lives in Postgres, so every visitor and every server instance sees the
 * same runs. Without it, it falls back to this instance's /tmp SQLite file (resets when recycled).
 * The stage laptop still runs `npm run demo` on local SQLite with no network.
 */
const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || undefined;

const made = createApp({
  databaseUrl,
  dbPath: process.env.PW_DB_PATH ?? '/tmp/paisa-wapas.demo.db',
  latencyMs: Number(process.env.PW_PROVIDER_LATENCY_MS ?? 2000),
  sse: false,
  hosted: true,
  ai: { enabled: process.env.PW_AI === 'live', model: process.env.PW_AI_MODEL || undefined },
});

// release idle Postgres connections cleanly before the instance is suspended
if (made.db.kind === 'postgres') attachDatabasePool((made.db as PgDb).pool);

export default made.app;
