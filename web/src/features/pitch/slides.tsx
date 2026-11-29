import { In, LIVE_URL, Num, Qr, REPO_URL, Status } from './parts';

export interface SlideDef {
  id: string;
  title: string;
  tone: 'dark' | 'light';
  notes: string;
  Body: () => JSX.Element;
}

/* Every number below is traceable to docs/PITCH.md, README.md, docs/AUDIT.md or the master build files.
   Prices and partnerships are hypotheses, and the slides say so. */

function Street() {
  // one Mumbai street: the shop, the rider, the home — drawn as a single ledger line
  return (
    <svg className="pd-street" viewBox="0 0 560 150" aria-hidden="true">
      <path className="pd-draw" d="M10 118 H550" />
      <g className="pd-pop" style={{ ['--d' as string]: '500ms' }}>
        <rect x="52" y="52" width="92" height="66" rx="4" />
        <path d="M44 56 L98 26 L152 56" />
        <rect x="84" y="86" width="28" height="32" />
        <text x="98" y="142">Sharma's shop</text>
      </g>
      <g className="pd-pop" style={{ ['--d' as string]: '800ms' }}>
        <circle cx="262" cy="104" r="13" />
        <circle cx="318" cy="104" r="13" />
        <path d="M262 104 L284 80 L304 80 L318 104 M284 80 L278 66 H292" />
        <rect x="292" y="58" width="22" height="16" rx="2" />
        <text x="290" y="142">Imran's payouts</text>
      </g>
      <g className="pd-pop" style={{ ['--d' as string]: '1100ms' }}>
        <rect x="430" y="60" width="78" height="58" rx="3" />
        <path d="M422 64 L469 36 L516 64" />
        <rect x="446" y="76" width="18" height="16" />
        <rect x="474" y="76" width="18" height="16" />
        <text x="469" y="142">The tax refund</text>
      </g>
    </svg>
  );
}

function Title() {
  return (
    <div className="pd-grid pd-title">
      <div className="pd-col">
        <In d={0}>
          <p className="pd-eyebrow">Team Akshar · Track 2 · AI-Powered Financial Journeys</p>
        </In>
        <In d={120}>
          <h1 className="pd-h1">Paisa Wapas</h1>
        </In>
        <In d={260}>
          <p className="pd-lede">Money that's already yours, back in your hands.</p>
        </In>
        <In d={420}>
          <p className="pd-body">Three journeys on one Mumbai street: a kirana checkout, a rider's next-morning payouts, and a tax refund he can check before he files.</p>
        </In>
        <In d={560}>
          <Street />
        </In>
      </div>
      <In d={700} className="pd-col pd-col-side">
        <Qr url={LIVE_URL} label="Try it live|paisa-wapas.vercel.app" size={176} />
      </In>
    </div>
  );
}

function Problem() {
  return (
    <div className="pd-stack">
      <In d={0}>
        <p className="pd-eyebrow">The problem</p>
      </In>
      <In d={100}>
        <h2 className="pd-h2">People can prove the money is theirs. Getting it back still takes work.</h2>
      </In>
      <div className="pd-three">
        <In d={260} className="pd-card">
          <p className="pd-card-k">At the shop · udhaar</p>
          <p className="pd-big">
            <Num value={30.2} prefix="" suffix="%" decimals={1} delay={300} />
          </p>
          <p className="pd-body">of households owed money to a local shop.</p>
          <p className="pd-src">CEDA analysis of Sep–Dec 2022 survey data</p>
        </In>
        <In d={420} className="pd-card">
          <p className="pd-card-k">On the road · earned wages</p>
          <p className="pd-big">
            <Num value={7.7} prefix="" suffix=" million" decimals={1} delay={460} />
          </p>
          <p className="pd-body">gig workers in 2020–21, projected to reach 23.5 million by 2029–30. Each one waits on several apps' payouts.</p>
          <p className="pd-src">NITI Aayog, 2022</p>
        </In>
        <In d={580} className="pd-card">
          <p className="pd-card-k">At tax time · TDS</p>
          <p className="pd-big">
            <Num value={3960} delay={620} />
          </p>
          <p className="pd-body">deducted from Imran's payouts across three platforms in our test case. It comes back only through a return he files.</p>
          <p className="pd-src">Test case FY 2025–26 (README fixture)</p>
        </In>
      </div>
    </div>
  );
}

