# Add an asset from its agreement, and connect the asset everywhere in the fund

## What I found

- The **Manage assets and values** form on the Assets tab is typed by hand. There is no place to add the agreement there. Documents can only be added afterwards, on the asset's own **Documents and history** page.
- The document reader on the asset page already reads an agreement and cites pages, but it never fills in the asset.
- 1836 HC1 MASTER (Series 1) has three assets (Pop Recovery Systems SPV, VANNADIUM INC, Recuro Health, Inc) and none has a document on file.
- A fund's asset can currently live in four places that do not know about each other:
  - the Assets tab (the main record, used by values, NAV, reports and forecasts)
  - planned assets entered in fund Details
  - proposed assets entered on a Close Request, each with its own purchase agreement
  - Bank activity and Statement review, where the asset on a line is saved as typed text, not as the asset itself

## What you will be able to do

### 1. Add the agreement, fill the form, save both

On the Assets tab the form becomes **Add an asset**, with one clear first step:

```text
[ Add the agreement ]   or   Enter details myself

  Purchase agreement.pdf · read · 6 details found

  Asset name        [ Recuro Health, Inc Series B ]   p. 1
  Company / issuer  [ Recuro Health, Inc          ]   p. 1
  Type              [ Private preferred           ]   p. 2
  Instrument        [ Series B Preferred Stock    ]   p. 2
  Purchase date     [ 2024-06-07                  ]   p. 14
  Cost              [ $300,000                    ]   p. 3
  Units / shares    [                             ]   Not found, please enter
  Ownership %       [                             ]   Not found, optional

  [ Save asset and agreement ]
```

- Drop in one or more files (purchase agreement, subscription documents, certificate). Each is read once.
- Every filled answer shows the page it came from. Anything the agreement does not state stays blank and is marked **Not found**. Nothing is guessed.
- You can change any answer before saving. Asset name, issuer, type and cost stay required.
- **Save asset and agreement** saves the asset and files the agreement under that asset as its purchase agreement in one step. If the file cannot be saved, the asset is not saved either, so there are no half-finished records.
- If the agreement names an asset the fund already has, you are offered **Add to existing asset** instead of creating a second copy.
- The same **Add the agreement** button appears on an existing asset's page: it files the document and shows any details that differ from what is recorded, for you to accept one by one. Nothing is overwritten on its own.
- Tax IDs and bank numbers in the agreement are never shown or stored in the form. The original file stays the authority.

### 2. One asset, shown the same everywhere

- **Assets tab**: one refined list replaces the two separate cards. Each row shows name, issuer, type, purchase date, cost, latest value, documents on file (for example "Agreement on file" or "No agreement yet") and money paid from the bank. **Record value** and **Open** sit on the row.
- **Bank activity and Statement review**: the asset picker lists the fund's real assets. Choosing one connects the line to that asset, so the asset page shows the bank lines that paid for it and their total next to its cost. Existing typed names that exactly match one asset of the fund are connected; names that do not match stay as they are and are listed for you to choose.
- **Fund Details planned assets and Close Request proposed assets**: each shows **Add to fund assets**, which opens the same form already filled with what was entered there and carries its purchase agreement across. Once added, both places show "In fund assets" with a link, instead of a second copy.
- **Fund Documents**: asset agreements appear in a clearly labeled "Asset documents" group that links to the asset. The file is stored once.
- **Values, NAV, reports, forecasts and Portfolio** keep reading the main asset record, so they pick up the asset as soon as it is saved.

## What stays the same

- Fund team and Harmonious only. Auditors with document permission can view, never add or change. Investors never see these files.
- Documents are never deleted. Replacing keeps the earlier version.
- Reading an agreement never records a value, posts to the books, or moves money. Manager values still wait for approval.
- Bank line counting toward investor funding is untouched.

## Technical details

- New pure model `src/lib/asset-intake.ts` (+ tests): whitelist of fillable fields, per-field source, required-field check, duplicate detection by normalized name and issuer within the fund, difference list for existing assets.
- New `src/lib/asset-intake.server.ts` and `.functions.ts`: `readAssetAgreement` (reuses the existing asset document text extraction and `@lovable.dev/ai-gateway` with a strict schema; document treated as untrusted evidence; sensitive-number scrubbing reused), `saveAssetWithAgreement` (same write authorization as `addAsset` and `uploadAssetDocument`; file validation reused; asset and document saved together, rolled back on failure).
- `src/components/asset-intake.tsx` used by `asset-manager.tsx` and `asset-detail.tsx`; Assets tab list merged in `fund-workspace.tsx`.
- Bank activity: asset picker options come from `portfolio_assets` with ids; `tagTransaction` and suggestion approval save `portfolio_asset_id` (column already exists) alongside the label. Asset page gains a read-only "Bank activity" section.
- One migration: nullable `portfolio_asset_id` on `fund_target_assets` and `fund_proposed_assets` with a same-fund check, so the planned and proposed entries point at the main asset. No existing rows are changed by the migration.
- One-time, logged link of existing bank line labels to assets only when the label exactly matches a single asset in the same fund. Run after you approve it, reported before and after.
- Fictional QA fixture and walkthrough (desktop and phone) for adding from an agreement, the missing-detail case, the duplicate case, and the connected bank line.

## Optional ideas

- Read a capitalization or ownership confirmation to fill ownership % later.
- A fund-wide "Assets missing an agreement" reminder in To-dos.
