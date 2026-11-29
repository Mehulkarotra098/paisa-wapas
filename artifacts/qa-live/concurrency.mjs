// Live concurrency / consistency / latency probe against the public link.
// Usage: node artifacts/qa-live/concurrency.mjs [baseUrl]
const BASE = process.argv[2] ?? 'https://paisa-wapas.vercel.app';
const lat = {}; // endpoint label -> ms[]
const label = (m, p) => `${m} ${p.replace(/RUN-[A-Z0-9]+/g, ':run').replace(/PWCK-[A-Z0-9]+/g, ':ref').replace(/PAY-\d+|REL-\d+|QT-\d+|RQ-\d+|JOD-[A-Z0-9]+|DEMO-[A-Z]+-\d+/g, ':id')}`;

class Client {
  cookie = '';
  async req(method, path, body) {
    const t0 = performance.now();
    const res = await fetch(BASE + '/api' + path, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(method !== 'GET' ? { 'x-pw-demo': '1' } : {}), ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const ms = performance.now() - t0;
    (lat[label(method, path)] ??= []).push(ms);
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    let json = null;
    try {
      json = await res.json();
    } catch {}
    return { status: res.status, body: json, ms };
  }
  get(p) {
    return this.req('GET', p);
  }
  post(p, b = {}) {
    return this.req('POST', p, b);
  }
}
const key = (p) => `${p}-${Date.now()}-${Math.floor(Math.random() * 1e9)}-qa`;
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
};
const count = (arr) => arr.reduce((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});

async function presenter() {
  const c = new Client();
  await c.post('/demo/presenter');
  const st = await c.post('/demo/stage');
  return { c, stage: st.body, runOf: (s) => st.body.scenes.find((x) => x.scene === s).run.id, refs: Object.fromEntries(st.body.scenes.find((x) => x.scene === 'bakipay').checkouts.map((x) => [x.customerId, x.ref])) };
}

// ---- 2a: 10 identical confirms, same key ----
{
  const p = await presenter();
  const run = p.runOf('bakipay');
  const q = await p.c.post(`/runs/${run}/bakipay/quotes`, { checkoutRef: p.refs.ramesh, choice: 'FULL' });
  const body = { quoteId: q.body.quote.id, quoteVersion: q.body.quote.quoteVersion, idempotencyKey: key('same'), confirmation: 'approve' };
  const rs = await Promise.all(Array.from({ length: 10 }, () => p.c.post(`/runs/${run}/bakipay/payments/confirm`, body)));
  const st = count(rs.map((r) => r.status));
  const ids = new Set(rs.filter((r) => r.body?.payment).map((r) => r.body.payment.id));
  const rec = new Set(rs.filter((r) => r.body?.payment?.receiptId).map((r) => r.body.payment.receiptId));
  const m = await p.c.get(`/runs/${run}/bakipay/merchant`);
  check(
    '2a 10x same-key confirm → one payment, one receipt',
    !st[500] && ids.size === 1 && rec.size <= 1 && m.body.summary.receiptCount === 1 && m.body.summary.collectedTodayPaise === 124000,
    `statuses=${JSON.stringify(st)} paymentIds=${[...ids]} receipts=${[...rec]} merchant.receiptCount=${m.body.summary.receiptCount} collected=${m.body.summary.collectedTodayPaise}`,
  );
  // 3: consistency after write — read back 8 times
  const reads = await Promise.all(Array.from({ length: 8 }, () => p.c.get(`/checkouts/${p.refs.ramesh}`)));
  const totals = new Set(reads.map((r) => r.body.ledger.totalPaise));
  check('3a read-back x8 after payment never goes backwards', totals.size === 1 && totals.has(0), `totals=${[...totals]} statuses=${JSON.stringify(count(reads.map((r) => r.status)))}`);
}

// ---- 2b: 10 different keys on the same quote ----
{
  const p = await presenter();
  const run = p.runOf('bakipay');
  const q = await p.c.post(`/runs/${run}/bakipay/quotes`, { checkoutRef: p.refs.ramesh, choice: 'FULL' });
  const rs = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      p.c.post(`/runs/${run}/bakipay/payments/confirm`, { quoteId: q.body.quote.id, quoteVersion: q.body.quote.quoteVersion, idempotencyKey: key('diff' + i), confirmation: 'approve' }),
    ),
  );
  const st = count(rs.map((r) => r.status));
  const codes = count(rs.filter((r) => r.status >= 400).map((r) => r.body?.error?.code));
  const m = await p.c.get(`/runs/${run}/bakipay/merchant`);
  check(
    '2b 10 different keys, same quote → one succeeds, rest clean 409',
    (st[201] ?? 0) === 1 && (st[409] ?? 0) === 9 && !st[500] && m.body.summary.receiptCount === 1,
    `statuses=${JSON.stringify(st)} errorCodes=${JSON.stringify(codes)} merchant.receiptCount=${m.body.summary.receiptCount}`,
  );
}