function Lane({ d, name, record, action, outcome }: { d: number; name: string; record: string; action: string; outcome: string }) {
  return (
    <In d={d} className="pd-lane">
      <p className="pd-lane-name">{name}</p>
      <div className="pd-lane-flow">
        <span className="pd-node">{record}</span>
        <svg className="pd-arrow" viewBox="0 0 60 12" aria-hidden="true">
          <path className="pd-draw" style={{ ['--d' as string]: `${d + 200}ms` }} d="M2 6 H54 M48 1.5 L55 6 L48 10.5" />
        </svg>
        <span className="pd-node pd-node-act">{action}</span>
        <svg className="pd-arrow" viewBox="0 0 60 12" aria-hidden="true">
          <path className="pd-draw" style={{ ['--d' as string]: `${d + 420}ms` }} d="M2 6 H54 M48 1.5 L55 6 L48 10.5" />
        </svg>
        <span className="pd-node pd-node-out">{outcome}</span>
      </div>
    </In>
  );
}

function Solution() {
  return (
    <div className="pd-stack">
      <In d={0}>
        <p className="pd-eyebrow">What we built</p>
      </In>
      <In d={100}>
        <h2 className="pd-h2">Start from a record people already have. Turn it into one clear decision.</h2>
      </In>
      <div className="pd-lanes">
        <Lane d={240} name="BakiPay" record="Shop ledger" action="Today's bill + old dues, customer chooses" outcome="One receipt both sides see" />
        <Lane d={420} name="AajKiKamai" record="Platform payouts + bank credits" action="What landed, where, what needs a check" outcome="Outstanding payout named" />
        <Lane d={600} name="JOD" record="Statements + AIS / 26AS" action="Rider confirms every flagged figure" outcome="Review-ready draft for the official portal" />
      </div>
      <In d={820}>
        <p className="pd-rule">AI explains the evidence · code checks every rupee · the person approves</p>
      </In>
    </div>
  );
}

function BakiPay() {
  return (
    <div className="pd-stack">
      <In d={0}>
        <p className="pd-eyebrow">BakiPay · the kirana checkout</p>
      </In>
      <In d={100}>
        <h2 className="pd-h2">Today's bill and old dues, in one checkout the customer controls.</h2>
      </In>
      <div className="pd-two">
        <In d={240} className="pd-card">
          <p className="pd-card-k">Ramesh pays in full</p>
          <div className="pd-split" aria-label="₹300 today plus ₹940 old dues equals ₹1,240">
            <span className="pd-split-a" style={{ flexGrow: 300 }}>₹300 today</span>
            <span className="pd-split-b" style={{ flexGrow: 940 }}>₹940 old dues</span>
          </div>
          <p className="pd-big">
            <Num value={1240} delay={420} />
          </p>
          <p className="pd-body">in one tap. One receipt that Ramesh and Sharma's shop both see. He can always choose to pay today's ₹300 only.</p>
        </In>
        <In d={400} className="pd-card">
          <p className="pd-card-k">Sunita paid ₹500 in cash</p>
          <ol className="pd-steps">
            <li className="pd-in" style={{ ['--d' as string]: '520ms' }}>
              <span className="pd-step-n">₹1,150</span> old dues on the ledger
            </li>
            <li className="pd-in" style={{ ['--d' as string]: '680ms' }}>
              <span className="pd-step-n">₹650</span> after the shop confirms her ₹500 cash
            </li>
            <li className="pd-in" style={{ ['--d' as string]: '840ms' }}>
              <span className="pd-step-n">₹330</span> left after she pays ₹500 (₹180 today, ₹320 old)
            </li>
          </ol>
          <p className="pd-small">Nothing changes until the shop confirms. A disputed amount can't be collected.</p>
        </In>
      </div>
      <In d={980} className="pd-chips">
        <Status kind="hold">Above ₹2,000 waits for the shop to approve the exact quote</Status>
        <Status kind="done">"I paid cash": the shop confirms or disputes; Due now changes only on confirmation</Status>
        <Status kind="sent">Reminders at 30 min, 2 h, then daily until the shop answers</Status>
        <Status kind="done">Scan the QR with any phone to pay; the soundbox speaks Hindi, English or Marathi</Status>
      </In>
    </div>
  );
}

