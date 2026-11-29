import { createHash, randomBytes } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppError } from './errors.js';
import { nowIso, type Db } from './db.js';

/* ---------------- ids ---------------- */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function opaqueId(prefix: string, len = 10): string {
  const bytes = randomBytes(len);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return `${prefix}${out}`;
}

/* ---------------- sessions ---------------- */
export type Persona = `customer:${string}` | 'merchant:sharma' | 'cashier:raju' | 'rider:imran';
export interface Grant {
  runId: string;
  persona: Persona;
}
export interface Session {
  id: string;
  role: 'viewer' | 'presenter';
  grants: Grant[];
  stage: Record<string, string>;
}
declare module 'express-serve-static-core' {
  interface Request {
    session: Session;
    requestId: string;
  }
}

const COOKIE = 'pw_sid';

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export async function loadSession(db: Db, id: string): Promise<Session | null> {
  const row = await db.get('SELECT id, role, grants, stage FROM sessions WHERE id = ?', id) as
    | { id: string; role: Session['role']; grants: string; stage: string }
    | undefined;
  if (!row) return null;
  return { id: row.id, role: row.role, grants: JSON.parse(row.grants), stage: JSON.parse(row.stage) };
}

export async function saveSession(db: Db, s: Session) {
  await db.run('UPDATE sessions SET role = ?, grants = ?, stage = ? WHERE id = ?', s.role, JSON.stringify(s.grants), JSON.stringify(s.stage), s.id);
}

export function sessionMiddleware(db: Db) {
  return (req: Request, res: Response, next: NextFunction) => {
    req.requestId = opaqueId('req-', 8);
    // health checks and uptime monitors need no session (and must not create rows)
    if (req.method === 'GET' && req.path === '/health') return void db.ready().then(() => next(), next);
    db.ready()
      .then(() => attachSession(db, req, res))
      .then(() => next(), next);
  };
}

async function attachSession(db: Db, req: Request, res: Response) {
  {
    const secure = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    const sid = parseCookies(req.headers.cookie)[COOKIE];
    let s = sid && /^sid-[A-Z0-9]{24}$/.test(sid) ? await loadSession(db, sid) : null;
    if (!s) {
      s = { id: opaqueId('sid-', 24), role: 'viewer', grants: [], stage: {} };
      await db.run('INSERT INTO sessions (id, role, grants, stage, created_at) VALUES (?, ?, ?, ?, ?)', s.id, s.role, '[]', '{}', nowIso());
      res.setHeader('Set-Cookie', `${COOKIE}=${s.id}; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400${secure}`);
    }
    req.session = s;
  }
}

/** Same-origin guard for state-changing requests driven by the cookie session. */
export function csrfGuard(req: Request, _res: Response, next: NextFunction) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (req.headers['x-pw-demo'] !== '1') return next(new AppError('CSRF', 403, 'This request was blocked. Reload the page and try again.'));
  const origin = req.headers.origin;
  if (origin) {
    const host = req.headers.host;
    try {
      if (new URL(origin).host !== host) return next(new AppError('CSRF', 403, 'Cross-site request blocked.'));
    } catch {
      return next(new AppError('CSRF', 403, 'Cross-site request blocked.'));
    }
  }
  next();
}

export function hasGrant(s: Session, runId: string, persona: Persona) {
  return s.grants.some((g) => g.runId === runId && g.persona === persona);
}
export function requireGrant(s: Session, runId: string, persona: Persona) {
  if (!hasGrant(s, runId, persona)) {
    throw new AppError('FORBIDDEN', 403, 'This page belongs to a different account. Open it again from the start page.');
  }
}
export function anyGrant(s: Session, runId: string) {
  return s.grants.some((g) => g.runId === runId);
}
export function actorOf(p: Persona) {
  return p;
}

/* ---------------- idempotent commands ---------------- */
export function stableHash(payload: unknown): string {
  const norm = (v: unknown): unknown =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, norm(x)]))
      : Array.isArray(v)
        ? v.map(norm)
        : v;
  return createHash('sha256').update(JSON.stringify(norm(payload))).digest('hex');
}

export async function findCommand(db: Db, runId: string, scope: string, key: string, payload: unknown): Promise<string | null> {
  const row = await db.get('SELECT payload_hash, resource_id FROM commands WHERE run_id = ? AND scope = ? AND idem_key = ?', runId, scope, key) as
    | { payload_hash: string; resource_id: string }
    | undefined;
  if (!row) return null;
  if (row.payload_hash !== stableHash(payload)) {
    throw new AppError('IDEMPOTENCY_KEY_REUSED', 409, 'This request key was already used for a different request. Start again from a fresh review.');
  }
  return row.resource_id;
}

export async function saveCommand(db: Db, runId: string, scope: string, key: string, actor: string, payload: unknown, resourceId: string) {
  await db.run('INSERT INTO commands (run_id, scope, idem_key, actor, payload_hash, resource_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', 
    runId,
    scope,
    key,
    actor,
    stableHash(payload),
    resourceId,
    nowIso(),
  );
}

export function validKey(k: unknown): k is string {
  return typeof k === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(k);
}

/* ---------------- server-sent events ---------------- */
export class Hub {
  private subs = new Map<string, Set<Response>>();
  subscribe(runId: string, res: Response) {
    let set = this.subs.get(runId);
    if (!set) this.subs.set(runId, (set = new Set()));
    set.add(res);
    return () => set!.delete(res);
  }
  notify(runId: string, module: string) {
    const set = this.subs.get(runId);
    if (!set) return;
    const msg = `event: change\ndata: ${JSON.stringify({ runId, module, at: Date.now() })}\n\n`;
    for (const r of set) r.write(msg);
  }
  closeAll() {
    for (const set of this.subs.values()) for (const r of set) r.end();
    this.subs.clear();
  }
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
