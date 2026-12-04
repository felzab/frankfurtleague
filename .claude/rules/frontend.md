---
paths:
  - "fl_frontend/**/*"
  - "fl_frontend/**/.*"
---

# Traps — the frontend surface

Each fails silently. The ratified decisions for this surface are in `docs/decisions.md`.

- Every page whose address carries a token is in the proxy's mailed-link table
  (`fl_frontend/src/core/mailedLink.ts :: MAILED_LINK_PAGES`), which moves the token into a cookie
  before the page renders, so no history entry, referrer or third-party script receives it. The
  table's docstring and the privacy notice's browser paragraph
  (`fl_frontend/src/core/serverCopy.ts :: legal.privacyNotice.website.browser`) name every way such
  a link reaches a person, and a new way widens both. A new such page is made under `/confirm/`,
  where nginx's prefix already keeps its error lines out of the log, and joins the table.
- An act behind the passkey touch asks it from its final press alone, never from an effect, through
  the `touch` slot of `fl_frontend/src/kit/ConfirmDialog.tsx` or `fl_frontend/src/kit/dialogAct.ts`,
  a Konto box, the one-shot form, or a press wrapped in the hook,
  `fl_frontend/src/kit/usePasskeyTouch.ts`. A new act behind the touch takes a row of
  `fl_frontend/src/core/touchedActs.test.ts :: TOUCHED`, whose docstring says why. Where the server
  judges its typed input, its lane declares `dryRun: true` over a backend `DryRun`
  (`fl_backend/app/core/routing.py`), and its body hands `dryRun` to the backend call and skips its
  own effects. The hook sends that dry run before it asks the passkey: the kit's dialog,
  `ConfirmDialog` or `dialogAct`, has it do so with the dialog standing, closing only once it
  passes, and `tsc` refuses a touched dialog act that is not a dry-run action; a press wrapped in
  the hook passes `{ dryRunFirst: true }` and a Konto box's act `dryRun: true`, and `tsc` passes
  either one left out, as it passes a body that ignores `dryRun`. The docstrings of the hook and of
  `fl_frontend/src/core/action.ts :: Touched` say why, and the hook's names the browsers the owner
  supports.
- A journey presses a control inside an overlay through the overlay a helper of
  `fl_frontend/e2e/support/controls.ts` answered, never by its role off the page; found that way the
  press fails now and then in CI alone (`settled` there says why).
- Grep for render props before deleting a `"use client"`. A Server Component may not pass a function
  to a Client Component, and neither `tsc` nor the build catches it on a dynamic route.
