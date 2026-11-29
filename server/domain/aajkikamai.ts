import { rs, sumPaise, wholeRupeePercentFloor, assertPaise, type Paise } from '../../shared/money.js';
import { AppError } from '../errors.js';

/**
 * AajKiKamai: next-morning payout tracking (synthetic fixtures, mock rails).
 *
 * Imran finishes 36 deliveries across three platforms today and expects each platform's eligible earnings
 * tomorrow between 10 a.m. and noon IST. Each platform's registered payout destination is the source of truth
 * for where that payout goes. "Sent" needs a dispatch report; "Credited" needs a credit confirmation or a bank
 * record matched on payout reference + verified destination + amount. Amount alone never matches a credit.
 * An overdue window prompts a status check; it does not mean the transfer failed.
 * Same-day release ("Need money tonight?") is optional and only where the platform supports it in the scenario.
 */

export const EARLY_RELEASE_PCT = 90;
export const RELEASE_QUOTE_TTL_MS = Number(process.env.PW_QUOTE_TTL_MS ?? 10 * 60 * 1000);

export type PlatformId = 'zomato' | 'cg' | 'xyz';
export const PLATFORM_IDS: PlatformId[] = ['zomato', 'cg', 'xyz'];
export type AccountId = 'A' | 'B' | 'C';

export interface BankAccount {
  id: AccountId;
  bank: string;
  last4: string;
  /** what the rider uses the account for in this demo; Bank B carries a separate loan */
  purpose: 'EARNINGS' | 'LOAN' | 'OTHER';
}

export type DestinationStatus = 'VERIFIED' | 'MISSING' | 'CHANGE_PENDING';
/** What the platform itself reports as the registered payout destination (source of truth). */
export interface Registration {
  status: DestinationStatus;
  accountId?: AccountId;
  pendingAccountId?: AccountId;
  confirmedAt?: string;
  checkedAt: string;
}

export interface Platform {
  id: PlatformId;
  name: string;
  /** the rider's account reference on that platform (synthetic) */
  accountRef: string;
  deliveries: number;
  /** individual platform schedule when one is published, otherwise the general 10 a.m.–noon window */
  schedule: { start: string; end: string; source: 'PLATFORM' | 'DEFAULT' };
  earlyRelease: boolean;
  settingsPath: string;
  registration: Registration;
}

export type PayoutStatus = 'EXPECTED' | 'SENT' | 'CREDITED';
export interface PayoutUpdate {
  at: string;
  kind: 'SCHEDULED' | 'SENT' | 'CREDITED' | 'STATUS_CHECK' | 'DESTINATION' | 'EARLY_RELEASE' | 'CREDIT_NOT_MATCHED';
  note: string;
}
export interface Payout {
  id: string;
  platform: PlatformId;
  /** platform payout ID */
  payoutRef: string;
  date: string;
  window: {
    startAt: string;
    endAt: string;
    label: string;
    source: 'PLATFORM' | 'DEFAULT';
  };
  originalPaise: Paise;
  earlyReleasedPaise: Paise;
  /** what is still due from this platform tomorrow: original − confirmed early release */
  expectedPaise: Paise;
  /** destination snapshot from the platform; frozen once the payout is dispatched */
  destination: {
    status: DestinationStatus;
    accountId?: AccountId;
    pendingAccountId?: AccountId;
    confirmedAt?: string;
  };
  status: PayoutStatus;
  transferRef?: string;
  sentAt?: string;
  creditedAt?: string;
  creditEvidence?: 'PLATFORM_CREDIT_CONFIRMATION' | 'BANK_RECORD_MATCHED';
  lastCheck?: { at: string; result: string; note: string };
  updates: PayoutUpdate[];
  version: number;
}

export interface BankCredit {
  id: string;
  accountId: AccountId;
  amountPaise: Paise;
  ref: string;
  narration: string;
  at: string;
  matchedPayoutId?: string;
  classification: 'EARNINGS_MATCHED' | 'NOT_EARNINGS_LOAN' | 'UNMATCHED';
  reason: string;
}

