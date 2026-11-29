import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { presenterWithStage, startServer, type Any, type TestServer } from './helpers';

let t: TestServer;
beforeAll(async () => {
  t = await startServer();
});
afterAll(async () => {
  await t.close();
});

describe('AajKiKamai state from an earlier version', () => {
  it('a run still holding the old weekly-payout document is upgraded in place, not a 500', async () => {
    const { c, runId } = await presenterWithStage(t.base);
    const run = runId('ak-normal');
    // what a run created before the next-morning version looked like
    const old = { variant: 'normal', rider: { name: 'Imran', balancePaise: 12000 }, earnings: [], releases: {}, quotes: {}, disputes: [], exceptions: [], seq: { quote: 0, release: 0, receipt: 0 } };
    await t.ctx.db.run('UPDATE state SET doc = ? WHERE run_id = ? AND module = ?', JSON.stringify(old), run, 'aajkikamai');
    const v = await c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(v.status).toBe(200);
    expect(v.body.summary.expectedPaise).toBe(234000);
    const again = await c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(again.status).toBe(200);
    const line = await c.post<Any>(`/runs/${run}/ai/line`, { decision: 'ak-release' });
    expect(line.status).toBe(200);
  });
});
