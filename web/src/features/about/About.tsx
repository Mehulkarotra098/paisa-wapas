import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useFocusHeading } from '../../lib/hooks';
import { AppShell, Icon, Money, type IconName } from '../../components/ui';
import { StatusChip } from '../../components/kit';
import '../../styles/about.css';

/**
 * /about and /why: what Team Akshar built, with proof. Every number on this page comes from the repo:
 * the fixtures and tests (amounts), `npx vitest run` and `npx playwright test --list` (test counts),
 * artifacts/qa-live/concurrency-live.txt (live-link concurrency and latency) and today's git log (timeline).
 */

const REPO = 'https://github.com/Mehulkarotra098/paisa-wapas';
const RELEASE = `${REPO}/releases/tag/v1.0-submission`;

const reduceMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Counts up from 0 the first time the number scrolls into view. Reduced motion shows the final value. */
function CountUp({ to, ms = 900, format = (n: number) => n.toLocaleString('en-IN') }: { to: number; ms?: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [v, setV] = useState(() => (reduceMotion() ? to : 0));
  useEffect(() => {
    const el = ref.current;
    if (!el || reduceMotion() || typeof IntersectionObserver === 'undefined') {
      setV(to);
      return;
    }
    let raf = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        const start = performance.now();
        const tick = (now: number) => {
          const k = Math.max(0, Math.min(1, (now - start) / ms));
          setV(Math.round(to * (1 - Math.pow(1 - k, 3))));
          if (k < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [to, ms]);
  return (
    <span ref={ref} className="ab-num" aria-hidden="true">
      {format(v)}
    </span>
  );
}

function Proof({ n, unit, label, sr, sub }: { n: number; unit?: string; label: string; sr: string; sub?: string }) {
  return (
    <li className="ab-proof">
      <p className="ab-proof-n">
        <CountUp to={n} />
        {unit && (
          <span className="ab-unit" aria-hidden="true">
            {unit}
          </span>
        )}
        <span className="sr-only">{sr}</span>
      </p>
      <p className="ab-proof-l">{label}</p>
      {sub && <p className="ab-proof-s">{sub}</p>}
    </li>
  );
}

function Diff({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
  return (
    <li className="ab-diff">
      <span className="ab-diff-icon" aria-hidden="true">
        <Icon name={icon} size={20} />
      </span>
      <div>
        <h3>{title}</h3>
        <p>{children}</p>
      </div>
    </li>
  );
}

const TIMELINE: { t: string; what: string }[] = [
  { t: '13:16', what: 'Money rules and API for all three products, with tests' },
  { t: '13:34', what: 'Web app: checkout, shop counter, rider, JOD, in English and Hinglish' },
  { t: '14:02', what: 'Browser tests on phone and desktop, screenshot matrix' },
  { t: '14:13', what: 'Full QA audit written up in docs/AUDIT.md' },
  { t: '14:53', what: 'Raksha: the refund can become cover' },
  { t: '14:54', what: 'AI lines with a 3-second timeout; every amount checked by code' },
  { t: '15:16', what: 'Public link on Vercel' },
  { t: '15:33', what: 'Backend moved to Neon Postgres, Singapore' },
  { t: '16:07', what: 'Open repository; every push deploys' },
  { t: '16:15', what: 'Product design: Navy + Gold, live QR, soundbox in three languages' },
  { t: '16:19', what: 'Two-sided cash confirmation and the customer book' },
  { t: '16:20', what: 'Next-morning payout tracking for riders' },
  { t: '16:31', what: 'Ten-slide pitch deck' },
  { t: '17:21', what: 'Stage with real full-height pages, no device mockups' },
  { t: '17:24', what: 'Six-minute demo video' },
];

export function AboutPage() {
  const headRef = useFocusHeading<HTMLHeadingElement>('about');
  const videoRef = useRef<HTMLElement>(null);
  const toVideo = () => {
    videoRef.current?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
    videoRef.current?.querySelector('video')?.focus({ preventScroll: true });
  };
  return (
    <AppShell
      stage
      right={
        <Link to="/" className="topbar-link">
          Try it live
        </Link>
      }
    >
      <div className="ab">
        {/* ---------- hero ---------- */}
        <section className="ab-hero" aria-labelledby="ab-h">
          <div className="ab-wrap">
            <p className="ab-eyebrow">Paytm Build for India · AI Hackathon finale · Track 2</p>
            <h1 id="ab-h" ref={headRef} tabIndex={-1}>
              Built for the Paytm Build for India AI Hackathon finale by Team Akshar.
            </h1>
            <p className="ab-lead">Money that's already yours, back in your hands: a kirana's udhaar, a rider's next-morning payout and a tax refund, each returned on Paytm rails with the person approving every rupee.</p>
            <div className="ab-cta">
              <Link to="/" className="btn btn-primary btn-lg ab-btn-gold">
                Try it live
                <Icon name="arrowRight" size={20} />
              </Link>
              <Link to="/pitchdeck" className="btn btn-lg ab-btn-ghost">
                Pitch deck
              </Link>
              <button type="button" className="btn btn-lg ab-btn-ghost" onClick={toVideo}>
                <Icon name="eye" size={18} />
                Watch the 6-minute demo
              </button>
            </div>
          </div>
        </section>

        {/* ---------- proof ---------- */}
        <section className="ab-section ab-proofs-sec" aria-labelledby="ab-proof-h">
          <div className="ab-wrap">
            <h2 id="ab-proof-h" className="ab-h2">
              The proof, not the promise
            </h2>
            <ul className="ab-proofs" role="list">
              <Proof n={3} label="products live on one link" sr="3 products live" sub="BakiPay · AajKiKamai · JOD" />
              <Proof n={88} label="unit and API tests passing" sr="88 unit and API tests passing" sub="npx vitest run" />
              <Proof n={40} label="browser test scenarios on phone and desktop" sr="40 browser test scenarios on phone and desktop" sub="Playwright, with axe accessibility scans" />
              <Proof n={1} label="receipt from 10 identical payments sent at once" sr="10 identical payments at once produced 1 receipt" sub="tested on the live link" />
              <Proof n={32} label="customers in the shop's book" sr="32 customers in the shop's book" sub="search, filters, statements" />
              <Proof n={3} label="soundbox languages" sr="3 soundbox languages" sub="हिंदी · English · मराठी" />
              <Proof n={110} unit=" ms" label="or less: median time for every read on the live link" sr="110 milliseconds or less median time for every read on the live link" sub="from a laptop in India; the 2-second mock UPI is separate" />
              <Proof n={0} label="rupees moved for real" sr="0 rupees moved for real" sub="Test mode: mock UPI, test records" />
            </ul>
            <p className="ab-stack">
              <Icon name="bank" size={16} /> Live on Vercel (Singapore) with Neon Postgres. Every visitor and every server shares one database.
            </p>
          </div>
        </section>

        {/* ---------- video ---------- */}
        <section className="ab-section ab-video-sec" id="demo-video" aria-labelledby="ab-video-h" ref={videoRef}>
          <div className="ab-wrap">
            <h2 id="ab-video-h" className="ab-h2">
              Six minutes, the whole product, recorded on the live site
            </h2>
            <figure className="ab-video">
              <video controls preload="metadata" playsInline poster="/paisa-wapas-demo-poster.jpg" src="/paisa-wapas-demo.mp4" aria-describedby="ab-video-cap">
                <track kind="captions" src="/paisa-wapas-demo.vtt" srcLang="en" label="English" />
              </video>
              <figcaption id="ab-video-cap">
                Scan to pay, the soundbox, cash confirmed by the shop, Imran's next-morning payouts, the tax draft and Raksha.{' '}
                <a href={RELEASE}>Download the video and the deck PDF</a>.
              </figcaption>
            </figure>
          </div>
        </section>

        {/* ---------- different ---------- */}
        <section className="ab-section" aria-labelledby="ab-diff-h">
          <div className="ab-wrap">
            <h2 id="ab-diff-h" className="ab-h2">
              What makes it different
            </h2>
            <ul className="ab-diffs" role="list">
              <Diff icon="sliders" title="Code computes every rupee">
                Amounts are integer paise. Whole-rupee floors run in BigInt. No model output can change a number.
              </Diff>
              <Diff icon="checkCircle" title="The person approves the exact quote">
                Quotes are versioned. If the balance changes, the old quote goes stale and the person reviews again.
              </Diff>
              <Diff icon="lock" title="Exactly once, even under double taps">
                Every money command carries an idempotency key. Provider events apply once. Receipts are unique per run.
              </Diff>
              <Diff icon="sparkle" title="AI writes words, never numbers">
                Each AI line must only mention amounts the engine computed, or it is thrown away. 3-second timeout, prepared line as fallback.
              </Diff>
              <Diff icon="shield" title="Honest Test mode">
                Mock UPI, test records, a test insurer. The badge says so on every screen. Partnerships are proposed, prices are hypotheses.
              </Diff>
              <Diff icon="refresh" title="Works with the network off">
                The stage laptop runs on local SQLite with no outside calls. The public link runs on Postgres. Same code, same tests.
              </Diff>
            </ul>
          </div>
        </section>

        {/* ---------- products ---------- */}
        <section className="ab-section ab-products-sec" aria-labelledby="ab-prod-h">
          <div className="ab-wrap">
            <h2 id="ab-prod-h" className="ab-h2">
              Three products on one street
            </h2>
            <div className="ab-products">
              <article className="ab-prod" aria-labelledby="ab-bk">
                <header>
                  <span className="ab-prod-icon" aria-hidden="true">
                    <Icon name="store" size={20} />
                  </span>
                  <h3 id="ab-bk">BakiPay</h3>
                  <span className="ab-prod-who">for the kirana counter</span>
                </header>
                <div className="ab-viz ab-viz-split" aria-hidden="true">
                  <span className="ab-seg ab-seg-navy" style={{ flexGrow: 300 }}>
                    ₹300 today
                  </span>
                  <span className="ab-seg ab-seg-gold" style={{ flexGrow: 940 }}>
                    ₹940 old dues
                  </span>
                </div>
                <p className="ab-big">
                  <Money paise={124000} /> <span>in one tap, one receipt on both sides</span>
                </p>
                <ul className="ab-bullets" role="list">
                  <li>"I paid cash" is confirmed by the shop with one shared reference; reminders at 30 min, 2 h, then daily.</li>
                  <li>A 32-customer book with search, filters and statements.</li>
                  <li>Scan the live QR with any phone to pay; the soundbox speaks Hindi, English or Marathi.</li>
                </ul>
              </article>

              <article className="ab-prod" aria-labelledby="ab-ak">
                <header>
                  <span className="ab-prod-icon" aria-hidden="true">
                    <Icon name="bike" size={20} />
                  </span>
                  <h3 id="ab-ak">AajKiKamai</h3>
                  <span className="ab-prod-who">for delivery riders</span>
                </header>
                <dl className="ab-trio">
                  <div>
                    <dt>Expected</dt>
                    <dd>
                      <Money paise={234000} />
                    </dd>
                  </div>
                  <div>
                    <dt>Received</dt>
                    <dd className="ab-gold">
                      <Money paise={148000} />
                    </dd>
                  </div>
                  <div>
                    <dt>Outstanding</dt>
                    <dd>
                      <Money paise={86000} />
                    </dd>
                  </div>
                </dl>
                <div className="ab-chips">
                  <StatusChip tone="ok">Zomato · Credited</StatusChip>
                  <StatusChip tone="info" icon="arrowRight">
                    CG · Sent
                  </StatusChip>
                  <StatusChip tone="warn">XYZ · Check status</StatusChip>
                </div>
                <ul className="ab-bullets" role="list">
                  <li>Each platform's registered bank account is verified on its own row.</li>
                  <li>A same-amount loan credit in Bank B never counts as earnings.</li>
                  <li>Optional ₹1,000 tonight: Zomato's payout becomes ₹480 and ₹1,340 is due tomorrow, deducted once.</li>
                </ul>
              </article>

              <article className="ab-prod" aria-labelledby="ab-jod">
                <header>
                  <span className="ab-prod-icon" aria-hidden="true">
                    <Icon name="doc" size={20} />
                  </span>
                  <h3 id="ab-jod">JOD + Raksha</h3>
                  <span className="ab-prod-who">for gig workers at filing time</span>
                </header>
                <div className="ab-viz ab-flow" aria-hidden="true">
                  <span>Swiggy</span>
                  <span>Zomato</span>
                  <span>Rapido</span>
                  <Icon name="arrowRight" size={16} />
                  <strong>AIS + 26AS</strong>
                </div>
                <p className="ab-big">
                  <Money paise={396000} /> <span>estimated refund, every flagged figure confirmed by the rider</span>
                </p>
                <ul className="ab-bullets" role="list">
                  <li>The ₹12,000 question is asked, not guessed. If a payer's TDS hasn't reached 26AS (Zomato's ₹2,400 in the test case), the draft claims only the matched ₹1,560.</li>
                  <li>A review-ready draft; he files on the official portal himself.</li>
                  <li>Raksha: ₹999 of the refund becomes a ₹10 lakh test cover for his mother; ₹2,961 goes to his bank if the refund is approved.</li>
                </ul>
              </article>
            </div>
          </div>
        </section>

        {/* ---------- architecture ---------- */}
        <section className="ab-section" aria-labelledby="ab-arch-h">
          <div className="ab-wrap">
            <h2 id="ab-arch-h" className="ab-h2">
              How it runs
            </h2>
            <figure className="ab-arch">
              <Architecture />
              {/* phones: the same picture as a vertical flow, so the labels stay readable */}
              <ol className="ab-arch-list" role="list" aria-hidden="true">
                <li className="ab-al-row">
                  <span className="ab-al">Phone · scan, pay, track</span>
                  <span className="ab-al">Laptop · shop counter, stage</span>
                </li>
                <li className="ab-al ab-al-navy">
                  <strong>Vercel</strong>
                  <span>Static app (React + Vite)</span>
                  <span>Node 22 function · Express API · Singapore</span>
                </li>
                <li className="ab-al-row">
                  <span className="ab-al ab-al-gold">Neon Postgres · shared state</span>
                  <span className="ab-al">Mock UPI rail · exactly once</span>
                  <span className="ab-al ab-al-dash">Claude line writer (optional) · words only</span>
                </li>
              </ol>
              <figcaption>
                Phones and laptops load the React app from Vercel's edge. One Node 22 function in Singapore serves the API and talks to Neon Postgres next door. Payments go through a mock UPI rail keyed by our own reference. With a key set, Claude writes one line per decision; without one, a prepared line is shown.
              </figcaption>
            </figure>
          </div>
        </section>

        {/* ---------- timeline ---------- */}
        <section className="ab-section ab-time-sec" aria-labelledby="ab-time-h">
          <div className="ab-wrap">
            <h2 id="ab-time-h" className="ab-h2">
              Built in a day
            </h2>
            <p className="ab-sub">From the repository's commit log, 29 Nov 2026, times in IST.</p>
            <ol className="ab-timeline" role="list">
              {TIMELINE.map((m) => (
                <li key={m.t + m.what}>
                  <time>{m.t}</time>
                  <span>{m.what}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ---------- links ---------- */}
        <section className="ab-section ab-links-sec" aria-labelledby="ab-links-h">
          <div className="ab-wrap">
            <h2 id="ab-links-h" className="ab-h2">
              Everything in one place
            </h2>
            <ul className="ab-links" role="list">
              <li>
                <Link to="/">
                  <Icon name="arrowRight" size={18} />
                  <span>
                    <strong>Live app</strong>
                    <small>paisa-wapas.vercel.app</small>
                  </span>
                </Link>
              </li>
              <li>
                <Link to="/pitchdeck">
                  <Icon name="doc" size={18} />
                  <span>
                    <strong>Pitch deck</strong>
                    <small>ten slides, live</small>
                  </span>
                </Link>
              </li>
              <li>
                <a href="/paisa-wapas-pitch-deck.pdf">
                  <Icon name="doc" size={18} />
                  <span>
                    <strong>Pitch deck PDF</strong>
                    <small>16:9, ten pages</small>
                  </span>
                </a>
              </li>
              <li>
                <a href={REPO}>
                  <Icon name="external" size={18} />
                  <span>
                    <strong>Source code</strong>
                    <small>github.com/Mehulkarotra098/paisa-wapas</small>
                  </span>
                </a>
              </li>
              <li>
                <a href={RELEASE}>
                  <Icon name="external" size={18} />
                  <span>
                    <strong>Submission release</strong>
                    <small>demo video and deck PDF</small>
                  </span>
                </a>
              </li>
            </ul>
            <p className="ab-team">Team Akshar</p>
          </div>
        </section>
      </div>
    </AppShell>
  );
}

/** Inline SVG so it stays sharp on a projector and follows the page's colours. */
function Architecture() {
  return (
    <svg className="ab-arch-svg" viewBox="0 0 960 300" role="img" aria-labelledby="ab-arch-t">
      <title id="ab-arch-t">Phone and laptop connect to Vercel, whose Singapore function uses Neon Postgres, a mock UPI rail and an optional Claude line writer.</title>
      <defs>
        <marker id="ab-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" className="ab-arrow-head" />
        </marker>
      </defs>
      {/* clients */}
      <g>
        <rect x="20" y="60" width="170" height="70" rx="14" className="ab-box" />
        <text x="105" y="92" className="ab-t1" textAnchor="middle">
          Phone
        </text>
        <text x="105" y="114" className="ab-t2" textAnchor="middle">
          scan, pay, track
        </text>
        <rect x="20" y="170" width="170" height="70" rx="14" className="ab-box" />
        <text x="105" y="202" className="ab-t1" textAnchor="middle">
          Laptop / projector
        </text>
        <text x="105" y="224" className="ab-t2" textAnchor="middle">
          shop counter, stage
        </text>
      </g>
      {/* vercel */}
      <g>
        <rect x="290" y="40" width="250" height="220" rx="18" className="ab-box ab-box-navy" />
        <text x="415" y="78" className="ab-t1 ab-on-navy" textAnchor="middle">
          Vercel
        </text>
        <rect x="315" y="98" width="200" height="56" rx="10" className="ab-inner" />
        <text x="415" y="122" className="ab-t1" textAnchor="middle">
          Static app
        </text>
        <text x="415" y="142" className="ab-t2" textAnchor="middle">
          React + Vite
        </text>
        <rect x="315" y="170" width="200" height="66" rx="10" className="ab-inner ab-inner-gold" />
        <text x="415" y="196" className="ab-t1" textAnchor="middle">
          Node 22 function
        </text>
        <text x="415" y="218" className="ab-t2" textAnchor="middle">
          Express API · Singapore
        </text>
      </g>
      {/* backends */}
      <g>
        <rect x="660" y="20" width="280" height="64" rx="14" className="ab-box ab-box-gold" />
        <text x="800" y="48" className="ab-t1" textAnchor="middle">
          Neon Postgres
        </text>
        <text x="800" y="68" className="ab-t2" textAnchor="middle">
          shared state, serialized writes
        </text>
        <rect x="660" y="118" width="280" height="64" rx="14" className="ab-box" />
        <text x="800" y="146" className="ab-t1" textAnchor="middle">
          Mock UPI rail
        </text>
        <text x="800" y="166" className="ab-t2" textAnchor="middle">
          our reference, exactly once
        </text>
        <rect x="660" y="216" width="280" height="64" rx="14" className="ab-box ab-box-dash" />
        <text x="800" y="244" className="ab-t1" textAnchor="middle">
          Claude line writer (optional)
        </text>
        <text x="800" y="264" className="ab-t2" textAnchor="middle">
          words only · prepared fallback
        </text>
      </g>
      {/* links */}
      <path d="M190 95 C240 95 250 126 315 126" className="ab-link" markerEnd="url(#ab-arrow)" />
      <path d="M190 205 C240 205 250 126 315 126" className="ab-link" markerEnd="url(#ab-arrow)" />
      <path d="M190 95 C250 95 250 203 315 203" className="ab-link ab-link-soft" markerEnd="url(#ab-arrow)" />
      <path d="M190 205 C250 205 270 203 315 203" className="ab-link ab-link-soft" markerEnd="url(#ab-arrow)" />
      <path d="M515 190 C590 190 590 52 660 52" className="ab-link ab-link-gold" markerEnd="url(#ab-arrow)" />
      <path d="M515 203 C590 203 600 150 660 150" className="ab-link" markerEnd="url(#ab-arrow)" />
      <path d="M515 216 C590 216 600 248 660 248" className="ab-link ab-link-dash" markerEnd="url(#ab-arrow)" />
    </svg>
  );
}
