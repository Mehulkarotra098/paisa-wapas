import { randomInt } from 'node:crypto';
import { AppError } from '../errors.js';
import { logEvent, nowIso, readState, tx, writeState } from '../db.js';
import { opaqueId, requireGrant, type Session } from '../infra.js';
import type { Ctx } from '../context.js';
import { activeRun, stampEndpoint } from './demo.js';
import {
  OFFICIAL_EFILING_URL,
  RULE_VERSION,
  SUPPORTED_FY,
  buildDraft,
  bumpCase,
  caseStatus,
  fyLabel,
  loadedSources,
  newCase,
  payerName,
  preview,
  rakshaOffer,
  reconcile,
  type IncentiveChoice,
  type JodState,
  type TaxCase,
} from '../domain/jod.js';
import { explain } from '../adapters/explain.js';

const M = 'jod';
const RIDER = 'rider:imran' as const;

function getCase(doc: JodState, caseId: string): TaxCase {
  if (!doc.taxCase || doc.taxCase.id !== caseId) throw new AppError('CASE_NOT_FOUND', 404, 'This return case was not found.');
  return doc.taxCase;
}

function caseView(doc: JodState) {
  const c = doc.taxCase;
  if (!c) return { taxCase: null, supportedYear: SUPPORTED_FY };
  const r = reconcile(doc, c);
  const status = caseStatus(doc, c);
  const docs = loadedSources(doc, c);
  const draftCurrent = c.draft && c.draft.caseVersion === c.version ? c.draft : null;
  const explanations = r.rows.flatMap((row) => {
    const out = [];
    if (row.reasonCodes.includes('AIS_HIGHER_POSSIBLE_INCENTIVE')) {
      out.push(
        explain('JOD_INCENTIVE_CANDIDATE', { payer: payerName(row.payer), statement: row.statementGrossPaise, ais: row.aisGrossPaise ?? 0, diff: (row.aisGrossPaise ?? 0) - row.statementGrossPaise }, [
          `demo-${row.payer}-stmt-gross`,
          `demo-ais-${row.payer}-receipts`,
        ]),
      );
    }
    if (row.reasonCodes.includes('TAX_CREDIT_NOT_MATCHED')) {
      out.push(
        explain('TAX_CREDIT_NOT_MATCHED', { payer: payerName(row.payer), amount: row.statementTdsPaise }, [`demo-${row.payer}-stmt-tds`, 'demo-26as']),
      );
    }
    return out;
  });
  return {
    taxCase: {
      ...c,
      draft: c.draft ?? null,
      draftCurrent,
      submission: c.submission ? { ack: c.submission.ack, at: c.submission.at, draftVersion: c.submission.draftVersion, demoCode: c.submission.demoCode } : null,
      labels: fyLabel(c.fy),
      status,
    },
    reconciliation: r,
    preview: preview(doc, c),
    raksha: c.raksha ?? null,
    rakshaOffer: c.raksha ? null : rakshaOffer(c),
    sources: docs,
    explanations,
    ruleVersion: RULE_VERSION,
    officialUrl: OFFICIAL_EFILING_URL,
    supportedYear: SUPPORTED_FY,
  };
}

export async function jodView(ctx: Ctx, s: Session, runId: string) {
  const run = await activeRun(ctx.db, runId);
  requireGrant(s, runId, RIDER);
  const { doc } = await readState<JodState>(ctx.db, runId, M);
  return { runId, scene: run.scene, scenario: doc.scenario, ...caseView(doc) };
}

async function mutate(ctx: Ctx, s: Session, runId: string, fn: (doc: JodState) => void | Promise<void>) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, RIDER);
  await tx(ctx.db, async () => {
    const st = await readState<JodState>(ctx.db, runId, M);
    await fn(st.doc);
    await writeState(ctx.db, runId, M, st.version, st.doc);
  });
  ctx.hub.notify(runId, M);
  return await jodView(ctx, s, runId);
}

