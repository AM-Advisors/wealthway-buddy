# Roadmap

## Investor onboarding stops and slowdowns
- [x] Closed 365 leftover work-list items (all "accept subscription" items and items a newer progress calculation shows finished); lists now skip leftovers.
- [x] "Invite everyone who still owes something" on the fund's investor screen, with preview, confirmation, batches and a no-email list; rule tests and fictional desktop/phone walkthrough pass.
- [x] Investor questionnaire saves answers as the investor goes; waiting buttons say what is still needed; an unfinished identity check can be continued.
- [x] Stalled investors list no longer reads every investor's full record.
- [ ] Tax form and tax questions as one short step, and one guided owners plus business-check step for companies and trusts: not built yet.
- [ ] Full fictional walkthrough for individual, company and trust investors from invitation to finished: not run yet.
- [ ] Reminder action for investors who have an account but stopped part way: not built (existing progress emails still apply).
- [ ] Operations work list still reads whole tables on each load; minute polling was already removed earlier. Load time not measured.
- Pre-existing failing check: "applyBankActivity reconciles after a successful mutation" (not from this work).
- Nothing published; no real emails sent.

## 1836 access and distribution remediation
- [x] Read-only reconciliation of current investors, delivery evidence, access paths, exceptions and distribution sources.
- [x] Prepare fictional election and separate-batch readiness preview, including proposed Alpha SPV and existing-1836 reinvestment choices; no production persistence or payment.
- [x] Test authorization, election history, allocation/destination version guards, duplicate prevention and held/ready separation.
- [x] Deliver manager-safe reconciliation and technical release/rollback checklist.
- Live elections, dates, destination approval, Joel access, emails, record corrections and distribution creation remain held for explicit approval and exact source evidence.

- [x] Tighten exact-email searches/claims in preview; 202 focused checks and fictional desktop/phone election flows pass.
- [ ] Registration enumeration redesign and authenticated end-to-end sign-in verification: held pending an isolated test environment and explicit release approval.
- [ ] Durable elections/batch reservation, live status report and intake wiring: held for approved source allocation, migration permission and separate destination/date approvals.
- [ ] Joel access, Lyndsey association, Bradley disposition, stale-summary refresh, compliance/bank/signature reviews and retries: held for verified evidence and explicit action approval.

## 1836 investor sign-up
- [x] Investors the fund team recorded on a live investment can create an account with that email (no separate invitation needed); linking still requires the confirmed address. Rule test and stubbed preview sign-up check pass.
- [x] Published Dec 28 at the user's direction; live sign-up gate confirmed with a stubbed request (no account created).
- [x] Craig Phillips: his personal investment link never ran the account connection step; the link page now runs it, and his login was connected to his 1836 investment by hand (logged). Read-back confirmed.
- [ ] Personal-link connection fix is in preview only (not published); the investor area entry (/investor) now runs the same connection step. Daily connection sweep now connects missed accounts first (direct links before review-only ones) and stops inside the scheduler's five-second wait; rule test passes. Not published, and no real run observed yet (next run 12:30 UTC).

## Fund manager KYC review
- [x] Exact-fund managers can open full KYC/AML evidence and clear review flags through the existing identity review engine.
- [x] Manager decisions require a reason; cross-fund, wrong-investor and self-review attempts are blocked and logged through the existing review records.
- [x] 154 focused verification, permission and investor-record tests pass; preview build OK.
- [ ] Signed-in production verification and publishing remain pending; no live records changed and no emails sent.

## Management fee attribution
- [x] Associate management fee lines with the recorded fund manager without changing amounts, vendors or history.
- [x] Clarify manager earnings separately from Harmonious charges; 65 focused checks and fictional desktop/phone working/read-only views pass.
- Real fund screens and downloads remain unverified; no live records changed and nothing published.

## Approved transfer and party amendments
- [x] New-holder saved details, optional Harmonious template and $1,500 payer selection.
- [x] Private template copy, retained fee/payer history and existing invoice-review sources; investor-paid fees stay in staff billing review, never billed to the client automatically.
- [x] Separate add/remove party amendments with exact signatures, reviewed inability evidence and verification before effectiveness; proposed parties remain outside active records and account permissions.
- [x] 268 focused regression checks and complete fictional desktop/phone workflows passed, including template/amendment downloads. Private tables have RLS and no direct browser grants; zero live amendment/signature/proposed-party rows.
- Real signed-in verification, actual signature requests and billing review remain untested; nothing published. Template wording is a newly drafted administrative form, not a reviewed legal precedent. Shared profiles need separate exact-investment review; replacing the main investing holder uses membership transfer.

## Fund manager investor contact corrections
- [x] Exact-fund managers can directly correct investor and investing-profile email, phone and address fields after signing or funding when the record is not shared.
- [x] Signed-in email, shared-record, identity and signed-document safeguards remain; corrections are logged and duplicate emails are rejected.
- [x] 146 related checks passed, including locked-save authorization, plus the fictional manager desktop/phone workflow with no browser errors. Real signed-in fund verification remains pending; nothing was published.

## Asset document AI reader
- [x] Add an on-demand AI reading for authorized asset documents with source locators and no automatic asset or value changes.
- [x] Exercise supported formats, output safeguards and the complete fictional asset workflow.
- 53 focused checks and the desktop/phone fictional workflow pass. Real signed-in documents and live AI responses remain unverified. No live documents or records changed; nothing published.

## Membership transfers and updated signatures
- [x] Transfer all or part of an investor's membership to a new holder or an existing investor, with one logged approval and both sides' amounts moved together.
- [x] Request an updated signature on a fund document with a reason; the investor signs from their own page and the earlier signed copy is untouched.
- [x] Offer the same four detail choices in both: use saved, edit, enter, or start from the beginning.
- [x] Require approved identity and screening for the receiving holder before transfer approval.
- [x] Hold funding and acceptance while any updated-signature request is open; release after signing or cancellation.
- [x] Exercise both rules with 79 focused checks and eight fictional browser workflows.
- [ ] Capital account books are not adjusted by a transfer yet; fund accounting still records that separately.
- 79 focused checks and eight fictional browser workflows pass. Cloud safeguards are applied; no investor records changed. Sandbox validated; production verification pending. Nothing published.

## Bank statement sorting and focused review
- [x] Add validated statement search, filters, summary counts, stable sorting and pagination beyond the old 20-record limit.
- [x] Load one expanded statement at a time with transaction sorting and a Needs attention view; preserve review and bookkeeping rules.
- [x] Share phone, keyboard and read-only presentation across fund screens and verify with fictional records and regressions.
- All 51 focused checks and eight fictional browser workflows pass; desktop, phone, keyboard and read-only layouts checked. Production verification and publishing wait on a separate user request; no live statements or bookkeeping records were changed.

## Staff locked edits
- [x] Let authorized Harmonious staff save through existing record authorization and history without a locked-edit request.
- [x] Show only non-staff requests in Locked edit approvals; retain existing requests without applying them.
- [x] Run staff/non-staff and authorization regressions and check preview compilation.
- Signed-in page verification stopped at the draft account's required identity check; no gate bypassed. Existing queued staff changes are retained, not applied. Nothing published.

## Signed-copy status clarity
- [x] Distinguish recorded outside copies from funding approval and genuine pending countersignature; preserve all approval and signature rules.
- [x] All 35 focused checks and the fictional preview comparison pass; preview compilation is clean.
- This investor’s published record and original signatures remain unverified; nothing published.

## Jay review screen alignment
- [x] Remove legacy acceptance inputs and action; preserve review and issue resolution.
- [x] Show outstanding accreditation, tax and signature requirements before funded admission status.
- [x] All 51 focused queue/status/search regressions pass; preview compilation is clean.
- Signed-in screen verification stops at identity verification for this draft’s example account; no gate was bypassed, records changed or publishing performed.

## Close-request dashboard count
- [x] Match Compliance and Operations dashboard counts to the Close requests page by excluding unsubmitted drafts; preserve sent-request history and permissions.
- [x] All 13 focused count, activity and close-request model checks pass; preview build is clean.
- The signed-in preview account requires identity verification, so the dashboard and destination could not be exercised. Published records remain unverified; nothing published.

## Event-driven approval counts
- [x] Remove minute-by-minute polling for staff and manager counts, preserving initial loading and stale focus/reconnect recovery.
- [x] Coalesce successful saves and existing source invalidations into one per-client count refresh; retain authorization and existing approval engines.
- [x] Seventeen approval/count regressions pass, including ten idle minutes, successful/failed saves, batched source updates, inactive-count recovery, navigation reuse, stale-focus recovery and separate-client isolation; preview typecheck passes.
- Production load reduction and signed-in real approval saves remain unverified. No instance resize or publishing authorized.

## Platform-wide responsiveness
- [x] Add short cache and hover-preload boundaries without delaying mutation-driven refreshes.
- [x] Group routine activity writes and reduce diagnostic replay uploads while preserving immediate error, hide and sign-out flushes.
- [x] Let page content load before secondary menu, inbox and notification counts; keep every authorization and approval check unchanged.
- [x] All 27 focused activity, notification, security-evidence and IP-location checks pass, including five identity-binding regressions. Final review's activity attribution finding corrected: signed-out events are discarded and account changes invalidate queued batches.
- [ ] The signed-in browser check stopped at required second-step setup with no browser errors, so the Funds table and production timing remain unverified. Publishing waits on user approval.

## Investor perspective legacy cleanup
- [x] Retire separate manager approval and acceptance readiness milestones; preserve final admission controls and recorded history.
- [x] Omit internal close records from Investor perspective while retaining real investor requirements.
- [x] All 262 targeted readiness, signature, admission and perspective tests pass; independent review has no findings. Browser checked the actual perspective with local fictional legacy records; no internal close rows appeared and missing tax/verification wording remained.
- [ ] Bradford-specific verification waits on his record being available in this draft; nothing published or sent. The built-in fictional response loader did not resolve this call, so the browser check supplied fictional responses locally. A broader batch-read performance regression failed (44 vs 71 reads); its data-loading code is outside this cleanup and remains unchanged.

## Public website refresh
- [x] Refresh shared navigation, footer, calls to action and homepage illustration.
- [x] Connect service pages and guides, clarify audiences and contact follow-up, and improve phone readability.
- [x] Update public metadata and sitemap; all 20 public paths pass desktop/phone navigation, metadata and overflow checks, with 28 focused tests passing. Contact delivery was not exercised; the existing sender is unchanged.
- [ ] Publishing and Search Console connection wait on user approval. Approved proof points/social profiles, Classroom publication and any demo-response promise wait on user input; no unsupported claims added.

## Annual fee state IDs and payment PDFs
- [x] Add an optional state entity ID to every annual fee and preserve it when copying reusable details to another year.
- [x] Attach one validated payment PDF to a saved fee in private storage, open it with exact-fund authorization, and never copy or overwrite receipt evidence.
- [x] All 27 focused model, PDF, editor and filing regressions pass; changed files pass lint and the preview build is clean.
- [ ] Signed-in upload/readback and publishing remain pending; no live fee records or payment files were changed and nothing was published.

## Multi-year annual fees
- [x] Add year, category and payment-date details to the existing annual fee records without changing or guessing legacy values.
- [x] Add atomic multi-year entry, copy-to-next-year safeguards, prior-year franchise defaults and separate filing/payment completion wording.
- [x] Carry category/year labels through the fund calendar, fund work and Operations deadlines; preserve exact-fund authorization and manual-only filing/payment.
- [x] All 22 focused model, batch-save, legacy, editor and filing regressions pass; new files pass lint and the preview build is clean.
- [ ] Signed-in durable save/readback and publishing remain pending; no live fee rows were changed.

## Franchise fee filing year
- [x] Separate the franchise tax filing year from its due year, defaulting to the prior year while annual reports retain their existing year behavior.
- [x] Show the filing year separately on the fund screen and regulatory calendar; staff can still adjust it before recording, and existing recorded years stay unchanged.
- [x] All 18 focused filing-year, due-date and regulatory tests pass; preview build OK. No live records changed and nothing published.

## Auditor read-only fund access
- [x] Enforce the linked auditor's exact-fund Banking & books and document permissions on the server, including the existing masked bank reader.
- [x] Add read-only banking, statements, transactions, books, financial statements and fund-level documents to Shared funds; exclude identity, tax and personalized investor records.
- [x] All 159 focused access, visibility, investor-record, sealed-document, bookkeeping and read-only screen checks pass; preview build OK.
- [ ] Signed-in auditor verification and publishing remain pending. No live fund records were changed.


## Investor amount conflicts and locked edits
- [x] Show investor conflict amounts as formatted dollars with readable field names, without changing stored values.
- [x] Link locked-edit notices to the exact approval and let every authorized staff approver, including the preparer, complete the separate logged approval.
- [x] All 96 focused formatting, approval-link, self-approval and investor-record regressions pass; preview build OK. Signed-in visual verification was not run, no investor amount was changed, and nothing was published.

## Distribution PDF investor page
- [x] Start the investor table on its own landscape page; keep readable columns and overflow pagination for larger rosters.
- [x] Render fictional 11-investor and 45-investor PDFs; all 11 investors and totals are on one page and no larger-roster investors are missing.
- [x] Visually inspected the fictional investor page: all names, amounts and totals are readable without overlap; focused tests pass. Real signed-in Rumpl download remains unverified; nothing published.

## Started-work fee approvals
- [x] Review fee gates across operational and commercial paths; leave new-sales pricing, enrollment and additional-charge authority unchanged.
- [x] Remove the separate distribution fee blocker and required step without approving fees, changing amounts or marking payments paid.
- [x] All 121 focused fee, approval, distribution safeguard and sheet regressions pass; preview compilation is clean.
- [ ] Signed-in verification is blocked by absent reviewed isolated QA/session evidence; no production records changed and nothing published.

## Separate distribution dates
- [x] Label preparation and planned distribution dates separately in the fund list, detail and PDF; actual dates use only recorded investor payment sent dates, never a fallback.
- [x] Nine focused distribution-sheet and reconciliation regressions pass; preview compilation is clean. Rumpl is still a draft with no recorded investor payments; no dates or money records changed.
- Signed-in visual/download verification remains blocked by the project's reviewed-isolation/session requirements. Nothing published.

## Broader bank letter uploads
- [x] Accept Word, Excel, PowerPoint, CSV and text alongside PDF/photos using in-memory conversion for the existing bank reader; retain the original on explicit Save.
- [x] All 33 focused conversion and bank regressions pass, including real fictional Word/workbook/slide conversion, exact account/routing digits and original-file validation; preview build OK.
- Authenticated upload/read/save remains unverified: reviewed isolated QA evidence, explicit QA origin and synthetic staff session are absent. No publishing.

## Keep Setup header Edit actions visible
- [x] Keep Edit beside Basic Details and Jurisdiction even when incomplete; reuse the existing editor, saves and reviews.
- [x] Seven focused setup regressions pass and preview compilation is clean.
- [ ] Signed-in visual verification requires reviewed isolated QA/session evidence; no publishing.

## Complete AI reader field comparisons
- [x] Show extracted split address, registered agent, EIN and banking fields with their current values and sources; never invent absent values or make optional address components required.
- [x] Preserve explicit approval, partial-address merging and existing secure storage/verification paths; current numbers are masked before leaving the authorized reader.
- [x] All 29 focused extraction, current-value and approve/deny/stale-value regressions pass; preview build OK.
- [ ] Authenticated upload-to-save visual verification is blocked by missing reviewed isolated QA/session evidence. No production changes or publishing.

## Simplify Setup navigation
- [x] Remove the redundant Setup sub-view row and place Formation & EIN beside the right-aligned fund classification control.
- [x] Preserve existing classification saves and add Back to Setup within Formation & EIN.
- [x] All 25 focused navigation, classification and setup regressions pass; preview compilation is clean.
- [ ] Authenticated visual verification is blocked by missing reviewed isolated QA/session evidence; nothing published.

## Combine Basic Details and client notes
- [x] Move client notes into the main Basic Details editor, retain read-only notes, and remove its separate edit action.
- [x] Reuse existing authorized saves; allow clearing notes and retain failed edits.
- [x] All 31 focused regressions pass and the preview build is clean.
- [ ] Signed-in save/readback is blocked by missing reviewed QA isolation evidence and an explicit QA origin; no browser navigation, production changes, or publishing.

## Project monitoring admission repair (2026-12-11)
- [x] Restore one explicit authorized admission action with all existing funding, signature, verification, minimum and own-investment checks.
- [x] Keep automatic admission for live manager countersigners; email-only and non-manager signers leave actionable manager work.
- [x] All 201 focused admission, authorization, readiness and distribution-fee regressions pass, including in-memory save/readback; preview build OK. Confirmed admission finding resolved.
- [ ] Signed-in end-to-end verification is blocked by absent reviewed isolated QA evidence and synthetic sessions. No production records, email sends, auth changes or publishing.

## Persistent document usage saved status (2026-12-11)
- [x] Show Saved for recorded, unchanged usage; changes restore Save usage and Cancel, and failed saves never show Saved. Existing authorization and save engine unchanged.
- [x] Fictional desktop and 522px checks pass for edit, cancel, successful/failed save and normalized class selections, with no page errors or overflow. Fifty-one focused regressions pass; one existing approval test fails on outdated error wording.
- Signed-in durable save/readback remains unverified without reviewed isolated QA/session evidence. No production records or publishing.

## Hide redundant outside-verification action (2026-12-10)
- [x] Reuse the investor record’s existing identity status to hide the outside-verification button and its form after approval; keep document-copy review and all saved decisions unchanged.
- [x] All 43 focused verification and upload-review tests pass; preview build OK. No verification decisions or document-copy statuses changed.
- [ ] Signed-in visual readback requires reviewed isolated QA/session evidence; no production records or publishing.

## Remove redundant subscription acceptance (2026-12-10)
- [x] Reuse recorded same-fund countersignatures with live authority checks to accept and close through the existing admission safeguards; retry previously accepted records without duplicating acceptance.
- [x] Remove the manual acceptance form and redundant acceptance task; retain actual countersignature work and all verification/funding/minimum checks. 155 focused tests pass and the preview build is clean.
- [ ] Signed-in end-to-end verification is blocked: existing QA preflight requires reviewed isolation evidence and an explicit QA origin. No browser navigation, real investor changes, email sends, or publishing performed.

## Assign signed fund documents to investors (2026-12-09)
- [x] Reuse the existing AI document reader when the assignment window opens; fill a readable signing date and suggest a unique printed-name match, while staff still confirm everything and unreadable dates retain an explicitly unconfirmed manual fallback.
- [x] Twenty-three focused tests and TypeScript pass. The real authorized draft scan read 2026-08-26 from a fictional signed PDF, matched the exact fictional investor, and created no assignment. Visual dialog click-through remains blocked by mandatory authenticator setup; no production records or publishing.
- [x] Add a staff-only Assign to investor action for signed stored fund files, with conservative filename suggestions and explicit investor/type/date confirmation.
- [x] Copy through the canonical previously-signed document engine, preserve the original, link the records, prevent duplicate assignment, and send no email.
- [x] Twenty-nine focused tests and TypeScript pass; the real draft action saved one linked copy, rejected a repeat, showed Signed (outside platform), and reopened the intact PDF. Preview build OK. Visual click-through remains blocked by mandatory authenticator setup; no production records or publishing.

## Capital call notices without a login (2026-12-09)
- [x] Resolve each included investor's email from the exact investment/person, preserving login-only legacy notices and released-bank PDF checks.
- [x] Notify exact-fund managers independently of investor email success and report skipped/failed sends honestly.
- [x] Thirty-three fictional sender and related regressions pass; preview build OK. Live delivery remains unverified and requires publishing plus an authorized real send; no production QA sends or publishing performed.

## Verification provider decision sync (2026-12-08)
- [x] Mirror authorized Harmonious account and investor KYC approvals/declines through the provider's supported status endpoint.
- [x] Added focused request and failure-path tests; 62 verification tests and TypeScript pass, and the preview build is clean. No live verification decision was changed during testing.

## Benjamin Garrison duplicate person (2026-12-08)
- [x] Confirmed People & Access contains an original pre-login investor person and an empty access-created duplicate sharing one confirmed login email; Eradivir and Intublade remain on the original.
- [x] Repaired Benjamin through the canonical person merge, linked both investments to his confirmed login and closed both duplicate-match work items; his identity review and client_readonly Kudu membership are unchanged.
- [x] Verified sign-in absorbs only an investment-free, unapproved access-created shell into one exact-email prepared person; multiple candidates, established account persons, approved identity records and differing logins retain existing review safeguards.
- [x] Ninety-seven focused regressions and TypeScript pass; verified one active original person, one retained merged-away duplicate, linked profile/contact, both fund records and access rows, two claim-history entries, no open match reviews or duplicate flags. Preview build clean; prevention code is not yet published.

## Consolidated fund overview responsibility breakdown
- [x] Move investor and third-party task holds beneath the responsibility metrics and remove the detached card; preserve investor onboarding navigation and all existing counts.
- [x] Sixteen responsibility/health/manager regressions pass; fictional desktop and 522px phone checks confirm combined holds, third-party filtering, clear filter and investor navigation without overflow or page errors. Preview build OK. Sandbox validated; production verification pending. No production records or publishing.

## Flagger master-account recognition (2026-12-07)
- [x] Recognize the exact recorded series master as an allowed beneficiary without renaming the account holder.
- [x] Distinguish the known account-service/partner-bank name pair only when the account endings match.
- [x] Updated database save/read/review rules; 65 focused tests pass and preview build is clean. Separate-verifier and current-version checks remain. No bank verification, investor release or call publishing performed.
- [x] Reviewed Jenner's IMG_1557 screenshot: the master ownership warning has cleared; only the older bank-name comparison warning remains. The saved exact-account correction passes all five evidence tests.
- [ ] Deploy the saved bank-name warning correction to the live app only after explicit publishing authorization; current instructions prohibit publishing.
- [ ] Signed-in bank-card readback remains unverified without the required isolated QA/session preflight; production verification pending. Nothing published.

## Recovered files stay in Operations review (2026-12-07)
- [x] Exclude Harmonious-recovered legacy files from manager investor to-dos while retaining ordinary uploads and the Operations review queue.
- [x] Thirty-five focused regressions and TypeScript pass; the preview build is clean. The exact Founders Fund recovery note is covered without document decisions or production writes. This draft has no fund/document example records for a signed-in visual readback; production verification remains pending.

## Manager action count alignment (2026-12-07)
- [x] Home fund cards count the same exact-fund items shown under Needs you; investor onboarding remains separate neutral progress.
- [x] Fund overview Your attention includes canonical setup actions from the same manager work list as the Next action banner.
- [x] Waiting on Investor uses the canonical investor dashboard count and opens investor onboarding rather than an unrelated empty task filter.
- [x] Seventy focused regressions and TypeScript pass; the preview build is clean. A disposable draft fund returned six matching setup actions on Home and the fund overview, with investor counts separate. The signed-in visual check stopped at required second-step setup and was not bypassed; production verification remains pending.

## Repeated capital-call draft save failure (2026-12-04)
- [x] Confirmed the published status fix is current and live prepareCapitalCallFn still reports a bulk-save constraint failure; no production records changed.
- [x] Make bulk saves preserve database defaults and explicitly initialize received cents on participating and waived lines.
- [x] Complete engine through the real request serializer passes with fictional opt-outs, fees and the $88,884 capital / $92,884 total fixture; 69 focused tests pass. This is offline verification, not durable database/UI verification.
- [ ] Durable signed-in save/read-back remains blocked by reviewed isolated QA/session preflight; no production test writes or publishing.

## Portal error containment for every account state
- [x] Stop protected notification reads before account verification and tolerate malformed background responses.
- [x] Contain header, menu and page failures with local retry instead of the whole-portal error screen.
- [x] Eighty-three focused tests pass; fictional unverified and verified managers, verified and unverified investors, and staff reach their normal gate without the root error or browser page errors. Verified manager and investor notification menus open; a deliberate isolated panel crash remains local with working retry. Sandbox validated; production verification pending.

## Manager-only Home routing
- [x] Redirect manager-only accounts from Home to Fund Management before investor data loads; preserve Home for investors who also manage funds.
- [x] Use the resolved workspace after password setup and for the manager sidebar brand link.
- [x] All 97 focused routing regressions pass; a disposable verified manager in this draft reached Fund Management through Home and password completion, with the correct brand link and no page-load error. No production records, publishing or real-account authentication changes.

## One canonical investor and Operations status
- [x] Derive investor journey steps, progress, next action, Home, manager preview and progress events from the same canonical readiness result as Operations.
- [x] Keep unstarted items without an owner visibly not started, never complete or assigned to Harmonious by fallback.
- [x] Use canonical readiness progress on the direct onboarding link as well as the main investor page; remove the old separate progress calculator.
- [x] Add focused cross-surface regressions and run related tests and type checks. Fictional fixture tests pass, but the sandbox's fictional screen read did not render and signed-in production verification remains pending.
- [x] Replace the direct onboarding link's separate three-step display with the canonical About You, Verification, Sign and Fund journey while retaining its existing authorized panels.
- [x] Say funding instructions are available without claiming subscription acceptance until canonical acceptance is complete.
- [x] Add direct-link navigation and acceptance-wording regressions; 138 related tests pass and the preview build is clean. Mark's signed-in production screen was not rechecked.

## Investor tax and signing status consistency
- [x] Keep the IRS tax form open after outside subscription signing until certified tax evidence exists; keep submission blocked.
- [x] When signed documents leave only the tax form open, make the progress and next action say "Complete your tax form."
- [x] Run focused regressions and check the preview build; signed-in production verification remains pending.

