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
  after the run names one. Each file names its database by `db = db.getSiblingDB("<name>")`, guards
  each `dropIndex`, which throws on an unknown name, writes integers as `Int32()` and ids as
  `ObjectId()`, is safe to run twice, stops with `exit(1)` where a count it expects at 0 is not, and
  `print`s its own report, which holds counts and never names, since `mongosh --file` prints nothing
  for a bare last expression. No file asks the owner to compare figures by eye or to remember a
  value. A file of several statements filters each on the state that statement moves a document out
  of, so one dying partway is repaired by running it again. Each is proven on a throwaway database
  of production's version and shape. The runbook's read-back after the files judges them by its exit
  code, so a change hands its writing files alone, save one case. A file that computes a new value
  from stored ones comes with a read-only file counting each stored value it would stop on, whose
  report lists each case by its `_id`, never by a person, and the throwaway database holds a
  document of each kind that count counts. No production snapshot is rehearsed on, since a
  downloaded one would copy every participant's personal data onto the owner's machine.
- Rename a stored name by a file that counts the documents still holding the old name, renames, and
  counts again, each update filtered on the old name's `$exists`, so a moved document is skipped
  when the file runs again. `$rename` is atomic per document but refuses a whole document where a
  segment traverses a null (`cannot use the part (…) to traverse the element`), so a dotted path
  through a nullable block, such as a `kontakte` seat, is renamed one path per update, each on its
  own `$exists`: one update naming several stops, with error code 28, at the first document where a
  segment of another of its paths is a null or a value other than a document, while a document where
  that segment is absent or an empty block is renamed without error. The file drops any index the
  old name held by a guarded `dropIndex` before its first rename, since a unique index with no
  partial filter stores each moved document's missing field as a null and refuses the second, and
  since `createIndexes` refuses a name already held at other options and builds nothing under a name
  it does not declare, which leaves the old index standing.
- Declare a newly added stored field required in its record model, with no default, and hand the
  owner the migration file that writes it into every stored document of its collection, counting the
  documents lacking the key before the write and again after it, to 0. A default spared a migration
  hides a missing key the runtime then misreads, and the read-back passes a document lacking a
  defaulted key. A collection holding no document still takes its file, which counts, finds none and
  ends. A field that already carries a default for older documents loses it the same way, its file
  writing the default's value. Where no value for it can be written, the file counts them and stops
  before its first write unless it finds none.
