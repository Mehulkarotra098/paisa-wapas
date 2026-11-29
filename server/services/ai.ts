import { formatINR } from '../../shared/money.js';
import { AppError } from '../errors.js';
import { readState } from '../db.js';
import { hasGrant, type Session } from '../infra.js';
import type { Ctx } from '../context.js';
import { activeRun } from './demo.js';
import { cashHeld, ensureShape, openCurrent, openOld, suggest, unreservedCustomer, type BakiState } from '../domain/bakipay.js';
import { displayStatus, summary, type AkState } from '../domain/aajkikamai.js';
import { reconcile, type JodState } from '../domain/jod.js';
import { DECISIONS, type Decision, type LineRequest, type LineWriter } from '../adapters/llm.js';

const inr = formatINR;
const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** Builds the prompt (master §10.3), the allowed amounts and the canned line (§10.5) from code-computed numbers only. */
async function buildRequest(ctx: Ctx, s: Session, runId: string, decision: Decision, ref: string): Promise<LineRequest | null> {
  if (decision === 'baki-suggest' || decision === 'baki-dispute') {
    const doc = ensureShape((await readState<BakiState>(ctx.db, runId, 'bakipay')).doc);
    if (decision === 'baki-suggest') {
      const co = doc.checkouts[ref];
      if (!co) throw new AppError('NOT_FOUND', 404, 'Checkout not found.');
      if (!hasGrant(s, runId, `customer:${co.customerId}`) && !hasGrant(s, runId, 'merchant:sharma')) throw new AppError('FORBIDDEN', 403, 'Not allowed.');
      const c = doc.customers[co.customerId];
      const held = cashHeld(doc, c.id);
      const free = unreservedCustomer(doc, c);
      const sug = suggest(free, held, Object.values(doc.cashReports).some((x) => x.customerId === c.id && x.status === 'CONFIRMED'));
      if (!sug) return null;
      const today = openCurrent(free);
      const old = openOld(c);
      const total = today + old;
      const canned = {
        SUGGEST_FULL_HABIT: `${c.name} ji, aap hamesha poora clear karte ho — ${inr(sug.amountPaise)} ek saath kar dein?`,
        SUGGEST_PART: `${inr(sug.amountPaise)} abhi, baaki baad mein?`,
        SUGGEST_PART_AFTER_CORRECTION: `${inr(old)} + ${inr(today)} = ${inr(total)}, ya ${inr(sug.amountPaise)} abhi?`,
        SUGGEST_TODAY_WHILE_HELD: `Jab tak dukaan check kare, aaj ka ${inr(today)} de sakte hain.`,
        SUGGEST_TODAY_STOP_CREDIT: `Dukaan ne udhaar rok diya hai. Aaj ka ${inr(today)} dein?`,
      }[sug.reasonCode];
      const payer = { FULL: 'pays-in-full', PARTS: 'pays-in-parts', STOP: 'defaulter' }[c.payerType];
      return {
        decision,
        canned,
        allowedPaise: [sug.amountPaise, today, old, total],
        prompt: [
          'You write one line for a kirana customer in Mumbai, in Hinglish, polite and human.',
          `Context: the customer is ${payer} (pays-in-full / pays-in-parts / defaulter).`,
          `Today's bill: ${inr(today)}. Pending udhaar: ${inr(old)}.`,
          `The system suggests: ${inr(sug.amountPaise)}${held ? ' (today only, while the shop checks a cash payment the customer reported)' : ''}.`,
          'Write ONE line (max 20 words) that makes the suggestion. Do not invent amounts.',
          "Do not mention AI, algorithms, or the shop's ledger. Output only the line.",
        ].join('\n'),
      };
    }
    const d = doc.cashReports[ref];
    if (!d) throw new AppError('NOT_FOUND', 404, 'Cash report not found.');
    if (!hasGrant(s, runId, 'merchant:sharma') && !hasGrant(s, runId, 'cashier:raju') && !hasGrant(s, runId, `customer:${d.customerId}`)) throw new AppError('FORBIDDEN', 403, 'Not allowed.');
    const c = doc.customers[d.customerId];
    const rows = c.items.filter((i) => i.kind === 'OLD' && i.openPaise > 0).sort((a, b) => a.date.localeCompare(b.date));
    const total = rows.reduce((n, i) => n + i.openPaise, 0);
    const text = rows.map((i) => `${shortDate(i.date)}: ${i.label.split(' ')[0].toLowerCase()} ${inr(i.openPaise)}`).join(', ');
    return {
      decision,
      canned: `${text} — total ${inr(total)}.`,
      allowedPaise: [...rows.map((i) => i.openPaise), total, d.amountPaise],
      prompt: [
        'Turn these ledger rows into ONE plain-language sentence in Hinglish:',
        text,
        `The customer reports paying ${inr(d.amountPaise)} in cash. Do not take sides. State what the`,
        'ledger shows, in one sentence, max 25 words. Output only the sentence.',
      ].join('\n'),
    };
  }

  if (!hasGrant(s, runId, 'rider:imran')) throw new AppError('FORBIDDEN', 403, 'Not allowed.');
  if (decision === 'ak-release') {
    const doc = (await readState<AkState>(ctx.db, runId, 'aajkikamai')).doc;
    const sum = summary(doc);
    const rows = doc.payouts.map((p) => ({ name: doc.platforms[p.platform].name, amount: p.expectedPaise, d: displayStatus(doc, p) }));
    const rel = Object.values(doc.releases).find((r) => r.status === 'CONFIRMED');
    if (doc.scenario === 'tonight') {
      if (!rel) return null;
      const z = doc.payouts.find((p) => p.id === rel.payoutId)!;
      const name = doc.platforms[z.platform].name;
      return {
        decision,
        canned: `${inr(rel.amountPaise)} abhi mil gaye. Kal ${name} se ${inr(z.expectedPaise)}, kul ${inr(sum.expectedPaise)} aana baaki.`,
        allowedPaise: [rel.amountPaise, z.expectedPaise, z.originalPaise, sum.expectedPaise, sum.originalExpectedPaise],
        prompt: [
          'You explain an optional early release to a delivery rider in Hinglish, one line, max 20 words.',
          `Released tonight from ${name}: ${inr(rel.amountPaise)}. Due tomorrow from ${name}: ${inr(z.expectedPaise)} (was ${inr(z.originalPaise)}).`,
          `Total due tomorrow from all platforms: ${inr(sum.expectedPaise)}.`,
          'Say what landed and what is still due tomorrow. Do not invent amounts. Output only the line.',
        ].join('\n'),
      };
    }
    const part = (d: string, verb: string) =>
      rows
        .filter((r) => r.d === d)
        .map((r) => `${r.name} ${inr(r.amount)} ${verb}`)
        .join(', ');
    const bits = [
      part('CREDITED', 'aa gaya'),
      part('SENT', 'bheja gaya, bank confirmation baaki'),
      part('OVERDUE', 'ka time nikal gaya, status check karein'),
      part('UNCONFIRMED', 'ka account confirm nahi, app mein payout settings dekhein'),
      part('EXPECTED', 'abhi aana hai'),
    ].filter(Boolean);
    return {
      decision,
      canned: `${bits.join('. ')}.`,
      allowedPaise: [...rows.map((r) => r.amount), sum.expectedPaise, sum.confirmedPaise, sum.outstandingPaise],
      prompt: [
        'You explain next-morning payout status to a delivery rider in Hinglish, one line, max 30 words.',
        ...rows.map((r) => `${r.name}: ${inr(r.amount)}, status ${r.d.toLowerCase()}.`),
        `Expected ${inr(sum.expectedPaise)}, confirmed received ${inr(sum.confirmedPaise)}, outstanding ${inr(sum.outstandingPaise)}.`,
        'Sent is not credited. A passed window means check status, not failed. Output only the line.',
      ].join('\n'),
    };
  }

  const doc = (await readState<JodState>(ctx.db, runId, 'jod')).doc;
  const c = doc.taxCase;
  if (!c) return null;
  if (decision === 'jod-preflight') {
    return {
      decision,
      canned: 'PAN–Aadhaar linked. Bank ready for refund. All gold.',
      allowedPaise: [],
      prompt: [
        'The rider\'s pre-flight checks are: PAN–Aadhaar linked: yes (sample profile). Bank',
        'pre-validated: yes (sample profile). Write ONE line in Hinglish confirming both are',
        'gold, or naming the fix if either is not. Max 15 words. Output only the line.',
      ].join('\n'),
    };
  }
  const r = reconcile(doc, c);
  if (ref === 'unmatched') {
    if (r.unmatchedCreditsPaise <= 0) return null;
    return {
      decision,
      canned: `${inr(r.unmatchedCreditsPaise)} unmatched — Zomato hasn't reported it yet. Claiming the verified ${inr(r.matchedCreditsPaise)} now.`,
      allowedPaise: [r.unmatchedCreditsPaise, r.matchedCreditsPaise],
      prompt: findingPrompt(`Zomato's TDS of ${inr(r.unmatchedCreditsPaise)} is not in 26AS yet. The draft claims only the verified ${inr(r.matchedCreditsPaise)}.`),
    };
  }
  const row = r.rows.find((x) => x.reasonCodes.includes('AIS_HIGHER_POSSIBLE_INCENTIVE'));
  if (!row || row.aisGrossPaise === null) return null;
  const diff = row.aisGrossPaise - row.statementGrossPaise;
  return {
    decision,
    canned: `Rapido's AIS shows ${inr(row.aisGrossPaise)} — is this ${inr(diff)} separate, or already in the total?`,
    allowedPaise: [row.aisGrossPaise, row.statementGrossPaise, diff],
    prompt: findingPrompt(
      `Rapido's AIS shows ${inr(row.aisGrossPaise)}; the statement shows ${inr(row.statementGrossPaise)} — a possible ${inr(diff)} joining bonus recorded as 'incentive'. Ask the rider: is it separate, or already in the total?`,
    ),
  };
}

function findingPrompt(finding: string) {
  return [
    'Explain one reconciliation finding to a gig worker in Hinglish, one line, max 25 words.',
    `Finding: ${finding}`,
    'State the fact and what the rider should do next. Never declare a figure the',
    'rider has not confirmed. Output only the line.',
  ].join('\n');
}

export async function aiLine(ctx: Ctx, writer: LineWriter, s: Session, runId: string, body: { decision?: unknown; ref?: unknown }) {
  await activeRun(ctx.db, runId);
  const decision = body.decision as Decision;
  if (!DECISIONS.includes(decision)) throw new AppError('BAD_REQUEST', 400, 'Unknown AI decision.');
  const ref = typeof body.ref === 'string' ? body.ref.slice(0, 64) : '';
  const req = await buildRequest(ctx, s, runId, decision, ref);
  if (!req) return { decision, line: null, path: 'none' as const };
  const res = await writer.write(req);
  return { decision, ...res, mode: writer.mode().path };
}
