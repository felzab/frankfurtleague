# Ops — spec

**Scope:** `docker-compose*.yml`, `nginx/`, `scripts/`, both Dockerfiles, `.github/workflows/`

| Section                                                       | Answers                                                                 |
| ------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [1.1 Service inventory](#11-service-inventory)                | What runs in production, and what each service is trusted with          |
| [1.2 Mounts and secrets](#12-mounts-and-secrets)              | What the host provides, and who owns each secret file                   |
| [1.3 nginx routing](#13-nginx-routing)                        | Which location serves which path, and what meters it                    |
| [1.4 Security headers](#14-security-headers)                  | What is set, and why `'unsafe-inline'` survives                         |
| [1.5 The environments](#15-the-environments)                  | Which stack to reach for, and what each one's database holds            |
| [1.6 The verification gate](#16-the-verification-gate)        | Which scopes exist, what each runs, and the CI jobs that run them       |
| [1.7 Script conventions](#17-script-conventions)              | What a path says, what every script shares, and what its exit code says |
| [1.8 The edge's declared state](#18-the-edges-declared-state) | What is set at Cloudflare, which no file here can hold to it            |
| [1.9 The monitors](#19-the-monitors)                          | What watches the site from outside, and whom it alerts                  |
| [3. Violation → remedy](#3-violation--remedy)                 | A symptom, its cause, and what to do about it                           |
| [4. Known-open](#4-known-open)                                | The accepted gaps                                                       |

The procedures, the deploy among them, are in [`runbooks.md`](runbooks.md). **A section keeps its
number for good**, so a gap in the run above is a number no section holds, and a citation of a
section stays true.

---

## 1. Contract

### 1.1 Service inventory

**Production declares exactly four services, `frontend`, `backend`, `nginx` and `cloudflared`, and
none publishes a port**, so no database runs beside them
(`scripts/checks/check_compose_model.py :: production`, over `:: PRODUCTION_SERVICES`, both reading
the model `docker compose config` renders). `cloudflared` dials out to Cloudflare and carries every
request back to nginx over `frankfurtleague-net`. It holds the static address `172.30.0.250` there,
because `nginx/shared/http.conf` trusts it by address (§1.3). It reads its credential with
`--token-file`, which no process listing and no `docker inspect` shows. The tunnel's public
hostnames and its origin are dashboard state (§1.8).

**The connector reaches nginx and nothing else.** nginx alone joins both `frankfurtleague-net`,
which it shares with the connector, and `frankfurtleague-app`, which it shares with `frontend` and
`backend`, in both stacks (`scripts/checks/check_compose_model.py :: networks`). A dashboard origin
naming `backend:8000` therefore resolves to nothing, where on one network it would publish the whole
API past nginx.

**Each service's image, resource limits and healthcheck are `docker-compose.yml`'s own**, every
healthcheck on one set of timings (`docker-compose.yml :: x-healthcheck-timing`):

- `frontend`: Node answers a `HEAD` of `/favicon.ico`, which renders no route and reads no backend.
- `backend`: `/api/system/is_live`, which reads no database.
- `nginx`: `curl` asks `127.0.0.1` with a `Host` no server block names, which the catch-all block
  answers `421` in every edge, and any answer is healthy, so the probe reaches neither upstream.
- `cloudflared`: `cloudflared tunnel ready`, healthy while the connector holds a connection to
  Cloudflare, so a refused token restarting in a loop is never counted healthy. It starts once nginx
  is healthy.

**The frontend and the backend run under Docker's init** (`init: true`), in both stacks, and neither
image carries an init of its own.

**Every image this repository does not build is pinned by tag and digest** (`name:tag@sha256:…`):
each Dockerfile's `FROM`, each compose file's `image:`, and the two images
`.github/workflows/verify.yml` runs. A pull fetches the digest, so a tag rebuilt upstream changes
nothing here until a pull request moves it. **Each tag names the exact release its digest is**,
since a series tag (`mongo:8`) is a label no reader can hold to one release. Dependabot compares the
tag to propose the next pair, in both Dockerfiles, both compose files and
`scripts/gate/tools.Dockerfile`; the two workflow pins `.github/dependabot.yml` lists move by hand,
no ecosystem reading a step's string.

- **The gate's linters are pinned in `scripts/gate/tools.Dockerfile` alone**, never built: one
  `FROM` line each for shellcheck, actionlint and lychee, which `scripts/gate/selfcheck.sh` and
  `scripts/gate/verify.sh` read by its stage name and run.
- **Both database test tiers run the local stack's own mongo**, reading it from
  `docker-compose.local.yml`'s one `mongo` line.

`scripts/tests/test_image_pins.py` holds every reference to that form. **That mongo stays in the
release series the managed cluster runs**, so no test passes on a feature production lacks:
`.github/dependabot.yml` proposes no later series, and a move of the cluster moves the one pin by
hand.

**The toolchain an image bakes in is the one the checkout declares**, so what CI tested is what
production runs:

- the frontend base's Node is the exact release `fl_frontend/package.json :: devEngines` names,
  which `pnpm/setup` installs for every CI job and `fl_frontend/pnpm-lock.yaml` records;
- the backend base's Python lies inside the series `fl_backend/.python-version` pins, which every CI
  job's interpreter comes from;
- the backend image's uv is the release CI installs, which
  `.github/actions/backend-toolchain/action.yml` reads off that image's `FROM` line.

Dependabot's `docker` ecosystem moves a tag alone, so its pull request for a new Node release is
refused by `scripts/tests/test_image_pins.py` until the pin moves on the same branch. **Its pull
request for a new uv is the whole change, and meets no wait**: CI reads the one line it moves, and
`ghcr.io` publishes no date, so the ecosystem's cooldown holds nothing back.

**`orval` is pinned exactly** (`fl_frontend/package.json`): a generator release can change the
generated client, so a bump is its own change, regenerated in the same pull request.

**The digest alone decides what runs, and nothing checks the tag against it.** An official image is
rebuilt under the same tags whenever its own base is refreshed
([the Official Images FAQ](https://github.com/docker-library/faq/blob/ce1a70af72a522f8638d6bffd930ef3252de7837/README.md#why-does-my-security-scanner-show-that-an-image-has-cves),
read 2026-09-25), so a correct pin's digest and its tag's current one routinely differ. A hand edit
moving one without the other goes unnoticed.

**A recreated nginx needs no connector restart.** The connector resolves its origin on every new
connection and holds no address between them, so only the sockets it had pooled to the old container
fail, once each. This was read from cloudflared's source at an earlier pin, 2026-09-07; nothing here
observes it.

**Every service restarts `unless-stopped` and logs to the host's journal**, each line tagged with
its container's name (`docker-compose.yml :: x-logging`). The journal's age limit is a host setting
([`runbooks.md`](runbooks.md) §7), whose values a deploy checks before its pull
([`runbooks.md`](runbooks.md) §1).

**A stopped application container or nginx lets every request it accepted end inside its bound**
before the engine kills it, `docker-compose.yml`'s `stop_grace_period` set against each bound:

- the backend's, through `fl_backend/Dockerfile`'s `CMD`, which
  `fl_backend/tests/core/test_request_deadline.py :: TestAStoppedContainerOutlastsEveryRequest`
  holds;
- the frontend's, and the work behind each answer but the mail drain, against
  `fl_frontend/src/core/requestScope.ts :: REQUEST_DEADLINE_MS` and `:: AFTER_RESPONSE_DEADLINE_MS`,
  which nothing holds;
- nginx's, against `fl_frontend/src/core/requestScope.ts :: REQUEST_DEADLINE_MS`, since nginx's
  graceful stop waits for each request it is proxying, which nothing holds.

**Every service drops every capability and runs under `no-new-privileges:true`, and nginx alone adds
any back**: three, each one its master, starting as root, fails to start without. `CHOWN` hands the
workers their temp directories, and `SETUID` and `SETGID` make the workers their own user.
`NET_BIND_SERVICE` is not among them: a container's `net.ipv4.ip_unprivileged_port_start` is 0,
which lets every user bind below 1024 (read 2026-09-27, on engine 29.8.0).
`scripts/checks/check_compose_model.py :: privileges` holds both stacks to this, and
`scripts/checks/edge_test.py` starts nginx with what the model grants, which proves the three
enough.

**Traffic between containers is plain HTTP**, the admin key and the actor headers among it: it
crosses `frankfurtleague-app`, a bridge on one host, and with `NET_RAW` in no container none can
read it.

**The frontend container also runs the background jobs, from one scheduler.**
`fl_frontend/src/instrumentationNode.ts :: registerOnNode` arms
`fl_frontend/src/scheduler.ts :: armScheduler` under a production build, which runs one pass a
minute after start and then hourly, in the process that serves the site. A pass runs each job in
turn:

- the retention sweep over the seasons
  (`fl_frontend/src/features/saisons/sweep.ts :: runSaisonSweep`);
- the address changes (`fl_frontend/src/features/address-change/sweep.ts :: runAddressChangeSweep`);
- the referee entries' lapse
  (`fl_frontend/src/features/schiedsrichter/sweep.ts :: runSchiedsrichterSweep`);
- the account sweep, which also deletes the passkeys of every address holding no grant, save one
  whose account an address change still owes to carry
  (`fl_frontend/src/features/account/sweep.ts :: runAccountSweep`);
- the pupils' deletion (`fl_frontend/src/features/spieler/sweep.ts :: runErasureSweep`);
- the fixture confirmations
  (`fl_frontend/src/features/spielbestaetigungen/sweep.ts :: runSpielbestaetigungSweep`);
- the handover pass (`fl_frontend/src/features/grants/sweep.ts :: runHandoverPass`).

Then the Postausgang's drain (`fl_frontend/src/core/mail/mail.ts :: drainOutbox`) sends what they
owed; a write that owes a mail drains at once besides. **No switch holds one job back**: every job
runs wherever a production build runs, the local stack included. **`RESTORE_HOLD=on` in the `.env`
beside the compose file holds them all**, which `docker-compose.yml` hands the frontend and a
deploy's pin keeps (`scripts/ops/deploy.sh :: pin`), while the data is not yet what the jobs may act
on: after a migration until its read-back, and during a restore ([`runbooks.md`](runbooks.md) §2,
§13). Read once at the boot, it arms no pass and makes a write's drain send nothing
(`fl_frontend/src/core/afterResponse.ts :: drainSoon`), the mail waiting in the Postausgang.

Production declares no replicas, so one process arms one timer with no lease. Each hour runs its
pass whether or not the previous one has finished, save the drain: one runs at a time, and a later
pass's waits until it settles (`fl_frontend/src/core/mail/mail.ts :: drainOutbox`). Nothing refuses
a `deploy.replicas`. Every job selects on dates, lapses or season statuses and is idempotent, so a
redeploy, a restart, a missed hour and a pass beside a slow one each cost nothing, and a job that
throws stops none of the others. The deletion notice is idempotent to one floor: a crash between a
delivery and its stamp repeats that one notice once. The backend judges each pupil of a deletion
again in a transaction of their own, and the account sweep counts an account already gone as such.

**After every pass the scheduler pings Better Stack's heartbeat**, at the address
`secrets/betterstack_heartbeat_url` holds. It appends `/fail` and names each job where a job threw,
left owed deletions or erasures, or the drain gave a mail up. The monitor alerts on a failed ping
and on a missing one ([`runbooks.md`](runbooks.md) §9). The ping never fails the pass.

### 1.2 Mounts and secrets

| Host path                       | Container path        | Mode      |
| ------------------------------- | --------------------- | --------- |
| `./nginx/prod`                  | `/etc/nginx/conf.d`   | read-only |
| `./nginx/shared`                | `/etc/nginx/shared`   | read-only |
| `./secrets/<name>`, each secret | `/run/secrets/<name>` | read-only |

**Each must exist before the stack starts.** Docker mounts a missing directory empty, so nginx
serves none of this site or refuses its includes. A missing secret file fails that service's start,
which the deploy's wait reports. **A secret file readable beyond its holders boots normally, and
nothing reports it**: the table below is the record of each file's owner and mode.

**A refusal at the boot names the failing variables or secret files, or a failure type, and never a
value**: the backend's `fl_backend/app/core/config.py :: get_config`, which
`fl_backend/tests/core/test_config.py` holds, and the frontend's
`fl_frontend/src/core/config.ts :: refuseInvalidEnvironment`, which
`fl_frontend/src/core/config.test.ts` holds, and `:: refuseUnreadableSecretFiles`, which nothing
holds.

**nginx's configuration is mounted as directories, never as a file**, in both stacks
(`scripts/checks/check_compose_model.py :: edge_mounts`). A bind-mounted file stays the inode it was
created with, and a `git pull` writes a changed file as a new one, so a running container mounting
the file would test the old one. A directory mount shows what the checkout holds, which the deploy's
`nginx -t` tests in the running container before the deploy recreates nginx on it
([`runbooks.md`](runbooks.md) §1).

**Every credential the stack holds is a Compose file secret, and none is an environment variable**:
`docker inspect` prints a container's environment, and never the contents of a mount. Each file has
one name on the host and at `/run/secrets/`, so the two database logins are two files. Who holds
which is `scripts/checks/check_compose_model.py :: SECRET_HOLDERS`, to which `:: secret_holders`
holds every service, `:: secrets_directory` holds each secret to its own file under `secrets/`, and
`:: moved_names` refuses an environment variable naming what a secret file holds, in any letter
case. **`./secrets/` is `.gitignore`d**, which keeps the credentials uncommittable from a checkout
that has to hold them.

**Compose mounts a file secret as a bind mount and ignores its `uid`, `gid` and `mode`**, so the
host file's own owner and mode are what the container sees (Docker's Compose file reference,
`services` · `secrets`, read 2026-09-27). Each file therefore belongs to the user that reads it:

| Files                                                                                                                                  | Owner                            | Mode  |
| -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ----- |
| `tunnel_token`                                                                                                                         | uid and gid 65532, the connector | `400` |
| `frontend_mongodb_uri`, `auth_secret`, `auth_resend_key`, `resend_webhook_secret`, `turnstile_secret_key`, `betterstack_heartbeat_url` | uid and gid 1001, the frontend   | `400` |
| `backend_mongodb_uri`                                                                                                                  | uid and gid 1002, the backend    | `400` |
| `internal_api_key_base`, `internal_api_key_system`, `internal_api_key_admin`                                                           | root, group 1003                 | `440` |

**The three internal keys are one file each, read by both application services**, which run as
different users: both take group 1003 through `group_add`, the documented answer for containers of
different users sharing one file, so neither service's copy can drift from the other's. A file
readable by the wrong user leaves that service refusing to boot, and the connector restarting in a
loop.

**A key is 64 printable ASCII characters without the space**, and both sides refuse to boot on any
other (`fl_frontend/src/core/config.ts :: INTERNAL_API_KEY` and
`fl_backend/app/core/config.py :: INTERNAL_API_KEY_CHARACTERS`): `secrets.compare_digest` raises on
anything else, so a key outside the class would otherwise answer every internal request 500. Its
file is its only reader, so `"`, `#`, `$`, `'`, `\` and the backtick are part of the class. A key
from `openssl rand -hex 32`, as [`runbooks.md`](runbooks.md) §16 generates one, is one every build
takes.

**The three keys differ from one another**: two tiers holding one key are one tier, every holder of
the lower key reaching the other's routes. The backend refuses to boot where two hold one value,
naming the later file of the pair in the order base, system, admin.

**`internal_api_key_admin` is what names an actor**: the backend believes the actor headers on a
request carrying it (`fl_backend/app/core/security.py :: get_session_actor`), so its holders are the
two application services alone, and only the private network reaches the backend
([`runbooks.md`](runbooks.md) §16).

### 1.3 nginx routing

Both edges serve `nginx/shared/site.conf`, wrapped by `nginx/prod/prod.conf` for production and
`nginx/local/local.conf` for the local stack. nginx picks an exact match first and then the longest
prefix; order in the file decides nothing.

| Location                            | Upstream                     | Meter                 | Body cap |
| ----------------------------------- | ---------------------------- | --------------------- | -------- |
| `= /signin/continue`                | `frontend`                   | `authapi`             | 1m       |
| `= /api/client-error`               | `frontend`                   | `form`                | 32k      |
| `= /api/csp-report`                 | `frontend`                   | `cspreport`           | 128k     |
| `= /api/auth/sign-in/email-otp`     | `frontend`                   | `authapi`, and `form` | 8k       |
| `= /api/mail/delivery`              | `frontend`                   | none                  | 8k       |
| `/api/auth/`                        | `frontend`                   | `authapi`             | 1m       |
| `= /api/auth` and `= /_next/static` | none, the edge answers `404` | none                  | —        |
| `= /api/system/is_ready`            | `backend`                    | `authapi`             | 1m       |
| `/_next/static/`                    | `frontend`                   | `action`              | 1m       |
| `/confirm/`                         | `frontend`                   | `action`              | 1m       |
| `= /registrierung` and `= /erasure` | `frontend`                   | `action`              | 1m       |
| `= /confirm`                        | `frontend`                   | `action`              | 1m       |
| `/`                                 | `frontend`                   | `action`              | 1m       |

**The four zones each price one kind of work, per visitor network** (`nginx/shared/http.conf`):

- `form`, 6 a minute, POST alone: the two public writes a route handler answers, a typed sign-in
  code's check and a crash report.
- `cspreport`, 30 a minute, POST alone: the trial policy's reports (§1.4). They stay off `form`
  because Safari and older browsers post one report per violation, so a page's reports would refuse
  a typed code, and `scripts/checks/edge_test.py` holds the code check answering after a flood of
  reports.
- `authapi`, 30 a minute, every method: the sign-in library's routes, its landing and the readiness
  probe, each reading a database. The code check spends it too, so a GET there meets a meter.
- `action`, 60 a minute, POST alone: every POST to a location naming it, none a route handler's,
  which Next runs as a server action whatever its headers, or refuses. Every other method's key is
  empty, so it meters no page load or asset. No location raises its burst, which would raise every
  action's ceiling, the sign-in's among them.

**Every refusal is a `429`**, so one access line's `status` means the same thing whichever zone
refused. `scripts/checks/edge_test.py` drives each past the figure it reads off the configuration it
judges.

**`$remote_addr` is the visitor rather than the connector**: nginx takes `CF-Connecting-IP` from the
one address it trusts, the connector's, and from nothing else
(`nginx/shared/http.conf :: set_real_ip_from`), which
`scripts/checks/check_compose_model.py :: trusted_connector` holds, in both edges, to the address
the rendered model gives the connector. Cloudflare's published ranges could never serve here, being
every customer's egress rather than this account's. Where the header is absent or does not parse,
the connector's own address stands, and every visitor shares one key.

**The key is a network rather than an address**: the whole address on IPv4 and the /64 on IPv6
(`nginx/shared/http.conf :: map $remote_addr $client_net`), since a /64 is the smallest block anyone
is allocated.

**No page load meets a meter at this edge, a link page's included, but the sign-in's landing**: a
zone keyed on every request would stall page loads, so one network fetching pages fast shows as a
slow site for as long as it lasts.

**A link page's location writes no error line at all** (`error_log /dev/null`), its frontend failing
included, which `scripts/checks/edge_test.py` holds. nginx writes every error line with the request
line whole, the query and the referrer with it, and the open-source build has no switch over what a
line carries, so a failing frontend or a body past the cap would write a live token. Its access line
still carries the path, the status, both durations and the trace id. **A refusal writes no error
line anywhere**, `limit_req_log_level` sitting below the error log's own level. **Every other error
line repeats its request line**, an upstream failure's among them.

**`/confirm/` is a prefix because every page under it is a link page** or the done page its answer
leads to, so a page added there writes no error line the day it exists; a link page anywhere else
needs an exact match, as `/registrierung` and `/erasure` have.
`fl_frontend/src/core/mailedLink.ts :: MAILED_LINK_PAGES` names the link pages, and nothing compares
it with nginx's locations.

**Every route handler is accounted for against these locations, public or not**
(`scripts/checks/check_public_routes.py`): an exact match metering it, a prefix recorded at
`:: REASONS`, or a handler recorded unmetered at `:: UNMETERED`. No predicate selects the public
handlers, since nothing a handler imports or exports says whether it answers a stranger. A handler
under a dynamic segment is unmeterable unless a prefix covers it. Next's code-generated metadata
routes are accounted for at `:: METADATA` and reach Next through `location /`.

**The body cap is nginx's default 1m wherever no location sets one**, which is Next's own bound on a
server action's body (`serverActions.bodySizeLimit`, left at its default in
`fl_frontend/next.config.ts`). A server action is posted at any path, so the bound holds everywhere.
A route handler bounding its body tighter takes its own cap at its location, its reason at the line.

**Every `429` the edge answers itself is one ASCII sentence under exactly
`Content-Type: text/plain`, but a page load's.** The server block's `error_page 429` sends a refusal
by what the request asks for (`nginx/shared/http.conf :: $edge_refusal_target`): a request naming
`text/html` gets a plain page with its way back to the site, in the browser's own colours
(`color-scheme: light dark`) and written inline in `nginx/shared/site.conf`, and anything else the
sentence. Next hands a server action's caller a failed answer's body as the error only under exactly
that type, and the frontend reads the sentence as a press that wrote nothing
(`fl_frontend/src/kit/edgeRefusal.ts`); a `charset` would make every refused press read as an
unclear save. Cloudflare's tunnel hands both answers on unchanged, as refused requests showed on
2026-11-29: the sentence under exactly `Content-Type: text/plain`, and the page under
`text/html; charset=utf-8`, each with the edge's own status and body.

**Every upstream failure nginx raises itself leaves as a `503` with the edge's outage page**
(`error_page 502 504 =503 @edge_outage_page`, inline beside the 429 page): a connection refused or
closed unanswered, a name Docker's DNS no longer holds, or an answer past nginx's wait. Cloudflare
passes a `503`'s body on, where it would replace a `502` or a `504` with its own page. An upstream's
own answer passes as sent, so the readiness probe's `503` reaches its monitor as the backend wrote
it.

**The edge reaches each upstream by its service name as it serves**, never by an address read at
load: each `proxy_pass` names a variable, and nginx asks Docker's DNS again once its answer is ten
seconds old (`nginx/shared/http.conf :: resolver`), which
`scripts/checks/check_compose_model.py :: upstreams` holds in both edges. A recreated container
comes back at another address with no reload; until the cached answer lapses, a request sent to the
old address is answered with the outage page.

**Every `/api/...` path but the readiness probe and `/api/auth` itself reaches Next**, some through
a location naming it and the rest through `location /`, which answers Next's 404 where nothing
routes the path, and the edge answers `/api/auth` itself with its own `404`.

### 1.4 Security headers

Every response carries six, each sent with `always`, from `nginx/shared/security_headers.conf`:

- `Strict-Transport-Security`, two years with `includeSubDomains` and no `preload`
- `X-Content-Type-Options`
- `Referrer-Policy`, `strict-origin` on every response, so a page hands on its origin and never its
  address, a mailed link's token among it
- `Content-Security-Policy`
- `Content-Security-Policy-Report-Only`, the directives on trial: `script-src-attr 'none'`,
  `img-src 'self'`, `font-src 'self'` and `frame-src https://challenges.cloudflare.com`
- `Reporting-Endpoints`, the trial's one endpoint, `csp`, at `/api/csp-report`

**The policy is written once.** `nginx/shared/site.conf` includes the file at server level and again
in each location adding a header of its own, because `add_header` in a location replaces the
inherited set, and `nginx/prod/prod.conf`'s www redirect includes it too. The file also drops an
upstream's copy of each of the six, so a response carries the edge's alone and never a second
policy, enforced or reported. `scripts/checks/edge_test.py` asks every location and the www redirect
for each header, and compares its value with the file's.

**The Report-Only policy is a trial of narrower directives**, reported rather than enforced, so what
each would block is read before the enforced policy takes it. The browser posts each violation to
`/api/csp-report`, whose log line
[`logging/overview.md`](../logging/overview.md#what-the-trial-policy-would-block) describes. The
trial ends with the commit that moves the directives its reports show safe into the enforced policy,
which removes the Report-Only header, `Reporting-Endpoints` and the route.

**`frame-ancestors 'none'` is the one framing rule.** CSP3 has it override `X-Frame-Options`, which
a browser enforcing the policy ignores, so the edge sends no `X-Frame-Options`.

**The one enforced policy keeps `'unsafe-inline'` on `script-src`, because Next cannot put a nonce
or a hash on the inline hydration scripts of a prerendered shell**, and every page here is one
(`cacheComponents` in `fl_frontend/next.config.ts`). Next's guide calls Partial Prerendering, which
`cacheComponents` turns on, "incompatible" with a nonce-based CSP, and its experimental SRI puts
`integrity` on script files alone: the installed release's copy,
`fl_frontend/node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md`, and a Next
maintainer's open correction to it, <https://github.com/vercel/next.js/pull/96281>, both read
2026-09-25. A nonce for the stream beside build-time hashes for the shell and `'self'` for its
chunks would cover every script, and is refused: three mechanisms is a patchwork rather than a rule.
The compensating control is the `react/no-danger` rule in `fl_frontend/eslint.config.mjs`, which
keeps every HTML sink out of the application, run by an eslint whose line takes no further fix
([#236](https://github.com/felzab/frankfurtleague/issues/236)). **Revisit when the application
renders user-supplied markup, or when Next ships inline-script hashing that covers prerendered
shells**, and at the first, reconsider the policy, never the lint rule.

**`style-src` keeps `'unsafe-inline'` too, because two libraries every page loads inject a `<style>`
element at runtime**: React Aria's `usePress` adds its touch rule, which spares a tap the browser's
double-tap-zoom delay, and `next-themes` adds the rule that suspends transitions while it applies
the theme. Several components also set a runtime-computed inline `style` attribute, for which CSP
offers no nonce or hash. A strict `style-src 'self'` drops both elements with nothing visibly broken
and logs a violation on every page, and Next's own `_global-error` fallback would render unstyled. A
nonce is refused (2026-10-28): both libraries take it from a per-request value, which a prerendered
shell cannot carry. So is a hash of their style text, which changes with each library's release.

**Cloudflare's `https://challenges.cloudflare.com` stands in `script-src` and in `frame-src`, and in
no other directive**, the trial's `frame-src` naming it alone: the bot check on the sign-in and the
two public forms loads its script from there and renders its widget in a frame of that origin.
`scripts/checks/edge_test.py` fails a policy losing it from `frame-src`, and a journey fails on the
violation a policy losing it from `script-src` raises. A trial policy losing it would block nothing,
and its reports would show the loss. Cloudflare's own list for the check adds `connect-src 'self'`
for pre-clearance alone, which the widget does not use
(<https://developers.cloudflare.com/turnstile/reference/content-security-policy/>, read 2026-10-04).

**The rest of the policy is load-bearing and does not depend on `script-src`:**
`frame-ancestors 'none'` blocks framing, `object-src 'none'` blocks plugin content,
`base-uri 'self'` blocks base-tag hijacking, and `form-action 'self'` blocks exfiltration through a
form post.

### 1.5 The environments

`scripts/README.md` lists the scripts; each script's own header carries its usage and prints it with
`--help`.

| Environment | What it is                                             | Database                                                                      | Entry point                    |
| ----------- | ------------------------------------------------------ | ----------------------------------------------------------------------------- | ------------------------------ |
| **local**   | the production images built from your tree, with nginx | its own, inside the stack (`docker-compose.local.yml :: mongo`)               | `./scripts/ops/local.sh`       |
| **e2e**     | the local stack again, for the Playwright journeys     | its own, with the made-up seed, new on every start (`docker-compose.e2e.yml`) | `./scripts/ops/local.sh --e2e` |
| **prod**    | published images on the server, never built there      | the managed cluster                                                           | `./scripts/ops/deploy.sh`      |

**local is the only place a packaging problem is visible before a deploy**: a missing standalone
file, a failing startup gate, a header nginx does not set. prod only pulls the images:
`docker-compose.yml` declares no `build:`, which nothing checks. `local.sh` refuses to start
anywhere but Windows, and `deploy.sh` anywhere but Linux.

**No service reads a settings file.** Every setting that is no secret is written in a compose file's
`environment:`, each with its reason at its key, and every credential is a file under `secrets/`
(§1.2):

| Service    | Setting              | Production's, in `docker-compose.yml` | The local stack's                        | Required |
| ---------- | -------------------- | ------------------------------------- | ---------------------------------------- | -------- |
| `frontend` | `APP_ENV`            | `production`                          | `local`                                  | yes      |
| `frontend` | `API_URL`            | the backend's service address         | production's                             | yes      |
| `frontend` | `AUTH_URL`           | the site's own origin                 | `http://localhost:3000`                  | yes      |
| `frontend` | `TURNSTILE_SITE_KEY` | the widget's site key                 | Cloudflare's published test key          | yes      |
| `frontend` | `RESTORE_HOLD`       | the root `.env`'s, else `off`         | production's                             | no       |
| `backend`  | `DB_BASE_NAME`       | the league's database                 | production's; the end-to-end stack's own | yes      |
| both       | `APP_VERSION`        | the image's build argument            | none                                     | no       |
| both       | `SECRETS_DIR`        | unset, so `/run/secrets`              | unset                                    | no       |

The schemas judging them at the boot are `fl_frontend/src/core/config.ts :: environment` and
`fl_backend/app/core/config.py :: BackendConfig`, and a setting added there is added here. **Each
stack writes the frontend's `APP_ENV` of its own**
(`scripts/checks/check_compose_model.py :: deployment_name`), since the name decides whether the
frontend mails anyone and which files its boot demands. **On the server, the `.env` beside the
compose file holds the deploy's pin and, during a hold, `RESTORE_HOLD`**
([`runbooks.md`](runbooks.md) §1). Compose reads it for every command, and refuses to parse
`docker-compose.yml` without a `TAG`.

**The local stack is `docker-compose.local.yml` merged over `docker-compose.yml`**, so only what the
override writes differs, and each difference is argued at its key. It builds both images from the
tree, adds a `mongo` service publishing 27017 on loopback, serves nginx on `127.0.0.1:3000`, never
starts the connector, and logs to `json-file`, Docker Desktop having no journald. Every port it and
the end-to-end stack publish binds loopback (`scripts/checks/check_compose_model.py :: local`).
**Both application services read its own database through one inline config**,
`docker-compose.local.yml :: local_mongodb_uri`, which names the stack's `mongo` and holds no
credential, so no machine needs a login to run it
(`scripts/checks/check_compose_model.py :: local_logins`). The database runs unauthenticated:
authentication on `--replSet` wants a keyfile whose permissions `mongod` checks, which a Windows
host does not reliably give it (`fl_backend/tests/conftest.py :: _replica_set_mongod`). It sets
`APP_ENV` to `local` and hands the frontend no key to the mail provider, so every mail lands in the
sink, `.tmp-mail/`, which each start empties of what earlier runs filed.

**The local database starts empty, and `--seed-made-up` fills it with the made-up league**
(`fl_backend/tests/made_up_seed.py`): three seasons, ten clubs, venues, referees and grants, every
one invented and every date relative to today, replacing the records of every collection of the
application database and leaving `auth` as it is. The people, clubs, fixtures and links the journeys
type stand in `fl_backend/tests/made_up_people.json`, which the seed writes them from. `--fresh`
deletes the volume, and the database with it.

**A seed is in place before anything renders a page**, so no empty read is cached. The made-up seed
runs inside the backend container, copied there with the tests' builders. **It writes only to the
database service the local and the end-to-end stacks each start and production lacks**:
`scripts/ops/made_up_seed.sh` refuses any stack not running that service, and the seed refuses any
server its settings name but that one, before it connects. **It writes a database nothing else
writes**: the frontend is the one other writer, the backend running no pass of its own, so
`scripts/ops/e2e_stack.sh` seeds before it starts the frontend, and `local.sh` stops the frontend
before each seed it loads. `scripts/tests/test_e2e_stack_script.py` holds the script's refusal of a
stack without that database behind a stand-in engine, and
`fl_backend/tests/core/test_made_up_seed.py`'s cases of `is_local_server` hold the seed's. It reads
every document through its record model before it empties anything, and loads once the backend's
boot has built every index; only then do the frontend and nginx start.

**The local stack starts with an empty `auth`, and a sign-in builds it.** The grants deciding which
administrator may sign in arrive with the made-up seed, so a `--fresh` stack admits nobody until one
is written, and anybody else is offered a sign-in only where the local backend holds records for
their address (`fl_frontend/src/core/signInGate.ts :: mayReceiveSignIn`). **A sign-in alone does not
reach `/admin` there**: the code stamps its session `code` where the admin guard wants `passkey`
(`fl_frontend/src/core/auth/guards.ts :: isAdminSession`), so `/signin/passkey` offers an enrolment
first, bound to this machine's own authenticator and to `localhost`, the relying party the local
`AUTH_URL` gives. Every machine, and every `--fresh`, enrols again.

**`./scripts/ops/local.sh --e2e` starts the end-to-end stack instead** (`docker-compose.e2e.yml`,
merged over the local stack's two files). **Its steps are `scripts/ops/e2e_stack.sh`'s**, which CI's
journeys raise the stack with too, since `local.sh` refuses Linux: `local.sh` has it build the
images, and CI loads the ones the `images` job built. The stack has:

- a Compose project of its own, `frankfurtleague-e2e`, so its volume and its sign-in store are never
  the local stack's;
- a database name of its own, `DB_BASE_NAME` in that file;
- its keys generated under `.tmp-e2e/` on every start rather than read from `secrets/`, readable by
  the containers' own users on a Linux runner;
- the made-up seed on an empty volume every start;
- the local edge with every rate limit counting and refusing nothing (`nginx/e2e/e2e.conf`), since
  every journey arrives from one address. `scripts/checks/edge_test.py` proves the limits instead.

Both stacks publish ports 3000 and 27017, so one runs at a time. `--e2e --down` deletes the volume
and `.tmp-e2e/`. The journeys run against it with `pnpm run e2e` in the `fl_frontend` of the
checkout that started it, which reads that checkout's `.tmp-e2e/`, or from another checkout with
`E2E_DIR` naming that folder (`fl_frontend/e2e/support/journey.ts :: E2E_DIR`).

**`--e2e --landing=<state>` re-seeds the running end-to-end stack with the landing in that state**,
one of `fl_backend/tests/made_up_seed.py :: LANDING_STATES`, the seed refusing any other: the seed
runs again with `SEED_LANDING` in the backend container's environment, and the frontend alone is
recreated, so no read of the earlier state stays cached. It builds nothing and keeps the stack's
keys, its sign-in store and its images, so sessions and passkeys survive it. It refuses with no
end-to-end stack running. The stack's name is every checkout's, and the frontend it recreates takes
the keys, the mail folder and the compose files of the checkout it runs in.

**The checkers are Python, and one kernel makes their answers comparable**,
`scripts/lib/checker_kernel.py` (§1.7). Each runs in the backend's virtualenv, the gate's and the
edge test's alike, whose interpreter `uv` holds to `fl_backend/pyproject.toml`'s `requires-python`.

**Registry pruning stays manual and optional**, a botched delete destroying the builds a hand
rollback pulls ([`runbooks.md`](runbooks.md) §1). When pruning, keep roughly the last five `sha-`
tags per package, never the one the server's `.env` pins, and never an **untagged version created
alongside a tag still in use**: BuildKit provenance attestations the tagged image references by
digest, so deleting one corrupts the tag it belongs to.

### 1.6 The verification gate

`./scripts/gate/verify.sh --help` lists the scopes and their flags; a bare run starts every scope
side by side and replays each one's output in the order below.

| Scope              | Runs                                                                                                                                                                                                          | Needs                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `--scripts`        | `selfcheck.sh`, `ruff` and `pyright` over the Python in `scripts/`, and the pytest suite in `scripts/tests/`                                                                                                  | the backend venv, `pytest` included; Docker for shellcheck and actionlint, at the images `scripts/gate/tools.Dockerfile` pins |
| `--docs`           | lychee, offline, over every link and fragment inside the repository                                                                                                                                           | Docker for lychee                                                                                                             |
| `--backend`        | `ruff`, `pyright`, `pytest` (default tier) and `deptry` over `app/`                                                                                                                                           | the backend venv                                                                                                              |
| `--format`         | Prettier in check mode over the whole repository, then markdownlint over every Markdown file, then no conflict marker, whitespace error or invisible character in any tracked file                            | pnpm install                                                                                                                  |
| `--frontend-units` | the unit tests `fl_frontend/package.json`'s `test` script finds under `fl_frontend/`                                                                                                                          | pnpm install                                                                                                                  |
| `--frontend`       | the peer and dedupe checks, `next typegen`, tsc, eslint and both knip runs                                                                                                                                    | pnpm install                                                                                                                  |
| `--ops`            | zizmor audits `.github/`; the three stacks parse; `check_compose_model.py` judges their models; `check_public_routes.py` accounts for every route; `edge_test.py` starts both edges and drives them           | Docker with its Compose plugin, refused at start-up without it, and the backend virtualenv with its dev group                 |
| `--db`             | the contract and its client generated into an ignored scratch folder and compared with the committed ones, `pytest -m db` over the backend and `pnpm run test:db` over `*.db.test.ts`, the three side by side | venv + pnpm install + Docker                                                                                                  |
| `--images`         | both images baked from `docker-bake.hcl`, CI's own definition, then what a build does not prove: `instrumentation.js` present, and neither image running as uid 0                                             | Docker                                                                                                                        |

**CI runs every scope on every event**, one job per scope in `.github/workflows/verify.yml`, each
running `./scripts/gate/verify.sh` with that scope's flag, and every job but the three below runs
one scope (`scripts/tests/test_gate_jobs.py`). Beside them:

- **`journeys`** runs the Playwright journeys against the end-to-end stack, raised from the images
  the `images` job built, in two legs, each on a runner and a stack of its own: `desktop` with
  `first-pass`, and `phone`. Together they run every project `fl_frontend/playwright.config.ts`
  defines, a setup project included, which the desktop leg holds by asking Playwright's `--list` for
  every leg's flags.
- **`verify`**, the required check, fails on a job that failed, was cancelled or was skipped, and on
  a job missing from its `needs:`.
- **`publish`**, on a push to `main` that `verify` passed, pushes both images the `images` job built
  and checked under their `sha-` tags, building nothing again. A change's read-back runs against
  production from the published image before the deploy that puts it live and again after it
  ([`runbooks.md`](runbooks.md) §2), and the deploy keeps the build before it to go back to.

**Every CI job that needs the backend virtualenv creates it through
`.github/actions/backend-toolchain/action.yml`**, on the uv the backend image copies in (§1.1).

**knip runs twice and refuses what nothing reads, then what only tests read**, so what a change
leaves unused is removed in that change. The default run (`fl_frontend/knip.json`) refuses a file,
an export or a dependency nothing imports, a test included. The production run
(`fl_frontend/knip.production.json`) drops the tests and refuses a file or an export no production
code reads. Each file names, beside each ignore, the reader knip cannot see. A configuration hint
fails the default run as a finding does. knip judges no hint in production mode, so a stale pattern
of the production file's own passes unseen.

**An editor formats earlier still**: `.vscode/settings.json` names the module, the configuration and
the ignore file the gate itself reads. `.editorconfig` carries the same conventions to the files
Prettier never opens, and stays clear of every setting `.prettierrc.json` decides.

**Every untracked file a run leaves is gitignored where it lands**, the caches of `tsc` and Prettier
among them. eslint runs uncached: its typed rules read other files' types, which its per-file cache
never keys on. **Outside CI `next typegen` installs as well as writes**: handed a missing
`typescript` or `@types/*` package, it adds it to `node_modules` rather than failing, where a runner
takes the refusing branch, keyed off Next's own `isCI`.

**One tracked file a gate run writes is not a formatter's doing**: `next typegen` rewrites
`fl_frontend/tsconfig.json` where a `compilerOptions` key is absent (Next's
`writeConfigurationDefaults`), and the change that meets the rewrite commits it, since CI judges the
file as rewritten rather than as committed.

**A manifest is compared against its lockfile once, in CI, before any scope reads the installed
tree**: `.github/actions/backend-toolchain/action.yml` syncs with `uv sync --locked` and
`.github/actions/frontend-toolchain/action.yml` installs from a frozen lockfile, each refusing a
lockfile its manifest has moved past. A local run holds the virtualenv to its lockfile alone
(`scripts/lib/_lib.sh :: require_synced_venv`).

**Nothing reads the diff to choose a scope**, so only a run of every scope is sure to cover a
change. A pull request is called ready to merge on CI's concluded checks of its last push, which run
every scope and the journeys; a local run naming its scopes is for iterating.

**The scripts scope lints and type-checks its own Python through configurations at the top of
`scripts/`**: a root configuration would become the nearest one for `fl_backend/` too, and a copy
inside one of the five directories would reach that directory alone. `scripts/ruff.toml` `extend`s
the backend's configuration and empties its banned list alone, whose bans guard the backend;
`scripts/pyrightconfig.json` pins no Python version, since the gate hands pyright the virtualenv's
interpreter to read it from (`--pythonpath`), where pyright alone would take the first `python` on
`PATH`. **A checker resolves `scripts/lib/` for itself**, each entry point inserting it at its own
top; `pyrightconfig.json`'s `extraPaths` lists that fact again for the type checker, and
`scripts/pytest.ini`'s `pythonpath` for the tests, which import a checker as the gate runs it.

**The ops scope exists because the compose files and the nginx configuration have no compiler.** A
parse sees no response, so `scripts/checks/edge_test.py`, a pytest module, starts the checkout's own
edges as the compose files start nginx, each mounting `nginx/local` or `nginx/prod` and
`nginx/shared` as directories, beside one stub container answering as both `frontend` and `backend`.
It fails a configuration either edge refuses to start on with nginx's own log, and grades what each
wrote, sent and answered:

- no mailed link's query in an access line, and every access line holding its request's trace id;
- a visitor's `traceparent` replaced;
- each security header sent once, as the file writes it;
- a link page writing no error line, its frontend failing included;
- the outage page for a failing frontend, as a `503`;
- production's block reaching the frontend by its service name;
- every zone refusing past its figure;
- every body cap, taking its figure and refusing a byte past it.

A run that judged nothing ends on pytest's 2, a refusal rather than a verdict (§1.7): any module
that fails to collect, a figure the parser cannot read among them, a model Compose cannot render, a
log line a case waits for that never comes, and a failing frontend that a request never reached.

`scripts/checks/check_compose_model.py` reads the models `docker compose config` renders:
production's alone and the merged local pair, each held to every rule of its `:: RULES`, which the
sections above name beside what each holds, and the end-to-end stack merged over that pair, held to
where it publishes, since it sets its own settings, keys and environment on purpose. A file it
cannot read, one that is not JSON, and an edge configuration that does not parse are each a refusal
rather than a verdict (§1.7); a model in a shape Compose never renders is a crash.

**The images scope exists because code that compiles can still fail to build inside the image**, or
be left out of the standalone output. Its frontend image runs the gate's one `next build`, which the
frontend scope does not repeat, so a run without the images scope builds no Next. **Both test tiers
run**: the `db`-marked tests need a real `mongod`, so they are a scope of their own.

### 1.7 Script conventions

Every script sources `scripts/lib/_lib.sh`, which applies strict mode, installs the error and
interrupt traps, and carries the guards and the output verbs below. A script resolves the repository
root itself, so it behaves the same from any working directory, and parses its arguments before any
environmental check, so a typo fails at once rather than after a Docker probe. Every script carries
git's executable bit, which `scripts/gate/selfcheck.sh` checks first.

**A path answers what a file is before the file is opened**: the directory names the category, the
prefix names the class, the stem names the subject, and the extension names the harness.

| Part        | Reads as                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------- |
| `check_`    | A checker: it judges one subject and exits on `scripts/lib/checker_kernel.py`'s contract    |
| `_`         | Sourced by another script and never run on its own                                          |
| no prefix   | Run directly, by a person, by CI or by another script as a subprocess                       |
| `.sh` `.py` | bash, and Python at the version `fl_backend/.python-version` pins: the backend virtualenv's |
| `.mjs`      | node, taken only where the subject needs a parser bash and Python do not have               |

Three names the scheme does not classify, so neither the `_` of a sourced script nor the bare name
of one run directly says what each is:

- `scripts/lib/checker_kernel.py`, which every checker imports;
- `scripts/lib/nginx_conf.py`, which the compose and route checkers and the edge test import;
- `scripts/checks/edge_test.py`, a pytest module the ops scope runs, never a script run directly.

**The output standard.** One vocabulary, one verb per meaning, and no script writes formatting of
its own:

| Verb          | Means                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------- |
| `section`     | Opens a phase group, closing the one before it, and one fold in the Actions log                       |
| `end_section` | Closes the open group without ending the run, for a line that belongs outside every fold              |
| `step`        | Opens a step and starts its timer                                                                     |
| `ok`          | The step passed, with the time it took, which outside a section shows from three seconds              |
| `info`        | Neutral detail                                                                                        |
| `warn`        | An advisory: a problem the run is meant to survive, on stderr                                         |
| `fail`        | A finding recorded, the run continuing, for a caller collecting several before it ends                |
| `die`         | A finding that ends the run, on stderr                                                                |
| `refuse`      | The check ran and its answer cannot stand as a verdict, so the run ends without one                   |
| `detail`      | Supporting output belonging to the line above it, from arguments or from stdin                        |
| `finish`      | Ends a run that reached its end: a table of its rows where it has several, then the closing statement |
| `add_row`     | Adds a row with no verdict to the closing table, for a unit run as a process of its own               |
| `end_row`     | Gives such a row its verdict, printing it as a line of the table the moment it arrives                |

| Helper         | Answers                                                                                                          |
| -------------- | ---------------------------------------------------------------------------------------------------------------- |
| `verbose`      | True where `--verbose` was passed; called bare in a condition, where a false answer is a status `set -e` acts on |
| `quietly`      | Runs a command with both streams captured into `QUIETLY_OUTPUT`, replayed only where the command fails           |
| `run_contract` | Runs a program on the exit contract and ends the run as it ended, on the call site's sentence for 1 and for 2    |
| `crash`        | Ends the run as a crash on a sentence naming the step of the script's own that could not be carried out          |
| `usage`        | Prints the calling script's own header block as its help, so a script's help cannot drift from the script        |

**A run has exactly one ending, and its exit code names which.** A caller that cannot tell "the
change needs work" from "the check never ran" acts on the wrong one.

| Ending        | Exit      | What it says                                                                           |
| ------------- | --------- | -------------------------------------------------------------------------------------- |
| `green`       | 0         | Everything that ran passed                                                             |
| `findings`    | 1         | The change needs work, and each finding names what, in the section it came from        |
| `refused`     | 2         | A check declined to judge its input, so nothing here stands as a verdict on the change |
| `crashed`     | 3 or more | The script itself failed, so nothing past that line ran                                |
| `interrupted` | 130       | Ctrl-C or a hangup: the sections that had opened are all there is, none a verdict      |

**The gate reads a tool's status as most tools write it**: 0 a pass, 1 what it found, 130 an
interrupt, and any other status a tool that never reached a verdict, a crash
(`scripts/gate/verify.sh :: verdict`). Where a tool writes them otherwise, a function of a few lines
beside its step turns its status into that reading: lychee's 2 and zizmor's 11 to 14 are findings
and their 1 a crash, git grep's match is the finding, `git diff --check` finds with 2, and tsc's 1
and 2 are a finding only beside an error at a file's line and column. Two readings sit in `verdict`
itself: pnpm answers 1 for a registry it could not reach as for a finding, so its
`ERR_PNPM_META_FETCH_FAIL`, `NO_OFFLINE_META` and `FETCH_<status>` codes are a refusal, and its
`ERR_PNPM_NO_SCRIPT`, where no tool ran, a crash.

**A refusal is the guards', the checkers' and the edge test's to raise.** A guard, a function of
`_lib.sh`'s Guards section asking one question of the machine (Docker answering, a plugin installed,
pnpm starting, the virtualenv synced), refuses on any failure. A checker of ours answers 2 for an
input it could not judge, on `scripts/lib/checker_kernel.py`'s scale, which fixes 0, 1, 2 and 3 in
one place and answers an exception escaping a checker 3; the gate reads that 2 as a refusal only
where a step names the program on this contract (`check --checker`), and a script calling another
reads it through `run_contract`. A checker that fails to import answers Python's own 1, a finding
with its traceback on screen, and the run is red either way. The made-up seed answers on the
checkers' scale, and so does `docker compose exec`, which runs it and answers its own failure 1. The
edge test answers on pytest's scale instead, whose 2 is also any module that fails to collect, so an
import it breaks reads as a refusal, its traceback on screen (§1.6).

**A command run bare is plain bash under strict mode**: any status but 0 is a crash through the
error trap, which names the line. Bash suspends `set -e` and that trap for every command a function
or a list runs as a condition, on either side but the last of `&&` and `||`, or after `!`, so a
function run there spells its every failure out, as `cmd || return 3` or
`cmd || crash "<sentence>"`.

**A run of several scopes ends on the class its scopes ended on**, each scope's own exit code
deciding its row and its count of findings filling the row's column alone: an interrupt first, then
a finding, a refusal and a crash. One map, `_lib.sh :: RANK_OF_CLASS`, ranks a class for the verbs
and for that table alike.

`deploy.sh` keeps the scale's meaning for a deploy: 1 a failed deploy, 2 a refusal and 3 or more a
step before the start that crashed. Its steps, and what each ending leaves standing, are
[`runbooks.md`](runbooks.md) §1's. **A deploy pins no build its last read finds with a service not
running and healthy, and a stopped one-off container names no service**:
`scripts/tests/test_deploy.py` holds both, running `deploy.sh` behind a stand-in engine, and no real
engine is driven.

**Colour is decided centrally, through `FL_GATE_COLOR` ahead of everything else**: the gate's own
variable, how `verify.sh` hands each scope's run its answer without exporting one every tool would
take as an instruction.

**`--verbose` streams each tool's own output instead of capturing it**, the one thing a captured run
cannot give back afterwards; `verify.sh` takes it.

### 1.8 The edge's declared state

Every setting below is made in the Cloudflare dashboard or the mail provider's, and no gate check,
deploy step or test here can read one: a change made there is invisible until something breaks.
[`overview.md`](overview.md#the-cloudflare-proxy) carries the performance settings that are
deliberately off.

- **A remotely managed tunnel is the only route to the origin**, its public hostnames
  `frankfurtleague.de` and `www.frankfurtleague.de`. Each routes to `http://nginx:80` over
  `frankfurtleague-net`, plain HTTP, since nginx holds no certificate and listens on port 80 alone
  (`nginx/prod/prod.conf`). **The dashboard is where its token is issued**, and the server holds the
  issued value at `./secrets/tunnel_token` (§1.2). Each hostname's DNS record is the tunnel's own,
  so the zone holds no record naming the origin's address.
- **No custom rule challenges a request**, the bot check being the site's own, inside its forms
  (below). A rule added may challenge a top-level navigation and never a server action's POST or an
  `/api/*` route. A server action is a `fetch()` POST carrying a `Next-Action` header, and a
  `fetch()` renders no interstitial: the challenge's HTML reaches React where a Flight stream was
  expected, and the throw lands on the error boundary before any application code runs. The browser
  posts an action to the address of the page it is on, and the action resolves from a process-wide
  module map with no reference to that address, so no path a rule matches singles one out. The edge
  meters an action wherever it lands (§1.3), a status code being an answer the caller can read. An
  `/api/*` route answers a `fetch()` or the mail provider, neither of which can pass a challenge.
- **Early Hints is on.** Cloudflare answers a page load with a `103` carrying the `Link` preloads
  the page's last answer sent, which Next writes for the self-hosted fonts and the stylesheet, so
  the browser fetches them while the page renders.
- **Email Address Obfuscation is off.** It rewrites every address in a page's HTML behind a decoding
  script Cloudflare injects, so a reader without JavaScript sees `[email protected]` where the
  league's address stands.
- **JavaScript Detections is off**, set through the API as `enable_js: false` in the zone's Bot
  Management configuration on 2026-12-02. The dashboard shows no switch for it, and it stood on with
  Bot Fight Mode off, injecting `/cdn-cgi/challenge-platform/scripts/jsd/main.js` into every HTML
  page, a script Cloudflare documents as issuing a `cf_clearance` cookie the privacy notice does not
  name
  (<https://developers.cloudflare.com/cloudflare-challenges/challenge-types/javascript-detections/>).
  **Bot Fight Mode is off and stays off**: under it, the same page says, JavaScript Detections is on
  and cannot be disabled. A `GET` of `/zones/<zone>/bot_management` answers the configuration as its
  `result`. To set `enable_js: false` again, `PUT` that whole `result` to the same path with
  `enable_js` alone changed, since Cloudflare's update page
  (<https://developers.cloudflare.com/api/resources/bot_management/methods/update/>) does not say
  that a field the body omits keeps its value. Leave out `stale_zone_configuration` and
  `using_latest_model`, which that page marks read-only.
- **Automatic HTTPS Rewrites is on**, as the owner confirmed on 2026-12-02. It rewrites `http://`
  addresses to `https://` in each page's answer
  (<https://developers.cloudflare.com/ssl/edge-certificates/additional-options/automatic-https-rewrites/>).
  Read live on 2026-12-02 at 21:50 CET: `/` and `/impressum` answered `Content-Encoding: zstd` with
  `cf-cache-status: DYNAMIC`, a `/_next/static` chunk gzip with `HIT`, and no page carried a script
  Cloudflare injects. What the edge does to each answer's encoding is
  [`overview.md`](overview.md#the-cloudflare-proxy)'s.
- **Cloudflare answers every plain-HTTP request itself** with a `301` to `https://` on the same host
  (observed 2026-10-20 as `Server: cloudflare` on that answer for both hostnames). Which setting
  answers is inferred rather than read: Always Use HTTPS fits, and a redirect rule would answer the
  same. A browser ignores HSTS sent over plain HTTP, so this redirect is what moves a first visit
  typed as `http://` onto HTTPS.
- **Cloudflare routes no mail.** The zone's MX records name Google Workspace, where the league's
  mailbox receives every message to a league address. The published privacy notice at `/datenschutz`
  names Google as that mailbox's processor, so a record moving the mail elsewhere changes that
  notice in the same step.
- **The AI-bot controls admit an agent and refuse a trainer**: AI training blocked, AI agents
  allowed, AI search allowed. An agent fetching a page for a person is a visitor; a crawler filling
  a training set is not.
- **The managed `robots.txt` declares the training opt-out**, switched on under the dashboard's
  "Enable Bot Preference Sync". Cloudflare prepends its list of AI-training crawlers to the origin's
  `/robots.txt`
  (<https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/>). The
  declaration has to come from that list, since `fl_frontend/src/app/robots.ts` writes one rule for
  every crawler alike. The block above enforces what this declares.
- **No cache rule caches an HTML page or an RSC response.** A save clears Next's own cache through
  its one tag, which reaches no copy held at the edge, so an edge copy would serve the page as it
  was before the save until its own lifetime ran out (Next's installed guide,
  `fl_frontend/node_modules/next/dist/docs/01-app/02-guides/cdn-caching.md`). The files under
  `/_next/static/` need no rule: Next names each by its content and sends it
  `public, max-age=31536000, immutable`. The check is the zone's list of cache rules, which holds
  none matching a page's path.
- **A Turnstile widget serves the bot check**, in Managed mode, on the hostname `frankfurtleague.de`
  alone, `www` redirecting before any form renders, with pre-clearance off. Its site key is the
  server's `TURNSTILE_SITE_KEY` and its secret `./secrets/turnstile_secret_key` (§1.2); that the
  widget shows only when Cloudflare asks for a click is the page's own `appearance`
  (`fl_frontend/src/kit/useBotCheck.tsx`), and the mode the dashboard's.
- **The mail provider's sending domain carries a delivery webhook**, whose endpoint the provider's
  dashboard holds, **and it points at production alone**: no other deployment holds the webhook's
  signing key (`fl_frontend/src/core/config.ts :: PRODUCTION_ONLY_REQUIRED`), so an endpoint aimed
  anywhere else has every event refused unverified.
- **The mail provider sends through its Forge engine, on a return-path record of its own**, with a
  DMARC policy that quarantines a failing mail; the domain's region, the record and the policy are
  each a check in [`runbooks.md`](runbooks.md#10-the-mail-providers-dashboard) §10, step 6.
  **Deleting the return-path record breaks the site's mail**: its SPF alignment and the provider's
  bounce handling rest on it. **SPF alignment stays relaxed**, the DMARC record carrying no `aspf`
  tag: the return path is a subdomain, so under strict alignment SPF would never align for the
  site's mail, and DMARC would rest on DKIM alone. The record names no report address, so the league
  learns of no mail failing it.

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
  - **The heartbeat** fails where an hourly pass fails or none runs ([`runbooks.md`](runbooks.md)
    §9).
- **Every monitor alerts the owner's personal address, and nobody else.**
- **No alert reads a log line**, and no hosted service receives one: the logs stay in the host's
  journal
  ([`../logging/overview.md`](../logging/overview.md#where-the-logs-are-and-how-long-they-stay)).

## 3. Violation → remedy

A symptom only a development machine shows is in
[`scripts/README.md`](../../scripts/README.md#when-a-local-run-fails).

| Symptom                                                                                                  | Cause                                                                                                                                         | Remedy                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Invalid environment variables: <NAMES>` then no traffic                                                 | The startup gate                                                                                                                              | Fix those names in the `environment:` of a compose file, or `RESTORE_HOLD` in the root `.env`, then recreate that service ([`runbooks.md`](runbooks.md) §16) |
| `Invalid secret files: <FILES>` then no traffic                                                          | A secret file is missing, or holds a value the gate refuses                                                                                   | Write the file named; its value is never printed                                                                                                             |
| `Unreadable secret files: <PATH> (<ERRNO>)` then no traffic                                              | The service's user cannot read the file or `SECRETS_DIR`: `EACCES` its owner or mode, `EISDIR` a directory at its path, `ENOENT` no directory | Give it the user and mode §1.2 names, or write the file                                                                                                      |
| The backend's `The environment could not be read: UnicodeDecodeError` then no traffic                    | A secret file holds bytes that are not UTF-8                                                                                                  | Write each secret file again as UTF-8; which one is not printed, since the error's text quotes it                                                            |
| `docker compose` refuses: `deploy through scripts/ops/deploy.sh, which sets TAG`                         | No `.env` pins a tag in this checkout, and the shell names none                                                                               | On the server, deploy; to reach a build by hand, prefix the command with `TAG=sha-…` ([`runbooks.md`](runbooks.md) §1)                                       |
| A deploy reports live but the site is unreachable                                                        | nginx, or the connector in front of it                                                                                                        | `docker compose logs nginx`, then `docker compose logs cloudflared`                                                                                          |
| No tunnel registers, or the connector restarts in a loop                                                 | The token file is missing, unreadable by uid 65532 or not this tunnel's, or the image the compose file pins cannot connect                    | `docker compose logs cloudflared`, then give the file the owner and mode §1.2 names, or [go back by hand](runbooks.md#going-back-by-hand)                    |
| The tunnel is up and Cloudflare answers 502 or 1033                                                      | The dashboard routes a hostname to nothing, or to anything but `http://nginx:80` (§1.8)                                                       | Point both routes at `nginx:80` in the dashboard ([`runbooks.md`](runbooks.md) §1)                                                                           |
| An `up` fails: `Pool overlaps with other one on this address space`                                      | Another Docker network on this host holds `172.30.0.0/24`, which `docker-compose.yml` declares so the connector's address is fixed            | Remove or re-subnet the other network, never this one                                                                                                        |
| A deploy fails: `nginx did not come up on this checkout's configuration`                                 | nginx refused at its start a configuration `nginx -t` passed, or its health check failed                                                      | `docker compose logs nginx`, then the ending [`runbooks.md`](runbooks.md) §1 names                                                                           |
| The publish job in `.github/workflows/verify.yml` fails at the push with `denied` or `permission_denied` | The package does not grant this repository's workflows write access                                                                           | Package settings → Manage Actions access → add this repository with the Write role, then re-run the job                                                      |
| Container unhealthy, health log empty, `FailingStreak: 0`                                                | The app died before the first probe, usually on a setting or a secret file its boot refuses                                                   | `docker compose logs <service>`                                                                                                                              |
| A response without the security headers                                                                  | A `location` block set a header and dropped the inherited set                                                                                 | Include `nginx/shared/security_headers.conf` in that block                                                                                                   |
| A monitor alerts                                                                                         | What its monitor watches failed (§1.9)                                                                                                        | Do [`runbooks.md`](runbooks.md#22-when-a-monitor-alerts) §22                                                                                                 |
| The uptime monitor 404s while the backend container reports healthy                                      | The monitor asks a probe's address that no exact location matches, so `location /` takes it and Next answers                                  | Point the monitor at `/api/system/is_ready` (§1.9)                                                                                                           |
| Uptime monitor shows green during a backend outage                                                       | The error page streams after headers, so the edge status is 200                                                                               | Monitor the readiness probe (§1.9)                                                                                                                           |
| Sign-in or a server action answers `429`                                                                 | Working as intended: one network spent its zone (§1.3)                                                                                        | Nothing: a retry passes once the zone refills                                                                                                                |
| Reference data stale after a hand edit                                                                   | Working as intended: a change no save makes clears no cached entry                                                                            | Wait out the lifetime ([`runbooks.md`](runbooks.md) §20)                                                                                                     |
| League table or fixtures stale after a season edit                                                       | Same cause: a season decides the default season and the points                                                                                | Same remedy                                                                                                                                                  |

Why a remedy is what it is, where a phrase cannot say:

- **The tunnel's routes are dashboard state.** `docker compose logs cloudflared` names the origin
  the connector dialled, and nothing in this repository can change a route.
- **The stack's own subnet stays**: nginx trusts the connector by its fixed address in it (§1.3).
  `docker network inspect` finds the other network.
- **A refused request leaves a link's token in the address bar**, so the retry needs nothing typed
  again.
- **A cached entry outlives a hand edit**: the first visit a minute past its fill still gets it, and
  one nobody visits expires after an hour (`cacheLife("minutes")`).

## 4. Known-open

Each gap is open, waiting on work, or accepted, with its reason.

- **A deploy's verdict reads no page.** Accepted: health is each container's healthcheck, nginx's
  included, so a site whose every page errors can pass ([`runbooks.md`](runbooks.md) §1).
- **Going back moves the images alone.** Accepted: going back is a deploy of the earlier build's
  tag, which leaves the compose file and `nginx/` as pulled, so the newer configuration fronts the
  older build wherever nginx loads it: a start that recreated nginx, that deploy's restart of nginx,
  and any later restart.
- **A `sha-` tag can be pushed over by whoever can push to the repository**, and the deploy pulls by
  tag. Accepted while the owner alone can push: on the day a second person can, the publish job
  attests each image it pushes (`actions/attest-build-provenance`), and the deploy refuses an image
  whose attestation does not name `.github/workflows/verify.yml` on `refs/heads/main` and pulls by
  the verified digest.
- **Revoking admin access ends no session.** Accepted: both processes read the grant on every
  request, so a revoked one admits nothing from the next and nothing restarts.
- **Nothing announces that a season rollover is due.** Accepted: nothing in the running application
  watches the season clock. The trigger to revisit is a rollover actually missed, which serves last
  season silently.
- **CI's Python can be another patch release than the image's.** Accepted: uv takes every CI job's
  interpreter from the series `fl_backend/.python-version` names, while the image holds the release
  its tag names until Dependabot moves it.
- **A runtime's security release waits for Dependabot's schedule.** Accepted: Dependabot has no
  base-image security updates, so a Node or Python fix waits for the weekly run and cooldown, eight
  days at worst.
- **A schema read only through `typeof`, or parsed only by tests, passes both knip runs.** Accepted:
  the default run refuses an exported schema nothing imports, but three shapes pass both runs: a
  module-local schema named only in `typeof`, a schema only tests parse with, and a schema imported
  elsewhere only for `typeof`. No knip option or installed lint rule tells a `typeof` reference from
  a runtime read, and the knip setting that comes closest would refuse the exports kept for their
  tests while catching no schema the tree holds, so reading alone finds one.
