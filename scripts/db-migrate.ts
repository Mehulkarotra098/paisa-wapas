/**
 * Creates (or checks) the hosted Postgres schema. Safe to run more than once: CREATE IF NOT EXISTS under an advisory lock.
 * Usage: DATABASE_URL=... npx vite-node scripts/db-migrate.ts        (npm run db:migrate)
 * The app also does this on first use, so this is for a clean first deploy and for checking.
 */
import { openPostgres, SCHEMA_VERSION } from '../server/db';

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.error('Set DATABASE_URL (or DATABASE_URL_UNPOOLED) first.');
  process.exit(1);
}
const db = openPostgres(url, { max: 1 });
await db.ready();
const tables = (await db.all("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name")) as { table_name: string }[];
const v = (await db.get('SELECT value FROM meta WHERE key = ?', 'schema_version')) as { value: string };
console.log(`schema ${v.value} (expected ${SCHEMA_VERSION}); tables: ${tables.map((t) => t.table_name).join(', ')}`);
await db.close();
