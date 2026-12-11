# Make every Allegis document readable

## What happened today (Allegis Attotude 2026)
- Every document that reached the AI was read: all 50 AI reads today succeeded and no reading errors were recorded.
- So the documents that "couldn't be read" were turned away on the screen before being sent. The only two reasons the reader does that are: the file is not a PDF or photo (for example a Word .docx, Excel or email file), or the file is over 10 MB. Those refusals are not recorded anywhere, so I can't see which files they were.
- Separate problem found: the minimum investment was approved as **$100,000,000** (it was $50,000). That looks like a misread and should be corrected.

## Fixes
1. **Word documents**: accept .docx (and Google Docs links already export to PDF). The text is read straight from the Word file and sent to the AI with page-free source labels.
2. **Large files**: raise the limit from 10 MB to 25 MB. Larger scanned PDFs are sent in parts and the results combined, so page numbers stay right.
3. **Clear reasons**: each file that can't be read shows its exact reason and what to do, and the refusal is recorded (file name, size, type, reason, no contents) so it can be checked later.
4. **Retry**: a "Try again" button on each failed file, without re-reading the ones that worked.
5. **Sanity check on money amounts**: a minimum, target or maximum that is far outside the fund's other figures (for example a minimum above the maximum offering) is flagged "Check this amount" and can't be approved in bulk.
6. **Allegis correction**: show the $100,000,000 minimum on the Allegis Setup for staff to correct to the right amount (I won't change it myself without you confirming the right figure).

## Unchanged
- Nothing saves without approval; files are read, not stored.

## Technical details
- `fund-setup-ai-reader.tsx`: `typeFor` adds `application/vnd.openxmlformats-officedocument.wordprocessingml.document`; docx text extracted client-side (`mammoth` browser build) and sent as `text/plain`; server `readFundDocumentInMemory` accepts a text input part.
- `DOC_READ_MAX_BYTES` for setup reader to 25 MB; PDFs over 10 MB split with `pdf-lib` into page ranges, page offsets added back before `mergeFundReadings`.
- New `fund_setup_events` event `ai_document_unreadable` via a small server function (name, size, type, reason).
- `fund-doc-extract-model.ts`: `amountSanityFlags(rows, current)`; flagged rows excluded from "Load checked".
- Tests: docx accepted, oversized PDF split offsets, minimum above maximum flagged.
