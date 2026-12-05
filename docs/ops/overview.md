# Ops — overview

**Scope:** `docker-compose*.yml`, `nginx/`, `scripts/`, both Dockerfiles

Four containers on one host, reached through a tunnel connector rather than a published port and
deployed by pulling the images CI published. There is no orchestrator and no build on the server —
deliberately, because a server that builds is a server that can fail a build.

## How it is organised

```mermaid
graph TB
    internet["Internet"]
    cf["Cloudflare<br/>proxy — terminates public TLS"]

    subgraph edgenet["Docker network: frankfurtleague-net"]
        connector["cloudflared<br/>dials out; the host publishes nothing"]
    end

    nginx["nginx<br/>:80, on both networks and no host port"]

    subgraph appnet["Docker network: frankfurtleague-app"]
        fe["frontend :3000<br/>Next.js standalone, user nextjs"]
        be["backend :8000<br/>FastAPI"]
    end

    mongo[("MongoDB<br/>managed cluster, off this host")]

    internet --> cf
    cf --> connector
    connector --> nginx
    nginx -->|"the readiness probe, is_ready"| be
    nginx -->|"every path but the readiness probe"| fe
    fe -->|"server-side fetch"| be
    fe -->|"auth database only"| mongo
    be --> mongo
```

**The diagram is production's** — the local stack adds its own database service to the application
network and points both application services at it ([`spec.md`](spec.md) §1.5). **nginx alone joins
both networks**, so the connector reaches nothing else.

**The host publishes no port at all**: the connector dials out, so nginx's routing table is the
whole of what the internet can address on this host, and there is no address to reach it at
otherwise.