## Reliable linked verification write-back (2026-12-01)
- [x] Use fully signed delivered decisions before remote reads; retain fully signed, tax-redacted evidence for retries. Simple status signatures and legacy evidence require an authoritative provider read; exact recorded links and existing name matching remain unchanged.
- [x] Retry incomplete manual write-back without portal login, record safe callback failure categories, retry failed duplicate deliveries, and recover pending no-application approvals through the existing secret-protected five-minute scheduled tick. Bounded event batches/timeouts retain unresolved links for later attempts; newer reviews do not inherit older approvals. Fund follow-up stays open when write-back fails.
- [x] Offline fictional approval/read-back, missed delivery, failed-write retry, late linking, readiness retry, signature validation, duplicate delivery and screening regressions pass; preview build passes. No production writes, authentication changes, external sends, or publishing.
- [ ] Durable authenticated callback-to-investor-list verification remains blocked by the project's reviewed isolated-QA/session preflight. Hans's actual production repair and production verification remain pending; no actual investor record was repaired in this draft.

## Verification-link row clarity
- [x] Add separate provider decision badges, subtle finished tones and evidence-based extra-check labels; preserve separate sessions and existing authority.
- [x] All 19 focused display/session regressions pass; preview build OK. No records, decisions or invitations changed; no publishing.
- [ ] Signed-in visual verification remains blocked until reviewed isolated QA evidence and synthetic sessions are available.

## Wix received amounts on import
- [x] Apply cumulative historical received totals through an atomic, source-referenced receipt, preserving existing receipts and funding/admission controls. Partial/excess received amounts display without being treated as fully funded; nonmatching bank deposits stop for review when imported receipts remain unconfirmed.
- [x] Add an explicit sync action for previously imported investors, including 1836 and Clear Matrix. Copy-only actions remain document-only. No production records changed or publishing performed.
- [x] Focused offline import/funding regressions pass; preview build OK. Receipt RPC is available only to the service role and rechecks existing staff authority.
- [ ] Authenticated import and readback remain blocked: reviewed isolated QA evidence and synthetic sessions are not configured. No real 1836 or Clear Matrix amounts have been applied.

## Wix multiple emails and existing-investor linking (2026-11-30)
- [x] Parse comma, semicolon, slash and whitespace-separated emails; use the first as primary and retain the second as the canonical copy-only secondary email. Three or more addresses stop for review rather than being dropped.
- [x] Reuse an exact existing person and matching investing profile using either imported email plus legal name; ambiguous/conflicting matches stop without writes. Existing contact details are never overwritten, and secondary emails never grant sign-in or access.
- [x] Preview shows both parsed addresses. Import receipts record exact-person/profile reuse; signed-document copying, unconfirmed funding evidence and repeat protection remain unchanged.
- [x] 140 focused importer, contact-sync, identity and canonical investor-record tests pass; preview build OK. No production writes, invitations, signatures, money movement or publishing.
- [ ] Signed-in retry against the app's real Wix records remains unverified until this draft is accepted/published and an authorized staff member runs it; the isolated draft contains no fund or Wix example records.

## Agreement file names in import preview
- [x] Show each signed agreement's source file name with its separate copy status; preserve import, storage, signatures and funding behavior.
- [x] All 23 focused import regressions pass; preview build OK. File-name projection is read-only and omits delivery URLs. Real signed-in table verification remains blocked by isolated QA preflight; no publishing.

## Neutral imported agreement labels
- [x] Use Subscription Agreement for new copied agreements; neutralize legacy titles and source notes in shared document displays and signature summaries without altering retained records, PDF bytes or import retry keys.
- [x] Verified neutral label output and preview compilation; 39 import regressions pass. Retained-document regressions include an updated assertion accepting existing uploader metadata. Authenticated visual verification is not performed without isolated QA preflight; no production writes or publishing.

## Automatic Pioneer Family Trust business check (2026-11-30)
- [x] Added an exact-investment automatic business-check action using saved trust details; screening may apply, but business approval stays with an authorized reviewer. Six focused tests pass and the preview build passes.
- [ ] Run the check once for Frank's ROAS trust and verify its stored result. Blocked by the required second sign-in step, which was not bypassed; no screening ran and no approval was fabricated. No auth changes or publishing.

## Frank's ROAS duplicate and completion status (2026-11-30)
- [x] Confirmed one ROAS investment but two same-email Person records on Pioneer Family Trust. With Alyssa's explicit canonical choice, used the original verified Franklin Jose Castillo for trustee and beneficial-owner roles through the canonical merge engine; the newer record remains in merge history.
- [x] Reused the original approved KYC/AML for both relationships and refreshed canonical readiness. Read-back confirms one active person with both roles and the duplicate-owner requirement resolved.
- [ ] Genuine remaining Verification item: the trust uses its own EIN and has no completed entity/business verification decision. Accepted trust documents remain on file but are not an entity approval; no decision was fabricated.

## Linked-fund Wix investor import (2026-11-30)
- [x] Add explicit preview and import into the already confirmed fund, including phone and address; exclude every tax-ID field.
- [x] Preserve canonical person matching, source-linked repeat protection and unconfirmed received-amount evidence; no invitation sends, signatures or money movement. Old pending Wix migration approval rejects linked funds rather than creating a duplicate.
- [x] 27 offline tests pass, including a fictional 34-investor import/read-back, repeat protection, current fund/assignment checks, duplicate-fund prevention and tax exclusion; preview compilation passes.
- [ ] Live authenticated click-through and durable import remain unverified, blocked by the required isolated-session QA preflight. No production data imported and not published. Possible existing people require canonical review, never forced identity duplication.

## Harmonious fees on Close (2026-11-25)
- [x] Show side-letter, raise-based SPV and applicable service fees in preparation and the shared Close view. Signed exact-fund SOW terms and approved exact-fund/client prices precede standard rates; paid side letters are credited, recurring/included services remain separate, and raise estimates use canonical accepted/commitment amounts excluding tests, employees, ended and duplicate investments. No charges or invoices are generated.
- [x] Operations links directly to the existing client Services/internal approval workspace; no new approval queue or authority. Close saves recompute and pin fee schedules; submitted history is unchanged. 55 focused tests pass; fictional desktop/phone checks confirm shared amounts and Operations-only adjustment access with no page errors. Preview build passes. Sandbox validated; production verification pending, including durable fee save/read-back and internal adjustment approval. No production records, emails, money, auth changes or publishing touched.

## Required close attachments (2026-11-25)
- [x] Require a signed purchase agreement copy with uploader confirmation and a separate wire-instructions file before submission; incomplete drafts remain saveable. Shared browser/server gate blocks missing details and unconfirmed copies; saved exact-close files can be reused.
- [x] Keep both files private and openable from the shared close view; 21 offline tests pass, including real handler upload/save/submission with mocked storage and authorization denials. Fictional manager and Operations views show both attachment details; preview build passes. Sandbox validated; production verification pending. No production records, emails, money or publishing touched; live upload/send/read-back remains unverified.

## Close investor side letters and editing (2026-11-25)
- [x] Show exact-investor side-letter terms and apply active fee exceptions to new close estimates, retaining version references and submitted snapshots; conflicting terms block submission rather than falling back to default fees.
- [x] Add an explicit Edit close details button to existing editable close drafts; reset fee confirmation when investor selection changes. Nineteen focused regressions pass; fictional manager and Operations views both show 0% fee/carry and quarterly reporting with version 2. Preview build passes; durable save/read-back remains unverified without isolated QA.
- [ ] Extend editing through the manager-signed close summary and recorded outgoing wire cutoff. Blocked: the Close request currently has no canonical summary-signature or outgoing-wire association; submitted copies stay protected instead of inferring these events.

## Clarify Attention Needed Status draft refresh
- [x] Restore draft-only setup attention changes and combine all six shared paths with the latest app updates; verification reports no dropped paths.
- [x] Retain separate Banking sub-views, standalone Close/Compliance, connected setup attention and newer Activity & requests/Open items plus close-draft behavior. Newer shared Accounting sections retain the draft's Summary default and removal of bank records.
- [x] 29 focused navigation, banking, setup to-do and command-health tests pass; preview build OK. The newer combined Activity & requests supersedes the draft's standalone Requests tab; the retired unused FundBooks duplicate stays removed.
- Fund-page visual verification remains pending behind required second-step sign-in; the earlier statement that every view was clicked and loaded was not supported. No publishing or production changes.

## CIK Form ID setup (2026-11-25)
- [x] Add the supplied blank company ID-NEWCIK application setup beside SEC identifiers for both staff and managers; preserve the original .EIS and separate setup from assigned identifiers and submission.
- [x] Download verified byte-for-byte against the original, with ID-NEWCIK and all six application sections retained; preview build passes. No identifiers, access, signatures or submissions changed; not published.
- Authenticated fund display remains unverified without isolated QA.

## Official Form D paperwork (2026-11-25)
- [x] Use the supplied unchanged SEC Form D PDF on Compliance and in Form D preparation; keep the recorded-data worksheet separate and preserve manual submission.
- [x] Served PDF is byte-for-byte identical to the supplied 18-page original; seven focused tests and preview build pass. Original first page visually inspected without issues; no regenerated or filled PDF produced.
- Production authenticated filing preparation remains unverified without isolated QA; no production records, signatures, submissions or publishing changed.

## Compliance spreadsheet import (2026-11-25)
- [x] Imported 33 exact-fund CIKs (logged), 22 confirmed Form D accessions and 16 Blue Sky states with confirmed receipt or charge evidence; unverified notices were left out.
- [x] Read back all counts. Not imported because no single exact fund matched: ControlQore SPV 1, Mountain Crest Fund 1, Gymble, Chapter 7, ETHZilla, Eurus, SpaceCraft and Satschel.

## Shared fund Close experience (2026-11-25)
- [x] Use the same manager close data, cards and detail editor for Operations, with Operations-only review and filing controls added; the shared reader also returns the exact fund id needed to refresh Operations decisions.
- [x] Fictional desktop and mobile checks confirm 15 identical details in both views and no Operations controls in the manager view; no page errors, 10 focused tests pass, typecheck and preview build pass. No production records, authority changes or publishing.

## Close detail drafts (2026-11-25)
- [x] Save and reopen incomplete close details without sending them for review or finalizing; drafts stay visible to the fund manager and Harmonious, outside the review queue.
- [x] Keep finalization with the currently authorized roles and retain approval and filing gates; five focused rules and code checks pass.
- [ ] Signed-in draft save/read-back remains unverified because no production close records may be created for testing.

## Investor document email instruction sheet (2026-11-25)
- [x] Create a one-page fund manager guide for adding custom updates and emailing selected investors; distinguish fund-wide availability, reviewed agreements and private investor versions. Single-investor versions without an active fund document do not appear in the bulk sender; the guide names this limit rather than recommending fund-wide exposure.
- [x] Sheet downloadable from Documents, Send to investors; all PDF content visually inspected without clipping, exact served download verified, 14 existing privacy/follow-up regressions pass and preview build OK. No emails, access changes or publishing; live signed-in sending remains unverified.

## Client helper instruction sheet (2026-11-25)
- [x] Create a one-page printable client guide using the actual helper controls and existing access limits; include it in the subscription packet index, instructions and optional checklist, with a standalone download on Documents.
- [x] Seven fictional packet regressions pass; internal page links remain valid, standalone and packet helper pages visually inspected without clipping, exact PDF download verified. No production writes, invitations, access changes or publishing; production verification pending.

## Client perspective purchase-message correction (2026-11-25)
- [x] Identify the personal-purchase gate intercepting the exact-fund staff preview; only server-validated matching fund previews omit that presentation block. No purchase, permission, signature or read-only rules changed.
- [x] 14 focused preview/purchase regressions pass; shared purchase-message content transitions blocked → exact-fund read-only preview → blocked on exit at 1280px and 740px, with real requests blocked and no page errors. Preview build OK.
- [x] Read sibling preview entries, return/exit, investor view/readiness readers, client menus, fund reader/open mode, purchase reader/billing warnings and session schema; findings recorded in the review. No other behavior changed.
- Sandbox validated; production verification pending. Actual authenticated Client perspective and fund data loading were not exercised; two pre-existing broad-source View As assertions fail on the existing name-label fallback, unrelated to this presentation change. Nothing is published.

## Operations navigation overlap (2026-11-25)
- [x] Combine work and approvals, investor progress/checks, dashboard shortcuts and software work into existing-context menus; retain all entitled destinations, alert counts and old links. Fix duplicated parent destinations while preserving unique children.
- [x] Verify destination preservation and duplicate removal with focused regressions; actual shared menu opens Work queue, Investor progress and Software issues at 1280px, 740px and 390px with fictional destinations, live requests blocked and no page errors. No production changes or publishing.
- Sandbox validated; production verification pending. Real staff menu/session and destination-page reads were not exercised.

## Verified EIN and individual SSN capture (2026-11-25)
- [x] Save explicitly verified full US EINs and SSNs to exact-party encrypted storage when blank; atomic first-only saves preserve existing numbers, trust tax choices and signed history. Conflicts open number-free staff review notices, never direct replacement.
- [x] 143 fictional tax-number, identity and approval regressions pass, including secure save/read-back, repeat completion, same-last-four conflicts, exact session links, evidence redaction and locked trust choices; preview build OK. Save is confirmed server-only; no production records changed and not published.
- [ ] Durable verification-provider callback and signed-in read-back require independently isolated QA. Only explicitly verified full numbers returned by a configured check can be captured; ordinary ID checks/partial numbers cannot supply an SSN or EIN.

## Kimberly’s trust signing authorization (2026-11-25)
- [x] Read-only checks confirm Kimberly is an active authorized trustee with approved identity/background checks; the trust side letter is already recorded as signed, and no current subscription signing request is recorded
- [x] Reproduced missing trustee name/title in signing preparation: this trust has no sent prepared draft or document review snapshot, and the merge reader omitted its recorded authorized trustee
- [x] Reuse only the exact investment's active authorized trustee name and recorded Trustee role; retain prepared answers, review gates, verification and signed history. 89 regressions pass; preview build OK
- [ ] Kimberly's actual signing ceremony remains unverified: requires independently isolated authenticated signing QA and an authorized release; no production records changed and not published

## Joe’s old view-only invitation (2026-11-25)
- [x] Investigate Joe’s Home-page entry and helper/contact labels and entry paths; user confirmed Home page, not the original email link
- [x] Redirect old contact links to an existing exact-person, exact-investment live paperwork assignment; never restore removed access or grant signing/money authority
- [x] 72 regressions pass; fictional Home entry, phone save/read-back and old-link recovery checked on desktop/phone with real requests blocked; updated printable trustee guide and preview build OK
- Sandbox validated; production verification pending. Joe’s own screen remains unverified, no production records changed and not published

## Trust side-letter fee summary (2026-11-25)
- [x] Apply exact-investment active, effective side-letter fee/carry values to investor summary and new fee acceptance snapshots; preserve fund defaults, past acceptances and signed history
- [x] 21 fee regressions pass; actual fee card shows 0% fee/carry on desktop, 740px and 390px screens with fictional data and real requests blocked; preview build OK
- Sandbox validated; production verification pending. No production records changed and not published

## Joe’s Erebor invitation (2026-11-25)
- [x] Recognize exact-email live preparer/contact invitations for account creation and portal entry; resolve recorded investment IDs without the legacy table’s missing FK, retaining investment-scoped authority
- [x] Keep helper/contact invitation destinations through account creation; 20 regressions pass and Joe’s email returns eligible through the actual registration form with account creation/confirmation email blocked
- [ ] Assign Joe as Kimberly’s preparer through the existing authorized action; blocked by requester second-step sign-in
- Not published; Joe has no account yet, his saved Erebor contact invitation remains view-only, and his own sign-up/sign-in is unverified

## Trust tax-ID choice (2026-11-24)
- [x] Add trustee SSN / separate EIN choices to trust details using existing encrypted profile storage and recorded tax-ID type, without changing existing trusts or signed documents
- [x] 104 regressions passed; both choices saved and read back in a fictional form at 740px with real requests blocked, no overflow or page errors; preview build OK
- Durable authenticated trust save remains unverified, requiring independently isolated synthetic sessions; not published

## Clickable investor perspectives for fund teams (2026-11-24)
- [x] Extend read-only investor perspectives to exact-fund managers and authorized investor team members, without other-fund or account access; view-only team sees progress, not private answers
- [x] Make all investor steps and completed-by participant views openable; include recorded completion attribution and explicit System/Not recorded labels, keeping certification, signing and money actions protected
- [x] 139 tests pass; manager opens all four steps, saved fictional answers, completed requirement details and preparer view on desktop/390px phone, without overflow, errors or real backend requests
- Live-account verification remains pending because no independently isolated authenticated sessions are supplied; publishing not requested

## Fund-specific signing requests (2026-11-24)
- [x] Keep personal signing cards, agreement lists and counts inside the selected fund; retain all-fund visibility on Signatures
- [x] Test Upper90 versus LaaSy across all three signature sources; verify fund switching in isolated fictional QA, real signed-in Upper90 not exercised
- [x] Read related fund document/signing lists, entry points, senders, completion handlers and database links; no other mixing found, recorded signatures and access unchanged

## Findable outstanding tasks and Girardi fund visibility (2026-11-24)
- [x] Show canonical outstanding requirements on the investor homepage and notifications, including later and waiting items without duplicate completion state
- [x] Diagnose Girardi visibility: Kimberly owns the investment, Dante has an existing invited preparer assignment omitted from home, Joseph has no login; show existing helper/contact assignments without new grants
- [x] Verify task visibility and completed-task removal on desktop/phone in fictional QA; test exact-email, removed access, locked steps and countersignature boundaries. Real Girardi screens remain unverified from their own sessions

## Every fund screen uses the one shared access check (2026-11-24)
- [x] Remaining fund screens ask the shared check (same people get in as before, at a named level)
- [x] "Which funds do I manage" read from one place
- [x] Guard test so new screens can't add their own fund check
- [ ] Database rules (deal room and direct browser reads) still use their own fund manager check; separate change

