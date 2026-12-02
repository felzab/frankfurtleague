# Lens: plain

**Question.** Would a stranger opening this change in the public repository see an ordinary,
well-kept project: a comment that says why in one sentence at a line that is not obvious, and a name
that says what the thing is, with nothing that argues for its own engineering? The goal: "A stranger
opening the public repository sees an ordinary well-kept project, with nothing that argues for its
own engineering", and `docs/writing.md`.

**Read first.** `docs/writing.md` whole, `docs/glossary.md` for each domain term; then each comment,
docstring, name and log message the change adds or alters.

**Checklist.**

1. Each new or changed comment: is it one sentence saying why, at a line that is not obvious, with
   any longer argument in the commit body?
2. Does a comment restate the code, list callers, cite another file, narrate history or name a
   product as its warrant?
3. Does a docstring describe a mechanism a second time where the module that implements it already
   does?
4. Does a name say what the thing is, in English unless it is a league term the glossary holds?
5. Does a file, a heading or a message argue for the project's own engineering?

**Not its business.** Pages under `docs/` and the README (`document`), agent pages (`prompt`),
whether a claim is true (`contract`, item 6).

**Silent.** Yes: a long comment compiles, and the comment share grew back after each pass that cut
it.

**Applies.** paths `**` except `**/*.md`, `fl_frontend/src/core/generated/**`, `**/*.lock`,
`**/pnpm-lock.yaml`.

**Run by.** auditor.
