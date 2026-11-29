// Deletes ONLY the scoped demo database (data/*.demo.db). Refuses any other path.
import { existsSync, rmSync } from 'node:fs';
import { resolve, relative, basename } from 'node:path';

const target = resolve(process.env.PW_DB_PATH ?? 'data/paisa-wapas.demo.db');
const rel = relative(resolve('data'), target);
if (rel.startsWith('..') || !basename(target).endsWith('.demo.db')) {
  console.error(`Refusing to reset ${target}: only data/*.demo.db can be reset.`);
  process.exit(1);
}
for (const f of [target, `${target}-wal`, `${target}-shm`]) if (existsSync(f)) rmSync(f);
console.log(`Demo database reset: ${target}. It is recreated with the schema on next start; scenes are seeded from the /demo console.`);