function AajKiKamai() {
  return (
    <div className="pd-stack">
      <In d={0}>
        <p className="pd-eyebrow">AajKiKamai · next-morning payouts</p>
      </In>
      <In d={100}>
        <h2 className="pd-h2">12:05 pm. Imran knows what landed, where, and which payout needs a check.</h2>
      </In>
      <div className="pd-two pd-two-wide">
        <In d={240} className="pd-card">
          <div className="pd-kpis">
            <div>
              <p className="pd-card-k">Expected</p>
              <p className="pd-mid">
                <Num value={2340} delay={300} />
              </p>
            </div>
            <div>
              <p className="pd-card-k">Received</p>
              <p className="pd-mid pd-gold">
                <Num value={1480} delay={420} />
              </p>
            </div>
            <div>
              <p className="pd-card-k">Outstanding</p>
              <p className="pd-mid">
                <Num value={860} delay={540} />
              </p>
            </div>
          </div>
          <div className="pd-meter" aria-hidden="true">
            <span className="pd-meter-a" style={{ flexGrow: 1480 }} />
            <span className="pd-meter-b" style={{ flexGrow: 600 }} />
            <span className="pd-meter-c" style={{ flexGrow: 260 }} />
          </div>
          <table className="pd-table">
            <tbody>
              <tr className="pd-in" style={{ ['--d' as string]: '640ms' }}>
                <th scope="row">Zomato</th>
                <td>₹1,480</td>
                <td>Bank A ••4821</td>
                <td>
                  <Status kind="done">Credited</Status>
                </td>
              </tr>
              <tr className="pd-in" style={{ ['--d' as string]: '760ms' }}>
                <th scope="row">CG</th>
                <td>₹600</td>
                <td>Bank A ••4821</td>
                <td>
                  <Status kind="sent">Sent, awaiting credit confirmation</Status>
                </td>
              </tr>
              <tr className="pd-in" style={{ ['--d' as string]: '880ms' }}>
                <th scope="row">XYZ</th>
                <td>₹260</td>
                <td>Bank A ••4821</td>
                <td>
                  <Status kind="check">Window passed. Check status</Status>
                </td>
              </tr>
            </tbody>
          </table>
        </In>
        <div className="pd-col pd-gap">
          <In d={1000} className="pd-card pd-card-quiet">
            <Status kind="no">₹600 in Bank B · not counted</Status>
            <p className="pd-body pd-mt">Bank B is his loan account. The amount matches CG's payout, but it never counts. A credit counts only when reference, account and amount all match.</p>
          </In>
          <In d={1160} className="pd-card pd-card-quiet">
            <p className="pd-card-k">Need money tonight? (optional)</p>
            <p className="pd-body">₹1,000 early from Zomato → tomorrow Zomato pays ₹480, total due ₹1,340. Deducted once, only after he confirms.</p>
          </In>
          <In d={1300}>
            <p className="pd-small">Late isn't failed: a passed window prompts a status check. Each platform's registered account is verified separately.</p>
          </In>
        </div>
      </div>
    </div>
  );
}

