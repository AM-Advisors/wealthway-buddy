# Public website refresh (harmonious.co)

This covers only the public website. The signed-in platform, Operations, sign-in, approvals and anything touching money stay exactly as they are. Nothing is published until you ask.

## What the review found

I opened 18 public pages at computer and phone size and read their wording and search details.

Working well
- Every page has its own title, description and one main heading, and the brand colors and fonts are consistent.
- Old addresses (/spv, /cap-table) correctly forward to the current pages.
- Private pages (sign-in, investor links, funds) are kept out of search.

Needs attention
1. Phone layout: Fund Administration, Cap Tables and Platform slide sideways on a phone (content is wider than the screen).
2. Small text: most pages use very small print (11.5 to 12px) for labels and notes.
3. Home page top: the product picture is tiny, unreadable and shows an empty fund with "Nothing waiting on you".
4. Mixed buttons: the home page says "Start your fund" (account creation), other pages say "Schedule a Demo", and the closing band says "Create your account" beside a demo button.
5. Classroom: it sits in the top menu and footer but shows "Articles are being moved here". There are 9 draft articles and none published.
6. Menu and footer: the footer has four columns holding a single link each, wraps unevenly, and uses labels like "Overview" and "Guides / Classroom". The Platform menu holds only the overview and a policy page.
7. Overlapping pages: the SPV page and the SPV guide under Solutions cover the same ground with no clear link between them.
8. Thin pages: Solutions (about 250 words), Resources hub, and Contact (no explanation of what happens after you send the form).
9. No proof: no approved numbers, client quotes or company profiles appear anywhere.
10. Wording: stand-alone dashes in six places (for example "Start now — no sales call", "Thanks - we've got it"), one British spelling ("optimising"), and headings that switch between Every Word Capitalized and normal sentence style.
11. Search visibility
    - Seven main pages, including Home, have no picture for link previews in LinkedIn, Slack or text messages. The Cap Tables page points to a picture on the old onboarding address.
    - The search engine instructions file does not point to the page list, so search engines are not told where it is.
    - Home and About descriptions are too long and get cut off in results (184 and 229 characters).
    - Solutions, guides and policy pages lack the extra details search engines use for rich results.
    - Google Search Console is not connected to this site, so there is no data on searches, clicks or indexing.

## What I will change

### 1. One clear path on every page
- Main button everywhere: "Schedule a Demo". Second button: "Start your fund" for people ready to begin on their own. "Log in" stays in the top bar only.
- Rewrite the closing band on Home and About so the words match the buttons.

### 2. Simpler menu and footer
- Top menu: Platform, Solutions, Resources, Pricing, Company. Platform lists the overview, Security and the verification policy. Solutions lists Fund Administration, SPVs, Cap Tables and Fund of Funds.
- Footer: four tidy columns (Solutions, Resources, Company, Legal) with clear labels, no single-link columns.
- Classroom leaves the menu and footer until the first article is published, then returns automatically. The page itself stays reachable.

### 3. Home page
- Replace the tiny picture with a large, readable view of a fund in progress, using fictional sample data only.
- Tighten the page to: headline, what Harmonious does (three cards), what is included, the investor's four steps, cap tables, security, closing band.
- A proof strip stays hidden until you supply approved numbers or quotes.

### 4. Page-by-page content
- Fund Administration, SPVs, Cap Tables, Platform: fix phone layout, add a short "How it works" and a questions section, and link each to its guide.
- SPVs: the guide under Solutions becomes the "read the full guide" link from the SPV page, and each links to the other.
- Solutions: turn into a "who it is for" page (fund managers, founders, law firms, family offices) pointing to the right service.
- Contact: add "What happens next" (who replies, how soon) beside the form.
- Resources: clearer cards for the three guides.
- Pricing: wording clean-up only. No prices change.

### 5. Readability and wording
- Raise the smallest text to a comfortable size across the public pages.
- Remove stand-alone dashes, fix the British spelling, and use one heading style throughout.
- Check contrast and tap sizes on phone.

### 6. Search visibility
- Branded preview picture on every public page, served from www.harmonious.co.
- Point search engines to the page list, and add Pricing and the Solutions guides to it.
- Shorten the long descriptions.
- Add rich-result details to Solutions, guides, Security and questions sections.
- After it is live: connect Google Search Console so we can see real searches and clicks (this needs you to approve the connection).

## What I need from you (the work does not wait on these)
- Approved numbers or client quotes for the proof strip.
- Company social profile addresses (LinkedIn and others) to list.
- Whether to publish any of the 9 draft Classroom articles.

## What stays the same
- Prices, legal pages, disclosure wording and policy text.
- Competitor names on the Cap Tables page (they describe where a client moves from).
- Sign-in, the platform, Operations, permissions, approvals and all records.
- No publishing without a separate request from you.

## Technical details
- Navigation and footer: `src/lib/marketing/site-config.ts` (`MARKETING_NAV`, `headerNav`, hide a group whose only live page has no published content), `site-header.tsx`, `site-footer.tsx` (grid to four columns). Update `marketing.test.ts`.
- CTAs: route through `CtaLink` and `CTAS`; add a `start_fund` secondary entry instead of hard-coded links in `index.tsx` and `about.tsx`.
- Phone overflow: find the overflowing elements on `/fund-administration` (90px), `/cap-table-management` (99px) and `/platform` (8px) at 390px and fix with `min-w-0` and wrapping; verify `scrollWidth === clientWidth` on all 18 pages.
- Type scale: replace `text-xs` and `text-[11.5px]` body uses in public routes and `components/marketing/*` blocks with at least `text-sm`; keep semantic tokens only.
- SEO: default `image` in `marketingHead` to `${MARKETING_ORIGIN}/og-harmonious.jpg`; remove the onboard host override in `cap-table-management.tsx`; add `Sitemap: https://www.harmonious.co/sitemap.xml` to `public/robots.txt`; extend `PUBLIC_PAGES` with `/solutions/spv`, `/solutions/fund-of-funds`; add breadcrumb, FAQ and article structured data via existing helpers in `seo.ts`; trim descriptions to 160 characters or fewer.
- New hero image: generated product view with fictional data, stored as an asset with explicit width and height.
- Copy: dash and spelling fixes in `pricing.tsx`, `administration-tiers.tsx`, `contactus.tsx`, `index.tsx`, and page titles in `spvs.tsx` and `pricing.tsx`.
- Checks: marketing tests, a browser pass of every public page at 1280 and 390 wide, and the preview build.
