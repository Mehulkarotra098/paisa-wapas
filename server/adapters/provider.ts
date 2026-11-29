import { nowIso, type Db } from '../db.js';
import { sleep } from '../infra.js';

/**
 * Mock money rails. No network, no real UPI, no real payouts.
 * The app always passes its own reference, so an ambiguous timeout can be resolved later by query.
 * Planned outcomes live in the database, so the presenter's choice holds on any server instance.
 */
export type ProviderOutcome = 'SUCCESS' | 'PENDING' | 'FAILED' | 'TIMEOUT';
export type PlannedOutcome = 'SUCCESS' | 'PENDING_THEN_SUCCESS' | 'DECLINE' | 'TIMEOUT_THEN_SUCCESS';
export const PLANNED_OUTCOMES: PlannedOutcome[] = ['SUCCESS', 'PENDING_THEN_SUCCESS', 'DECLINE', 'TIMEOUT_THEN_SUCCESS'];
export type Rail = 'MOCK_UPI_COLLECT' | 'MOCK_PAYOUT';

export interface ProviderResult {
  providerRef: string;
  outcome: ProviderOutcome;
  amountPaise: number;
}

export interface MoneyRail {
  submit(req: { runId: string; rail: Rail; providerRef: string; amountPaise: number }): Promise<ProviderResult>;
  query(runId: string, providerRef: string): Promise<ProviderResult | null>;
}

export class MockRail implements MoneyRail {
  constructor(
    private db: Db,
    private latencyMs: number,
  ) {}

  /** next planned outcome per run (set from the presenter console); consumed by the next submit */
  async setNext(runId: string, plan: PlannedOutcome) {
    await this.db.run('INSERT INTO rail_plans (run_id, plan) VALUES (?, ?) ON CONFLICT (run_id) DO UPDATE SET plan = excluded.plan', runId, plan);
  }
  async peekNext(runId: string): Promise<PlannedOutcome> {
    const row = (await this.db.get('SELECT plan FROM rail_plans WHERE run_id = ?', runId)) as { plan: PlannedOutcome } | undefined;
    return row?.plan ?? 'SUCCESS';
  }

  async submit(req: { runId: string; rail: Rail; providerRef: string; amountPaise: number }): Promise<ProviderResult> {
    const existing = (await this.db.get('SELECT final_outcome, amount_paise FROM mock_provider_txns WHERE provider_ref = ?', req.providerRef)) as
      | { final_outcome: string; amount_paise: number }
      | undefined;
    if (existing) {
      // The rail is idempotent on our reference.
      return { providerRef: req.providerRef, outcome: existing.final_outcome === 'FAILED' ? 'FAILED' : 'SUCCESS', amountPaise: existing.amount_paise };
    }
    const plan = await this.db.tx(async () => {
      const row = (await this.db.get('SELECT plan FROM rail_plans WHERE run_id = ?', req.runId)) as { plan: PlannedOutcome } | undefined;
      const p = row?.plan ?? 'SUCCESS';
      const ins = await this.db.run(
        'INSERT INTO mock_provider_txns (provider_ref, run_id, rail, amount_paise, planned, final_outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
        req.providerRef,
        req.runId,
        req.rail,
        req.amountPaise,
        p,
        p === 'DECLINE' ? 'FAILED' : 'SUCCESS',
        nowIso(),
      );
      if (ins.changes === 1 && row) await this.db.run('DELETE FROM rail_plans WHERE run_id = ?', req.runId); // one plan, one submit
      return ins.changes === 1 ? p : null;
    });
    if (plan === null) {
      // another request submitted the same reference first: answer from the rail's record
      return (await this.query(req.runId, req.providerRef)) ?? { providerRef: req.providerRef, outcome: 'TIMEOUT', amountPaise: req.amountPaise };
    }
    if (this.latencyMs) await sleep(this.latencyMs);
    const outcome: ProviderOutcome =
      plan === 'SUCCESS' ? 'SUCCESS' : plan === 'DECLINE' ? 'FAILED' : plan === 'PENDING_THEN_SUCCESS' ? 'PENDING' : 'TIMEOUT';
    return { providerRef: req.providerRef, outcome, amountPaise: req.amountPaise };
  }

  async query(_runId: string, providerRef: string): Promise<ProviderResult | null> {
    const row = (await this.db.get('SELECT final_outcome, amount_paise FROM mock_provider_txns WHERE provider_ref = ?', providerRef)) as
      | { final_outcome: string; amount_paise: number }
      | undefined;
    if (!row) return null;
    await this.db.run('UPDATE mock_provider_txns SET queries = queries + 1 WHERE provider_ref = ?', providerRef);
    if (this.latencyMs) await sleep(Math.min(this.latencyMs, 300));
    return { providerRef, outcome: row.final_outcome === 'FAILED' ? 'FAILED' : 'SUCCESS', amountPaise: row.amount_paise };
  }
}
