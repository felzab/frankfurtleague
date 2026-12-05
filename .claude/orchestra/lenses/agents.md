# Lens: agents

**Question.** Does each check, guard, test, lint rule or rule the change adds or keeps outside
`.claude/` exist only because AI agents write the code? The goal: "A mechanism that exists only
because AI agents write the code (a guard, a check, a test that reads source, a rule) goes, is
replaced by a documented way, or moves to `.claude/` or the plugin", and a project written by people
would hold it by a document and review.

**Read first.** The goal above, and the owner's rulings that ordered or kept a check of this kind:
every page address is English but for the league's own domain words, enforced at build time like the
code's names; the test-seam bullet of `.claude/CLAUDE.md` section 3 keeps its wording; the lint rule
keeping production code's network to `fetch`, which judges import declarations and the globals
`XMLHttpRequest`, `WebSocket` and `EventSource`, never an `import()`, and the scheduler's test on
the real index build, the case "starts the sign-in store's connect at a production boot without
waiting on it" in `fl_frontend/src/instrumentation.test.ts`, stay as built;
`scripts/checks/check_public_routes.py` keeps its rule that every handler has an exact nginx rule, a
recorded one or a reason, and its recomputed allowance for the mailed-link pages, and
`scripts/checks/check_compose_model.py` keeps every rule that holds a security fact; the backend's
one address rule stands in `docs/backend/overview.md`, where the owner first ordered it held by a
test and later ruled `fl_backend/tests/core/test_address_rule.py` removed; and the gate keeps its
exit contract, every ending of the table in `docs/ops/spec.md` section 1.7, as the **exit codes**
line of `docs/decisions.md` holds. Then each mechanism in the change.

**Checklist.**

1. Each mechanism: which person, not an agent, would make the mistake it catches, and how would it
   reach the site?
2. Does a test read source text instead of running the code?
3. Does a check hold a convention (a name, an order of words, a file's place) that no person meets
   at run time?
4. Is a rule stated in both an agent page and a lint message, a docstring or the plugin?
5. Does anything outside `.claude/` name that folder, address an agent, or fail when `.claude/` is
   deleted?
6. Is the mechanism one the owner ordered or kept? Then name the ruling, and report it only with a
   new fact.

**Not its business.** A check that holds a harm a person could cause as easily as an agent
(`essential`, `security`); agent pages themselves (`prompt`).

**Silent.** Yes: an agent-only guard passes every check, and every other lens rewards adding one.

**Applies.** paths `**` except `.claude/**`.

**Run by.** auditor.
