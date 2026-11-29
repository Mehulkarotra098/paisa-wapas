import { describe, expect, it } from 'vitest';
import { formatINR, parseWholeRupees, rs, wholeRupeePercentFloor, spokenINR } from '../../shared/money';
import {
  allocate,
  allocateCash,
  applyAllocations,
  balanceOf,
  checkInvariants,
  merchantSummary,
  openOld,
  reminderDueAt,
  syncReminders,
  unreservedCustomer,
  type CashReport,
  requiresMerchantApproval,
  seedBakiPay,
  suggest,
  type BakiState,
  type Payment,
} from '../../server/domain/bakipay';
import { applyReversal, seedAk, summary, validateReleaseAmount, type AkState } from '../../server/domain/aajkikamai';
import { fmtIST, istDate, parseISTLocal } from '../../shared/time';
import { buildDraft, caseStatus, newCase, preview, reconcile, seedJod, assertSupportedYear } from '../../server/domain/jod';

const refs = { ramesh: 'r', sunita: 's', anil: 'a', kavita: 'k', amit: 'm' };

describe('money', () => {
  it.each([
    [229500, 206500],
    [234000, 210600],
    [100, 0],
    [111, 0],
    [1000000, 900000],
  ])('whole-rupee 90%% floor of %i paise = %i', (v, cap) => {
    expect(wholeRupeePercentFloor(v, 90)).toBe(cap);
  });
  it('formats Indian grouping and paise only when present', () => {
    expect(formatINR(rs(732000))).toBe('₹7,32,000');
    expect(formatINR(206550)).toBe('₹2,065.50');
    expect(formatINR(rs(1240))).toBe('₹1,240');
    expect(spokenINR(206550)).toBe('2,065 rupees 50 paise');
  });
  it('parses whole rupees only', () => {
    expect(parseWholeRupees('1,500')).toBe(150000);
    expect(parseWholeRupees('₹ 2065')).toBe(206500);
    expect(parseWholeRupees('0')).toBeNull();
    expect(parseWholeRupees('12.5')).toBeNull();
    expect(parseWholeRupees('-5')).toBeNull();
  });
});

function pay(s: BakiState, customerId: string, choice: 'TODAY' | 'FULL' | 'PARTIAL', amount?: number): Payment {
  const c = s.customers[customerId];
  const a = allocate(c, choice, amount, false);
  applyAllocations(c, a.items);
  const p: Payment = {
    id: `P${Object.keys(s.payments).length + 1}`,
    customerId,
    quoteId: 'q',
    quoteVersion: 1,
    amountPaise: a.amountPaise,
    allocations: a.allocations,
    items: a.items,
    status: 'CONFIRMED',
    createdAt: '',
  };
  s.payments[p.id] = p;
  s.merchant.balancePaise += a.amountPaise;
  return p;
}

