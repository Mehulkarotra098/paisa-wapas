# Paisa Wapas

**Money that's already yours, back in your hands.** Three fintech journeys on one Mumbai street: a kirana checkout that clears udhaar fairly, a delivery rider's next-morning payouts tracked to the right bank account, and a tax refund checked line by line before filing.

Team Akshar · Paytm Build for India AI Hackathon, Mumbai · Track 2 (AI-Powered Financial Journeys)

| | |
|---|---|
| **Live app** | **https://paisa-wapas.vercel.app** |
| **Pitch deck** | https://paisa-wapas.vercel.app/pitchdeck (10 animated slides · arrow keys, F for full screen, N for notes) · [PDF](https://paisa-wapas.vercel.app/paisa-wapas-pitch-deck.pdf) |
| **Demo video (6 min)** | [Watch on the site](https://paisa-wapas.vercel.app/paisa-wapas-demo.mp4) · [download from the release](https://github.com/Mehulkarotra098/paisa-wapas/releases/tag/v1.0-submission) |
| **Source** | https://github.com/Mehulkarotra098/paisa-wapas |

> **Test mode.** Every payment, payout, bank record and tax record here is a test record. No real money moves, nothing is filed with the tax department, and no partner is connected yet.

![Paisa Wapas landing page](docs/readme/landing.png)

## What it does

### BakiPay · the kirana checkout

![BakiPay](docs/readme/slide-bakipay.png)

- **One checkout for today's bill and old dues.** Ramesh pays ₹1,240 (₹300 today + ₹940 old udhaar) in one tap, or today's ₹300 only. Sharma's shop and Ramesh see the same receipt.
- **Scan to pay from any phone.** The live QR holds the full checkout link. A phone with no account opens a plain "Who's paying?" step, pays, and the shop counter updates.
- **Two-sided cash confirmation.** The customer taps "I paid cash", enters the amount and the handover time (server time by default). The screen shows "Cash reported · Awaiting merchant confirmation" with a shared reference (e.g. `PW-CASH-001`). The shop confirms the exact amount or disputes it with a reason, and the confirmed receipt reuses the same reference. Handover, submission and decision times are stored separately and shown in IST on both sides. "Due now" changes only on confirmation; cash awaiting confirmation is shown separately.
- **Reminders that can't double-send.** While a report is pending, the shop is reminded at 30 minutes, 2 hours, then daily. Reminders are stored with the report and written once, even after a refresh or a server restart.
- **Cashier support.** An authorised cashier can record cash or confirm a customer's existing report for the same handover, but can't confirm their own entry.
- **Customer book.** 32 customers with server-side search, filters (owes · paid up · udhaar stopped · cash awaiting confirmation), sorting, totals and a per-customer statement to share.
- **Sunita's cash claim.** Old dues ₹1,150 → ₹650 after the shop confirms her ₹500 cash → ₹330 after she pays ₹500 (₹180 today, ₹320 old). Payments above ₹2,000 wait for the shop to approve the exact quote.
- **Talking soundbox** in Hindi, English and Marathi, with captions always on screen.

### AajKiKamai · next-morning payouts for riders

![AajKiKamai](docs/readme/slide-aajkikamai.png)

- At 12:05 pm Imran sees **₹2,340 expected, ₹1,480 confirmed received, ₹860 outstanding** across three platforms: Zomato ₹1,480 *Credited*, CG ₹600 *Sent, awaiting credit confirmation*, XYZ ₹260 *Expected window passed — check payout status*.
- Each platform's registered bank account is verified separately. A missing account or a pending bank change shows "Payout account unconfirmed" and points to that platform's payout settings.
- A credit counts only when payout reference, verified account and amount all match. A ₹600 loan credit in Bank B is never counted, even though it matches CG's amount.
- "Sent" is not "Credited", and a passed window prompts a status check, not a failure.
- Optional "Need money tonight?": a confirmed ₹1,000 early release from Zomato makes tomorrow's Zomato payout ₹480 and the total due ₹1,340, applied exactly once.

### JOD + Raksha · the tax refund

![JOD and Raksha](docs/readme/slide-jod-raksha.png)

- Three platform statements are matched against AIS and Form 26AS line by line. Imran confirms every flagged figure (e.g. Rapido's AIS shows ₹1,32,000 — is ₹12,000 separate?). If Zomato's ₹2,400 TDS isn't in 26AS yet, the draft claims only the matched ₹1,560.
- A review-ready draft, a practice submission and practice e-verification, then a hand-off to the official portal where he files himself.
- **Raksha:** of a ₹3,960 estimated refund, ₹999 can become a ₹10 lakh accident cover for his mother, with ₹2,961 to his bank if the refund is approved. Test insurer, not a real policy; prices are hypotheses.

## How it works

![How it works](docs/readme/slide-how-it-works.png)

- **Code computes every rupee** (integer paise, on the server). **AI writes words only:** five short explanation lines, each checked against the engine's numbers, with a 3-second timeout and a prepared fallback. With no API key (as on the public link) the prepared lines run and are labelled "Suggestion · Prepared from your records", never "AI".
- **The person approves** an exact, versioned quote. A quote goes stale if the balance changes.
- **Exactly once:** an idempotency key on every money command, provider events applied once, unique receipts. On the live link, 10 identical payment requests sent at once produced 1 payment and 1 receipt.
- **Stack:** React 18 + TypeScript + Vite; Express on Node 22 as one Vercel Function in Singapore (sin1); **Neon Postgres** (Singapore) for the live link, so every visitor and server instance shares state; **SQLite** for a fully offline stage laptop. Both sit behind the same async storage interface.
- **Tested:** 88 unit + API tests; 78 Playwright browser checks on phone and desktop, with axe accessibility scans; the API suite also runs against Postgres.

## Run it locally

```bash
npm ci
npm run demo        # builds and serves http://localhost:4173 on local SQLite, no network needed
npm test            # unit + API tests
npm run test:e2e    # browser tests (phone + desktop)
```

Every push to `master` deploys to production through Vercel's Git integration.

## Honesty

- **Test mode only.** Synthetic customers, ledgers, payouts, bank lines and tax records. Mock UPI and payout rails. Practice submission, not real filing. Test insurer, not a real policy.
- **Partnerships are proposed, not secured** (Paytm, platforms, banks, an e-Return Intermediary, insurers). Prices such as BakiPay Plus ₹149/month and Raksha's ₹999 / ₹499 are hypotheses. Platform names appear only as labels on synthetic records.
- Problem statistics come only from the sources cited in the pitch deck.

**Team Akshar** · Roadmap: Bharpai (shop insurance claim preparation) and Wapas (payment issue tracking), designed but not built.

---

## Full build notes

The sections below are the detailed runbook and audit trail.

The single source of truth is the newer master file `D:\PAISA-WAPAS-MASTER-BUILD (1).md` (29 Nov, 14:44). The repo copy [`PAISA-WAPAS-MASTER-BUILD.md`](PAISA-WAPAS-MASTER-BUILD.md) is the earlier research-checked file whose corrections still apply. The latest acceptance audit is [`docs/AUDIT.md`](docs/AUDIT.md).

> **Rollback:** the git tag `audited-v1-green` is the earlier, fully audited build with the original green theme and review-then-confirm checkout. `git checkout audited-v1-green` restores it.

---

## Run it

Requires **Node 22.13 or newer** (uses the built-in `node:sqlite`; tested on Node 22.22.0, Windows 11). No accounts, keys or internet are needed once dependencies are installed. The live AI lines are optional and off by default (see below).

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
| `npm run screens` | Screenshot matrix (360, 390, 768, 1440×900, 1440×626, 200% zoom; port from `PW_SCREENS_PORT`, default 4175) into `docs/screens/matrix/` plus an overflow report. Run `npm run build` first. `node scripts/palette-screens.mjs` checks colour contrast for the Navy + Gold theme (port `PW_PALETTE_PORT`, default 4185). |

Browser tests use the Chromium already installed under `%LOCALAPPDATA%\ms-playwright`. To use another binary, set `PW_CHROMIUM=<path to chrome>`. Without any, run `npx playwright install chromium` once while online.

### Optional environment variables

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `4173` | Server port. |
| `HOST` | `127.0.0.1` | Bind address. Use `0.0.0.0` to let a phone on the same Wi-Fi open the checkout. |
| `PW_DB_PATH` | `data/paisa-wapas.demo.db` | SQLite file for the demo. |
| `DATABASE_URL` | *(unset)* | Only read by the Vercel entry (`server/vercel-entry.ts`): Postgres connection string. Set automatically by the Neon integration. The laptop server ignores it. |
| `PW_PROVIDER_LATENCY_MS` | `2000` | Fixed delay of the mock UPI / payout rail: the master file's "mocked 2-second success". It is a fixed latency, not tuned to hit any target time. Tests use 0 or 300. |
| `PW_QUOTE_TTL_MS` | `600000` | Quote and merchant-approval validity (10 minutes). |
| `PW_AI` | *(unset)* | Set to `live` to let the server ask a model for the AI lines. Unset means canned lines only, with no network call. |
| `PW_AI_MODEL` | `claude-opus-5-5` | Model for the live AI lines. |

### The public link (Vercel + Neon)

**https://paisa-wapas.vercel.app** — anyone can open it. Source: **https://github.com/Mehulkarotra098/paisa-wapas** (every push to `master` deploys to production through Vercel's Git integration; other branches get preview links). Same app, same synthetic data and mock rails; nothing real moves.

- **Hosting:** Vercel team `uscale1`, project `paisa-wapas`. One Node 22 function in **Singapore (sin1)** serves `/api`; the built UI is static.
- **Database:** **Neon Postgres** (`paisa-wapas-db`, AWS ap-southeast-1, Singapore), connected through the Vercel Marketplace, which sets `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED`. Every visitor and every server instance shares it, so a scene started on one request is there on the next. Tables are created on first use under a lock; `npm run db:migrate` does the same by hand and prints the tables.
- **Live updates:** serverless functions cannot hold a stream open, so on the public link the pages poll every 3 seconds instead of using server-sent events.
- **Deploy:** `node scripts/vercel-output.mjs` (builds the UI and bundles `server/vercel-entry.ts` into `.vercel/output`), then `vercel deploy --prebuilt --prod --scope uscale1`. Smoke test: `bash scripts/hosted-smoke.sh https://paisa-wapas.vercel.app direct` (presenter → stage → Ramesh ₹1,240 → receipt `PW-BK-001` → same key replays → merchant sees one receipt).
- **Tests on Postgres:** `PW_TEST_DATABASE_URL=<a test database, never the live one> npm run test:pg` runs the whole API suite against Postgres (a separate `pw_test` database exists on the Neon project for this).
- **Live AI on the public link:** add `ANTHROPIC_API_KEY` and `PW_AI=live` to the Vercel project's environment variables and redeploy. Without them it shows the canned lines (that is what runs now).
- **Stage laptop:** keep using `npm run demo`. It stays on local SQLite with no network, which is what the network-off rehearsal needs.

### AI lines (master §10)

The AI writes words only; code computes every rupee. There are exactly five AI decisions: the BakiPay suggestion line, the BakiPay dispute explanation, the AajKiKamai release explanation, the JOD match explanation and the JOD pre-flight summary. All go through `POST /api/runs/:runId/ai/line` (`server/services/ai.ts`, `server/adapters/llm.ts`).

- **Default (no `PW_AI`):** the canned lines from master §10.5, filled with amounts the server computed. The demo never stalls on the network.
- **`PW_AI=live`:** the server calls the model through the official `@anthropic-ai/sdk` (pinned 1.14.0) with the §10.3 prompts, a **3-second timeout**, no retries, low effort, and the server-side refusal fallback (`server-side-fallback-2026-07-01`, `fallbacks: "default"`). Credentials come from `ANTHROPIC_API_KEY` or an `ant auth login` profile. No temperature is sent: master §10.3 asks for 0.3, but Claude Opus 5.5 rejects sampling parameters.
- **Checks on every live line:** every rupee amount it mentions must equal a number the engine computed, or the line is discarded. Lines over 30 words are trimmed to the first sentence or discarded. An empty reply, error, timeout or refusal falls back to the canned line. Every call is logged to the server console (decision, live or canned, reason, line), which is the proof the AI ran if a judge asks.
- **On screen:** a live line carries an **AI suggestion** tag and "Written live by the model · amounts checked by code"; a prepared line carries a plain **Suggestion** tag and "Prepared from your records · amounts from code", so nothing is called AI unless a model wrote it. The public link has no key, so it shows prepared lines. Customer and rider suggestion lines are **Hinglish always** (master §7.1 #6), with an English gloss underneath in EN mode.

---

## The stage (projector view)

Before the first rehearsal on a machine that ran an earlier build, run `npm run seed:reset` (scene data changed shape today). Then `npm run demo`, open **http://localhost:4173/stage** (`/` is the product landing page; add `?presenter=1` for the timer, live balances and Result tab) at 100% zoom and press **Try all three**. That starts a presenter session and seeds all five scene runs.

- **Top bar:** "Paisa Wapas · Team Akshar · Track 2", a **real timer** labelled "Demo result — timing live" / "Demo result — timed live" (Start timer → it stops by itself when the server records the scene's endpoint; the plan target is shown beside it, e.g. "target 0:22"), and the EN / Hinglish switch.
- **Wallet bar:** "Imran's demo wallet" and "Sharma's shop · Collected today", both updating live.
- **Tabs:** BakiPay · AajKiKamai · JOD · Result. The active tab is underlined in orange, and a completed module gets a gold tick. A **Normal / Exception** toggle and **Reset scene** sit beside the tabs.
- **Frames:** the customer and rider screens run inside a 390 px phone frame (iframes of the real customer and rider routes). BakiPay shows the merchant panel beside the phone. JOD uses a wider frame for its match table. AajKiKamai and JOD show a short scene card (input · data · action · result).
- **Result tab:** measured prototype and manual times per module, the outcome (₹ collected / released / estimated), and a navy band. Until all three are measured, the band shows "22 seconds + 8 seconds + 4 minutes." labelled **"Targets from the plan, not measurements"**.

The **/demo console** stays for setup: readiness check, Rehearsal / Live label, manual stopwatches, test controls, results table (`/demo/results`), roadmap (`/demo/roadmap`) and keys 1–6.

### Click paths

| Scene | Click path (stage) | Endpoint the timer stops at |
|---|---|---|
| BakiPay normal (Ramesh) | Start timer → **Simulate scan** → "Pay ₹1,240" (the line under it shows ₹300 today + ₹940 old dues → Sharma General Store) → 2-second mock UPI | Ramesh's confirmed receipt ("₹1,240 received", Baki ₹0, dark Soundbox strip) |
| BakiPay exception (Sunita) | Exception · Sunita → Simulate scan → **This is wrong** → **Tuesday, cash** (₹500 held card) → merchant panel **Yes, ₹500 received** (Baki ₹1,150 → ₹650, struck through) → **Pay ₹500** (₹180 today + ₹320 old) | Sunita's confirmed receipt (Baki ₹330; shop ₹1,740 collected) |
| AajKiKamai · Next morning (12:05 pm) | Summary: **₹2,340 expected · ₹1,480 confirmed received · ₹860 outstanding**, "All 3 platforms confirmed Bank A ••4821", "Needs attention: XYZ ₹260" → tap the **XYZ** row (window 10:30–11:30 am passed, Bank A ••4821, no transfer reference) → **Check payout status** ("still processing, not failed") | The row that needs attention is opened (outstanding payout + its bank account identified) |
| AajKiKamai · Tonight (8:40 pm, optional) | "Need money tonight?" (Zomato only, up to ₹1,332) → **₹1,000** → **Review release** (Zomato tomorrow ₹1,480 → ₹480, CG ₹600 and XYZ ₹260 unchanged, total ₹2,340 → ₹1,340) → **Release ₹1,000 now** | Early-release receipt with the revised amount due tomorrow |
| JOD normal | **Use sample records** → **Separate income** (gross ₹7,32,000, refund stays ₹3,960) → **Review & file — ₹99** → tick each flag → **Approve draft** → guided handoff (official link) → **Submit & e-verify (demo)** → Raksha card → **Protect Ammi — ₹999** → **Confirm** ("₹10 lakh cover active for Ammi (demo)." · "₹2,961 lands in your bank if the refund is approved.") | Draft generated |
| JOD exception (Zomato) | Use sample records → "₹2,400 unmatched · Zomato" hold card → Separate income → Review & file → tick rows, the ₹12,000 choice and the ₹2,400 acknowledgement → Approve draft → Submit & e-verify (demo) → **Protect Ammi — ₹499** → **Confirm** (₹5 lakh cover, ₹1,061 to bank if approved, upgrade queued) | Draft generated |

**Manual baseline:** in the /demo console, press **Manual stopwatch** on the same scene, do the task the manual way (paper khata, etc.) with the same sample data, and press **Endpoint reached** at the same stopping point. The Result tab shows "Baseline pending" until a manual run exists, and only compares when both runs are complete.

**Reset:** *Reset scene* gives that scene a new run ID (old links stop working). *Reset all scenes* is in the console. Only the presenter session that created a run can reset it.

**Test controls** (console, under each scene): Anil ₹2,000 (no approval) and Kavita ₹2,001 (needs merchant approval); "Shop adds ₹50" (stale quote); next mock provider outcome (pending, decline, timeout); AajKiKamai platform and bank events (CG credit confirmation — send twice to show a duplicate is ignored; the CG bank record; a second Bank B loan credit; XYZ payout account missing / bank change pending / Bank C ••3306 / Bank A confirmed; XYZ sent); "Deductor's corrected 26AS row arrives" (changed source record).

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
| AajKiKamai (next morning, Mon 30 Nov 12:05 pm IST) | 36 deliveries on Sun 29 Nov: Zomato 21 = ₹1,480 (window 10–11 am, Zomato schedule) **Credited** (Bank A record matched on reference + account + amount, UTR-ZMT-3011-0042) · CG 9 = ₹600 (10 am–noon, no CG schedule) **Sent, awaiting credit confirmation** (UTR-CG-3011-7781) · XYZ 6 = ₹260 (10:30–11:30 am, XYZ schedule) **Expected window passed. Check payout status.** All three confirmed Bank A ••4821. Summary ₹2,340 / ₹1,480 / ₹860. Bank lines today: ₹1,480 NEFT Zomato (counted), ₹600 UPI with no payout reference (not counted), ₹600 Bank B ••7730 loan disbursal (never counted). Five earlier days of payouts, all credited and matched. | Tonight (Sun 29 Nov 8:40 pm): all three expected tomorrow; only Zomato offers early release, up to ₹1,332 (90%, whole rupees). A confirmed ₹1,000 makes Zomato tomorrow ₹480; CG ₹600 and XYZ ₹260 unchanged; total due tomorrow ₹1,340. Nothing is deducted before confirmation, and only once. |
| JOD (FY 2025–26 / AY 2026–27) | Statements ₹7,20,000 (Swiggy TDS ₹360 · 194-O 0.1%, Zomato ₹2,400 · 194C 1%, Rapido ₹1,200 · 194C 1%), TDS ₹3,960. AIS Rapido ₹1,32,000 → ₹12,000 to confirm. *Separate income* → ₹7,32,000; 6% = ₹43,920; *Already in the total* → ₹7,20,000; 6% = ₹43,200. Tax ₹0 either way, estimate ₹3,960. *Need to verify* → no approval. | 26AS has no Zomato row → ₹1,560 matched, ₹2,400 held for the deductor; rider acknowledges; estimate ₹1,560; follow-up task, no revised return |
| Raksha (after demo e-verification) | Estimate ₹3,960 → ₹10 lakh accident cover for Ammi for ₹999 → ₹2,961 to bank if the refund is approved | Estimate ₹1,560 → ₹5 lakh cover for ₹499 → ₹1,061 to bank if approved; upgrade queued (₹10 lakh for ₹500 more, ₹1,900 more to bank, total ₹2,961) when the ₹2,400 is confirmed and claimed; never fired automatically |

Merchant approval applies **strictly above ₹2,000**. Suggested amounts are code rules: a full payer is offered the full balance, a part payer ₹500, today's bill only while a cash claim is held or when credit is stopped.

---

## Where this build differs from the master build file (29 Nov, 14:44) — deliberately

The master file's look, flows, figures and copy are built as written, except for the lines below. Each was built in an honest form because the original would mislead judges, contradict the master file's own honesty rules (§1 rule 4, §18 "never a guaranteed refund") or the earlier research-checked corrections. Most are a one-line copy change if the team decides otherwise.

**Timings and results**

| Master file says | This build | Why |
|---|---|---|
| BakiPay timer "stops at **0:22**"; AajKiKamai 8-second count-up "lands ~0:08" | A **real** timer from Start to the server's endpoint, labelled "Demo result — timed live", with the plan target beside it. The money count-up is 600 ms (§7.1A's own motion rule), calm under reduced motion. | A timer that always lands on its target can't be called "timed live". |
| JOD "compressed sequence" with the timer showing "≈ 4 minutes" (§12.3) | Real elapsed time to the review-ready draft; 4 minutes shown only as the **target** | No rehearsal timing exists yet, so "timed in rehearsal" would be untrue. |
| Result card "22 seconds + 8 seconds + 4 minutes." with fixed manual figures | Measured medians and run counts. The 22 s + 8 s + 4 min line appears labelled **"Targets from the plan, not measurements"** until real times exist; manual shows "Baseline pending". | Only measured numbers are presented as results. |

**JOD and Raksha**

| Master file says | This build | Why |
|---|---|---|
| "Filed on the official portal." | "Demo submission and demo e-verification recorded. Real filing happens on incometax.gov.in." | Nothing is filed by a demo. |
| "Arrives in 20–45 days (avg 35 days) if approved." | No refund dates; the department decides and pays to a pre-validated bank account | Refund timing is not ours to promise. |
| "₹1,560 now + ₹2,400 queued = ₹3,960"; "queued for a revised draft when 26AS updates" | **₹1,560** estimate + "₹2,400 awaiting the deductor's confirmation (not included)"; a follow-up task, no automatic revised draft | No refund is implied for an unverified credit. |
| Fixed mock OTP `123456`; one `/handoff` call | A demo code generated per submission, labelled "simulation only, not an OTP"; "Submit & e-verify (demo)" records two separate statuses | No OTP-like constant on screen; submission and verification stay distinct. |
| Raksha: "₹10 lakh cover active for Ammi. ₹2,961 lands in your bank." | "₹10 lakh cover active for Ammi (demo)." and "₹2,961 lands in your bank **if the refund is approved**." The confirm view says the premium would be taken only when a refund is paid. | The refund is an illustrative estimate (§18: never a guaranteed refund). |
| Raksha exception: "upgrade to ₹10 lakh free … fires automatically" | "Upgrade queued: ₹10 lakh when the ₹2,400 is confirmed and claimed — ₹500 more from that refund, ₹1,900 more to your bank (total ₹2,961)". Shown as queued, never fired. | It isn't free (₹500 more), and this build never auto-claims the ₹2,400. |

**Copy, claims and data**

| Master file says | This build | Why |
|---|---|---|
| Manual lines: "a loan at 12–45% a year", "lose tomorrow's work (~₹900)", "~4–5 hours … + ₹999 CA" | Fixture facts only (e.g. "open each platform app and your bank SMS to work out which payout is missing"); manual timing "pending" | Unsourced figures (earlier master §4.2, §16). |
| "Recovered today" | **"Collected today"** (₹1,740), with *Old dues recovered* ₹1,260 and *Today's purchases paid* ₹480 beside it | ₹1,740 includes today's purchases; the ₹500 cash correction is not a collection. |
| AajKiKamai weekly-payout story (Swiggy/Rapido, ₹2,106 release, #4821 reversal, mechanic payment) | Replaced on 29 Nov by next-morning payout tracking (Zomato / CG / XYZ, per-platform destinations, optional early release) | The team's updated AajKiKamai requirements. |
| "Pay via Paytm QR" | "Scan to pay" with a demo QR | No integration or partnership exists. |
| §3–§4 statistics (48.2% BillClap, 12–45% loans, 300% APR, ~₹900, merchant and UPI scale numbers) | Not shown in the UI. The pitch uses only the sourced figures in `docs/PITCH.md`. | Flagged or unverified. |
| §10.3 "temperature 0.3" | No temperature sent; low effort instead | Claude Opus 5.5 rejects sampling parameters. |
| §11 endpoints in rupees (`/api/bakipay/pay`, `/api/jod/handoff` …) | Run-scoped endpoints, amounts in integer paise, idempotency keys, versioned quotes | Same behaviour with stronger guarantees (exactly-once receipts, reset isolation). |

Smaller choices: PAN–Aadhaar and bank pre-validation ticks are labelled "sample profile" and the PAN shows as `XXXXX•••X (sample)`. "Review & file — ₹99" says "₹99 is a pricing hypothesis; nothing is charged in this demo." Text in orange, gold or amber uses darker steps of the same hues, so every text pairing meets WCAG AA; bright orange, sky and gold stay for fills, ticks, bars and borders.

The fifth customer **Amit** (₹2,100, *Stop credit*) exists for the merchant's pending list. Payer-type pills (gold *Pays in full*, amber *Pays in parts*, red *Stop credit*) come from the fixture.

---

## Deliberate differences from the final plan PDF (not covered above)

| PDF wording | This build | Why |
|---|---|---|
| "One tap" checkout | One tap on a button naming the exact amount, with the split (today + old dues → shop) shown right under it; custom amounts get a full review screen | Consent to the exact amount and split. |
| "Wallet" | **Demo wallet / demo balance** | No real stored value. |

---

## How it is built

- **Web:** React 18 + TypeScript + Vite + React Router (`web/src`). Inter is bundled locally. The stage is `web/src/features/demo/Stage.tsx`; pages shown inside its frames switch to a compact in-app bar and follow the stage's language switch. Native `<dialog>` sheets give focus trapping, Escape and focus return. EN / Hinglish strings live in `web/src/locales`; the Hinglish table is type-checked against English so no key is missing. **A native speaker should still review the Hinglish before stage use.**
- **Server:** Express on Node 22 (`server/`), one process serving the API and the built UI. Storage sits behind one async interface (`server/db.ts`): **SQLite** (`node:sqlite`, WAL) on a laptop and in tests, **Neon Postgres** for the public link. Calls made inside a transaction run on that transaction automatically (AsyncLocalStorage), and transactions are serialized (SQLite's single writer; one Postgres advisory lock per transaction), so idempotency checks and balance updates behave the same on both.
- **Money rules** (`server/domain`): integer paise only; whole-rupee 90% floor via BigInt; allocation today-first then oldest dues; payer types and suggestion rules; versioned quotes; the merchant threshold; reversals; the demo-wallet payment (mechanic); JOD reconciliation, live preview and draft rules (`JOD-FIXTURE-RULES FY2025-26 r1`).
- **Safety rails:** an idempotency key on every money command, unique within its run (same key + different payload → 409); provider events applied exactly once (unique table); unique receipts per run; reservations count against the AajKiKamai cap; the demo wallet never goes below zero; a cookie session with per-run persona grants; a custom-header + Origin check on writes; presenter-only, owner-only reset; audit events for every state change.
- **Mock integrations** (`server/adapters`): `MockRail` stands in for UPI collect and payouts (success, pending, decline, timeout-then-success, all keyed by our own reference so status is safe to re-query; 2-second fixed latency by default). `llm.ts` is the AI-line adapter (live model optional, canned fallback, amount checks).
- **Raksha** (`server/domain/jod.ts`, `server/services/jod.ts`, `POST /api/runs/:runId/jod/cases/:caseId/raksha`): the offer is computed in code from the draft estimate (₹10 lakh for ₹999, or ₹5 lakh for ₹499 when credits are unmatched). It needs the demo e-verification first (409 otherwise), confirming twice is safe, and it logs `RAKSHA_DEMO_COVER_RECORDED`. Demo insurer, not real.
- **Theme:** one locked Navy + Gold palette (tokens in `web/src/styles/app.css`). The A/B/C picker the team used to choose it has been removed.
- **Not built:** live UPI, wallets, lending, real tax submission, platform connections, real OTPs, a real insurer.

Every partnership (Paytm, platforms, banks, an e-Return Intermediary, insurers) is **proposed, not secured**. ₹149 / ₹2 / ₹99 and Raksha's ₹999 / ₹499 are pricing hypotheses. Platform names appear only as labels on synthetic fixtures.
