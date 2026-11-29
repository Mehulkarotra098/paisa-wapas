# Paisa Wapas — pitch, stage lines and judge Q&A

This file keeps the deck, the spoken pitch and the live demo saying the same thing. The wording follows the master build file (§3, §14, §15, §16), which corrects the final plan PDF.

**Live build:** BakiPay → AajKiKamai → JOD, three fintech journeys on synthetic data with simulated money.
**Roadmap:** Bharpai (shop insurance claims, phase 2, our key next direction) and Wapas (payment issue tracking). Neither has live controls.

## The seven pitch items (in the order the brief asks)

| # | Item | What to show / say | Source or status |
|---|---|---|---|
| 1 | Title and track | Paisa Wapas · Team Akshar · Track 2, AI-Powered Financial Journeys | — |
| 2 | Problem | Money people can prove is theirs gets stuck at three points on one street: udhaar at the shop, earned wages waiting for a payout, and TDS that only comes back through a filed return. Numbers you can say: "30.2% of households owed money to a local shop in CEDA's analysis of Sep–Dec 2022 survey data" and "NITI Aayog estimated 7.7 million gig workers in 2020–21, and projects 23.5 million by 2029–30." | CEDA (S05) and NITI Aayog 2022 (S06), with year and scope stated |
| 3 | Solution walkthrough | The six live scenes on the stage at `/stage`: BakiPay · AajKiKamai · JOD tabs, each with a Normal / Exception toggle (see the README click paths). The `/demo` console holds setup, timers and test controls. | Built and tested (see `docs/AUDIT.md`) |
| 4 | Tech stack | React 18 + TypeScript + Vite, Node 22 + Express, SQLite. **Code computes, templates explain, the person approves.** Mock UPI and payout rail, synthetic platform statements, synthetic AIS / 26AS, simulated submission and e-verification. No AI key is needed. Explanations are reviewed templates filled with amounts from code. | Built |
| 5 | USP (as a hypothesis) | "We act on a record people already have, at the moment it matters: checkout, payout, filing. And we show what is still unresolved instead of hiding it." | Hypothesis to test against existing khata, earned-wage and filing tools |
| 6 | Impact | The **Result tab** on `/stage` (detail at `/demo/results`): real prototype timings and manual baselines on the same sample task and endpoint. Say the actual run count and medians. Where there's no manual baseline, say "baseline pending". Until all three are measured, the band shows "22 seconds + 8 seconds + 4 minutes." labelled as targets. | Measured live, or pending. Plan figures (22 s, ~8 s, ~4 min) are targets only. |
| 7 | Business model | Hypotheses to test: optional merchant tools at ₹149/month, a platform-paid ₹2 per successful early settlement, ₹99 per guided return. Free to try for the shop and the rider in a pilot. Every partner is needed, none is secured. | Hypotheses (§13.1) |

## 60-second pitch (master §14.3, about 130 words, roughly 50–55 s at a calm pace)

> I'm Mehul from Team Akshar. On one street in Mumbai, Sharma tracks old customer dues, and Imran earns across delivery apps. Both have records. The hard part is turning those records into the right next step.
>
> BakiPay shows today's bill and old dues in one checkout, and gives the customer a choice. AajKiKamai shows verified earnings, what Imran can release in this demo, and what is still under review. JOD compares his payout statements with tax records so he can check a return before filing it himself.
>
> Across all three journeys, AI explains the evidence, the software checks the numbers, and the person approves the action. We time the same task manually and in the prototype. Bharpai is our next journey for shop insurance. This is Paisa Wapas.

Delivery has **not** been timed yet. Time it in rehearsal and add one measured number only after it is on the results card.

If the team keeps its tagline ("We don't lend you money. We return the money that is already yours."), say it as a brand line, not a feature claim. JOD's refund is an estimate the department decides.

## Stage lines (master §14.2)

Run from `http://localhost:4173/stage`. Each line goes with the tab and case named in the README click paths.