describe('BakiPay fixture arithmetic', () => {
  it('BK-01 Ramesh combined: ₹1,240 = ₹300 today + ₹940 old, old balance ₹0', () => {
    const s = seedBakiPay(refs);
    const a = allocate(s.customers.ramesh, 'FULL', undefined, false);
    expect(a.amountPaise).toBe(rs(1240));
    expect(a.allocations).toEqual([
      { kind: 'CURRENT_BILL', amountPaise: rs(300) },
      { kind: 'OLD_DUES', amountPaise: rs(940) },
    ]);
    expect(a.items.map((i) => [i.label, i.amountPaise])).toEqual([
      ["Today's bill", rs(300)],
      ['Atta', rs(450)],
      ['Dal', rs(320)],
      ['Tel (cooking oil)', rs(170)],
    ]);
    pay(s, 'ramesh', 'FULL');
    expect(openOld(s.customers.ramesh)).toBe(0);
  });

  it('BK-02 Ramesh today only: ₹300 paid, ₹940 old dues preserved', () => {
    const s = seedBakiPay(refs);
    const a = allocate(s.customers.ramesh, 'TODAY', undefined, false);
    expect(a.amountPaise).toBe(rs(300));
    expect(a.allocations).toEqual([{ kind: 'CURRENT_BILL', amountPaise: rs(300) }]);
    expect(a.remainingOldPaise).toBe(rs(940));
  });

  it('BK-03/04 Sunita: ₹500 cash handed over Tuesday → confirmed ₹1,150 → ₹650, then ₹500 = ₹180 today + ₹320 old, leaving ₹330', () => {
    const s = seedBakiPay(refs);
    pay(s, 'ramesh', 'FULL');
    const sunita = s.customers.sunita;
    expect(openOld(sunita)).toBe(rs(1150));
    // Tuesday's cash can only clear lines that existed on Tuesday: old dues oldest first, not today's bill
    const handoverAt = parseISTLocal('2026-11-24T18:40')!;
    const cash = allocateCash(unreservedCustomer(s, sunita), rs(500), handoverAt);
    expect(cash.items.map((i) => [i.itemId, i.amountPaise])).toEqual([
      ['S-OLD-1', rs(450)],
      ['S-OLD-2', rs(50)],
    ]);
    const r: CashReport = {
      id: 'DEMO-CASH-001', customerId: 'sunita', amountPaise: rs(500), allocations: cash.allocations, items: cash.items,
      handoverAt, handoverSource: 'ENTERED', submittedAt: '2026-11-29T10:00:00.000Z',
      submittedBy: { role: 'customer', persona: 'customer:sunita', name: 'Sunita' }, note: '', status: 'PENDING', decisions: [], reminders: [],
      currentBeforePaise: rs(180), oldBeforePaise: rs(1150),
    };
    s.cashReports[r.id] = r;
    // waiting cash does not reduce Due now, and the reserved lines can't be paid twice
    expect(balanceOf(s, 'sunita')).toMatchObject({ dueNowPaise: rs(1330), cashAwaitingPaise: rs(500), leftIfConfirmedPaise: rs(830) });
    expect(() => allocate(unreservedCustomer(s, sunita), 'FULL', undefined, true)).toThrow(/waiting for the shop/);
    expect(allocate(unreservedCustomer(s, sunita), 'TODAY', undefined, true).amountPaise).toBe(rs(180));
    expect(() => allocateCash(unreservedCustomer(s, sunita), rs(700), handoverAt)).toThrow(/more than was owed/);
    applyAllocations(sunita, r.items);
    r.status = 'CONFIRMED';
    r.receiptId = r.id;
    expect(openOld(sunita)).toBe(rs(650));
    expect(balanceOf(s, 'sunita')).toMatchObject({ dueNowPaise: rs(830), cashAwaitingPaise: 0 });
    const a = allocate(sunita, 'PARTIAL', rs(500), false);
    expect(a.allocations).toEqual([
      { kind: 'CURRENT_BILL', amountPaise: rs(180) },
      { kind: 'OLD_DUES', amountPaise: rs(320) },
    ]);
    pay(s, 'sunita', 'PARTIAL', rs(500));
    expect(openOld(sunita)).toBe(rs(330));
    const m = merchantSummary(s);
    expect(m.collectedTodayPaise).toBe(rs(1740));
    expect(m.oldDuesRecoveredPaise).toBe(rs(1260));
    expect(m.todaysPurchasesPaidPaise).toBe(rs(480));
    expect(m.cashConfirmedPaise).toBe(rs(500));
    expect(m.cashAwaitingPaise).toBe(0);
    expect(checkInvariants(s)).toEqual([]);
  });

  it('cash reminders: 30 min, 2 h, then daily; each sent once; stop once the shop acts', () => {
    const s = seedBakiPay(refs);
    const sub = '2026-11-29T10:00:00.000Z';
    expect(reminderDueAt(sub, 0)).toBe('2026-11-29T10:30:00.000Z');
    expect(reminderDueAt(sub, 1)).toBe('2026-11-29T12:00:00.000Z');
    expect(reminderDueAt(sub, 2)).toBe('2026-11-30T10:00:00.000Z');
    expect(reminderDueAt(sub, 3)).toBe('2026-12-01T10:00:00.000Z');
    const cash = allocateCash(unreservedCustomer(s, s.customers.ramesh), rs(300), sub);
    s.cashReports.X = {
      id: 'X', customerId: 'ramesh', amountPaise: rs(300), allocations: cash.allocations, items: cash.items, handoverAt: sub, handoverSource: 'SERVER_TIME',
      submittedAt: sub, submittedBy: { role: 'customer', persona: 'customer:ramesh', name: 'Ramesh' }, note: '', status: 'PENDING', decisions: [], reminders: [],
      currentBeforePaise: rs(300), oldBeforePaise: rs(940),
    };
    let n = 0;
    const id = () => `N${++n}`;
    const at = (iso: string) => Date.parse(iso);
    expect(syncReminders(s, at('2026-11-29T10:29:00.000Z'), id)).toBe(false);
    expect(syncReminders(s, at('2026-11-29T10:31:00.000Z'), id)).toBe(true);
    expect(syncReminders(s, at('2026-11-29T10:31:00.000Z'), id)).toBe(false); // same moment again: nothing new
    expect(syncReminders(s, at('2026-11-30T10:01:00.000Z'), id)).toBe(true); // 2 h and day-1 both due: recorded, announced once
    expect(s.cashReports.X.reminders.map((r) => [r.index, Boolean(r.superseded)])).toEqual([[0, false], [1, true], [2, false]]);
    expect(s.notifications.map((x) => x.reminderIndex)).toEqual([0, 2]);
    s.cashReports.X.status = 'DISPUTED';
    expect(syncReminders(s, at('2026-12-05T10:00:00.000Z'), id)).toBe(false);
  });

  it('IST labels and parsing', () => {
    expect(fmtIST('2026-11-24T13:10:00.000Z')).toBe('Tue, 24 Nov 2026, 6:40 pm IST');
    expect(fmtIST('2026-11-28T19:05:00.000Z')).toBe('Sun, 29 Nov 2026, 12:35 am IST');
    expect(parseISTLocal('2026-11-24T18:40')).toBe('2026-11-24T13:10:00.000Z');
    expect(parseISTLocal('2026-11-31T10:00')).toBeNull();
    expect(istDate('2026-11-28T19:05:00.000Z')).toBe('2026-11-29');
  });

  it('BK-05 threshold is strictly above ₹2,000', () => {
    expect(requiresMerchantApproval(rs(2000))).toBe(false);
    expect(requiresMerchantApproval(rs(2000) + 1)).toBe(true);
    const s = seedBakiPay(refs);
    expect(allocate(s.customers.anil, 'FULL', undefined, false).amountPaise).toBe(rs(2000));
    expect(allocate(s.customers.kavita, 'FULL', undefined, false).amountPaise).toBe(rs(2001));
  });

  it('suggests from the payer habit: Ramesh ₹1,240 in full, Sunita ₹500, today only while a claim is held', () => {
    const s = seedBakiPay(refs);
    expect(suggest(s.customers.ramesh, false, false)).toEqual({ choice: 'FULL', amountPaise: rs(1240), reasonCode: 'SUGGEST_FULL_HABIT' });
    expect(suggest(s.customers.sunita, false, false)).toEqual({ choice: 'PARTIAL', amountPaise: rs(500), reasonCode: 'SUGGEST_PART' });
    expect(suggest(s.customers.sunita, true, false)).toEqual({ choice: 'TODAY', amountPaise: rs(180), reasonCode: 'SUGGEST_TODAY_WHILE_HELD' });
    const cash = allocateCash(s.customers.sunita, rs(500), parseISTLocal('2026-11-24T18:40')!);
    applyAllocations(s.customers.sunita, cash.items);
    expect(suggest(s.customers.sunita, false, true)).toEqual({ choice: 'PARTIAL', amountPaise: rs(500), reasonCode: 'SUGGEST_PART_AFTER_CORRECTION' });
    expect(suggest(s.customers.amit, false, false)).toEqual({ choice: 'TODAY', amountPaise: rs(150), reasonCode: 'SUGGEST_TODAY_STOP_CREDIT' });
  });

  it('rejects partials below today, zero, overpayment and fractional rupees', () => {
    const s = seedBakiPay(refs);
    const c = s.customers.ramesh;
    expect(() => allocate(c, 'PARTIAL', rs(299), false)).toThrow(/today/);
    expect(() => allocate(c, 'PARTIAL', 0, false)).toThrow();
    expect(() => allocate(c, 'PARTIAL', rs(1241), false)).toThrow(/more than/);
    expect(() => allocate(c, 'PARTIAL', 30050, false)).toThrow(/whole rupee/);
  });
});

