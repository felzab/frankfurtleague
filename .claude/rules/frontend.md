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
  the `touch` slot of `fl_frontend/src/kit/ConfirmDialog.tsx`, a question whose own dialog holds no
  box, which `fl_frontend/src/kit/QuestionForm.tsx` asks once its read has judged a page's one form,
  or of `fl_frontend/src/kit/dialogAct.ts`, a `Dialog` whose boxes the person fills, a Konto box,
  the one-shot form (`fl_frontend/src/kit/OneShot.tsx`), or a press wrapped in the hook,
  `fl_frontend/src/kit/usePasskeyTouch.ts`. A new act behind the touch takes a row of
  `fl_frontend/src/core/touchedActs.test.ts :: TOUCHED`, whose docstring says why. Where the server
  judges its typed input, its lane declares `dryRun: true` over a backend `DryRun`
  (`fl_backend/app/core/routing.py`), and its body hands `dryRun` to the backend call and skips its
  own effects. That dry run goes before the passkey is asked, so that every fault the server can
  name stands on its field, the input kept, before the touch. A touched `Dialog`
  (`fl_frontend/src/kit/Dialog.tsx`) sends that dry run itself with the dialog standing, closing
  only once it passes, and `tsc` refuses a touched dialog act that is not a dry-run action. A press
  wrapped in the hook passes `{ dryRunFirst: true }`, and a Konto box's act `dryRun: true`, for the
  hook to send it, and `tsc` passes either one left out, as it passes a body that ignores `dryRun`.
- A journey presses a control inside an overlay through the overlay a helper of
  `fl_frontend/e2e/support/controls.ts` answered, never by its role off the page; found that way the
  press fails now and then in CI alone (`settled` there says why).
- Grep for render props before deleting a `"use client"`. A Server Component may not pass a function
  to a Client Component, and neither `tsc` nor the build catches it on a dynamic route.
