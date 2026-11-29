import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../../server/app';

export interface TestServer {
  base: string;
  server: Server;
  ctx: ReturnType<typeof createApp>['ctx'];
  close: () => Promise<void>;
}

export async function startServer(opts: { dbPath?: string } = {}): Promise<TestServer> {
  // PW_TEST_DATABASE_URL runs the same API suite against Postgres (a test database, never the live one)
  const made = createApp({ dbPath: opts.dbPath ?? ':memory:', databaseUrl: process.env.PW_TEST_DATABASE_URL || undefined, latencyMs: 0 });
  const server = made.app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', () => r()));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    server,
    ctx: made.ctx,
    close: () =>
      new Promise((r) => {
        server.close(() => void made.close().then(() => r()));
        server.closeAllConnections?.();
      }),
  };
}

/** A browser-like client with its own cookie session. */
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
export const key = (p = 'k') => `${p}-${Date.now()}-${++n}-testkey`;
