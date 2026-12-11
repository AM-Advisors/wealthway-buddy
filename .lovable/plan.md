# File every document the setup AI reader reads in its proper place

## What changes
After a document is read, each file shows one **File it** button that names where it goes. Today only agreements, PPMs, side letters, term sheets and questionnaires can be added, and they go to Documents. With this change every recognized type goes to the place staff already use for it:

| Document the AI recognized | Where it is filed |
| --- | --- |
| Operating Agreement, Subscription Agreement, PPM | Documents, in its own section, as a new version waiting for approval |
| Side letter, term sheet, investor questionnaire, other | Documents → Other, as a new version waiting for approval |
| Formation certificate | Setup → Formation, as the fund's formation upload |
| EIN letter | Setup → Tax, as the EIN letter (with the EIN the reader found, if none is recorded yet) |
| SS-4 | Setup → Tax, kept as the SS-4 copy on file |
| Wire instructions | Money → Accounts & wires, attached to the wire details waiting for verification |
| Form D, Form ID / EDGAR access, state notice filing | Compliance → Filings & records |

- **Approve all and file**: one button that saves checked details and files every read document in one step.
- When a document of that type is already on file, it is added as a newer version or extra file. Nothing earlier is replaced or deleted.
- The AI's guess at the document type can be changed before filing, using a small type picker.
- Files go in only after someone clicks, and the usual approvals and verification still apply at the destination. Managers file only to places they can already edit; staff-only places, such as wire details, stay staff-only.
- Each filed document shows **Filed in Documents**, **Filed in Compliance** and so on, with a link to open that place.

## Technical details
- `fund-doc-extract-model.ts`: replace `documentCategoryFor` with `filingTargetFor(kind)` returning `documents:<category>` | `formation` | `ein_letter` | `ss4` | `wire` | `compliance`, plus a label and destination tab/link.
- New server function `fileSetupDocumentFn` (`fund-setup-file.server.ts`): `assertFundAccess`, uploads once to the correct private bucket, then calls the existing engines (`createSetupDocument`/`uploadDocumentVersion`, `addFormationDocument`, `recordEin` with `letterPath` only when blank, SS-4 path on entity details, `attachWireDocument` on the latest unverified bank version, staff-only, `fund_compliance_links` file insert). Logs `ai_document_filed` to `fund_setup_events`.
- The reader keeps the File object after reading; uploads its bytes (base64, 25 MB cap), never stores the AI's extracted text.
- Tests: target mapping per kind, manager refused for wire, existing EIN letter not overwritten.
