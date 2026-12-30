# Onboarding items and distributions guide PDF

Content lives in src/lib/onboarding-distribution-guide-content.ts; pictures are the assets in src/assets/guide/onboarding-distribution (download them to /tmp/odg/shots/<key>.jpg first). From the project root run `bun scripts/onboarding-distribution-guide/export.ts`, then `python3 scripts/add-investor-guide/make_pdf.py /tmp/odg/content.json` (needs the brand fonts and logo PNGs in /tmp/ddq) and copy the PDF into public/downloads.
