# Read fund documents into Setup (upload or Google link)

## What you'll get
A **Read documents with AI** box at the top of the fund's Setup tab. You can:
- Drop in files (PDF or images), or
- Paste a Google link (a single file, a Google Doc, or a whole folder).

The AI reads every document and shows a review list: each detail it found, where it came from (file and page), the value already in Setup, and **Approve / Update / Deny**. Nothing saves until you approve it.

Approved details go to the right places:
- **Fund details** (name, entity, state, fiscal year, offering terms, minimum, fees, carry, classes, signatory) go into the matching Setup fields. Fees and carry land as drafts for the normal approval.
- **Fund documents** (operating agreement, PPM, subscription agreement, side letters) are filed under Documents as new versions of the right type.
- **Questionnaires and documents with investor questions** produce draft investor questions and answer choices, shown in the existing questions review, published only after approval.

Bank account numbers and tax ID numbers are never read or filled in; bank and EIN stay reference only. Nothing is sent to investors.

## Steps
1. Mount the existing AI reader on the Setup tab (it exists today but isn't shown there).
2. Add a "Paste a Google link" field: files and Google Docs are fetched from the connected Google Drive (Docs exported as PDF), folders list their readable files (up to the current file limit) and run through the same reader.
3. Recognize questionnaires and question-bearing agreements: after reading, offer "Draft investor questions from these," reusing the existing question drafting and review.
4. Show a clear summary at the end: "12 details approved, 3 documents filed, 8 questions drafted for review."

## Technical details
- UI: `FundSetupAiReader` mounted in the fund Setup tab; new link input alongside the file drop.
- Server: new `readFundSetupFromDriveLink` server function reusing `driveIdFromLink`, the Google Drive gateway helpers from `fund-drive-intake.server.ts`, then `readFundDocumentInMemory`. Same staff / exact-fund Self Serve manager authorization as the current reader; links the user's account can't open return a plain "We couldn't open that link" message.
- Filing: approved document rows call existing `createSetupDocumentFn` / `uploadDocumentVersionFn` with `documentCategoryFor` kind.
- Questions: questionnaire readings pass their new version ids to `generateDocumentQuestions`; results enter the existing draft-and-review path (no auto-publish).
- Field saves keep `applyFundSetupSuggestion` with its stale-value guard.
- Tests: link parsing (file / Doc / folder / invalid), folder file cap, bank and tax numbers excluded, questions stay drafts.

## Questions
- Requires the Google Drive connection to be able to see the linked files; a "shared with anyone with the link" file outside that Drive may not open.
