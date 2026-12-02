# Lens: accessibility-need

**Question.** Does the change build accessibility machinery beyond what React Aria, Next.js, the
browser and a named need give? The goal: "Accessibility present, not a focus: no machinery beyond
what a person needs", and the owner's rule for the kit: "nothing the site built itself stays".

**Read first.** That rule: the site keeps only what React Aria, Next.js, Tailwind and the browser
give, plus the name every icon-only control needs, and never builds screen-reader extras beyond the
kit's, focus moved to a heading after a save, or a second accessibility layer over the kit. The
owner's two cuts of focus code under it: the focus jump to a list holding a refusal's only fault,
and the hand-back of focus to a row's „⋯“ after its dialog. Then each focus move, live region,
announcement, hidden text or keyboard handler the change adds.

**Checklist.**

1. Each focus move, `.focus()`, `flushSync` for focus, or focus-restoring wrapper: does the
   browser's own focus starting point or React Aria's `FocusScope` already do it?
2. Each live region or announcement: does the library's component already announce it?
3. Each visually hidden text: does a person need it, or does an attribute the library sets already
   name it?
4. Does a test exist only to hold such a mechanism?
5. Is the mechanism one the owner ordered (the lists' one shared search status, for example)? Then
   name the ruling.

**Not its business.** Whether a person can operate the page (`accessibility`), which this lens never
weakens: a removal that leaves a control a person cannot reach goes to the owner under the floor
that no page gets worse (`seen`).

**Silent.** Yes: added machinery works and is green, and its cost is paid by every reader of the
kit.

**Applies.** paths `fl_frontend/src/kit/**`, `fl_frontend/src/app/**`,
`fl_frontend/src/features/**/*.tsx`.

**Run by.** auditor.
