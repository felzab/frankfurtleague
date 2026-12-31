# Operations: what runs, and what holds it

For whoever looks up how the site is run: when something is broken, or before changing a compose
file, nginx, a script or a dashboard. What to do, step by step, is in [`runbooks.md`](runbooks.md).

| Section                                                       | Open it for                                                    |
| ------------------------------------------------------------- | -------------------------------------------------------------- |
| [1.1 The services](#11-the-services)                          | What runs in production and which images it is built from      |
| [1.2 Mounts and secrets](#12-mounts-and-secrets)              | What the server provides, and who owns each secret file        |
| [1.3 nginx routing](#13-nginx-routing)                        | Which address goes where, and what limits it                   |
| [1.4 Security headers](#14-security-headers)                  | Why the content policy says what it says                       |
| [1.5 The environments](#15-the-environments)                  | Which stack to start, its settings and its database            |
| [1.6 The verification gate](#16-the-verification-gate)        | Which checks exist and what each needs                         |
| [1.7 Script conventions](#17-script-conventions)              | What an exit code says                                         |
| [1.8 The edge's declared state](#18-the-edges-declared-state) | What is set at Cloudflare and the mail provider, and stays off |
| [1.9 The monitors](#19-the-monitors)                          | What watches the site and whom it alerts                       |
| [3. Violation → remedy](#3-violation--remedy)                 | A symptom you see, its cause and its remedy                    |
| [4. Known-open](#4-known-open)                                | Gaps that are known and accepted                               |

A section keeps its number for good, since the deploy script prints some, so 2 is missing.

---

## 1. Contract

### 1.1 The services

Four containers on one host. They are reached through a tunnel, not a published port, and a deploy
pulls the images CI published: nothing is built on the server.

```mermaid
graph TB
    internet["Internet"]
    cf["Cloudflare<br/>ends the visitor's TLS"]

    subgraph edgenet["Docker network: frankfurtleague-net"]
        connector["cloudflared<br/>dials out"]
    end

    nginx["nginx :80<br/>on both networks"]

    subgraph appnet["Docker network: frankfurtleague-app"]
        fe["frontend :3000<br/>Next.js, and the hourly passes"]
        be["backend :8000<br/>FastAPI"]
    end

    mongo[("MongoDB<br/>managed cluster")]

    internet --> cf
    cf --> connector
    connector --> nginx
    nginx -->|"the readiness probe"| be
    nginx -->|"everything else"| fe
    fe --> be
    fe -->|"sign-in database only"| mongo
    be -->|"league database only"| mongo
```

- **No service publishes a port, and nginx alone joins both networks**, so the tunnel reaches nginx
  and nothing behind it (`scripts/checks/check_compose_model.py`).
- **The connector has a fixed address**, `172.30.0.250`, because nginx trusts it by address to name
  the visitor.
- **The two lines into the database are two logins**, each on its own database alone. Never give
  them one: the grants are made by hand at Atlas
  ([`runbooks.md`](runbooks.md#the-host-and-the-accounts)). The backend's needs `readWrite` and no
  more.
- **The hourly passes run in the frontend's container**
  (`fl_frontend/src/scheduler.ts :: loadJobs`), wherever a production build runs. Each may be
  repeated without harm, so a restart or a missed hour costs nothing. `RESTORE_HOLD=on` in the
  `.env` beside the compose file holds them all, during a migration and a restore
  ([`runbooks.md`](runbooks.md#what-the-hold-stops)). After each pass the scheduler pings the
  heartbeat (§1.9).
- **A frontend route is public the moment it exists**, since nginx sends every address it does not
  name to Next. A backend route is not, until nginx names it.
- **The API's documentation is the file `fl_backend/openapi.json`**; the running app serves none.

Each service's logging, limits, health check and privileges stand in `docker-compose.yml`, each
reason at its key.

#### The images

- Every image not built here is pinned by tag and digest, the tag naming the exact release
  (`scripts/tests/test_image_pins.py`). The digest alone decides what runs, so a hand edit moves
  both.
- Dependabot proposes each next pair, save the two in `.github/workflows/verify.yml`, which move by
  hand.
- The tests' and the local stack's MongoDB stays in the release series the managed cluster runs. A
  move of the cluster moves that one pin in `docker-compose.local.yml` by hand.
- Node's major is the one `fl_frontend/package.json :: devEngines` names, Python's series the one in
  `fl_backend/.python-version`. A Node or uv update is Dependabot's pull request and nothing more.
- `orval` is pinned exactly: another release may change the generated client, so its update is
  regenerated in the same pull request.
- The frontend's image is built with no backend and no settings, so code that asks for either while
  it is loaded fails the build.

### 1.2 Mounts and secrets

| On the host                     | In the container      | Mode      |
| ------------------------------- | --------------------- | --------- |
| `./nginx/prod`                  | `/etc/nginx/conf.d`   | read-only |
| `./nginx/shared`                | `/etc/nginx/shared`   | read-only |
| `./secrets/<name>`, each secret | `/run/secrets/<name>` | read-only |

**Each must exist before the stack starts**: Docker mounts a missing directory as an empty one.

**Every credential is a file and none a setting**, since `docker inspect` prints a container's
settings and never a file's contents. `./secrets/` is ignored by Git. Which service holds which is
`scripts/checks/check_compose_model.py :: SECRET_HOLDERS`.

**Each file belongs to the user that reads it**, since Compose passes the host's owner and mode on
([Docker's page](https://docs.docker.com/reference/compose-file/container-spec/#secrets), read
2026-12-05). A file its service cannot read stops that service at its start; **a file readable by
others starts normally, and nothing reports it**:

| Files                                                                                                                                                   | Owner                            | Mode  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ----- |
| `tunnel_token`                                                                                                                                          | uid and gid 65532, the connector | `400` |
| `frontend_mongodb_uri`, `auth_secret`, `auth_resend_key`, `resend_webhook_secret`, `turnstile_secret_key`, `betterstack_heartbeat_url`, `stubpunch_key` | uid and gid 1001, the frontend   | `400` |
| `backend_mongodb_uri`                                                                                                                                   | uid and gid 1002, the backend    | `400` |
| `internal_api_key_base`, `internal_api_key_system`, `internal_api_key_admin`                                                                            | root, group 1003                 | `440` |

**The three internal keys** are read by both services through the group 1003. Each is 64 printable
characters without a space, and no two are alike, which both services check at their start.
`internal_api_key_admin` is what lets a request name an administrator, so nobody else holds it.

**`stubpunch_key` may stay empty**, the one file that may, and the deploy makes it so where it is
missing: until the file holds a key and `STUBPUNCH_URL` an address, the site shows, sends and runs
nothing of tickets ([`runbooks.md`](runbooks.md#33-selling-tickets-through-stubpunch) §33).

**A start that is refused names the setting or the file, never its value.**

### 1.3 nginx routing

Production and the local stack serve the same `nginx/shared/site.conf`. nginx takes an exact match
first and then the longest beginning; the order in the file decides nothing.

| Location                            | Goes to                      | Limit                 | Largest body |
| ----------------------------------- | ---------------------------- | --------------------- | ------------ |
| `= /signin/continue`                | `frontend`                   | `authapi`             | 1m           |
| `= /api/client-error`               | `frontend`                   | `form`                | 32k          |
| `= /api/auth/sign-in/email-otp`     | `frontend`                   | `authapi`, and `form` | 8k           |
| `= /api/mail/delivery`              | `frontend`                   | none                  | 8k           |
| `/api/auth/`                        | `frontend`                   | `authapi`             | 1m           |
| `= /api/auth` and `= /_next/static` | none, the edge answers `404` | none                  | —            |
| `= /api/system/is_ready`            | `backend`                    | `authapi`             | 1m           |
| `/_next/static/`                    | `frontend`                   | `action`              | 1m           |
| `/confirm/`                         | `frontend`                   | `action`              | 1m           |
| `= /registrierung` and `= /erasure` | `frontend`                   | `action`              | 1m           |
| `= /confirm`                        | `frontend`                   | `action`              | 1m           |
| `/`                                 | `frontend`                   | `action`              | 1m           |

Each limit's figure and each location's reason stand at their lines in `nginx/shared/`, and
`scripts/checks/edge_test.py` drives every one of them.

- **A form is limited wherever it is sent**, the limit `action` counting a server action at any
  address and no page load.
- **A new route handler needs a limit here or a reason to need none**; the lint
  (`fl_frontend/eslint-rules/server-action.mjs`) asks for it. The mail provider's webhook has none:
  a refusal would start its retries and in the end switch the webhook off.
- **A page a mailed link opens writes no error line**, since the line would hold the link's token. A
  new such page is made under `/confirm/`, whose prefix nginx already keeps out, and is added to
  `fl_frontend/src/core/mailedLink.ts :: MAILED_LINK_PAGES`.
- **1m is Next's own limit on a server action's body too.**

### 1.4 Security headers

`nginx/shared/security_headers.conf` sets four on every answer: `Strict-Transport-Security`,
`X-Content-Type-Options`, `Referrer-Policy` and `Content-Security-Policy`. **It is included again in
each location that adds a header of its own**, because such a header drops the inherited ones.
`scripts/checks/edge_test.py` asks every location for all four. Most reasons stand at the file's
lines; these are longer:

- **`script-src` keeps `'unsafe-inline'`** because Next cannot mark the scripts it writes into a
  page built ahead, and every page here is one
  (`fl_frontend/node_modules/next/dist/docs/app/guides/content-security-policy.md`). What keeps
  foreign markup out instead is the lint rule `react/no-danger`
  ([#236](https://github.com/felzab/frankfurtleague/issues/236)). Look at it again when the site
  shows markup its users write, or when Next can hash those scripts; then change the policy, never
  the rule.
- **`style-src` keeps it** because React Aria and `next-themes` add a style element at runtime,
  components set computed styles, and the mail preview (`fl_frontend/src/kit/MailPreview.tsx`) shows
  a mail's own.
- **`https://challenges.cloudflare.com` stands in `script-src` and `frame-src`** for the bot check
  alone. Cloudflare's list adds `connect-src 'self'` for a feature the check does not use
  (<https://developers.cloudflare.com/turnstile/reference/content-security-policy/>, read
  2026-10-04).
- **Images and fonts load from the site alone**, so markup that slipped in fetches nothing
  elsewhere.

### 1.5 The environments

| Environment | What it is                                          | Database                              | Start                          |
| ----------- | --------------------------------------------------- | ------------------------------------- | ------------------------------ |
| **local**   | production's images built from your tree, and nginx | its own, empty until `--seed-made-up` | `./scripts/ops/local.sh`       |
| **e2e**     | the local stack for the journeys                    | its own, made up anew on every start  | `./scripts/ops/local.sh --e2e` |
| **prod**    | the published images on the server                  | the managed cluster                   | `./scripts/ops/deploy.sh`      |

**local is the one place a packaging fault shows before a deploy**: a missing file, a start that is
refused, a header nginx does not set. `local.sh` runs on Windows alone and `deploy.sh` on Linux
alone, since the wrong one on the wrong machine could delete the live stack's volumes.

**A setting that is no secret stands in a compose file's `environment:`**, its reason at its key:

| Service    | Setting              | In production                 | In the local stack                   | Required |
| ---------- | -------------------- | ----------------------------- | ------------------------------------ | -------- |
| `frontend` | `APP_ENV`            | `production`                  | `local`                              | yes      |
| `frontend` | `API_URL`            | the backend's service address | the same                             | yes      |
| `frontend` | `AUTH_URL`           | the site's address            | `http://localhost:3000`              | yes      |
| `frontend` | `TURNSTILE_SITE_KEY` | the bot check's key           | Cloudflare's published test key      | yes      |
| `frontend` | `RESTORE_HOLD`       | the `.env`'s, else `off`      | the same                             | no       |
| `frontend` | `KOSTENBEITRAG_IBAN` | the `.env`'s, else unset      | the same                             | no       |
| `frontend` | `STUBPUNCH_URL`      | the `.env`'s, else unset      | the same                             | no       |
| `backend`  | `DB_BASE_NAME`       | the league's database         | the same; the end-to-end stack's own | yes      |
| both       | `APP_VERSION`        | the image's build argument    | none                                 | no       |
| both       | `SECRETS_DIR`        | unset, so `/run/secrets`      | unset                                | no       |

`fl_frontend/src/core/config.ts :: environment` and `fl_backend/app/core/config.py :: BackendConfig`
judge them at the start. `APP_ENV` decides whether the site mails anybody. **The server's `.env`**
holds the build to run (`TAG`), the league's account, the address of its StubPunch and, during a
hold, `RESTORE_HOLD`.

#### The local stack

- It is `docker-compose.local.yml` laid over `docker-compose.yml`, and answers this computer alone.
- `--seed-made-up` replaces the league's records with an invented league whose dates are relative to
  today (`fl_backend/tests/made_up_seed.py`). `--fresh` deletes the database.
- Nobody can sign in until the seed has written the administrators. The administration also asks for
  a passkey, so `/signin/passkey` offers one first; every `--fresh` asks again.
- The end-to-end stack sells tickets where `STUBPUNCH_URL` and `STUBPUNCH_KEY_FILE` name a StubPunch
  with play money (`scripts/ops/e2e_stack.sh`), and none otherwise.
- The end-to-end stack refuses no request for its rate, since every journey comes from one address.
  Run the journeys with `pnpm run e2e` in `fl_frontend`, from another checkout with `E2E_DIR` naming
  that checkout's `.tmp-e2e/`.
- `--e2e --landing=<state>` starts its frontend again on another state of the start page.

### 1.6 The verification gate

`./scripts/gate/verify.sh` runs every check, or the ones its flags name; `--help` lists them.

| Scope              | Runs                                                                                                     | Needs                            |
| ------------------ | -------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `--scripts`        | shellcheck, actionlint, `ruff`, `pyright` and the tests of `scripts/`                                    | the backend's virtualenv, Docker |
| `--docs`           | every link and heading link inside the repository                                                        | Docker                           |
| `--backend`        | `ruff`, `pyright`, `deptry` and the tests that need no database                                          | the backend's virtualenv         |
| `--format`         | Prettier, markdownlint, and no conflict mark or invisible character in any file                          | `pnpm install`                   |
| `--frontend-units` | the unit tests                                                                                           | `pnpm install`                   |
| `--frontend`       | peer and duplicate packages, the types, eslint and knip                                                  | `pnpm install`                   |
| `--ops`            | zizmor over `.github/`, the compose files' rules, and nginx driven for real                              | Docker, the backend's virtualenv |
| `--db`             | the tests against a real MongoDB, and that the committed contract and client are what the code generates | both installs, Docker            |
| `--images`         | both images built, and neither running as root                                                           | Docker                           |

**GitHub runs every scope on every push**, one job each (`.github/workflows/verify.yml`), and three
more:

- **`journeys`**: the Playwright journeys on the images just built, once for a computer and once for
  a phone.
- **`verify`**: the one required check, red when any job failed, was cancelled or was skipped.
- **`publish`**: on `main` alone, pushes the images under their `sha-` tags.

Things to know when one is red:

- **The site is built in the images scope alone**, so a run without it builds no Next.
- **`next typegen` may rewrite `fl_frontend/tsconfig.json`**: commit what it wrote.
- **eslint runs without a cache**, since its rules read other files' types.

### 1.7 Script conventions

Every script runs from any folder, sources `scripts/lib/_lib.sh` and prints its usage with `--help`.
A file beginning `check_` judges one thing, and one beginning `_` is only sourced.

**The exit code says how a run ended**, so that "the change needs work" is never mistaken for "the
check never ran":

| Ending        | Exit      | What it says                                   |
| ------------- | --------- | ---------------------------------------------- |
| `green`       | 0         | Everything that ran passed                     |
| `findings`    | 1         | The change needs work, each finding named      |
| `refused`     | 2         | A check could not judge, so it says nothing    |
| `crashed`     | 3 or more | The script itself failed                       |
| `interrupted` | 130       | Stopped by hand: nothing that ran is a verdict |

A run of several scopes ends on the worst of them, in the order finding, refusal, crash. Where a
tool counts otherwise, a function beside its step in `scripts/gate/verify.sh` translates it, and
`scripts/lib/checker_kernel.py` holds the numbers for our own checkers.

### 1.8 The edge's declared state

Everything here is set in a dashboard, Cloudflare's or the mail provider's. **No file here can read
it, so a change made there is unseen until something breaks**, and this list is the record.

#### Cloudflare, the way to the site

- **The tunnel's two hostnames**, `frankfurtleague.de` and `www.frankfurtleague.de`, each route to
  `http://nginx:80`. The dashboard issues the tunnel's token (§1.2), and each hostname's DNS record
  is the tunnel's own.
- **A firewall rule may challenge a page load and never a form or an `/api/*` address.** A form is
  sent by the page's script, which cannot show the challenge, so the visitor meets the error page. A
  deploy opens two pages by `curl`, which passes no challenge, so a rule that challenges it has each
  deploy warn of a page that opens. The rules live in the dashboard alone.
- **Plain HTTP is answered with a `301` to HTTPS** by Cloudflare itself (seen 2026-10-20), which is
  what brings a first visit typed as `http://` to HTTPS.
- **No cache rule keeps a page or a picture.** A save clears the site's own cache and reaches no
  copy at the edge, and a removed photo has to be gone at the next view
  (`fl_backend/app/api/photos/public_router.py`). The files under `/_next/static/` need no rule.
- **The AI controls block training and allow agents and search**, and Cloudflare writes the training
  crawlers into the managed `robots.txt` ("Enable Bot Preference Sync"). Watch for link previews
  that stop showing in WhatsApp: `curl -A facebookexternalhit` against the live site tells whether
  the edge blocks them.
- **The bot check's widget** is in Managed mode, on `frankfurtleague.de` alone, without
  pre-clearance. Its key is `TURNSTILE_SITE_KEY` and its secret a file (§1.2).
- **No mail is routed.** The MX records name Google Workspace. Another mail host changes the privacy
  notice, which names Google, in the same step.

**Cloudflare, on**: Early Hints, which send the fonts' and the stylesheet's addresses ahead of the
page; Automatic HTTPS Rewrites, for which Cloudflare encodes each page anew. Every other answer
passes in Next's own gzip, so Next keeps compressing.

**Cloudflare, off, and it stays off**, though some of it looks like free speed:

| Setting                       | Why                                                                                      |
| ----------------------------- | ---------------------------------------------------------------------------------------- |
| Email Address Obfuscation     | Without JavaScript a reader sees `[email protected]` in place of the league's address    |
| JavaScript Detections         | It adds a script to every page whose cookie the privacy notice does not name             |
| Bot Fight Mode                | It switches JavaScript Detections on for good                                            |
| Network Error Logging         | It has a visitor's browser report to Cloudflare, which the privacy notice does not say   |
| Rocket Loader                 | It reorders the scripts React needs in order                                             |
| Cloudflare Fonts              | The site serves its fonts itself                                                         |
| Shared Dictionary Compression | Every file's name changes with its content, so there is no older version to compare with |
| Speed Brain                   | It loads the next page from the edge's cache alone, which holds none, so each would fail |

JavaScript Detections has no switch in the dashboard. `GET /zones/<zone>/bot_management` answers its
settings as `result`; to switch it off, `PUT` that whole `result` back with `enable_js: false`, and
without `stale_zone_configuration` and `using_latest_model`, which are read-only (set so on
2026-12-02, by
[Cloudflare's page](https://developers.cloudflare.com/api/resources/bot_management/methods/update/)).

#### The mail provider

- **Its webhook for deliveries points at production alone**: no other stack holds the key its events
  are signed with.
- **It sends through its Forge engine, on a return-path record of its own. Deleting that record
  breaks the site's mail.** SPF alignment stays relaxed, the DMARC record without `aspf`, since the
  return path is a subdomain. [`runbooks.md`](runbooks.md#10-the-mail-providers-dashboard) §10
  checks the region, the record and the policy.

### 1.9 The monitors

Every monitor is made in Better Stack's dashboard, which no file here can read, so this is what must
be true there, a check the owner makes in its list of monitors:

- **Three monitors watch production.**
  - **The landing page**, `https://frankfurtleague.de/`, fails where the edge, the connector or the
    frontend does. A page whose league read failed still answers 200, so it never sees a database
    outage.
  - **The readiness probe**, `GET https://frankfurtleague.de/api/system/is_ready`, fails where the
    backend does, the edge answering 503 for a backend that does not answer, and answers 503 where
    the backend reaches no database. Every page answers 200 even then, its error page streaming
    after the headers. It names the apex host and no trailing slash, which would redirect and read
    green, and asks with `GET`, a `HEAD` being answered 405
    (`fl_backend/app/api/system/router.py :: check_is_ready`). It asks no oftener than every two
    seconds, its location's zone allowing no more (§1.3).
  - **The heartbeat** fails where an hourly pass fails or none runs
    ([`runbooks.md`](runbooks.md#9-checking-that-the-hourly-passes-have-run) §9).
- **Every monitor alerts the owner's personal address, and nobody else.**
- **No alert reads a log line**
  ([`../logging.md`](../logging.md#where-the-logs-are-and-how-long-they-stay)).

## 3. Violation → remedy

A symptom only a development machine shows is in
[`scripts/README.md`](../../scripts/README.md#when-a-local-run-fails).

| Symptom                                                                                                  | Cause                                                                                                                                                                        | Remedy                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Invalid environment variables: <NAMES>` then no traffic                                                 | The startup gate                                                                                                                                                             | Fix those names in the `environment:` of a compose file, or `RESTORE_HOLD` in the root `.env`, then recreate that service ([`runbooks.md`](runbooks.md#16-the-secret-files) §16) |
| `Invalid secret files: <FILES>` then no traffic                                                          | A secret file is missing, or holds a value the gate refuses                                                                                                                  | Write the file named; its value is never printed                                                                                                                                 |
| `Unreadable secret files: <PATH> (<ERRNO>)` then no traffic                                              | The service's user cannot read the file or `SECRETS_DIR`: `EACCES` its owner or mode, `EISDIR` a directory at its path, `ENOENT` no directory, `ENOTDIR` a file in its place | Give it the user and mode §1.2 names, or write the file                                                                                                                          |
| The backend's `The environment could not be read: UnicodeDecodeError` then no traffic                    | A secret file holds bytes that are not UTF-8                                                                                                                                 | Write each secret file again as UTF-8; which one is not printed, since the error's text quotes it                                                                                |
| `docker compose` refuses: `deploy through scripts/ops/deploy.sh, which sets TAG`                         | No `.env` pins a tag in this checkout, and the shell names none                                                                                                              | On the server, deploy; to reach a build by hand, prefix the command with `TAG=sha-…` ([`runbooks.md`](runbooks.md#1-deploying-a-build-and-going-back-to-an-earlier-one) §1)      |
| A deploy reports live but the site is unreachable                                                        | nginx, or the connector in front of it                                                                                                                                       | `docker compose logs nginx`, then `docker compose logs cloudflared`                                                                                                              |
| No tunnel registers, or the connector restarts in a loop                                                 | The token file is missing, unreadable by uid 65532 or not this tunnel's, or the image the compose file pins cannot connect                                                   | `docker compose logs cloudflared`, then give the file the owner and mode §1.2 names, or [go back by hand](runbooks.md#going-back-by-hand)                                        |
| The tunnel is up and Cloudflare answers 502 or 1033                                                      | The dashboard routes a hostname to nothing, or to anything but `http://nginx:80` (§1.8)                                                                                      | Point both routes at `nginx:80` in the dashboard ([`runbooks.md`](runbooks.md#1-deploying-a-build-and-going-back-to-an-earlier-one) §1)                                          |
| An `up` fails: `Pool overlaps with other one on this address space`                                      | Another Docker network on this host holds `172.30.0.0/24`, which `docker-compose.yml` declares so the connector's address is fixed                                           | Remove or re-subnet the other network, never this one                                                                                                                            |
| A deploy fails: `nginx did not come up on this checkout's configuration`                                 | nginx refused at its start a configuration `nginx -t` passed, or its health check failed                                                                                     | `docker compose logs nginx`, then the ending [`runbooks.md`](runbooks.md#1-deploying-a-build-and-going-back-to-an-earlier-one) §1 names                                          |
| The publish job in `.github/workflows/verify.yml` fails at the push with `denied` or `permission_denied` | The package does not grant this repository's workflows write access                                                                                                          | Package settings → Manage Actions access → add this repository with the Write role, then re-run all jobs                                                                         |
| Container unhealthy, health log empty, `FailingStreak: 0`                                                | The app died before the first probe, usually on a setting or a secret file its boot refuses                                                                                  | `docker compose logs <service>`                                                                                                                                                  |
| A response without the security headers                                                                  | A `location` block set a header and dropped the inherited set                                                                                                                | Include `nginx/shared/security_headers.conf` in that block                                                                                                                       |
| A monitor alerts                                                                                         | What its monitor watches failed (§1.9)                                                                                                                                       | Do [`runbooks.md`](runbooks.md#22-when-a-monitor-alerts) §22                                                                                                                     |
| The uptime monitor 404s while the backend container reports healthy                                      | The monitor asks a probe's address that no exact location matches, so `location /` takes it and Next answers                                                                 | Point the monitor at `/api/system/is_ready` (§1.9)                                                                                                                               |
| Sign-in or a server action answers `429`                                                                 | Working as intended: one network spent its zone (§1.3)                                                                                                                       | Nothing: a retry passes once the zone refills                                                                                                                                    |
| Reference data stale after a hand edit                                                                   | Working as intended: a change no save makes clears no cached entry                                                                                                           | Wait out the lifetime ([`runbooks.md`](runbooks.md#20-after-a-hand-edit-in-mongodb) §20)                                                                                         |
| League table or fixtures stale after a season edit                                                       | Same cause: a season decides the default season and the points                                                                                                               | Same remedy                                                                                                                                                                      |

Why a remedy is what it is, where a phrase cannot say:

- **The tunnel's routes are dashboard state.** `docker compose logs cloudflared` names the origin
  the connector dialled, and nothing in this repository can change a route.
- **The stack's own subnet stays**: nginx trusts the connector by its fixed address in it (§1.3).
  `docker network inspect` finds the other network.
- **A refused request leaves a link's token in the address bar**, so the retry needs nothing typed
  again.

## 4. Known-open

Each gap is open, waiting on work, or accepted, with its reason.

- **A `sha-` tag can be pushed over by whoever can push to the repository**, and the deploy pulls by
  tag. Accepted while the owner alone can push.
- **Nothing announces that a season rollover is due.** Accepted: nothing in the running application
  watches the season clock. The trigger to revisit is a rollover actually missed, which serves last
  season silently.
