# Changing the site

**Purpose:** the steps from an idea to the change on the live site, for a person who has never made
one here.

## Change a word

Nothing needs to be installed for this.

1. Search the word on GitHub. A word on the site or in a mail stands under
   `fl_frontend/src/core/copy/` or in `fl_frontend/src/core/serverCopy.ts`, and
   [`frontend/copy.md`](frontend/copy.md) says how one is written. The wording of a consent is never
   edited: a new one stands beside it under a new label
   (`fl_frontend/src/core/einwilligungWordings.ts`).
2. Open the file there, press the pencil, change the word, and choose "Create a new branch" when
   saving.
3. Open the pull request GitHub offers and wait until the check `verify` is green, some five
   minutes. A test that quotes the word fails and names its file.
4. Merge it, wait for the `publish` job on `main`, then deploy
   ([`ops/runbooks.md`](ops/runbooks.md#1-deploying-a-build-and-going-back-to-an-earlier-one) §1).

## Change something bigger

1. **Install once**: Git, Docker, [pnpm](https://pnpm.io/installation) and
   [uv](https://docs.astral.sh/uv/getting-started/installation/), which fetch the Node and the
   Python this project names by themselves. Then `pnpm install --frozen-lockfile` in `fl_frontend`
   and `uv sync --project fl_backend --frozen` at the root.
2. **Cut a branch** from a fresh `main`.
3. **See the site**: the [`README`](../README.md#run-it-locally)'s command builds and starts it with
   a made-up league. There is no development server: after a change, run the command again.
4. **Try the part you changed**: `pnpm exec vitest run <file>` in `fl_frontend`,
   `uv run --frozen pytest <file>` in `fl_backend`, with `-m db` for a test that needs the database.
5. **Run the checks** of what you touched: `./scripts/gate/verify.sh --help` lists them.
6. Commit as [`writing.md`](writing.md) says, push, open the pull request, and go on as from step 3
   above.

## Add a stored field

1. Name it as [`writing.md`](writing.md) says, and look for the league's word in the
   [`glossary.md`](glossary.md).
2. Add it to the record's model in the slice's `schemas.py`, required and without a default: a
   default hides a document that lacks it.
3. Run `pnpm run contract` in `fl_frontend`, which writes the field into the generated client.
4. Add its box, its words and its place on the pages.
5. Where it says something about a person, change the record of processing
   ([`datenschutz.md`](datenschutz.md)) and the privacy notice in the same pull request.
6. Write the migration file that gives every stored document the field
   ([`ops/runbooks.md`](ops/runbooks.md#writing-a-migration-file)), also for a collection that is
   still empty. It goes to whoever deploys, never into the repository.
7. Deploy in the order of
   [`ops/runbooks.md`](ops/runbooks.md#2-before-deploying-a-change-to-a-stored-shape-or-an-index)
   §2.
