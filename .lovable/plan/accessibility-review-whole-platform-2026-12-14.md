# Accessibility review: whole platform

Goal: check the public website, investor, client and Operations screens against WCAG 2.1 AA, the standard used for ADA website accessibility, and fix what fails.

## Steps
1. **Automated scan** of every page group: public site (harmonious.co, /data-security), investor onboarding and signing, client fund pages, Operations. Signed-in screens are checked in the fictional QA sandbox, so no real records are touched.
2. **Hands-on checks** on key flows: keyboard only (tab order, visible focus, no traps), screen-reader names, zoom to 200%, phone width.
3. **Fix in order of impact**:
   - Buttons and icons with no name, form fields without labels, missing error messages
   - Low-contrast text (light gray, teal text on white) moved to brand-safe darker shades
   - Images without descriptions, headings out of order, one main area per page
   - Custom pop-ups and menus replaced with the standard accessible versions
   - Larger tap targets on mobile
4. **Report**: what was fixed, what remains (for example, signed PDFs and third-party pages we can't change), and an optional public accessibility statement.

## Not changed
Logic, approvals, money, identity checks and signed documents. Brand colors stay; only text shades that fail contrast are adjusted.

## Technical details
- axe-core via Playwright over the route list, signed-in pages through /qa-sandbox
- Fixes follow shadcn/Radix primitives, aria-label on icon-only buttons, token-based colors
- A small automated accessibility check is kept in e2e/ for the main flows

## Optional ideas
- Accessibility statement page linked from the footer
- Yearly re-audit reminder