function release(s: AkState, amount: number) {
  validateReleaseAmount(s, amount);
  s.seq.release += 1;
  const id = `REL-${s.seq.release}`;
  s.releases[id] = { id, quoteId: 'q', amountPaise: amount, feePaise: 0, status: 'CONFIRMED', createdAt: '' };
  s.rider.balancePaise += amount;
}

describe('AajKiKamai fixture arithmetic', () => {
  it('seeds 38 Swiggy deliveries = ₹1,480 and 22 Rapido rides = ₹860', () => {
    const s = seedAk('normal');
    const sum = summary(s);
    expect(sum.byPlatform).toEqual([
      { platform: 'swiggy', count: 38, grossPaise: rs(1480), verifiedPaise: rs(1480), underReviewPaise: 0 },
      { platform: 'rapido', count: 22, grossPaise: rs(860), verifiedPaise: rs(860), underReviewPaise: 0 },
    ]);
    expect(new Set(s.earnings.map((e) => e.id)).size).toBe(60);
    expect(s.earnings.every((e) => e.amountPaise > 0 && e.amountPaise % 100 === 0)).toBe(true);
  });

  it('AK-01 max release ₹2,106, ₹234 retained, demo balance ₹2,226', () => {
    const s = seedAk('normal');
    const sum = summary(s);
    expect(sum.verifiedPaise).toBe(rs(2340));
    expect(sum.availablePaise).toBe(rs(2106));
    expect(sum.outsideCapPaise).toBe(rs(234));
    release(s, rs(2106));
    const after = summary(s);
    expect(after.availablePaise).toBe(0);
    expect(after.retainedForSettlementPaise).toBe(rs(234));
    expect(s.rider.balancePaise).toBe(rs(2226));
  });

  it('AK-02 ₹1,500 release leaves ₹606 available, ₹840 remaining verified incl. ₹234 outside the cap', () => {
    const s = seedAk('normal');
    release(s, rs(1500));
    const sum = summary(s);
    expect(sum.availablePaise).toBe(rs(606));
    expect(sum.remainingVerifiedPaise).toBe(rs(840));
    expect(sum.outsideCapPaise).toBe(rs(234));
    expect(sum.retainedForSettlementPaise).toBe(rs(234));
  });

  it('AK-03 reversed ₹45: verified ₹2,295, release ₹2,065, retained ₹230, demo balance ₹2,185', () => {
    const s = seedAk('reversed');
    const sum = summary(s);
    expect(sum.grossPaise).toBe(rs(2340));
    expect(sum.verifiedPaise).toBe(rs(2295));
    expect(sum.underReviewPaise).toBe(rs(45));
    expect(sum.availablePaise).toBe(rs(2065));
    release(s, rs(2065));
    expect(summary(s).retainedForSettlementPaise).toBe(rs(230));
    expect(s.rider.balancePaise).toBe(rs(2185));
  });

  it('rejects amounts above the cap and fractions', () => {
    const s = seedAk('normal');
    expect(() => validateReleaseAmount(s, rs(2107))).toThrow(/more than/);
    expect(() => validateReleaseAmount(s, 150050)).toThrow(/whole rupee/);
  });

  it('AK-05 reversal after a confirmed max release keeps the receipt, opens finance review, never goes negative', () => {
    const s = seedAk('normal');
    release(s, rs(2106));
    const { exception } = applyReversal(s, 'SW-4821', 'now');
    expect(exception?.overReleasedPaise).toBe(rs(41));
    const sum = summary(s);
    expect(sum.availablePaise).toBe(0);
    expect(s.rider.balancePaise).toBe(rs(2226));
    expect(sum.underReviewPaise).toBe(rs(45));
  });
});

