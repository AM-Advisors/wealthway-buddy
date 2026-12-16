# Emailed demo: short video plus clickable demo

One demo for both prospects and fund managers. The email carries a short video for a quick look and a link to a clickable demo fund for those who want more.

## What people get

1. **Demo page** at harmonious.co/demo (public, no sign-in)
   - The short video at the top.
   - A "Try the demo fund" button that opens a fictional fund they can click through.
   - One closing button: "Schedule a demo" for prospects, "Sign in" for existing managers.
2. **Clickable demo fund**
   - A fictional fund with fictional investors, documents and money, clearly labeled "Demo, fictional data".
   - Follows the same stops as the guided tour managers already have: Home, setup progress, Settings, Investors, adding an investor, Documents, Approvals, Money, Requests.
   - Each stop has a short explanation and Back / Next, plus free clicking within the page.
   - Buttons that would save, send, sign or move money show "This is a demo" and do nothing.
   - Works on a phone.
3. **Short video** (about 90 seconds)
   - Animated walkthrough of the same stops using the fictional fund, Harmonious brand colors and fonts, voiceover and captions.
   - No real client, investor or fund names, and no outside platform names.
4. **A way to send it**
   - Operations: a "Send demo" action for Sales that picks a contact (or types a name and email) and sends the demo email through the existing Sales email path, so it is recorded on the contact like other outreach.
   - A "Copy demo link" button for pasting into any email.
   - Fund manager welcome emails gain one line, "See how it works", linking to the demo page.

## What does not change

- No real records, emails to investors, signatures or money are touched by the demo; it never reads the live database.
- Who may send Sales email, approval rules and unsubscribe handling stay as they are.
- The signed-in guided tour stays; it and the demo share one list of stops so they never drift apart.
- Prices are not shown in the demo.

## Build order

1. Demo fund screens with fictional data and the stop-by-stop guide.
2. Public demo page, added to the website sitemap, with a share image.
3. Video, made from the finished demo screens, placed on the demo page.
4. Demo email, "Send demo" and "Copy demo link" in Sales, and the line in manager welcome emails.
5. Checks at desktop and phone width; one test email to a Harmonious address before anyone else receives it.

## Technical details

- New public route `src/routes/demo.tsx` (landing) and `src/routes/demo.fund.tsx` (walkthrough); `noindex` on the walkthrough, landing indexed.
- Fictional data in a new `src/lib/demo/` module reusing `src/lib/qa-sandbox/fictional-data.ts` names. The demo renders presentational screens from static data and makes no server-function calls, so it does not depend on the QA sandbox fetch interception, which is unreliable outside development.
- Stops come from `src/lib/manager-tour.ts`; extract the shared step list so the tour and demo use one source, with a test that both cover the same stops.
- Video: code-rendered motion graphics exported to MP4 with generated voiceover, stored as a project CDN asset with a poster image; embedded with captions track.
- Email: new template `platform-demo` in `src/lib/email-templates/`; prospect sends go through the existing Sales outreach sender (rep's connected mailbox, else the existing bulk-email provider) with its unsubscribe link and contact activity entry, not through app emails, because a demo sent to a prospect is promotional. Manager welcome emails only gain a link.
- "Send demo" server function re-checks the Sales role, validates the address, and records one activity per send; no bulk send.
- Link opens are counted with the existing email event tracking; no new tables expected.

## Optional ideas

- A second, investor-facing demo showing the investor steps.
- A tracked personal link per prospect so Sales sees who opened the demo fund.
