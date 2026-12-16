# Website demo requests to Sales Slack

## Outcome
Send an alert to **#team-sales** whenever a new website demo request is successfully saved. Keep the request in **Client and revenue workflow → Incoming inquiries** for review and assignment.

## Confirmed current state
- The website form currently saves requests in `marketing_leads` and does not send Slack alerts.
- The project already has a linked, accessible Slack bot connection.
- Slack has an active public channel named `team-sales`. The connected bot is not currently a member.
- Incoming inquiry details are restricted to authorized Sales leadership until qualification and assignment.

## Changes
1. Use the existing Slack connection, joining #team-sales when required. No new Slack app, incoming-event handler or Slack-based approvals.
2. After the request is saved, post **New website demo request**, the requested service, and a link to the existing inquiries page. Keep names, email addresses and free-text messages in the authorized platform view rather than exposing them to the whole channel. Disable link previews and escape submitted text.
3. Keep a durable delivery record keyed to the saved request, with sent/failed status and Slack message reference. Prevent duplicate alerts for the same saved request. A Slack failure must never discard the request or tell the visitor that a successfully saved request failed.
4. Provide an authorized retry for failed notifications using the saved request and delivery record. Do not resend successful notifications or send historical requests automatically.
5. Preserve current Sales qualification, assignment and access rules. Do not automatically assign an owner, book meetings, send requester emails or add a response-time promise.

## Technical details
- Keep notification logic server-only and separate from the public submission handler.
- Use the linked Slack connection's verified secret names and the existing connector gateway pattern. Check both HTTP errors and Slack `ok: false` responses.
- Add only the delivery persistence required for deduplication and retries; keep notification contents free of contact details.
- Await the send or use a verified runtime background mechanism, never a floating promise.
- Block all real Slack sends during automated tests.

## Verification
- Test: saved request produces one notification; failed save produces none; retries cannot resend a successful alert; Slack failure retains the request; sensitive fields and free-text are absent from the message.
- Test the request flow in the isolated fictional QA environment, without creating production leads.
- With approval for a clearly labeled Slack test, confirm delivery to #team-sales and the link to the authorized inquiries page.
- Check the build after the final changes. Live website delivery remains pending publication; do not publish automatically.
