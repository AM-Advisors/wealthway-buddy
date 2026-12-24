# Investor Assets and Fund Details

## Goal
Give investors a clear view of what each fund owns within **My Investments**, without opening the fund team's private asset workspace. Show asset name, type, investment date, the fund's approved asset mark and the investor's recorded allocated share as distinct figures. Add investor-facing fund details governed by the fund's sharing choices.

## Confirmed current behavior
- The current investment workspace has Overview, Money, Reports and Documents & tax after completion. Before completion, it shows Steps and Documents.
- Fund assets and effective valuation versions already exist as canonical records; asset documents use a separate private reader.
- Fund reporting policy has None, Summary and Detail portfolio visibility, plus selected columns. Its current save requires authorized Harmonious staff. The five saved policies inspected are set to None; missing policies must also remain private by default.
- The reporting portfolio projection does not currently include asset type or investment date.
- My Share reads released capital accounts and final tax records at investment/fund level. Those figures alone do not prove a recorded allocation to an individual asset.

## Investor experience
### Assets
- Add **Assets** to the completed investment workspace, preserving existing onboarding sections and old links.
- Use a readable list on desktop and stacked cards on phones. Show only fields permitted by the fund's sharing policy:
  - Asset name.
  - Asset type.
  - **Fund investment date**, so it cannot be confused with the investor's subscription date.
  - **Fund asset value**, with valuation date and currency.
  - **Your allocated value**, with its own recorded allocation date and currency.
- Keep the two values separate. Explain that the fund owns the asset and the investor owns an interest in the fund, not necessarily direct ownership of each asset.
- Show **Not available** for an absent mark or asset-specific allocation, never zero or an estimated ownership-percentage calculation. Preserve genuine recorded zero values.
- Include a small approved-mark history when shared, with effective dates. Mark valuations older than 120 days as stale.
- Support sorting by name, type and fund investment date, plus a simple name search.
- Distinguish no holdings, holdings not shared, no released marks and a failed read. Failed reads offer Try again.

### Fund details
- Add **Fund details** inside the same completed investment workspace.
- Offer an explicit allowlist: display/legal name, investor-facing strategy or description, structure, recorded launch/close dates and designated investor contact information where available and approved for display.
- Do not expose raw setup data, staff directories, internal notes, investor rosters, bank instructions, tax IDs, draft terms or fee/carry details through this view.
- Keep existing shared documents in Documents & tax; do not add links to private asset agreements or valuation evidence.

## Fund-level sharing
- Reuse None, Summary and Detail as the controlling policy, extending the selectable fields for asset type, investment date and investor-specific allocated value.
- Add a separate fund-details sharing switch, private by default. Missing policies must not be created or enabled by an investor page read.
- Place the controls in the existing fund workspace Reports area, with plain descriptions, a preview and explicit Save sharing choices.
- Retain existing policy-edit authorization: authorized Harmonious staff save; managers can inspect the investor preview through their existing fund access, without new policy-edit powers.
- None hides holdings and values. Summary permits basic holdings and permitted fund marks; Detail can additionally permit the investor's own recorded asset allocation. Each permitted field is still checked independently.
- A preview must reflect the same filtered response as the investor, not the private asset page.
- Changes apply to live investor views after saving. They do not rewrite already published report packages or signed history. No fund is enabled automatically during implementation.

## Data and privacy safeguards
- Validate the signed-in person's exact investment and fund entitlement on every read. Never trust a supplied fund ID alone, and do not treat a manager role as investor ownership.
- Read the canonical portfolio_assets and released valuation versions. Keep asset names separate from issuer labels and select each mark as of its recorded effective date.
- Before adding investor-specific asset values, verify whether a canonical released record actually links the asset, investment/position, class and allocation period. If no such record exists, display Not available; do not introduce an allocation engine in this work.
- Never use draft, rejected, review-only or synthetic/internal-only marks. Use the existing release classifications and preserve historical superseded marks only when they were previously effective and eligible for sharing.
- Filter fields on the server before returning data. Never send hidden values, another investor's allocation, private files, raw notes or internal identifiers to the browser.
- Keep live asset marks distinct from published fund NAV and the investor's released capital-account balance. Do not silently mix periods, currencies or class allocations.
- Reuse canonical fund assets everywhere; no copied investor holdings table and no change to bookkeeping, NAV calculations, approvals, funding or money movement.

## Technical implementation
1. Add a pure investor holdings projection and tests for visibility, mark selection, missing values, allocation eligibility and date/currency separation.
2. Add an authenticated investor reader scoped by onboarding ID, with exact-investment authorization and read-only policy lookup. Audit the existing reporting projection for any path that could override a fund's sharing ceiling, and enforce that ceiling without changing fixed historical reports.
3. Extend fund policy field validation and, only as needed, add a private-by-default fund-details visibility setting with existing policy-save authority. No existing sharing values are changed.
4. Add investor Assets and Fund details sections to investment-workspace and the canonical investment route, with compatible URL tab state and the existing loading/error patterns.
5. Add staff sharing controls and a filtered manager/staff investor preview in the fund Reports area.
6. Extend the isolated fictional QA fixtures for shared, hidden, missing-value, stale-value and multi-class cases.

## Validation and release
- Tests: unrelated fund denied; another investor's allocation never returned; None reveals no holdings; Summary cannot expose detail-only allocations; disabled fields absent from responses; missing policy stays private and read-only; genuine zero versus missing values; unreleased/synthetic marks omitted; fund details allowlist; revocation reflected on a fresh read; duplicate classes do not double-count.
- Fictional desktop and phone checks: opening Assets and Fund details, search and sorting, two clearly labeled values, history, sharing preview, empty/error states, existing onboarding and document navigation.
- No live record writes, emails, automatic sharing activation, auth changes or publishing.
- Release status remains **Sandbox validated; production verification pending** after successful fictional checks. Actual signed-in investor visibility remains a separate read-only verification step.
