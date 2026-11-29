# Paisa Wapas — Team Akshar

Track 2 (AI-Powered Financial Journeys) prototype for the Paytm Build for India AI Hackathon, Mumbai.
Three live fintech journeys on **synthetic data with simulated money**:

1. **BakiPay** — a shop checkout that shows today's bill (Aaj) and old dues (Baki), suggests an amount from the payer's habit, and records one receipt both customer and shop see.
2. **AajKiKamai** — a rider releases part of their verified earnings early (simulated, platform-funded settlement), with any disputed earning held and named separately.
3. **JOD** — reconciles three payout statements with AIS and Form 26AS, asks the rider to confirm every flagged figure, and prepares a review-ready draft the rider files on the official portal.

**Roadmap only:** Bharpai (shop insurance claim preparation, phase 2) and Wapas (payment issue tracking). Neither has live controls.

The build contract is [`PAISA-WAPAS-MASTER-BUILD.md`](PAISA-WAPAS-MASTER-BUILD.md). The UI follows `D:\CLAUDE-UI-PROMPT.md`, with the deliberate differences listed below. The latest acceptance audit is [`docs/AUDIT.md`](docs/AUDIT.md). Pitch and judge Q&A: [`docs/PITCH.md`](docs/PITCH.md).

> **Rollback:** the git tag `audited-v1-green` is the earlier, fully audited build with the original green theme and review-then-confirm checkout. `git checkout audited-v1-green` restores it.

---

## Run it

Requires **Node 22.13 or newer** (uses the built-in `node:sqlite`; tested on Node 22.22.0, Windows 11). No accounts, keys or internet are needed once dependencies are installed.

| Command | What it does |
|---|---|
| `npm ci` | Install the pinned dependency tree (needs internet once). |
| `npm run demo` | Build and start the production app on **http://localhost:4173**. Use this on stage. |
| `npm run dev` | Dev mode: API on :5174 + Vite on **http://localhost:5173** with a same-origin `/api` proxy. |
| `npm run build` / `npm start` | Build web + server into `dist/`, then serve both from one Node process. |
| `npm run seed:reset` | Delete only the scoped demo DB (`data/*.demo.db`). Scenes are reseeded from the stage or console. |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint. |
| `npm test` | Unit + API integration tests (Vitest, in-memory DB, no network). |
| `npm run test:e2e` | Playwright browser tests at 390 px (phone) and 1440 px (desktop), incl. axe accessibility scans, 4 tests at a time (`PW_WORKERS` to change). Starts its own server on :4174 with `data/e2e.demo.db`. |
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

**AI:** no AI key is used or read. Suggestion and explanation lines are reviewed EN / Hinglish templates that code picks and fills with amounts computed by the server, labelled as templates on screen. A live model adapter is **not** implemented in this build.

---

## The stage (projector view)

Open **http://localhost:4173/stage** (`/` redirects there) at 100% zoom and press **Start the demo**. That starts a presenter session and seeds all five scene runs.

