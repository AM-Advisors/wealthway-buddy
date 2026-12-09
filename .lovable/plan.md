# Capital call notice: one page, investor email, fund manager copied

## What happens today
- The notice PDF uses the general document layout: large header, roomy spacing, two long paragraphs and two notes. With fees, commitment and wire rows it can spill onto a second page.
- Investors get **no email** when a call is opened to them. Only the fund manager gets an email, when a call is sent for review. Investors see the call only if they sign in.

## What changes

### 1. One-page notice
- Compact layout just for capital call notices: smaller header, tighter spacing, amounts and wire instructions side by side.
- Shorter wording: one sentence asking them to wire the total by the due date, plus one safety line ("Confirm wire instructions in the portal before sending. Harmonious never sends changed bank details by email.").
- If a very long fee list or purpose still doesn't fit, the text shrinks slightly so the notice stays on one page.
- The same notice is used for the investor download, staff Open, and the staff ZIP.

### 2. Email to each investor when the call is opened
- When someone clicks **Open to investors**, each included investor gets one email from Harmonious.
- It says: fund name, call number, their total due, the due date, and a **View capital call** button that opens the call in the portal, where they can download the notice and see the wire instructions.
- No wire instructions or account numbers in the email, to match the safety line above.
- Investors not taking part, or with nothing due, get no email.
- Each investor gets it once per call, even if the button is clicked twice.

### 3. Fund manager copied
- Every investor email copies the fund's managers, so they see exactly what each investor received.
- The person who opened the call isn't copied on their own action twice, and Harmonious staff are never copied.
- Copying a manager shows them only that investor's amount, which they can already see in the app.

## What stays the same
Approval rules, wire release, amounts and history are unchanged. No money moves. Investors without an email simply don't get one; the call still opens for them.

## Technical details
- `capital-call-letter-document.ts`: add a `compact` option to `PdfDocSpec` (or a dedicated renderer in `pdf-render.ts`) with smaller margins/sizes, two-column amounts + wire block, and a fit-to-page step that scales font size down until content fits one page.
- New template `src/lib/email-templates/capital-call-notice.tsx` (registered in `registry.ts`), Harmonious branding, no bank details.
- `publishCapitalCall` in `capital-calls.server.ts`: after the loop, for each participating line with an investor email, `sendTemplateEmail('capital-call-notice', email, { cc: managerEmails, idempotencyKey: 'capital-call-notice:<callId>:<lineId>' })`. Manager emails from `fund_managers` → profiles, excluding `@harmonious.co`. Email failures are logged and never undo the publish; a `capital_call_notified` event records counts.
- Test: participating/zero-due filtering and cc list (managers only, staff excluded).

## Optional ideas
- Attach the PDF notice to the email (would put wire details in email, against the current safety rule).
- A **Resend notice** button for staff on a published call.