describe('JOD fixture arithmetic', () => {
  function ready(scenario: 'normal' | 'mismatch') {
    const s = seedJod(scenario);
    const c = newCase('case', '2025-26', 'now');
    c.imported = true;
    c.rowsConfirmed = true;
    return { s, c };
  }

  it('JD-01 ₹7,20,000 before incentive; ₹7,32,000 only after SEPARATE; TDS ₹3,960', () => {
    const { s, c } = ready('normal');
    const r = reconcile(s, c);
    expect(r.statementGrossPaise).toBe(rs(720000));
    expect(r.statementTdsPaise).toBe(rs(3960));
    expect(r.incentiveCandidatePaise).toBe(rs(12000));
    expect(r.blockers).toContain('INCENTIVE_UNRESOLVED');
    c.incentiveChoice = 'SEPARATE';
    const d = buildDraft(s, c, 1, 'now');
    expect(d.grossPaise).toBe(rs(732000));
    expect(d.presumptiveIncomePaise).toBe(rs(43920));
    expect(d.illustrativeTaxPaise).toBe(0);
    expect(d.estimatedRefundPaise).toBe(rs(3960));
    expect(d.form).toBe('ITR-4 · Section 44AD (demo)');
  });

  it('preview: estimate ₹3,960 either way; gross ₹7,32,000 / ₹7,20,000 by choice; none for review cases', () => {
    const { s, c } = ready('normal');
    expect(preview(s, c)).toMatchObject({ grossPaise: null, presumptivePaise: null, estimatedRefundPaise: rs(3960) });
    c.incentiveChoice = 'SEPARATE';
    expect(preview(s, c)).toMatchObject({ grossPaise: rs(732000), presumptivePaise: rs(43920), estimatedRefundPaise: rs(3960) });
    c.incentiveChoice = 'INCLUDED';
    expect(preview(s, c)).toMatchObject({ grossPaise: rs(720000), presumptivePaise: rs(43200), estimatedRefundPaise: rs(3960) });
    c.profile.otherIncome = 'YES';
    expect(preview(s, c)).toBeNull();
  });

  it('JD-02 already included keeps ₹7,20,000; unsure blocks the draft', () => {
    const { s, c } = ready('normal');
    c.incentiveChoice = 'INCLUDED';
    expect(buildDraft(s, c, 1, 'now').grossPaise).toBe(rs(720000));
    c.incentiveChoice = 'UNSURE';
    expect(() => buildDraft(s, c, 2, 'now')).toThrow(/confirmation/);
    expect(caseStatus(s, c)).toBe('NEEDS_CONFIRMATION');
  });

  it('JD-04 mismatch: ₹1,560 matched, ₹2,400 unresolved; needs acknowledgement; estimate uses matched only', () => {
    const { s, c } = ready('mismatch');
    c.incentiveChoice = 'SEPARATE';
    const r = reconcile(s, c);
    expect(r.matchedCreditsPaise).toBe(rs(1560));
    expect(r.unmatchedCreditsPaise).toBe(rs(2400));
    expect(r.blockers).toEqual(['UNMATCHED_NOT_ACKNOWLEDGED']);
    c.ackUnmatched = true;
    const d = buildDraft(s, c, 1, 'now');
    expect(d.estimatedRefundPaise).toBe(rs(1560));
    expect(d.unmatchedCreditsPaise).toBe(rs(2400));
    expect(d.tasks).toEqual(['TASK_ASK_DEDUCTOR']);
  });

  it('JD-05 unsupported year, complex profile and missing 26AS route to review with no estimate', () => {
    expect(() => assertSupportedYear('2024-25')).toThrow(/FY 2025–26/);
    expect(() => assertSupportedYear('TY2026-27')).toThrow(/new Act/);
    const { s, c } = ready('normal');
    c.incentiveChoice = 'SEPARATE';
    c.profile.receipts = 'SOME_CASH';
    expect(caseStatus(s, c)).toBe('NEEDS_TAX_REVIEW');
    expect(() => buildDraft(s, c, 1, 'now')).toThrow(/tax practitioner/);
    c.profile.receipts = 'DIGITAL';
    c.sampleSet = 'missing-26as';
    expect(reconcile(s, c).blockers).toContain('MISSING_26AS');
  });
});
