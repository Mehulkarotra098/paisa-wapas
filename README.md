# Paisa Wapas — Team Akshar

Track 2 (AI-Powered Financial Journeys) prototype for the Paytm Build for India AI Hackathon, Mumbai.
Three live fintech journeys on **synthetic data with simulated money**:

1. **BakiPay** — a shop checkout that shows today's bill and old dues (udhaar), lets the customer choose, and records one receipt both sides see.
2. **AajKiKamai** — a rider releases part of their verified earnings early (simulated, platform-funded settlement), with holds shown separately.
3. **JOD** — reconciles three payout statements with AIS / Form 26AS, asks the rider to confirm differences, and prepares a review-ready draft the rider files on the official portal.

**Roadmap only:** Bharpai (shop insurance claim preparation, phase 2) and Wapas (payment issue tracking). Neither has live controls.

The build contract is [`PAISA-WAPAS-MASTER-BUILD.md`](PAISA-WAPAS-MASTER-BUILD.md). The latest acceptance audit is [`docs/AUDIT.md`](docs/AUDIT.md).

---

## Run it

Requires **Node 22.13 or newer** (uses the built-in `node:sqlite`; tested on Node 22.22.0, Windows 11). No accounts, keys or internet are needed once dependencies are installed.

| Command | What it does |
|---|---|
| `npm ci` | Install the pinned dependency tree (needs internet once). |
| `npm run demo` | Build and start the production app on **http://localhost:4173** — use this on stage. |
| `npm run dev` | Dev mode: API on :5174 + Vite on **http://localhost:5173** with a same-origin `/api` proxy. |
| `npm run build` / `npm start` | Build web + server into `dist/`, then serve both from one Node process. |
| `npm run seed:reset` | Delete only the scoped demo DB (`data/*.demo.db`). Scenes are reseeded from the console. |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint. |
| `npm test` | Unit + API integration tests (Vitest, in-memory DB, no network). |
| `npm run test:e2e` | Playwright browser tests at 390 px (phone) and 1440 px (desktop), incl. axe accessibility scans. Starts its own server on :4174 with `data/e2e.demo.db`. |
| `npm run screens` | Screenshot matrix (360, 390, 768, 1440×900, 1440×626, 200% zoom) into `docs/screens/matrix/` plus an overflow report. Run `npm run build` first. |

Browser tests use the Chromium already installed under `%LOCALAPPDATA%\ms-playwright`. To use another binary, set `PW_CHROMIUM=<path to chrome>`. Without any, run `npx playwright install chromium` once while online.

### Optional environment variables

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `4173` | Server port. |
| `HOST` | `127.0.0.1` | Bind address. Use `0.0.0.0` to let a phone on the same Wi-Fi open the checkout. |
| `PW_DB_PATH` | `data/paisa-wapas.demo.db` | SQLite file for the demo. |
| `PW_PROVIDER_LATENCY_MS` | `700` | Fixed delay of the mock UPI / payout rail, so the "processing" state is visible. It is not tuned to hit any target time. |
| `PW_QUOTE_TTL_MS` | `600000` | Quote and merchant-approval validity (10 minutes). |

**AI:** no AI key is used or read. Explanations come from reviewed EN / Hinglish templates that the server fills with amounts computed in code, labelled "Explanation: reviewed template" on screen. A live model adapter is **not** implemented in this build.

---

## Stage runbook

1. `npm run demo`, then open **http://localhost:4173/demo** at 100% zoom.
2. **Start presenter session** → **Start the demo**. The readiness check should be all green (local DB, 14 fixture checks, mock rails, templates, no external calls).
3. Pick **Rehearsal** or **Live** as the timing label. Optionally tick **Present mode** for larger text.
4. For each scene, press **Start timer**, then open it. Keys **1–6** open the six scenes from the console.

| Key | Scene | Click path | Endpoint the timer stops at |
|---|---|---|---|
| 1 | BakiPay normal | Customer + merchant (or Simulate scan) → *Pay today + old dues* → Review payment → Confirm ₹1,240 | Ramesh's confirmed receipt |
| 2 | BakiPay exception | Sunita's checkout → *I already paid some of this in cash* → Use demo example → Send → merchant *Confirm ₹500 cash received* → Sunita *Pay another amount* 500 → Confirm | Sunita's confirmed receipt |
| 3 | AajKiKamai normal | Open rider view → Review release (maximum pre-filled) → Confirm ₹2,106 | Confirmed release receipt |
| 4 | AajKiKamai exception | Open rider view (₹45 under review shown) → See why → Review release → Confirm ₹2,065 | Confirmed release receipt |
| 5 | JOD normal | Use sample records → tick rows → *Separate incentive* → Prepare draft → Approve → official link / Simulate submission → Fill demo code → Simulate e-verification | Draft generated |
| 6 | JOD exception | Use sample records → tick rows → *Separate incentive* → tick the ₹2,400 follow-up → Prepare draft | Draft generated |

5. **Manual baseline:** press **Manual stopwatch** on the same scene, do the same task the manual way (paper khata, etc.) with the same sample data, and press **Endpoint reached** at the same stopping point. The results card shows "Baseline pending" until a manual run exists, and computes a change only when both runs are complete.
6. **Results card** (`/demo/results`) shows medians, run counts, labels and the receipts produced. **Copy run summary** copies synthetic data only.
7. **Reset:** *Reset scene* gives that scene a new run ID (old links stop working). *Reset all scenes* resets everything. Only the presenter session that created a run can reset it.

