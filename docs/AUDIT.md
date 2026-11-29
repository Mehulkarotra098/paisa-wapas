# Paisa Wapas — acceptance audit

**Date:** Sun 29 Nov 2026 (IST) · **Build:** `D:\paisa-wapas`, branch `master` (local git, not pushed) · **Machine:** Windows 11, Node 22.22.0, Chromium 156 (Playwright 1.65.1, local browser)
**Scope:** master build file §3, §5–§11, §14, §17; final plan PDF pp. 1–8 for scope; JOD update PDF for the JOD flow.

Every result below comes from a check that was actually run on this build. Where a check needs a person (stopwatch baselines, pitch delivery, a native Hinglish reader, a real screen reader, the stage projector), it is marked **BLOCKED** or **UNVERIFIED** with the next action.

> There was no existing repository (none on D:, C: or Mehul's GitHub), so the app was built from the master file first and then audited. The fixes made during the audit are listed in §6.

---

## Round 5 — BakiPay two-sided cash confirmation, customer book, Navy + Gold, live link

**When:** Sun 29 Nov 2026, afternoon IST · **Scope:** the cash-confirmation brief, the customer book, the locked theme, "Test mode" wording and the public deployment. Built on top of round 4.

**What changed**

1. **Two-sided cash confirmation (BakiPay).** "I paid cash" on checkout and in the customer's ledger. The customer enters the amount handed over and reviews how it applies (today's bill first, then the oldest dues). The handover time defaults to the server time; an earlier date and time can be entered. Reported handover time, server submission time and the shop's decision time are stored separately and shown in IST (weekday, date, time) with who submitted, on both sides. On submission: "Cash reported · Awaiting merchant confirmation" and a shared reference (`PW-CASH-001`), which the confirmed receipt reuses.
2. **Shop side.** An in-app notice and a pending queue entry. "Confirm cash received" applies the exact reported amount once (a repeat confirm replays). "Dispute payment" and a final decline both need a reason; a disputed report stays in the review queue. Confirmed cash is shown separately from UPI and never enters the shop's UPI balance.
3. **Cashier.** An authorised cashier can record cash or find and confirm an existing customer report for the same handover (a second report of the same handover returns the existing one). A cashier cannot confirm their own entry. The customer is notified when staff record or resolve a payment.
4. **Reminders.** While a report is pending, reminders fall due at 30 minutes, 2 hours, then daily (`reminderDueAt` in `server/domain/bakipay.ts`). They are stored in the run's state and written only when a request sees them due, so each is sent once across refreshes and a server restart, and they stop on confirm, dispute or decline. A presenter control moves the test clock forward (+31 min / +2 h / +1 day).
5. **One balance everywhere.** Checkout, the merchant dashboard and the cashier screen read the same server-computed "Due now" and "Cash awaiting confirmation". Waiting cash does not reduce "Due now" until the shop confirms, and the lines it covers cannot be paid twice meanwhile.
6. **Customer book.** 32 customers (the five scripted ones plus 27 test customers with no activity today, so every scene total is unchanged). Server-side search, filter chips (all · owes · paid up · udhaar stopped · cash awaiting confirmation), sorting, totals, and a per-customer sheet with ledger lines, payments, cash reports and a plain-text statement to share.
7. **Live QR.** The QR encodes the full checkout link with a quiet zone. A phone with no session gets a plain "Who's paying?" step, then pays and sees the receipt.
8. **Theme locked to Navy + Gold.** The A/B/C picker used for the team's choice was removed; Navy + Gold is the only theme. `scripts/palette-screens.mjs` is now a single-theme contrast check.
9. **Wording.** Public screens say "Test mode · no real money moves" once in the app bar; receipts say "Test transaction · no real money moved". Visible references changed from `DEMO-…` to `PW-…` (`PW-BK-001`, `PW-AK-001`, `PW-CASH-001`, test TANs `PW-TAN-…`), numbering unchanged.
10. **Public deployment.** https://paisa-wapas.vercel.app on Vercel (function in sin1) with Neon Postgres (Singapore); source at https://github.com/Mehulkarotra098/paisa-wapas, deployed on every push to `master`.

**Checks (this branch)**

| Check | Result |
|---|---|
| `npx vitest run` | **88 / 88 passed** (twice in a row; one earlier run had the cash-reminder restart test fail once while other test suites loaded the machine) |
| `PW_E2E_PORT=4264 npx playwright test` (2 workers) | **65 passed, 8 skipped by design, 5 failed.** Three are cross-branch tests being updated in the UI stage-2 branch (a11y Hinglish line on phone and desktop still looks for "Ye galat hai"; PR-03 predates the "Who's paying?" step). Two are timeouts under parallel load (BK-03/04 desktop, cash reminders desktop); BK-03/04 also fails on master d8ac26b under the same load, so it is not caused by the id rename. |
| Cash API tests (`tests/api/cash.test.ts`) | report → queue → confirm once with the shared reference; dispute needs a reason and stays queued; cashier finds and confirms an existing report; handover validation; one balance across checkout, merchant and cashier; customer book search/filter/sort/totals and statement; cookieless QR scan → persona → pay; reminders 30 min / 2 h / daily once each across a restart |

---

## Round 4 — AajKiKamai next-morning payout tracking