**The two arrows into the cluster are two different database users**: the backend on the application
database alone, the sign-in library on `auth` alone. Both grants are made by hand in the Atlas
console, which no file here records, so they are a check under
[the host and the accounts](#the-host-and-the-accounts), and a sitting that runs a file against the
cluster works through a user of its own
([`runbooks.md`](runbooks.md#23-a-sitting-against-the-cluster)). **Never give the two a shared
login** — that makes the boundary a matter of trust rather than of configuration. The backend's user
needs `readWrite` and nothing beyond it: the boot builds indexes, an action `readWrite` carries.

## The Cloudflare proxy

Nothing here manages the Cloudflare account, its DNS or its SSL mode, and none of what follows is
visible from a configuration file in this repository.

- **A visitor's TLS session terminates at Cloudflare.** The connector hands each request to nginx as
  plain HTTP over the stack's own network, so nginx holds no certificate, and an origin failure can
  surface as a Cloudflare error code ([`spec.md`](spec.md) §1.8).
- **The headers a visitor receives are whatever survives the proxy**, so they are a property to
  re-verify against `nginx/shared/security_headers.conf` rather than assume.
- **Cloudflare encodes an HTML answer again and passes every other answer through.** Automatic HTTPS
  Rewrites, which is on ([`spec.md`](spec.md#18-the-edges-declared-state)), rewrites each HTML
  answer, and
  [Cloudflare's compression page](https://developers.cloudflare.com/speed/optimization/content/compression/#content-recompression-due-to-dynamic-transformations)
  lists it among the settings that make Cloudflare decompress such an answer and send it in the
  visitor's encoding. Every other answer, cached or not, reaches the visitor in Next's gzip, which
  on a static file measured smaller than Cloudflare's zstd (2026-08-01: 35,862 against 38,671 bytes
  for one 330,847-byte file). So Next keeps compressing at the origin, nginx passing its answers on
  as they are, and brotli is never precompressed at build time (`docs/decisions.md`).
- **The AI-crawler opt-out is an enforcement in one edge setting and a request in a second.**
  Cloudflare's AI-bot controls block the AI-training crawlers. Its managed `robots.txt` puts their
  list before the rules `fl_frontend/src/app/robots.ts` writes, which each crawler chooses whether
  to obey ([`spec.md`](spec.md#18-the-edges-declared-state) records whether each is on). **The
  failure to watch for is a link preview that silently stops rendering**, because previews are
  fetched by `facebookexternalhit`, an agent neither setting is aimed at: consolidation moving
  preview fetching behind one they name would break every WhatsApp and Facebook preview with nothing
  here to explain it. `curl -A` against the live site, one agent at a time, separates an edge block
  from a markup problem.

**Edge settings deliberately off**, each looking like free performance:

- **Rocket Loader** reorders script execution, which React hydration and Next's streaming depend on.
- **Cloudflare Fonts** removes third-party font requests, and `next/font` self-hosts at build time,
  so there are none.
- **Shared Dictionary Compression** deltas a file against an older version of itself, and every
  chunk here is content-hashed, so a rebuild produces a new filename instead.
- **Speed Brain** has the browser prefetch the next page from Cloudflare's cache alone, and no page
  here is cached at the edge ([`spec.md`](spec.md#18-the-edges-declared-state)), so each prefetch
  would fail with a `503`
  ([Cloudflare's Speed Brain page](https://developers.cloudflare.com/speed/optimization/content/speed-brain/)).

## Routing

A backend route is unreachable from the internet unless an nginx location publishes it; **a frontend
route runs the other way round** — the catch-all carries every path nginx does not name to Next, so
a route handler is reachable the moment it exists, and its own authorization is all that stands in
front of it. Nothing checks a new handler for that authorization.

The API's documentation is the committed `fl_backend/openapi.json`: `fl_backend/app/main.py` builds
the app with FastAPI's `openapi_url=None`, so the running app serves neither the document nor its
`/docs` and `/redoc` pages.

## Security posture

**The origin is hardened even though a proxy sits above it**: the header set at [`spec.md`](spec.md)
§1.4, and a default server answering an unknown `Host` with `421`.

**The published unauthenticated writes are rate-limited at the edge**, and no page load but the
sign-in's landing is. A server action, the sign-in's among them, whose id ships in a client chunk,
is metered at whatever path it is posted to. Which location carries which zone, and what carries
none, is [`spec.md`](spec.md) §1.3.

## The host and the accounts

The server, at Hetzner, and every provider account are configured outside this repository, so what
follows is what must be true there, a check the owner makes.

- **The server installs its security updates itself.**
  `apt-config dump APT::Periodic::Unattended-Upgrade` prints the value `"1"`.
- **The server takes an SSH sign-in by key alone.**
  `sudo sshd -T | grep -E '^(passwordauthentication|kbdinteractiveauthentication) '` prints `no` for
  both.
- **Docker Engine updates with the system's packages**, from Docker's own repository, which a
  drop-in admits among the origins the security updates install from:
  - `apt-cache policy docker-ce` names `download.docker.com`.
  - `apt-config dump Unattended-Upgrade::Allowed-Origins` lists `"Docker:${distro_codename}"`.
  - Each such update restarts the engine, so the site is down for seconds at the hour it runs, and
    the containers come back by their `unless-stopped` policy.
- **Hetzner's firewall in front of the server admits SSH alone**: its rules in the Hetzner console
  name port 22 and nothing else.
- **Atlas's access list names the server's address alone** outside a sitting against the cluster, in
  the Atlas console's IP Access List.
- **The cluster holds two standing database users**, the backend's with `readWrite` on the
  application database alone and the sign-in store's with `readWrite` on `auth` alone, and outside a
  sitting no user holds an `*AnyDatabase` role: the Atlas console's Database Users list shows it.
- **Every operator account signs in with a second factor that is not its own recovery mailbox**,
  which each account's security settings show:
  - Cloudflare, Hetzner, Resend, Better Stack, the domain's registrar, GitHub and the password
    manager, 1Password, with a code from Proton Authenticator;
  - MongoDB Atlas, with an authenticator app, a security key or a passkey, and no mailed code;
  - the Proton account holding Proton Authenticator, with an authenticator app or a security key.

## Images and deployment

**The builder stage has no reachable backend and no real environment**: `fl_frontend/Dockerfile`
builds with `SKIP_ENV_VALIDATION=true`, no secrets directory and no `API_URL`, so anything reaching
the API or constructing a URL from `AUTH_URL` at module scope fails the image build rather than at
runtime.

A deploy pulls the build's images, lets Compose recreate each service whose image or definition
moved, and then recreates nginx on the pulled configuration, so the connector meets no nginx while
it restarts and a visitor meets Cloudflare's error page. How long that lasts, what each ending
leaves running, and how to go back to an earlier build are
[`runbooks.md`](runbooks.md#1-deploying-a-build-and-going-back-to-an-earlier-one) §1.

## Read next

- [`spec.md`](spec.md) — the service contracts and the invariants
- [`runbooks.md`](runbooks.md) — the recurring procedures, and what this repository cannot record
  about the host
- [`../frontend/overview.md`](../frontend/overview.md) — the application server behind nginx
- [`../backend/overview.md`](../backend/overview.md) — the API it fetches from
