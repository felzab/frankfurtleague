# Documentation

Which document answers which question. Read the first three in order when you start here; look the
rest up when a question needs them.

## Read first, in order

1. **[`README.md`](../README.md)**: what the project is, how it is built and how to run it.
2. **This page**: where each answer lives.
3. **The overview of the surface you will touch**: [frontend](frontend/overview.md),
   [backend](backend/overview.md) or [operations](ops/overview.md).

## Look up, do not read through

| Document                                                          | Answers                                                                                                              |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| [`changing.md`](changing.md)                                      | How to change a word, change something bigger, and add a stored field, up to the live site                           |
| [`writing.md`](writing.md)                                        | How a document, a name, a comment, a commit and a pull request are written; read before writing any of them          |
| [`domain.md`](domain.md)                                          | How the league's data fits together and what a write is refused; read before changing stored data or a write's rules |
| [`glossary.md`](glossary.md)                                      | What a German term means, and its name in the code                                                                   |
| [`decisions.md`](decisions.md)                                    | What is deliberately never done                                                                                      |
| [`datenschutz.md`](datenschutz.md)                                | The record of processing under Art. 30 DSGVO, and the deletion concept                                               |
| [`frontend/copy.md`](frontend/copy.md)                            | How a string a visitor reads is written                                                                              |
| [`logging.md`](logging.md)                                        | How to follow one request through the logs                                                                           |
| [`ops/spec.md`](ops/spec.md)                                      | The deployed system's services, routing, headers and gate                                                            |
| [`ops/runbooks.md`](ops/runbooks.md)                              | A procedure to run while operating                                                                                   |
| [`scripts/README.md`](../scripts/README.md)                       | What each script and checker does, and that Git Bash runs them on Windows                                            |
| [`SECURITY.md`](../SECURITY.md)                                   | Where to report a vulnerability                                                                                      |
| [`pull_request_template.md`](../.github/pull_request_template.md) | A pull request body's sections                                                                                       |

What is still open on the product, the toolchain and the documentation is a
[GitHub issue](https://github.com/felzab/frankfurtleague/issues), labelled by kind.

## The AI agents' folder

`.claude/` holds the working rules of the AI agents that build this project, and nothing in the
repository depends on it: deleting it leaves every check, CI job and build passing. Outside it, only
these name it:

- the `.claude/` entries of `.prettierignore`
- the worktree pattern in `fl_frontend/package.json`'s `format` and `format:check` scripts
- the root `README.md`'s section "Who builds it"
- this section, and [`writing.md`](writing.md)'s opening and commit scopes