| Scene | Line |
|---|---|
| Opening | "On one Mumbai street, the same problem shows up three ways. People can see what they're owed, but getting to the next step takes work." |
| BakiPay normal | "₹1,240 is the payment. ₹940 of it clears old dues." |
| BakiPay exception | "Sunita's past cash payment is recorded before the total changes." |
| AajKiKamai normal | "₹2,106 is available in this fixture. ₹234 stays for the scheduled settlement." |
| AajKiKamai exception | "The ₹45 reversal has its own status. We show it separately and recalculate the amount available." |
| JOD normal | "The rider can see which statement supports each number and review it before filing." |
| JOD exception | "That credit needs confirmation before the rider includes it." |
| Close | "The same pattern can help a shop owner prepare an insurance claim. The live prototype shows the three journeys we measured." |

## Claims from the final plan PDF not to say on stage

These appear in `paisa-wapas-final-plan.pdf` but are unsourced, unmeasured or overstated (master §3, §4.2, §16):

- "48.2% of small-business bills are unpaid at billing, median 30 days"
- "Every platform pays weekly"
- "Instant loan apps at 12–45% a year"
- "Filing takes 4–5 hours over 2–3 days plus ₹999 to a CA" (and "3 min 40 s", "6 days", until measured)
- "22 seconds / 8 seconds / 4 minutes" stated as results before they are timed
- "Refund arrives in 20–45 days" or "₹1,560 now + ₹2,400 queued = ₹3,960"
- "Refyne lends through NBFCs and charges a flat fee per withdrawal, per platform" (describe offerings one by one, from their own pages)
- "EasyReturn does not read statements / reconcile / hold" (unverified competitor claim)
- "The only pitch that returns money instead of lending it" (uniqueness claim)
- "Paytm earns … lending data" or any implied Paytm partnership, or a "Paytm float" for Wapas
- "Dispute filed with GPS and drop proof" (the demo uses consented, synthetic evidence references only)

## Judge Q&A (master §15, each answer under 30 s)

| Question | Answer |
|---|---|
| Is this an insurance project? | Our Track 2 demo shows three fintech journeys. Bharpai is our insurance roadmap for shop claims, specifically evidence and policy understanding. We're showing only what we built. |
| Why do these belong together? | They all start with a record people already have. We turn it into a clear decision, ask the user to approve it, and show the outcome or the unresolved item. |
| Why isn't BakiPay just a digital khata? | Existing products already track dues and collect payments. Our hypothesis is that setting the old and current split at checkout, with a visible dispute path, improves this particular journey. We test that with identical tasks. |
| Does BakiPay force repayment? | No. The customer can pay today only. They see the old balance, its items and each allocation before approving. A disputed portion goes into review and can't be collected. |
| Why AI? | To read and explain evidence where the decision is made. JOD points to a probable separate incentive or asks why a tax credit is missing. Amounts and decisions are gated by rules and explicit confirmation. In this build the explanations are reviewed templates, so it runs with no AI key. |
| What if AI guesses? | An unsupported source or amount gets a review state. The server owns amounts and eligibility. No model output can change a number. |
| Is AajKiKamai a loan? | The prototype assumes verified, platform-funded settlement and moves only simulated balances. A live product would need contracts, funds-flow validation and a regulatory assessment specific to the structure. |
| What if a payout is reversed? | We mark the reversed entry separately, recompute the available amount before release, and send any after-release change to finance review without debiting the rider. |
| Can JOD file today or promise a refund? | No. JOD prepares a draft and hands the rider to the official portal. Our submission and verification screens are explicitly simulated. The department handles any actual refund. |
| What if credits and records disagree? | We show the matched ₹1,560 separately from the unresolved ₹2,400 and direct the rider to the deductor. The draft uses matched credits only, after the rider acknowledges it. |
| Differentiation versus Refyne or ClearTax? | We're testing a different starting workflow: multi-platform evidence before the rider confirms a release or a tax figure. Published alternatives already overlap, so the comparison is part of our pilot. |
| Who pays? | The pilot tests optional merchant tools, an operator-paid settlement fee and ₹99 for guided tax preparation. Each price is a hypothesis. |
| What have you measured? | Give the actual run count, endpoint and raw times from the results card, and say which runs were rehearsal and which were live. |
| What stops someone copying this? | Brand, original code, private integrations and reconciliation tooling, and partner implementation. A patent would need separate review of a specific technical mechanism. |
| What is the first real launch? | A narrow pilot with one user type and a repeat problem, with partners only once we have authorisation and evidence that people want it. |