export interface ReleaseQuote {
  id: string;
  platform: PlatformId;
  payoutId: string;
  payoutVersion: number;
  amountPaise: Paise;
  feePaise: Paise;
  maxPaise: Paise;
  destinationAccountId: AccountId;
  platformTomorrowBeforePaise: Paise;
  platformTomorrowAfterPaise: Paise;
  totalTomorrowBeforePaise: Paise;
  totalTomorrowAfterPaise: Paise;
  status: 'OPEN' | 'USED' | 'EXPIRED';
  createdAt: string;
  expiresAt: string;
}
export type ReleaseStatus = 'PROCESSING' | 'CONFIRMED' | 'FAILED';
export interface Release {
  id: string;
  quoteId: string;
  platform: PlatformId;
  payoutId: string;
  amountPaise: Paise;
  feePaise: Paise;
  destinationAccountId: AccountId;
  status: ReleaseStatus;
  providerRef?: string;
  receiptId?: string;
  failureCode?: string;
  createdAt: string;
  confirmedAt?: string;
  platformTomorrowAfterPaise?: Paise;
  totalTomorrowAfterPaise?: Paise;
}

/** One delivery the payout pays for (yesterday's work for the morning view, today's for tonight). */
export interface Delivery {
  id: string;
  platform: PlatformId;
  at: string;
  area: string;
  ref: string;
  amountPaise: Paise;
}
/** An earlier payout, already credited and matched to a bank record. */
export interface PastPayout {
  id: string;
  date: string;
  platform: PlatformId;
  payoutRef: string;
  transferRef: string;
  amountPaise: Paise;
  accountId: AccountId;
  creditedAt: string;
  deliveries: number;
}

export type AkScenario = 'morning' | 'tonight';
export interface AkState {
  /** kept for the run/scene wiring: normal = next-morning fixture, reversed = tonight with optional release */
  variant: 'normal' | 'reversed';
  scenario: AkScenario;
  clock: { now: string; label: string };
  rider: { id: 'imran'; name: string; deliveriesToday: number };
  accounts: Record<AccountId, BankAccount>;
  platforms: Record<PlatformId, Platform>;
  payouts: Payout[];
  deliveries: Delivery[];
  history: PastPayout[];
  bankCredits: BankCredit[];
  /** status/bank events already applied (second guard; the database claim is the first) */
  appliedEvents: string[];
  quotes: Record<string, ReleaseQuote>;
  releases: Record<string, Release>;
  /** first time the rider opened an outstanding payout's details (demo measurement stopping point) */
  identified?: { payoutId: string; at: string; outstandingPaise: Paise };
  seq: { quote: number; release: number; receipt: number };
}