export async function createCase(ctx: Ctx, s: Session, runId: string, body: { fy?: unknown }) {
  const fy = typeof body.fy === 'string' ? body.fy : '';
  return await mutate(ctx, s, runId, async (doc) => {
    if (doc.taxCase) {
      if (doc.taxCase.fy === fy) return; // idempotent: resume the existing case
      throw new AppError('CASE_EXISTS', 409, 'A return for another year is already open in this scene.');
    }
    doc.taxCase = newCase(opaqueId('JOD-', 8), fy, nowIso());
    await logEvent(ctx.db, runId, RIDER, 'TAX_CASE_CREATED', { fy });
  });
}

export async function importSamples(ctx: Ctx, s: Session, runId: string, caseId: string, body: { sampleSet?: unknown }) {
  const sampleSet = body.sampleSet === 'missing-26as' ? 'missing-26as' : body.sampleSet === 'complete' ? 'complete' : null;
  if (!sampleSet) throw new AppError('UNSUPPORTED_INPUT', 422, 'JOD reads connected records only; file upload is not available yet.');
  return await mutate(ctx, s, runId, async (doc) => {
    const c = getCase(doc, caseId);
    if (c.submission) throw new AppError('ALREADY_SUBMITTED', 409, 'This draft was already used for a practice submission.');
    if (c.imported && c.sampleSet === sampleSet) return; // idempotent re-import
    c.imported = true;
    c.sampleSet = sampleSet;
    c.rowsConfirmed = false;
    bumpCase(c);
    await logEvent(ctx.db, runId, RIDER, 'SOURCES_IMPORTED', { sampleSet, caseVersion: c.version });
  });
}

const PROFILE_FIELDS = {
  'profile.residency': ['RESIDENT', 'NON_RESIDENT'],
  'profile.otherIncome': ['NONE', 'YES'],
  'profile.receipts': ['DIGITAL', 'SOME_CASH'],
} as const;

export async function confirm(ctx: Ctx, s: Session, runId: string, caseId: string, body: { field?: unknown; value?: unknown; caseVersion?: unknown }) {
  const { field, value, caseVersion } = body;
  if (typeof field !== 'string' || typeof caseVersion !== 'number') throw new AppError('BAD_REQUEST', 400, 'Missing confirmation.');
  return await mutate(ctx, s, runId, async (doc) => {
    const c = getCase(doc, caseId);
    if (c.submission) throw new AppError('ALREADY_SUBMITTED', 409, 'This draft was already used for a practice submission.');
    if (caseVersion !== c.version) throw new AppError('CASE_STALE', 409, 'Your records changed. Review the latest version.', true);
    if (!c.imported && field !== 'add26as') throw new AppError('NO_SOURCES', 422, 'Add your records first.');
    if (field === 'rowsConfirmed') {
      if (value !== true) throw new AppError('BAD_REQUEST', 400, 'Confirm the rows.');
      c.rowsConfirmed = true;
    } else if (field === 'incentive') {
      if (!['SEPARATE', 'INCLUDED', 'UNSURE'].includes(value as string)) throw new AppError('BAD_REQUEST', 400, 'Pick one option.');
      c.incentiveChoice = value as IncentiveChoice;
    } else if (field === 'ackUnmatched') {
      if (value !== true) throw new AppError('BAD_REQUEST', 400, 'Acknowledge the unmatched credit.');
      const r = reconcile(doc, c);
      if (r.unmatchedCreditsPaise <= 0) throw new AppError('NOTHING_TO_ACK', 422, 'There is no unmatched credit to acknowledge.');
      c.ackUnmatched = true;
      if (!c.followUps.some((f) => f.status === 'OPEN')) {
        doc.seq.followUp += 1;
        for (const row of r.rows.filter((x) => x.tdsStatus !== 'MATCHED')) {
          c.followUps.push({
            id: `TASK-${String(doc.seq.followUp).padStart(3, '0')}`,
            payer: row.payer,
            amountPaise: row.statementTdsPaise - row.creditTdsPaise,
            owner: `Deductor: ${payerName(row.payer)} (synthetic)`,
            status: 'OPEN',
            createdAt: nowIso(),
          });
        }
      }
    } else if (field in PROFILE_FIELDS) {
      const allowed = PROFILE_FIELDS[field as keyof typeof PROFILE_FIELDS] as readonly string[];
      if (!allowed.includes(value as string)) throw new AppError('BAD_REQUEST', 400, 'Pick one option.');
      const key = field.split('.')[1] as keyof TaxCase['profile'];
      (c.profile as unknown as Record<string, string>)[key] = value as string;
    } else if (field === 'add26as') {
      if (c.sampleSet !== 'missing-26as') throw new AppError('NOTHING_TO_ADD', 422, 'Form 26AS is already loaded.');
      c.sampleSet = 'complete';
    } else {
      throw new AppError('BAD_REQUEST', 400, 'Unknown confirmation.');
    }
    c.confirmations.push({ field, value: String(value), caseVersion: c.version, at: nowIso() });
    bumpCase(c);
    await logEvent(ctx.db, runId, RIDER, 'RIDER_CONFIRMATION', { field, value, caseVersion: c.version });
  });
}

