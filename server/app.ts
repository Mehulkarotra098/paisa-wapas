import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { openPostgres, openSqlite, type Db } from './db.js';
import { AppError, errorBody } from './errors.js';
import { Hub, anyGrant, csrfGuard, sessionMiddleware, saveSession } from './infra.js';
import { MockRail } from './adapters/provider.js';
import { createLineWriter, type Transport } from './adapters/llm.js';
import * as ai from './services/ai.js';
import type { Ctx, SceneKey } from './context.js';
import * as demo from './services/demo.js';
import * as baki from './services/bakipay.js';
import * as ak from './services/aajkikamai.js';
import * as jod from './services/jod.js';
import { validateFixtures } from './fixtures/validate.js';

export interface AppOptions {
  /** local SQLite file (laptop, tests); ignored when databaseUrl is set */
  dbPath?: string;
  /** Postgres connection string (Neon) for the hosted link */
  databaseUrl?: string;
  latencyMs?: number;
  webDist?: string;
  /** false on hosted serverless previews: clients poll instead of holding a stream open */
  sse?: boolean;
  /** the public hosted link (Vercel) */
  hosted?: boolean;
  /** live model lines; off unless enabled (then 3 s timeout + canned fallback) */
  ai?: { enabled: boolean; model?: string; transport?: Transport; log?: (m: string) => void };
}

type Handler = (req: Request, res: Response) => unknown;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  Promise.resolve()
    .then(() => fn(req, res))
    .then((out) => {
      if (out !== undefined && !res.headersSent) res.json(out);
    })
    .catch(next);
};

