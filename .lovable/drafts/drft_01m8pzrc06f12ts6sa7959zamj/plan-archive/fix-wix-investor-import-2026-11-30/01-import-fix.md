# Fix Wix investor import

## What changes

- Parse every valid email in a Wix email cell, including comma, semicolon, slash, and whitespace-separated entries.
- Use the first valid email as the person's primary sign-in/contact email and retain the remaining distinct emails as additional contact emails on that same person.
- Before creating an investor, resolve an exact existing person by any imported email and reuse that person. Reuse a matching investment profile where the exact investing party is clear; never merge different people or infer identity from a name alone.
- Keep the existing fund-link check, duplicate-import receipt, signed-document copying, and unconfirmed funding behavior unchanged.
- Show the primary and additional emails in the import preview so staff can verify them before importing.

## Validation

- Add focused regressions for two-email parsing, malformed entries, additional-email retention, exact-person reuse, ambiguous matches, and repeat imports.
- Run the Wix import and contact-sync tests plus the preview build checks.
- No production records, invitations, identity decisions, funding records, or publishing.

## Technical notes

Use the existing `createInvestor` and person-resolution paths. Contact data stays on the canonical Person; each fund investment remains separate. If canonical storage has no additional-email field, add a narrowly scoped person contact-details record rather than placing emails in unrelated investment data.