export async function createDraft(ctx: Ctx, s: Session, runId: string, caseId: string) {
  return await mutate(ctx, s, runId, async (doc) => {
    const c = getCase(doc, caseId);
    if (c.submission) throw new AppError('ALREADY_SUBMITTED', 409, 'This draft was already used for a practice submission.');
    if (c.draft && c.draft.caseVersion === c.version) return; // idempotent
    doc.seq.draft += 1;
    c.draft = buildDraft(doc, c, doc.seq.draft, nowIso());
    c.approval = undefined;
    await logEvent(ctx.db, runId, RIDER, 'DRAFT_READY', { draftVersion: c.draft.version, caseVersion: c.version, ruleVersion: RULE_VERSION });
    await stampEndpoint(ctx.db, runId, doc.scenario === 'normal' ? 'jod-normal' : 'jod-mismatch');
  });
}

export async function approveDraft(ctx: Ctx, s: Session, runId: string, caseId: string, body: { draftVersion?: unknown }) {
  return await mutate(ctx, s, runId, async (doc) => {
    const c = getCase(doc, caseId);
    if (!c.draft) throw new AppError('NO_DRAFT', 422, 'Prepare the draft first.');
    if (body.draftVersion !== c.draft.version || c.draft.caseVersion !== c.version) {
      throw new AppError('DRAFT_STALE', 409, 'Your records changed after this draft. Review the new draft before approving.', true);
    }
    if (c.submission) throw new AppError('ALREADY_SUBMITTED', 409, 'This draft was already used for a practice submission.');
    c.approval = { draftVersion: c.draft.version, caseVersion: c.version, at: nowIso() };
    await logEvent(ctx.db, runId, RIDER, 'DRAFT_APPROVED', { draftVersion: c.draft.version, caseVersion: c.version });
  });
}

function requireApproved(doc: JodState, c: TaxCase) {
  if (caseStatus(doc, c) !== 'DRAFT_APPROVED') {
    throw new AppError('APPROVAL_REQUIRED', 409, 'Approve the current draft first.');
  }
}

export async function handoffOpened(ctx: Ctx, s: Session, runId: string, caseId: string) {
  return await mutate(ctx, s, runId, async (doc) => {
    const c = getCase(doc, caseId);
    if (!c.approval && !c.submission) throw new AppError('APPROVAL_REQUIRED', 409, 'Approve the draft before opening the official portal.');
    c.handoffOpenedAt = nowIso();
    await logEvent(ctx.db, runId, RIDER, 'OFFICIAL_PORTAL_HANDOFF_OPENED', {});
  });
}

export async function demoSubmission(ctx: Ctx, s: Session, runId: string, caseId: string, body: { draftVersion?: unknown }) {
  return await mutate(ctx, s, runId, async (doc) => {
    const c = getCase(doc, caseId);
    if (c.submission) return; // idempotent
    requireApproved(doc, c);
    if (body.draftVersion !== c.draft!.version) throw new AppError('DRAFT_STALE', 409, 'Approve the current draft first.', true);
    c.submission = {
      ack: `PRACTICE-ACK-${String(randomInt(100000, 999999))}`,
      at: nowIso(),
      draftVersion: c.draft!.version,
      demoCode: String(randomInt(100000, 999999)),
    };
    await logEvent(ctx.db, runId, RIDER, 'DEMO_SUBMISSION_RECORDED', { ack: c.submission.ack, draftVersion: c.draft!.version });
  });
}