function Jod() {
  return (
    <div className="pd-stack">
      <In d={0}>
        <p className="pd-eyebrow">JOD · the tax refund, then Raksha</p>
      </In>
      <In d={100}>
        <h2 className="pd-h2">Check every figure before filing. Then decide what the refund becomes.</h2>
      </In>
      <div className="pd-two pd-two-wide">
        <In d={240} className="pd-card">
          <svg className="pd-recon" viewBox="0 0 520 200" aria-hidden="true">
            {['Swiggy statement', 'Zomato statement', 'Rapido statement'].map((s, k) => (
              <g key={s} className="pd-pop" style={{ ['--d' as string]: `${300 + k * 140}ms` }}>
                <rect x="6" y={14 + k * 62} width="170" height="44" rx="6" />
                <text x="91" y={41 + k * 62}>
                  {s}
                </text>
              </g>
            ))}
            {[36, 98, 160].map((y, k) => (
              <path key={y} className="pd-draw" style={{ ['--d' as string]: `${560 + k * 120}ms` }} d={`M178 ${y} C 250 ${y}, 260 100, 330 100`} />
            ))}
            <g className="pd-pop" style={{ ['--d' as string]: '900ms' }}>
              <rect x="332" y="70" width="180" height="60" rx="6" className="pd-recon-hub" />
              <text x="422" y="96">AIS + Form 26AS</text>
              <text x="422" y="116" className="pd-recon-sub">
                matched line by line
              </text>
            </g>
          </svg>
          <ul className="pd-list">
            <li className="pd-in" style={{ ['--d' as string]: '1000ms' }}>
              <Status kind="check">Rapido's AIS shows ₹1,32,000. Is ₹12,000 separate, or already in the total? Imran decides.</Status>
            </li>
            <li className="pd-in" style={{ ['--d' as string]: '1120ms' }}>
              <Status kind="hold">Zomato's ₹2,400 TDS isn't in 26AS yet: the draft claims the matched ₹1,560 only.</Status>
            </li>
            <li className="pd-in" style={{ ['--d' as string]: '1240ms' }}>
              <Status kind="done">Review-ready draft, then he files on the official portal himself.</Status>
            </li>
          </ul>
        </In>
        <In d={1300} className="pd-card pd-raksha">
          <p className="pd-card-k">Raksha · the refund becomes cover</p>
          <p className="pd-body">Estimated refund</p>
          <p className="pd-mid">
            <Num value={3960} delay={1400} />
          </p>
          <p className="pd-body">
            <strong>₹999</strong> of it becomes a <strong>₹10 lakh</strong> accident cover for his mother. <strong>₹2,961</strong> goes to his bank if the refund is approved.
          </p>
          <p className="pd-small">Test insurer, not a real policy. Prices are hypotheses from published tiers. The department decides the refund.</p>
        </In>
      </div>
    </div>
  );
}

function Trust() {
  const steps = [
    ['Record', 'ledger · payouts · AIS'],
    ['Code computes', 'every rupee, in paise'],
    ['AI writes one line', 'amounts checked, 3 s fallback'],
    ['Person approves', 'exact quote, versioned'],
    ['Receipt', 'exactly once'],
  ];
  return (
    <div className="pd-stack">
      <In d={0}>
        <p className="pd-eyebrow">How it works</p>
      </In>
      <In d={100}>
        <h2 className="pd-h2">No model output can change a number.</h2>
      </In>
      <In d={200} className="pd-flow">
        <svg className="pd-flow-line" viewBox="0 0 1000 10" preserveAspectRatio="none" aria-hidden="true">
          <path className="pd-draw" style={{ ['--d' as string]: '300ms' }} d="M10 5 H990" />
        </svg>
        <ol className="pd-flow-steps">
          {steps.map(([a, b], k) => (
            <li key={a} className="pd-pop" style={{ ['--d' as string]: `${380 + k * 160}ms` }}>
              <span className="pd-flow-dot" aria-hidden="true" />
              <strong>{a}</strong>
              <span>{b}</span>
            </li>
          ))}
        </ol>
      </In>
      <div className="pd-three">
        <In d={1200} className="pd-card pd-card-quiet">
          <p className="pd-card-k">Safety rails</p>
          <p className="pd-body">Idempotency key on every money command. Provider events applied exactly once. Unique receipts. A quote goes stale if the balance changes.</p>
        </In>
        <In d={1340} className="pd-card pd-card-quiet">
          <p className="pd-card-k">Stack</p>
          <p className="pd-body">React + TypeScript, Node 22 + Express. Neon Postgres for the live link, SQLite for an offline stage laptop. Claude writes the words when a key is set.</p>
        </In>
        <In d={1480} className="pd-card pd-card-quiet">
          <p className="pd-card-k">Tested</p>
          <p className="pd-body">
            <strong>88</strong> unit + API tests and <strong>37</strong> browser scenarios on phone and desktop, with accessibility scans. On the live link, 10 identical payments at once → <strong>1</strong> receipt.
          </p>
        </In>
      </div>
    </div>
  );
}

