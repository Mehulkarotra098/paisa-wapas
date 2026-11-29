import { rs } from '../../shared/money.js';
import { allocate, seedBakiPay, openOld } from '../domain/bakipay.js';
import { earlyReleaseOffer, seedAk, summary } from '../domain/aajkikamai.js';
import { buildDraft, newCase, reconcile, seedJod } from '../domain/jod.js';

/** Startup check: the seeded fixtures still produce the contracted numbers. */
export function validateFixtures(): { ok: boolean; checked: number; problems: string[] } {
  const problems: string[] = [];
  let checked = 0;
  const expect = (label: string, got: number, want: number) => {
    checked++;
    if (got !== want) problems.push(`${label}: got ${got}, expected ${want}`);
  };
  const b = seedBakiPay({ ramesh: 'a', sunita: 'b', anil: 'c', kavita: 'd', amit: 'e' });
  expect('Ramesh full', allocate(b.customers.ramesh, 'FULL', undefined, false).amountPaise, rs(1240));
  expect('Sunita old', openOld(b.customers.sunita), rs(1150));
  expect('Anil full', allocate(b.customers.anil, 'FULL', undefined, false).amountPaise, rs(2000));
  expect('Kavita full', allocate(b.customers.kavita, 'FULL', undefined, false).amountPaise, rs(2001));
  const n = summary(seedAk('normal'));
  expect('AK expected', n.expectedPaise, rs(2340));
  expect('AK confirmed received', n.confirmedPaise, rs(1480));
  expect('AK outstanding', n.outstandingPaise, rs(860));
  const tonight = seedAk('reversed');
  expect('AK tonight due tomorrow', summary(tonight).expectedPaise, rs(2340));
  expect('AK tonight early release limit', earlyReleaseOffer(tonight)?.maxPaise ?? 0, rs(1332));
  for (const sc of ['normal', 'mismatch'] as const) {
    const s = seedJod(sc);
    const c = newCase('x', '2025-26', 'now');
    c.imported = true;
    c.rowsConfirmed = true;
    c.incentiveChoice = 'SEPARATE';
    c.ackUnmatched = true;
    expect(`JOD ${sc} statement gross`, reconcile(s, c).statementGrossPaise, rs(720000));
    const d = buildDraft(s, c, 1, 'now');
    expect(`JOD ${sc} gross`, d.grossPaise, rs(732000));
    expect(`JOD ${sc} estimate`, d.estimatedRefundPaise, sc === 'normal' ? rs(3960) : rs(1560));
  }
  return { ok: problems.length === 0, checked, problems };
}
