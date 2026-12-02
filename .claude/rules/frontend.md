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
  `fl_frontend/src/kit/usePasskeyTouch.ts`. Where the server judges its typed input, its lane
  declares `dryRun: true` over a backend `DryRun` (`fl_backend/app/core/routing.py`), its press
  passes `{ dryRunFirst: true }`, and its body hands `dryRun` to the backend call and skips its own
  effects; `tsc` passes either way. The docstrings of the hook and of
  `fl_frontend/src/core/action.ts :: Touched` say why, and the hook's names the browsers the owner
  supports.
- A journey presses a control inside an overlay through the overlay a helper of
  `fl_frontend/e2e/support/controls.ts` answered, never by the control's own role off the page, a
  button's or a text box's, which the lint's ban on looking up an overlay's role passes. Found that
  way, the press can land on an overlay still entering: it fails Playwright's stability check, and
  the retry scrolls the control into view, which closes a rising sheet or a combo box's list, and
  only a journeys leg in CI shows it, now and then.
- Grep for render props before deleting a `"use client"`. A Server Component may not pass a function
  to a Client Component, and neither `tsc` nor the build catches it on a dynamic route.
