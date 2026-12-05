# Lens: seen

**Question.** Is each page and mail the change touches at least as good as before in how it looks,
how it is used and how it feels, on a phone and on a desktop? The owner's floor: "the quality should
never decrease!! That means ui ux and general feeling"; a person meets a lowered page that no test
fails.

**Read first.** The changed routes, kit blocks and mails; the same pages at the change's base,
captured on the local stack the coordinator raises and the brief names, at 360 and 1440 CSS pixels
in both themes; `docs/frontend/copy.md`.

**Checklist.**

1. Each changed page and mail at base and at tip, phone and desktop: what differs in look, spacing,
   order, motion and wording, and is each difference at least as good?
2. Does any element move after the page has drawn: a line that appears on blur, a late image, a
   press that lands on nothing?
3. Does the change add a state a person sees, such as a loading or pending one, that the page did
   without, or a transition or an animation whose duration is no motion token of
   `fl_frontend/src/app/tokens.css`, or a token against its use there, such as `--motion-in` for an
   overlay's exit?
4. Is the same job (a save, a refusal, an empty list, a confirmation, a row's act) done with the
   same block and the same pattern as on the neighbouring pages?
5. Does a page lose a fact, a control or a flow step a person used, and is that loss on an owner's
   ruling?
6. Did the change make a visible choice no ruling, standard or stated taste of the owner settles,
   which the owner decides?
7. Is the page still rich in the shared blocks, each used the same way wherever it stands and never
   a one-off, with each fact once?

**Not its business.** Whether a person with a screen reader can operate it (`accessibility`),
whether a string keeps the standard (`copy`), speed (`cost`).

**Silent.** Yes: a lowered page passes every check, and the owner meets it only at his look, if at
all.

**Applies.** paths `fl_frontend/src/app/**`, `fl_frontend/src/kit/**`,
`fl_frontend/src/features/**/*.tsx`, `fl_frontend/src/core/copy/**`,
`fl_frontend/src/core/mail/emailShell.ts`, `fl_frontend/src/core/mail/*Email.ts` except
`**/*.test.*`.

**Run by.** driver.
