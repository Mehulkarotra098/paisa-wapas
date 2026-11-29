// Drop-in replacement for tests/api/helpers.ts that points the existing API suite at the public link.
// Row counts (2 tests) are read straight from Neon via QA_DB_URL; nothing secret is printed.
import pg from 'pg';

export const LIVE = process.env.QA_BASE ?? 'https://paisa-wapas.vercel.app';

export interface TestServer {
  base: string;
  ctx: { db: { get: (sql: string, ...p: unknown[]) => Promise<unknown> } };
  close: () => Promise<void>;
}

function toPg(sql: string) {
  let n = 0;
  return sql.replace(/\?/g, () => '$' + String(++n));
}

export async function startServer(): Promise<TestServer> {
  const url = process.env.QA_DB_URL;
  const pool = url ? new pg.Pool({ connectionString: url.replace(/sslmode=require/, 'sslmode=verify-full'), max: 1 }) : null;
  return {
    base: LIVE,
    ctx: {
      db: {
        get: async (sql: string, ...p: unknown[]) => {
          if (!pool) throw new Error('QA_DB_URL not set');
          const r = await pool.query(toPg(sql), p);
          const row = r.rows[0];
          return row && 'n' in row ? { n: Number(row.n) } : row;
        },
      },
    },
    close: async () => {
      await pool?.end();
    },
  };
}

export class Client {
  cookie = '';
  constructor(private base: string) {}
  async req<T = Record<string, unknown>>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(this.base + '/api' + path, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(method !== 'GET' ? { 'x-pw-demo': '1' } : {}),
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const json = (await res.json()) as T & { error?: { code: string; message: string } };
    return { status: res.status, body: json };
  }
  get<T = Record<string, unknown>>(p: string) {
    return this.req<T>('GET', p);
  }
  post<T = Record<string, unknown>>(p: string, b: unknown = {}) {
    return this.req<T>('POST', p, b);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Any = any;

export async function presenterWithStage(base: string) {
  const c = new Client(base);
  await c.post('/demo/presenter');
  const stage = await c.post<Any>('/demo/stage');
  const run = (scene: string) => stage.body.scenes.find((x: Any) => x.scene === scene);
  return { c, stage: stage.body, run, runId: (scene: string) => run(scene).run.id as string };
}

let n = 0;
export const key = (p = 'k') => `${p}-${Date.now()}-${++n}-qalive${Math.floor(Math.random() * 1e6)}`;
