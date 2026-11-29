import { percentOfPaise, rs, sumPaise, type Paise } from '../../shared/money.js';
import { AppError } from '../errors.js';

export const RULE_VERSION = 'JOD-FIXTURE-RULES FY2025-26 r1';
export const SUPPORTED_FY = '2025-26';
export const PRESUMPTIVE_PCT_DIGITAL = 6;
export const OFFICIAL_EFILING_URL = 'https://www.incometax.gov.in/iec/foportal/';

export type Payer = 'swiggy' | 'zomato' | 'rapido';
export type SourceKind = 'PLATFORM_STATEMENT' | 'AIS' | 'FORM_26AS';
export interface TaxSourceRow {
  id: string;
  payer: Payer;
  payerRef: string;
  field: 'GROSS' | 'TDS';
  amountPaise: Paise;
  location: string;
  excerpt: string;
}
export interface SourceDoc {
  id: string;
  key: 'swiggy' | 'zomato' | 'rapido' | 'ais' | '26as';
  kind: SourceKind;
  title: string;
  version: number;
  period: string;
  rows: TaxSourceRow[];
  /** TDS section and rate as printed on the synthetic statement */
  tdsNote?: string;
}
export type IncentiveChoice = 'SEPARATE' | 'INCLUDED' | 'UNSURE';
export interface Profile {
  residency: 'RESIDENT' | 'NON_RESIDENT';
  otherIncome: 'NONE' | 'YES';
  receipts: 'DIGITAL' | 'SOME_CASH';
}
export interface Draft {
  version: number;
  caseVersion: number;
  ruleVersion: string;
  createdAt: string;
  form: string;
  grossPaise: Paise;
  statementGrossPaise: Paise;
  incentivePaise: Paise;
  presumptiveIncomePaise: Paise;
  illustrativeTaxPaise: Paise;
  statementTdsPaise: Paise;
  matchedCreditsPaise: Paise;
  unmatchedCreditsPaise: Paise;
  estimatedRefundPaise: Paise;
  assumptions: string[];
  tasks: string[];
  sourceRowIds: string[];
}
export type CaseStatus =
  | 'EMPTY'
  | 'SOURCES_LOADED'
  | 'NEEDS_CONFIRMATION'
  | 'NEEDS_TAX_REVIEW'
  | 'RECONCILED'
  | 'DRAFT_READY'
  | 'DRAFT_APPROVED'
  | 'DEMO_SUBMITTED'
  | 'DEMO_VERIFIED';
export interface FollowUp {
  id: string;
  payer: Payer;
  amountPaise: Paise;
  owner: string;
  status: 'OPEN' | 'RECORD_UPDATED_REVIEW_NEEDED';
  createdAt: string;
}
export interface TaxCase {
  id: string;
  fy: string;
  ay: string;
  version: number;
  profile: Profile;
  sampleSet: 'complete' | 'missing-26as';
  imported: boolean;
  rowsConfirmed: boolean;
  incentiveChoice: IncentiveChoice | null;
  ackUnmatched: boolean;
  confirmations: { field: string; value: string; caseVersion: number; at: string }[];
  draft?: Draft;
  approval?: { draftVersion: number; caseVersion: number; at: string };
  handoffOpenedAt?: string;
  submission?: { ack: string; at: string; draftVersion: number; demoCode: string };
  verification?: { at: string };
  postSubmissionNotice?: string;
  followUps: FollowUp[];
  createdAt: string;
  raksha?: RakshaCover;
}

/* ---------------- Raksha: the refund becomes cover (demo insurer, pricing hypotheses) ---------------- */
export interface RakshaNominee {
  name: string;
  relation: string;
  phoneMasked: string;
}
export interface RakshaUpgrade {
  coverPaise: Paise;
  extraPremiumPaise: Paise;
  extraToBankPaise: Paise;
  trigger: string;
}
export interface RakshaOffer {
  plan: '10L' | '5L';
  coverPaise: Paise;
  premiumPaise: Paise;
  toBankPaise: Paise;
  estimatePaise: Paise;
  upgradeQueued: RakshaUpgrade | null;
  nominee: RakshaNominee;
}
export interface RakshaCover extends RakshaOffer {
  at: string;
}
export interface JodState {
  scenario: 'normal' | 'mismatch';
  sources: SourceDoc[];
  taxCase?: TaxCase;
  seq: { draft: number; followUp: number };
}