**Test controls** (under each scene): Anil ₹2,000 (no approval) and Kavita ₹2,001 (needs merchant approval); "Shop adds ₹50" (stale quote); next mock provider outcome (pending, decline, timeout); "Platform reverses #4821" (reversal after release); "Deductor's corrected 26AS row arrives" (changed source record).

### If something breaks on stage

- Page looks stale: reload once. State is on the server, so receipts and drafts persist.
- Server stopped: run `npm start` again. The same DB and runs come back.
- Still broken: say so, present from the pitch PDF, and walk the screens from `docs/screens/` (captured from real runs of this build). Offer to re-run live afterwards. Never edit outcomes or clocks in front of judges.

---

## Fixture numbers (all synthetic)

| Journey | Normal | Exception |
|---|---|---|
| BakiPay | Ramesh: ₹300 today + ₹940 old (atta ₹450, dal ₹320, tel ₹170) = ₹1,240 → old dues ₹0 | Sunita: old ₹1,150, claims ₹500 cash → merchant confirms → ₹650 → pays ₹500 = ₹180 today + ₹320 old → ₹330 left |
| Merchant after both | Collected today ₹1,740 · Old dues recovered ₹1,260 · Today's purchases paid ₹480 · cash correction ₹500 listed separately | |
| AajKiKamai | Swiggy ₹1,480 (38) + Rapido ₹860 (22) = ₹2,340 verified → max ₹2,106, ₹234 stays, demo balance ₹120 → ₹2,226. A ₹1,500 release leaves ₹606 available and ₹840 still to come. | Order #4821 ₹45 reversed → ₹2,295 verified → ₹2,065 (whole-rupee floor of ₹2,065.50), ₹230 stays, ₹45 under review, balance → ₹2,185 |
| JOD (FY 2025–26 / AY 2026–27) | Statements ₹7,20,000, TDS ₹3,960. AIS Rapido ₹1,32,000 → ₹12,000 incentive. *Separate* → ₹7,32,000; 6% = ₹43,920; illustrative tax ₹0; estimate ₹3,960. *Already included* → ₹7,20,000. *Need to verify* → no draft. | 26AS has no Zomato row → ₹1,560 matched, ₹2,400 awaiting deductor; rider acknowledges; estimate ₹1,560; follow-up task, no revised return |

Threshold: merchant approval applies **strictly above ₹2,000**.

---

## Deliberate differences from the final plan PDF

The master build file (§3) corrects the PDF. These are intentional and should not be read as failures:

| PDF wording | This build | Why |
|---|---|---|
| "Recovered today ₹0 → ₹1,240 → ₹1,740" | **Collected today** ₹1,740, plus separate *Old dues recovered* ₹1,260 and *Today's purchases paid* ₹480 | ₹1,740 includes today's purchases; the cash correction is not a collection. |
| "One tap" checkout | Choose → **Review** → **Confirm** (one explicit confirmation after review) | Consent to the exact amount and split. |
| "₹1,560 now + ₹2,400 queued = ₹3,960" | **₹1,560 matched** and **₹2,400 awaiting deductor confirmation**; estimate ₹1,560 | No refund is promised for an unverified credit, and no revised draft is created automatically. |
| Refund "arrives in 20–45 days" | No refund dates anywhere | The department decides timing. The UI points to the official portal for status. |
| "Approve + mock OTP" | **Simulate e-verification** with a locally generated demo code labelled "not an OTP" | No real OTP or identity is collected. The demo code still has to match, so verification can't be skipped. |
| "Wallet" | **Demo balance** | No real stored value. |
| Timer "shows 22 s / ~8 s / ~4 min" | Real elapsed time from Start to the system endpoint; plan figures shown only as **targets** | No sleeps are tuned to hit a target. JOD's ~4 min is a target until timed. |
| Dispute "filed with GPS and drop proof" | Synthetic evidence references, after explicit consent; no location collected | Privacy and honesty. |

---

## How it is built

- **Web:** React 18 + TypeScript + Vite + React Router (`web/src`). Inter is bundled locally. Native `<dialog>` sheets give focus trapping, Escape and focus return. EN / Hinglish strings live in `web/src/locales`. The Hinglish table is type-checked against English so no key is missing. **A native speaker should still review the Hinglish before stage use.**
- **Server:** Express on Node 22 (`server/`), one process serving the API and the built UI. SQLite (`node:sqlite`) in WAL mode.
- **Money rules** (`server/domain`): integer paise only; whole-rupee 90% floor via BigInt; allocation today-first then oldest dues; versioned quotes; the merchant threshold; reversals; JOD reconciliation and draft rules (`JOD-FIXTURE-RULES FY2025-26 r1`).
- **Safety rails:** an idempotency key on every money command, unique within its run (same key + different payload → 409); provider events applied exactly once (unique table); unique receipts per run; reservations count against the AajKiKamai cap; a cookie session with per-run persona grants; a custom-header + Origin check on writes; presenter-only, owner-only reset; audit events for every state change.
- **Mock integrations** (`server/adapters`): `MockRail` stands in for UPI collect and payouts (success, pending, decline, timeout-then-success, all keyed by our own reference so status is safe to re-query). `explain` provides the deterministic explanation adapter.
- **Not built:** live UPI, wallets, lending, real tax submission, platform connections, real OTPs, live AI.

Every partnership (Paytm, platforms, banks, an e-Return Intermediary, insurers) is **proposed, not secured**. ₹149 / ₹2 / ₹99 are pricing hypotheses. Platform names appear only as labels on synthetic fixtures.
