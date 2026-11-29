# Paisa Wapas — pitch, stage lines and judge Q&A

This file keeps the deck, the spoken pitch and the live demo saying the same thing. The source of truth is the newer master file `D:\PAISA-WAPAS-MASTER-BUILD (1).md` (29 Nov, 14:44). Where its pitch copy uses unsourced figures or overstates a result, this file uses the corrected wording from the earlier research-checked master (§3, §14, §15, §16).

**Live build:** BakiPay → AajKiKamai → JOD, three fintech journeys on synthetic data with simulated money. JOD ends with **Raksha**, the insurance moment: part of the estimated refund can become an accident cover (demo insurer).
**Roadmap:** Bharpai (shop insurance claims, phase 2) and Wapas (payment issue tracking). Neither has live controls.

## The seven pitch items (in the order the brief asks)

| # | Item | What to show / say | Source or status |
|---|---|---|---|
| 1 | Title and track | Paisa Wapas · Team Akshar · Track 2, AI-Powered Financial Journeys | — |
| 2 | Problem | Money people can prove is theirs gets stuck at three points on one street: udhaar at the shop, earned wages waiting for a payout, and TDS that only comes back through a filed return. Numbers you can say: "30.2% of households owed money to a local shop in CEDA's analysis of Sep–Dec 2022 survey data" and "NITI Aayog estimated 7.7 million gig workers in 2020–21, and projects 23.5 million by 2029–30." | CEDA (S05) and NITI Aayog 2022 (S06), with year and scope stated |
| 3 | Solution walkthrough | The six live scenes on the stage at `/stage`: BakiPay · AajKiKamai · JOD tabs, each with a Normal / Exception toggle, and Raksha at the end of JOD (see the README click paths). The `/demo` console holds setup, timers and test controls. | Built and tested (see `docs/AUDIT.md`) |
| 4 | Tech stack | React 18 + TypeScript + Vite, Node 22 + Express, SQLite, and an LLM (Claude through the official Anthropic SDK). **Code computes every rupee, the AI writes the words, the person approves.** Five AI lines only; each has a 3-second timeout and a canned fallback, and any amount the model writes must match the engine or the line is discarded. Mock UPI (2-second success) and payout rail, synthetic platform statements, synthetic AIS / 26AS, simulated submission and e-verification, demo insurer. | Built. Live model only when `PW_AI=live` with a key; the public link has no key, so it runs the prepared lines and labels them "Suggestion · Prepared from your records" (never "AI"). Say which mode ran (the screen shows it). |
| 5 | USP (as a hypothesis) | "We act on a record people already have, at the moment it matters: checkout, payout, filing. And we show what is still unresolved instead of hiding it." | Hypothesis to test against existing khata, earned-wage and filing tools |
| 6 | Impact | The **Result tab** on `/stage` (detail at `/demo/results`): real prototype timings and manual baselines on the same sample task and endpoint. Say the actual run count and medians. Where there's no manual baseline, say "baseline pending". Until all three are measured, the band shows "22 seconds + 8 seconds + 4 minutes." labelled as targets. | Measured live, or pending. Plan figures (22 s, ~8 s, ~4 min) are targets only. |
| 7 | Business model | Hypotheses to test: optional merchant tools at ₹149/month, a platform-paid ₹2 per successful early settlement, ₹99 per guided return, and Raksha covers priced at ₹999 (₹10 lakh) / ₹499 (₹5 lakh) based on published tiers. Free to try for the shop and the rider in a pilot. Every partner is needed, none is secured. | Hypotheses; Raksha prices are not quotes |

## Raksha — the insurance moment inside JOD (honest wording)

On the JOD success screen, after the demo e-verification: "Keep it in your bank, or turn ₹999 of it into a ₹10 lakh accident cover for Ammi. The rest, ₹2,961, goes to your bank." Tap **Protect Ammi — ₹999** → confirm → "₹10 lakh cover active for Ammi (demo)." and "₹2,961 lands in your bank if the refund is approved."