const PAYER_NAME: Record<Payer, string> = { swiggy: 'Swiggy', zomato: 'Zomato', rapido: 'Rapido' };
const PAYER_REF: Record<Payer, string> = { swiggy: 'DEMO-TAN-SWG-0001', zomato: 'DEMO-TAN-ZMT-0002', rapido: 'DEMO-TAN-RPD-0003' };
export function payerName(p: Payer) {
  return PAYER_NAME[p];
}

const STATEMENTS: Record<Payer, { gross: number; tds: number }> = {
  swiggy: { gross: 360000, tds: 360 },
  zomato: { gross: 240000, tds: 2400 },
  rapido: { gross: 120000, tds: 1200 },
};
const AIS_GROSS: Record<Payer, number> = { swiggy: 360000, zomato: 240000, rapido: 132000 };
const TDS_NOTE: Record<Payer, string> = { swiggy: '194-O · 0.1%', zomato: '194C · 1%', rapido: '194C · 1%' };
export const RAPIDO_INCENTIVE_PAISE = rs(12000);

function statementDoc(p: Payer): SourceDoc {
  const s = STATEMENTS[p];
  return {
    id: `demo-${p}-statement`,
    key: p,
    kind: 'PLATFORM_STATEMENT',
    title: `${PAYER_NAME[p]} annual payout statement (synthetic)`,
    version: 1,
    period: 'FY 2025–26',
    tdsNote: TDS_NOTE[p],
    rows: [
      { id: `demo-${p}-stmt-gross`, payer: p, payerRef: PAYER_REF[p], field: 'GROSS', amountPaise: rs(s.gross), location: 'Statement · row 1', excerpt: `Gross payouts Apr 2025 – Mar 2026: ₹${s.gross.toLocaleString('en-IN')}` },
      { id: `demo-${p}-stmt-tds`, payer: p, payerRef: PAYER_REF[p], field: 'TDS', amountPaise: rs(s.tds), location: 'Statement · row 4', excerpt: `Tax deducted at source: ₹${s.tds.toLocaleString('en-IN')}` },
    ],
  };
}

export function seedJod(scenario: 'normal' | 'mismatch'): JodState {
  const payers: Payer[] = ['swiggy', 'zomato', 'rapido'];
  const ais: SourceDoc = {
    id: 'demo-ais',
    key: 'ais',
    kind: 'AIS',
    title: 'Annual Information Statement (synthetic sample)',
    version: 1,
    period: 'FY 2025–26 · AY 2026–27',
    rows: payers.map((p) => ({
      id: `demo-ais-${p}-receipts`,
      payer: p,
      payerRef: PAYER_REF[p],
      field: 'GROSS' as const,
      amountPaise: rs(AIS_GROSS[p]),
      location: `AIS · Part B · ${PAYER_NAME[p]}`,
      excerpt:
        p === 'rapido'
          ? `Receipts reported by ${PAYER_NAME[p]}: ₹1,32,000 (description: "payout + incentive")`
          : `Receipts reported by ${PAYER_NAME[p]}: ₹${AIS_GROSS[p].toLocaleString('en-IN')}`,
    })),
  };
  const credit26as: SourceDoc = {
    id: 'demo-26as',
    key: '26as',
    kind: 'FORM_26AS',
    title: 'Form 26AS tax credit statement (synthetic sample)',
    version: 1,
    period: 'AY 2026–27',
    rows: payers
      .filter((p) => !(scenario === 'mismatch' && p === 'zomato'))
      .map((p) => ({
        id: `demo-26as-${p}-tds`,
        payer: p,
        payerRef: PAYER_REF[p],
        field: 'TDS' as const,
        amountPaise: rs(STATEMENTS[p].tds),
        location: `26AS · Part I · ${PAYER_NAME[p]}`,
        excerpt: `TDS deposited by ${PAYER_NAME[p]}: ₹${STATEMENTS[p].tds.toLocaleString('en-IN')}`,
      })),
  };
  return { scenario, sources: [statementDoc('swiggy'), statementDoc('zomato'), statementDoc('rapido'), ais, credit26as], seq: { draft: 0, followUp: 0 } };
}

export function fyLabel(fy: string) {
  const [a, b] = fy.split('-');
  return { fy: `FY ${a}–${b}`, ay: `AY ${Number(a) + 1}–${Number(b) + 1}` };
}

