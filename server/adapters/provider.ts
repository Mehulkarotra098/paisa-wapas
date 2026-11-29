import { nowIso, type Db } from '../db.js';
import { sleep } from '../infra.js';

/**
 * Mock money rails. No network, no real UPI, no real payouts.
 * The app always passes its own reference, so an ambiguous timeout can be resolved later by query.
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
  /** next planned outcome per run (set from the presenter console); consumed by the next submit */
  private plans = new Map<string, PlannedOutcome>();
  constructor(
    private db: Db,
    private latencyMs: number,
  ) {}

  setNext(runId: string, plan: PlannedOutcome) {
    this.plans.set(runId, plan);
  }
  peekNext(runId: string): PlannedOutcome {
    return this.plans.get(runId) ?? 'SUCCESS';
  }

  async submit(req: { runId: string; rail: Rail; providerRef: string; amountPaise: number }): Promise<ProviderResult> {
    const existing = this.db.prepare('SELECT final_outcome, planned, amount_paise FROM mock_provider_txns WHERE provider_ref = ?').get(req.providerRef) as
      | { final_outcome: string; planned: string; amount_paise: number }
      | undefined;
    if (existing) {
      // The rail is idempotent on our reference.
      return { providerRef: req.providerRef, outcome: existing.final_outcome === 'FAILED' ? 'FAILED' : 'SUCCESS', amountPaise: existing.amount_paise };
    }
    const plan = this.plans.get(req.runId) ?? 'SUCCESS';
    this.plans.delete(req.runId);
    const final = plan === 'DECLINE' ? 'FAILED' : 'SUCCESS';
    this.db
      .prepare('INSERT INTO mock_provider_txns (provider_ref, run_id, rail, amount_paise, planned, final_outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(req.providerRef, req.runId, req.rail, req.amountPaise, plan, final, nowIso());
    if (this.latencyMs) await sleep(this.latencyMs);
    const outcome: ProviderOutcome =
      plan === 'SUCCESS' ? 'SUCCESS' : plan === 'DECLINE' ? 'FAILED' : plan === 'PENDING_THEN_SUCCESS' ? 'PENDING' : 'TIMEOUT';
    return { providerRef: req.providerRef, outcome, amountPaise: req.amountPaise };
  }

  async query(_runId: string, providerRef: string): Promise<ProviderResult | null> {
    const row = this.db.prepare('SELECT final_outcome, amount_paise FROM mock_provider_txns WHERE provider_ref = ?').get(providerRef) as
      | { final_outcome: string; amount_paise: number }
      | undefined;
    if (!row) return null;
    this.db.prepare('UPDATE mock_provider_txns SET queries = queries + 1 WHERE provider_ref = ?').run(providerRef);
    if (this.latencyMs) await sleep(Math.min(this.latencyMs, 300));
    return { providerRef, outcome: row.final_outcome === 'FAILED' ? 'FAILED' : 'SUCCESS', amountPaise: row.amount_paise };
  }
}
