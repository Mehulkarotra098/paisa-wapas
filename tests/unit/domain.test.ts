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
import {
  applyEarlyRelease,
  applyEvent,
  checkAkInvariants,
  destinationGroups,
  displayStatus,
  earlyReleaseOffer,
  masked,
  matchCredit,
  nextAction,
  platformStatusCheck,
  seedAk,
  summary,
  validateReleaseAmount,
  type AkState,
  type Release,
} from '../../server/domain/aajkikamai';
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

function confirmRelease(s: AkState, amount: number) {
  const offer = validateReleaseAmount(s, 'zomato', amount);
  s.seq.release += 1;
  const id = `REL-${s.seq.release}`;
  const r: Release = { id, quoteId: 'q', platform: 'zomato', payoutId: offer.payoutId, amountPaise: amount, feePaise: 0, destinationAccountId: 'A', status: 'CONFIRMED', createdAt: '' };
  s.releases[id] = r;
  applyEarlyRelease(s, r);
}
const row = (s: AkState, p: string) => s.payouts.find((x) => x.platform === p)!;
const disp = (s: AkState, p: string) => displayStatus(s, row(s, p));

describe('AajKiKamai next-morning payout tracking', () => {
  it('AK-01 at 12:05 pm IST: ₹2,340 expected, ₹1,480 confirmed received, ₹860 outstanding; 36 deliveries; per-platform windows', () => {
    const s = seedAk('normal');
    const sum = summary(s);
    expect(sum.expectedPaise).toBe(rs(2340));
    expect(sum.confirmedPaise).toBe(rs(1480));
    expect(sum.outstandingPaise).toBe(rs(860));
    expect(s.rider.deliveriesToday).toBe(36);
    expect(Object.values(s.platforms).reduce((n, p) => n + p.deliveries, 0)).toBe(36);
    expect([disp(s, 'zomato'), disp(s, 'cg'), disp(s, 'xyz')]).toEqual(['CREDITED', 'SENT', 'OVERDUE']);
    expect(s.payouts.map((p) => p.window.label)).toEqual(['10:00 am–11:00 am IST', '10:00 am–12:00 pm IST', '10:30 am–11:30 am IST']);
    expect(s.payouts.map((p) => p.window.source)).toEqual(['PLATFORM', 'DEFAULT', 'PLATFORM']);
    // every window sits inside 10 a.m.–noon IST next day
    for (const p of s.payouts) {
      expect(Date.parse(p.window.startAt)).toBeGreaterThanOrEqual(Date.parse('2026-11-30T10:00:00+05:30'));
      expect(Date.parse(p.window.endAt)).toBeLessThanOrEqual(Date.parse('2026-11-30T12:00:00+05:30'));
    }
    const groups = destinationGroups(s);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ key: 'A', platforms: ['zomato', 'cg', 'xyz'] });
    expect(masked(s.accounts.A)).toBe('Bank A ••4821');
    expect(nextAction(disp(s, 'xyz'))).toBe('CHECK_STATUS');
    expect(nextAction(disp(s, 'cg'))).toBe('WAIT_CREDIT');
    expect(sum.attention.map((a) => a.platform)).toEqual(['xyz']);
    // 36 deliveries whose amounts sum exactly to each platform's payout; five earlier payouts, all credited to Bank A
    expect(s.deliveries).toHaveLength(36);
    for (const p of s.payouts) expect(s.deliveries.filter((d) => d.platform === p.platform).reduce((n, d) => n + d.amountPaise, 0)).toBe(p.originalPaise);
    expect(s.deliveries.every((d) => d.amountPaise > 0 && d.amountPaise % 100 === 0 && d.at < s.clock.now)).toBe(true);
    expect(new Set(s.history.map((h) => h.date)).size).toBe(5);
    expect(s.history.every((h) => h.accountId === 'A' && h.amountPaise > 0)).toBe(true);
    expect(s.bankCredits.map((c) => c.classification)).toEqual(['EARNINGS_MATCHED', 'UNMATCHED', 'NOT_EARNINGS_LOAN']);
    expect(checkAkInvariants(s)).toEqual([]);
  });

  it('AK-02 a later CG credit confirmation updates only the CG row and the summary, exactly once', () => {
    const s = seedAk('normal');
    const ev = { id: 'E1', type: 'CREDIT_CONFIRMED' as const, payoutId: 'PO-CG-1130', transferRef: 'UTR-CG-3011-7781', accountId: 'A' as const, amountPaise: rs(600) };
    expect(applyEvent(s, ev)).toMatchObject({ applied: true, payoutId: 'PO-CG-1130' });
    expect(disp(s, 'cg')).toBe('CREDITED');
    expect(disp(s, 'xyz')).toBe('OVERDUE');
    expect(summary(s)).toMatchObject({ confirmedPaise: rs(2080), outstandingPaise: rs(260) });
    expect(applyEvent(s, ev)).toMatchObject({ applied: false, duplicate: true });
    // the bank record for the same transfer arrives too: counted once
    applyEvent(s, { id: 'E2', type: 'BANK_CREDIT', credit: { id: 'BC2', accountId: 'A', amountPaise: rs(600), ref: 'UTR-CG-3011-7781', narration: 'IMPS CG' } });
    expect(summary(s)).toMatchObject({ confirmedPaise: rs(2080), outstandingPaise: rs(260) });
    expect(s.bankCredits.find((c) => c.id === 'BC2')?.reason).toMatch(/Counted once/);
    expect(checkAkInvariants(s)).toEqual([]);
  });

  it('AK-03 a same-amount loan credit in Bank B never counts; amount alone never matches', () => {
    const s = seedAk('normal');
    applyEvent(s, { id: 'L1', type: 'BANK_CREDIT', credit: { id: 'BCB', accountId: 'B', amountPaise: rs(600), ref: 'LOAN-DISB-2291', narration: 'LOAN DISBURSAL' } });
    expect(disp(s, 'cg')).toBe('SENT');
    expect(summary(s).confirmedPaise).toBe(rs(1480));
    expect(s.bankCredits.find((c) => c.id === 'BCB')).toMatchObject({ classification: 'NOT_EARNINGS_LOAN', matchedPayoutId: undefined });
    // same amount into Bank A with no payout reference: still not counted
    expect(matchCredit(s, { accountId: 'A', amountPaise: rs(600), ref: 'SALARY-ADV' }).classification).toBe('UNMATCHED');
    // right reference, wrong account
    expect(matchCredit(s, { accountId: 'C', amountPaise: rs(600), ref: 'UTR-CG-3011-7781' }).classification).toBe('UNMATCHED');
    // right reference and account, wrong amount
    expect(matchCredit(s, { accountId: 'A', amountPaise: rs(599), ref: 'UTR-CG-3011-7781' }).classification).toBe('UNMATCHED');
    expect(checkAkInvariants(s)).toEqual([]);
  });

  it('AK-04 missing destination and pending bank change show "unconfirmed"; a platform confirmation refreshes it', () => {
    const s = seedAk('normal');
    applyEvent(s, { id: 'D1', type: 'DESTINATION_UPDATE', platform: 'xyz', status: 'MISSING' });
    expect(disp(s, 'xyz')).toBe('UNCONFIRMED');
    expect(nextAction('UNCONFIRMED')).toBe('OPEN_SETTINGS');
    expect(destinationGroups(s).map((g) => g.key)).toEqual(['A', 'unconfirmed']);
    applyEvent(s, { id: 'D2', type: 'DESTINATION_UPDATE', platform: 'xyz', status: 'CHANGE_PENDING', pendingAccountId: 'C' });
    expect(row(s, 'xyz').destination).toMatchObject({ status: 'CHANGE_PENDING', pendingAccountId: 'C' });
    expect(disp(s, 'xyz')).toBe('UNCONFIRMED');
    applyEvent(s, { id: 'D3', type: 'DESTINATION_UPDATE', platform: 'xyz', status: 'VERIFIED', accountId: 'A' });
    expect(disp(s, 'xyz')).toBe('OVERDUE');
    expect(destinationGroups(s).map((g) => g.key)).toEqual(['A']);
    // a dispatched payout keeps the destination it was sent to
    applyEvent(s, { id: 'D4', type: 'DESTINATION_UPDATE', platform: 'cg', status: 'MISSING' });
    expect(disp(s, 'cg')).toBe('SENT');
  });

  it('AK-05 a different registered account gets its own row group', () => {
    const s = seedAk('normal');
    applyEvent(s, { id: 'C1', type: 'DESTINATION_UPDATE', platform: 'xyz', status: 'VERIFIED', accountId: 'C' });
    const g = destinationGroups(s);
    expect(g.map((x) => [x.key, x.platforms])).toEqual([
      ['A', ['zomato', 'cg']],
      ['C', ['xyz']],
    ]);
  });

  it('AK-06 overdue prompts a check, never a failure; statuses never move backwards', () => {
    const s = seedAk('normal');
    expect(platformStatusCheck(s, row(s, 'xyz'))).toMatchObject({ result: 'PROCESSING' });
    expect(platformStatusCheck(s, row(s, 'xyz')).note).toMatch(/not failed/);
    applyEvent(s, { id: 'S1', type: 'PAYOUT_SENT', payoutId: 'PO-XYZ-1130', transferRef: 'UTR-X' });
    expect(disp(s, 'xyz')).toBe('SENT');
    expect(applyEvent(s, { id: 'S2', type: 'PAYOUT_SENT', payoutId: 'PO-ZOMATO-1130', transferRef: 'UTR-Z2' })).toMatchObject({ applied: false });
    expect(disp(s, 'zomato')).toBe('CREDITED');
  });

  it('AK-07 tonight: only Zomato offers early release; confirmed ₹1,000 → Zomato tomorrow ₹480, CG ₹600, XYZ ₹260, total ₹1,340', () => {
    const s = seedAk('reversed');
    expect(s.scenario).toBe('tonight');
    expect(s.payouts.every((p) => displayStatus(s, p) === 'EXPECTED')).toBe(true);
    const offer = earlyReleaseOffer(s)!;
    expect(offer).toMatchObject({ platform: 'zomato', maxPaise: rs(1332), expectedPaise: rs(1480) });
    expect(() => validateReleaseAmount(s, 'cg', rs(100))).toThrow(/does not offer/);
    expect(() => validateReleaseAmount(s, 'zomato', rs(1333))).toThrow(/more than/);
    expect(() => validateReleaseAmount(s, 'zomato', 100050)).toThrow(/whole rupee/);
    expect(summary(s).expectedPaise).toBe(rs(2340)); // nothing deducted before confirmation
    confirmRelease(s, rs(1000));
    expect(s.payouts.map((p) => p.expectedPaise)).toEqual([rs(480), rs(600), rs(260)]);
    expect(summary(s)).toMatchObject({ expectedPaise: rs(1340), earlyReleasedPaise: rs(1000), originalExpectedPaise: rs(2340) });
    expect(earlyReleaseOffer(s)).toBeNull(); // one release per payout
    expect(checkAkInvariants(s)).toEqual([]);
  });

  it('the morning scenario offers no early release', () => {
    expect(earlyReleaseOffer(seedAk('normal'))).toBeNull();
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
    expect(d.form).toBe('ITR-4 · Section 44AD');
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
