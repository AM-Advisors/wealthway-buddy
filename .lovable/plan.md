# 1836 investors: signed, committed and received

## What I checked (read only, nothing changed)

All 68 live investors in 1836 HC1 MASTER, LLC (Series 1), against the signed agreements read yesterday, the amounts staff entered, and every bank statement line now on file (May 2024 to November 2026).

| | Amount |
|---|---|
| Committed (entered by Harmonious for every investor) | $7,366,000 |
| Received as recorded today | $7,866,000 |
| Received and proven by an applied bank statement line | $4,916,000 |
| On a statement that has not been applied yet | $630,000 |
| Recorded earlier with no bank line at all | $2,320,000 |

## What does not match your three rules

**Signed for.** No 1836 investor has a signed amount saved. The screen fills Signed for with the committed amount, so it is not coming from the fund documents. From the agreements themselves, two differ from committed:
- Craig Phillips: agreement $10,000, committed $20,000.
- Trent Busch: two agreements of $10,000 ($20,000), committed $10,000.
- KYLASOAN, LLC has no agreement and no amount (the pending transfer).

**Committed.** Every investor was entered by Harmonious, none through the platform, so committed is already the staff amount. Five have a blank or $0 first-entered amount (Di Lella, Kuppin, Mathew Anson, Bradfield, KYLASOAN); committed is filled for the first four.

**Received.** Received currently includes money recorded during migration whether or not a wire proves it.
- No bank line (13 investors, $2,075,000): BlackGreyGold $1,500,000, Barnbridge $250,000, Jimmy Saade $200,000, Andrew Renken $25,000, Khalid Almoosa $25,000, Augusto 1836 SPE, Branden Farley, Jason & Jill Tananbaum, Kyle & Jill Tananbaum, Nicholas Loring, Sarath Waldo, Tawnya Anderson ($10,000 each), Silvia Ramirez Ríos $5,000.
- Wire found on a statement not yet applied (8 investors, $630,000): Sandman $250,000, James Dennington $150,000, Jeff Chase $100,000, Asa Family $50,000, David Sand $25,000, ICONIK $25,000, Matthew White $20,000, Melita Charles $10,000. Statements: June, July and September 2024.
- Partly proven: Sally Hoedebecke $5,000 of $50,000; Drs. Audrey Echt and Bradley Hammer $50,000 of $200,000.
- Received is more than committed (7 investors, $525,000 over): Bradley Hammer $250,000 vs $50,000 (a $200,000 wire that looks like the joint record's money, so it may be counted on both), Clinton Cockerell $175,000 vs $100,000, Jon L. Stern Trust $325,000 vs $250,000, The Jon Staenberg Trust $275,000 vs $200,000, Douglas C Rose Trust $100,000 vs $50,000, Chris Buchanan $51,000 vs $26,000, Trent Busch $20,000 vs $10,000.
- A wire is larger than what is recorded: Jacob Plawner $62,500 on statements vs $25,000; Jill Tananbaum $70,000 vs $50,000 (covers the two joint Tananbaum records); Craig Phillips $20,000 vs $10,000.
- Wires are proven but still sit beside the migration record instead of being linked to it: Gregory Echt $500,000, Scott Ross $175,000.

The remaining investors agree across committed and received, and a bank line proves their money.

## What I will build

1. **Signed for comes only from fund documents.** It shows the amount in the copy signed on the platform, a signed amendment, or the amount recorded from the investor's signed agreement on file. It no longer borrows the committed amount; it says "Not recorded yet" until the agreement amount is entered. Staff get an "Agreement amount" field on the signed agreement, with the page it was read from.
2. **Received shows only what a wire proves.** Received = wires and statement lines counted to the investor. Money recorded earlier without a bank line appears next to it as "Recorded, not yet proven by bank", and is left out of the Received total. Same on the investor record, the main Investors list, the fund totals and the filters, plus a new filter "Not proven by bank".
3. **Committed says where it came from**: entered by the investor, entered by Harmonious, or from fund documents.
4. **A saved 1836 report** in Files with every investor line by line.

## 1836 corrections I will prepare, each waiting for your yes

- Save the agreement amount for each of the 66 investors with a signed agreement, as read from their documents.
- Apply the June, July and September 2024 statements so the eight waiting wires count.
- Link the Gregory Echt and Scott Ross wires to their earlier records.
- List the seven over-received investors, Hammer and the joint record, Plawner, Tananbaum and Phillips for your decision one by one. I will not move or remove any receipt on my own.

## What stays the same

- One receipt process; no double counting; only Harmonious or the fund's manager counts a wire.
- Signed agreements are never rewritten. Commitments are never raised to match a wire.
- Funding and closing rules keep using the recorded amount, so no investor's status changes from this display change.
- No emails sent, no money moved, nothing published.

## Technical details

- `investor-amounts.ts`: drop the committed fallback for signed; add `provenCents`, `unprovenCents`, `committedSource`. `investor-amounts.server.ts`: read `prior_subscriptions.commitment_cents` (latest version) for outside-signed agreements, and `bank_transaction_matched` events for proven money, in the existing fixed number of reads.
- Agreement amount entry reuses `prior-subscription.server.ts` (append-only versions), staff or exact-fund manager, server-checked.
- Update `InvestorAmountsCard`, investors list columns, totals, sort and filter; QA fixture and tests for each rule.
- Data corrections run only after approval, through existing actions (apply statement, link to earlier money, record prior subscription); no direct edits to received amounts.
