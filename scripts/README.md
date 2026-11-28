# Scripts

The scripts that check, run and deploy this project. Each script's header is its usage, and `--help`
prints it. On Windows, run them from Git Bash.

| Path                                    | Run on            | Purpose                                                                                                    |
| --------------------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------- |
| `scripts/gate/verify.sh`                | any               | The pre-merge gate: every scope, or the scopes a run names                                                 |
| `scripts/gate/selfcheck.sh`             | any               | Every shell script parses, is executable in git and lints clean, and every workflow lints clean            |
| `scripts/gate/tools.Dockerfile`         | —                 | The shellcheck, actionlint and lychee images the gate runs, one pinned `FROM` each; never built            |
| `scripts/checks/check_compose_model.py` | any               | Each stack's rendered Compose model against what it may publish, mount, trust and hand out                 |
| `scripts/checks/check_public_routes.py` | any               | Every route handler and metadata convention against the edge location metering it                          |
| `scripts/checks/edge_test.sh`           | any               | Both edges started over the checkout's nginx files, and what each logs, sends and refuses                  |
| `scripts/ops/local.sh`                  | Windows           | The production images built from this tree, behind nginx, with a database of its own                       |
| `scripts/ops/made_up_seed.sh`           | any               | The made-up league loaded into the local or end-to-end stack; `local.sh` and CI run it                     |
| `scripts/ops/e2e_stack.sh`              | any               | The end-to-end stack raised with keys of its own and the made-up league; `local.sh --e2e` and CI run it    |
| `scripts/ops/deploy.sh`                 | the server, Linux | Put one published build live by its tag, and go back to the build before it if it fails                    |
| `scripts/lib/_lib.sh`                   | —                 | Strict mode, the traps, the output verbs and the exit contract; sourced, never run                         |
| `scripts/lib/checker_kernel.py`         | —                 | The repository root and the exit contract every checker shares                                             |
| `scripts/lib/nginx_conf.py`             | —                 | nginx's configuration as a tree, for the compose and route checkers; the edge test runs it for each figure |
| `scripts/tests/`                        | any               | pytest over the gate's scripts, the checkers and the deploy                                                |
| `scripts/pytest.ini`                    | —                 | pytest's configuration for `scripts/tests/`                                                                |
| `scripts/ruff.toml`                     | —                 | ruff's configuration for the Python below this folder                                                      |
| `scripts/pyrightconfig.json`            | —                 | pyright's configuration for the Python below this folder                                                   |

**`deploy.sh` is the one script that reaches production.** Every other script stays on the machine
it runs on, and `made_up_seed.sh`, which empties the database it seeds, refuses every stack but the
local and the end-to-end ones, as the seed refuses every database server but theirs.
`local.sh --fresh` deletes the local stack's volumes, and with them its database and Next's build
cache.

## When a local run fails

| Symptom                                                        | Cause                                                                      | Remedy                                                      |
| -------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `failed to connect to the docker API at npipe:...`             | Docker Desktop is not running                                              | Start it and wait for it to settle                          |
| `./scripts/ops/local.sh` reports `mongo` unhealthy             | The local database has not elected itself primary, so no transaction opens | Read the lines the script prints under `mongo`'s step       |
| A db-tier run reports a wall of failures naming unique indexes | A second `pytest -m db` ran beside it on the same machine                  | Re-run with nothing else on the tier                        |
| A directory appeared named `something;C`                       | MSYS rewrote a POSIX-looking path in a hand-typed `docker run -v`          | Delete it, and prefix the command with `MSYS_NO_PATHCONV=1` |

- **A db-tier run beside another proves nothing either way**, the green one included.
- **No other process may hold port 3000 while the local stack runs.**

A symptom the server shows, a deploy's among them, is in
[`../docs/ops/spec.md`](../docs/ops/spec.md#3-violation--remedy).

## Read next

- [`../docs/ops/spec.md`](../docs/ops/spec.md): the gate's scopes, the environments, and the
  conventions every script shares
- [`../docs/ops/runbooks.md`](../docs/ops/runbooks.md): the procedures these scripts serve