export function assertSupportedYear(fy: string) {
  if (fy === SUPPORTED_FY) return;
  if (fy === 'TY2026-27') {
    throw new AppError('UNSUPPORTED_YEAR', 422, 'Income from April 2026 uses the new Act and Tax Year terms. This demo only prepares FY 2025–26 (AY 2026–27).');
  }
  throw new AppError('UNSUPPORTED_YEAR', 422, 'This demo only prepares FY 2025–26 (AY 2026–27) from its sample records.');
}

export function newCase(id: string, fy: string, at: string): TaxCase {
  assertSupportedYear(fy);
  return {
    id,
    fy,
    ay: '2026-27',
    version: 1,
    profile: { residency: 'RESIDENT', otherIncome: 'NONE', receipts: 'DIGITAL' },
    sampleSet: 'complete',
    imported: false,
    rowsConfirmed: false,
    incentiveChoice: null,
    ackUnmatched: false,
    confirmations: [],
    followUps: [],
    createdAt: at,
  };
}

export type MatchStatus = 'MATCHED' | 'AMOUNT_DIFFERENCE' | 'MISSING';
export interface MatchRow {
  payer: Payer;
  statementGrossPaise: Paise;
  aisGrossPaise: Paise | null;
  grossStatus: MatchStatus;
  statementTdsPaise: Paise;
  creditTdsPaise: Paise;
  tdsStatus: MatchStatus;
  evidenceIds: string[];
  reasonCodes: string[];
}
export interface Reconciliation {
  loaded: Record<SourceDoc['key'], boolean>;
  missing: SourceDoc['key'][];
  rows: MatchRow[];
  statementGrossPaise: Paise;
  statementTdsPaise: Paise;
  matchedCreditsPaise: Paise;
  unmatchedCreditsPaise: Paise;
  incentiveCandidatePaise: Paise;
  profileIssues: string[];
  blockers: string[];
}

export function loadedSources(s: JodState, c: TaxCase): SourceDoc[] {
  if (!c.imported) return [];
  return s.sources.filter((d) => !(c.sampleSet === 'missing-26as' && d.key === '26as'));
}

export function profileIssues(p: Profile): string[] {
  const out: string[] = [];
  if (p.residency !== 'RESIDENT') out.push('PROFILE_RESIDENCY');
  if (p.otherIncome !== 'NONE') out.push('PROFILE_OTHER_INCOME');
  if (p.receipts !== 'DIGITAL') out.push('PROFILE_CASH_RECEIPTS');
  return out;
}

