# Renew expired investor emails when opened

## Goal
When someone opens an investor invitation that has passed its 30-day expiry, send a fresh invitation to the recorded recipient and show a clear prompt to check their email. Do not admit them through the expired link.

## Current behavior
- Both `claimOnboardInvitation` and the invitation path in `startOnboarding` reject expired invitations before continuing.
- Authorized staff and managers can already renew expired personal invitations before sending, preserving acceptance and the connected account.
- Renewal replaces the token, so an earlier email needs a safe way to identify its invitation after replacement without granting access.

## Changes
1. Add an expired-invitation recovery path shared by the personal onboarding page and the older investment invitation entry.
2. Validate the opaque reference and exact invitation/fund before recovery. Send only to the recorded, authorized recipient, never an address supplied by the visitor. Preserve connected-account and verified-email checks for opening the new link.
3. Renew an eligible expired invitation for 30 days, preserving its acceptance, investment link and connected account. Never renew a revoked, disabled, declined or cancelled invitation, or restore removed investment access.
4. Use the existing invitation email engine and delivery logging. Recover through an explicit POST, not a GET or page loader, so simply fetching a URL does not send mail. Coordinate repeated/concurrent recovery requests so they reuse the current invitation rather than rotate it repeatedly or send duplicate emails.
5. Show “Check your email for an updated invitation link” after a successful send, with guidance to check spam. Do not display the new token, full email address or investor details on the expired-link screen. If sending fails, show a truthful retry message rather than claiming an email was sent.
6. Retain a restricted lookup for previously issued references, using token hashes, only where needed to recognize old emails after renewal. These references permit recovery only, never investment access. Invalid references show a neutral unavailable-link message.

## Safeguards
No changes to identity checks, signing, investment acceptance, distribution approvals or payment permissions. Recovery never creates another investor or changes the recipient/account binding. No real emails or production investor edits during verification. No publishing as part of this work.

## Technical details
Reuse `personalLinkRenewal` and `sendOnboardInvitationEmail` behind a server-owned recovery service, rather than exposing staff resend functions publicly. Recheck invitation state at the point of update and sending. Review existing email idempotency and token history storage before adding a minimal recovery record; add only the durable reference/delivery coordination needed for this request. Keep provider names out of user-visible copy.

## Verification
- Tests for expiry boundaries, unaccepted and connected invitations, disabled/revoked invitations, invalid and wrong-fund references, account mismatch and removed investments.
- Tests for repeated opens, simultaneous opens, older references after renewal and failed email delivery/retry.
- Fictional desktop and phone walkthroughs: open expired email, see the email-check prompt, open the updated invitation and continue with the exact verified account.
- Confirm ordinary active invitations still work and expired references never expose private details or grant access.
