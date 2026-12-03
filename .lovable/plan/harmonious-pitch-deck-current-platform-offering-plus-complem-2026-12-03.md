# Harmonious pitch deck: current platform offering plus complementary services

## Goal
A new version of "harmonious_deck_v14_alyssa edits" (PowerPoint in the Harmonious Drive) that keeps its design and refreshes the content to match what the platform offers today, plus a section on add-on services we could offer.

## Steps
1. Download the v14 deck from Drive, pull out its text and render every slide as an image so its layout, fonts, colors and photos are reused, not redrawn.
2. List what the platform offers today, using the current service catalog, price list and service levels already in the app (Harmonized SPV, fund administration, Self Serve, White Glove, SaaS, Accounting and NAV reports, Bookkeeping, Close and compliance (Form D, Blue Sky, CIK), Tax and K-1s, Capital calls, Wealth services, Portfolio and Report Cards, white-label, Foundation Administration). Only items already live or already priced make it in. Anything unreleased gets marked "Coming soon".
3. Make the new deck from the v14 template:
   - Cover, problem, solution
   - Platform walkthrough: Answer, Provide, Sign, Fund for investors; manager workspace; Operations view
   - Service levels and what each includes
   - Core services with prices where pricing is approved for public use (Harmonized SPV inclusions, accounting report prices, card fee policy)
   - Trust and security (published content only, never certification status)
   - Complementary services (see below), marked as proposed
   - Why Harmonious, next steps / contact
4. Check it: validate the file, render every slide, fix overlaps or overflow, and check for leftover template text.
5. Save it as a new file in the same Drive folder, "harmonious_deck_v15", and a copy in your Files. v14 stays as it is.

## Complementary services to propose (marked as ideas, no prices)
- Annual audit coordination and auditor package prep
- Investor relations: quarterly LP letters and reporting packs
- Cap table and secondary transfer administration
- Fund formation and entity maintenance (registered agent, annual reports, franchise tax tracking)
- Treasury and banking setup support, with no money movement
- Regulatory calendar and Form ADV / exempt reporting adviser support (prep only)
- Bookkeeping for the management company
- Investor KYC/AML-as-a-service for funds outside the platform

## Rules
- No numbers, client names, logos or quotes that aren't in the app or the v14 deck. Anything missing gets a visible placeholder like [AUM — replace].
- No names of outside platforms. Harmonious branding only: navy, teal, Rubik and Poppins.
- No dashes standing alone in the copy, and American spelling.
- Nothing in the app changes.

## Technical details
- Read: Drive files/{id}?alt=media through the Harmonious Drive connection; markitdown and the thumbnail grid for analysis.
- Edit: the pptx skill's template-editing workflow (unpack, duplicate or reorder slides, edit XML, clean, pack), then validate_document --auto-repair and render through LibreOffice to images for QA.
- Upload: Drive multipart upload into the parent folder of the v14 file.