- Say "demo insurer, not real". No insurer partnership exists.
- ₹999 and ₹499 are pricing hypotheses anchored on published tiers, not quotes.
- The refund is an illustrative estimate the department decides. In a real product the premium is taken only when a refund is paid.
- Exception (26AS lags): ₹5 lakh cover for ₹499 now, ₹1,061 to bank if approved; the upgrade to ₹10 lakh (₹500 more, ₹1,900 more to bank, total ₹2,961) is **queued** for when the ₹2,400 is confirmed and claimed. It is not free and not automatic.
- Stage line (adapted from master §8): "Imran's refund estimate was ₹3,960 he didn't know about. In a few taps, part of it can become a cover for his Ammi — the first insurance his family has had. The insurer here is a demo."

## 60-second pitch (vetted version, 128 words, about 51 s at a calm pace)

> I'm Mehul from Team Akshar. On one street in Mumbai, Sharma tracks old customer dues, and Imran earns across delivery apps. Both have records. The hard part is turning those records into the right next step.
>
> BakiPay shows today's bill and old dues in one checkout, and gives the customer a choice. AajKiKamai shows Imran which of yesterday's payouts have landed, which bank account each platform will pay, and which one needs a check. JOD compares his payout statements with tax records so he can check a return before filing it himself.
>
> Across all three journeys, AI explains the evidence, the software checks the numbers, and the person approves the action. We time the same task manually and in the prototype. Bharpai is our next journey for shop insurance. This is Paisa Wapas.

Keep this vetted version. The new master's §15.1 pitch says "collects it in 22 seconds", "files in four minutes" and states the refund as a result, which are unmeasured or untrue for this build. If the team wants Raksha in the 60 seconds, swap the Bharpai sentence for: "And JOD's refund estimate can become an accident cover for his mother, through a demo insurer."

Delivery has **not** been timed yet. Time it in rehearsal and add one measured number only after it is on the results card.

**Tagline rule:** "We don't lend you money. We return the money that is already yours." is a brand line, not a feature claim. Say it last, once. JOD's refund is an estimate the department decides.

## Stage lines (earlier master §14.2)

Run from `http://localhost:4173/stage`. Each line goes with the tab and case named in the README click paths.

| Scene | Line |
|---|---|
| Opening | "On one Mumbai street, the same problem shows up three ways. People can see what they're owed, but getting to the next step takes work." |
| BakiPay normal | "₹1,240 is the payment. ₹940 of it clears old dues." |
| BakiPay exception | "Sunita's past cash payment is recorded before the total changes." |
| AajKiKamai next morning | "₹2,340 expected, ₹1,480 confirmed in Bank A. CG says sent; that isn't credited yet. XYZ's window passed, so we check — late isn't failed." |
| AajKiKamai Bank B | "₹600 landed in Bank B — that's his loan account, so it never counts, even though CG is also ₹600." |
| AajKiKamai tonight (optional) | "If Zomato offers it, ₹1,000 tonight; tomorrow's Zomato payout drops to ₹480, and nothing else changes." |
| JOD normal | "The rider can see which statement supports each number and review it before filing." |
| JOD exception | "That credit needs confirmation before the rider includes it." |
| Raksha | See the Raksha section above. |
| Close | "The same pattern can help a shop owner prepare an insurance claim. The live prototype shows the three journeys we measured." |

## Claims not to say on stage

These appear in the final plan PDF or the new master file (§3, §4, §8, §12, §15), but are unsourced, unmeasured or overstated:

