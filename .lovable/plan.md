# Remove the stops and slowdowns in investor onboarding

## What the check found (read-only, all funds, today)

Counts exclude test, removed, merged and finished investments.

1. Most investors were never asked to finish.
   - 554 investments are still unfinished. 493 of them have no investor account.
   - 472 of those 493 have never been sent an email from the platform, and 75 have no email address on file.
   - 337 of them already have money recorded, so the fund is waiting on paperwork from people who do not know anything is owed.
   - These came in through imports and signed-paper loading, which by design send nothing. There is no single action for a manager to invite everyone who still owes something.

2. The same three items block almost everyone.
   - Tax form: 503 investments. Identity check: 489. Tax classification: 439.
   - Company and trust investors also owe owner details (145) and the business check (133).
   - Among investors who do have an account, the tax form (28), tax classification (23), owner details (20) and business check (15) are the top unfinished items, idle 16 to 19 days on average.

3. Work lists show hundreds of items that no longer exist.
   - 179 open "accept subscription" items (151 on fund managers, 28 on Harmonious) are left over from an older rule. Acceptance is automatic now and nobody can act on them.
   - 144 open "screening" items on Harmonious are left over the same way. Only 16 screening items are really open today.
   - Operations lists and fund counts read these leftovers, so real stuck work is buried.

4. Real items still waiting on Harmonious.
   - 11 screenings (average 10 days) and 31 over or under funding issues (oldest from mid November) hold investors who have done their part.
   - The manager authority approved earlier covers these, but it is in preview only and not published.

5. Slowdowns.
   - The Operations work list reads several whole tables every time it loads. Those reads have run about 25,000 times each and are the largest share of database time.
   - 362 of 626 saved investor progress summaries are more than 7 days old, so fund dashboards can show out-of-date progress.

6. Smaller signs of friction.
   - 6 investors opened their invitation and never created an account.
   - 5 investors with accounts started the questionnaire and did not submit it.
   - 14 identity checks have sat unfinished or in review for more than 7 days.
   - No sign-in failures and no screen errors were recorded in the last 7 days.

## What will be built

### Step 1: Clear the leftover items (no investor affected)
- Re-run the current rules for every unfinished investment so leftover "accept subscription" and "screening" items close and the lists show only real work.
- Make the regular progress refresh also close leftover items, so they cannot build up again.
- Before and after counts reported; nothing about approvals, signatures or money changes.

### Step 2: One "Invite everyone who still owes something" action
- On the fund's What's left list, a manager sees how many investors have never been emailed and how many have no email.
- One button sends each of them their personal link, with a preview of who will be emailed and a confirmation first. Nothing is sent automatically.
- Investors with no email are listed separately with a place to add it; adding it sends the invitation at once (existing rule).
- Uses the existing personal-link sender, recipient checks and duplicate protection.

### Step 3: Make the three common items quick for the investor
- Walk the investor path as an investor on phone and desktop for an individual, a company and a trust, and record every place where the next step is unclear, disabled without a reason, or asks again for something already given.
- Fix each one found. Known targets: tax form and tax classification answered together in one short step; saved answers kept if the investor leaves or is signed out; owner details and business check shown as one guided step for companies and trusts; a plain reason and a next button wherever something is waiting.
- Check that questionnaire answers are saved as the investor goes, not only on submit, and fix it if not.

### Step 4: Nothing waits silently
- An investor who opened the link but did not create an account, or started and stopped, appears on the manager's What's left list with a "Send reminder" action.
- Identity checks unfinished for 7 days show the investor a "Start again" choice and show the manager a reminder action.
- Screenings and funding issues that a manager can settle read "Fund manager or Harmonious" everywhere, with the action on the manager's screen.

### Step 5: Speed
- Find which screens trigger the Operations work list reload and how often, then make it read only the rows it needs.
- Refresh out-of-date progress summaries in the background in small batches so dashboards are current without slow loads.
- Measure load time before and after.

### Step 6: Checks
- Rule tests for: leftover items close; bulk invite never emails twice, never emails removed or finished investors, and respects turned-off invitations; reminders only go to the recorded address.
- Fictional walkthroughs on phone and desktop for individual, company and trust investors from invitation to "nothing left to do".
- No real emails sent during the work. Nothing published until you ask.

## Not changing
- 15 minute sign-out for investors and managers.
- Identity, screening, signature, approval and money safeguards.
- Imports stay silent; invitations are sent only when a manager presses the button.

## Technical details
- Leftovers: `investment_readiness_tasks` rows with `rule_version = readiness-v1` remain `open` because the light summary refresh (`saveReadinessSummary`) does not run `readinessTaskPlan`. Fix by running full `reconcileInvestmentReadiness` in batches, and resolving tasks in the stale-row refresh used by the Ops Funds dashboard.
- Readers of open tasks: `ops-command.server.ts`, `ops-funds.server.ts`, `readinessQueue` in `investor-onboarding.server.ts`, `fund-work.functions.ts`.
- Bulk invite: new exact-fund-authorized server function over the existing personal-link sender (`createInvestorAndInvite` path / `sendOnboardInvitationEmail`), using managed idempotency keys; surfaced through `whats-left-model.ts`.
- Speed: `ops-work-queue.server.ts` (lines 108 and 916 read `ledger_books` and `offerings` without filters; similar reads of `investor_applications`, `investment_profiles`, `contract_terms`). Confirm the caller and polling source first (`approval-alerts.server.ts`, `ops-work-queue.functions.ts`, 60 second attention polling in `client-notification-bell.tsx`), then scope the reads.
- Investor path: `investor-onboarding-journey.tsx`, `onboard.i.$onboardingId.tsx`, `investor.tax.tsx`, `account-kyc-gate.tsx`; step logic stays in `investor-journey-model.ts` and `investment-readiness.ts`.
- Publishing the already built manager authority (preview only) is a separate decision.
