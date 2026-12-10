# Shares sold and price per share on distributions

## What changes
- **New distribution form (cash):** two optional boxes under "Cash to distribute": **Shares sold** and **Price per share**. Below them, the form shows the sale total (shares × price) as a reference only. It never changes the cash to distribute, which stays what you enter after fees.
- **Existing drafts:** the staff fee box on an open distribution also lets you add or correct the shares sold and price per share before approval. That covers the Rumpl Sale draft already saved.
- **Distribution screen:** the summary line reads, for example, "Sale of 168,845 shares at $0.42 per share ($70,914.90)".
- **Distribution sheet PDF:** a "Sale details" row under the summary boxes shows the shares sold, the price per share and the sale total. The Excel download gets the same three values.
- Price per share accepts up to 4 decimal places, because sale prices are often fractions of a cent.

## Rumpl example
The fund held 168,845 Series A shares, and the Rumpl wire was $70,914.90. That works out to exactly **$0.42 per share**. You enter these values yourself, and nothing is filled in automatically.

## Technical details
- Migration: add nullable `sale_share_count bigint` and `sale_price_per_share numeric(18,4)` to `distribution_batches`. These are separate from the in-kind `share_count`/`share_price_cents` so cash sales never look like a share distribution.
- `setupDistributionFn` / `setupDistribution` and `updateDistributionFeeFn` (renamed in the UI to "Fee and sale details") accept both fields. They are validated as positive and refused after approval.
- `distributionSheet` returns both fields. `fund-distributions.tsx`, `distribution-sheet-pdf.ts` and the Excel export render them.
- Small model helper `saleTotalCents(shares, price)` with a test (168,845 × 0.42 = $70,914.90).