- "48.2% of small-business bills are unpaid at billing, median 30 days" (BillClap)
- "Every platform pays weekly"
- "Instant loan apps at 12–45% a year", "payday loans over 300% APR", "a lost working day (~₹900)"
- "Filing takes 4–5 hours over 2–3 days plus ₹999 to a CA" (and "3 min 40 s", "6 days", until measured)
- "22 seconds / 8 seconds / 4 minutes" stated as results before they are timed, or "files in four minutes"
- "Refund arrives in 20–45 days (avg 35 days)" or "₹1,560 now + ₹2,400 queued = ₹3,960"
- "Filed on the official portal" (the demo records a simulated submission only)
- Raksha "cover active" without "(demo)", "₹2,961 lands in your bank" without "if the refund is approved", or "upgrade free"
- Merchant and UPI scale numbers (4.4–4.8 crore merchants, 16 billion merchant payments a month, 885 million QR codes), the Wharton "30%+ of revenue / 78% exclusive" and vendor credit-book estimates, unless the team has the original source open
- "Refyne lends through NBFCs and charges a flat fee per withdrawal, per platform" (describe offerings one by one, from their own pages)
- "EasyReturn does not read statements / reconcile / hold" (unverified competitor claim)
- "The only pitch that returns money instead of lending it" (uniqueness claim)
- "Paytm earns … lending data", "Paytm-native" as if integrated, or any implied Paytm partnership, or a "Paytm float" for Wapas
- "Dispute filed with GPS and drop proof" (the demo uses consented, synthetic evidence references only)

## Judge Q&A (each answer under 30 s)

| Question | Answer |
|---|---|
| Is this an insurance project? | Our Track 2 demo shows three fintech journeys. Insurance appears at the end of JOD as Raksha, where part of a refund estimate can become a cover, with a demo insurer. Bharpai is our insurance roadmap for shop claims. We're showing only what we built. |
| Why do these belong together? | They all start with a record people already have. We turn it into a clear decision, ask the user to approve it, and show the outcome or the unresolved item. |
| Why isn't BakiPay just a digital khata? | Existing products already track dues and collect payments. Our hypothesis is that setting the old and current split at checkout, with a visible dispute path, improves this particular journey. We test that with identical tasks. |
| Does BakiPay force repayment? | No. The customer can pay today only. They see the old balance, its items and each allocation before approving. A disputed portion goes into review and can't be collected. |
| Why AI? | To write the one line that helps a person decide: the suggestion, the dispute explanation, what was released and why, what didn't match. The model writes words only. Every amount it mentions is checked against the engine, and a canned line takes over if it is slow, wrong or offline. |
| What if AI guesses? | A line with an amount the engine didn't compute is thrown away and the canned line is shown. The server owns amounts and eligibility. No model output can change a number. |
| Is AajKiKamai a loan? | No. The main journey is tracking: what each platform owes, where it will land, and what has landed. The optional early release is part of the rider's own next-day payout, offered only where the platform supports it, and in the prototype it moves only simulated balances. A live product would need platform contracts and a regulatory assessment. |
| How do you know a credit is the payout? | Only when the payout reference, the account the platform confirmed and the amount all match. Amount alone never counts: a ₹600 loan credit in Bank B or a ₹600 UPI from a friend stays out of the total. "Sent" is shown separately from "Credited". |
| What if a payout is late? | A passed window prompts a status check with the platform. It doesn't mean the transfer failed, and we don't say it did. |
| Can JOD file today or promise a refund? | No. JOD prepares a draft and hands the rider to the official portal. Our submission and verification screens are explicitly simulated. The department handles any actual refund. |
| What if credits and records disagree? | We show the matched ₹1,560 separately from the unresolved ₹2,400 and direct the rider to the deductor. The draft uses matched credits only, after the rider acknowledges it. |
| Is Raksha a real policy? | No. It's a demo insurer. The prices are hypotheses from published tiers, and in a real product the premium would come out of a refund only once it is paid. |
| Differentiation versus Refyne or ClearTax? | We're testing a different starting workflow: multi-platform evidence before the rider confirms a release or a tax figure. Published alternatives already overlap, so the comparison is part of our pilot. |
| Who pays? | The pilot tests optional merchant tools, an operator-paid settlement fee, ₹99 for guided tax preparation and a cover premium. Each price is a hypothesis. |
| What have you measured? | Give the actual run count, endpoint and raw times from the results card, and say which runs were rehearsal and which were live. |
| What stops someone copying this? | Brand, original code, private integrations and reconciliation tooling, and partner implementation. A patent would need separate review of a specific technical mechanism. |
| What is the first real launch? | A narrow pilot with one user type and a repeat problem, with partners only once we have authorisation and evidence that people want it. |
