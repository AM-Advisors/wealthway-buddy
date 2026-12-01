# Fill in the Official Form D when you click Prepare Form D

## What changes
Today, Prepare Form D gives a filled Darmen-style notice, while the 18-page Official Form D stays blank. After this change, Prepare Form D also produces the Official Form D with the fund's details written into it.

- In the Prepare Form D window, the "Blank official form" button becomes **"Official Form D (filled)"**. It downloads the official 18-page form with every answer the fund has on file filled in and the right boxes checked.
- The Darmen-style filled notice and the preparation worksheet stay as they are.
- The blank official form stays available from the Compliance tab for anyone who wants an empty copy.
- Anything missing is written as "Needs entry" in the right spot. Nothing is guessed, and nothing is filed or sent to the SEC.

## What gets filled
The same fund and close details the Darmen-style notice already uses: CIK, the issuer's name, entity type, where and when it was formed, address and phone, related people and their roles, industry group and fund type, exemption claimed, new notice or amendment, first sale date, minimum investment, offering and amount sold, investor count, sales and finder's fees, use of proceeds and the signer's name, title and date.

## Technical details
- The official PDF has no fillable fields (checked: 18 pages, 0 fields), so answers are written on top of the pages at fixed positions with pdf-lib.
- New `src/lib/form-d-official-fill.ts`: a coordinate map (page, x, y, font size; checkbox marks) for each Item 1–16 and the signature block, fed by the existing `FormDLayout` from `form-d-layout.ts`. One source of data for both the notice and the official form.
- `src/lib/filing-pdf.ts`: add `renderOfficialFormDPdf(form)` that loads the asset, overlays the values and returns bytes.
- `src/components/filing-form-dialog.tsx`: swap the blank link for a download that calls it.
- Related persons beyond the space on the page go on the Item 3 continuation page, and that box is checked.
- Tests: values land on the expected pages, missing values show "Needs entry", the checkboxes match the exemption and fund type. Visual check of the rendered pages against the blank form.