// ---- 2c: two presenters start stages at the same moment; isolation + reset ----
{
  const a = new Client();
  const b = new Client();
  await Promise.all([a.post('/demo/presenter'), b.post('/demo/presenter')]);
  const [sa, sb] = await Promise.all([a.post('/demo/stage'), b.post('/demo/stage')]);
  const runsA = sa.body.scenes.map((s) => s.run.id);
  const runsB = sb.body.scenes.map((s) => s.run.id);
  const overlap = runsA.filter((x) => runsB.includes(x));
  check('2c two presenters start at once → separate runs', sa.status === 201 && sb.status === 201 && overlap.length === 0 && runsA.length === 5, `A=${sa.status} B=${sb.status} overlap=${overlap.length}`);
  const bakiA = runsA[0];
  const bakiB = runsB[0];
  const cross = await b.post(`/demo/runs/${bakiA}/reset`);
  const own = await a.post(`/demo/runs/${bakiA}/reset`);
  const bStage = await b.get('/demo/stage');
  const oldLink = await a.get(`/runs/${bakiA}/bakipay/merchant`);
  check(
    '2d reset only affects owner; old link stops; B untouched',
    cross.status === 403 && own.status === 200 && bStage.body.scenes[0].run.id === bakiB && bStage.body.scenes[0].run.status === 'ACTIVE' && oldLink.status === 410,
    `B resets A=${cross.status}/${cross.body?.error?.code} A resets own=${own.status} B run still ${bStage.body.scenes[0].run.status} oldLink=${oldLink.status}`,
  );
}

// ---- 3b: AK release + JOD draft read-back consistency ----
{
  const p = await presenter();
  const ak = p.runOf('ak-normal');
  const q = await p.c.post(`/runs/${ak}/aajkikamai/quotes`, { amountPaise: 150000 });
  const conf = await p.c.post(`/runs/${ak}/aajkikamai/releases/confirm`, { quoteId: q.body.quote.id, windowVersion: q.body.quote.windowVersion, idempotencyKey: key('ak'), confirmation: 'approve' });
  const reads = await Promise.all(Array.from({ length: 8 }, () => p.c.get(`/runs/${ak}/aajkikamai`)));
  const bal = new Set(reads.map((r) => r.body.rider.balancePaise));
  check('3b AK release confirmed then 8 reads agree', conf.body?.release?.status === 'CONFIRMED' && bal.size === 1, `release=${conf.status} ${conf.body?.release?.status} ${conf.ms.toFixed(0)}ms balances=${[...bal]}`);
  const jr = p.runOf('jod-normal');
  const c1 = await p.c.post(`/runs/${jr}/jod/cases`, { fy: '2025-26' });
  const versions = [];
  for (let i = 0; i < 4; i++) versions.push((await p.c.get(`/runs/${jr}/jod`)).body.taxCase?.version);
  check('3c JOD case version monotonic across reads', c1.status === 201 && versions.every((v, i) => i === 0 || v >= versions[i - 1]), `create=${c1.status} versions=${versions}`);
}

// ---- 5: latency sample on hot read endpoints ----
{
  const p = await presenter();
  const run = p.runOf('bakipay');
  for (let i = 0; i < 12; i++) {
    await p.c.get('/health');
    await p.c.get('/demo/stage');
    await p.c.get(`/checkouts/${p.refs.sunita}`);
    await p.c.get(`/runs/${run}/bakipay/merchant`);
    await p.c.get(`/runs/${p.runOf('jod-normal')}/jod`);
  }
}
const pct = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
console.log('\nLatency from this machine (ms): endpoint  n  p50  p95  max');
for (const [k, xs] of Object.entries(lat).sort()) {
  const p95 = pct(xs, 0.95);
  const flag = p95 > 1500 && !/confirm|releases\/confirm/.test(k) ? '  <-- SLOW' : '';
  console.log(`${k.padEnd(52)} ${String(xs.length).padStart(3)} ${pct(xs, 0.5).toFixed(0).padStart(5)} ${p95.toFixed(0).padStart(5)} ${Math.max(...xs).toFixed(0).padStart(5)}${flag}`);
}
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`);
