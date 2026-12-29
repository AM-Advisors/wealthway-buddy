# Give fund managers full insight and self service for investor onboarding

## What the check found

Fund managers already have, on their own fund:
- A "What's left" list and "To dos across investors" on the Investors screen, a step history, and "Invite everyone who still owes something".
- Emails when an investor's status changes, when an investor is blocked at Verification, Signing or Funding instructions, and optional progress emails.
- Authority to clear investor checks, review distributions, confirm bank details, release holds and record payments.

What is missing:
- The stalled investors list (who stopped, on which step, for how long) is visible to Harmonious only. Managers have no version of it.
- Progress emails only report steps that were completed, and they are off unless the manager turns them on. Nothing tells a manager that an investor has gone quiet or that an item is waiting on the manager.
- Lists name the step that is open, but do not explain how to finish it, who can finish it, or what the investor sees.
- When an item is waiting on Harmonious, the manager sees the label but not how long it has waited or what happens next.
- Alerts arrive by email only. There is no single place in the manager's screens showing what changed since they last looked.
- A manager cannot nudge one investor about one specific missing item from the list. The only choices are the full invitation or the bulk invitation.

## What will be added

### 1. Investor progress board for each fund
One screen on the fund's Investors tab that answers "where is everyone?"
- Every investor in one row: current step, who it is waiting on (investor, you, Harmonious), days since the last movement, and the single next action.
- Filters: Needs you, Waiting on investor, Stalled, Waiting on Harmonious, Ready to close, No account yet, No email on file.
- Counts at the top that open the matching filter.
- Stalled uses the same rule Harmonious already uses, limited to the manager's own fund.

### 2. "How to finish this" on every open item
Each open item opens a short plain explanation:
- What it is and why it is needed.
- Who can complete it.
- The exact steps, with one button that goes straight to the place to do it.
- What the investor sees on their side, so the manager can guide them by phone.
- What happens after it is done.
Covers identity check, company or trust check, owners, tax form, tax questions, accreditation proof, questionnaire, signing, countersigning, funding, received amount mismatch, bank details, side letter below minimum, missing email.

### 3. Act from the row
From the board or the investor's record, without calling Harmonious:
- Send a reminder about the one missing item (names the item, links straight to it).
- Resend or renew the invitation.
- Send the identity check link, or run it with the investor where already allowed.
- Enter information for the investor where already allowed, upload a signed tax form, add a missing email.
- Clear a check or resolve an issue the manager is already allowed to decide.
Each reminder is logged on the investor's history, and the same item is not sent twice within 7 days.

### 4. Notifications that cover stalls and manager work
- New manager alert: "Something needs you" as soon as an item becomes the manager's turn (investor signed, check ready for a decision, mismatch, below minimum, bank details to confirm).
- New manager alert: "An investor has stalled" when an investor has not moved for the stalled period, naming the step and offering the reminder button.
- One summary email per fund (daily or weekly, manager's choice): needs you, newly stalled, completed since last summary, waiting on Harmonious and for how long.
- A bell in the manager's screens listing the same alerts with unread markers, each opening the exact investor and item.
- Settings per fund for each alert type and the summary timing. New funds start with "Something needs you" on and a weekly summary; existing funds keep their current choices until the manager changes them.

### 5. Clear view of anything still with Harmonious
- Each item waiting on Harmonious shows what it is, when it started waiting, and what the manager can do meanwhile.
- A "Ask Harmonious about this" button that creates a request tied to that investor and item, visible in the fund's Requests, instead of an email or phone call.
- Items older than 5 business days are flagged to Harmonious as stuck.

### 6. Automatic investor reminders the manager controls
- Per fund: on or off, and how often (every 3, 7 or 14 days), for investors who have an account but stopped part way.
- Each reminder names the one next step. Stops when the step is done, the investor is removed, or after 4 reminders, then shows on the manager's stalled list.
- Imports and signed-paper loading stay silent. Nothing is sent to investors with no email.

### 7. Manager guide inside the app
- A "Managing your investors" help section with one short page per step, linked from every "How to finish this" panel and from the board.
- Updated copy of the manager guide PDF.

### 8. Tests and walkthrough
- Tests for: stalled rule scoped to one fund, alert once per event, 7 day quiet period, reminder stop conditions, settings defaults, manager never sees another fund.
- Fictional walkthrough on desktop and phone: open the board, filter Stalled, read "How to finish this", send a reminder, receive a "needs you" alert, open it from the bell, ask Harmonious about an item.

## Not changing
- Identity, screening, signature, approval and money safeguards. Nothing sends money.
- A manager never acts on their own investment; every action stays logged.
- 15 minute sign-out.
- Harmonious keeps the same abilities and continues to see stuck items.
- No real emails during the build; nothing published until you ask.

## Technical details
- Board: new manager-scoped reader over `onboarding_readiness_summaries` plus slim `investor_onboardings` columns, authorized by exact-fund grant; reuse `stalled-investors-model` (`isStalled`, `groupStalled`), `whats-left-model`, `manager-onboarding-attention`, `InvestorActionsMenu`. Never live `computeReadiness` per investor.
- Guidance: one pure model keyed by readiness item key (title, why, who, steps, investor view, destination route), shared by the board, `manager-investor-todos`, the investor record and help pages.
- Item reminders: extend the personal-link sender with an item key; idempotency key per investor, item and 7 day window; logged to the investor history. Reuse `bulk-invite-model` quiet-period rule.
- Alerts: add event kinds to the existing `notification_events` outbox and `manager-alerts.server.ts`; stall detection and summaries run from the existing `/api/public/notify/drain` schedule; recipients via the existing one-eligible-owner rule. Summary extends `investor-progress-email` settings (append-only fund audit entries).
- Bell: new `manager_notifications` table (user, fund, kind, onboarding, item key, read_at) with RLS limited to the recipient; written by the same drain.
- Harmonious waits: "Ask Harmonious" creates a `fund_service_requests` row linked to the onboarding and item through the existing request and task synchronization.
- Automatic reminders: per-fund setting stored as a fund audit decision; counter and last-sent kept per investor and item.
- QA sandbox fixtures for the board, bell and reminders; no call to the real backend.

## Optional ideas
- Text message alerts for managers (needs a text provider).
- A shareable read-only progress link for a fund's outside counsel.