/* ---------------- fixture ---------------- */
export const PAYOUT_DATE = '2026-11-30';
const IST = '+05:30';
const ist = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00${IST}`).toISOString();
export const MORNING_NOW = ist(PAYOUT_DATE, '12:05');
export const TONIGHT_NOW = ist('2026-11-29', '20:40');

function windowLabel(start: string, end: string) {
  const f = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    const hr = h > 12 ? h - 12 : h;
    return `${hr}:${String(m).padStart(2, '0')}`;
  };
  const ampm = (hhmm: string) => (Number(hhmm.split(':')[0]) >= 12 ? 'pm' : 'am');
  return `${f(start)} ${ampm(start)}–${f(end)} ${ampm(end)} IST`;
}

const AREAS = ['Andheri West', 'Versova', 'Lokhandwala', 'Jogeshwari West', 'Goregaon East', 'Vile Parle East', 'Santacruz East', 'Juhu', 'Bandra West', 'Khar West', 'Powai', 'Marol'];

/** Deterministic whole-rupee amounts that sum exactly to the total (varied so they read like real orders). */
export function splitExact(totalRupees: number, count: number, salt: number): number[] {
  const base = Math.floor(totalRupees / count);
  const out = Array.from({ length: count }, () => base);
  let rest = totalRupees - base * count;
  for (let i = 0; rest > 0; i = (i + 1) % count, rest--) out[i] += 1;
  for (let i = 0; i + 1 < count; i += 2) {
    const k = ((i * 7 + salt) % 11) - 5;
    if (out[i] + k >= 15 && out[i + 1] - k >= 15) {
      out[i] += k;
      out[i + 1] -= k;
    }
  }
  return out;
}

function deliveriesFor(platform: PlatformId, count: number, totalRupees: number, salt: number, prefix: string, firstRef: number): Delivery[] {
  const start = 8 * 60 + 10;
  const end = 20 * 60 + 20;
  return splitExact(totalRupees, count, salt).map((amount, i) => {
    const mins = start + Math.round(((end - start) * (i + 0.5)) / count) + ((i * 13 + salt) % 9) - 4;
    const hhmm = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
    const ref = `${prefix}${firstRef + i * 7 + ((i * salt) % 5)}`;
    return { id: `${platform}-${ref}`, platform, at: ist('2026-11-29', hhmm), area: AREAS[(i * 5 + salt) % AREAS.length], ref, amountPaise: rs(amount) };
  });
}

/** Earlier payouts: each credited to Bank A and matched on reference, account and amount. */
const HISTORY: { date: string; zomato: number; cg: number; xyz: number; d: [number, number, number] }[] = [
  { date: '2026-11-29', zomato: 1360, cg: 540, xyz: 300, d: [19, 8, 7] },
  { date: '2026-11-28', zomato: 1210, cg: 0, xyz: 280, d: [18, 0, 6] },
  { date: '2026-11-27', zomato: 1525, cg: 610, xyz: 0, d: [22, 9, 0] },
  { date: '2026-11-26', zomato: 990, cg: 455, xyz: 240, d: [15, 7, 5] },
  { date: '2026-11-25', zomato: 1430, cg: 580, xyz: 310, d: [20, 8, 7] },
];
const PREFIX: Record<PlatformId, { ref: string; utr: string; at: string }> = {
  zomato: { ref: 'ZMT-PO', utr: 'UTR-ZMT', at: '10:16' },
  cg: { ref: 'CG-PAY', utr: 'UTR-CG', at: '11:22' },
  xyz: { ref: 'XYZ-STL', utr: 'UTR-XYZ', at: '11:05' },
};
function history(): PastPayout[] {
  const out: PastPayout[] = [];
  HISTORY.forEach((h, i) => {
    PLATFORM_IDS.forEach((p, j) => {
      const amount = h[p];
      if (!amount) return;
      const dd = h.date.slice(8, 10);
      out.push({
        id: `HP-${p.toUpperCase()}-${h.date}`,
        date: h.date,
        platform: p,
        payoutRef: `${PREFIX[p].ref}-${dd}11-${String(400 - i * 7 + j).padStart(4, '0')}`,
        transferRef: `${PREFIX[p].utr}-${dd}11-${String(30 + i * 3 + j).padStart(4, '0')}`,
        amountPaise: rs(amount),
        accountId: 'A',
        creditedAt: ist(h.date, PREFIX[p].at),
        deliveries: h.d[j],
      });
    });
  });
  return out;
}

export function masked(a: BankAccount | undefined) {
  return a ? `${a.bank} ••${a.last4}` : '';
}

export function seedAk(variant: 'normal' | 'reversed'): AkState {
  const scenario: AkScenario = variant === 'normal' ? 'morning' : 'tonight';
  const tonight = scenario === 'tonight';
  const accounts: Record<AccountId, BankAccount> = {
    A: { id: 'A', bank: 'Bank A', last4: '4821', purpose: 'EARNINGS' },
    B: { id: 'B', bank: 'Bank B', last4: '7730', purpose: 'LOAN' },
    C: { id: 'C', bank: 'Bank C', last4: '3306', purpose: 'OTHER' },
  };
  const reg = (confirmedAt: string): Registration => ({
    status: 'VERIFIED',
    accountId: 'A',
    confirmedAt,
    checkedAt: tonight ? TONIGHT_NOW : MORNING_NOW,
  });
  const platforms: Record<PlatformId, Platform> = {
    zomato: {
      id: 'zomato',
      name: 'Zomato',
      accountRef: 'ZMT-RID-58213',
      deliveries: 21,
      schedule: { start: '10:00', end: '11:00', source: 'PLATFORM' },
      earlyRelease: tonight, // only in the tonight scenario
      settingsPath: 'Zomato partner app → Profile → Payout settings',
      registration: reg('2026-11-12T09:30:00.000Z'),
    },
    cg: {
      id: 'cg',
      name: 'CG',
      accountRef: 'CG-PTR-7740',
      deliveries: 9,
      schedule: { start: '10:00', end: '12:00', source: 'DEFAULT' },
      earlyRelease: false,
      settingsPath: 'CG partner app → Account → Bank details',
      registration: reg('2026-10-28T06:10:00.000Z'),
    },
    xyz: {
      id: 'xyz',
      name: 'XYZ',
      accountRef: 'XYZ-DRV-1029',
      deliveries: 6,
      schedule: { start: '10:30', end: '11:30', source: 'PLATFORM' },
      earlyRelease: false,
      settingsPath: 'XYZ driver app → Earnings → Payout account',
      registration: reg('2026-11-03T11:45:00.000Z'),
    },
  };
  const amounts: Record<PlatformId, number> = {
    zomato: 1480,
    cg: 600,
    xyz: 260,
  };
  const refs: Record<PlatformId, string> = {
    zomato: 'ZMT-PO-301130-0421',
    cg: 'CG-PAY-88213',
    xyz: 'XYZ-STL-55102',
  };
  const scheduledAt = tonight ? TONIGHT_NOW : ist('2026-11-29', '23:50');
  const payouts: Payout[] = PLATFORM_IDS.map((p) => {
    const pl = platforms[p];
    return {
      id: `PO-${p.toUpperCase()}-1130`,
      platform: p,
      payoutRef: refs[p],
      date: PAYOUT_DATE,
      window: {
        startAt: ist(PAYOUT_DATE, pl.schedule.start),
        endAt: ist(PAYOUT_DATE, pl.schedule.end),
        label: windowLabel(pl.schedule.start, pl.schedule.end),
        source: pl.schedule.source,
      },
      originalPaise: rs(amounts[p]),
      earlyReleasedPaise: 0,
      expectedPaise: rs(amounts[p]),
      destination: {
        status: 'VERIFIED',
        accountId: 'A',
        confirmedAt: pl.registration.confirmedAt,
      },
      status: 'EXPECTED',
      updates: [
        {
          at: scheduledAt,
          kind: 'SCHEDULED',
          note: `Payout scheduled by ${pl.name} for ${windowLabel(pl.schedule.start, pl.schedule.end)}`,
        },
      ],
      version: 1,
    };
  });
  const deliveries = [
    ...deliveriesFor('zomato', platforms.zomato.deliveries, amounts.zomato, 3, 'ZM-48', 213),
    ...deliveriesFor('cg', platforms.cg.deliveries, amounts.cg, 5, 'CG-77', 310),
    ...deliveriesFor('xyz', platforms.xyz.deliveries, amounts.xyz, 7, 'XYZ-55', 902),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const bankCredits: BankCredit[] = [];
  if (!tonight) {
    // 12:05 p.m. IST: Zomato credited (bank record matched), CG sent, XYZ window passed
    const z = payouts[0];
    z.status = 'CREDITED';
    z.transferRef = 'UTR-ZMT-3011-0042';
    z.sentAt = ist(PAYOUT_DATE, '10:12');
    z.creditedAt = ist(PAYOUT_DATE, '10:14');
    z.creditEvidence = 'BANK_RECORD_MATCHED';
    z.updates.push(
      {
        at: z.sentAt,
        kind: 'SENT',
        note: 'Zomato reported the transfer as sent',
      },
      {
        at: z.creditedAt,
        kind: 'CREDITED',
        note: 'Bank A record matched on payout reference, account and amount',
      },
    );
    bankCredits.push({
      id: 'BC-A-0001',
      accountId: 'A',
      amountPaise: rs(1480),
      ref: refs.zomato,
      narration: `NEFT ZOMATO PAYOUT ${refs.zomato}`,
      at: z.creditedAt,
      matchedPayoutId: z.id,
      classification: 'EARNINGS_MATCHED',
      reason: 'Matched on payout reference, verified destination and amount',
    });
    // same ₹600 as CG, but no payout reference: never counted
    bankCredits.push({
      id: 'BC-A-0002',
      accountId: 'A',
      amountPaise: rs(600),
      ref: 'UPI-433908112',
      narration: 'UPI/SAMEER K/rent share',
      at: ist(PAYOUT_DATE, '11:52'),
      classification: 'UNMATCHED',
      reason: 'No payout reference. Amount alone is not enough to count it',
    });
    // Bank B carries a separate loan: its credits are never earnings, even at ₹600
    bankCredits.push({
      id: 'BC-B-0001',
      accountId: 'B',
      amountPaise: rs(600),
      ref: 'LOAN-DISB-2291',
      narration: 'LOAN DISBURSAL LN-2291',
      at: ist(PAYOUT_DATE, '11:58'),
      classification: 'NOT_EARNINGS_LOAN',
      reason: 'Bank B ••7730 carries a separate loan. Its credits never count as gig earnings',
    });
    const c = payouts[1];
    c.status = 'SENT';
    c.transferRef = 'UTR-CG-3011-7781';
    c.sentAt = ist(PAYOUT_DATE, '11:48');
    c.updates.push({
      at: c.sentAt,
      kind: 'SENT',
      note: 'CG reported the transfer as sent. Waiting for credit confirmation',
    });
  }
  return {
    variant,
    scenario,
    clock: tonight ? { now: TONIGHT_NOW, label: 'Sun 29 Nov · 8:40 pm IST' } : { now: MORNING_NOW, label: 'Mon 30 Nov · 12:05 pm IST' },
    rider: { id: 'imran', name: 'Imran', deliveriesToday: 36 },
    accounts,
    platforms,
    payouts,
    deliveries,
    history: history(),
    bankCredits,
    appliedEvents: [],
    quotes: {},
    releases: {},
    seq: { quote: 0, release: 0, receipt: 0 },
  };
}

/* ---------------- derived view ---------------- */
export type DisplayStatus = 'CREDITED' | 'SENT' | 'OVERDUE' | 'EXPECTED' | 'UNCONFIRMED';
export type NextAction = 'NONE' | 'WAIT_CREDIT' | 'CHECK_STATUS' | 'OPEN_SETTINGS' | 'WAIT_WINDOW';

export function displayStatus(s: AkState, p: Payout): DisplayStatus {
  if (p.status === 'CREDITED') return 'CREDITED';
  if (p.destination.status !== 'VERIFIED') return 'UNCONFIRMED';
  if (p.status === 'SENT') return 'SENT';
  return Date.parse(s.clock.now) > Date.parse(p.window.endAt) ? 'OVERDUE' : 'EXPECTED';
}
export function nextAction(d: DisplayStatus): NextAction {
  return (
    {
      CREDITED: 'NONE',
      SENT: 'WAIT_CREDIT',
      OVERDUE: 'CHECK_STATUS',
      EXPECTED: 'WAIT_WINDOW',
      UNCONFIRMED: 'OPEN_SETTINGS',
    } as const
  )[d];
}
export const needsAttention = (d: DisplayStatus) => d === 'OVERDUE' || d === 'UNCONFIRMED';

export interface AkSummary {
  /** due from the platforms for this payout date (after any confirmed early release) */
  expectedPaise: Paise;
  confirmedPaise: Paise;
  outstandingPaise: Paise;
  sentAwaitingPaise: Paise;
  attention: {
    payoutId: string;
    platform: PlatformId;
    display: DisplayStatus;
    amountPaise: Paise;
  }[];
  originalExpectedPaise: Paise;
  earlyReleasedPaise: Paise;
  /** money that has actually landed: credited payouts plus confirmed early releases */
  landedPaise: Paise;
  byPlatform: {
    platform: PlatformId;
    deliveries: number;
    expectedPaise: Paise;
    display: DisplayStatus;
  }[];
}

export function summary(s: AkState): AkSummary {
  const expected = sumPaise(s.payouts.map((p) => p.expectedPaise));
  const confirmed = sumPaise(s.payouts.filter((p) => p.status === 'CREDITED').map((p) => p.expectedPaise));
  const sent = sumPaise(s.payouts.filter((p) => p.status === 'SENT').map((p) => p.expectedPaise));
  const early = sumPaise(
    Object.values(s.releases)
      .filter((r) => r.status === 'CONFIRMED')
      .map((r) => r.amountPaise),
  );
  const attention = s.payouts
    .map((p) => ({
      payoutId: p.id,
      platform: p.platform,
      display: displayStatus(s, p),
      amountPaise: p.expectedPaise,
    }))
    .filter((x) => needsAttention(x.display));
  return {
    expectedPaise: expected,
    confirmedPaise: confirmed,
    outstandingPaise: expected - confirmed,
    sentAwaitingPaise: sent,
    attention,
    originalExpectedPaise: sumPaise(s.payouts.map((p) => p.originalPaise)),
    earlyReleasedPaise: early,
    landedPaise: confirmed + early,
    byPlatform: s.payouts.map((p) => ({
      platform: p.platform,
      deliveries: s.platforms[p.platform].deliveries,
      expectedPaise: p.expectedPaise,
      display: displayStatus(s, p),
    })),
  };
}

/** Rows grouped by the destination each platform confirmed; unconfirmed destinations get their own group. */
export function destinationGroups(s: AkState): {
  key: string;
  accountId: AccountId | null;
  payoutIds: string[];
  platforms: PlatformId[];
}[] {
  const groups = new Map<
    string,
    {
      key: string;
      accountId: AccountId | null;
      payoutIds: string[];
      platforms: PlatformId[];
    }
  >();
  for (const p of s.payouts) {
    const key = p.destination.status === 'VERIFIED' && p.destination.accountId ? p.destination.accountId : 'unconfirmed';
    const g = groups.get(key) ?? {
      key,
      accountId: key === 'unconfirmed' ? null : (key as AccountId),
      payoutIds: [],
      platforms: [],
    };
    g.payoutIds.push(p.id);
    g.platforms.push(p.platform);
    groups.set(key, g);
  }
  // verified accounts first (A, then C…), unconfirmed last
  return [...groups.values()].sort((a, b) => (a.key === 'unconfirmed' ? 1 : b.key === 'unconfirmed' ? -1 : a.key.localeCompare(b.key)));
}

/* ---------------- events (status, bank, destination) ---------------- */
export type AkEvent =
  | { id: string; type: 'PAYOUT_SENT'; payoutId: string; transferRef: string }
  | {
      id: string;
      type: 'CREDIT_CONFIRMED';
      payoutId: string;
      transferRef: string;
      accountId: AccountId;
      amountPaise: Paise;
    }
  | {
      id: string;
      type: 'BANK_CREDIT';
      credit: {
        id: string;
        accountId: AccountId;
        amountPaise: Paise;
        ref: string;
        narration: string;
      };
    }
  | {
      id: string;
      type: 'DESTINATION_UPDATE';
      platform: PlatformId;
      status: DestinationStatus;
      accountId?: AccountId;
      pendingAccountId?: AccountId;
    };

export type EventOutcome = {
  applied: boolean;
  duplicate: boolean;
  note: string;
  payoutId?: string;
};

export function findPayout(s: AkState, id: string): Payout {
  const p = s.payouts.find((x) => x.id === id);
  if (!p) throw new AppError('PAYOUT_NOT_FOUND', 404, 'Payout not found.');
  return p;
}

/**
 * A credit counts as gig earnings only if it matches a payout on all three: payout or transfer reference,
 * a verified destination (same account), and the exact amount still due. Amount alone never matches.
 */
export function matchCredit(
  s: AkState,
  c: { accountId: AccountId; amountPaise: Paise; ref: string },
): {
  payout?: Payout;
  already?: Payout;
  classification: BankCredit['classification'];
  reason: string;
} {
  if (s.accounts[c.accountId]?.purpose === 'LOAN') {
    return {
      classification: 'NOT_EARNINGS_LOAN',
      reason: `${masked(s.accounts[c.accountId])} carries a separate loan. Its credits never count as gig earnings`,
    };
  }
  const refMatch = (x: Payout) => x.payoutRef === c.ref || (x.transferRef !== undefined && x.transferRef === c.ref);
  const done = s.payouts.find((x) => x.status === 'CREDITED' && refMatch(x) && x.destination.accountId === c.accountId && x.expectedPaise === c.amountPaise);
  if (done)
    return {
      already: done,
      classification: 'EARNINGS_MATCHED',
      reason: 'Same payout already confirmed as credited. Counted once',
    };
  const p = s.payouts.find((x) => x.status !== 'CREDITED' && refMatch(x));
  if (!p)
    return {
      classification: 'UNMATCHED',
      reason: 'No payout reference matched. Amount alone is not enough to count it',
    };
  if (p.destination.status !== 'VERIFIED' || p.destination.accountId !== c.accountId) {
    return {
      classification: 'UNMATCHED',
      reason: 'Reference matched but the account is not the destination the platform confirmed',
    };
  }
  if (p.expectedPaise !== c.amountPaise)
    return {
      classification: 'UNMATCHED',
      reason: 'Reference matched but the amount differs from what is due',
    };
  return {
    payout: p,
    classification: 'EARNINGS_MATCHED',
    reason: 'Matched on payout reference, verified destination and amount',
  };
}

function credit(p: Payout, at: string, evidence: Payout['creditEvidence'], note: string) {
  p.status = 'CREDITED';
  p.creditedAt = at;
  p.creditEvidence = evidence;
  p.version += 1;
  p.updates.push({ at, kind: 'CREDITED', note });
}

function refreshDestinations(s: AkState, platform: PlatformId, at: string) {
  const r = s.platforms[platform].registration;
  const name = s.platforms[platform].name;
  // a dispatched payout keeps the destination it was sent to; the registration applies to payouts not yet sent
  for (const p of s.payouts.filter((x) => x.platform === platform && x.status === 'EXPECTED')) {
    p.destination = {
      status: r.status,
      accountId: r.accountId,
      pendingAccountId: r.pendingAccountId,
      confirmedAt: r.confirmedAt,
    };
    p.version += 1;
    p.updates.push({
      at,
      kind: 'DESTINATION',
      note:
        r.status === 'VERIFIED'
          ? `${name} confirmed ${masked(s.accounts[r.accountId!])} as the payout account`
          : r.status === 'MISSING'
            ? `${name} has no confirmed payout account`
            : `${name} shows a bank change pending to ${masked(s.accounts[r.pendingAccountId!])}`,
    });
  }
  for (const q of Object.values(s.quotes)) if (q.platform === platform && q.status === 'OPEN') q.status = 'EXPIRED';
}

/** Applies one status/bank/destination event. Pure: the service also claims the event id in the database first. */
export function applyEvent(s: AkState, ev: AkEvent): EventOutcome {
  if (s.appliedEvents.includes(ev.id)) return { applied: false, duplicate: true, note: 'Duplicate event ignored' };
  const at = s.clock.now;
  let out: EventOutcome;
  if (ev.type === 'PAYOUT_SENT') {
    const p = findPayout(s, ev.payoutId);
    if (p.status !== 'EXPECTED')
      out = {
        applied: false,
        duplicate: false,
        note: 'Already sent or credited; status never moves backwards',
        payoutId: p.id,
      };
    else {
      p.status = 'SENT';
      p.transferRef = ev.transferRef;
      p.sentAt = at;
      p.version += 1;
      p.updates.push({
        at,
        kind: 'SENT',
        note: `${s.platforms[p.platform].name} reported the transfer as sent. Waiting for credit confirmation`,
      });
      out = { applied: true, duplicate: false, note: 'Sent', payoutId: p.id };
    }
  } else if (ev.type === 'CREDIT_CONFIRMED') {
    const p = findPayout(s, ev.payoutId);
    const refOk = ev.transferRef === p.transferRef || ev.transferRef === p.payoutRef;
    const destOk = p.destination.status === 'VERIFIED' && p.destination.accountId === ev.accountId;
    if (p.status === 'CREDITED')
      out = {
        applied: false,
        duplicate: false,
        note: 'Already credited',
        payoutId: p.id,
      };
    else if (!refOk || !destOk || ev.amountPaise !== p.expectedPaise) {
      p.updates.push({
        at,
        kind: 'CREDIT_NOT_MATCHED',
        note: 'A credit confirmation did not match reference, destination and amount, so it was not counted',
      });
      out = {
        applied: false,
        duplicate: false,
        note: 'Credit confirmation did not match',
        payoutId: p.id,
      };
    } else {
      if (!p.sentAt) p.sentAt = at;
      credit(p, at, 'PLATFORM_CREDIT_CONFIRMATION', `${s.platforms[p.platform].name} confirmed the credit to ${masked(s.accounts[ev.accountId])}`);
      out = {
        applied: true,
        duplicate: false,
        note: 'Credited',
        payoutId: p.id,
      };
    }
  } else if (ev.type === 'BANK_CREDIT') {
    const m = matchCredit(s, ev.credit);
    s.bankCredits.push({
      ...ev.credit,
      at,
      matchedPayoutId: (m.payout ?? m.already)?.id,
      classification: m.classification,
      reason: m.reason,
    });
    if (m.payout) credit(m.payout, at, 'BANK_RECORD_MATCHED', `${masked(s.accounts[ev.credit.accountId])} record matched on payout reference, account and amount`);
    out = {
      applied: true,
      duplicate: false,
      note: m.reason,
      payoutId: m.payout?.id,
    };
  } else {
    const pl = s.platforms[ev.platform];
    pl.registration = {
      status: ev.status,
      accountId: ev.status === 'VERIFIED' ? ev.accountId : ev.status === 'CHANGE_PENDING' ? pl.registration.accountId : undefined,
      pendingAccountId: ev.status === 'CHANGE_PENDING' ? ev.pendingAccountId : undefined,
      confirmedAt: ev.status === 'VERIFIED' ? at : undefined,
      checkedAt: at,
    };
    refreshDestinations(s, ev.platform, at);
    out = {
      applied: true,
      duplicate: false,
      note: `Destination ${ev.status.toLowerCase()}`,
    };
  }
  s.appliedEvents.push(ev.id);
  return out;
}

/** Rider asks the platform for the latest payout destination (the platform's registration is the source of truth). */
export function refreshFromPlatform(s: AkState, platform: PlatformId) {
  s.platforms[platform].registration.checkedAt = s.clock.now;
  refreshDestinations(s, platform, s.clock.now);
}

/** Platform status API used by "Check payout status". An overdue window is a reason to ask, not a failure. */
export function platformStatusCheck(_s: AkState, p: Payout): { result: string; note: string } {
  if (p.status === 'CREDITED') return { result: 'CREDITED', note: 'shows this payout as credited' };
  if (p.status === 'SENT')
    return {
      result: 'SENT',
      note: `shows the transfer as sent (${p.transferRef}). The bank has not confirmed the credit yet`,
    };
  if (p.destination.status !== 'VERIFIED')
    return {
      result: 'ON_HOLD_ACCOUNT',
      note: 'holding the payout until a payout account is confirmed',
    };
  return {
    result: 'PROCESSING',
    note: 'payout batch still processing. It has not failed. Next update expected by 1:00 pm',
  };
}

/* ---------------- optional early release ("Need money tonight?") ---------------- */
export function earlyReleaseOffer(s: AkState): {
  platform: PlatformId;
  payoutId: string;
  maxPaise: Paise;
  expectedPaise: Paise;
  accountId: AccountId;
} | null {
  for (const p of s.payouts) {
    const pl = s.platforms[p.platform];
    if (!pl.earlyRelease || p.status !== 'EXPECTED' || p.destination.status !== 'VERIFIED' || !p.destination.accountId) continue;
    const used = Object.values(s.releases).some((r) => r.payoutId === p.id && r.status !== 'FAILED');
    if (used) continue; // one early release per payout in this demo
    const max = wholeRupeePercentFloor(p.expectedPaise, EARLY_RELEASE_PCT);
    if (max <= 0) continue;
    return {
      platform: p.platform,
      payoutId: p.id,
      maxPaise: max,
      expectedPaise: p.expectedPaise,
      accountId: p.destination.accountId,
    };
  }
  return null;
}

export function validateReleaseAmount(s: AkState, platform: PlatformId, amountPaise: Paise) {
  assertPaise(amountPaise);
  if (amountPaise <= 0) throw new AppError('AMOUNT_TOO_LOW', 422, 'Enter an amount above zero.');
  if (amountPaise % 100 !== 0) throw new AppError('WHOLE_RUPEES_ONLY', 422, 'Enter a whole rupee amount.');
  const offer = earlyReleaseOffer(s);
  if (!offer || offer.platform !== platform) throw new AppError('EARLY_RELEASE_UNAVAILABLE', 422, 'This platform does not offer an early release right now.');
  if (amountPaise > offer.maxPaise) {
    throw new AppError('ABOVE_AVAILABLE', 422, 'That is more than this platform can release tonight.', false, { availablePaise: offer.maxPaise });
  }
  return offer;
}

/** After a confirmed early release: the same platform's next-day payout drops by exactly that amount. Applied once. */
export function applyEarlyRelease(s: AkState, r: Release) {
  const p = findPayout(s, r.payoutId);
  p.earlyReleasedPaise += r.amountPaise;
  p.expectedPaise = p.originalPaise - p.earlyReleasedPaise;
  p.version += 1;
  p.updates.push({
    at: s.clock.now,
    kind: 'EARLY_RELEASE',
    note: `Released tonight. Due tomorrow from ${s.platforms[p.platform].name} reduced by the same amount`,
  });
}

export function checkAkInvariants(s: AkState): string[] {
  const out: string[] = [];
  for (const p of s.payouts) {
    if (p.expectedPaise !== p.originalPaise - p.earlyReleasedPaise) out.push(`${p.id}: expected ≠ original − early release`);
    if (p.expectedPaise < 0) out.push(`${p.id}: negative expected`);
    if (p.status === 'CREDITED' && (!p.creditEvidence || p.destination.status !== 'VERIFIED')) out.push(`${p.id}: credited without evidence or verified destination`);
  }
  for (const c of s.bankCredits) if (s.accounts[c.accountId].purpose === 'LOAN' && c.matchedPayoutId) out.push(`${c.id}: loan credit counted as earnings`);
  for (const p of s.payouts) {
    const sum = sumPaise(s.deliveries.filter((d) => d.platform === p.platform).map((d) => d.amountPaise));
    if (sum !== p.originalPaise) out.push(`${p.id}: deliveries sum ${sum} ≠ payout ${p.originalPaise}`);
    if (s.deliveries.filter((d) => d.platform === p.platform).length !== s.platforms[p.platform].deliveries) out.push(`${p.id}: delivery count`);
  }
  const released = sumPaise(
    Object.values(s.releases)
      .filter((r) => r.status === 'CONFIRMED')
      .map((r) => r.amountPaise),
  );
  if (released !== sumPaise(s.payouts.map((p) => p.earlyReleasedPaise))) out.push('early releases ≠ deductions');
  const receipts = Object.values(s.releases)
    .filter((r) => r.receiptId)
    .map((r) => r.receiptId);
  if (new Set(receipts).size !== receipts.length) out.push('duplicate receipt');
  return out;
}
