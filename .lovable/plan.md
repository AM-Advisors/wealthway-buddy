# Permissions window redesign (client People list)

Restyle "Choose funds and roles" on each person card to match the reference: a clean pop-up window instead of the inline table. Look only; what gets saved and who may save it stay the same.

## What the user sees
```text
+------------------------------------------------+
| Edit funds and roles                        x  |
| Member                                         |
| [KB] Kenneth Brenneman            kenneth@...  |
|                                                |
| Set roles                                      |
| Fund                 Owner  Manager  Signer ...|
| -- All funds --       [ ]    [ ]      [ ]      |
| Funds                                          |
|  Mountain Crest SPV   [x]    [ ]      [ ]      |
|  Crest Silica Sand    [x]    [ ]      [ ]      |
| Companies                                      |
|  ...                                           |
| 2 to add · 1 to remove                         |
| [            Save changes             ]        |
+------------------------------------------------+
```
- Person header card: initials, name, email.
- Grey header row, bordered table, light row dividers, section rows (Funds / Companies when distinguishable) like "Settings" / "Account profile" in the reference.
- Roles stay checkboxes, since one person can hold several roles on a fund (the reference's single-choice dots would remove that).
- "All funds" row at the top, scrolling body, sticky full-width primary Save button at the bottom.
- Keep the existing confirmation ("labels only, grants no access").
- Person card: replace the long red-x scope line with compact chips "Owner · 5 funds" that open the same window.

## Technical details
- `src/components/client-admin.tsx`: rewrite `FundScopeChecklist` render into a shadcn `Dialog` (`max-h-[90vh]`, scroll body, sticky footer); reuse `scopeDiff`, `selectAllFunds`, `CLIENT_RELATIONSHIP_ROLES`, `onSave` unchanged.
- Pass person name/email into the component for the header.
- Semantic tokens only; check desktop and mobile in the preview.
