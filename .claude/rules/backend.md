---
paths:
  - "fl_backend/**/*"
  - "fl_backend/**/.*"
---

# Traps — the backend surface

Each fails silently. The ratified decisions for this surface are in `docs/decisions.md`.

- Change a stored shape and its record model (`fl_backend/app/readback.py :: RECORD_MODELS`) in the
  same commit, and hand the owner the migration files that move the stored documents, run in
  [the runbook's order](../../docs/ops/runbooks.md#2-before-deploying-a-change-to-a-stored-shape-or-an-index).
  Nothing in the database refuses a document of another shape, and only `python -m app.readback`
  after the run names one. Write each file by
  [the runbook's rules](../../docs/ops/runbooks.md#writing-a-migration-file). No file asks the owner
  to compare figures by eye or to remember a value, and the throwaway database holds a document of
  each kind a read-only count looks for.
- Declare a newly added stored field required in its record model, with no default, and hand the
  owner the migration file that writes it into every stored document of its collection, counting the
  documents lacking the key before the write and again after it, to 0. A default spared a migration
  hides a missing key the runtime then misreads, and the read-back passes a document lacking a
  defaulted key. A collection holding no document still takes its file, which counts, finds none and
  ends. A field that already carries a default for older documents loses it the same way, its file
  writing the default's value. Where no value for it can be written, the file counts them and stops
  before its first write unless it finds none.
