# Read spreadsheets, slides and more in the setup AI reader

## What changes
The **Read fund documents with AI** box accepts these, by upload or Google link, on top of PDF, Word, JPG and PNG:
- Excel (.xlsx, .xls), CSV and Google Sheets
- PowerPoint (.pptx) and Google Slides
- Plain text and rich text (.txt, .rtf), OpenDocument files (.ods, .odp, .odt)

Each file is turned into text before the AI reads it. Every sheet is labeled by name and every slide by number, so each detail shows which sheet and cell or which slide it came from.

Same rules as now: nothing saves until a person approves, the 25 MB and 30-file limits stay, refused files show their reason with **Try again**, and files are read, not stored.

## Technical details
- `drive-picker-model.ts`: add MIME types and extensions; Drive link exports Google Sheets as xlsx and Google Slides as pptx.
- Reader `partsFor()`: spreadsheets via the installed `xlsx` package (one text part per sheet, rows with cell references, very large sheets split into parts); pptx/odp via `jszip` reading slide XML text and speaker notes; txt/csv/rtf as text. Old binary .ppt and .doc are not supported and show "Save as .pptx/.docx and try again."
- Server already accepts text parts; prompt notes sheet and slide labels so sources cite them.
- Bank and tax number handling unchanged.
- Tests: sheet and slide text extraction and file-type acceptance.