export function reconcile(s: JodState, c: TaxCase): Reconciliation {
  const docs = loadedSources(s, c);
  const keys: SourceDoc['key'][] = ['swiggy', 'zomato', 'rapido', 'ais', '26as'];
  const loaded = Object.fromEntries(keys.map((k) => [k, docs.some((d) => d.key === k)])) as Record<SourceDoc['key'], boolean>;
  const missing = keys.filter((k) => !loaded[k]);
  const ais = docs.find((d) => d.key === 'ais');
  const f26 = docs.find((d) => d.key === '26as');
  const rows: MatchRow[] = [];
  let incentive = 0;
  for (const p of ['swiggy', 'zomato', 'rapido'] as Payer[]) {
    const st = docs.find((d) => d.key === p);
    if (!st) continue;
    const g = st.rows.find((r) => r.field === 'GROSS')!;
    const t = st.rows.find((r) => r.field === 'TDS')!;
    const a = ais?.rows.find((r) => r.payer === p && r.payerRef === g.payerRef && r.field === 'GROSS');
    const cr = f26?.rows.find((r) => r.payer === p && r.payerRef === t.payerRef && r.field === 'TDS');
    const reasonCodes: string[] = [];
    let grossStatus: MatchStatus = 'MISSING';
    if (a) {
      grossStatus = a.amountPaise === g.amountPaise ? 'MATCHED' : 'AMOUNT_DIFFERENCE';
      if (a.amountPaise > g.amountPaise) {
        incentive += a.amountPaise - g.amountPaise;
        reasonCodes.push('AIS_HIGHER_POSSIBLE_INCENTIVE');
      } else if (a.amountPaise < g.amountPaise) reasonCodes.push('AIS_LOWER');
    } else reasonCodes.push('AIS_ROW_MISSING');
    let tdsStatus: MatchStatus = 'MISSING';
    let credit = 0;
    if (cr) {
      tdsStatus = cr.amountPaise === t.amountPaise ? 'MATCHED' : 'AMOUNT_DIFFERENCE';
      credit = Math.min(cr.amountPaise, t.amountPaise);
      if (tdsStatus !== 'MATCHED') reasonCodes.push('TDS_AMOUNT_DIFFERENCE');
    } else if (f26) reasonCodes.push('TAX_CREDIT_NOT_MATCHED');
    rows.push({
      payer: p,
      statementGrossPaise: g.amountPaise,
      aisGrossPaise: a?.amountPaise ?? null,
      grossStatus,
      statementTdsPaise: t.amountPaise,
      creditTdsPaise: credit,
      tdsStatus,
      evidenceIds: [g.id, t.id, ...(a ? [a.id] : []), ...(cr ? [cr.id] : [])],
      reasonCodes,
    });
  }
  const statementGross = sumPaise(rows.map((r) => r.statementGrossPaise));
  const statementTds = sumPaise(rows.map((r) => r.statementTdsPaise));
  const matched = sumPaise(rows.map((r) => r.creditTdsPaise));
  const pIssues = profileIssues(c.profile);
  const blockers: string[] = [];
  if (!c.imported) blockers.push('NO_SOURCES');
  for (const m of missing) blockers.push(`MISSING_${m.toUpperCase()}`);
  if (c.imported && !c.rowsConfirmed) blockers.push('ROWS_NOT_CONFIRMED');
  if (incentive > 0 && (c.incentiveChoice === null || c.incentiveChoice === 'UNSURE')) blockers.push('INCENTIVE_UNRESOLVED');
  if (statementTds - matched > 0 && !c.ackUnmatched) blockers.push('UNMATCHED_NOT_ACKNOWLEDGED');
  return {
    loaded,
    missing,
    rows,
    statementGrossPaise: statementGross,
    statementTdsPaise: statementTds,
    matchedCreditsPaise: matched,
    unmatchedCreditsPaise: statementTds - matched,
    incentiveCandidatePaise: incentive,
    profileIssues: pIssues,
    blockers,
  };
}

export function caseStatus(s: JodState, c: TaxCase): CaseStatus {
  if (!c.imported) return 'EMPTY';
  const r = reconcile(s, c);
  if (c.verification) return 'DEMO_VERIFIED';
  if (c.submission) return 'DEMO_SUBMITTED';
  if (r.profileIssues.length) return 'NEEDS_TAX_REVIEW';
  if (r.blockers.length) return 'NEEDS_CONFIRMATION';
  if (c.draft && c.draft.caseVersion === c.version) {
    if (c.approval && c.approval.draftVersion === c.draft.version && c.approval.caseVersion === c.version) return 'DRAFT_APPROVED';
    return 'DRAFT_READY';
  }
  return 'RECONCILED';
}

/** Rules, not the model, compute every figure. Only the seeded supported profile reaches an estimate. */
export function buildDraft(s: JodState, c: TaxCase, version: number, at: string): Draft {
  const r = reconcile(s, c);
  if (r.profileIssues.length) {
    throw new AppError('NEEDS_TAX_REVIEW', 422, 'This profile is outside the supported demo case. A tax practitioner should review it.', false, {
      reasons: r.profileIssues,
    });
  }
  if (r.blockers.length) {
    throw new AppError('NEEDS_CONFIRMATION', 422, 'Some records still need your confirmation.', false, { blockers: r.blockers });
  }
  const incentive = c.incentiveChoice === 'SEPARATE' ? r.incentiveCandidatePaise : 0;
  const gross = r.statementGrossPaise + incentive;
  const presumptive = percentOfPaise(gross, PRESUMPTIVE_PCT_DIGITAL);
  // Fixture rule r1: the seeded resident, digital-receipts, platform-only profile has illustrative tax ₹0.
  const tax = 0;
  const estimate = Math.max(0, r.matchedCreditsPaise - tax);
  const docs = loadedSources(s, c);
  const assumptions = [
    'ASSUME_RESIDENT',
    'ASSUME_PLATFORM_ONLY_INCOME',
    'ASSUME_DIGITAL_RECEIPTS',
    'ASSUME_PRESUMPTIVE_6',
    'ASSUME_FIXTURE_TAX_ZERO',
    incentive ? 'INCENTIVE_SEPARATE' : r.incentiveCandidatePaise ? 'INCENTIVE_INCLUDED' : 'NO_INCENTIVE',
  ];
  const tasks = r.unmatchedCreditsPaise > 0 ? ['TASK_ASK_DEDUCTOR'] : [];
  return {
    version,
    caseVersion: c.version,
    ruleVersion: RULE_VERSION,
    createdAt: at,
    form: 'ITR-4 · Section 44AD (demo)',
    grossPaise: gross,
    statementGrossPaise: r.statementGrossPaise,
    incentivePaise: incentive,
    presumptiveIncomePaise: presumptive,
    illustrativeTaxPaise: tax,
    statementTdsPaise: r.statementTdsPaise,
    matchedCreditsPaise: r.matchedCreditsPaise,
    unmatchedCreditsPaise: r.unmatchedCreditsPaise,
    estimatedRefundPaise: estimate,
    assumptions,
    tasks,
    sourceRowIds: docs.flatMap((d) => d.rows.map((x) => `${x.id}@v${d.version}`)),
  };
}