export function createApp(opts: AppOptions) {
  const db: Db = opts.databaseUrl ? openPostgres(opts.databaseUrl) : openSqlite(opts.dbPath ?? ':memory:');
  const hub = new Hub();
  const rail = new MockRail(db, opts.latencyMs ?? 0);
  const ctx: Ctx = { db, hub, rail };
  const writer = createLineWriter({ enabled: opts.ai?.enabled ?? false, model: opts.ai?.model, transport: opts.ai?.transport, log: opts.ai?.log });
  const fixtureCheck = validateFixtures();
  if (!fixtureCheck.ok) console.error('[paisa-wapas] fixture validation failed:', fixtureCheck.problems);

  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });

  const api = express.Router();
  api.use(express.json({ limit: '16kb' }));
  api.use(sessionMiddleware(db));
  api.use(csrfGuard);
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  /* ---- health & session ---- */
  api.get(
    '/health',
    wrap(async () => {
      let dbOk = true;
      try {
        await db.get('SELECT 1');
      } catch {
        dbOk = false;
      }
      const live = writer.mode().path === 'live';
      const pgDb = db.kind === 'postgres';
      return {
        ok: dbOk && fixtureCheck.ok,
        api: 'ok',
        db: dbOk ? 'ok' : 'error',
        storage: pgDb ? 'Neon Postgres (hosted; every visitor and server instance shares it)' : 'SQLite (one local file)',
        moneyRails: 'mock (local, no network)',
        taxRecords: 'synthetic samples (local)',
        ai: writer.mode(),
        fixtures: fixtureCheck,
        hosted: Boolean(opts.hosted),
        externalCalls:
          [pgDb ? 'demo database (Neon Postgres, synthetic data only)' : null, live ? 'LLM (PW_AI=live; canned fallback on failure or after 3 s)' : null]
            .filter(Boolean)
            .join(' + ') || 'none',
        node: process.version,
      };
    }),
  );
  api.get(
    '/session',
    wrap((req) => ({ role: req.session.role, grants: req.session.grants, stage: req.session.stage })),
  );

  /* ---- demo console ---- */
  api.post(
    '/demo/presenter',
    wrap(async (req) => {
      req.session.role = 'presenter';
      await saveSession(db, req.session);
      return { role: 'presenter' };
    }),
  );
  api.get('/demo/stage', wrap((req) => demo.stageView(ctx, req.session)));
  api.post('/demo/stage', wrap((req, res) => (res.status(201), demo.startStage(ctx, req.session))));
  api.post(
    '/demo/runs',
    wrap(async (req, res) => {
      const run = await demo.createRun(ctx, req.session, req.body?.scene as SceneKey);
      res.status(201);
      return { run, stage: await demo.stageView(ctx, req.session) };
    }),
  );
  api.post(
    '/demo/runs/:runId/reset',
    wrap(async (req) => {
      const run = await demo.resetRun(ctx, req.session, req.params.runId);
      return { run, stage: await demo.stageView(ctx, req.session) };
    }),
  );
  api.post('/demo/runs/:runId/provider', wrap((req) => demo.setProviderPlan(ctx, req.session, req.params.runId, req.body?.nextOutcome)));
  api.post(
    '/demo/runs/:runId/inject',
    wrap(async (req) => {
      const run = await demo.activeRun(db, req.params.runId);
      demo.requireOwner(req.session, run);
      const action = req.body?.action;
      if (action === 'ramesh-balance-change' && run.scene === 'bakipay') await baki.injectBalanceChange(ctx, run.id);
      else if (typeof action === 'string' && action.startsWith('cash-clock-') && run.scene === 'bakipay') await baki.advanceClock(ctx, run.id, action);
      else if (typeof action === 'string' && ak.AK_INJECT_KEYS.includes(action) && run.scene.startsWith('ak-')) return { ok: true, action, result: await ak.injectAk(ctx, run.id, action) };
      else if (action === 'zomato-26as-update' && run.scene === 'jod-mismatch') await jod.injectZomatoUpdate(ctx, run.id);
      else throw new AppError('BAD_REQUEST', 400, 'That control does not apply to this scene.');
      return { ok: true, action };
    }),
  );
  api.get('/demo/runs/:runId/events', wrap(async (req) => ({ events: await demo.auditTrail(ctx, req.session, req.params.runId) })));
  api.post('/demo/session/persona', wrap((req) => demo.grantPersona(ctx, req.session, req.body ?? {})));
  api.post('/demo/timings', wrap(async (req, res) => (res.status(201), { timing: await demo.startTiming(ctx, req.session, req.body ?? {}) })));
  api.post('/demo/timings/:id/stop', wrap(async (req) => ({ timing: await demo.stopTiming(ctx, req.session, req.params.id, req.body ?? {}) })));
  api.get('/demo/results', wrap((req) => demo.results(ctx, req.session)));

  /* ---- live updates ---- */
  api.get('/runs/:runId/stream', async (req, res, next) => {
    // hosted link: no long-lived streams on serverless; the client polls instead
    if (opts.sse === false) return void res.status(204).end();
    try {
      const run = await demo.getRun(db, req.params.runId);
      if (!anyGrant(req.session, run.id) && run.owner_sid !== req.session.id) throw new AppError('FORBIDDEN', 403, 'Not allowed.');
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();
      res.write(`event: hello\ndata: {}\n\n`);
      const unsub = hub.subscribe(run.id, res);
      const ping = setInterval(() => res.write(': ping\n\n'), 20000);
      req.on('close', () => {
        clearInterval(ping);
        unsub();
      });
    } catch (e) {
      next(e);
    }
  });
  /* one stream per browser window for all the runs it shows (browsers allow ~6 connections per site) */
  api.get('/streams', async (req, res, next) => {
    if (opts.sse === false) return void res.status(204).end();
    try {
      const ids = [...new Set(String(req.query.runs ?? '').split(',').filter((x) => /^RUN-[A-Z0-9]{10}$/.test(x)))].slice(0, 12);
      const allowed: string[] = [];
      for (const id of ids) {
        try {
          const run = await demo.getRun(db, id);
          if (anyGrant(req.session, run.id) || run.owner_sid === req.session.id) allowed.push(run.id);
        } catch {
          /* unknown or reset run: skip it; the page reloads on its own */
        }
      }
      // nothing this session may follow: no stream (204 ends it quietly and the page polls instead)
      if (!allowed.length) return void res.status(204).end();
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();
      res.write(`event: hello\ndata: ${JSON.stringify({ runs: allowed })}\n\n`);
      const unsubs = allowed.map((id) => hub.subscribe(id, res));
      const ping = setInterval(() => res.write(': ping\n\n'), 20000);
      req.on('close', () => {
        clearInterval(ping);
        for (const u of unsubs) u();
      });
    } catch (e) {
      next(e);
    }
  });
  api.get('/runs/:runId/receipts/:receiptId', wrap((req) => baki.getReceipt(ctx, req.session, req.params.runId, req.params.receiptId)));

  /* ---- AI lines (words only; amounts come from code) ---- */
  api.post('/runs/:runId/ai/line', wrap((req) => ai.aiLine(ctx, writer, req.session, req.params.runId, req.body ?? {})));

  /* ---- BakiPay ---- */
  api.get('/checkouts/:ref', wrap((req) => baki.getCheckout(ctx, req.session, req.params.ref)));
  api.post('/runs/:runId/bakipay/quotes', wrap((req, res) => (res.status(201), baki.createQuote(ctx, req.session, req.params.runId, req.body ?? {}))));
  api.post(
    '/runs/:runId/bakipay/payments/confirm',
    wrap(async (req, res) => {
      const out = await baki.confirmPayment(ctx, req.session, req.params.runId, req.body ?? {});
      res.status(out.replayed ? 200 : out.payment.status === 'CONFIRMED' || out.payment.status === 'FAILED' ? 201 : 202);
      return out;
    }),
  );
  api.get('/runs/:runId/bakipay/payments/:id', wrap((req) => baki.getPayment(ctx, req.session, req.params.runId, req.params.id)));
  api.post('/runs/:runId/bakipay/payments/:id/merchant-review', wrap((req) => baki.merchantReview(ctx, req.session, req.params.runId, req.params.id, req.body ?? {})));
  api.post('/runs/:runId/bakipay/cash-reports/preview', wrap((req) => baki.previewCash(ctx, req.session, req.params.runId, req.body ?? {})));
  api.post(
    '/runs/:runId/bakipay/cash-reports',
    wrap(async (req, res) => {
      const out = await baki.createCashReport(ctx, req.session, req.params.runId, req.body ?? {});
      res.status(out.replayed ? 200 : 201);
      return out;
    }),
  );
  api.post('/runs/:runId/bakipay/cash-reports/:id/decision', wrap((req) => baki.decideCashReport(ctx, req.session, req.params.runId, req.params.id, req.body ?? {})));
  api.get('/runs/:runId/bakipay/merchant', wrap((req) => baki.merchantView(ctx, req.session, req.params.runId)));
  api.get('/runs/:runId/bakipay/cashier', wrap((req) => baki.cashierView(ctx, req.session, req.params.runId)));
  api.get('/runs/:runId/bakipay/customers', wrap((req) => baki.customerBookView(ctx, req.session, req.params.runId, req.query as Record<string, unknown>)));
  api.get('/runs/:runId/bakipay/customers/:customerId', wrap((req) => baki.customerDetail(ctx, req.session, req.params.runId, req.params.customerId)));

  /* ---- AajKiKamai ---- */
  api.get('/runs/:runId/aajkikamai', wrap((req) => ak.riderView(ctx, req.session, req.params.runId)));
  api.post('/runs/:runId/aajkikamai/payouts/:id/open', wrap((req) => ak.openPayout(ctx, req.session, req.params.runId, req.params.id)));
  api.post('/runs/:runId/aajkikamai/payouts/:id/check', wrap((req) => ak.checkPayoutStatus(ctx, req.session, req.params.runId, req.params.id)));
  api.post('/runs/:runId/aajkikamai/payouts/:id/refresh-destination', wrap((req) => ak.refreshDestination(ctx, req.session, req.params.runId, req.params.id)));
  api.post('/runs/:runId/aajkikamai/quotes', wrap((req, res) => (res.status(201), ak.createReleaseQuote(ctx, req.session, req.params.runId, req.body ?? {}))));
  api.post(
    '/runs/:runId/aajkikamai/releases/confirm',
    wrap(async (req, res) => {
      const out = await ak.confirmRelease(ctx, req.session, req.params.runId, req.body ?? {});
      res.status(out.replayed ? 200 : out.release.status === 'PROCESSING' ? 202 : 201);
      return out;
    }),
  );
  api.get('/runs/:runId/aajkikamai/releases/:id', wrap((req) => ak.getRelease(ctx, req.session, req.params.runId, req.params.id)));

  /* ---- JOD ---- */
  api.get('/runs/:runId/jod', wrap((req) => jod.jodView(ctx, req.session, req.params.runId)));
  api.post('/runs/:runId/jod/cases', wrap((req, res) => (res.status(201), jod.createCase(ctx, req.session, req.params.runId, req.body ?? {}))));
  api.post('/runs/:runId/jod/cases/:caseId/import', wrap((req) => jod.importSamples(ctx, req.session, req.params.runId, req.params.caseId, req.body ?? {})));
  api.post('/runs/:runId/jod/cases/:caseId/confirmations', wrap((req) => jod.confirm(ctx, req.session, req.params.runId, req.params.caseId, req.body ?? {})));
  api.post('/runs/:runId/jod/cases/:caseId/draft', wrap((req) => jod.createDraft(ctx, req.session, req.params.runId, req.params.caseId)));
  api.post('/runs/:runId/jod/cases/:caseId/draft/approve', wrap((req) => jod.approveDraft(ctx, req.session, req.params.runId, req.params.caseId, req.body ?? {})));
  api.post('/runs/:runId/jod/cases/:caseId/handoff-opened', wrap((req) => jod.handoffOpened(ctx, req.session, req.params.runId, req.params.caseId)));
  api.post('/runs/:runId/jod/cases/:caseId/demo-submission', wrap((req) => jod.demoSubmission(ctx, req.session, req.params.runId, req.params.caseId, req.body ?? {})));
  api.post('/runs/:runId/jod/cases/:caseId/demo-verification', wrap((req) => jod.demoVerification(ctx, req.session, req.params.runId, req.params.caseId, req.body ?? {})));
  api.post('/runs/:runId/jod/cases/:caseId/raksha', wrap((req) => jod.confirmRaksha(ctx, req.session, req.params.runId, req.params.caseId, req.body ?? {})));

  api.use((_req, _res, next) => next(new AppError('NOT_FOUND', 404, 'Not found.')));
  api.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const appErr =
      err instanceof AppError
        ? err
        : err instanceof SyntaxError
          ? new AppError('BAD_JSON', 400, 'The request could not be read.')
          : new AppError('INTERNAL', 500, 'Something went wrong on our side. Your last confirmed receipt is safe; reload to check.', true);
    if (!(err instanceof AppError) && !(err instanceof SyntaxError)) console.error(`[${req.requestId}]`, (err as Error)?.message);
    res.status(appErr.status).json(errorBody(appErr, req.requestId ?? 'n/a'));
  });

  app.use('/api', api);

  if (opts.webDist && existsSync(opts.webDist)) {
    app.use(express.static(opts.webDist, { index: false, maxAge: '1h' }));
    app.get('*', (_req, res) => res.sendFile(join(opts.webDist!, 'index.html')));
  }

  return { app, ctx, db, close: async () => (hub.closeAll(), await db.close()) };
}