- **Theme:** navy for structure, orange for actions, gold for money and success. No green.
- **Top bar:** "Paisa Wapas · Team Akshar · Track 2", a **real timer** (Start timer → it stops by itself when the server records the scene's endpoint; the plan target is shown beside it, e.g. "target 0:22"), and the EN / Hinglish switch.
- **Wallet bar:** "Imran's demo wallet" and "Sharma's shop · Collected today", both updating live.
- **Tabs:** BakiPay · AajKiKamai · JOD · Result. The active tab is underlined in orange, and a completed module gets a gold tick. A **Normal / Exception** toggle and **Reset scene** sit beside the tabs.
- **Frames:** the customer and rider screens run inside a 390 px phone frame (iframes of the real customer and rider routes). BakiPay shows the merchant panel beside the phone. JOD uses a wider frame for its match table. AajKiKamai and JOD show a short scene card (input · data · action · result).
- **Result tab:** measured prototype and manual times per module, the outcome (₹ collected / released / estimated), and a navy band. Until all three are measured, the band shows "22 seconds + 8 seconds + 4 minutes." labelled **"Targets from the plan, not measurements"**.

The **/demo console** stays for setup: readiness check, Rehearsal / Live label, manual stopwatches, test controls, results table (`/demo/results`), roadmap (`/demo/roadmap`) and keys 1–6.

### Click paths

| Scene | Click path (stage) | Endpoint the timer stops at |
|---|---|---|
| BakiPay normal (Ramesh) | Start timer → **Simulate scan** → "Pay ₹1,240" (the line under it shows ₹300 today + ₹940 old dues → Sharma General Store) | Ramesh's confirmed receipt ("₹1,240 received", Baki ₹0, Soundbox line) |
| BakiPay exception (Sunita) | Exception · Sunita → Simulate scan → **This is wrong** → **Tuesday, cash** (₹500 held card) → merchant panel **Yes, ₹500 received** (Baki ₹1,150 → ₹650, struck through) → **Pay ₹500** (₹180 today + ₹320 old) | Sunita's confirmed receipt (Baki ₹330; shop ₹1,740 collected) |
| AajKiKamai normal | **Release ₹2,106** (₹234 stays till Tuesday · ₹0 fee · not a loan) → **Pay mechanic ₹1,500** (wallet ₹2,226 → ₹726) | Confirmed release receipt |
| AajKiKamai exception (#4821) | Hold card "1 delivery held: Swiggy order #4821 · ₹45" → **See why** → optional demo dispute (consent) → **Release ₹2,065** | Confirmed release receipt |
| JOD normal | **Use sample records** → **Separate income** (gross ₹7,32,000, refund stays ₹3,960) → **Review & file — ₹99** → tick each flag → **Approve draft** → guided handoff (official link) → **Submit & e-verify (demo)** | Draft generated |
| JOD exception (Zomato) | Use sample records → "₹2,400 unmatched · Zomato" hold card → Separate income → Review & file → tick rows, the ₹12,000 choice and the ₹2,400 acknowledgement → Approve draft | Draft generated |

**Manual baseline:** in the /demo console, press **Manual stopwatch** on the same scene, do the task the manual way (paper khata, etc.) with the same sample data, and press **Endpoint reached** at the same stopping point. The Result tab shows "Baseline pending" until a manual run exists, and only compares when both runs are complete.

**Reset:** *Reset scene* gives that scene a new run ID (old links stop working). *Reset all scenes* is in the console. Only the presenter session that created a run can reset it.

**Test controls** (console, under each scene): Anil ₹2,000 (no approval) and Kavita ₹2,001 (needs merchant approval); "Shop adds ₹50" (stale quote); next mock provider outcome (pending, decline, timeout); "Platform reverses #4821" (reversal after release); "Deductor's corrected 26AS row arrives" (changed source record).

### If something breaks on stage

- Page looks stale: reload once. State is on the server, so receipts and drafts persist.
- Server stopped: run `npm start` again. The same DB and runs come back.
- Still broken: say so, present from the pitch PDF, and walk the screens from `docs/screens/` (captured from real runs of this build). Offer to re-run live afterwards. Never edit outcomes or clocks in front of judges.

---

## Fixture numbers (all synthetic)

| Journey | Normal | Exception |
|---|---|---|
| BakiPay | Ramesh (pays in full): ₹300 today + ₹940 old (12 Oct atta ₹450, 18 Oct dal ₹320, 24 Oct tel ₹170) = ₹1,240 → Baki ₹0 | Sunita (pays in parts): old ₹1,150 (12 Nov atta ₹450, 15 Nov dal ₹320, 18 Nov tel ₹380), claims ₹500 cash on Tuesday → shop confirms → ₹650 → pays ₹500 = ₹180 today + ₹320 old → ₹330 left |
| Merchant after both | Collected today ₹1,740 · Old dues recovered ₹1,260 · Today's purchases paid ₹480 · cash correction ₹500 listed separately | |
| Pending list (5 rows, smallest baki first) | Ramesh ₹940 *Pays in full* · Sunita ₹1,150 *Pays in parts* · Kavita ₹1,600 *Pays in parts* · Anil ₹1,800 *Pays in full* · Amit ₹2,100 *Stop credit* | |
| AajKiKamai | Swiggy ₹1,480 (38) + Rapido ₹860 (22) = ₹2,340 verified → max ₹2,106, ₹234 stays, wallet ₹120 → ₹2,226 → pay mechanic ₹1,500 → ₹726. A ₹1,500 release instead leaves ₹606 available and ₹840 still to come. | Order #4821 ₹45 reversed → ₹2,295 verified → ₹2,065 (whole-rupee floor of ₹2,065.50), ₹230 stays, ₹45 held and named, wallet → ₹2,185 |
| JOD (FY 2025–26 / AY 2026–27) | Statements ₹7,20,000 (Swiggy TDS ₹360 · 194-O 0.1%, Zomato ₹2,400 · 194C 1%, Rapido ₹1,200 · 194C 1%), TDS ₹3,960. AIS Rapido ₹1,32,000 → ₹12,000 to confirm. *Separate income* → ₹7,32,000; 6% = ₹43,920; *Already in the total* → ₹7,20,000; 6% = ₹43,200. Tax ₹0 either way, estimate ₹3,960. *Need to verify* → no approval. | 26AS has no Zomato row → ₹1,560 matched, ₹2,400 held for the deductor; rider acknowledges; estimate ₹1,560; follow-up task, no revised return |

Merchant approval applies **strictly above ₹2,000**. Suggested amounts are code rules: a full payer is offered the full balance, a part payer ₹500, today's bill only while a cash claim is held or when credit is stopped.

---

## Where this build differs from CLAUDE-UI-PROMPT.md (deliberately)

The prompt's look, flows and amounts are built as written. Seven lines were built in an honest form, because they would mislead judges or contradict the master build file and our own audit brief. Each is a one-line copy change if the team decides otherwise.

| Prompt says | This build | Why |
|---|---|---|
| BakiPay timer "stops at 0:22"; AajKiKamai 8-second count-up "lands ~0:08" | A **real** timer from Start to the server's endpoint, with the plan target shown beside it. The money count-up is 600 ms (calm, off with reduced motion). | A timer rigged to a target can't be called "timed live". |
| Result card "22 seconds + 8 seconds + 4 minutes" and fixed manual figures | Measured medians and run counts; the 22 s + 8 s + 4 min line appears labelled **"Targets from the plan, not measurements"** until real times exist; manual shows "Baseline pending" | Only measured numbers are presented as results. |
| "Filed on the official portal" | "Demo submission and demo e-verification recorded. Real filing happens on incometax.gov.in." | Nothing is filed by a demo. |
| "Arrives in 20–45 days (avg 35 days)" | No refund dates; the department decides and pays to a pre-validated bank account | Master file §3 removes refund promises. |
| "₹1,560 now + ₹2,400 queued = ₹3,960" | **₹1,560** estimate + "₹2,400 awaiting the deductor's confirmation (not included)" | No refund is implied for an unverified credit. |
| Manual lines with "loan at 12–45%", "~₹900 lost work", "₹999 CA", "4–5 hours" | Fixture facts only (e.g. "wait 6 days for Tuesday's scheduled payout"); manual timing "pending" | These figures are unsourced (master §4.2, §16). |
| "Dispute filed with GPS/drop proof" | "Dispute ref #4821 filed (demo evidence references)", after explicit consent; no location | Privacy and honesty. |

Smaller wording and accessibility choices:

- **"Collected today"** instead of "Recovered today" (₹1,740 includes today's purchases; the ₹500 cash correction is not a collection).
- **"₹234 stays till Tuesday"** instead of "held": the amber **Held** label is reserved for disputed holds (#4821, Sunita's ₹500, Zomato's ₹2,400).
- The mock scan screen says **"Scan to pay"** with a demo QR, without the Paytm brand (no integration or partnership exists).
- The prompt's canned **Hinglish AI lines** appear when the language switch is on Hinglish; English shows the same meaning ("Ramesh ji, you always clear in full. Pay ₹1,240 together?").
- The demo **code is generated per submission** (not a fixed 123456) and labelled "simulation only, not an OTP". The one "Submit & e-verify (demo)" tap records two distinct statuses.
- **PAN–Aadhaar linked / Bank pre-validated** ticks are labelled "sample profile"; the PAN shows as `XXXXX•••X (sample)`.
- **Contrast:** orange buttons use navy text, and text in orange, gold or amber uses darker steps of the same hues, so every text pairing meets WCAG AA. Bright orange and gold stay for fills, ticks, bars and borders.
- "Review & file — ₹99" carries the subtext "₹99 is a pricing hypothesis; nothing is charged in this demo."

The fifth customer **Amit** (₹2,100, *Stop credit*) exists for the merchant's pending list, and payer-type pills (gold *Pays in full*, amber *Pays in parts*, red *Stop credit*) come from the fixture.

---

## Deliberate differences from the final plan PDF

The master build file (§3) corrects the PDF. These are intentional:

| PDF wording | This build | Why |
|---|---|---|
| "Recovered today ₹0 → ₹1,240 → ₹1,740" | **Collected today** ₹1,740, plus separate *Old dues recovered* ₹1,260 and *Today's purchases paid* ₹480 | ₹1,740 includes today's purchases; the cash correction is not a collection. |
| "One tap" checkout | One tap on a button naming the exact amount, with the split (today + old dues → shop) shown right under it; custom amounts get a full review screen | Consent to the exact amount and split. |
| "₹1,560 now + ₹2,400 queued = ₹3,960" | **₹1,560 matched** and **₹2,400 awaiting deductor confirmation**; estimate ₹1,560 | No refund is promised for an unverified credit, and no revised draft is created automatically. |
| Refund "arrives in 20–45 days" | No refund dates anywhere | The department decides timing. The UI points to the official portal for status. |
| "Approve + mock OTP" | Approval of the exact draft version, then **Submit & e-verify (demo)** with a generated demo code labelled "not an OTP" | No real OTP or identity is collected. Submission and verification are separate records. |
| "Wallet" | **Demo wallet / demo balance** | No real stored value. |
| Timer "shows 22 s / ~8 s / ~4 min" | Real elapsed time from Start to the system endpoint; plan figures shown only as **targets** | No sleeps are tuned to hit a target. |
| Dispute "filed with GPS and drop proof" | Synthetic evidence references, after explicit consent; no location collected | Privacy and honesty. |

---

## How it is built

- **Web:** React 18 + TypeScript + Vite + React Router (`web/src`). Inter is bundled locally. The stage is `web/src/features/demo/Stage.tsx`; pages shown inside its frames switch to a compact in-app bar and follow the stage's language switch. Native `<dialog>` sheets give focus trapping, Escape and focus return. EN / Hinglish strings live in `web/src/locales`; the Hinglish table is type-checked against English so no key is missing. **A native speaker should still review the Hinglish before stage use.**
- **Server:** Express on Node 22 (`server/`), one process serving the API and the built UI. SQLite (`node:sqlite`) in WAL mode.
- **Money rules** (`server/domain`): integer paise only; whole-rupee 90% floor via BigInt; allocation today-first then oldest dues; payer types and suggestion rules; versioned quotes; the merchant threshold; reversals; the demo-wallet payment (mechanic); JOD reconciliation, live preview and draft rules (`JOD-FIXTURE-RULES FY2025-26 r1`).
- **Safety rails:** an idempotency key on every money command, unique within its run (same key + different payload → 409); provider events applied exactly once (unique table); unique receipts per run; reservations count against the AajKiKamai cap; the demo wallet never goes below zero; a cookie session with per-run persona grants; a custom-header + Origin check on writes; presenter-only, owner-only reset; audit events for every state change.
- **Mock integrations** (`server/adapters`): `MockRail` stands in for UPI collect and payouts (success, pending, decline, timeout-then-success, all keyed by our own reference so status is safe to re-query). `explain` provides the deterministic explanation adapter.
- **Not built:** live UPI, wallets, lending, real tax submission, platform connections, real OTPs, live AI.

Every partnership (Paytm, platforms, banks, an e-Return Intermediary, insurers) is **proposed, not secured**. ₹149 / ₹2 / ₹99 are pricing hypotheses. Platform names appear only as labels on synthetic fixtures.
