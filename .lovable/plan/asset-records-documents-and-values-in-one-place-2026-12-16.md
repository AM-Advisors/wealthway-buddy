# Asset records: documents and values in one place

## What you have today

- Each fund has an **Investments** list (the asset register) showing name, company, type, cost and latest approved value.
- Only Harmonious can add an asset, and an asset cannot be edited from that screen.
- A document can only be attached to a single value entry, under one of ten narrow labels (purchase agreement, appraisal, cap table and so on). There is nowhere to keep a pitch deck, a tax document or a share certificate against the asset itself.
- The Valuations screen lists supporting documents by title only; there is no upload button there.
- Ten assets are recorded across six funds, with one supporting document in total.

## What changes

### 1. Every asset gets its own page

Clicking an asset in the fund's Investments list opens a page with four parts:

```text
Asset name · Company · Type · Status
---------------------------------------------------------
Summary     cost, quantity, ownership, latest approved value, value date
Documents   grouped by type, with a checklist of what is on file
Values      every value entry with method, date, status and its documents
History     who added, replaced or opened what, and when
```

### 2. Documents on the asset

One **Add document** button. You choose the type, an optional date or period, and upload the file. Several files can be added at once. Types offered:

| Group | Document types |
| --- | --- |
| Purchase and ownership | Purchase agreement, Ownership confirmation, Share or membership certificate, Cap table |
| Offering and diligence | Pitch deck, PPM / offering memorandum, Due diligence, Board materials |
| Financial and tax | Financial statements, Tax documents (K-1, 1099, returns) |
| Updates and performance | Investor updates, Historical performance reports |
| Valuation | Valuation report, Third-party appraisal, Financing document, Market price evidence, Brokerage statement |
| Other | Other, with a required description |

- Each document shows its type, title, period, who added it and when, with **Open** and **Replace**.
- Replacing keeps the earlier version in History; nothing is deleted. A wrongly filed document can be withdrawn with a reason and stays in History.
- A simple checklist at the top shows which types are on file and which are missing. It is a guide only and blocks nothing.
- The fund's Investments list gains a **Documents** count per asset.

### 3. Values connected to those documents

- **Add a value** from the asset page uses the existing review steps: Harmonious values take effect at once, a manager's value waits for a Harmonious reviewer.
- When adding a value you pick supporting documents from those already on the asset, or upload a new one. One valuation report can support more than one value entry without uploading it twice.
- The Valuations screen gets working **Open** links on each supporting document and a link back to the asset.
- A value's required-evidence check counts documents linked to that value, as it does today.

### 4. Who can do what

- **Harmonious staff**: add and edit assets, add, replace and withdraw documents, add values.
- **Fund managers** of that exact fund: add and edit their fund's assets before a value has been approved, add and replace documents, propose values. This follows the rule that managers own their fund's work.
- **Auditors** with the document permission: open documents, read-only.
- **Investors**: see none of these files. Sharing a valuation report or investor update with investors stays on the existing **Send to investors** step, with its own approval.

### What does not change

- Approved values, their history and the books entries tied to them.
- Who may approve a value, and the rule that a manager's value needs a Harmonious reviewer.
- Nothing posts to the books, moves money or files anything.
- Files stay in private storage, opened only through short-lived links after a permission check, with each open recorded.

## Technical details

- Schema, additive only:
  - Extend `valuation_evidence_kind` with `pitch_deck`, `financial_statement`, `tax_document`, `due_diligence`, `investor_update`, `ownership_confirmation`, `certificate`, `ppm`, `valuation_report`, `performance_report`. Existing values stay.
  - New service-only table `portfolio_asset_documents` (asset_id, offering_id, kind, title, document_date, period_label, storage_path, content_hash, file_name, version, supersedes_id, withdrawn_at/by/reason, uploaded_by) with an immutability trigger allowing only supersede and withdraw; RLS on, no session policies.
  - `valuation_evidence.asset_document_id` nullable link, so an asset document can back several valuations while existing rows keep working.
  - New event actions on `valuation_events` for document added, replaced, withdrawn, opened.
- Storage: reuse the private `valuation-evidence` bucket, path `assets/<offering>/<asset>/<uuid>`; upload through a server function that authorizes against the asset's real fund, checks file type and size, and hashes the content.
- Code: `asset-documents.ts` (pure: types, groups, checklist, tests), `asset-documents.server.ts`, `asset-documents.functions.ts` using `requireSupabaseAuth` from `src/lib/require-auth.ts`; extend `valuation.server.ts` (`upsertPortfolioAsset` manager path, evidence from an asset document) and `valuation-model.ts` labels.
- Screens: new route `manager.fund.$fundId.assets.$assetId.tsx`, `asset-detail.tsx`, `asset-documents-card.tsx`; update `fund-assets.tsx` and `valuation-board.tsx`.
- Auditor reads go through `fund-team-read.server.ts`; sealed-archive filtering applied to the version listing.
- Tests: document type and checklist model, replace/withdraw rules, manager edit cut-off after an approved value, authorization per role.

## Optional ideas

- Read an uploaded document with AI to suggest its type, date and key figures for a person to confirm.
- Reminders when a valuation report or financial statement is older than a set age.
- The same document shelf for personal assets on the Wealth page.
