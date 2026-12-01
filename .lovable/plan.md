# Blue Sky Filings section on fund Compliance

## What you'll see
A new **Blue Sky Filings** card on each fund's Compliance tab, for both Operations and fund managers. It has one row per state:

| State | Investors | Amount sold | Investor dates | Close date | Filing status |
|---|---|---|---|---|---|

- **State**: where the investor lives, taken from the investor's saved address. This is the same source Close already uses for Blue Sky fees.
- **Investors**: how many investors from that state are in the fund.
- **Amount sold**: total committed or funded amount for that state's investors.
- **Investor dates**: the earliest date an investor from that state came in. A dropdown lists each investor with their name, amount and date.
- **Close date**: the close each investor was part of. Investors who aren't closed yet say "Not closed yet".
- **Filing status**: filed (with date and confirmation), still needed, or not needed. This comes from the Blue Sky filings already recorded.

A total row sums up investors and amount. Investors with no saved state appear under "State missing" so nobody gets left out. Test and merged investors are excluded, the same way they are elsewhere.

## Rules
- The card only reads and shows existing records. It doesn't create filings, file anything or pay anything.
- Investors who joined after a state was filed are flagged "Joined after filing", since an amendment may be needed.

## Technical details
- New pure model `src/lib/blue-sky-summary.ts` groups investors by `stateCode()` from `blue-sky-fees.ts` and reads amounts with the commitment-first rule. It uses the date the investor came in (signed date, falling back to the start date) and the close from `fund_close_filings` and close requests. Filing status is joined from `fund_regulatory_filings` / `fund_close_filings` (`filing_type = 'blue_sky'`).
- New server function `getBlueSkySummary` in `close-filings.functions.ts` reuses the existing Compliance authorization for staff and exact-fund managers. No schema change.
- New card `BlueSkyFilingsCard` in `regulatory-tab.tsx`, placed under "Form D and Blue Sky status". It uses the fixed date formatter.
- Tests cover state grouping, totals, the missing-state bucket, test-investor exclusion and the joined-after-filing flag.