/** Any material change bumps the case version, which invalidates an earlier draft approval. */
export function bumpCase(c: TaxCase) {
  c.version += 1;
}

/** Live preview for the review screen: code computes it, nothing is approved. No preview for review-only cases or missing records. */
export function preview(s: JodState, c: TaxCase) {
  const r = reconcile(s, c);
  if (!c.imported || r.profileIssues.length || r.missing.length) return null;
  const gross =
    c.incentiveChoice === 'SEPARATE'
      ? r.statementGrossPaise + r.incentiveCandidatePaise
      : c.incentiveChoice === 'INCLUDED' || r.incentiveCandidatePaise === 0
        ? r.statementGrossPaise
        : null;
  return {
    form: 'ITR-4 · Section 44AD (demo)',
    grossPaise: gross,
    presumptivePaise: gross === null ? null : percentOfPaise(gross, PRESUMPTIVE_PCT_DIGITAL),
    illustrativeTaxPaise: 0,
    estimatedRefundPaise: Math.max(0, r.matchedCreditsPaise),
    unmatchedCreditsPaise: r.unmatchedCreditsPaise,
    grossIfSeparatePaise: r.statementGrossPaise + r.incentiveCandidatePaise,
    grossIfIncludedPaise: r.statementGrossPaise,
  };
}

/** Synthetic nominee, registered once during JOD setup (sample). */
export const RAKSHA_NOMINEE: RakshaNominee = { name: 'Ammi', relation: 'mother', phoneMasked: '+91 XXXXX•••21' };
const COVER_10L = rs(1000000);
const COVER_5L = rs(500000);
const PREMIUM_10L = rs(999);
const PREMIUM_5L = rs(499);

/**
 * Raksha offer, computed in code from the submitted draft. Only after the demo e-verification.
 * Premiums are pricing hypotheses anchored on published tiers; the insurer is mocked.
 * The unmatched credit is never auto-claimed, so the 5L → 10L upgrade is only ever shown as queued.
 */
export function rakshaOffer(c: TaxCase): RakshaOffer | null {
  if (!c.verification || !c.draft) return null;
  const estimate = c.draft.estimatedRefundPaise;
  const unmatched = c.draft.unmatchedCreditsPaise;
  if (unmatched > 0) {
    if (estimate < PREMIUM_5L) return null;
    return {
      plan: '5L',
      coverPaise: COVER_5L,
      premiumPaise: PREMIUM_5L,
      toBankPaise: estimate - PREMIUM_5L,
      estimatePaise: estimate,
      upgradeQueued: {
        coverPaise: COVER_10L,
        // top-up = ₹999 − ₹499 = ₹500 from the queued refund; the rest of the ₹2,400 would go to the bank
        extraPremiumPaise: PREMIUM_10L - PREMIUM_5L,
        extraToBankPaise: Math.max(0, unmatched - (PREMIUM_10L - PREMIUM_5L)),
        trigger: 'when the ₹2,400 is confirmed and claimed',
      },
      nominee: RAKSHA_NOMINEE,
    };
  }
  if (estimate < PREMIUM_10L) return null;
  return {
    plan: '10L',
    coverPaise: COVER_10L,
    premiumPaise: PREMIUM_10L,
    toBankPaise: estimate - PREMIUM_10L,
    estimatePaise: estimate,
    upgradeQueued: null,
    nominee: RAKSHA_NOMINEE,
  };
}