## No repeat questions (2026-11-24)
- [x] Complete your profile and new personal investing profiles start with details already on file; investor still confirms
- [x] W-9 uses the tax ID already secured for that investing profile (only last four shown); new profiles now secure the full number
- [x] Sign-off name/title, older document screen ownership/tax type and older funding screen sending bank start filled in
- [x] Fund minimum: clearing or changing it updates both setup copies
- [x] 13 investments with two amounts: commitment counts (Alyssa's choice); every screen, email, document and payment check now reads it
- [ ] Trusts/companies: new ones have no recorded owners yet, so nothing to reuse; no current cases

## Submit subscription happens on its own (2026-11-23)
- [x] Once all investor signatures are confirmed, the subscription submits with no extra click
- [x] Chris Par's Erebor subscription submitted; no other in-progress investment had the same gap

## Shared screen video links (2026-11-23)
- [x] Share link on each screen video in Screen recordings; page replays stay private
- [x] Viewers type name and email before watching; every viewing listed with time, device and address
- [x] Link can be copied again, replaced or turned off; works 30 days; camera/microphone only when chosen

## Helper-run identity check (2026-11-23)
- [x] Helpers (investor's helper, fund managers/team, Harmonious) can run the investor's identity check with an ID photo, no selfie
- [x] Clears only when the ID is genuine, current, and name and birthday match the record; watchlist screening runs too
- [x] Card on the investor record and on the helper's details page; three tries a day; every try recorded
- [x] Investor's own sign-in still asks for the selfie (user choice)

## ROAS billing in the Operations menu (2026-11-20)
- [x] "ROAS billing update" and "ROAS payments" no longer hide as a sub-list under Clients
- [x] Both sit under their own "ROAS client billing" menu section, always visible
- [x] Menu test added; 16 menu tests pass; preview build OK

## Erebor cleanup (2026-11-20)
- [x] Kimberly's side letter now named for the trust (new version; original kept)
- [x] Three leftover side letter requests declined with reasons
- [x] Withdrawn test account's signing request cancelled, so Thomas no longer shows as waiting
- [x] Final close date set to Nov 20, 2026; fund stays open

## Kelby sign-in (2026-11-19)
- [x] Found why: his company's email scanner opened and used up his reset link; first invite link was replaced by a second one
- [x] Password reset links now need a Continue click, so scanners can't use them up

## Test investors (2026-11-19)
- [x] @harmonious.co emails are automatically test investors (new, existing and changed emails)
- [x] Test investors go through every step, labeled, and never count in fund totals, dashboards, cap tables, filings or K-1s
- [x] Staff can mark or unmark other investors as tests with a reason; Harmonious emails always stay tests
- [x] Jenner Smith: no current investment on the platform; his old Digital Irish session stays unfiled

## Power of attorney carries real authority (2026-11-19)
- [x] Accepted document grants exactly the powers it lists, through the one authorization engine
- [x] Money, bank or wire changes, identity checks, sign-in security and access grants can never come from a power of attorney
- [x] Named person's account matched by exact email, or linked by staff or the account holder
- [x] Nothing opens until the named person accepts the grant; revoking or replacing ends it at once
- [x] Card shows what the person may do, their account link, and the live state
- [x] Signing needs the document types named in the document, with a fresh identity check each time
- [x] Signing authority fails closed: if the document can't be attached to the grant, the grant is taken back rather than left standing
- [x] Clicked through on the fictional sandbox: link, accept-before-use, revoke with reason, reject with reason
- [ ] Company (client) powers of attorney still grant access only through client team access; no automatic company authority

## Report Cards complete build (2026-11-18)
- [x] Report Cards as a service: whole client (standalone) or one fund (add-on); staff always
- [x] PDF, spreadsheet, Excel and data-file downloads with permanent download history
- [x] Investor progress funnel per fund
- [x] Grade change alerts and figures-to-check alerts
- [x] Compare two report cards side by side
- [x] Request access to a published report card; approver or fund manager decides (up to 30 days)
- [x] Company menu Report Cards page for standalone clients


## Investor verification and certification (2026-11-18)
- [x] Identity card shows verified once the ID check passes (onboarding portal)
- [x] Same on the investor app journey Verify card
- [x] Certified citizenship fills a blank profile citizenship (plus one-time fill)
- [x] 4D Snoretox requires accreditation confirmation (option 2)
- [x] Staff screens say "Not required" instead of done when a fund doesn't require accreditation (option 3)
- [x] Certify buttons: each shows Certified on its own; no three-at-once blinking

## Investor blocked issues (2026-11-17)
- [x] "Resolve exception" on the investor page resolves the issue right there (no trip to the review queue)
- [x] A later wire that completes the amount clears its own out-of-date shortfall alert
- [x] Show the reason under "Blocked" so Ops knows why
- [x] Same fixes swept: capital call wires clear their own shortfall alerts; Operations work queue shows the plain reason

## Portfolio Reporting & Analytics phase 1 (2026-11-11)
- [x] Consolidated portfolio on Wealth (manual, CSV import, fund records; source labels; connected accounts excluded while in test mode)
- [x] Ownership look-through (entities, percentages, no double counting, incomplete-ownership flags)
- [x] Private investments (fund records + outside commitments/cash flows, value history)
- [x] Performance (XIRR, multiples, TWR with 3+ values, periods/assumptions/warnings)
- [x] Allocation and cash needs (type/sector/region/currency, unfunded, announced calls/distributions as projected)
- [x] Quarterly report PDF/CSV, fixed published versions, shown in investor Reports
- [x] Data quality, import preview/validation, duplicates, change history, access (owner edits; delegate/staff read only)
- [x] Fictional sandbox demo (/qa-sandbox → Consolidated portfolio) walked end to end; 17 model tests
- Phase 1 validation (release status: Sandbox validated; production verification pending)
  - [x] Access: owner/delegate/staff/manager/revoked/scoped/direct report links tested (18 tests); only whole-person sharing opens a portfolio
  - [x] Ownership: diamond, nested, circular, partial, missing %, duplicates tested
  - [x] Quarter reports list left-out holdings and warn when incomplete
  - [x] Currencies kept separate in totals, allocation, returns
  - [x] Returns: later cash excluded, ownership scaling, TWR needs values on every cash-flow day
  - [x] Reconciliation: screen = stored copy = CSV = PDF; published copy fingerprinted and fixed
  - Summary: 8 checks, 7 pass, 1 blocked (real pages: 4 sub-checks blocked)
  - [ ] Real-page production checks (attempt 2026-11-11, signed in as the account owner, read-only). Status stays: Sandbox validated; production verification pending.
    - Loading: Blocked. /wealth and /investor-reporting?section=reports both stop at the two-step sign-in screen; no page errors. The owner now has a verified authenticator, but a second-step code from the owner's phone is required and cannot be supplied by the builder.
    - Navigation: Blocked (same reason; Consolidated portfolio tab not reachable).
    - Report visibility: Blocked by missing prerequisite. Production has 0 published portfolio reports (0 for this account, 0 overall) and 0 portfolio holdings for this account; none created to pass the check.
    - Downloads: Blocked (no published report to download).
    - 2026-11-11 auth handoff finding: setup screen was an app issue. The gate read enrolled factors from the cached browser session copy, which can lack them (the builder's test session did); the sign-in service reported 1 verified authenticator. Fixed: gate now reads factors from the sign-in service. Rechecked with the builder session: both pages show "Confirm it's you" with the code box. Builder sessions cannot complete the code, so the owner runs the real-page checklist and reports results.
    - Evidence for "no reports": direct database count (read-only, all owners) = 0 published portfolio reports, 0 portfolio records, 0 wealth observations. Not inferred from a page.
    - 2026-11-11 isolated QA of the sign-in fix (fictional sign-in service in /qa-sandbox "Sign-in check"; 0 real backend requests, 0 page errors):
      - Enrolled user with out-of-date session sees "Confirm it's you": Pass (automated + browser)
      - Unenrolled user completes setup; wrong setup code stays on setup: Pass (automated + browser)
      - Failed lookup shows "We couldn't check your sign-in security" with Try again, no enrollment offer, no entry; recovers to code screen after outage ends: Pass (automated + browser)
      - Valid code opens the requested page; invalid code stays blocked: Pass (automated + browser)
      - Regression on preview with the builder test session (read-only): both pages show "Confirm it's you": Pass (browser)
    - Environments: preview results are owner-verified preview results only; preview shares production data but does not prove the live site has the fix. After publishing, repeat loading and navigation on the live URL. Production verified needs all four checks to pass on the live site.
    - To unblock: owner signs in to the preview and enters the authenticator code (session then carries the second step), and an authorized owner publishes a real quarterly report through the normal flow. Mark "Production verified" only after all four pass.
- [ ] Later phases (not started by design): automated custodian feeds, benchmarks, risk, rebalancing, multi-currency conversion

## Bookkeeping remaining issues (2026-11-10)
- [x] Organization and entity names on client confirmation, staff queue, request detail and quote selection; canonical IDs, server authorization, only the note editable on bookkeeping requests.
- [x] Quotes for entities not on file stay drafts marked "Coverage check pending"; link entity on the quote page reruns coverage and open-request checks; submit, SOW draft and send rerun them again.
- [x] Managed Bookkeeping (all options) "Not yet available" for GP, management and operating companies.
- [x] One open bookkeeping request per entity enforced by the database (duplicate submissions).
- [ ] Signed-in QA checks: blocked. Harmonious QA project is 53 database changes behind, lacks the new bookkeeping pages, and its current isolation must be verified from its own chat; then fictional records and a human authenticator enrollment.

## Document-open analytics (2026-11-04)
- [x] Instrument existing investor fund document render, successful tax preview and issued signing-session handlers; category/evidence only, no recipient, record IDs or URLs.
- [x] One event catalog registered and validated; 40 document/signing/prefill regressions passed, preview build OK. Existing legal readership already records named source access separately.
- [x] Per-investor "Who has signed" on Send documents: recorded sends, signed-in opens and canonical signatures; email opens never counted. Not published.

## Pre-account subscription emails (2026-11-04)
- [x] Send prepared subscription requests to the recorded investor email with their authorized personal invitation when no account exists; manual sends retain both invite and document request.
- [x] Thirteen fictional email/invitation regressions passed; preview build OK. No live recipients, links or emails used for testing.
- [ ] Live delivery and account creation/signing read-back require isolated synthetic QA and publishing; not verified or published in this turn.

## Steven’s questionnaire completion correction
- [x] Confirm exact ROAS record: only accreditation saved, imported submission markers, no executed subscription.
- [x] Replace timestamp-only completion in shared readiness, fund roster, progress, directory gaps and reminder eligibility with validated applicable answers and submission evidence.
- [x] 100 focused regressions passed, including imported accreditation-only answers, applicable/conditional requirements, saved-answer read-back and fixed per-fund query count; preview build OK.
- [ ] Steven’s live import markers remain unchanged because this draft has no copy of his record and cannot write to the app’s data. Corrected display requires accepting/publishing; authenticated live display is unverified.

## Fee and carry review emails (2026-11-04)
- [x] Existing Fees & Terms draft edits now notify, not only new drafts; pending post-signing fee requests use the managed sender and eligible non-requester staff approver. Manager links open Approvals directly; revision-specific keys deduplicate retries. Approval rules unchanged.
- [x] 53 focused regressions passed, including pending draft save → notifier, managed single-recipient routing, revision deduplication and staff/non-requester boundaries. Sender domain verified; preview build OK. No live fee changes made for testing.
- [ ] Live email delivery requires publishing and an actual authorized pending-change event; no live economics changed or email sent for QA.

## Automatic subscription preparation (2026-11-04)
- [x] Prepare through canonical mutation/webhook reconciliation, including final fee acceptance; retain access, review, signature and funding checks and prepared versions.
- [x] Remove routine preparation tasks and staff preparation button; signing retains a defensive checked opening path.
- [x] 83 focused regressions passed; fictional shared checklist checked on desktop/440px with no preparation task/button, premature signature action, overflow or runtime errors. Preview build OK. No live records, emails or signatures changed.
- [ ] Durable personalized document/signing read-back requires independently isolated synthetic signing QA; not published.

## Chris’s completed W-9 status (2026-11-04)
- [x] Reuse current exact-profile certified tax routing when legacy tax facts are absent; retain changed answers, review, expiration and supersession boundaries. Chris’s certified W-9 read back at 19:05:55 UTC with no legacy tax-fact row, explaining both false tax tasks.
- [x] 80 focused regressions passed; shared fictional staff checklist shows Tax complete without duplicate tax actions on desktop/440px, no runtime errors or overflow. Preview build OK. No live answers, signatures or emails changed.
- [ ] Durable investor signing/preparation read-back requires independently isolated synthetic QA; not published.

## Direct investor accreditation review
- [x] Route Review accreditation to the exact investor's existing evidence/review section instead of Fund Approvals, including Investor 360; preserve approval authority.
- [x] 21 focused regressions passed; actual investor review button selects Documents and focuses Accreditation on desktop and 522px with fictional data, no runtime errors. Preview build OK. No approvals changed; not published. Durable authenticated review and Investor 360 navigation remain unverified.

## Accreditation waiting details
- [x] Add small accreditation-only detail beneath the staff/manager checklist waiting status using existing canonical states; no approval, document or investor-flow changes.
- [x] 40 focused regressions passed; real checklist rendered with fictional missing/review states at desktop and 522px, no overflow or runtime errors. Preview build OK. No decisions changed; not published. Durable authenticated review remains outside this presentation-only update.

## Applicable financial background within investor questionnaire (2026-11-04)
- [x] Group applicable financial background inside Investor questionnaire, not a separate Sign task or Verification form. Reuse exact-party citizenship/residence/occupation/business nature and current compliance answers; required-answer counter excludes optional questions. Staff BSA records remain private.
- [x] Conditional source-of-funds/wealth follow-ups appear before save; existing server risk review and investor certification stay intact. No unsupported compliance exemption introduced.
- [x] 100 focused tests passed; actual financial questionnaire fictional saved occupation → conditional fields → confirmation → completed panel removal verified on desktop/440px without runtime errors or overflow. Preview build OK; no live records/emails changed.
- [ ] Durable complete investor questionnaire and signatures require independently isolated synthetic QA; fictional financial-panel verification is not full journey acceptance. Not published.

## Outside-signed subscription review (2026-11-04)
- [x] Share outside-signing facts between investor steps, readiness and protected approval checks; conditionally advance completed subscriptions to manager review after saves.
- [x] Make the checklist approval button open confirmation directly, derive its availability from canonical facts and refresh related screens after saves/approval.
- [x] 129 focused tests passed, including fictional server approval/read-back and idempotent review advancement; preview build OK. Direct confirmation inspected at desktop and 522px.
- [ ] Durable signed-in approval/email delivery and pre-submit undo click-through remain unverified, requiring independently isolated synthetic QA. Not published; Doug was not approved and no live emails were sent.

## Connected investor steps (2026-11-04)
- [x] Reuse exact-party name/address/birthday and questionnaire fallbacks in tax review; reuse canonical determined W-9 routing without writing inferred answers. Saved tax answers and required confirmations stay authoritative.
- [x] Wait for successful subscription preparation before opening the existing signing page; preserve readiness and signed versions. Changed tax details require a fresh review.
- [x] 108 focused regressions passed; actual TaxSignPanel fictional name reuse → preview → changed-name re-review → fictional signature → masked read-back checked on desktop/mobile with no runtime errors. Preview build OK, no real records/emails/signatures used.
- [ ] Durable real signing and automatic personalized subscription PDF generation remain unverified; require independently isolated signing-provider QA. Not published.

## Subscription preparation availability error (2026-11-04)
- [x] Replace the preparer's investor-ownership fee lookup with existing exact-investment access and current-version acceptance checks; investor acceptance/signing remain unchanged.
- [x] 118 focused preparation, readiness, signing and investor-record tests passed; preview build OK.
- [ ] Authenticated preparation and Chris's signing read-back require independently isolated synthetic QA; no real records, emails or signatures used for testing. Not published.

## Government ID fund-card clarity
- [x] Show approved login ID evidence on canonically approved fund cards, retaining original investment evidence and unchanged decisions/access.
- [x] 43 focused identity/evidence regressions passed; preview build OK. No decisions, records or permissions changed.
- [ ] Visual check remains unverified: fictional component harness did not render. Authenticated real-record display requires isolated synthetic QA; not published.

## Investor 360 and fund status alignment
- [x] Replace legacy application check summaries with exact-investment canonical readiness, including onboardings without an application.
- [x] Reuse the shared InvestmentChecklist on Overview, Profiles, Investments and Identity; retain separately labeled historical evidence and unchanged permissions.
- [x] 72 status, authorization and readiness regressions passed; shared fictional checklist inspected on desktop and 522px, preview build OK. No live records, approvals or emails changed.
- [ ] Authenticated end-to-end comparison requires independently isolated backend and synthetic sessions; not published.

## Automatic Verification to Sign
- [x] Advance completed Verification during canonical reconciliation, not page reads or investor Continue clicks. Person identity fanout reconciles even when no facts changed; open Verification pages refresh and move to Sign.
- [x] Preserve failed, expired and incomplete verification, signatures, funding and admission controls.
- [x] Reconciled all four through Alyssa's authorized action: Chris advanced to signature, nextStep=sign, one audit event across repeated reconciliation. Alyssa and Steve lack accreditation; Kimberly lacks trust documents, trustee/authorized signer. No overrides.
- [x] 44 focused checks passed; conditional current-stage update prevents repeat advancement; stored stages and event counts read back. Preview build OK.
- [ ] Investor-screen automatic switch and durable concurrent event validation require isolated synthetic QA; live code not published.

## Manager-led routine fund work and review emails
- [x] Add explicit exact-fund designated reviewer access without upgrading existing assistants/viewers.
- [x] Connect routine minimum edits, terms, questions, document and side-letter reviews to existing canonical actions and authorized fund-team controls. Manager can designate the review email owner.
- [x] Send one event-specific email to the responsible authorized reviewer after pending work is saved; preserve existing investor/signing notices. No old-item sweep or live sends.
- [x] Keep protected money, identity, access, filings and signatures unchanged; retain Harmonious stalled-item visibility. Side-letter decisions now commit version, state and audit atomically.
- [x] 94 permission/notification/regression tests passed; fictional routine minimum save and return/read-back verified without runtime errors; preview build OK.
- [ ] Durable designated-reviewer grant, approval and email delivery verification needs independently isolated backend and synthetic sessions. Not published; no live reviewer assignments or emails sent.

## Erebor $100,000 minimum (2026-11-03)
- [x] Save $100,000 through Alyssa's authorized fund save with her supplied reason, Fund Manager request; offering read-back confirms 10,000,000 cents.
- [x] Correct unsigned subscription as approved, signing-confirmed version 4, activated new_only through Alyssa's account; resign=0. Stored DOCX download verifies $100,000.00 and no $500,000.00. PPM already agrees; signed OA and investor history unchanged.
- [x] Verify saved minimum and document content. Onboarding/public minimum readers now prefer offerings over legacy setup; 67 focused tests pass, preview build OK.
- [x] Chris's exact investment authorized read-back: $250,000 amount valid, identity/screening/eligibility valid, Verification complete, nextStep=sign. Remaining tax answers, subscription answers and signatures belong in Sign, not a verification block.
- [ ] Chris's own signed-in Continue → Sign click remains unverified: real-investor impersonation is not QA; no independently isolated synthetic end-to-end session supplied. New code not published in this turn; live fund/document data updates are saved.

## Old Erebor PPM access removal (2026-11-03)
- [x] Removed four confirmed Justin-naming PPM review draft files from ordinary Files and the review collection, retaining private copies.
- [x] Added sealed-version checks to both direct template download endpoints and restrictive storage/template read policies; reason-logged Super Admin archive access remains separate.
- [x] Eleven focused tests passed, preview build OK, live read policies confirmed, current approved Erebor_PPM_v8.pdf unchanged.
- [ ] Exact screenshot attachment/link remains unidentified: original sealed PPM and older Files drafts were found, but the 73-page preview origin requires its source link; authenticated end-to-end checks require isolated synthetic QA.

## Team daily-work audit (2026-11-03)
- [x] Reviewed tasks, handoffs, follow-ups, software issue retests and work-area navigation for missing actions and lost work.
- [x] Added exact-item alert links, Follow up due, shared task visibility, open-before-history reads, live badge refresh, visible partial-result/retry states and discoverable staff issue links; collapsed new-task, filter and advanced forms. No live assignments or publishing.
- [x] 110 focused regressions passed; actual task page fictional alert → handoff → acceptance and next-step save → cleanup removal passed. Failed-retest note gating checked. Preview compiles.
- [ ] Durable staff handoff/next-step/issue retest and RPC read-back, blocked by independently isolated backend and synthetic-session evidence. Two page-load split-export defects were repaired and preview build passes; a fresh full-page browser run remains unverified after the final test harness stalled.
- [ ] Wider request/task atomic creation, follow-up clearing and recorded passed-retest evidence need transactional QA/release in independently isolated records; existing request/task sync tests pass but do not verify these failure paths.

## Trust profile correction (2026-10-30)
- [x] Found trust type saved but display label retained the individual name.
- [x] Synchronize legal/display names through conversion and existing profile correction saves, refresh readers, retain personal verification/history.
- [x] 77 investor-record, participant and document-requirement regressions passed; preview build OK.
- [ ] Kimberly’s recorded name remains J Girardi; requested J GIRARDI K GIRARDI REV TRUST save returned 403 through Alyssa’s normal authenticated endpoint. Requires authorized platform sign-in; no bypass or direct database update. Durable QA requires isolated records/sessions; not published.

## Investor invitation visibility (2026-10-30)
- [x] Steve's exact ROAS invitation was accepted October 30 at 19:52 UTC, expires November 29; no resend needed and no email sent.
- [x] Put the shared invitation card on investor Overview with status, recipient, last-email date, copy and authorized send/resend, refresh and truthful send errors; no authority or link replacement changes.
- [x] Six invitation status/permission checks passed; preview build OK.
- [ ] Visual control check did not render in the fictional harness; durable authenticated read-back requires isolated QA.

## Fund setup to-do usability (2026-10-30)
- [x] Replace generic answer/check-off forms with direct existing setup and approval actions; terms completion uses the authorized approved-terms projection, never a note.
- [x] Remove the repeated fund-change summary on Overview.
- [x] 20 focused checks passed; actual to-do control with fictional terms navigates to approvals and displays approved completion with no answer field or duplicate action at 522px. Preview build OK.
- [ ] Durable signed-in fund read-back needs independently isolated QA; not published and no real approvals changed.

## Arbitration saves and existing EIN (2026-10-30)
- [x] Restore arbitration city/state in staff and manager read projections and canonical edit saves; previously saved values remain intact.
- [x] Existing EIN suppresses SS-4 preparation and reminders, preserves historical forms, and leaves EIN evidence requirements intact; new sends/reminders check EIN server-side.
- [x] 28 focused regression checks passed; no live fund facts, approvals or emails changed.
- [ ] Durable staff/manager save and reload verification needs independently isolated QA; publishing has not been requested.

## Launch approval clarity (2026-10-30)
- [x] Economics completion reads approved canonical terms and refreshes after approval; duplicate task blockers removed; exact unfinished tasks link to existing setup/approval/document/banking pages.
- [x] 44 focused safeguards passed; preview build OK. No real approvals performed.
- [ ] Live approval read-back requires independently isolated QA; the screenshot does not identify the fund for record-specific diagnosis.

## Personal onboarding access recovery (2026-10-30)
- [x] Confirm Steve's successful login and repeated denied onboarding reads; no supporting account, investment or person-request verification row found despite a Person approved label.
- [x] Reuse shared account verification gate before personal onboarding mounts, providing start/continue/check-again instead of repeated denied reads; no approvals fabricated.
- [x] 28 onboarding/account-verification tests passed; preview build OK.
- [ ] Authenticated synthetic read-back requires isolated QA. Steve's supporting verification must be recovered or he must complete the existing check; live release needs publishing.

## Kimberly investor clarity (2026-10-30)
- [x] Confirm canonical Erebor person/profile name is Kimberly Girardi and account identity check is approved; Joe/Dante occur in original verification evidence, not current investor fields.
- [x] Add a direct investor-details correction shortcut for staff and managers, and separate current investor identity from historical verification evidence without changing permissions or decisions.
- [x] 78 focused investor-record, edit-window and verification tests passed; preview build OK.
- [ ] Live staff/manager read-back requires independently isolated QA and synthetic sessions.

## Uploaded tax-form handoff
- [x] Exact-investment uploaded tax copies show certification review pending, not an investor reupload task. Valid certified forms and renewal requirements retain precedence.
- [x] Investor Sign acknowledges the copy already on file; investor-record checklist opens Documents or verification Details directly. No tax certification, compliance or funding decisions changed.
- [ ] Authorized tax certification of Doug's outside-signed W-9 still needs the existing protected tax workflow; uploaded-copy acceptance cannot certify it. Durable investor read-back requires independently isolated QA.

## Investor onboarding simplification (2026-10-29)
- [x] One plain-language identity + screening line on fund rosters and investor detail badges; raw KYC/AML values and duplicated prefixes removed.
- [x] Saved wire details (sending bank, sender name) prefill future wire confirmations and the funding-bank questionnaire questions.
- [x] One cross-investor to-do list on the manager fund page linking uploaded documents, accreditation, subscription approvals, countersignatures, verification and questionnaire work; exact-fund authorization retained.
- [x] 41 focused tests pass. Durable authenticated read-back blocked on independently isolated QA.

## Manager-approved wire instructions
- [x] Confirmed canonical manager approval already opens investor wire access before final admission; made Approve to send funds explicit with confirmation/undo and a clear investor Next button.
- [x] Bank-read errors now surface with retry; wire-sent reporting appears only after instructions load. 78 tests passed; preview build OK. No approvals, bank changes or wires performed.
- [ ] Authenticated approval → investor read-back needs independently isolated QA and synthetic sessions; legacy application-only wire reader remains separate and was not widened.

## Approval foolproofing
- [x] Shared approval confirmation offers Go back and a five-second Undo before submission; completed history remains unchanged.
- [x] Applied to fund terms, questions and investor copy approvals; larger relevant text and a named primary next action.
- [x] 16 focused tests passed; phone-size fictional Go back → Undo → confirm → approved-copy read-back passed without runtime errors.
- [ ] Durable authenticated verification requires independently isolated QA and synthetic sessions; other approval surfaces are not covered by this scoped pass.

## Manager investor documents and tax forms
- [x] Exact-fund managers upload and approve supporting documents and signed W-9/W-8 copies on investor Documents; inbox uses the same guarded review. Certification, identity, accreditation, bank and tax-return release remain separate.
- [x] 21 focused safeguards passed; fictional manager upload → approve → approved-copy read-back verified without runtime errors. Preview build OK; no live copies or decisions changed.
- [ ] Durable authenticated verification requires independently isolated QA and synthetic sessions.

## Fund manager responsibility and simple progress
- [x] Exact-fund managers save and approve versioned economics and manage recorded fund signers; shared person edits, bank checks, financial release, signatures and global identity remain protected. No live records changed.
- [x] One next action on manager setup and activity, with expanded open work and responsibility; existing Operations queue continues to show stalled onboarding and fund drafts, without new assignments or queues.
- [x] Focused manager/history/signer safeguards and fictional Continue-to-documents checks pass without runtime errors; preview build OK.
- [ ] Durable manager save/approve/read-back and wider handoff acceptance blocked on independently isolated QA with synthetic sessions. Legacy submissions, protected reviews and report release are not represented as fully delegated.

## ROAS existing investor paperwork and verification
- [x] Read current verification results for all ten recorded ROAS investors, each with a saved session reference; Doug already has 23 saved questionnaire answers and recorded personal-information confirmation.
- [x] Located Doug’s October 9 prior subscription copy and uploaded September statement marked new accreditation proof; identity is approved, AML remains review. Eight provider sessions report Approved; Dinesh and Michael remain In Review. No decisions changed.
- [ ] Open Doug’s private paperwork, review accreditation applicability, and save any missing exact-party facts/connections through existing authorized services. Blocked by Alyssa’s normal authenticator sign-in gate; no private copies opened, answers overwritten, certifications submitted or verification/funding approved.

## Erebor Kim contact correction
- [x] Recorded verification-document name is Kimberly Girardi; submitted expected name is Joe Girardi, with a name-mismatch warning. Existing individual investment remains Kimberly’s; no identity or approval transferred.
- [ ] Correct Kim’s contact email to pinklady55@comcast.net through the existing authorized review. Blocked by requester authenticator setup; no email changed. The previous dantegirardi28@gmail.com remains recorded, and its investing-party identity requires explicit confirmation before reassignment.

## Direct Fund Setup approval buttons
- [x] Put Approve beside Edit on saved class terms and at the additional-question heading, reusing existing version approval and permissions without changing records.
- [x] Verified visible heading approvals on desktop and 440px, clean-draft enablement, unsaved-question lock and hidden unauthorized terms action; 50 safeguards passed, preview build OK. No real approvals performed.
- [ ] Durable authenticated approval/read-back remains blocked on independently isolated QA.

## Single-approval simplification
- [x] Replace routine preparer separation with one existing-authorized human approval for economics, questions, document reviews, record-only side letters and marketing content. Matching document/side-letter DB checks retain exact-fund authority and history. Amount-free SERVICE_CHANGE/ENTITY_ACTION bypass the staff handoff only, fund-manager decision and configured counts retained. Money, identity, access and live-release gates unchanged; no pending ROAS approval.
- [x] Separate approvals from contractual signatures: existing MSA and fund countersignatures retained because counterpart/electronic-signature language does not establish single-party completion. No retrospective execution or policy waiver.
- [x] Approved scoped plan, kept shared fund Approvals screen, removed covered second-reviewer prompts and checked the authorized preparer's enabled fees approval on fictional desktop/440px views. 128 focused policy, authorization, transactional document/history and protected-financial tests passed; preview build OK.
- [ ] Authenticated save → approval → investor read-back blocked pending independently isolated backend and synthetic sessions. No live records used for QA. Optional signature removal waits on a reviewed governing version expressly allowing it.

## AI questions from custom fund agreements
- [x] Read explicitly selected PDF/Word fund versions and draft source-backed questions and answer choices for staff/exact-fund managers in the existing question editor. Source approvals precede question publication, saved provenance immutable.
- [x] Safe exact-party factual mappings feed existing blank-only prefill; existing answers retained, no AI-generated certifications, signatures or eligibility decisions. Dirty edits disable approval and AI regeneration.
- [x] Actual streamed AI call read a fictional Word agreement and returned two evidence-backed questions; fictional desktop/440px document selection, evidence and dirty-approval locks passed without overflow/runtime errors. Focused regressions passed; preview build OK. No real agreements, answers or approvals changed.
- [ ] Authenticated document → AI → draft save → independent approval → investor answer read-back blocked pending independently isolated QA and synthetic sessions; no client-ready claim.

## ROAS email agreement recovery
- [x] Searched all three accessible email connections; matching Sales Email is operations@harmonious.co. Recovered the September 8 completed MSA and August 24 LPA signature-request copy through the connector, archived through Alyssa's authorized uploadFundFileFn, and verified downloaded saved bytes by SHA-256. No activation, approval, contract status or signature changes.
- [x] Excluded duplicate/partial MSA notices, unrelated investor correspondence, formation/EIN documents and tax reminders from agreement imports. No additional PPM/subscription attachments found in these connected mailboxes.
- [ ] Signed Business BSA Profile retrieved but not placed in the fund's general document library: requires a staff-only compliance archive destination, since general fund files are client-readable.


## Fund approval discoverability
- [x] Use Fees & terms in setup labels and expose primary Approvals plus a visible Review approvals shortcut on fund pages. Historical task titles remain unchanged.
- [x] Staff Approvals opens Fund setup approvals with existing Fees & terms, Documents and Investor questions review tools, mounted only when selected; no authority or records changed.
- [x] 25 existing fee, question and document safeguards passed; fictional shortcut and review-section click-through inspected at 440px without overflow or runtime errors. Preview build OK.
- [ ] Authenticated approval/read-back blocked on independently isolated QA; no live approval performed. Fictional navigation harness is not evidence of authenticated fund access.

## ROAS documented class fees and carry
- [x] Read subscription Section 1 and its incorporated LPA Sections 2.4(b), 10.4(c)-(d), 10.7. Saved existing draft through Alyssa's authorized canonical save: all four classes 2% annual capital-account fee, quarterly arrears; 0% Section 3.4 incentive allocation with separate B tiered allocation recorded. Preserved ranges, preferred returns and draft status, no approval/publication.
- [x] Database read-back confirms exact terms, retained ranges and no approver; 51 focused tests passed and preview build OK.
- [ ] Normal UI read-back blocked by authenticator requirement; no MFA bypass attempted.

## Fees and terms screen redesign
- [x] Simplify canonical terms editing, side-by-side class comparison, focused class editing, investor assignment and approval status without changing terms or authority.
- [x] 56 existing terms, class and authorization checks passed; actual controls rendered with fictional data and blocked record requests. Comparison, editor, defaults, search and approval locks inspected at desktop and 440px without runtime errors or page overflow. Preview build OK.
- [ ] Authenticated save/approval/assignment read-back blocked on independently isolated QA and synthetic sessions; no live terms, investors or approvals changed.

## Linked legacy investor navigation
- [x] Route legacy roster names and Open investor actions to uniquely linked same-fund canonical onboardings; use their canonical menus, retain legacy fallback and existing authorization. No live records changed.
- [x] 71 focused regressions passed and fictional linked/unlinked navigation/menu checks passed; preview build OK. No real records, sessions or emails used.
- [x] Expanded navigation edge cases and reran 149 focused link, host, investor-record, authorization and QA-safety tests: all passed. Fictional menu click-through passed without runtime errors; independent review found no routing regression. Full roster name/Open consistency across both surfaces remains unverified by a component-level browser test.
- [ ] Authenticated roster-to-record read-back remains blocked on independently isolated QA and synthetic sessions.

## ROAS 2026 and 2027 invoice correction (2026-10-28)
- [x] Correct the initial White Glove proration to $4,956.52 for Q3 2026 (August 24 through September 30, due now), without changing Q4 or future renewals; 20 focused tests passed. Invoice issuance remains blocked as below.
- [x] Update entity-specific planning terms, reported paid/due/future display and January 1 future-year visibility on both staff billing pages; invoice receipts remain separate.
- [x] Correct quote and SOW lines to the final prices (management financials annual $7,500, management annual charge $2,500, LP annual $2,500, White Glove Q3 prorated $4,956.52 added), link the SOW to ROAS Hedge LP, and send it for client review with a sign request notification for Ross at next login (2026-10-28).
- [x] Create draft invoices with the Mercury payment links: White Glove Q3+Q4 $16,956.52 (ROAS Hedge LP) and management company balance $1,500; both drafts pending SOW signature.
- [ ] Issue and send the two draft invoices after Ross or James signs the SOW and the invoices pass review; no invoices issued or recurring services activated yet.
- [x] 28 focused checks passed for concrete amounts, annual/quarterly due dates, balances and year visibility; authenticated page inspection stopped at authenticator enrollment, no bypass.

## Missing investment/application link safeguard (2026-10-27)
- [x] Remove stale-approval fallback for missing investing-person links; 73 offline tests passed and preview build OK. Missing links now block funding/compliance reads rather than imply Approved; no live records changed.
- [x] User confirmed the $50,000 investment is separate from the older signed $2,500,000 application; prepare an atomic dedicated-application action without copying approvals/signatures or reusing canceled history.
- [x] All 82 offline verification and separate-application transaction tests passed; preview build OK. Creation/link/audit rollback and retry checks passed without live writes, sessions, emails or decisions.
- [ ] Apply the dedicated link to the active investment after draft acceptance installs the authorized action; no live records changed in this draft.

## Exact investing-party verification and funding (2026-10-27)
- [x] Use explicitly application-linked person checks for legacy funding reads/actions and investor/fund compliance details, without account-based matching or weakening pending/review/declined results.
- [x] Stage atomic future person-to-active-application verification synchronization with retained audit evidence; applies on draft acceptance only, no backfill or live writes. Account identity decisions remain separate and do not approve an investing party.
- [x] All 72 offline exact-person, verification-decision and atomic synchronization regressions passed; preview build OK.
- [ ] Durable authenticated funding acceptance remains blocked on independently isolated QA and synthetic sessions; no live verification, signing or money records changed.

## Monitoring document review and cross-tab inactivity (2026-10-22)
- [x] Confirm and repair uploaded PDF/short Word review completion through shared in-page rendering, with explicit downloaded-copy confirmation on display failure; signing authority unchanged.
- [x] Share account-scoped browser activity across tabs, clear idle warnings after remote activity/Continue and guard automatic sign-out once.
- [x] Ten focused regressions and fictional browser checks passed: PDF end gating, short PDF/Word, failed rendering fallback, cross-tab Continue, preserved active session and single timeout sign-out; preview build OK, no live services/data used.
- [ ] Authenticated subscription save/read-back — blocked until independently isolated synthetic QA exists; no real investor signature or session changed.

## Staff ROAS payment tracking (2026-10-27)
- [x] Add a staff-only payments page linked from ROAS billing and invoice navigation, using canonical invoice balances and recorded payment dates.
- [x] Show annual LP and management K-1 terms separately with service-keyed invoice evidence; partial invoice receipts never imply a paid set, missing service periods remain unassigned.
- [x] Payment calculation and authorization tests plus fictional paid/partial/history/year interactions passed, no runtime errors or compact-screen page overflow; no real records changed.
- [ ] Authenticated real-record page verification remains blocked on independently isolated QA and synthetic sessions.

## ROAS billing update consolidation (2026-10-27)
- [x] Added staff-only /ops/billing/roas-update as the one read-only place for the ROAS draft quote terms, recorded invoice balances, annual K-1 sets, conditional filing-fee range and next steps; linked from Operations billing and searchable navigation.
- [ ] Authenticated page read-back remains blocked on independently isolated QA and synthetic sessions; no quote, invoice, filing, payment or approval changed.

## ROAS annual K-1 and filing fees (2026-10-27)
- [x] Added separate LP and management annual K-1 sets at $2,500 each, first bill December 31, 2026, to the existing ROAS draft quote through Alyssa's authenticated save; saved rows read back. No duplicate quote, issuance, signing or activation.
- [x] Prepared conditional fee review in docs/roas-filing-fee-review.md using recorded states and official sources: $160 Harmonious fee, state subtotal $950/$1,850 plus Texas up to $500, excluding unverified processing/late charges. No notices, payments or close approvals performed.
- [ ] Final filing total/payment preparation blocked on actual first-sale dates, aggregate offering amount, investing-party jurisdictions and any externally filed notices; $635,000 of commitments and zero recorded funding do not establish those facts.
- [x] Twenty-one annual amount/due-date/cadence tests passed; preview build OK. Authenticated quote rows read back; normal Sales page remains at Checking your access, so UI acceptance unverified. Invoice/SOW issuance retains quote approval; no filings or payments performed.

## ROAS corrected billing and quarterly terms (2026-10-27)
- [x] Voided the incorrect $19,000 current invoice through Alyssa's authenticated canonical billing function; read back void status/reason, original history retained.
- [ ] Replacement paid invoices/LP partial receipt: need confirmed payment dates and source attribution, plus an authorized receipt-correction path; existing $11,500 historical receipt event cannot be deleted or silently reused. Setup paid invoice remains unchanged.
- [x] Updated existing ROAS draft quote and proposed White Glove service through Alyssa's authenticated saves: management financials start Q4, quarter-end financial terms, quarter-start White Glove, August 24 partial period $4,956.52; no approval, send or activation.
- [ ] Invoice preparation and linked SOW: canonical agreement generation requires quote approval; no reason-logged self-approval supplied. Current invoice creation requires contracted services and lacks explicit calendar-quarter due/proration inputs. LP annual quote service mapping also remains unresolved; no guessed mapping or billing bypass.
- [x] Twenty-two concrete amount/proration/due-date and balance/cadence checks passed; saved quote/service read-back verified, no automatic money movement or synthetic live QA.

## Full Self Serve journey verification (2026-10-27)
- [x] Rechecked current backend: production, no development instance. Reviewed E2E origin/evidence absent; existing preflight refused before browser navigation or writes. Six safety checks and 65 focused fictional setup/invitation/document checks passed.
- [ ] Create fund → invite investor → upload document → independently approve → sign → read completed copy on fund page, blocked on independently isolated QA, verified storage/auth/runtime binding and synthetic sessions. No live fund, upload, email or signature was created; offline checks do not establish full journey success.

## Self Serve fund page (2026-10-27)
- [x] Replace the stacked manager fund overview with URL-selected setup, investors/invitations, documents, onboarding link, team and activity areas; mount selected tools only and retain their existing authorized saves and review controls.
- [x] Remove staff-area links from client settings, add client portal shortcuts and correct client document audience; fictional navigation and review blocking checked, 57 focused safeguards passed.
- [ ] Durable authenticated setup, launch and email delivery remain blocked by independently isolated QA and synthetic sessions. Signatory confirmation, bank verification, identity, financial reviews and legacy generators keep existing staff safeguards.

## Self Serve document generation (2026-10-27)
- [x] Allow exact-fund Self Serve managers to generate approved-template drafts; independent exact-version approval/return and database gates precede existing activation/signing. Legacy starter/standard-form tools remain staff-only.
- [x] Fictional generation, review and availability controls checked with blocked self-approval, no runtime errors and no mobile overflow; permission/version/database regressions passed.
- [ ] Durable authenticated generation and signature delivery remain blocked on independently isolated QA and synthetic sessions; no live documents or signing emails changed.

## Cross-source contact matching (2026-10-27)
- [x] Match imported normalized emails within the same owner using an atomic source-link transaction; other-owner matches retain explicit review. Contact/company views group entitled same-scope matches and share original history; no login/person merges, historical deletions or access expansion.
- [x] Thirteen fictional model/transaction checks pass; company contact → activity → email click-through inspected at desktop and 440px without runtime errors or overflow. Matching function confirmed installed; no live imports run or existing contacts rewritten.
- [ ] Durable authenticated import/read-back requires isolated QA; live release requires explicit publishing approval.

## Contracted bookkeeping, posting and reviewed reporting (2026-10-27)
- [x] Rechecked current backend metadata: shared production only, no development instance. Reviewed QA evidence and QA origin are absent; 84 offline bookkeeping, fee and safety checks pass. No financial fixtures, enrollment, invoice issuance, posting, pricing publication or real records changed.
- [ ] Establish independently isolated database/auth/storage, actual frontend/server binding, no production data/credentials and inert outbound integrations/jobs in Harmonious QA; security validation and synthetic sessions must pass before implementation resumes.
- [ ] Build exact-entity executed-contract enrollment, canonical idempotent fee journal preparation/posting and independently reviewed report release in validated QA; blocked on the preceding isolation/security gate.
- [ ] Run durable fictional quote → executed contract → enrollment → invoice → reviewed journal posting → released report read-back with separate synthetic actors; blocked on isolated QA and implementation. Proposed pricing and production activation retain separate release approval.

## Complete request-to-task handoff loop (2026-10-27)
- [x] Added explicit Sales-to-Operations transfer with receiving Operations owner and deadline, atomic linked-task status, optimistic saves, and fund Requests tab task progress. Internal task details remain staff-only; client request status/deadline remain visible. Installed progress trigger confirmed; no existing records backfilled.
- [x] Fictional transaction and assignment → transfer → completion click-through checks pass; desktop and 440px layout inspected without runtime errors or overflow.
- [ ] Durable authenticated verification remains blocked by independently isolated QA evidence and synthetic sessions; fictional checks do not establish live delivery or saved-record acceptance.

## Fund request and task synchronization (2026-10-27)
- [x] Primary linked task owner, team and due date synchronize atomically in both directions; review tasks, approvals and request status remain unchanged. Installed triggers confirmed through the database catalog; no existing assignments or records backfilled.
- [x] Added authorized searchable receiving-owner control on requests and receiving-team control on tasks, with linked-screen refresh. Fifty-one focused fictional request/handoff tests pass, including ten synchronization transaction checks; preview build OK.
- [ ] Durable authenticated request → task → request click-through requires independently isolated QA evidence and synthetic sessions; not verified against the shared live backend.

## Sales to Operations handoff (2026-10-27)
- [x] Reuse canonical staff tasks for a quote-linked fund handoff, with receiving Operations owner, due date, acknowledgment and status on the fund page. Receiving-owner transitions and task events save atomically; existing signed quotes show Needs assignment without page-load writes.
- [x] Seventeen focused handoff/commission tests pass; fictional assignment → acknowledgment → completion inspected on desktop and 440px screens, no runtime errors or overflow. Preview build OK; no live assignments, sends or money changes.
- [ ] Durable authenticated save/read-back awaits independently isolated QA evidence and synthetic sessions.

## Connected commercial teams (2026-10-27)
- [x] Unify promotional email suppression and authorized opt-in audiences across Marketing, CRM campaigns, Sales outreach and rep-confirmed flows; transactional notices remain separate and prior opt-outs cannot be silently cleared.
- [x] Tighten contact/flow history visibility and align menus with existing server authority, without new role grants.
- [x] Connect atomic website qualification, explicit imported-contact match reviews, Sales assignment and active follow-up ownership; preserve source provenance and never auto-merge identities.
- [x] Synchronize CRM opportunity stages and Sales follow-up hooks; manual stages remain independent of signed contract and payment evidence.
- [x] Connect existing scoped Marketing, Sales, Account Management, Finance, fee, commission, forecast and payment-review surfaces; recorded partial receipts and remaining balances remain separate from projections.
- [x] Add focused fictional regression checks and desktop/compact click-through coverage, without live sends, contracts, posting, transfers or publishing.
- [ ] Durable authenticated acceptance and live release require independently isolated QA evidence/synthetic sessions and explicit publishing approval.

## Finish remaining work (2026-10-27)
- [x] Replaced the ten-second animation with an 85.8-second H.264/AAC narrated walkthrough, captions and illustrative fictional screens; shared guide mounted on fund join and fictional QA pages. All seven scenes visually inspected and app media URL returns the full file. AI narration, not a recorded person; no actual investor screen recordings.
- [ ] External browser playback and investor-link live release: sandbox Chromium lacks H.264 support, so actual playback is unverified; publishing requires explicit approval. Durable investor onboarding still requires isolated synthetic QA.
- [x] Added read-only fee-entry previews with exact-client books, explicit expense/payable mappings, open-period and duplicate-source blockers. No draft writes or posting; durable preparation remains blocked by isolated financial QA and approved accounting release.
- [x] Extended fictional click-through to connected quote, agreement, partial-payment invoice, reporting periods and the real fee-preview control. 3,867 tests pass; desktop fee dialog and 440px billing flow checked with no runtime errors. This is fictional evidence, not authenticated production verification.
- [ ] Hourly contact sync live release: requires explicit publishing approval; do not change the shared marketing scheduler cadence.
- [ ] LaaSy Class B approval: requires an authorized reviewer or a permanently recorded Super Admin self-approval reason.
- [ ] ROAS White Glove execution and bookkeeping activation: preserve commercial approval and release gates; no automatic live activation.

## Investor onboarding link during fund launch (2026-10-26)
- [x] Reuse the canonical onboarding-link engine before marking a ready fund launched; preserve approvals and exact-fund authorization, reuse active links, refuse silently enabling disabled links, and retain ready state on link-creation failure. No real fund/link records changed.
- [x] Forty-four fictional launch/link regression checks pass; launch returns and records the canonical join URL, with existing links readable through the manager's link reader.
- [ ] Authenticated launch → Copy link → investor start and durable concurrency checks, blocked on independently isolated QA evidence and synthetic sessions; no production launch or emails used for testing.

## Direct invoice and fee links (2026-10-26)
- [x] Client invoices page: each invoice has a Copy direct link button (/client/invoices?invoice=<id>) that opens, sorts and scrolls to that invoice; fund managers use it to jump straight to the invoice.
- [x] Staff invoice board: Copy link for fund manager button copies the client-facing direct link for sharing.
- [x] Accounting page: /ops/accounting?tab=fees&invoice=<id> opens the Invoice fees tab scoped to one invoice, with per-fee Copy link and a Show all fees reset. Twelve focused fee/balance tests pass.
- [ ] Authenticated click-through of the deep links, blocked on independently isolated synthetic QA sessions.

## Fund and company fee accounting links (2026-10-26)
- [x] Added same-client fund/legal-company assignment per issued fee using append-only billing events, with fixed recorded fund ownership and no invoice-term changes. Accounting Invoice fees tab reads those same sources and any existing source-linked journal status; no duplicate ledger entries are created.
- [x] Sixty-six focused offline fee-ownership, invoice relationship and staged-bookkeeping rules pass; preview build OK. No live assignments, financial records, activation, emails or payments changed.
- [ ] Actual fee-to-journal draft/posting and company quote propagation: deferred behind existing entity-accounting/access design and isolated financial QA release boundary, not represented as posted books.
- [ ] Authenticated assignment and accounting read-back: blocked on independently isolated synthetic evidence and sessions.

## Connected client quotes, agreements and invoice due dates (2026-10-26)
- [x] Client invoices open same-client original quote/proposal readers and entitled SOWs; SOWs list exact related issued invoices with direct invoice selection/payment links. Original versions/read fields are scoped; no new signing tokens or access grants.
- [x] Signed proposals show exact acceptance-linked invoice number/status, paid/remaining balances, recorded due dates and direct invoice link. Quote valid-until is separate; absent dates remain Not set. No issued terms, due dates, signatures, emails or money changed.
- [x] Thirty-five focused relationship, date, balance, acceptance and client-section tests pass; preview build OK. Offline fictional deadline/control display inspected on desktop and 440px screen without overflow/runtime errors, not a real authenticated page walkthrough.
- [ ] Authenticated quote → invoice → SOW → payment read-back, blocked on independently isolated synthetic QA evidence/sessions; no real signing/payment or production client testing.

## ROAS billing frequency and invoice views (2026-10-26)
- [x] Added monthly, quarterly, and annual proposed engagement selectors with consistent negotiated annual value; ROAS White Glove calculates $4,000/$12,000/$48,000. ROAS-specific quote monthly selection uses annual-equivalent conversion without changing global rates. Contracted cadence changes require a new agreement; no live service, quote or invoice changes.
- [x] Added shared client/Operations monthly, quarterly, and annual billed/paid/remaining views with invoice selection; issue dates, recorded receipt dates and due dates remain separate. Existing payment plans and issued/receipt history unchanged; staff outstanding total uses remaining balances.
- [x] Fifty-two focused offline billing, balance, period, planning and linked-SOW checks pass; preview build OK.
- [ ] Authenticated save/read-back and client screen walkthrough, blocked on independently isolated synthetic QA evidence/sessions. Commercial approval, signing and activation remain pending; no real account used for testing.

## ROAS partial payments and White Glove (2026-10-26)
- [x] Client invoices/downloads show paid and remaining; outstanding total and dashboard due amounts use remaining balances. Authorized readers project receipt snapshots only; issued amounts/notes unchanged. Partial-payment card checkout blocked to prevent full-amount double collection.
- [x] Recorded the previously confirmed $11,500 INV-5 receipt as an append-only structured total; read back $19,000 original, $11,500 paid, $7,500 remaining. No paid status, invoice, commission or money movement triggered.
- [x] Added ROAS-specific proposed Fund Administration White Glove at $12,000 quarterly, $48,000 annualized, through the existing save validation/authorization with custom-price reason. No effective date, activation, invoice or email; agreement/approval remain required.
- [x] Thirteen focused balance/migrated-authority/custom-pricing checks passed; preview build OK and actual saved balances/proposed service read back.
- [ ] Authenticated client UI read-back, blocked on independently isolated synthetic QA; no production client session used for testing.

## Corps LaaSy subscription agreement and PPM (2026-10-26)
- [x] Added both approved SPV templates through authorized staff generation and read back stored Word copies with Corps LaaSy's name and canonical terms. Subscription v2 removes two inherited red font settings without changing wording and retains investor-first signing configuration. PPM v1 and subscription v2 remain inactive review drafts; Operating Agreement v2 and all signature/history records unchanged. No email sent.
- [x] Arbitration recorded on the fund as Dallas, Texas (2026-10-26).
- [x] Address confirmed (Corps only); regenerated inactive drafts PPM v2 and subscription v3 with Southlake address and Dallas arbitration, black text, nothing sent or activated.
- [x] PPM v3 fills Thomas's phone/email. Autofill now names empty {{}} blanks from their label (Tel/e-mail) and reports any it can't name, so blanks are never silently missed.

## Clickable account identity review (2026-10-24)
- [x] Open exact-check detailed evidence from the account identity queue using the shared review panel, recorded warnings, on-demand photos and existing decisions/match clearances; no authority or verification changes.
- [x] 47 existing identity/match checks passed; fictional click-through verified exact-check details, expected-name comparison, masked ID, breach details, photo control, absent evidence and clean session switching on desktop/compact screens without runtime errors; preview build OK.
- [ ] Authenticated evidence/photo/decision read-back, blocked on independently isolated synthetic QA; no real decisions or test emails.

## Enhanced public security page (2026-10-23)
- [x] Clarify encryption versus independent assurance; improve overview, section navigation, retention, security reporting and investor FAQs using existing published evidence only.
- [x] Public desktop/mobile page, expandable SSL answer and legal contact file verified; no overflow or runtime errors. Existing 27 security tests pass; preview build OK. No financial, authentication, publication or assurance records changed. Publishing remains a separate user action.

## Manager-added investor invitations (2026-10-23)
- [x] Interactive manager addition uses the saved investment's personal invitation and reports sending failure without losing the saved record; imports and historical rows unchanged.
- [x] All 56 fictional investor-entry/invitation checks pass; preview build OK. No live additions or test emails sent.
- [ ] Authenticated add → email → claim read-back — blocked on independently isolated synthetic QA; no live investor additions or test emails.

## Erebor black-text correction (2026-10-23)
- [x] Replaced 92 red PDF color operators and matching Word red font with black in separate Thomas v10 correction; all extracted wording identical and zero red spans. Registered unsigned draft 281b667a-502d-4774-90a6-c467cd8ecba3 through authorized preparation, no send/signature/activation.
- [x] Inspected all 37 pages and signature-page close-up; black text visible without new clipping or layout changes. Original blank signature underline wrap retained. Main remains exact Thomas v9 source with actual signature separately recorded.
- [ ] Replace main with black-text version — requires Thomas's actual new signature; no signature transferred or executed source altered.

## Signed replacement publication (2026-10-23)
- [x] Register exact Thomas OA PDF as offering version 7 through Alyssa's authorized designation; main now Erebor_Operating_Agreement_Thomas_v9.pdf, approved/confirmed/new_only, Thomas signature unchanged, all 7 versions retained, resign=0.
- [x] Automatically promote explicitly staff-designated approved fund-signatory-only OA replacements after all required file signatures complete, with stale-version protection and atomic retained history. Added staff Use as replacement control; publication required for that new control.
- [x] 39 fictional promotion/model/title checks and 31 promotion/activation/reader/title checks passed; main and signature read back from live records. No signatures or emails sent for testing.
- [ ] Future signing and new-control authenticated walkthrough — blocked on independently isolated synthetic QA; live activation verified through authorized save/read-back, not a synthetic signing ceremony.

## Client MSA signature save (2026-10-23)
- [x] Reproduce first-signature RLS failure offline and repair using authenticated atomic ceremony with exact membership, designated signer, current-version, retry and rollback checks. No real signatures submitted; staff-owned sibling creation paths use existing privileged authorized saves and are unchanged.
- [ ] Authenticated real-flow read-back — blocked on independently isolated synthetic QA; never sign a real agreement for testing.

## Thomas prepared Erebor copies (2026-10-23)
- [x] Prepare named OA/PPM copies with Manager title confirmed by Alyssa October 23, 2026 and confirmed email/phone; preserve 6% one-time management fee and 20% carry, actual signature lines and signed history. Saved OA Thomas v8 and PPM Thomas v10 Word/PDF copies; verified title/contact text and cover/signature page layout. No send, platform activation or record-title update performed.
- [x] Confirm organizer/adviser signature capacity — Alyssa confirmed Thomas Morgan Jr., Manager, may sign for Corps Capital BDC LLC in all three roles October 23.
- [x] Add fund Documents signing tracker over fund_file_signatures and append-only manual audit entries; manual reported signing never changes execution. Twelve model/title tests pass and preview build OK. Tracker UI deployment still requires publishing.
- [x] Complete OA Thomas v9 all-role blocks, correct adviser entity description, inspect 37 pages, save copies, register exact private PDF plus matching text as fund file 5585a2cc-6678-44bf-b2bf-d443de32a571. Authorized canonical title/capacity save succeeded; previous copies and signed history retained.
- [x] Email Thomas via existing signatory ceremony; send returned success and signature 6130dd75-eaa9-4a34-bcaf-c37deae67bd3 read back sent at 2026-10-23T00:27:05Z with no signed_at. Managed email logs show no event yet; inbox delivery unverified. No signature submitted.
- [ ] Verify tracker UI and Thomas exact-PDF view through normal account screens — current requester screen stops at account identity gate; no gate bypass or real signing for testing. Existing published page reads registered agreement text; new original-PDF viewer and tracker require publishing.

## Erebor document formatting correction (2026-10-22)
- [x] Follow-up white-text clipping: reproduced in PPM General Notices; corrected textbox direction and excessive internal spacing across Table of Contents, General Notices and Exhibit A. Inspected all 60 PPM pages and close-up headings; exact wording unchanged. Saved PPM file v8 and activated platform v7 new_only; read back approved active version, resign=0. Operating Agreement unchanged; no email sent.
- [x] Restore missing PPM cover title and add matching navy/white Operating Agreement cover heading; preserve all existing wording, 6% one-time fee, 20% carry, and signed history. Validate Word packages and inspect every one of 97 PDF pages.
- [x] Save versioned Word/PDF copies in Files and existing Erebor collection (new members pending indexing); authorized new-only activation of both platform version 6 replacements, no resign requests or emails. Read back active versions and approved rollout status.

## Dedicated client-invoice ACH and wire spot (2026-10-22)
- [x] Add executive-only Sales shortcut to the existing invoice payment-instructions page; label CEO/CRO and client-invoice-only scope, separate ACH/wire routing labels, history and failed-read retry. Existing authorization and approval engine unchanged.
- [x] 55 payment authority, approval and navigation tests passed; preview build OK. No banking values, approvals or money records changed.
- [ ] Signed-in settings walkthrough — blocked on independently isolated synthetic QA; no live banking edits performed for testing.

## Erebor one-time fee and carry replacements (2026-10-22)
- [x] Confirm active approved terms: 6% of committed capital and 20% carry. Prepare new unsigned OA review revision v4 and PPM review revision v5 with explicit one-time/nonrecurring fee and 20% carry; inspect all 99 rendered pages and assert PDF economics.
- [x] User-requested live draft registration through Alyssa's own authorized upload action: OA platform version 3 and PPM platform version 4, both uploaded_review_required and inactive; existing active OA v2/PPM v3 and all signatures unchanged. Read back saved versions.
- [x] User confirmed organizer Corps Capital BDC LLC and PPM contact Thomas email / 214-452-2300; restored original template presentation without added draft labels/review appendix. All 97 rendered pages inspected; economics/contact/no unresolved placeholders checked. Through authorized saves recorded Managing Partner title, confirmed OA signatory blocks and activated clean OA/PPM platform v5 with new_only, resign=0; saved approval/scope/title read back. Old sent/signed versions retained. This is user-authorized publication, not independent legal certification.
- [ ] Send to Thomas for actual signature — not sent; awaits explicit send after user views main copies. Subscription Agreement reconciliation remains needed before sending the complete new-investor packet.

## Offering document pop-out (2026-10-22)
- [x] Add View to offering document rows and individual versions; pop-out opens the exact selected original PDF/Word using existing authorized version links, with download and error recovery.
- [ ] Authenticated exact-fund file viewing — blocked on independently isolated synthetic QA; no production documents changed.

## Fund requests, approvals and alerts (2026-10-22)
- [x] Expose canonical pending fees, side letters and saved-edit review links beside client approvals; reuse existing decisions, including reason-logged Super Admin side-letter self-review.
- [x] Add fund-scoped pending request summary and recent status updates; emit manager email/bell and existing Operations alerts for fee/side-letter/saved-edit requests, plus operational request creation/progress. No new approval store or automatic approval.
- [x] 23 focused fictional model/alert/side-letter/phase-3 checks passed; preview build OK. No real fund terms, approvals or alerts changed during testing.
- [ ] Authenticated fund request → review → decision/read-back and actual alert delivery — blocked on independently isolated synthetic QA; shared production browser testing not permitted.

## Default terms and separate investor exceptions (2026-10-22)
- [x] Keep fund defaults distinct from class overrides; default-term investors need no exception class and no missing-class warning.
- [x] Reuse approved-class assignment and separately linked side-letter proposals from fund setup and investor details; existing authorization/approval preserved, signed/funded defaults also protected against class reassignment.
- [x] Fictional default/class/side-letter checks passed; preview build OK; no live fund terms, classes, side letters, signatures or emails changed.
- [ ] Authenticated association save/read-back — blocked on independently isolated synthetic QA.

## Multi-item side letters (2026-10-22)
- [x] Combine selected management-fee, carry, minimum-investment and information-rights items into one staff-generated draft; each original item button opens the multi-item form with that item selected. Existing signing and historical documents unchanged.
- [x] 31 fictional generation/model/staff-permission checks passed; preview build OK. No live documents, signatures or emails changed.
- [ ] Authenticated draft save/read-back and signing — blocked on independently isolated synthetic QA.

## Correct documents and staff-only generation (2026-10-22)
- [x] Restrict template use/bulk generation, starter drafts and standard forms server-side to their existing authorized Harmonious staff allowlists; hide manager generation controls, retain review/sign/upload rights. 49 fictional permission/autofill/version/evidence checks passed; preview build OK. Signed-in generation controls remain unverified pending isolated synthetic QA.
- [x] Prepare standalone unexecuted Erebor review drafts (OA v3, PPM v4, subscription v4) in Files/collection: recorded identity/title and terms filled, OA fixed fee/arbitration clauses proposed for legal review, no signatures reused. All 116 rendered pages inspected after removing inherited blank breaks and repeated draft labels. Draft files are not recorded platform versions or in use.
- [ ] Record confirmed title through authorized save, approve legal correction wording (including fee timing/payee/no duplicate advisory charge), resolve PPM empty contact placeholders, upload/activate replacements and archive superseded versions — blocked on legal approval and authorized version rollout; original signed files and current active versions remain unchanged. No live records, signatures or emails changed.

## Operating Agreement signatory title and signed corrections (2026-10-22)
- [x] New template Operating Agreement signing requests require the exact recorded signatory, a recorded title and resolved template fields; freeze the title in the signature packet. 31 fictional title/autofill/version regression checks passed; preview build OK. Erebor's offering and active primary signatory both have no recorded title. No signed documents or live records changed.
- [ ] Authenticated corrected-generation/send/read-back — blocked until independently isolated synthetic QA; offline checks do not verify a real signing ceremony.
- [x] User confirmed Thomas Morgan's exact Erebor title: Managing Partner; saved as standing requirement, not written over live records or signed copies.
- [ ] Record the confirmed title through the authorized signatory save and correct Erebor agreements through reviewed replacement versions/new signatures — requires an authorized save and corrected legal wording/rollout for the existing fee/arbitration conflicts; originals must remain unchanged.

## Corps Erebor template term mismatch (2026-10-22)
- [x] Compare canonical facts and supplied source templates: recorded management fee 6% of committed capital, carry 15%, arbitration Dallas/Texas; source OA and attached advisory agreement hardcode no management fee and Dover/Delaware, while PPM uses percent-suffixed blanks. Active versions are PPM v1, OA v2, subscription v3; PPM latest v3 points to the old v1 file, not regenerated text.
- [x] Correct percentage duplication, active-fee-only reads, missing fee basis/hurdle/minimum aliases and failed-read handling; flag fixed no-fee/arbitration conflicts to prevent automatic activation of newly generated conflicting drafts. Retain minimum-versus-investor-amount distinction confirmed in actual subscription template. No live documents, signing, approvals or publication changed.
- [x] 31 focused fictional regression checks passed; uploaded PPM/OA/subscription templates exercised with fictional fund facts, saved Word bytes read back and both OA conflicts detected.
- [ ] Replace conflicting existing legal clauses and review/activate corrected versions — requires authorized legal wording review and explicit version rollout; signed history cannot be rewritten. Exact stored-file contents and authenticated generation/read-back remain unverified without independently isolated synthetic QA.

## Quote quarterly and annual calculation (2026-10-22)
- [x] Share per-billing-period baseline calculations between quote editor and authorized saves; use recorded quarterly rates where available, preserve true discount approvals and linked SOW billing terms. Recurring service selections convert amounts and show their chosen period rather than a locked annual label.
- [x] 82 focused regression checks passed; preview build OK. No live quote/signing/payment actions were exercised.
- [ ] Authenticated quote save/read-back — blocked until independently isolated synthetic QA; no live quotes, agreements, invoices or payments changed.

## Dev Test 1 interactive client demo (2026-10-22)
- [x] Read-only review: fund and owning client are marked demo/test; fund is not launched, has no investors, two real-account managers, incomplete setup details and no recorded banking path. Demo marking is display-only, not isolation.
- [ ] Finish fictional fund details, synthetic manager/investor setup and interactive invitation/signing walkthrough — blocked until independently isolated backend/frontend binding and synthetic sessions pass existing preflight. Current Dev Test 1 shares production records; no fund facts, access, documents, verification, emails or money records changed.

## Help Center guides and screen recordings (2026-10-22)
- [x] Updated outdated guides and added fund setup, investor invitation/onboarding, document access, countersign, Harmonized SPV and fund-of-funds guidance; changed client articles need approval of their new versions.
- [x] 27 Help Center checks passed; preview build OK. Signed-in Help Center viewing not checked.
- [ ] Create actual screen recordings for investor invitations, fund setup and investor onboarding — blocked until independently isolated synthetic QA supports recording real steps without production records or simulated signatures.

## Operations Slack links and verification confirmation (2026-10-22)
- [x] Locate the reported client PortalGate error; Operations Slack links now land directly on ops.harmonious.co without an app-domain hop. Missing owner remains informational; no ownership or permission changes. Exact live access-check failure is not reproduced.
- [x] Route KYC/KYB/AML confirmation-required alerts through the existing sender from account/provider checks, business submissions and prior-check reruns; include canonical account/business review rows in the existing alert sweep. Processing-only checks do not alert; restricted details stay private.
- [x] 167 fictional regression checks passed; preview build OK. No real verification decisions, ownership, messages or funds changed during testing.
- [ ] Fund A authenticated click-through and live Slack delivery — blocked until independently isolated synthetic QA; old Slack messages retain their original links.

## Signing while AML is pending (2026-10-22)
- [x] Allow approved investing-party identity + explicit pending AML to proceed to signing in both investor experiences; ceremony entry points re-read canonical investment verification and blocking exceptions. Failed/review AML and pending identity remain blocked.
- [x] Keep wire instructions, funding and final admission behind fully approved verification, including legacy funding reads/actions; 183 fictional regression checks passed and preview build OK. No real identity, signature, funding or email records changed.
- [ ] Authenticated investor signing/read-back — blocked until independently isolated synthetic QA exists.

## Quote section switches (2026-10-22)
- [x] Give every part of a quote its own on/off switch in the quote editor (Summary, Your needs, Our approach, Services and pricing, Pricing, Timeline, Next steps, Notes, About Harmonious): switching one off hides it from the client page and keeps its wording recorded, nothing is deleted. Only Pricing and Notes start on, so existing quote pages look the same.
- [x] 10 focused model checks passed (a switched-off part keeps its wording, defaults, unknown parts dropped, client projection, notes and pricing switches, ordering); preview build OK. No real quote, SOW, invoice or email changed.
- [ ] Signed-in quote edit → save → client read-back — blocked until independently isolated synthetic QA exists; the preview runs on live records.


## Agreement panel scrolling (2026-10-22)
- [x] Let the Master Service Agreement, Privacy Policy and Terms & Conditions panels scroll through their full text on review links, the signed-in signing page, the sign-off screen and both policy gates; the agreement wording editor is now tall and resizable.
- [x] Preview build OK. On a read-only review link for a fictional test recipient, the Privacy Policy and Terms & Conditions panels scrolled a 1,720px agreement to its last line (606px visible); nothing was signed, sent or recorded.
- [ ] Master Service Agreement panel and signed-in surfaces (signing page, sign-off screen, policy gates, wording editor) — the agreement panel could not be opened on a live link because every ready client has already accepted the current version, and the signed-in screens need a session that isolated QA must supply.

## Client proposal SOW tab (2026-10-22)
- [x] Add a read-only Statement of Work tab to the public proposal review/sign page using its existing recipient/version token, recorded SOW sections and generated lines only; no portal login or signing changes.
- [x] 33 offline projection, version, signing and linked-term regression tests passed; preview build OK.
- [ ] Real client-link tab/read-back verification — blocked until independently isolated QA is available; no live client records or emails used for testing.

## Linked quote and SOW edits (2026-10-22)
- [x] Synchronize linked draft services, prices, billing terms, title and fund through one transactional save; SOW-side uses the canonical quote form, legacy price/section controls cannot bypass it. Reviewed quotes get a new linked SOW draft; prior agreements remain intact.
- [x] 84 fictional synchronization and quote/bookkeeping/approval regression tests passed; preview build OK. No real quotes, SOWs, invoices, payments or emails changed in testing.
- [ ] Authenticated edit/save/read-back and database transaction/concurrency verification — blocked until independently isolated QA exists.

## Bookkeeping Phase 2 isolation and security (2026-10-22)
- [x] Inspect current metadata (production-only; three drafts not isolated), available commands and the existing Harmonious QA source snapshot; six offline safety tests pass and browser preflight blocks before queries/navigation. Source contains QA switches but cannot prove deployed isolation.
- [ ] Verify candidate QA independent database/auth/storage, actual frontend/server binding, credential absence, inert jobs and blocked production integrations — requires that project's own context and complete runtime evidence before accounts or financial fixtures.
- [ ] Provision requested fictional entity/user fixtures and validate quote guards, durable read-back, recovery, tenant denial and revocation — blocked until every isolation requirement is independently verified in the QA project's own context.
- [x] Prepare a proposed exact-entity accounting/document/reconciliation/report access matrix using existing authorization and ledger/reporting engines; not implemented or validated. Dedicated QA projects may use a production instance label, requiring separately reviewed QA-local harness compatibility, never a production bypass.
- [ ] Validate that access model and resume enrollment and simulated billing — blocked on all isolation evidence and successful synthetic security checks.
- [x] Deliver docs/bookkeeping-phase2-isolation-review.md with Yes/No results, candidate source findings, exact manual setup, QA-chat handoff and remaining blockers; production code/settings/data/access restrictions unchanged.

## Bookkeeping continuation safety review (2026-10-22)
- [x] Review uploaded continuation brief and verify current five-tier/three-reconciliation pricing, server recalculation, frozen proposed snapshots and existing release gates from source.
- [x] Re-run 76 fictional offline bookkeeping, Sales, invoice, acceptance and QA-safety checks: all pass. Browser preflight blocks before backend queries or navigation without reviewed isolation evidence and an explicit QA origin.
- [x] Provide continuation results, unchanged-production boundary, remaining risks and activation prerequisites in docs/bookkeeping-continuation-results.md and the user-facing report.
- [ ] Enrollment infrastructure, entity-scoped reconciliation/review, billing/amendments and client/portfolio views — stopped at the requested safe boundary: independent fictional QA, served frontend/server binding and legal-entity access safeguards are not established. No schema, live services, prices, signed agreements, invoices, payments or client financial records changed.
- [ ] Full quote-to-enrollment, upgrade/downgrade, direct database/RLS, documentation approval and report-release verification — requires independently isolated synthetic QA with reviewed access design and existing accounting audit fixes; offline tests are not production-readiness evidence.

## Bookkeeping service integration brief (2026-10-22)
- [x] Review existing pricing, quote/SOW, billing, accounting and entity-access engines; prepare a phased plan including standalone handoff, first-invoice deduplication and service-critical accounting release gates.
- [x] Internal proposed configuration editor and guided bookkeeping quote inputs; server-calculated pricing, frozen versioned draft lines and proposed SOW scope; database gates prevent approval, sending and live billing. Existing prices/contracts unchanged.
- [x] 87 offline checks passed (48 bookkeeping rules plus Sales, invoice, acceptance and QA regressions); fictional real-form frequency/custom-price/callback read-back passed without network access or runtime errors. Database table, snapshot column and three draft/immutability guards confirmed; preview build OK. Styled authenticated screens and durable signed-in save/read-back remain unverified.
- [ ] Contract overlap resolution and actual SOW execution, entity coverage, first-period invoice ownership and contract-gated enrollment — release blocked pending explicitly approved operational/access design and isolated QA evidence; draft scope is not an executed SOW.
- [ ] Prospective reconciliation schedules, explicit legal-entity authorization and client/portfolio reviewed-report views — blocked on entity-book access review and service-critical accounting audit fixes before customer access.
- [ ] Authenticated quote save/read-back and full acceptance checks — blocked until independently isolated synthetic QA passes preflight. No live invoices, bank connections or production enrollments.

## Internal Sales MSA display (2026-10-22)
- [x] Collapse locked MSA terms and packet details by default in the shared proposal/RFP/RFQ editor; quote detail already omits MSA text. Existing editing authority and client signing views unchanged.
- [x] Fictional accordion display verified closed by default, expandable and collapsible with no runtime errors; 16 existing MSA/locked-section tests passed and preview build OK. Authenticated walkthrough remains blocked on independently isolated QA.

## CRM company and contact details (2026-10-22)
- [x] Save and update contact title/phone with audit values; durable scoped company links connect authorized CRM contacts, activity, emails and deals. Existing prospect organizations backfilled without merging people or changing access.
- [x] 15 focused offline checks passed; fictional CRM walkthrough verified company contacts/activity/emails and title/phone edit/read-back; preview build OK, no real records or emails used in testing.
- [ ] Authenticated save/read-back — blocked until independently isolated synthetic QA exists.

## Sales client responses (2026-10-22)
- [x] Add response instructions, recorded single-recipient Sales responses, and client review/sign/change-request status to quotes, RFPs and RFQs using existing staff history and recipient/version-bound links; client feedback has its own append-only evidence without attributing it to staff. Approved terms, signatures and invoices unchanged.
- [x] 29 focused offline checks passed; fictional response instructions save/send display verified with no overflow or runtime errors, preview build OK; no real records or emails used in testing.
- [ ] Signed-in sending, client feedback and read-back — blocked until independently isolated synthetic QA exists; real email delivery unverified.

## Add contact while sending a quote (2026-10-22)
- [x] Add missing-contact entry on quote recipients and proposal/RFP/RFQ sending using the existing CRM prospect engine, duplicate-email reuse, scoped conditional assignment and recipient refresh; no account membership or automatic email granted.
- [x] 26 focused offline checks and fictional form save/error recovery passed, desktop/compact views without overflow or runtime errors; preview build OK.
- [ ] Signed-in contact creation and sending — blocked until independently isolated synthetic QA exists; no real contacts or emails created during testing.

## Signed-SOW quarterly commissions (2026-10-22)
- [x] Client SOW signing, quote/proposal/RFP/RFQ acceptance and Harmonious countersigning call the shared commission handoff; existing paid invoices queue automatically and future paid invoices use the same canonical queue. Assigned reps receive a payment-dependent signing notice or their own quarterly scheduled amount; no actual payout is initiated.
- [x] 26 focused offline checks passed, including quarterly dates, unpaid/void/unsigned exclusions, quote-linked invoices, confirmed recipients and retry deduplication; preview build OK.
- [ ] Authenticated signing/payment/email walkthrough blocked until independently isolated synthetic QA exists; no production SOWs, payments or emails changed.

## Searchable contact selection (2026-10-22)
- [x] Shared searchable contact/person picker applied across Sales, CRM, Inbox, fund setup/signers, client teams, professional access, task assignment, accounting and investor/capital records; existing option readers, callbacks and disabled choices preserved. Sales recipients/CC/signers filter while retaining checked choices.
- [x] Offline fictional browser fixture passed: name/email/firm suggestions, duplicate-name distinction, keyboard selection, no matches, Escape preservation, existing select adapters and checked-recipient retention; preview build OK.
- [ ] Signed-in contact-selection walkthrough blocked until independently isolated synthetic QA exists; no live records or emails changed.

## Selected payment reporting and schedules (2026-10-22)
- [x] Add selected payment calculations and monthly/quarterly/annual totals across commissions, Operations/client invoices and fund payments; existing entitled records only.
- [x] Add separate quarterly/annual planning controls with first date and append-only actor-owned saved plans; canonical records re-read on save, no browser-supplied amounts accepted. Invoice terms and actual commission queue deadlines remain unchanged.
- [x] 24 focused calculation/commission/schedule checks passed; preview build OK. No real payments, invoices, payout records or emails created during verification.
- [ ] Signed-in save/read-back walkthrough blocked until independently isolated synthetic QA exists.

## Isolated diagnostic QA provisioning review (2026-10-21)
- [x] Inspect existing development-backend/draft provisioning options and costs without production changes; independent Cloud remix documented, draft isolation unavailable here, scheduler safety during remix unverified. Findings in docs/diagnostic-qa-provisioning-review.md.
- [ ] Prove independent backend, actual frontend binding and synthetic staff/manager/investor authority; run existing preflight before authenticated checks — blocked until isolation exists.
- [ ] Verify failed-read/retry, audit filtering, recipient authorization and stale-job screens only after preflight passes; report passed/failed/blocked separately.
- [x] Track email-message association and hardcoded diagnostic header defects explicitly: src/lib/email-delivery.functions.ts:91-156 independently selects recipient-wide events/logs and supplies literal From/domain/Purpose; src/components/application-review.tsx labels them Message headers. Both confirmed by source, unrepaired and not client-ready.
- Phase one accepted as offline-verified only, not fully verified or client-ready; no client/investor resolution messages before affected-flow verification. Webhook recovery, payments, drafts and retention excluded.

## Diagnostic repairs — narrow phase 1 (2026-10-21)
- [x] Current backend metadata confirms production/no development instance; preflight blocks before navigation without reviewed isolation and synthetic sessions.
- [x] Repair existing health/audit failed reads, recursive display filtering, email diagnostic authorization, and stale job display; no business outcomes changed.
- [x] 39 offline targeted checks passed; preview build OK; separate retention proposal in docs/diagnostic-phase1-results.md.
- [ ] Authenticated read-back/positive QA preflight blocked: independently isolated backend and synthetic reviewer evidence unavailable.
- Retention, webhook replay, payment atomicity, drafts and broad telemetry remain unchanged.

## Invoice pricing consistency (2026-10-21)
- [x] Align manual invoice preparation and rate review with scoped frozen fund/contracted rates; preserve issued invoices and existing approvals; conflicting frozen terms stop preparation.
- [x] 32 focused invoice pricing, schedule and commercial pricing checks passed; no invoices issued, sent or charged.
- [ ] Signed-in invoice preparation/read-back blocked on isolated synthetic QA; no production test invoices created.

## Reviewer QA walkthrough (2026-10-21)
- [x] Start separate Investor reviewer QA draft; verify backend isolation before any synthetic records or invitations.
- [ ] Provide an isolated, signed-in Harmonious reviewer path for checking every canonical investor step — blocked: the draft shares live records; no safe QA link yet.
- [ ] Validate QA-only browser coverage and reviewer verification record against synthetic QA access — blocked on independently isolated backend and reviewer account; draft hardening not accepted or published.

## Investor checklist consistency (2026-10-21)
- [x] Replace legacy verification, upload and signature checks with the exact investment's canonical journey; share its query cache and scoped step links. Unlinked commitments show no invented checklist.
- [x] 33 focused consistency/journey/tax-step checks passed; preview build OK. No investor decisions, signatures or financial records changed.
- [ ] Signed-in read-back blocked on isolated synthetic QA; shared production browser testing remains prohibited.

## Missing banking controls (2026-10-21)
- [x] Expose existing bank ownership/verification, stepwise account status and investor release actions beside saved instructions on fund Banking and Setup; preserve existing server checks, no real approval or release performed.
- [x] 31 focused banking/access tests passed; preview build OK.
- [ ] Signed-in end-to-end verification blocked on isolated synthetic QA; no real bank status changed.

## Harmonious investor approval and Calvin executed copy (2026-10-21)
- [x] Permit existing authorized Harmonious investor-operations staff to approve admission alongside exact-fund managers; preserve readiness and own-investment safeguards, audit actor and investor notices.
- [x] 59 focused authorization/document/email checks passed; preview build OK. Signed-in approval walkthrough remains blocked on isolated synthetic QA, not performed on real investors.
- [x] Retrieved original completed signing-service PDF; Calvin's $500,000 signature and Thomas's acceptance both dated October 21, 2026; saved unchanged to Files.

## Wealth paid activation and pricing (2026-10-21)
- [x] Confirm Portfolio and Report Cards have no published rate-card price; catalog values are zero placeholders, not free services.
- [x] Record quarterly or annual billing preference.
- [ ] Competitor pricing comparison requested before selecting dollar prices.
- [ ] Pricing page and paid activation — waiting on approved dollar prices and service terms; no charges or subscriptions started.

## Thomas signing request (2026-10-21)
- [x] Thomas personally countersigned at 17:27:41 UTC October 21, 2026; completed original PDF verified. No signature applied by the assistant.

## Direct fund-signatory email (2026-10-21)
- [x] Add Email signatory to sign on approved outstanding fund signatures; native requests resend the existing signing email, embedded requests email the exact protected countersign page, never convert or recreate signatures.
- [x] 50 focused signing/approval/email checks passed; preview build OK; no real emails or signatures applied.
- [ ] Signed-in delivery walkthrough blocked: isolated synthetic QA sessions unavailable; native email inbox delivery remains unverified.

## Thomas countersigning screenshot (2026-10-21)
- [x] Located My Funds → CORPS Erebor → Investors → Calvin → Documents & signed agreements → Approve & sign; recorded Thomas signer remains sent with no signed_at.
- [ ] Signing-screen screenshot blocked by account authenticator setup in Alyssa's own authorized session; no Thomas impersonation or security bypass performed.

## Combined wealth dashboard (2026-10-21)
- [x] Combine owned fund investments, personal holdings and connected balances; securities are not added to brokerage balances twice and sandbox balances are excluded.
- [x] Net worth by currency with append-only debt corrections; dated cash flow from posted fund receipts and owner-recorded personal activity, plus summary export.
- [x] 69 focused wealth/account/distribution checks passed; preview build OK.
- [ ] Signed-in dashboard QA requires an isolated synthetic environment; live feeds remain sandbox-only and no financial data was changed for testing.

## Read-only account aggregation (2026-10-21)
- [x] Owner-only encrypted bank/brokerage connections, consent history and immutable snapshots, isolated from fund books and payments.
- [x] Connect source-dated balances and securities to Portfolio and Wealth; manual refresh, verified webhook refresh, reconnect, disconnect and retained history.
- [x] 35 focused checks passed and preview build OK; direct synthetic bank retrieval returned 14 accounts and brokerage retrieval returned 13 positions. Temporary test items revoked; no real accounts accessed.
- [ ] Live feeds — existing credentials use sandbox; production account/product access and institution coverage remain unverified. No production switch performed.
- [ ] Signed-in QA — blocked on an isolated QA environment with a synthetic investor session; no real user account used for testing.

## Portfolio and personal wealth services (2026-10-21)
- [x] Add both services to the shared catalog and current-client service options; fund add-on pricing requires a real published rate or approved quote, not the catalog's zero default. Standalone/fund preferences retain history, never activate charges.
- [x] Provide owner-only personal holdings, dated corrections, multi-currency separate totals, exports and personal risk Report Cards through the existing engine, without a fund.
- [x] 109 focused privacy, history, pricing and navigation checks passed; preview build OK. Compared official wealth-platform offerings and identified aggregation, liquidity, ownership and professional collaboration opportunities.
- [ ] Pricing and standalone paid activation — blocked on approved prices and commercial terms; no prices invented or subscriptions started.
- [ ] Signed-in read-back — blocked on isolated synthetic QA; shared production browser tests prohibited.

## Alyssa review evidence (2026-10-21)
- [x] Connect saved signed copies, acknowledgments and questionnaire to the fund manager's investor detail; show the owner's signed archive below the submitted journey too.
- [x] 26 focused evidence, ownership and download checks passed. Saved Alyssa subscription v3, PPM v1/OA v2 acknowledgments and submitted questionnaire confirmed; no signatures or approval changed.
- [ ] Signed-in read-back — blocked on isolated synthetic QA; shared-production browser testing prohibited.

## Investor approval emails (2026-10-21)
- [x] Notify one responsible exact-fund manager after investor signing/submission; notify a separate assigned manager-signatory after document approval. Canonical completion avoids duplicate legacy notices.
- [x] Email the verified owning investor after manager funding approval with a platform link, never bank details; claim instructions are available only when the canonical funding read confirms it.
- [x] 83 focused notification, managed-send, recipient/idempotency and signing checks passed; preview build OK. No new email queue or schema changes.
- [ ] Real-user delivery and signed-in walkthrough — blocked on isolated synthetic QA; no test approval recorded or unsolicited email sent to Alyssa.

## Fund-manager subscription approval (2026-10-21)
- [x] Replace staff-only subscription admission with exact-fund manager approval; retain identity, banking and receipt reconciliation controls. Own investment requires another assigned manager.
- [x] Show Fund manager review and a manager-only approval action on investor details; update stale approval task wording and remove obsolete Operations approval button.
- [x] 126 focused authorization/readiness/progress checks passed; preview build OK.
- [ ] Signed-in approval/read-back — blocked on isolated synthetic QA access; no approval recorded on Alyssa's behalf.

## Signed tax-form details (2026-10-21)
- [x] Confirm Alyssa's W-9 is certified; connect profile and fund investor tax details to current profile-bound signed forms without exposing full identifiers or changing signatures.
- [x] Eighteen focused regression checks passed; masked tax-form evidence is read without modifying signed records or either encrypted vault.
- [ ] Signed-in read-back — blocked on isolated synthetic QA access; shared production browser testing remains prohibited.

## Investor certification publication (2026-10-21)
- [x] Confirm all five canonical certification statements are approved and effective; show the exact approved wording in Review & certify instead of headings and an unconditional pending notice. Unapproved statements cannot be certified.
- [x] 47 focused approval/effective-version, certification and investor-type checks passed; preview build OK.
- [ ] Signed-in read-back — blocked on isolated synthetic QA access; shared production browser testing remains prohibited.

## Investor submitted signed copies (2026-10-21)
- [x] Add owner-only signed document archive on investment Documents with recorded versions, dates, retained replacements and private downloads after submission.
- [x] Focused signed-copy ownership/version and document-source tests passed; preview build OK. Internal typed signatures included without treating pending external requests as completed.
- [ ] Signed-in read-back — blocked on isolated synthetic QA access.

## Investor page visibility (2026-10-21)
- [x] Restore document reading from the investor Documents tab, including completed documents; surface failed reads instead of empty information and share canonical journey context.
- [x] Correct misleading empty client-perspective wording without changing eligibility; 28 focused document/workspace checks passed. Exact existing-client association failure not reproduced.
- [ ] Signed-in read-back — blocked on isolated QA access.

## Verified investor details (2026-10-21)
- [x] Read citizenship and birthday from approved identity checks and tax-ID last four from the investing profile; align details and missing-info warnings.
- [x] Ten focused synthetic read-back checks passed; preview build OK.
- [ ] Signed-in browser read-back — blocked on isolated QA access; no real investor records changed.

## Investment amount minimum (2026-10-21)
- [x] Show the fund's minimum under the Investment amount field on the investor About You step, read from the same offering minimum the server checks the saved amount against; no line when the fund sets none.
- [x] Three focused checks passed (minimum appears directly under the amount box, absent when no minimum is set); preview build OK.
- [ ] Signed-in read-back on Alyssa's CORPS Erebor investment — blocked: her preview session stops at the second-step sign-in setup, and browser tests are not run against shared production.

## Saved-profile selection (2026-10-21)
- [x] Correct staff/investor role collision on “Use this” using record ownership, retaining profile ownership and closed-investment guards across investor self-service.
- [x] Reproduced four failures before the correction; all 53 focused synthetic checks now pass; preview build OK.
- [ ] Signed-in walkthrough — blocked: isolated QA unavailable; no shared-production browser tests or real investor changes performed.

## Saved draft reconciliation (2026-10-20)
- [x] Restore all draft-only signing, Box event tracking and Recent sign-ins layout changes using the draft reconciliation tools.
- [x] Combine Box diagnostics, retry error clearing and investing-party name fallback with main's byte-based file naming, no-version-overwrite uploads and checked signer writes.
- [x] All 31 focused signing checks passed; preview build OK. Reviewed box.server.ts, box-sign.functions.ts and document-signing.server.ts against both versions; verifier reports no dropped work and correctly leaves combined files for manual review.
- [ ] Live signing read-back — blocked on isolated synthetic QA; no live signing, messages or records authorized.

## Self Serve manager review screens (2026-10-20)
- [x] Add Fund reviews to both manager Approvals entry points: KYC/KYB status with investor detail/edit, bank evidence and verified status, document admission approvals and reconciled receipts with statement upload/transaction labels. No final KYC/bank/funding approval permissions changed.
- [x] 108 focused access/verification/document/banking checks passed; preview build OK.
- [ ] Signed-in screen walkthrough — blocked on isolated synthetic QA; shared production backend is not permitted for browser tests.
- Keep existing identity, receipt and banking final-approval permissions; no money movement or second-approval bypass.

## Website-sourced non-SPV fund templates (2026-10-20)
- [x] Verify ILPA publisher PDFs and industry drafting permission; commercial app hosting permission not established. No complete verified debt/real-estate template; no company instruments or executed agreements relabeled.
- [x] Add publisher download links with dated scope notices; canonical autofill recognizes publisher identity blanks, keeps GP separate from manager and preserves all unresolved legal terms. Enforce fund-type assignment on generation and prevent automatic activation with open blanks.
- [ ] Import website models — blocked: publisher hosting/reuse permission and fund-specific legal suitability approval not established. No third-party legal files uploaded, approved or activated.
- [x] Twenty-seven focused checks passed, including synthetic generated Word read-back, legal-name autofill, cross-type/pending/archived rejection and unresolved-term publication guard; preview build OK.
- [ ] Signed-in generation/read-back — blocked on isolated QA; no real publication/signature performed.

## Equity, debt and real estate templates (2026-10-20)
- [x] Research YC/NVCA (company-level instruments, not fund templates) and ILPA (equity-fund LPA/subscription references only); no verified official debt/real estate fund offering template. No third-party text copied or SPV documents relabeled.
- [x] Add direct PDF/Word library upload with fund-type assignments and pending approval; preserve generation/signature path. Equity/debt/real estate aliases match canonical types; failed template reads offer Retry.
- [x] Nineteen focused checks passed for type matching, staff-only upload, failed/unsupported upload, approval and activation guards.
- [ ] Populate approved equity/debt/real estate legal files — blocked: counsel-approved files not supplied; public model references do not establish suitability or approval.
- [ ] Signed-in upload → approval → fund generation/read-back — blocked on isolated synthetic QA access; no real documents activated or sent.

## Fund document approval visibility (2026-10-20)
- [x] Expose canonical offering-document approval and explicit publication on the fund Documents tab; investors see separate version approval/readiness labels without changing signatures or admission.
- [x] Run focused publication/approval checks: 78 passed, including assigned-manager approval, other-fund denial, truthful save failure, active/individual/retained version readiness; preview build OK.
- [ ] Signed-in manager approval → investor read-back — blocked on isolated synthetic QA access; no real versions activated or messages sent.

## Investor tax forms (2026-10-20)
- [x] Include shared applicable tax intake, official form preview/signing and existing-form updates in the investment Sign step; both investor entry points share the same panel and saved profile facts.
- [x] Three focused tax-step checks passed; latest preview diagnostics show build OK.
- [ ] Signed-in form completion/read-back — blocked on isolated synthetic QA; no real tax information or signatures entered.

## PPM and Operating Agreement reading (2026-10-20)
- [x] Read document now opens the active/individual uploaded PDF or Word file instead of empty metadata; Download uses the same source. Erebor OA v2 file exists; PPM uploads exist but no version is active, so show the activation requirement instead of blank content.
- [x] 35 focused checks passed, latest preview build OK; synthetic uploaded Word pages rendered at desktop and current compact viewport. No real investor sessions or document changes.
- [ ] Erebor PPM activation — manager must explicitly choose the version in Fund Documents; no version activated automatically.
- [ ] Signed-in document read-through — blocked on isolated synthetic QA; real-investor flow untested.

## Calvin subscription signing (2026-10-20)
- [x] Diagnose required-signer refusal: verified account exists but no legacy profiles row; signing now resolves its contact email from the server-verified account, without changing the investing party or assigned signers.
- [x] Run signer-identity regression checks: 27 passed, including missing legacy profile, unverified email and wrong authenticated account; preview build OK. Real signing ceremony remains untested.
- [x] Inspect Calvin's current signing blockers: $500,000 subscription exists; manager-entry provenance was ignored by the separate document admission gate. No signing or emails performed.
- [x] Treat same-fund manager entry as admission to sign; preserve explicit current-version returns and existing signer/verification controls; manager list uses the same admission facts. 32 focused tests passed; preview build OK.
- [x] Read-only eligibility check: Calvin's creator still manages Erebor, subscription document matches, requires signature, and no current-version return exists.
- [ ] Signed-in signing ceremony — blocked on isolated synthetic QA; Calvin's actual provider signing session was not created or tested.

## Thomas draft saving (2026-10-20)
- [x] Confirm published save failures at 20:08 and 20:20; Thomas has fund-manager membership and approved account verification, no stored draft. Exact thrown error remains unavailable.
- [x] Harden draft writes with scoped read-back/error checks, distinguish failed membership reads, and show unsaved/error feedback without refetch overwrites; 21 focused tests pass.
- [ ] Resolve Thomas's observed failure — blocked on the exact error from Save draft; cannot access his already-open browser form or change its session remotely.
- [ ] Confirm signed-in saving in isolated QA — blocked on isolated synthetic QA access; no production test writes or session changes.

## Current account navigation requests (2026-10-20)
- [ ] Thomas Morgan preview sign-in — approval request was interrupted; no session created.
- [x] Locate client new-fund entry: /client/funds/new; manager entry: /manager/request-fund. The My Funds screen shown has no Add action.
- [x] Add a visible Add Fund or SPV button to My Funds using the existing client-mode fund request page; permissions and payment requirements unchanged.
- [x] Fund setup: entity (legal) name defaults to the fund name; "Fund Details" and "Entity & EIN" combined into one "Fund" step in Add Fund or SPV.

## Login and session evidence (2026-10-20)
- [x] Capture authenticated sessions before policy, identity and onboarding gates; correlate safe page/error evidence by server-verified session ID, deduplicate sign-ins and preserve append-only records.
- [x] Expose session filtering and current-page evidence export in Security activity, preserving current authorization; record explicit sign-out requests in both portal shells.
- [x] Verification: 15 focused tests passed; latest preview build OK; no real-user sign-ins, messages or investment changes made.
- [ ] Signed-in UI read-back — blocked on isolated synthetic QA; shared production backend is not permitted for browser tests.

## Client and investor experience (2026-10-20)
- [x] Show loading and Retry instead of misleading empty states on client account/home and investor home/reports/signing.
- [x] Load only selected reporting sections; bound signing refreshes; target fund setup refreshes.
- [x] Align the public investor journey with the canonical four steps.
- [x] Checks: 2,958 tests passed; preview build OK; public journey verified at desktop/phone with no horizontal overflow or runtime errors.
- [ ] Authenticated client/investor walkthrough — blocked on isolated synthetic QA access; no production records changed.

## Additional reliability and performance review (2026-10-20)
- [x] Inspect additional page-loading, background-job and disconnected-page defects beyond the prior review. New source-backed defects: work-area queues filter after global first-100 pagination and suppress errors; Home can render blank on query failure; session failures appear restricted; fund auxiliary failures appear empty. Daily reminder claims are non-atomic and suppress same-day recovery; paid-card replay cannot repair failed commission enqueue; payout inserts permit duplicate recordings (live nonunique index confirmed), report recalculates instead of honoring queued amounts/recipients, and Finance-only access conflicts with Sales gate. Notifications can duplicate deliveries or finish events after ignored query failures; readiness persistence errors are ignored.
- [x] Compare source candidates with database health, query statistics and bounded runtime logs. Snapshot: DB/pool up, memory 73%, disk 22%, connections 11/60, no exhaustion alerts; no sizing recommendation supported. Query stats reset 2026-09-02 19:35 UTC (cumulative, not daily rates): 20,768 repeated oldest-run queries; live plain EXPLAIN confirms scan/sort of ~9,500 job rows. Marketing bookkeeping repeats 14 reads/tick, source candidate 14→2 without cadence change. Imports rewrite unchanged drafts/contacts/assets; 24-hour job records show 287 completed publishing and personal LinkedIn slots, 285 completed ClickUp slots (actual import hourly), 24 Drive slots; 19 older Drive/ClickUp rows still labeled running, not proof of ongoing execution. Published last-hour log shows marketing tick every five minutes; no error-keyword logs; last-24-hour DB logs repeat two known valuation enum errors. No schedule-inventory tool available. Four invoices and zero payout/queue records: commission defects are risks, not observed duplicate payouts. Further speed candidates: fund investor tab still serial live readiness; one-investor fund view rebuilds all portfolio cap tables (3+6F reads); synchronous shared email drain; repeated auth reads; broad cache invalidation; unconditional tab queries and eager chart/XLSX imports. Signed-in latency, bundle impact and sustained CPU history remain unmeasured.
- [x] Summarize priorities without changing application behavior, records, schedules or instance sizing. Recommended reviewed work: protect billing/commission recovery and notifications; fix false-empty/error states; then narrow live readiness, portfolio fan-out and marketing bookkeeping/writes, with representative isolated QA before/after checks. No additional missing-route defect established; intentional redirects retained. Findings recorded; no fixes authorized in this review.

## Current errors and page connections review (2026-10-20)
- [x] Review reported platform errors and run current unit checks: 223 files / 2,955 tests passed; latest preview build OK. Recent database logs show two invalid valuation-status errors.
- [x] Audit unknown destinations, disconnected pages and intentional redirects: reviewed destinations exist; investor reporting/admin redirects are intentional; investment Activity/Tax/statement links lose investment scope; investor dashboard/reporting/workspace suppress load errors.
- [x] Report verified defects separately from unfinished features and signed-in checks blocked by isolated QA access. Source-backed defects: portal profile creation lacks required KYC inputs; MSA/checklist first inserts lack client/manager policies (live policies verified); security-alert unregistered; banking summary drops international instructions; legacy SWIFT filtering hides beneficiary/account fields; staff grants fail manager-only read checks; Funds cache stale for 60 seconds; null catalog service keys can break snapshots (13 live null keys, eligibility not established). Billing schedule can advance after failed draft; valuation queue queries asset_valuations for unsupported returned status (live enum verified). No application code, access, money paths or business data changed.

## Broader V2.5 review
- [x] Compared investor/client and Operations source with current equivalents; recommendations: unified record history, reviewed compliance-report schedules, cap-table financing scenarios, valuation sensitivity, consolidated client reviews, and remaining Portfolio/Report Card presentation improvements. No app features or source-project records imported.

## V2.5 Portfolio and Report card
- [x] Compare V2.5 screens and workflows with current portfolio/reporting engines.
- [x] Add Portfolio plus all three Report Card types: operational, investor risk/action plan, and diligence; reuse canonical records and existing authorization/approval rules.
- [x] Adapt over canonical marks and immutable assessment records; no legacy sample grades, financial engines, or access rules imported.
- [x] Focused regression tests: 70 passed; preview compiles; public site opens with zero runtime errors.
- [ ] Authenticated Portfolio save / assessment evidence / publication / investor NDA walkthrough — blocked: isolated synthetic QA access unavailable; no production records or messages changed.
- [ ] Full V2.5 parity (multi-metric editor, visual concentration/cohort charts and share links) — deferred; current delivery provides monitoring, evidence-backed assessments, private risk questionnaires, revision history and JSON exports.

## Applicable investor-profile documents
- [x] Require applicable profile documents, reuse profile-bound uploads across investments, retain provider identity checks and canonical verification rules.
- [x] Add document Update and official tax-form Update; retain previous versions and separate investment signatures.
- [x] Focused requirement, reuse, compliance and authorization checks: 120 passed; preview compiles.
- [ ] Authenticated upload → second investment → Update walkthrough — blocked: isolated synthetic QA access unavailable; no production records changed or signatures made.

## Investor-link layout
- [x] Put required investor steps before supporting documents and status panels.
- [x] Add account setup below dedicated-link login and retain the invitation through registration.
- [x] Focused regressions: 42 checks passed (invitation paths, link controls and canonical investor journey).
- [ ] Authenticated walkthrough — blocked: isolated synthetic QA access unavailable; no accounts created or invitations sent.

## Series LLC formation and fund W-9 (2026-10-18)
- [x] Show separate formation and certificate uploads in shared setup, including Series LLC; preserve append-only versions and post-signing review.
- [x] Synchronize IRS letter evidence from both upload stores; recorded EIN plus letter or manager-signed W-9 completes the visible EIN box.
- [x] Prompt managers after staff, tax-profile, fund-file or setup-submission W-9 uploads; populate official W-9 from fund facts, confirm tax classification, assigned-manager-only signing, original/preview/hash/signature preserved.
- [x] Focused regression checks: 26 passed, including cross-store IRS evidence read-back and restricted-viewer denial; official IRS W-9 fingerprint and synthetic PDF placement verified.
- [ ] Signed-in upload → review → sign → read-back walkthrough — blocked: isolated synthetic QA access unavailable; no real signatures or test emails sent.

## Erebor test run (2026-10-18)
- [x] Run focused synthetic rule checks: 14 files, 156 tests passed, no failures.
- [x] Read-only live record check: classified New fund; all blocking setup tasks and eight operational launch conditions complete; launch confirmation outstanding, not launched, closed to onboarding. Two investor records have Person and investing Profile; neither has recorded funding. Calvin's investment amount remains $500,000; commitment amount is unset.
- [ ] Signed-in end-to-end Erebor walkthrough — blocked: isolated QA URL and synthetic staff/manager/investor sessions unavailable; no records changed or messages sent.

## Investor step email updates
- [x] Add independent immediate/daily/weekly/off controls for investors and managers in Investor Onboarding Settings; default off, changes audit-recorded.
- [x] Use canonical four-step completion after reconciliation, silent initial baseline, stable recipient/step dedupe, branded private summaries and existing five-minute job; approvals unchanged, no new email schema.
- [x] 43 focused tests passed, including saved-settings read-back, duplicate prevention and removed-manager denial; preview compiles.
- [ ] Signed-in UI and real email walkthrough — blocked: isolated synthetic QA URL/session unavailable; no production emails sent during testing.

## New fund versus migration (2026-10-17)
- [x] Persist explicit classification; Erebor New fund verified by read-back; new inserts default New fund, existing funds stay unclassified.
- [x] Shared setup marking and fund badge; migration panels/checklist hidden for new funds, new prior-subscription/payment/migration checklist records guarded. Canonical launch/KYC/money readiness unchanged.
- [x] Focused origin and banking regressions: 12 passed.
- [ ] Signed-in marking and investor-tab walkthrough — blocked: isolated synthetic QA URL/session unavailable; no production browser tests.

## Missing authenticator reset controls (2026-10-17)
- [x] Expose existing administrator-checked reset requests and second-person decisions in View account, below Session & activity
- [x] Add Security activity & resets to the People & Access administrator menu
- [x] Preview compiles; 37/38 navigation/account-status checks pass (existing investor Help-menu expectation fails, unrelated to reset controls)
- [ ] Authenticated reset walkthrough — blocked: isolated synthetic QA unavailable; no real reset requested or approved

## Make Thomas text codes live (2026-10-17)
- [x] Twilio has SMS-capable +1 682-305-2462 and $45.50 credit; sender configured; 21 focused tests passed. App SMS is freshness-only, not hosted sign-in MFA.
- [x] Publishing requested for current contact and MFA changes; deployment completion not yet verified
- [ ] Enable and verify Thomas selecting phone codes — blocked: secondary phone remains contact-only; hosted phone-MFA configuration requires user settings and enrollment, not an app-code bypass

## Thomas secondary contacts (2026-10-17)
- [x] Add secondary phone storage and staff editing; show both secondary contacts in View account
- [x] Save requested phone on Thomas's linked person with history; verified read-back, 17 tests passed, build OK
- [ ] Authenticated UI walkthrough — blocked: no isolated synthetic QA session

## Live view account (2026-10-17)
- [x] Simplify action to View account; refresh account, funds and activity every 30 seconds
- [x] Include canonical fund-manager memberships and recorded sign-out/timeout/revocation evidence without claiming online presence
- [x] Validate focused tests and preview compilation (21 tests passed; build OK)
- [ ] Authenticated account walkthrough — blocked: no isolated synthetic QA session; shared production backend cannot be used for browser tests

## Fund setup and tab navigation
- [x] Connect Fund Setup and fund tabs with fund-specific links, visible Banking and persistent navigation; preview compiles
- [ ] Authenticated click-through — blocked: isolated synthetic QA session unavailable; shared production backend cannot be used for browser tests

## Template signature sending
- [x] Remove separate Harmonious approval for generated Harmonious templates; preserve non-template review and signing controls
- [x] Validate template activation and regressions (53 tests; preview compiles)
- [ ] Signed-in review → send → sign walkthrough — blocked: no isolated synthetic QA session; shared production backend cannot be used for browser tests

## User invitation and account insights
- [x] Track successful/failed invitation sends and exact Brevo message outcomes
- [x] Add invite, login, setup filters and clickable invitation/user history
- [x] Show shared insights under client People
- [x] Validate delivery/setup model (13 tests) and clean preview compilation; Brevo read-only delivery lookup verified
- [ ] Authenticated end-to-end invitation/account walkthrough — blocked: no synthetic QA sessions; shared production backend must not be used for browser tests

## Client app and Operations separation
- [x] Complete client/staff address routing without changing permissions
- [x] Distinguish client and staff menus, top bars and sign-in presentation
- [x] Verify address redirects and sign-in screens (93 focused tests; desktop/phone browser checks)
- [ ] Authenticated client/staff click-through — blocked: no synthetic QA sessions available; shared production backend must not be used for browser tests

## Founders Fund (Digital Irish Ventures)
- [x] Setup: add multiple Google Drive links section
- [x] Read all Drive folder files and fill fund details
- [x] Create investors from Box K-1s (tax IDs encrypted, no invitations)
- [x] Load 2025 K-1s from Box and publish to each investor (MFA download)

- [x] Corps Capital funds: add Corps Cap Diversified Income Fund LLC from Drive (legal name + carry still to enter)
- [x] "Add Fund or SPV" opens one full setup engine for clients, fund managers, Operations and Account Managers
- [x] Services & Pricing: one-click standard packages (Fund, SPV, Cap table tiers)
- [x] Client View: wire My Funds, Activity, Reports, Documents, Tax, Messages to real records
- [x] One Operations Funds page + demo fund flag
- [x] Setup: save by section; fix out-of-memory save failure

## Self-serve SaaS sign-up
- [x] Picker, click-through SOW under fixed MSA, card checkout, KYB review, purchase-gated menus
- [ ] Switch existing clients to purchase-gated menus — waiting on user review of the impact report
- [ ] Automated business (KYB) check through the verification provider — today compliance reviews submitted details

## Current-client services & role sidebar (2026-10-16)
- [x] Client Services tab (set services, approve, menu switch with preview)
- [x] Migration fund payment records (Finance confirms)
- [x] Payment reminders page + daily emails
- [x] Sidebar dedupe, Payment reminders item, Super Admin extra sidebar items
- [ ] Switch individual legacy clients to purchased-services menus (per client, needs approval)

## Fund setup cleanup (2026-10-16)
- [x] Clarify setup template labels: SPV is a fund type; SPV templates are fund templates (presentation only; signed-in QA unavailable)
- [x] EIN + IRS letter box, Banking (full numbers) + bank letter box
- [x] Finished sections become summary boxes with separate Edit panel
- [ ] Investor levels — waiting on what "levels" means

## MFA ease options (2026-10-17)
- [x] Remember this device (30 days) for in-app step-ups; revoking on "sign out other sessions" and approved MFA reset; Security page card to forget devices
- [x] Emailed-code fallback (single-use 10-minute code, 3/hour, 5 attempts, audited) for tax-document downloads
- [x] Assurance floor kept: session must still be aal2; device/email proof covers freshness only (27 focused tests; build green)
- [x] Email fallback verified signed in (code requested, wrong code rejected with attempt tracking); remember-device correctly refused without a second step
- [ ] Remembered-device skip shown in the real UI — needs an aal2 session from a real authenticator sign-in (preview sessions are aal1 by design)
- [ ] Phone (SMS) codes — built and gated on a Twilio sender number; see "Twilio texts for confirmation codes" below

## Secondary email for people (2026-10-17)
- [x] persons.secondary_email column + validation (app + DB check); staff edit field in People & Access; Thomas Morgan Jr. set to morgato27@gmail.com
- [x] Copies (CC) of informational emails to the secondary address: signing requests, signing reminders, document sends, identity-check links
- [x] Security line kept: codes, invites and password resets never go to the secondary address (verified signed in; 4 unit tests; build green)

## Twilio texts for confirmation codes (2026-10-17)
- [x] Twilio connected (gateway-backed, server-side only); texted codes reuse the emailed-code engine — single-use 6-digit, 10-minute expiry, 5 attempts, 3/hour cap shared across channels, security-event audit
- [x] Text option appears only when a Twilio sender number is configured AND a mobile number is on the person's record; a texted code can never satisfy an emailed-code request (12 focused tests; build green)
- [x] Sender number and account credit — verified SMS-capable +1 682-305-2462, $45.50 balance; TWILIO_FROM_NUMBER configured
- [ ] Turn-on walkthrough in the real UI — needs the sender number above

## Erebor bank waiting label (2026-10-17)
- [x] Confirm banking_account is complete on Erebor; guided setup now consumes the same bankOnFile evidence as the manager setup loader.
- [x] Regression tests cover completion without a submission and replacement-review precedence.
- [ ] Signed-in page verification — QA-only browser policy prevents opening real-fund pages during testing.

## Manager edits before signing or funding
- [x] Allow direct investor detail updates before that investor signs or sends capital; keep shared-record, identity and post-signing protections.
- [x] Apply the same boundary to fund setup details across all investors in that fund; align Save labels.
- [x] Run focused regression tests with synthetic data: 56 passing.
- [ ] Signed-in browser walkthrough — requires synthetic QA manager session (not configured); no production testing.

## V2.5 migration (plan approved 2026-10-19)
- [x] Phase 0: checked existing — audit log already existed (/admin/audit); extended rather than duplicated
- [x] Phase 1: Record history tab (investor record changes, fund renames, client contact changes), staff-only, read-only
- [x] Phase 2: exposure charts (5 groupings + concentration), multi-measure scoring editor, expiring revocable share links with view log
- [x] Phase 3: compliance report schedules (prepared by 5-min job, second-person approval, harmonious.co recipients only)
- [ ] Signed-in walkthrough of Phases 1–3 (blocked: isolated QA access)
- [ ] Later: cap-table scenarios, valuation sensitivity, client review screen

## Reliability fixes (2026-10-20 plan)
- [x] Billing/commissions recovery (retry paid card invoices, schedule advance only on saved drafts, payout claim, Finance access, queued amounts, atomic retryable reminder run, all SOWs)
- [x] Manager alert claim, progress email checks, valuation "returned" status
- [ ] Screens that show "empty" on failed loads; ops work-area 100-item filter; banking/SWIFT display; staff grants; Funds cache and removed-investor count
- [ ] Speed: marketing sync rewrites + indexes, polling stop, narrow cache refresh, parallel readiness
- [x] Speed: one-fund investor pages load only that fund's cap table
- [ ] Smaller: null service keys, inputValidator warnings, portal profile identity fields, MSA/checklist first-save permissions
## Funds dashboard speed
- [x] Batch readiness reads for the Funds dashboard; failed reads are logged, not thrown (approved)

## Service level / full self-service (Oct 20)
- [x] Erebor: supplied subscription v3 active; real read/sign source with investor autofill, unsigned incorrect Calvin request cancelled; signed history retained. Missing fund-signatory title and signed-in QA remain unverified.
- [x] Service level choice in Add Fund or SPV, priced at checkout, active only once paid
- [x] Self Serve managers record IRS-issued EIN with the IRS letter
- [ ] Change service level later from fund Overview
- [ ] Self Serve managers: mark banking complete, decide KYC "needs review", approve to fund, confirm money received (identity/money paths — needs careful review)
- [ ] Show the "Record IRS-issued EIN" control to managers in Fund Setup
- [x] Manager Help Center: revised setup/EIN and new draft/service-level guidance, current prices derived from service-level source; awaits Operations article approval before client visibility
- [x] Diagnose Calvin's document errors: Box creation accepted (201); ceremony reports sign_and_send permission; signer sync has mismatched upsert/index (42P10). No resend or investor changes; provider permission check and repair remain unverified.

## Forecasting (paid add-on)
- [x] Guided fund growth, expenses, capital calls and distributions with live cash-flow summary, separate cash/NAV and shortfall alerts; 34 offline forecast tests passed. Fictional form updates verified; signed-in save/read-back remains blocked by isolated-QA preflight.
- [x] Operating forecast inputs, monthly compounding, direct costs and operating expenses, and monthly/calendar-quarter profit tables and charts; 28 forecast regression checks pass. Signed-in save/read-back remains blocked by isolated-QA preflight.
- [x] Forecasts tab built, gated by paid Forecasting add-on
- [ ] Forecasting price — waiting on Alyssa
- [x] Guided scenario forms with round, exit-year and cap-table holding selectors; all four existing models and version saves retained; 17 offline checks pass.
- [ ] Signed-in forecasting check — blocked pending independently isolated synthetic QA.

- Payment schedules: pure signed-SOW quarterly/annual model and tests added; database migration, upgrade/signature hooks, due-invoice delivery, Commissions panel, and daily cron remain pending (required database tools unavailable).

## Recurring payment schedules
- [x] Signed-SOW quarterly/annual payments shown on Commissions, auto-invoiced with rep notice (daily run)
- [ ] Signed-in check of Scheduled payments and a real due-date send — pending

## Commission planning
- [x] Expected quarterly payouts at SOW signing (computed, nonpayable; replaced by actual invoice periods)
- [x] Commissions: revenue, gross profit, net profit and gross-profit commissions; append-only actual costs and effective cost/overhead assumptions.

## Signed-SOW next payouts (2026-10-22)
- [x] Next payout by person and deal, scheduled-first stable selection, quarter-end scheduled/expected summary, and quote-filtered tracker dialog.
- [x] Signing notices list the assigned rep's expected dates/amounts using the report's shared gross-profit projection; payment-dependent labels and unchanged delivery idempotency.
- [x] Pure next-payout regression coverage; payouts remain manual with no money movement or migrations.
- [ ] Browser push alerts for client attention items — blocked: needs push service keys and a decision to add a push worker

- [x] Side letters reference OA + Subscription Agreement
- [x] Side-letter count in close pricing
- [x] Archived documents view with investor applicability
- [x] Fix approved account checks reverting to compliance review (profile notices ignored; 3 checks re-read)
- [ ] morgato27 account check: 32 possible watchlist matches await a compliance reviewer (human decision)
- [x] Limited access during identity review + outcome email
- [x] Watchlist match review panel (side-by-side, batch clear with reason)

## Shared manager + Harmonious views (2026-10-23)
- [x] Investors list: one Add investor chooser, one status per row, tabs; staff fund screens use the same list.
- [x] Investor page: staff see the same page as managers plus the KYC/AML review card (staff only).
- [x] Approvals & requests: one shared area (Open items / Approvals / Requests) on manager and staff fund pages.
- [x] Documents: one Documents tab layout for both sides (Fund files, Send to investors, Investor uploads); generation remains staff-only server-side.
- [ ] Fund setup: one checklist with You / Harmonious owner per step.
- [ ] Verification wording shared everywhere.
- [ ] Fund/investor messages shown on the fund and investor pages.
- [ ] Capital: same committed/received/reconciled figures on both sides.

## Paperwork contact and legal-name catch (2026-10-26)
- [x] Add investor now offers an optional paperwork contact (name, email, relationship: spouse/family/assistant/advisor/attorney/other). The invitation and reminders go to the contact; the investor's legal name stays on the agreements and the investor still signs. Contact is recorded as a related person (paperwork_contact:<relationship>) with safe-match review, shown in a read-only Paperwork contact block; wire reports carry an optional senderName so a wire from a spouse or entity matches the notice, never auto-marks funded.
- [x] Choosing an existing individual/joint profile whose legal first name differs from the investor's blocks the save until the manager confirms who is investing (prefix-tolerant, so Kim matches Kimberly). Entity/trust/IRA profiles are never flagged.
- [x] Sixty-two focused investor-record tests pass, including the Kimberly/Joe Girardi spouse case; typecheck clean.
- [ ] Expected wire sender on the funding step (wire from a different name matches a recorded note, staff still review) and helper role labels on the investor record: not yet built.
- [ ] Authenticated walkthrough of the new form, blocked on independently isolated synthetic QA sessions.
- [x] Wire report form offers "Name on the sending account" so a wire from a spouse or company matches the notice; shown on the funding ledger and in the record history. Informational only, never marks funded.
- [x] Investor record shows a Paperwork contact block with the helper's name and relationship, separate from owners and signers.

## Fictional QA sandbox (2026-10-26)
- [x] /qa-sandbox renders the real investor form and wire sender against an in-memory fictional backend (fictional fund Fablewood Ventures I LP, manager, investors, bank); all server calls intercepted, unmodeled calls blocked, nothing persisted or emailed.
- [x] Verified click-through: search match with masked email, duplicate-email blocker, confirmed create to fictional record page, wire prefill/save, fund-manager view hides staff-only wire controls. 8 mock tests pass; build OK.

## Investor status cleanup
- [x] Investor panel and investor investment page use the one shared readiness checklist.
- [ ] Approvals list and funding readiness wording aligned to the same checklist.
- [ ] One approvals inbox across funds with approve-from-list and plain-language items.
- [ ] Accreditation approval for investors whose proof was uploaded before an application exists (e.g. Doug).

## Simplify investor onboarding and fund setup (Oct 29)
- [x] Investor page: one step list, only Overview/Documents until close
- [x] Investor: questions in short pages, already-known answers collapsed, Yes/No buttons
- [ ] Investor: clearer verification retry/help
- [ ] Investor: sign all documents in one pass; funding instructions on one screen
- [ ] Fund setup: guided wizard (Basics → Fees & terms → Documents & questions → Banking → Review & approve), advanced hidden
- [ ] Fund setup: one approvals list at the end

## Onboarding simplification round two
- [ ] One combined KYC/AML status line wherever investor verification appears; screening details stay private to staff.
- [ ] One funding screen with wire details saved once; investor never re-enters banking for the same fund.
- [ ] One manager to-do list across investors of a fund (documents, proofs, signatures, verification, funding).
- [ ] Cut remaining onboarding questions: fewer plain-word questions, reuse verified facts and prior answers.

## Foolproofing: launch, team and signers, stalled visibility (2026-10-29)
- [x] Launch fund uses confirm + 5-second undo with plain next-step wording; server still re-checks every launch requirement.
- [x] Remove signer, make main signer and remove team member use confirm + undo; signed documents and history unchanged.
- [x] Operations queue flags manager-owned work once stalled (drafts 3 days, ready-not-launched 3 days, signer ID check 7 days), display-only. 5 rule tests pass.
- [ ] Authenticated on-screen check blocked by authenticator sign-in in testing.

- [ ] Approval email reminders to the assigned approver after 3 days waiting (Slack alerts already post for new items) — awaiting go-ahead on wording/frequency

## Unified investor sends (2026-11-04)
- [x] Consolidate tax and unsigned-document send controls into the existing Send to investor card, visible above review tabs; keep protected fund countersignature actions separate.
- [x] 32 checklist regressions passed; shared card stayed visible on Documents at desktop/440px, single tax/subscription and send-all calls reached a fictional-only handler. Preview build OK.
- [ ] Live email delivery and authenticated document-review navigation remain unverified; no real records or emails used, not published.

## Connected fund views (2026-11-08)
- [x] Ops fund Payments button opens the fund's Accounting tab; old payments links forward there.
- [x] Distribution approvals and payment recording show inside the open distribution (staff and manager).
- [x] Manager fund Banking is a section of the fund; old banking links forward there.
- [x] Manager Capital tab holds this fund's Wire approvals and Closing desk.
- [x] Unpaid invoices show the invoice in place instead of opening the client portal in a new tab.
- [ ] Next batch (investor side, 6–15 from the audit) waits on the user's go-ahead.

## Bookkeeping options update (uploaded brief)
- [x] Three options (Self-Service, Review, Managed) separate from Fund Accounting; responsibilities, real capabilities only, independent frequency/support/billing, quote-only add-ons, scope limits, duplicate-coverage checks; client chooser and request, staff quote configurator, pricing editor, fund Fund Accounting card. 19 rule tests pass.
- [x] Client-facing outstanding-items report on each fund's Services page: what clients need to provide and what Harmonious is working on, from statements, unexplained transactions, information requests, exceptions, close steps and staff review requests (client-visible tasks; client marks provided, staff complete). 26 rule tests pass.
- [ ] Missing capabilities (reported, not shown as available): bank statement upload/reconciliation for non-fund entities; scheduled bookkeeping review/close work queue; client self-service tools for company/GP books.

## Bookkeeping signed-in verification (2026-11-10)
- [x] Automated: 54 bookkeeping/quote tests pass; read-only database checks (entity types, feature keys, approval guards, zero bookkeeping requests/engagements/quotes).
- [x] Fixed: partial overlaps show only the scope to be quoted; company/GP Managed rows no longer promise fund-only categorization/reconciliation; Fund Accounting shows only included items; staff quotes reject unavailable entity options.
- [ ] Signed-in browser checks: blocked on an isolated fictional QA environment, a named test account and its two-step code holder.

## One place for new SPV requests and Setup (2026-11-10)
- [x] Shared request→fund copier used by submission and staff conversion (no stranded answers).
- [ ] Create Chapter 2 (Walkthrough Capital LLC test org) from its stranded request: "Create fund" button built on Operations → Funds; running it needs a staff sign-in with two-step verification (blocked for the assistant).
- [x] Requested signer recorded as fund signer (title as signer title, not company).
- [x] Uploaded request documents land in Setup Documents.
- [x] Bank name, tax preparer, eligibility, GP commitment, notes, series/master, services, document path in Setup → More fund details.
- [x] One-class funds keep class name and minimum.
- [x] Agreements "Request a fund" and legacy first-fund form use the shared request form.
- [x] Staff Setup view shows request answers; check table compares real values.
- [ ] Signed-in browser walk of Setup and Create fund: blocked by two-step sign-in.

## Foundation Administration phase 1 (uploaded brief, 2026-11-11)
- [x] Foundation profile linked to an existing client entity, classification, exemption, EIN vault, documents
- [x] Foundation tab on the Ops client record: Overview, People and authority, Documents, Services/quotes/agreements, Tasks and deadlines
- [x] People and authority with evidence; preparer limits enforced in app and database
- [x] Six components with truthful readiness; none released
- [x] Quotes through the existing editor: negotiated price + executive approval, drafts save, send/SOW/sign/invoice blocked everywhere
- [x] Scope terms (Harmonious duties vs retained responsibilities), Operations handoff without fund creation
- [x] Feature flag + migration 0389; unit tests, rolled-back database checks, sandbox browser check
- [ ] Release blockers (waiting on user decisions/build-out): approved rates or negotiated-price policy per component, foundation SOW template approval, client-facing onboarding, foundation KYB/AML, nonprofit accounting, donors, grants, compliance calendar, payments

## Foundation Administration phase 2 (uploaded brief, 2026-11-11)
- [x] Phase 1 integration validation on an isolated QA draft database (9/9 checks; two fixes ported to main)
- [x] Client foundation onboarding: details, documents, people requests, submit for review, status and corrections
- [x] Staff review of submissions and client documents (different reviewer, no silent overwrite)
- [x] Foundation verification requirements and Compliance records decision; screening left open
- [x] Per-component release controls with evidence, maker-checker and append-only history; DB gates read them
- [x] Draft pricing policy, SOW scope, onboarding checklist and release matrix (in Files)
- [ ] QA backend run of the new phase 2 screens (needs a new isolated draft from this version)
- [ ] Release blockers: approved pricing policy, legal SOW wording, foundation screening via existing process, delivery workflows, nonprofit accounting, donors, grants, compliance calendar

## Shared administration framework: foundations first (2026-11-11)
- [x] Compare foundation review, people/authority, verification, documents, readiness and handoff with fund/SPV engines
- [x] Move foundation screens onto shared presentation (review states, requirement rows, person picker, task words, canonical ID/screening reading) without new registries or broader authority
- [x] Show fund manager submissions through the same shared presentation in the fictional sandbox beside the unchanged screen
- [x] Report shared vs still-to-consolidate, plus a short staff walkthrough (Files)
- [x] Live fund manager submission review onto the shared pieces (approved 2026-11-12); old badges/buttons removed, sandbox shows the live component
- [x] Verify undo, server checks, display-only badges, canonical screening reading, client wording and person-picker scope; fix one-decision-per-record and client follow-up wording
- [ ] Isolated QA database run of the actual fund and foundation screens: needs a fresh isolated test copy created after this change is saved
- [ ] Next consolidation candidate (proposal only): fund document approvals in Documents

## SS-4 send and add fund choices (2026-11-16)
- [x] Confirm Send SS-4 to a manager works for 4D Snoretox and reaches Jason Goldenberg
- [x] Confirm the add fund page keeps choices made at the start through to the end

## W-9 / forms / questionnaires (Nov 17 plan)
- [x] Signed tax form on file stops asking investor for tax status; button opens the form
- [ ] Read uploaded W-9/W-8 (then IDs, entity docs) and suggest details for confirmation
- [ ] Investor questions: Harmonious Template vs Custom, client questionnaire library

## Add investor from documents (2026-11-17)
- [x] Add one investor: upload documents, AI fills blank boxes for review; tax ID never read
- [x] Upload a list or documents: up to 25 documents read into rows for the existing preview and confirm
- [ ] Save the uploaded files onto the new investor's record automatically (not built; files are read only)
- [x] Review & Sign buttons open signing directly on investment, documents tab and Documents page

- [x] Accreditation: confirm inside Verification card; standalone page reads verified identity
- [x] Turn off accreditation requirement on 4D Snoretox SPV (as it was before)

## View account: manage access + connected details (2026-11-19)
- [x] View account page: add/remove client accounts with role, funds and services for that person (reuse existing access engines)
- [x] Same email / same person shows the same accounts, clients, funds and details on every screen (View account, People directory, client People & Team, quick search)
- [ ] Bonnie's old suspended login (bonnie@corpscapadvisors.com) still manages one fund: waiting on user to confirm removal
- [x] AI document imports read every page and complete investor profiles (blanks filled, differences to review, owners/signers added)

## Fund files from storage folders + Adobe Sign (2026-11-20)
- [ ] File storage-folder papers under matching funds and save investors directly (earlier investments, no emails): waiting on storage admin to enable reading every person's folders (checked Nov 20: still blocked)
- [ ] Connect Adobe Sign and bring in signed agreements the same way: waiting on account address + admin key

- [x] Brittany: "Forbidden: you do not manage that fund" opening LaaSy (fund team viewer)
- [x] Initial contacts added from a fund see only that fund

## Signing safeguards (2026-11-23)
- [x] Safari and iPhone/iPad open signing in a new tab
- [x] Blank-window rescue after about 10 seconds
- [x] Signature checked and recorded on return from the signing tab
- [x] Opened-but-never-loaded signing windows on the fund to-do list and the stuck signatures list

- [x] Checklist: when the investor signed and only the fund countersignature is left, show "Investor signed, waiting on fund countersignature" with the fund as next owner

## One source for access, verification and activity (2026-11-24)
- [x] Staff access: user_roles decides; older staff access lists stop taking new entries
- [x] Client staff: one assignment list; old list retired (its 2 entries kept as history, not copied, to avoid inventing a Sales owner)
- [x] Fund team list stays separate from fund access (user decision: team list never grants access)
- [x] Fund screens and database fund rules use the shared fund check (private.fund_list_allows)
- [x] Verification: one shared reader; account check counts; older forms no longer open a second check
- [x] Accreditation: one rule (investing party first, then investment record), used by the investor progress tracker
- [x] One read-only activity timeline on View account and People & Access
- [x] Before/after access snapshot compared: no differences
- [x] Access lists tied to person records; person page shows all access

## Questionnaire View details (2026-11-24)
- [x] Route financial background, subscription information and certifications to the existing questionnaire review, not document uploads
- [x] Verify all three questionnaire buttons in isolated desktop/mobile QA and regression tests
- [x] Correct the shared homepage/notifications financial-background task destination to Sign
- [ ] Verify in Kelby’s live account after publishing: no authorized Kelby session available

## Investor flow plan (approved Nov 25)
- [x] Add a page-linked index, completion checklist and onboarding instructions to the shared subscription packet template; seven tests and fictional PDF visual/link checks passed, production verification pending, unpublished
- [x] Match the surrounding Client perspective menu to the viewed client's services; 23 focused tests and isolated desktop/mobile checks passed, live verification pending, no access changes or publishing
- [x] Where investors are stuck page (/ops/stalled-investors), display only
- [ ] Send reminder from stalled list (needs confirmation design)
- [ ] One "What's left" checklist per person shared by investor, manager and signing check
- [ ] "Ready to sign?" preflight before signing requests; inactive-document warning on fund
- [ ] Trustees add their own details from their login
- [ ] EIN Yes/No question; staff investor-type change with reason
- [ ] Duplicate-person offer when adding people
- [ ] Fewer routine confirmations; auto-advance About you and Tax
- [ ] Michael Smith (ALK Capital): link contact to a person record so he appears; KYC via user's sign-in

## Simplify onboarding (one checklist)
- [x] Canonical Answer/Provide/Sign/Fund checklist from readiness items, saved on each reconcile
- [x] Fund Investors list, stalled grouping and investor page read it
- [ ] Remove legacy fallback rules once every live investment has been reconciled
- [ ] Move entity document references fully onto investor documents (reader already unified)

- Darmen: amount save says "waiting on Harmonious" for managers (investigate)
- Unmatched statement deposits: suggest investor by name on investor page
- Fee categories: wire, admin, carried interest

## Work and approvals cleanup (2026-12-02)
- [x] Review approval inbox, work queue, stalled items, client approvals and requests; show only actionable items and remove duplicate queue entries.
- [x] Keep one explicit authorized approval for routine work while retaining protected identity, money, access, contractual signature and other required maker-checker controls.
- [x] Add a clear owner filter and assignment control using existing staff task ownership and authorization, without creating a second work queue.
- [ ] Remove Jason Dang's remaining staff roles and seven client team assignments; waiting on Alyssa's choice between the staff account only or both separate accounts. Staff login was already globally revoked on November 24; no open assigned tasks were found. Retain immutable historical attribution.
- [x] Run 103 focused tests, type checks and preview build checks. Signed-in visual verification is blocked by the second sign-in step, which was not bypassed.

## Jason Dang removal (2026-12-02)
- [x] Both accounts blocked; roles, client and fund team entries removed with a restorable snapshot; history kept. One old sales deal still names him as owner because a deal must have one.

## Capital call fixes (2026-12-02)
- [x] Exact percent (6 decimals), no "null" investor IDs on save, Send for review hint. Signed-in check pending.

## Selected investor document types
- [x] Share upload dropdown labels with saved document rows; show the selected type beside the review badge and in the fund review subtitle, without inferring from filenames.
- [x] Remove the repeated Documents heading and the divider after the last previously signed document. Existing 23 document-review/signed-copy tests pass; preview build OK.
- [ ] Visual saved-document readback is blocked because the fictional sandbox rejects its document server calls as unmodeled; real investor screens were not accessed.

## Optional Wix tax-document import
- [x] Preview W-9/W-8 source files, with individual and all-eligible selection defaulting off.
- [x] Add a confirmed document-only copy action for already imported investors, preserving originals, tax review and receipts.
- [x] All 137 focused importer regressions pass, including fictional parser, authorization, copy/readback and retry tests; preview build OK.
- [x] Save imported W-9/W-8 files only as manual-style investor uploads; reasoned withdrawals hide exact legacy Wix tax entries from signed agreements without deleting files or history.
- [x] Sixty-seven focused copy, migration, display, retry and authorization regressions pass; TypeScript and preview builds are clean.
- [ ] Signed-in durable verification requires the project's reviewed isolated QA evidence and synthetic sessions; no production imports or publishing.

## Automatic capital-call manager review emails (2026-12-08)
- [x] Send an event-specific managed email after an authorized capital-call review request, with exact-fund recipient and review link, preserving approval/publish safeguards. Saved pending requests support idempotent delivery retry without a new review event.
- [x] Verify recipient selection, request integration, rendered managed sends, suppression/failure handling and retry deduplication using fictional offline tests. No real email or capital-call mutation was performed.
- [ ] Live email delivery and signed-in review readback: blocked by isolated-QA/session requirements and existing no-publishing instruction; do not touch real calls.

## Remove Command Center Approvals tab
- [x] Remove the tab and sidebar child; retain the live Approvals inbox and existing approval engines.
- [x] Redirect old view links and point the pending-approval tile to the existing inbox.
- [x] Eight navigation/redirect regressions pass; preview compilation is clean.
- Signed-in visual verification remains blocked by the draft account’s required identity check; no identity checks, records or approval authority changed. Nothing published.
- [ ] Publish, then have Jenner (jenner+investor2) tap Start Verification on Ontolo to confirm his approved check is reused (waits on Alyssa publishing)

## Automatic recorded funding status
- [x] Install automatic audited status correction and one-time catch-up; no money or admission writes.
- [x] Remove the staff recheck button.
- [x] All 46 database and funding-rule regression checks pass; compilation verified.
- Real LumaSenseye investor verification waits on draft acceptance; no publishing performed.

## Jenner subscription submission
- [x] Confirm exact Ontolo investment has no signing rows and fund documents use acknowledgment only.
- [x] Follow Alyssa's clarified flow: acknowledgment-only agreement signs under the questionnaire and at final submission, without a separate signing window.
- [x] All 52 focused signing/checklist regressions pass; preview compilation is clean.
- [x] Read both investor entry flows, Home/manager readiness, outstanding tasks, document signing, manual submission and automatic signing reconciliation; only the shared Review & Sign completion checklist contradicted the signature requirement.
- [ ] Jenner's signed-in screen was not exercised: isolated synthetic sessions and reviewed QA evidence are unavailable.
- [x] Preserve separate signature documents, identity/tax/fee checks, final fund approval and existing settled records; do not alter fund signing settings.
- [x] All 116 focused signature, checklist, review, readiness and outstanding-task checks pass; preview compilation is clean after the clarification.

## Amount updates and questionnaire signing option
- [x] Harmonious staff save investment details directly after signing or funding, with a reason; other investor fields stay locked.
- [x] Commitment changes recorded beside the Subscription Agreement with a downloadable notice; signed copies untouched.
- [x] Per-fund choice of questionnaire signing or signing window; fund's typed confirmation doubles as approval; signed copy with signature record.
- [ ] Signed-in check by Jenner on Bradford Ferguson after publishing; the two earlier locked edits still wait in Locked edits.
- [ ] A signing request already sent with an old amount is flagged to staff, not replaced automatically.

## Website demo Sales Slack alerts
- [x] Save-first private-detail-safe alerts to #team-sales with durable deduplication and protected failed-send retry.
- [x] All 34 focused tests pass; fictional practice screen confirms failed-alert retry, retained inquiry and no second retry; preview compilation clean.
- [ ] Live Slack test and published form delivery: pending explicit test/publish approval; no production inquiry created.

## Two-class investors
- [x] Division of one investment between classes: rules, saving, class screen, investor list, cap table, fee view (focused tests pass; screen not viewed signed in)
- [x] Record Mark Sorrell (ROAS) at $100,000: $50,000 Series A-1 and $50,000 Series B; file both signed packets (read back: funded, alert closed)
- [x] Fees and preferred return by class: fee engine charges each class part separately; fee view, cap table export and investor Portfolio show one line per class (tests pass; screens not viewed signed in)
- [x] Fund choice for investors in several classes: one agreement for the whole investment or one per class (fund Documents page)
- [x] Per-class signing: each class has its own agreement, status, Send to investor, investor signature, fund signature and signed copy (rule checks pass; screens not viewed signed in, no agreement sent)
- [ ] Linking Mark Sorrell's two filed paper packets to his class lines (they stay listed with his documents; class lines show Not sent yet)

## Investor view refresh (2026-12-16)
- [x] Investor signed documents include loaded signed copies (one per class)
- [x] My Investments in the investor menu, summary box on the investment page
- [x] Full refresh of menu, home and investment page (approved; Portfolio always shown, class names shown). Tests pass; not viewed signed in, fictional walkthrough could not load in this environment

## Asset records (2026-12-16)
- [x] Asset page per fund asset: summary, documents by type with checklist, values with supporting documents, history
- [x] Add, replace and withdraw asset documents; auditors read-only; Open links on the Valuations screen (rule checks pass; screens not viewed signed in, no real file uploaded)

## Money: general ledger and connected reports (2026-12-16)
- [x] Overview & books sections: Summary, Bookkeeping, General ledger, Reports, Taxes, Fund bills, Harmonious fees
- [x] General ledger from bookkeeping with running balances, corrections, download; read-only for auditors
- [x] NAV report and financial review filled from the books, adjustments need a note, books status warnings (rule checks pass; screens not viewed signed in, no report built)

## Emailed demo (2026-12-16)
- [x] Public demo page (/demo) and clickable fictional demo fund (/demo/fund), same stops as the guided tour; clicked through at desktop and phone width
- [x] Sales: Send demo and Copy demo link on a contact in Outreach; "See how it works" link in fund welcome emails (no demo email sent yet)
- [x] Short video: approved 90-second 1080p video with narration and selected music, burned-in captions, optional English track and transcript on /demo. All eight scenes inspected; desktop/phone playback, captions, transcript and no-overflow checks pass; 40 related tests pass. No publishing or email sends.
- [ ] One test email to a Harmonious address after publishing (the link opens the live site)


## Cleaner statements and ledger, with sharing
- [x] Statement and ledger models (comparison, categories, groups, investor-safe ledger) with 15 tests.
- [x] Rebuilt Financial statements and General ledger screens; fictional layout check passes at desktop and phone width.
- [x] Share with one approval: fund managers, auditors, investors, outside link with emailed code; Shared copies list; fund financials page for recipients; PDF download.
- [ ] Signed-in check of the live screens, a real share and its emails, and publishing wait on the user. Recurring shares and per-investor capital statements were offered, not built.

## ROAS client billing screens removed
- [x] Removed the "ROAS client billing" sidebar section, both screens, their server functions, components, support libraries and tests.
- [x] Signed-in check that the Operations sidebar no longer shows the section, and publishing, wait on the user.

## Statement review follow-up
- [x] Flag exact duplicate statements and warn on same dates with different balances, without changing saved records.
- [x] Separate Amount and What it is columns; real screen checked with fictional data at desktop and phone widths; 26 focused tests pass.

## Test investors in manager views
- [x] Keep the separate Test investors roster toggle unchanged.
- [x] Exclude tests from normal non-staff investor reviews, document approvals, accreditation, side-letter needs, progress/readiness and bank investor pickers; retain staff visibility.
- [x] 32 focused checks pass; fictional preview confirms manager exclusion, staff visibility and the retained toggle. Signed-in fund screens and production verification remain unchecked.

## 1836 HC1 record fixes (requested Dec 21)
- [x] Connect the fund to the client "1836" and Kyle Hoedebecke's team entry to his login.
- [x] Set aside exact repeat agreement files (same file and date); the two versions stay.
- [x] Accepted 90 waiting file suggestions (36 investment dates, matching phones, same-address updates, 5 mailing addresses); 43 stay open for review, including different addresses for Gregory Echt and Silvia Sofia Ramirez Ríos.
- [x] Statement copies kept at the user's request; 12 blank commitments set to the requested amount (Dan Di Lella has no requested amount and stays blank).
- [ ] Money and record disagreements per investor, unlabelled Refund wires, missing fund files and 2024/2026 statements wait on facts from the fund.

## Additional wire alongside historical receipts
- [x] Staff-only reviewed additional deposit, stale-state safeguard and retained historical receipts.
- [x] 78 focused checks pass; fictional real-screen cancel, confirmation, $175,000 total and counted-once checks pass. Production records untouched; production verification pending.

## Portfolio for individuals and families (approved Dec 21)
- [x] Step 1: one "What I own" page (net worth, own, owe, committed, coming up), plain "Add something" choices with five new kinds, service picker moved to its own screen. Fictional click-through passes at desktop and phone width; real page not viewed signed in.
- [x] Step 2: families. Start a family, add members (invited by email or listed without a login), join or decline, each adult's own sharing choice (starts at nothing), whole family, one person and held-by views, lead change, leave, and the lead adding items for adults who allow it. Fictional click-through passes; not tried signed in with real people. No invitation email is sent yet (the invitation shows on the person's own page), the lead can add items but not correct or add debts for others, and items cannot yet be held in a child's name.
- [ ] Step 3: fuller asset records with a document shelf, document reading, debts linked to assets.
- [ ] Step 4: outside investment timelines, Coming up list, optional reminders.
- [ ] Step 5: view-only trusted people, net worth statement, year-over-year change.

## Signed W-9 reuse across funds (Dec 21)
- [x] Reuse the private signed original for the same account and exact tax-ID fingerprint; preserve party, applicability, review and signature history.
- [x] Connect investor readiness, current tax form, signed-copy opening, manager evidence and staff signing progress. Focused tests pass.
- [ ] Real signed-in multi-fund check and publishing wait on the user; no real signatures or records changed for testing.

## Team invitation status
- [x] Reuse existing send receipts and authenticated email events for compact team status; preserve fund access and invitation behavior.
- [x] Add an exact-recipient, exact-invitation delivery check for older emails.
- [x] All 43 invitation/status/privacy regressions pass. The actual Team and signers screen passes fictional desktop/phone status, older delivery lookup and resend checks; preview build OK, independent review clean.
- Published team records and real provider lookup from the new button remain unverified. No real invitations sent and nothing published.

## Clarify identity review reasons
- [x] Separate provider check outcomes from informational and unclassified warnings; retain grouped evidence and provider warning types without changing decisions.
- [x] 49 focused regression checks and three fictional desktop/phone workflows pass; latest preview build OK. Real identity records and the signed-in review dialog remain unchecked; nothing published.

## Investor list sorting (Dec 23)
- [x] Add shared name, investment date, investment amount and progress sorting with saved direction.
- [x] Exercise all four sorts in both directions, search, filters, earlier-application separation and Active/Test views in fictional desktop/phone QA; regression checks passed.
- Production verification waits on the user; no live record changes or publishing.

## Membership transfer paperwork
- [x] Optional paperwork reader, reviewable details and required completion, original retained through existing investor uploads.
- [x] Server-side completion checks, 24 focused tests and fictional desktop/phone upload-to-approval/history workflow. No live testing or publishing.

## Subscription agreement date amendments
- [x] Check existing signed-document and correction paths; preserve original documents and actual signing evidence.
- [x] Owner chose both date approaches per amendment and a separate investor signature.
- [x] Implement exact-agreement selection, both date approaches, separate investor signing and retained history.
- [x] Verify 45 focused checks and fictional staff/investor desktop/phone workflows, including the downloaded PDF. No real signatures or publishing.

## Inline statements and reviewed Bank activity suggestions
- [x] Expand Statement review beneath its own row/card with clearer summary and close/focus behavior.
- [x] Add conflict-aware same-fund suggestions, reviewed single-line approvals and category/vendor batch review without bulk investor matching.
- [x] Exercise model/server safeguards and fictional desktop/phone workflows; keep live records and publishing untouched.
- 76 focused checks and nine fictional browser checks passed. Actual signed-in fund saves remain untested; no live records changed and nothing published. Matching uses full descriptions with only case/whitespace normalization, up to 20 review lines and a bounded history scan that fails visibly when too broad.

## Investor fund Assets and details
- [x] Implement policy-filtered investor holdings, approved marks and safe fund details with existing authorization.
- [x] Add fund sharing controls, saved-view preview and investor navigation.
- [x] Verify focused privacy tests and fictional desktop/phone workflows. No live record writes or publishing.
- [ ] Signed-in production verification waits on the user; Sandbox validated, production verification pending.
- Actual investor-specific asset allocations require a verified canonical released source; otherwise show Not available, never estimate.

## Single bank-line assignment (approved December 24)
- [x] Shared exclusive assignment rules and protected, atomic saves
- [x] Unified Bank activity and Statement review picker, filters and cleanup list
- [x] Exclusive suggestions and safe batch edits
- [x] Focused tests and isolated desktop/phone validation: 99 focused tests passed; fictional bank and statement walkthroughs passed on desktop and phone. Real fund screens remain unverified; no historical assignments changed and nothing published.

## Related to matching-line completion
- [x] Discover same-fund unfinished matches after saving Related to, without overwriting assignments.
- [x] Offer individual approval with existing funding safeguards and shared statement refresh.
- [x] 68 focused checks and fictional desktop/phone completion walkthroughs passed. Real fund screens remain unverified; no live changes or publishing.

## Investor information confirmation before a distribution
- [x] Fund-level request, email, investor confirmation screen and fictional walkthrough.
- [x] Hold an investor's distribution payment while their confirmation request is open; Harmonious may override with a recorded reason.
- [x] Focused tests and fictional desktop/phone checks passed; real fund screens and emails unverified; no real emails, live changes or publishing.

## 1836 confirmation notice send
- [x] Notice wording now says the fund is preparing for an upcoming distribution; Ask all investors offers a fund-team summary copy (no personal links); personal-link page shows a Confirm my information prompt. 16 focused tests and fictional desktop/phone walkthrough passed.
- [ ] Send to the 66 1836 investors with an email, with the summary to Lyndsey and Kyle. Waits on Alyssa's go-ahead and on publishing so investors get the new wording and prompt. Norm Rowe has no email; KYLASOAN excluded until its transfer completes. No notice has been sent.

## Fund-manager fee assignments
- [x] Read exact-fund document and team manager names into bank and statement choices.
- [x] Add a Management fee-only Fund managers section using existing assignment saves.
- [x] Check scope, existing safeguards and fictional desktop/phone selection. 44 focused tests and both Bank activity and Statement review walkthroughs passed. Real fund saves remain unverified; no live records changed and nothing published.

## Additional management-fee names
- [x] Include current exact-fund team members and allow entering another fee name through Related to, without granting access.
- [x] Seventeen focused checks and fictional desktop/phone Bank activity and Statement review saves passed; preview build OK.
- Alyssa confirmed fee labels only; no manager-access changes requested. Real fund saves remain unverified; no live records changed or publishing.

## 1836 membership-transfer approval and Kyle handoff
- [ ] Approve transfer 5626c9da-16d5-41a0-876f-500212db09c5 through the canonical action only after its verification requirements pass. Submitted request remains pending; new-holder person checks are not started and Kyle has no account identity-check rows.
- [ ] Send Kyle Hoedebecke the exact-investment completion request at his recorded fund address. Authenticated action is blocked by the required second sign-in step; no approval or email performed.

## Wires, investor amounts and amendments (plan approved Dec 24 2026)
- [x] Bank activity and Statement review: one status per investor match, wire review in place (link to earlier money or count as new), hand-entered lines count, waiting-to-apply summary with Apply statement.
- [x] Signed for, Committed, Received and Still to receive on the investor's record and the main investors list, with totals, sorting and two filters.
- [x] Date, party and amount amendments are emailed for signature on save, with Resend and Sent on.
- [x] Amount amendment: prepare, preview, email, investor signs; originals, commitments, calls and receipts untouched.
- Fictional desktop and phone walkthroughs and focused checks passed. Real 1836 screens, real wire reviews and real emails are unverified; no live records changed, no email sent, nothing published.
- [ ] Review the 7 uncounted 1836 wires ($552,500) one by one on Bank activity, and apply the statement holding 16 waiting deposits ($1.6M). Waits on Alyssa or an authorized reviewer; never automatic.

## Shared names across the money screens (plan approved Dec 24 2026)
- [x] One list of vendors, fund managers and assets per fund on Bank activity, Statement review, hand-entered lines, fund bills, General ledger and Reports. Fictional desktop and phone walkthroughs and focused checks passed; real fund screens unverified, nothing published.
- [ ] Proposed (not yet recorded) assets are offered in Bank activity only; a statement line can hold a recorded asset only. None exist today.
- [ ] Other separations listed in the plan (capital call balances, investor next step, capital call preview versus save, fund bills versus bank lines, filing state, Form D due dates, approvals inbox versus Slack). Waits on Alyssa choosing which to take next.
- [ ] AM Advisors and Harmonious paid line items in each fund's Harmonious fees area. Waits on Alyssa's choice of how paid items should appear.

## Capital calls and Distributions together
- [x] Move Capital calls into the shared fund Distributions section and rename it Capital calls & distributions; retain existing workflows and manager/staff scope.
- [x] Update approval/overview/email links and legacy capital-call addresses without moving bank account setup.
- [x] Exercise the shared section and existing detail opens as fictional staff/manager at desktop/phone sizes; focused navigation and read-only checks pass.
- Real fund screens remain unverified; no live records changed, no emails sent, nothing published.

## Statement review name recognition
- [x] Suggest What it is and Related to from the fund's shared saved names and exact-description statement history; review vendor, investor, asset and fee-label matches individually.
- [x] Retain saved assignments, confirmed categories, applied-line controls and existing receipt/apply safeguards; show competing matches rather than silently choosing.
- [x] 80 focused checks and fictional desktop/phone name-suggestion saves passed; preview build OK. Real fund screens remain unverified; no live records changed, no emails sent and nothing published.

## Wire-fee category and source bank
- [x] Recognize Wire Fee, wire-in fee and wire-out fee ahead of other categories, independent of money direction.
- [x] New statement reads and unassigned hand-entered wire-fee lines default to Wire transfer fee and that statement's recorded bank; do not infer an investor from fee descriptions.
- [x] Existing unposted statement lines offer an explicit source-bank correction that also sets the fee category; unknown banks require a selection and applied history stays unchanged.
- [x] 97 focused checks and fictional desktop/phone fee-category and source-bank saves passed. Real statement uploads and fund saves remain unverified; no live records changed and nothing published.
- [x] 1836: recorded all 67 reviewed investors' signed agreement amounts after Alyssa authorized the update, with exact-investor document references and 67 history events. Read-back total: $7,366,000. Craig remains $10,000 until his amendment is signed; Trent totals $20,000; Sine Pari is $40,000. KYLASOAN has no subscription agreement and remains without a signed amount. Commitments, receipts and signed copies unchanged; screen verification remains pending.
- [ ] 1836: link wires already on Bank activity to earlier recorded money, and decide each investor who received more than committed. Waits on Alyssa's decision per investor.

## 1836 amendments before the confirmation notice
- [x] Alyssa selected amount and document-detail amendments. Checked current records: no amount, date or party amendments exist for this fund.
- [x] Craig Phillips: created unsigned amount amendment 5c4b416b-5b1a-49e5-ba01-2534a8e81693 from $10,000 to $20,000, pinned to the reviewed March 30, 2024 agreement. Commitment, receipts and signed original unchanged; no email sent.
- [x] Trent Busch: Alyssa confirmed two $10,000 agreements count, totaling $20,000, not a replacement. No replacement or amount-reduction amendment was created.
- [x] Trent Busch: corrected the recorded commitment from $10,000 to $20,000 with commitment history and field-level change logs. Two signed agreements and two counted wires support $20,000; funding now shows funded, the outdated overfunding alert is resolved, and received remains $20,000. Signed originals unchanged.
- [x] Sine Pari Holdings: Alyssa confirmed the $40,000 agreement replaces the earlier $25,000 agreement, $40,000 total. Retain the earlier signed copy as history; no amounts changed and no unnecessary amendment created.
- [x] Stacy and Vincent duCellier: created unsigned date amendment 6cfa76f3-ab94-40bd-9507-724787f16592 covering both retained copies, using December 3, 2024 from the signed document. Originals and actual history unchanged; no email sent.
- [x] Dan Di Lella: created open updated-signature request 4bfcbb2e-ca20-4247-ac9a-c88c678c1fa1 using his saved details. It explains the $25,000 amount-line correction, retains his signed original and $25,000 amounts, and sent no email.
- [x] Stern, Staenberg, Cockerell, Rose and Buchanan: created five open, unsigned amount amendments to $325,000, $275,000, $175,000, $100,000 and $51,000, each pinned to the investor's signed agreement. After Alyssa approved, raised all five commitments to match, recorded five commitment updates and ten field changes, and resolved the five outdated over-received alerts. Received amounts and signed originals unchanged; funding now shows Funded; no email sent. Chris and Staenberg amendments now use their original funding dates, April 16, 2025 and May 29, 2025, as Alyssa instructed; Chris’s email cbuchy1971@gmail.com is now on his investor record; his amendment remains held for approval.
- [x] Those five commitments were raised to match their amendments after Alyssa approved; signing no longer has that commitment mismatch.
- [x] Buchanan and Staenberg amendments now use their original funding dates, April 16, 2025 and May 29, 2025, as Alyssa instructed.
- [ ] Bradley Hammer: $200,000 wire still counted on his record; moving it to the joint record needs an audited reassignment process.
- [x] Tananbaum: split the January 31, 2025 $70,000 wire across Jason $10,000, Jill $50,000 and Kyle $10,000, linked to existing receipts with no added money; removed Jill from Kyle’s record name (Jason already excluded her). Signed originals unchanged and no emails sent.
- [ ] Hold all amendment emails and the confirmation notice until Alyssa approves them. The 1836 amendment email log remains empty after both amendment saves.

## 1836 follow-ups (Dec 28)
- [ ] Resend the distribution notice to Rich Acquista, Carolyn Hylton and Jimmy Saade only: waits on the user pressing Send again (sign-in code required, which the agent never requests).
- [ ] Mezistrano Legacy Trust: both Joel Mezistrano and Dodi Nov get access: Dodi can sign up now; Joel waits on the user adding him on the investor record (same sign-in code limit).

## Investor email delivery (draft)
- [x] Event notices leave through the alternate sender first with the built-in sender as fallback; opt-outs honored and each event sent once. Rule tests pass.
- [x] Sign-in and verification emails use a From address on the sending domain.
- [ ] Not live until this draft is accepted and published; no real delivery to a filtered corporate mailbox has been observed yet.


## Fund managers enter distribution details (approved Dec 28)
- [x] Sale details open to exact-fund managers before approval, logged
- [x] Manager change to one investor's amount with reason; whoever entered it cannot final-approve
- [x] Manager replaces investor bank details through existing verification and waiting period
- [x] Bank details for investors with no account yet (schema change applied), carried to their account at sign-up
- [x] "Enter details" on each distribution sheet row (amount, bank details, link to investor record for contact and tax form)
- [x] Harmonious work item says when bank details were entered for the investor by someone else
- [x] Tests and fictional QA walk-through (desktop and phone)
- [ ] Waiting on Alyssa: Harmonious has no screen to verify and approve investor bank details (the checks exist, no buttons use them); offer to build
- [ ] Not verified: signed-in run as a real fund manager; publishing

## Distribution manager-review action
- [x] Show a notification-only action after recorded review; 54 focused tests and fictional desktop/phone click-through pass.
- Live email delivery and publishing remain unrequested.

## Fund managers run their fund without Harmonious (approved Dec 29)
- [x] Distribution: managers review, decide and review withholding, correct, cancel, resolve exceptions, record a payment as sent and open the history for their own fund; accounting (matching, posting, reversals, formal notice) stays with Harmonious.
- [x] Investor bank details: separate Confirm step on the investor record and the distribution entry window; managers release an unconfirmed-investor hold with a reason.
- [x] Investor checks: managers decide company or trust checks (single-fund investors only) and resolve blocking issues such as received-more-than-expected; screening and uploaded tax forms were already manager-capable and are now labeled that way.
- [x] What's left list on the fund's Investors screen, with bulk identity check links.
- [x] Tests for the new rules and a fictional desktop/phone manager walkthrough pass.
- [ ] Two recorded screen errors (invitation link Dec 28, investor capital page Dec 29): the record keeps no detail, so the cause is not identified; needs a reproduction or the person's description.
- [ ] Not published; no signed-in check as a real manager; no live 1836 record changed by this work.

## Expired investor invitation recovery
- [x] Add private hashed-reference history and atomic email recovery coordination without granting access.
- [x] Add automatic expired-email recovery and a truthful email-check prompt on both invitation entries.
- [x] Verify 127 invitation checks and fictional desktop/phone recovery, retries, both entries and unchanged active-link sign-in; no real email or investor edits.
- Publishing and real signed-in delivery verification remain pending. References replaced before recovery history existed may still require a fund-team resend.

## Fund manager insight and self service for onboarding (approved Dec 29)
- [x] Investor progress board on the fund's Investors screen with views, counts, search and one next action per investor.
- [x] "How to finish this" for every open item; reminder about one item (7 day quiet period, logged); Ask Harmonious about this (fund request tied to investor and item).
- [x] Per-fund alert settings (needs you, stalled, daily or weekly summary) and automatic investor reminders (3, 7 or 14 days, account holders only, stop after four); notices also appear under the bell.
- [x] Scheduled check hooked into the existing 5 minute job: a few funds per run, hourly per fund, first check per fund silent; flags items held by Harmonious more than 5 business days.
- [x] "Managing your investors" help page written; rule tests and fictional desktop/phone walkthrough pass.
- [ ] Help page needs approval in the Help center before fund managers can see it.
- [ ] Manager guide PDF not regenerated.
- [ ] Not exercised against real records: the live board reader, a real reminder email, a real request, and the scheduled check (none run until published).

## Full company check on company and fund investors (approved Dec 29)
- [x] Company check card under Verification & actions: registry record, told beside registry, officers and owners, documents, screening, questionnaire answers, warnings, listed people and check history.
- [x] Automatic lookup from details on file (one exact match is retrieved; otherwise a reviewer picks); queued once when a company's details are submitted and run by the existing scheduled job.
- [x] Full check by link to a contact already on the investment; one email, re-send at most once a day, expired links replaced; results land on the investor and move the check to review only.
- [x] Finished company checks are now read from the address that answers for them.
- [x] Harmonious-only list of earlier checks with no investor, attached one at a time by explicit choice.
- [x] Rule tests, access tests and fictional desktop/phone walkthrough pass.
- [ ] Not exercised against real records: a real lookup, a real full check link and email, a real provider notice, and the card on a real investor (none run until published).
- [ ] Per-fund company check setups exist with the provider but are not recorded on the funds; every fund uses the general setup until they are.
- [ ] The 6 earlier checks with full results are still unattached; Harmonious attaches each from the matching investor's record after publishing.

## Company checks, couples and trusts (Dec 29, 2026)
- [x] "Who is investing?" replaces the type list; "Other entity" no longer offered
- [x] Couples: both / one acts for both (consent by secure link) / one person only
- [x] Trusts: SSN or EIN, then registered or not; only registered trusts reach the registry
- [x] Company check: stricter matching, points to confirm, checklist with who each line waits on
- [x] "Investors whose type needs confirming" list on each fund's Investors screen; imports flag instead of defaulting
- [ ] Waits on Alyssa: go-ahead to work through the 1836 list as the first real use
- [ ] Waits on publish: none of this is live
- [x] After signing the consent, the other person is added as a view-only point of contact
- [x] Formation state is picked from a list when a manager or Harmonious enters a company
- [ ] Not built: the investor's own company details form still takes the formation state as typed text