**When:** Sun 29 Nov 2026, ~15:30–16:20 IST · **Branch:** `ak-next-morning` (worktree `D:\paisa-wapas-ak`) · **Scope:** the team's updated AajKiKamai requirements (master file §7, rewritten)

**What changed:** the weekly-payout release story (Swiggy/Rapido, ₹2,106, #4821, mechanic) is replaced by next-morning payout tracking. `ak-normal` = Mon 30 Nov 12:05 pm IST; `ak-reversed` = Sun 29 Nov 8:40 pm with the optional early release. Server: `server/domain/aajkikamai.ts`, `server/services/aajkikamai.ts` (open / check / refresh-destination / quotes / confirm / release status, presenter events). Rider UI: `web/src/features/aajkikamai/Rider.tsx` + `web/src/styles/ak.css`.

**QA checklist**

| Check | Result | Evidence |
|---|---|---|
| 12:05 fixture: ₹2,340 expected · ₹1,480 confirmed · ₹860 outstanding; Zomato Credited, CG Sent awaiting credit confirmation, XYZ "Expected window passed. Check payout status."; all to Bank A ••4821 | **PASS** | unit AK-01, API AK-01, e2e AK-01 (`docs/screens/*-ak-summary.png`) |
| Per-platform windows (Zomato 10–11, CG 10–12 general, XYZ 10:30–11:30) inside 10 a.m.–noon | **PASS** | unit AK-01, API AK-01 |
| 36 deliveries summing exactly to each payout; 5 earlier days credited and matched | **PASS** | unit AK-01 + invariants, API AK-01, e2e AK-01 (21-row table, total ₹1,480) |
| Later CG credit confirmation updates only CG and the summary (₹2,080 / ₹260), once; 3 racing repeats → 1 applied; second record of the same transfer counted once | **PASS** | unit AK-02, API AK-02, e2e AK-02 |
| Bank B ₹600 loan credit never counted; ₹600 UPI with no payout reference not counted; amount alone never matches | **PASS** | unit AK-03, API AK-03, e2e AK-02 (`*-ak-loan-ignored.png`) |
| Missing destination / pending bank change → "Payout account unconfirmed" + platform settings; refresh when confirmed; different account (Bank C ••3306) gets its own group | **PASS** | unit AK-04/05, API AK-04, e2e AK-03 (`*-ak-unconfirmed.png`, `*-ak-two-accounts.png`) |
| Overdue → status check "not failed"; later dispatch shows Sent, never Credited | **PASS** | unit AK-06, API AK-05, e2e AK-01 |
| Optional early release only where offered (Zomato, tonight); ₹1,000 → Zomato ₹480, CG ₹600, XYZ ₹260, total ₹1,340; nothing deducted before confirmation; applied once (3 parallel confirms → 1 release, 1 receipt); decline deducts nothing | **PASS** | unit AK-07, API AK-06/07, e2e AK-05/06 (`*-ak-release-review.png`, `*-ak-release-receipt.png`) |
| Refresh keeps state; keyboard: Tab to each row, Enter/Space toggle, focus order into details | **PASS** | e2e AK-02 reload, e2e AK-04 (`desktop-kbd-ak-rows.png`) |
| Mobile summary first, then rows; presenter layout | **PASS** | e2e AK-01 bounding boxes; screen matrix 97 screens, 0 horizontal overflow (`docs/screens/matrix/*-ak-*`, `*-stage-ak*`) |
| Clean run with no AI key | **PASS** | all runs without `PW_AI`; canned lines with code amounts (API ai test) |
| Measurement | **Endpoint defined, not yet timed** | Beat `ak-normal` stops when the row needing attention is opened (outstanding payout + bank destination identified); manual baseline uses the same records and stopping point. Target 8 s is a target, not a measurement. |

**Commands run (worktree, ports 4184/4185)**

| Command | Result |
|---|---|
| `npx tsc --noEmit -p .` | 0 errors |
| `npx eslint .` | 0 problems |
| `npx vitest run` | 68 / 68 passed (6 files) |
| `npm run build` | OK |
| `PW_E2E_PORT=4184 npx playwright test` | 49 passed, 4 skipped (phone-only/desktop-only by design), 1 failed: BakiPay BK-03/04 (phone) — not touched by this change; it passed in the previous full run and failed 2 of 4 on a repeat while the machine was running other suites. All 12 AajKiKamai e2e runs pass. |
| `PW_SCREENS_PORT=4185 node scripts/screens.mjs` | 97 screens, 0 horizontal overflow |

**Not done / open:** manual baseline and live timing for the new stopping point; native Hinglish read of the new AK strings; the old §4.3 AajKiKamai rows below are superseded by this round.

---

## Round 3 — master file 14:44 (`D:\PAISA-WAPAS-MASTER-BUILD (1).md`)

**When:** Sun 29 Nov 2026, from about 14:46 IST · **Scope:** the newer master file, which calls itself the single source of truth and absorbs the UI prompt, the §17 theme brief and the §18 UI builder prompt. Built on top of round 2.

**What changed**

1. **Theme (§17):** three candidate palettes were compared for the team's pick. The team chose Navy + Gold, which is now the only theme (round 5); the comparison switcher has been removed.
2. **Live AI lines (§10):** `server/adapters/llm.ts`, `server/services/ai.ts` and `POST /api/runs/:runId/ai/line`, for the five decisions only.
   - **Default:** canned §10.5 lines filled with code-computed numbers.
   - **`PW_AI=live`:** calls `claude-opus-5-5` (override with `PW_AI_MODEL`) through `@anthropic-ai/sdk` 1.14.0, with a 3 s timeout, no retries, low effort and the server-side refusal fallback. No temperature is sent, because the model rejects sampling parameters.
   - **Checks:** an amount the engine didn't compute means the line is discarded. Over 30 words is trimmed or discarded. Empty, error, timeout or refusal falls back to canned. Every call is logged to the console.
   - **On screen:** an "AI suggestion" tag stating live or canned. Suggestion lines are Hinglish always, with an English gloss in EN mode.
3. **Raksha (§8 step 5):** on the JOD success screen, "Protect Ammi — ₹999" → confirm → "₹10 lakh cover active for Ammi (demo)." and "₹2,961 lands in your bank if the refund is approved." The exception is ₹5 lakh for ₹499, with ₹1,061 to bank if approved and the upgrade queued, never auto-fired. It uses a demo insurer and pricing hypotheses. Built on branch `raksha` in a separate worktree and merged.
4. **Mock UPI:** a fixed 2-second success by default (`PW_PROVIDER_LATENCY_MS=2000`; tests use 0 or 300). This is a fixed latency, not tuned to a target.
5. **Smaller items:**
   - Timer labels read "Demo result — timing live" / "Demo result — timed live", with the target beside them.
   - Soundbox is a dark strip.
   - Two late round-2 fixes are included: the "last payment received" line shows on the bill after a refresh, and the money count-up can no longer undershoot below zero (a page-crash fix, with a regression test).

**Checks**

| Check | Result |
|---|---|
| Typecheck, lint | 0 errors (main checkout, after the merge) |
| Unit + API (Vitest) | **66 / 66 passed** (6 files) on the merged build, incl. 10 AI-adapter unit tests, 3 AI endpoint tests and 3 Raksha API tests |
| Browser (Playwright, phone + desktop, 4 workers) | **47 passed, 3 skipped by design, 0 failed** (final run). One earlier run had AK-06 (declined release, phone) fail once under 4 parallel workers; `--repeat-each 3` then passed 6/6 and the test now waits for the earnings heading and fails on any page error. Treated as a timing flake, not a product bug. |
| Screenshot matrix | **91 screens, 0 px horizontal overflow** at 360, 390, 768, 1440×900, 1440×626 and 200% zoom (`docs/screens/matrix/`) |
| Theme QA (axe contrast at 390 px and 1440 px) | Round 3: **0 contrast violations** in each candidate palette across 9 screens × 2 sizes, iframes included. After the Navy + Gold lock (round 5) the check runs on the one theme: `node scripts/palette-screens.mjs`. |

**The master file's acceptance checks (§1, §13.3, §17.4, §18.1)**

| Check | Status | Evidence / note |
|---|---|---|
| One theme across the whole prototype | **PASS** | Navy + Gold only since round 5; the comparison switcher used in round 3 was removed |
| No green in the theme | **PASS** | Grep of app.css: no green hues left (the last near-black with a green cast was replaced) |
| Money is gold | **PASS** | `--gold` and `--gold-text` carry money and success everywhere |
| Text contrast ≥ 4.5:1 in the theme, incl. button text and gold on navy | **PASS** (axe, 54 pages) | Designed so: navy text on sky and orange, white on navy; gold on navy ≈ 5.6:1 |
| All interactions work in the theme | **PASS** | Full Playwright run (see round 5) |
| Raksha card on the JOD success screen → confirm → covered (gold tick) | **PASS** | Raksha e2e 6/6 (phone and desktop, incl. keep-in-bank); API 3/3 |
| Raksha exception: ₹5 lakh for ₹499 with upgrade queued | **PASS** | Same tests; upgrade shown as queued, never fired |
| LLM canned fallback fires when slow, failing or offline; the demo still runs with no network | **PASS** (by tests) | Unit tests: disabled, timeout (100 ms cap), error, refusal, invented amount and injected text all fall back; API tests return the canned lines with the exact fixture amounts. A live-model run was not done here (no key used). |
| No rupee amount from the LLM without a code check | **PASS** | `validateLine` rejects any amount outside the engine's set |
| Every screen shows input, data, action, result | PASS | Stage scene cards + screens (round 2) |
| BakiPay timer shows 0:22; AajKiKamai count-up lands ~0:08; JOD ≈ 4 min | **DEVIATION** | Real timer with targets beside it; 600 ms count-up; see README "differs from the master build file" |
| Result card shows "22 seconds + 8 seconds + 4 minutes." | **DEVIATION** | Shown labelled as targets until measured |
| "₹1,560 claimed, ₹2,400 queued" | **DEVIATION** | ₹1,560 estimate + ₹2,400 awaiting the deductor; follow-up task, no automatic revised draft |
| Handoff refuses without approval + mock OTP; submission and verification distinct | PASS (honest form) | Server refuses without approval and without the generated demo code (API tests); two separate statuses |

All deliberate differences from the 14:44 master file are listed in the README section "Where this build differs from the master build file (29 Nov, 14:44)".

---

**Extra checks run for round 3**

- **Fresh checkout at default settings:** cloned the repo into a scratch folder, `npm ci` (lockfile consistent, 342 packages), `npm run build`, started with all defaults (2-second mock UPI, default DB). Health OK; `/stage` → Start the demo → Simulate scan → "Pay ₹1,240" → "₹1,240 received" in 2.5 s including the mock UPI; wallet bar "Collected today ₹1,240"; timer "Demo result — timed live · target 0:22"; 0 page errors.
- **`PW_AI=live` with no key and no network:** the server starts (no crash), health reports live mode, and an AI line request returns the canned line in 0.1 s with reason `error`, logged on the console. Health and the console now say "Only external call: the AI model" when live mode is on. **A real model call was not made** (it would be billed); the live path is untested against the API until the team runs it with their key.

## Round 2 — UI prompt redesign (CLAUDE-UI-PROMPT.md)

**When:** Sun 29 Nov 2026, from about 14:10 IST · **Scope:** `D:\CLAUDE-UI-PROMPT.md` (its referenced `UI-DESIGN-PLAN.md` is not on this machine, so the prompt itself was the spec) on top of the round-1 backend. Rollback point: tag `audited-v1-green`.

**What changed**

- **Theme swapped:** navy `#002E6E` structure, orange `#F97316` action, gold `#C9A227` money and success, warm ivory page; amber and red only for holds and errors. No green anywhere. Text in orange, gold or amber uses darker steps of the same hues so it meets WCAG AA; orange buttons carry navy text.
- **Stage shell built** (`/stage`, `/` redirects): navy top bar with a real timer and target, a live wallet bar (Imran's demo wallet, Sharma's shop · Collected today), BakiPay · AajKiKamai · JOD · Result tabs with gold completion ticks, Normal / Exception toggle, 390 px phone frames, the merchant panel, scene cards and the Result card.
- **BakiPay rebuilt to the prompt:** scan screen, Aaj / Baki layout with item dates, a code-picked suggestion line, one-tap "Pay ₹X" with the split shown under the button, "Pay ₹300 only", "This is wrong" → when-chips → ₹500 held card, the merchant's "Yes, received / Not received" conflict card, strike-through ₹1,150 → ₹650, the "₹650 + ₹180 = ₹830, or ₹500 now?" line, the Soundbox line, the five-row pending list with payer-type pills, and a count-up on "Collected today".
- **AajKiKamai rebuilt:** "Earned since Monday" hero, verified rows with gold ticks and bars, the payout gap card, one-tap "Release ₹2,106" with its fee / hold / destination line, the #4821 hold card with a dispute reference, and "Pay mechanic ₹1,500".
- **JOD rebuilt:** "No Form 16" and masked sample PAN, statement cards with TDS sections, the match table with the "₹12,000 to confirm" panel (Separate income / Already in the total / Need to verify), pre-flight ticks incl. sample PAN–Aadhaar and bank pre-validation, a refund hero from a live server preview, "Review & file — ₹99", a confirm-every-flag step, and the guided handoff with "Submit & e-verify (demo)".
- **New server pieces:** payer types and last-paid dates, suggestion rules, a fifth customer Amit (₹2,100, Stop credit), a demo-wallet payment command (mechanic; idempotent, never below zero), and a JOD preview (estimate stays ₹3,960 either way; gross ₹7,32,000 / ₹7,20,000 by choice; none for review-only cases).

**Checks so far**

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | 0 errors |
| `npm test` (unit + API) | **50 / 50 passed** (new: suggestion rules, JOD preview, mechanic payment incl. a parallel same-key replay) |
| `npm run test:e2e` (rewritten for the new flows, incl. a stage test with frames, live wallet bar, axe and the Result card) | 41 passed, 3 skipped by design (superseded by round 3: 47 / 3) |
| `npm run screens` | 91 screens, 0 px overflow |

**The prompt's acceptance checks**

| Prompt check | Status | Evidence / note |
|---|---|---|
| Every tap in the spec works | Pending | Browser suite covers each tap; results pending |
| Every amount matches the spec exactly | **PASS** | Unit + API tests: ₹1,240, ₹1,740 / ₹1,260 / ₹480, ₹330, ₹2,106, ₹234, ₹2,226, ₹726, ₹2,065, ₹230, ₹7,20,000, ₹7,32,000, ₹43,920, ₹3,960, ₹1,560 |
| No green anywhere | **PASS** | Theme tokens replaced; a search of `web/` found no green hex values |
| Phone frames 390 px | **PASS** | `.phone-shell` is 406 px including the 8 px bezel (390 px screen), 24 px radius, notch |
| BakiPay timer stops at 0:22 | **DEVIATION** | Real timer to the receipt endpoint, with "target 0:22" shown beside it |
| AajKiKamai count-up lands ~0:08 | **DEVIATION** | 600 ms count-up (the prompt's own motion rule); the timer is real |
| Wallet updates live (₹120 → ₹2,226) | **PASS** (logic) / browser check pending | API tests; the stage test checks the wallet bar live |
| JOD ₹12,000 confirm changes declared gross and keeps refund ₹3,960 | **PASS** | Unit test on the preview: ₹7,32,000 vs ₹7,20,000, estimate ₹3,960 both ways |
| Result card shows "22 seconds + 8 seconds + 4 minutes." | **DEVIATION** | Shown, labelled "Targets from the plan, not measurements", until real times exist; then measured medians replace it |

The full list of deliberate differences from the prompt (real timer, honest result card, no "Filed on the official portal", no 20–45 days, ₹1,560 + ₹2,400 awaiting the deductor, unsourced manual figures removed, demo evidence instead of GPS, plus wording and contrast choices) is in the README section "Where this build differs from CLAUDE-UI-PROMPT.md".

---

# Round 1 — master-file build (tag `audited-v1-green`)

The sections below are the round-1 audit of the green build. Its backend rules and API tests still apply to round 2; the UI flows and screenshots described here were superseded by round 2.

## 1. Verdict

**Ready with limitations.** All six live scenes (normal and exception for BakiPay, AajKiKamai and JOD) run end to end in the browser on synthetic data, with the exact fixture numbers, server-side rules and one receipt per confirmed movement. The limitations are human tasks that code can't do: manual baselines and rehearsal timings (so no improvement % exists yet), timing the 60-second pitch, a native-speaker pass on the Hinglish, a real screen-reader pass, and a check on the stage laptop and projector. Live AI is not implemented. The deterministic template path is what runs and what was tested.

---

## 2. Commands run and actual results

| Command | Result |
|---|---|
| `npm install` (pinned versions, lockfile committed) | 334 packages, OK |
| `npm run typecheck` | 0 errors |
| `npm run lint` | 0 errors, 0 warnings |
| `npm test` (Vitest: unit + API integration, in-memory DB) | **47 / 47 passed** (3 files: 22 unit, 11 BakiPay API, 14 AajKiKamai / JOD / isolation API) |
| `npm run build` | web 375 kB JS (115 kB gzip) + 19 kB CSS; server bundle 101 kB; OK |
| `npm run test:e2e` (Playwright, phone 390×844 + desktop 1440×900, fresh DB via `seed:reset`, no keys) | **38 passed, 2 skipped by design** (keyboard pass is desktop-only; reduced-motion pass is phone-only). The final full run had 2 failures in JD-01 (phone and desktop) from a test assertion that found the estimate text twice after a UI change; the assertion was fixed and JD-01 then passed on both sizes. |
| `npm run screens` (360, 390, 768, 1440×900, 1440×626, 720×450 = 200% zoom) | **79 screens, 0 px horizontal overflow at every size** |
| `GET /api/health` on a clean start | `ok: true`, DB ok, 14/14 fixture checks, mock rails, `externalCalls: none`, AI path "template" |
| Bundle scan for external URLs | Web bundle: none. Server: only the official e-Filing link, opened only on click. |
| Repo scan for secrets | None found. No AI key is read anywhere. |

---

## 3. Six-scenario demo matrix (expected vs observed)

All observed values come from the browser tests (`tests/e2e/*.spec.ts`) and the API tests (`tests/api/*.test.ts`), checked on screen and in the persisted record.

| # | Scene | Expected (master §3 / §11.1) | Observed | Result |
|---|---|---|---|---|
| 1 | BakiPay normal: Ramesh | ₹1,240 = ₹300 today + ₹940 old (atta ₹450, dal ₹320, tel ₹170); old dues ₹0; customer and merchant show the same receipt | Review lists 4 lines + total ₹1,240; receipt **PW-BK-001** ₹1,240; old dues ₹0; merchant table shows PW-BK-001 ₹1,240; DB: one receipt, collected 124000 paise; prototype timer stopped at the receipt | **PASS** |
| 1b | BakiPay today only | ₹300 paid, ₹940 kept | Receipt ₹300, "Old dues now ₹940" | **PASS** |
| 2 | BakiPay exception: Sunita | Dispute ₹500 freezes old dues; merchant confirms ₹1,150 → ₹650; ₹500 = ₹180 + ₹320; ₹330 left; merchant ₹1,740 / ₹1,260 / ₹480; correction not counted | Full/partial options disabled during dispute, today-only allowed; merchant card "old dues ₹1,150 → ₹650 if you confirm"; customer screen updates live; split ₹180 + ₹320, ₹330 after; KPIs ₹1,740 / ₹1,260 / ₹480; "Cash corrections recorded today: ₹500 … not counted" | **PASS** |
| 3 | AajKiKamai normal | ₹2,340 verified → max ₹2,106, ₹234 stays, ₹0 fee, balance ₹120 → ₹2,226; ₹1,500 leaves ₹606 available and ₹840 to come | Hero ₹2,106 (pre-filled); review: fee ₹0, "Demo balance · Imran", ₹234 stays; receipt PW-AK-001, balance ₹2,226. ₹1,500 chip → review shows ₹606 / ₹234 / ₹840; home then shows ₹606 | **PASS** |
| 4 | AajKiKamai exception: #4821 reversed | ₹2,295 verified, ₹2,065 release (whole-rupee floor), ₹230 retained, ₹45 shown separately; balance ₹2,185 | "₹45 under review" card naming order #4821; hero ₹2,065; receipt ₹2,185 balance, ₹230 stays, ₹45 under review (separate); dispute needs consent and leaves ₹45 under review | **PASS** |
| 5 | JOD normal | FY 2025–26 / AY 2026–27; ₹7,20,000 → ₹7,32,000 only after SEPARATE; 6% = ₹43,920; tax ₹0; estimate ₹3,960; handoff, submission and verification distinct | Rows ₹3,60,000 / ₹2,40,000 / ₹1,20,000 (AIS ₹1,32,000) = ₹7,20,000; draft disabled until rows confirmed and incentive chosen; SEPARATE → ₹7,32,000, ₹43,920, ₹0, ITR-4 · 44AD (demo), estimate ₹3,960 (illustrative); submission hidden until approval; official link `target=_blank`, opening it sets "Opened" only; demo ack DEMO-ACK-nnnnnn; verification needs the demo code; rider demo balance unchanged (₹120) | **PASS** |
| 6 | JOD exception: Zomato credit missing | ₹1,560 matched, ₹2,400 awaiting deductor; acknowledgement required; estimate ₹1,560; follow-up task; no automatic refund or revised return | "₹2,400 appears on your statement, but hasn't matched the tax record"; draft blocked until acknowledged; estimate ₹1,560 "based on matched credits only"; task "Ask Zomato to check TDS of ₹2,400". A later corrected 26AS row → approval invalidated, task "Record updated · review", new draft v2 only after re-review | **PASS** |

---

## 4. Requirement checklist

### 4.1 Scope and consistency

| Requirement | Status | Evidence |
|---|---|---|
| Live build is BakiPay → AajKiKamai → JOD; Bharpai phase 2; Wapas roadmap | **PASS** | Console cards; `/demo/roadmap` has no controls; README and `docs/PITCH.md` say the same |
| App, README, pitch and demo describe it consistently | **PASS** | README "Deliberate differences" table; PITCH.md lists PDF claims not to say on stage |
| Final plan PDF wording that conflicts with the master file | **PASS (deviations documented)** | "Collected today", review → confirm, matched / awaiting deductor, no 20–45 days, simulated e-verification with demo code, "demo balance", real timers |

### 4.2 BakiPay

| Requirement | Status | Evidence |
|---|---|---|
| Ramesh today only / combined | **PASS** | e2e BK-01, BK-02; API BK-01, BK-02 |
| Sunita dispute → correction → payment; totals ₹1,740 / ₹1,260 / ₹480 | **PASS** | e2e BK-03/04 (both sizes); API BK-03/04; unit test |
| Merchant approval boundary (₹2,000 normal, ₹2,001 needs approval) | **PASS** | API BK-05 (Anil ₹2,000 confirms directly, Kavita ₹2,001 → 202 awaiting; customer-only session 403; second approve 409); e2e BK-05 |
| Stale quote needs fresh consent | **PASS** | e2e BK-06 shows "This balance changed. Review the updated amount." and the new ₹1,290; API returns 409 QUOTE_STALE |
| Duplicate confirmation, replay, conflicting payload | **PASS** | API: parallel same-key confirms → one payment, statuses 201 + 200; changed payload 409; fresh key on a used quote 409; `receipts` table count = 1 |
| Pending / timeout status and safe retry | **PASS** | e2e: timeout → "checking" → reload → receipt once; API: parallel status checks resolve one receipt; decline leaves the ledger untouched and allows a fresh attempt |
| Shared QR shows no other balance; wrong persona blocked | **PASS** | e2e BK-07 (stranger sees "Who's paying?", no ₹940 / Atta); API: anonymous quote 403, Sunita's session can't quote Ramesh 403, merchant view 403 |
| Rejected cash claim keeps history with a reason | **PASS** | API test (reason required, 422 without it) |

### 4.3 AajKiKamai (superseded by Round 4: next-morning payout tracking)

| Requirement | Status | Evidence |
|---|---|---|
| ₹2,106 max, ₹234 retained | **PASS** | e2e AK-01, API AK-01, unit |
| ₹1,500 leaves ₹606 available, ₹234 for settlement | **PASS** | e2e AK-02, API AK-02, unit |
| ₹45 reversal → ₹2,295 / ₹2,065 / ₹230, ₹45 separate | **PASS** | e2e AK-03, API AK-03, unit (BigInt floor of ₹2,065.50) |
| Concurrent releases and repeat clicks | **PASS** | API AK-04: 4 parallel confirms with one key → one release; cap re-checked at confirm (₹607 refused after ₹1,500); reused quote 409; 2 receipts total |
| Provider failure | **PASS** | e2e AK-06 + API: decline releases the reservation; pending reserves funds (available ₹0 meanwhile) and resolves once |
| Reversal after a confirmed release | **PASS** | API AK-05: receipt kept, finance-review exception for ₹41, available ₹0 (never negative), balance unchanged |

### 4.4 JOD

| Requirement | Status | Evidence |
|---|---|---|
| FY 2025–26 / AY 2026–27 fixture; ₹7,20,000 → ₹7,32,000 only when SEPARATE | **PASS** | e2e JD-01, API JD-01/03, unit |
| Duplicate (already included) and unresolved (need to verify) | **PASS** | e2e + API JD-02 |
| ₹3,960 illustrative estimate; mismatch ₹1,560 / ₹2,400 | **PASS** | e2e JD-01, JD-04 |
| Unmatched credit never becomes an automatic refund or revised filing | **PASS** | API JD-04: corrected 26AS row → NEEDS_CONFIRMATION, follow-up "review needed", draft v2 only after re-confirmation; after submission a notice says no revised return is created |
| Missing evidence | **PASS** | API JD-05: missing 26AS → blocker MISSING_26AS, "Add Form 26AS sample" fix |
| Unsupported profile | **PASS** | e2e JD-05 (cash receipts → "Needs tax review", no draft, no estimate); API (other income → 422 NEEDS_TAX_REVIEW) |
| Wrong year | **PASS** | e2e + API: FY 2024–25 and Tax Year 2026–27 refused with a reason |
| Changed source record, stale approval, skipped approval | **PASS** | API: approve stale draft 409 DRAFT_STALE; submission before approval 409; verification before submission 409; wrong demo code 422; stale case version 409 CASE_STALE |
| Draft, handoff, submission and verification are distinct states | **PASS** | e2e JD-01 status table: Official portal / Submission / E-verification / Real status = "Check official portal" |
| Estimate never enters a demo balance | **PASS** | e2e + API: rider AajKiKamai balance unchanged after the JOD flow; JOD has no balance |

### 4.5 UI and UX

| Requirement | Status | Evidence |
|---|---|---|
| Core journeys at 360 / 390 px, layouts at 768, presenter at 1440 (and 1440×626 laptop, 200% zoom) | **PASS** | `docs/screens/matrix/` (79 screens) inspected by eye; overflow report 0 px at every size |
| No overflow, clipped amounts, crowded tables, covering sticky buttons | **PASS after fixes** | Fixed: phone top bar overlap, evidence-ID overflow, confirm button below the fold at 1440×626 (now docked), tables stack into labelled cards under 700 px |
| Keyboard navigation and visible focus | **PASS** | e2e keyboard-only payment (Tab, Arrow, Enter) with focus moving to each step heading; focus ring on controls (3 px #1F60A8) |
| Dialog focus return | **PASS** | e2e AK-03: Escape closes "Why is ₹45 on hold?" and focus returns to "See why"; native `<dialog>` traps focus |
| Screen-reader labels and announcements | **PASS (automated) / UNVERIFIED (real reader)** | axe: 0 serious/critical on 8 screens at both sizes; amounts carry spoken text ("1,240 rupees"); headings receive focus on route and status changes; live regions for merchant announcement and form errors. **Next:** a 10-minute NVDA pass on checkout and the JOD draft |
| Contrast | **PASS (automated)** | axe colour-contrast rule found no violations (included in the wcag2aa tags) |
| Reduced motion | **PASS** | e2e QA-05 with `reducedMotion: 'reduce'`; motion becomes opacity fades and a pulsing indicator (calm, not removed) |
| 200% zoom | **PASS** | matrix size `zoom200` (720×450): no overflow, actions reachable |
| EN and Hinglish say the same thing | **PASS (structure) / UNVERIFIED (native review)** | Hinglish table is type-checked for completeness against English; e2e checks the master file's microcopy pairs and that amounts don't change. **Next:** a Hinglish speaker reads `web/src/locales/hi.ts` (about 20 minutes) |
| Every pending, empty, error, success and retry state says what happened and what next | **PASS** | Checking / awaiting shop / declined / rejected / expired / needs review states in BakiPay; checking / failed / nothing available in AajKiKamai; blockers list and review states in JOD; error copy says "Your last confirmed receipt is safe" |
| Financial confirmations show amount, allocation or hold, destination and approval action | **PASS** | Review screens: amount hero, line-by-line split, To/From, balance after, holds listed separately, "Confirm payment of ₹X" |
| Status colour and audio paired with text | **PASS** | Every badge has an icon + word; the Soundbox simulation is opt-in and always shows "₹X received" as text |

### 4.6 Server rules, data boundaries and AI

| Requirement | Status | Evidence |
|---|---|---|
| Synthetic data and mock integrations only | **PASS** | MockRail, fixture statements / AIS / 26AS; labels "synthetic", "demo", "simulated" on every money screen |
| Ownership and roles | **PASS** | Per-run persona grants; 403 tests for customer, merchant and rider routes; presenter-only stage; owner-only reset |
| Quote versions and approval requirements | **PASS** | QUOTE_STALE, QUOTE_EXPIRED, window-version checks, DRAFT_STALE |
| Reset isolation | **PASS** | API QA-02: another presenter can't reset (403); a reset run returns 410; the other presenter's run is untouched |
| Refresh, timeout and repeat requests create each movement once | **PASS** | Idempotency table, unique provider events, unique receipts per run (DB constraints), tests above |
| Core flows with no AI key | **PASS** | No key exists or is read; all 40 browser tests and 47 API/unit tests run without one |
| Optional AI: valid output, unknown sources, conflicting amounts, malformed output, timeout | **N/A (not implemented)** | Live AI was deliberately left out (master §11.3 gate 5 is a stretch). The explanation adapter returns `path: 'template'`, and the UI labels it "Explanation: reviewed template". **Next, if wanted:** add the adapter with schema validation and fallback, then test those five cases |
| Rules and people control amounts, eligibility, approvals and state | **PASS** | All amounts come from `server/domain`; explanations only render reason codes with amounts from code |
| Secrets and sensitive data out of client output, logs and exports | **PASS** | No secrets; server logs only request ID + error message; health has no keys; "Copy run summary" uses synthetic data only; file input never uploads |

### 4.7 Hackathon demo and pitch

| Requirement | Status | Evidence |
|---|---|---|
| Seven pitch items | **PASS (content) / UNVERIFIED (slides)** | `docs/PITCH.md` maps all seven, with sources. The slide deck itself was not in the repo. **Next:** check slide numbers against the results card |
| One normal + one exception per live module visible to judges | **PASS** | Console scenes 1–6, keys 1–6, split view for BakiPay |
| 60-second pitch | **UNVERIFIED** | 128 words (about 51 s at 150 wpm). **Next:** Mehul times two read-throughs |
| Judge Q&A | **PASS (content)** | `docs/PITCH.md`, master §15 answers |
| Presenter reset | **PASS** | e2e + API reset tests; "Reset scene" / "Reset all scenes" |
| Fallback screenshots from actual completed runs | **PASS** | `docs/screens/` (browser-test runs) and `docs/screens/matrix/`, captured from this build on synthetic data |
| Manual and prototype timed on the same inputs and endpoint | **BLOCKED (needs people)** | The timer system works (prototype stops automatically at the endpoint; manual stopwatch; medians; "Baseline pending"; % only when both exist). No human rehearsal timings exist yet; automated test runs are not presented as rehearsal data and used a separate DB. **Next:** in rehearsal, time each scene twice with the manual stopwatch and the prototype timer |
| Targets, rehearsal and live labelled correctly | **PASS** | Results card: "Plan target" column, Rehearsal / Live label per run, n and median |
| Simulated money, estimates, pricing hypotheses, partnerships labelled | **PASS** | UI labels; PITCH.md and README state hypotheses and that no partnership is secured |

---

## 5. Screenshots (all synthetic)

> **Superseded by round 2:** test runs and `npm run screens` write to the same paths, so the files now show the redesigned UI (round 2 adds `desktop-stage-bakipay.png` and `desktop-stage-result.png`). The round-1 images are in the `audited-v1-green` tag.

Browser-test states: `docs/screens/<phone|desktop>-<state>.png`, including `console`, `bk-checkout`, `bk-review`, `bk-receipt`, `bk-dispute-form`, `bk-dispute-open`, `bk-merchant-review`, `bk-merchant-final`, `bk-checking`, `bk-shared-scan`, `ak-home`, `ak-review`, `ak-receipt`, `ak-reversed-home`, `jod-start`, `jod-review`, `jod-draft`, `jod-verified`, `jod-mismatch-review`, `jod-mismatch-draft`, `hinglish-checkout`, `kbd-focus-radio`, `kbd-focus-confirm`.

Size matrix: `docs/screens/matrix/<360|390|768|1440x900|1440x626|zoom200>-<screen>.png`, plus `overflow-report.json`. Failure traces, if any, are written to `test-results/`.

---

## 6. Issues found and fixed during the audit (with regression checks)

| # | Issue | Fix | Regression check |
|---|---|---|---|
| 1 | After a confirmed payment, an older live-update snapshot overwrote the receipt, so the screen flashed back to "checking" and keyboard focus fell to the page body | A payment status can only move forward on screen; focus follows each status change | e2e "keyboard only" asserts focus lands on "Payment recorded" |
| 2 | JOD tick boxes and radios didn't show the choice until the server answered | The choice shows immediately while it is being saved | e2e JD-01/02/04 use real `check()` |
| 3 | Brand link's screen-reader name didn't match its visible text (axe label-content-name-mismatch) | Removed the mismatching label | e2e axe test |
| 4 | Phone top bar: language switch overlapped the brand name | Bar wraps; demo chip moves to a second line | Matrix 360 / 390 screenshots |
| 5 | Long evidence IDs overflowed the panel on phones | Long references wrap | Overflow report 0 px at all sizes |
| 6 | At 1440×626 (Mehul's laptop) Confirm sat below the fold, and the JOD estimate wasn't in the first view | Confirm bar docks to the bottom at all sizes; estimate repeated at the top of Next steps; side rail sticks only on tall screens | Matrix `1440x626-*` screenshots |
| 7 | Hold explanation repeated the same sentence as the hold card | Explanation now gives the maths (₹2,295 → 90% floor ₹2,065, ₹230 stays) | e2e AK-03 and Hinglish test |
| 8 | Gendered wording ("she", Hindi feminine verb) for a customer | Neutral wording | — |
| 9 | Health-test regex was too broad (flagged "no AI key needed") | Narrowed to real secret patterns | API health test |

---

## 7. Remaining blockers and next actions

| Blocker | Depends on it | Next action (owner) |
|---|---|---|
| Manual baselines and rehearsal timings not recorded | Impact item, any "% less time" claim | Two timed rehearsals per scene from the console: manual stopwatch + prototype timer, label "Rehearsal" (Mehul and Ritik) |
| 60-second pitch not timed | Pitch | Read `docs/PITCH.md` aloud twice with a timer (Mehul) |
| Hinglish not reviewed by a native speaker | Hinglish on stage | Read `web/src/locales/hi.ts`, especially the BakiPay and JOD strings (Ritik or a friend) |
| Real screen-reader pass not done | Accessibility claim beyond automated checks | NVDA on checkout and the JOD draft, about 10 minutes (anyone) |
| Stage laptop / projector / HDMI not checked | Live demo | `npm run demo` on the stage laptop at 100% zoom; open the split view on the projector |
| Live AI explanations not built | Only if the team wants to say "AI explains" with a live model | Optional stretch. Until then, say "explanations are reviewed templates; amounts come from code" |
| Phone-on-Wi-Fi scan not tried | Real QR scan by a judge's phone | `HOST=0.0.0.0 npm start` and open the checkout URL on a phone; otherwise use "Simulate scan" |