export async function demoVerification(ctx: Ctx, s: Session, runId: string, caseId: string, body: { demoCode?: unknown }) {
  return await mutate(ctx, s, runId, async (doc) => {
    const c = getCase(doc, caseId);
    if (!c.submission) throw new AppError('SUBMISSION_REQUIRED', 409, 'Record the practice submission first.');
    if (c.verification) return;
    if (typeof body.demoCode !== 'string' || body.demoCode !== c.submission.demoCode) {
      throw new AppError('DEMO_CODE_MISMATCH', 422, 'That practice code does not match. Use the code shown on this screen.');
    }
    c.verification = { at: nowIso() };
    await logEvent(ctx.db, runId, RIDER, 'DEMO_E_VERIFICATION_RECORDED', { ack: c.submission.ack });
  });
}

/** Raksha: record the demo cover the rider confirmed. Only after the demo e-verification; idempotent; amounts from code. */
export async function confirmRaksha(ctx: Ctx, s: Session, runId: string, caseId: string, body: { confirm?: unknown }) {
  if (body.confirm !== true) throw new AppError('BAD_REQUEST', 400, 'Confirm the cover to continue.');
  return await mutate(ctx, s, runId, async (doc) => {
    const c = getCase(doc, caseId);
    if (c.raksha) return; // already covered
    if (!c.verification) throw new AppError('VERIFICATION_REQUIRED', 409, 'Finish the practice e-verify first.');
    const offer = rakshaOffer(c);
    if (!offer) throw new AppError('RAKSHA_NOT_ELIGIBLE', 422, 'The estimated refund is too small for a cover.');
    c.raksha = { ...offer, at: nowIso() };
    await logEvent(ctx.db, runId, RIDER, 'RAKSHA_DEMO_COVER_RECORDED', {
      plan: offer.plan,
      coverPaise: offer.coverPaise,
      premiumPaise: offer.premiumPaise,
      toBankPaise: offer.toBankPaise,
      upgradeQueued: Boolean(offer.upgradeQueued),
    });
  });
}

/** Presenter control: the deductor's corrected 26AS row arrives later. It never creates a refund or a revised return. */
export async function injectZomatoUpdate(ctx: Ctx, runId: string) {
  await tx(ctx.db, async () => {
    const st = await readState<JodState>(ctx.db, runId, M);
    const doc = st.doc;
    if (doc.scenario !== 'mismatch') throw new AppError('NOT_APPLICABLE', 422, 'Only the mismatch scene has a pending deductor correction.');
    const f26 = doc.sources.find((d) => d.key === '26as')!;
    if (f26.rows.some((r) => r.payer === 'zomato')) throw new AppError('ALREADY_UPDATED', 409, 'The corrected record is already in.');
    f26.version += 1;
    f26.rows.push({
      id: 'demo-26as-zomato-tds',
      payer: 'zomato',
      payerRef: 'DEMO-TAN-ZMT-0002',
      field: 'TDS',
      amountPaise: 240000,
      location: '26AS · Part I · Zomato',
      excerpt: 'TDS deposited by Zomato: ₹2,400 (late filing, synthetic)',
    });
    const c = doc.taxCase;
    if (c) {
      for (const f of c.followUps) if (f.status === 'OPEN') f.status = 'RECORD_UPDATED_REVIEW_NEEDED';
      if (c.submission) {
        c.postSubmissionNotice = 'RECORD_CHANGED_AFTER_SUBMISSION';
      } else {
        bumpCase(c);
        c.rowsConfirmed = false;
        c.ackUnmatched = false;
      }
    }
    await writeState(ctx.db, runId, M, st.version, doc);
    await logEvent(ctx.db, runId, 'mock-tax-records', 'SOURCE_RECORD_UPDATED', { source: '26as', version: f26.version });
  });
  ctx.hub.notify(runId, M);
}