function Model() {
  const rows: [string, string, string][] = [
    ['Shop', '₹149 / month', 'optional merchant tools'],
    ['Platform', '₹2', 'per successful early settlement, paid by the platform'],
    ['Rider', '₹99', 'per guided return'],
    ['Family', '₹999 / ₹499', '₹10 lakh / ₹5 lakh cover, from published tiers'],
  ];
  return (
    <div className="pd-stack">
      <In d={0}>
        <p className="pd-eyebrow">Why it can work · hypotheses to test</p>
      </In>
      <In d={100}>
        <h2 className="pd-h2">We act at the moment it matters: checkout, payout, filing.</h2>
      </In>
      <div className="pd-two">
        <In d={240} className="pd-card">
          <p className="pd-card-k">Our bet</p>
          <p className="pd-body pd-body-lg">
            We act on a record people already have, at the moment it matters. And we show what is still unresolved instead of hiding it.
          </p>
          <p className="pd-small">Free to try for the shop and the rider in a pilot. Each of these moments already happens inside a payments app.</p>
        </In>
        <In d={400} className="pd-card">
          <p className="pd-card-k">Who could pay (hypotheses)</p>
          <table className="pd-table pd-table-price">
            <tbody>
              {rows.map(([who, price, what], k) => (
                <tr key={who} className="pd-in" style={{ ['--d' as string]: `${520 + k * 120}ms` }}>
                  <th scope="row">{who}</th>
                  <td className="pd-price">{price}</td>
                  <td>{what}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="pd-small">Every price is a hypothesis. Every partner is needed; none is secured.</p>
        </In>
      </div>
    </div>
  );
}

function Demo() {
  return (
    <div className="pd-grid pd-demo">
      <div className="pd-col">
        <In d={0}>
          <p className="pd-eyebrow">Live now · and next</p>
        </In>
        <In d={100}>
          <h2 className="pd-h2">Scan it. Pay Sharma's shop from your own phone.</h2>
        </In>
        <ol className="pd-road">
          <li className="pd-in pd-road-now" style={{ ['--d' as string]: '260ms' }}>
            <span className="pd-road-tag">Built</span>
            <strong>BakiPay · AajKiKamai · JOD + Raksha</strong>
            <span>Live link in test mode: no real money moves. Customer and merchant sites, a customer book, a talking soundbox. We time the same task manually and in the prototype on the Result tab.</span>
          </li>
          <li className="pd-in" style={{ ['--d' as string]: '420ms' }}>
            <span className="pd-road-tag">Phase 2</span>
            <strong>Bharpai</strong>
            <span>Helps a shop owner understand their policy and prepare an insurance claim.</span>
          </li>
          <li className="pd-in" style={{ ['--d' as string]: '580ms' }}>
            <span className="pd-road-tag">Later</span>
            <strong>Wapas</strong>
            <span>Tracks a stuck payment or refund until it is resolved.</span>
          </li>
        </ol>
        <In d={740}>
          <p className="pd-small">Partners needed: platforms, banks, an e-Return Intermediary, insurers. Proposed, not secured. Early release needs platform contracts and a regulatory assessment.</p>
        </In>
      </div>
      <In d={300} className="pd-col pd-col-side">
        <Qr url={`${LIVE_URL}/stage`} label="Open the live stage|paisa-wapas.vercel.app/stage" size={196} />
      </In>
    </div>
  );
}

function Close() {
  return (
    <div className="pd-grid pd-close">
      <div className="pd-col">
        <In d={0}>
          <p className="pd-eyebrow">Paisa Wapas · Team Akshar</p>
        </In>
        <In d={140}>
          <p className="pd-quote">We don't lend you money. We return the money that is already yours.</p>
        </In>
        <In d={420}>
          <p className="pd-body">Three journeys, live and tested. AI explains, code checks every rupee, the person approves.</p>
        </In>
        <In d={560} className="pd-links">
          <a href={LIVE_URL}>paisa-wapas.vercel.app</a>
          <a href={REPO_URL}>github.com/Mehulkarotra098/paisa-wapas</a>
        </In>
        <In d={700}>
          <p className="pd-thanks">Thank you.</p>
        </In>
      </div>
      <In d={300} className="pd-col pd-col-side">
        <Qr url={LIVE_URL} label="Try it live|paisa-wapas.vercel.app" size={196} />
      </In>
    </div>
  );
}

export const SLIDES: SlideDef[] = [
  {
    id: 'title',
    title: 'Paisa Wapas',
    tone: 'dark',
    Body: Title,
    notes: "I'm Mehul from Team Akshar. On one street in Mumbai, Sharma tracks old customer dues, and Imran earns across delivery apps. Both have records. The hard part is turning those records into the right next step.",
  },
  {
    id: 'problem',
    title: 'The problem',
    tone: 'light',
    Body: Problem,
    notes: 'Money people can prove is theirs gets stuck at three points on one street: udhaar at the shop, earned wages waiting for a payout, and TDS that only comes back through a filed return. Say the year and scope with each number.',
  },
  {
    id: 'solution',
    title: 'What we built',
    tone: 'dark',
    Body: Solution,
    notes: 'Across all three journeys, AI explains the evidence, the software checks the numbers, and the person approves the action.',
  },
  {
    id: 'bakipay',
    title: 'BakiPay',
    tone: 'light',
    Body: BakiPay,
    notes: "BakiPay shows today's bill and old dues in one checkout, and gives the customer a choice. ₹1,240 is the payment; ₹940 of it clears old dues. Sunita's past cash payment is recorded before the total changes.",
  },
  {
    id: 'aajkikamai',
    title: 'AajKiKamai',
    tone: 'dark',
    Body: AajKiKamai,
    notes: "₹2,340 expected, ₹1,480 confirmed in Bank A. CG says sent; that isn't credited yet. XYZ's window passed, so we check — late isn't failed. ₹600 landed in Bank B — that's his loan account, so it never counts. If Zomato offers it, ₹1,000 tonight; tomorrow's Zomato payout drops to ₹480.",
  },
  {
    id: 'jod',
    title: 'JOD and Raksha',
    tone: 'light',
    Body: Jod,
    notes: "JOD compares his payout statements with tax records so he can check a return before filing it himself. Imran's refund estimate was ₹3,960 he didn't know about. Part of it can become a cover for his Ammi. The insurer here is a test insurer.",
  },
  {
    id: 'trust',
    title: 'How it works',
    tone: 'dark',
    Body: Trust,
    notes: 'The model writes words only. Every amount it mentions is checked against the engine, and a prepared line takes over if it is slow, wrong or offline. No model output can change a number.',
  },
  {
    id: 'model',
    title: 'Business model',
    tone: 'light',
    Body: Model,
    notes: 'Each price is a hypothesis to test in a pilot. Every partner is needed; none is secured.',
  },
  {
    id: 'demo',
    title: 'Live demo and roadmap',
    tone: 'dark',
    Body: Demo,
    notes: 'Invite a judge to scan and pay Sharma’s shop. Bharpai is our next journey for shop insurance. Give real timings from the Result tab only.',
  },
  {
    id: 'close',
    title: 'Close',
    tone: 'dark',
    Body: Close,
    notes: 'This is Paisa Wapas. Say the tagline once, last.',
  },
];
