<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->
- Read src/lib/AGENTS.md and src/components/AGENTS.md for scoped rules, including exact-person verification and review evidence.
- Fund templates: staff or exact-fund Self Serve managers draft; existing authorized reviewers may approve their own routine draft. See routine-approval-policy.ts. Legacy generators stay staff-only; money, identity, access and contractual signatures stay protected.
- Starter side-letter selections share sl_combined rendering in fund-doc-templates.ts, with separate values for each selected item; legacy keys remain readable — why: one document contains all requested terms without mixing fee/carry values or changing signed history.
- Default investors use null class keys; ClassAssignmentCard and investor-scoped SideLetterRegistry link exceptions, with investor-term-fields preserving separate fee/carry/minimum inputs — why: defaults and signed history stay intact.
- Operating Agreement sends verify recorded signatory/title and pin private PDFs; staff-designated signed replacements promote atomically new-only with stale-version guards. Tracker manual notes never execute or publish — why: exact copies and retained investor history.
- Quote cadence uses quote-billing.ts in the editor and authorized saves; compare prices per selected bill using recorded cadence rates before proportional fallback — why: quarterly prices must not be compared with annual baselines, and signed history remains untouched.
- Question prefill uses subscription-prefill.ts for blank exact-party facts, never certifications. Custom-document AI rules: src/lib/AGENTS.md — why: preserve answers and reviewed versions.
- Partition hosts/menus through host-routing.ts + navigation.ts; share fund engines — why: display grants no authority.
- Operations Slack URLs and verification confirmation filtering use verification-alert-model.ts through the existing ops-slack-notify sender; authoritative verification save paths emit safe, deduplicated notices without changing decisions — why: unassigned ownership is routing only, and screening details stay private.
- Never automate filings (except IRS e-filing of approved 1065s/K-1s per src/lib/AGENTS.md), tax payments, refunds, ACH/wire or provider money movement; server-side authorization only — why: user-mandated safety boundary.
- Browser tests live in e2e/*.e2e.ts; global-setup.ts blocks before navigation unless reviewed isolation evidence, actual nonproduction backend identity, frontend binding and backend-classified synthetic sessions agree; absent sessions fail, never skip — why: a preview hostname cannot prove safe QA.
- Diagnostics reuse existing health/audit/email/job readers and diagnostic-read.ts/diagnostic-filter.ts; omit provider text/notes; recipient-only emails are admin-only; staleness is display-only — why: privacy.
- Sales menus follow resolved staff roles; invoice ACH/wire links reuse /ops/billing/payment-instructions and its remittance engine — why: no duplicate settings or implied authority.
- Server functions import requireSupabaseAuth only from src/lib/require-auth.ts, never the generated module — why: light context avoids preview typecheck limits.
- Fund workspace mounts selected tabs only; primary Approvals uses fund-setup-reviews and existing fee/document/question tools; banking shares FundBankingReview + BankInstructionRelease — why: discoverable actions, unchanged authority.
- Setup %: fund-launch-summary; bank: bankSetupStatus; launch: ManagerLaunchCard + launch-action; refresh: invalidateFund. To-dos: fund-todo-model + existing actions; economics reads approved versions, never notes. Why: no duplicate approvals.
- Launch links reuse ensureFundLaunchLink before launch state changes; active tokens persist and disabled links need explicit enablement — why: no launched fund without its canonical entry point.
- Fund origin separates new/migration workflows; investor-progress-email uses canonical steps, audit frequency and the existing drain — why: no inferred takeover or duplicate engine.

- Marketing/email/CSA STAR/direct signing-email rules: src/lib/AGENTS.md.
- Operations and Account Managers may review/approve others' internal work via src/lib/ops-capabilities.ts (never their own; money paths use capabilitiesFor(roles, { moneyPath: true })); tax, money and administration keep their own approvers - why: user-approved peer approval without widening money authority.
- Fund Drive: drive_folder_url is primary; drive_links are staff-only. Why: multiple folders, same permissions.
- Formation uses one upload and hasFormationEvidence; retain legacy certificate keys/history. Why: no duplicate requirement.
- Setup uses canonical approvals and exact-fund next actions; ApprovalButton undo is pre-submit only. Manager approval opens released wires before final admission. Why: preserve authority/history.
- Request/task routing and progress sync atomically, not approvals; task details staff-only; payment skip needs funds/prepare — why: no drift.
- People & Access is the only directory; activity views show recorded evidence, never online presence; View account resets use admin-checked account-security — why: truthful audit, unchanged authority.
- Ops Funds dashboard reads per-investor readiness from onboarding_readiness_summaries (written by reconcileInvestmentReadiness, refreshed a few stale rows per load), never live computeReadiness for every investor — why: the live loop exceeded Worker request/time limits.
- Investor surfaces: /investment/$onboardingId workspace; /investor-reporting?section= canonical reports (old pages redirect); /admin/investors redirects to Ops Investor 360; capital reads onboardings with application history; funding/wire retain applications pending review — why: connected views without money-path changes.
- Sign shares TaxSignPanel; tax-upload-state projects exact-investment copies as review pending, never certified. LoadError and document readers stay shared — why: no duplicate tax work.
- Investor classes use offerings.has_multiple_classes — why: no inferred classes.
- approveToFund allows admin staff/exact-fund managers, never self — why: staff approve, signatories sign; money/identity unchanged.
- Inbox channels and the automatic fund onboarding email depend on the fund's active service level via src/lib/inbox-policy.ts — why: one rule for Self Serve vs paid.
- Contact/person selection uses SearchableSelect over entitled options; FundPersonPicker keeps identity badges, multi-recipient selections stay independent. Why: consistent suggestions, no global directory or broader access.
- Missing Sales quote/document recipients use the existing CRM prospect engine with record-scoped authorization and conditional, audited assignment before sending; no client membership is granted — why: add contacts inline without replacing sent recipients or duplicating identity/access workflows.
- CRM uses durable owner/fund-scoped crm_companies links; crm.server.ts history reads only entitled contacts/deals; title/phone edits retain contact saves/audits. Why: connected records, no second directory, inferred merges or broader access.

- Forecast rules (projections only, ForecastInput forms, operating and fund cash-flow models): src/lib/AGENTS.md.

- Billing, ROAS payment tracking, payment planning and quote package rules: src/lib/AGENTS.md. Why: canonical receipts, no automatic posting.

- Commission basis is gross profit from append-only cost entries/settings; expected signed-SOW rows are computed projections, never payable; existing queue/payout amounts remain historical.
- Public proposal SOW tabs reuse the acceptance token and exact linked client/version, projecting only client agreement sections and recorded generated lines — why: portal-free reading without directory, notes or signing authority exposure.
- Countersign timing lives in src/lib/countersign-timing.ts and feeds canInvestorFund; canCloseInvestment always forces pause so admission still needs approval — why: one funding gate, unchanged admission authority.
- Client dashboard insights use client-insights.functions.ts + pure client-dashboard-model.ts; earnings = posted 'Management fee' ledger entries + approved carry rows only, kept separate from raised capital and Harmonious costs — why: no estimated earnings or mixed figures.
- Fund changes project canonical requests and reuse review/send engines — why: no duplicate approvals.
- Offering pop-outs pin versions — why: originals only.
- Manager adds use createInvestorAndInvite + personal-link sender; imports retain createInvestor — why: saved records survive email failure, no bulk sends.

- Public security uses published content only, never certification status; see src/lib/AGENTS.md.
- Fictional QA sandbox at /qa-sandbox (src/lib/qa-sandbox/) intercepts every server-function call client-side with in-memory fictional data and blocks anything not modeled; never point it at the real backend — why: isolated click-through testing without touching records, emails or money.
- Commercial views use scoped readers and fictional QA only. Sales handoffs use quote-keyed staff_tasks and the service-only save_sales_operations_handoff transaction for owner, due date and receiving-owner transitions with task events. Why: one queue, no access or money grants.
- Listed contacts/team entries auto-link to a confirmed same-email login via connect_listed_entries (triggers + sign-in RPC, logged); view-only client access, never manager rights — why: no separate invite needed.
- Amount-range classes: FundClass min/max (exclusive) + class-tiers.ts; agreement prep picks the series from the signed amount, records it, and refuses when several fit until staff/manager records the choice — why: investors never self-select overlapping series.
- Investor roster menus share InvestorActionsMenu; only unique explicit same-fund application links from the authorized roster use canonical routes/actions. Unlinked or ambiguous legacy records keep legacy routes, disabled unsupported actions and distinct revocation/removal. Why: navigation must not infer identity or authority.
- Investor corrections use investor-record save/review; account-review reads authorized current name/contact and separately labels inspectable original evidence. Why: no rewritten screening history or identity grants.
- Personal onboarding mounts private content behind shared AccountKycGate. Why: unverified accounts get recovery instead of repeated denied reads; server checks remain authoritative.

- Party conversion/name corrections sync investment_profiles legal_name/display_label, log changes, reconcile readiness and invalidate readers; personal identity stays separate. Why: consistent trust names, unchanged verification.
- Sealed archive: sealed_records hides retained document/template versions from every reader (filter via sealed-records.server.ts in any new version listing); only Super Admin opens with a logged reason at /ops/sealed-archive — why: legal retention without visibility, nothing deleted.
- Direct template download endpoints must call assertUnsealedVersion; storage SELECT also rejects paths referenced by sealed records, leaving only the logged archive opener — why: list filtering alone cannot protect known download links.

- Commercial billing/commission/bookkeeping/invoice-preview rules: src/lib/AGENTS.md.
- Staff task handoffs/blocked/complete go through staff_task_transition (owner-only, receiver accepts); task readers/history/writes share team-work-model visibility, and action alerts carry exact-record search targets. Software issues use software_issue_report/move with retester-gated resolution; open reads exclude resolved history before limits. Why: one owner, findable work, unchanged authority and no duplicate queue.
- Fund minimums use currentFundMinimum, offerings first, setup fallback. Below-minimum entry calls ensureMinimumSideLetter; investor steps and entry-series signing stay open, canCloseInvestment needs an active waiver. Why: current terms and manager-owned pre-close duty.
- Routine reviewers need live exact-fund grants; pending-event emails choose one eligible owner. Protected actions stay unchanged. Why: manager-led work, no implicit powers.

- Fund overview presentation rules live in src/components/AGENTS.md to keep hold views consolidated.
- Exact-fund managers run their fund's distribution through distributionAuthority/MANAGER_DISTRIBUTION_ACTIONS (review, withholding, corrections, exceptions, recording a payment already sent), confirm payout details via payout-details-confirm.server.ts, release confirmation holds, decide company checks through commit_entity_review(p_manager_offering) and resolve investment exceptions; ownInvestmentError blocks their own investment, same-person steps log selfApprove, and reconciling, posting and reversals stay staff-only — why: user-approved manager self-sufficiency without the platform moving money.
