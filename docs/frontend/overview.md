# Frontend — overview

**Scope:** `fl_frontend/`

A Next.js application on the App Router, with React and Tailwind. It is both the website and, in
effect, the system's application server: **no browser reaches FastAPI for application data**. Every
application read is a server-side fetch made from this container, which is why the page caching and
its invalidation live here rather than in the backend. This page maps the folders and the rules that
cut across them, each beside the file or the lint that holds it.

## How it is organised

| Folder                                                                     | Holds                                                                                                                                                       |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/`                                                                 | The routes: the public pages, `saisons/` for the season pages, `area/`, `admin/` and `account/` for the signed-in areas                                     |
| `src/kit/`                                                                 | The design system's components, built on React Aria Components                                                                                              |
| `src/core/`                                                                | What the server process is and what every surface needs: configuration, the API client, auth, mail, logging, the string catalogue and the formatting module |
| `src/shared/`                                                              | What a rendered page is built from beside the kit: hooks and utilities                                                                                      |
| `src/features/<domain>/`                                                   | One slice per domain: its cached reads, server actions, schemas and the components of its pages                                                             |
| `src/proxy.ts`                                                             | The request proxy in front of every signed-in area                                                                                                          |
| `src/instrumentation.ts`, `src/instrumentationNode.ts`, `src/scheduler.ts` | The server's start: the environment's gate and the background passes                                                                                        |
| `src/test-support/`                                                        | What the unit and database tests share and production never imports: doubles, fixtures, the test setup and the sweeps' tree walk                            |
| `e2e/`                                                                     | The Playwright journeys: both browser projects' at its top, one project's under `desktop/`, `phone/` or `first-pass/`, and `support/`, what they import     |

**Routes are thin**: a page fetches, then hands off. A write with a single page sits beside that
page's route (`saveSpieler.ts` beside its editor), and one with callers in more than one route
folder in its slice, with the boxes its form posts (`features/spielorte/`). Every administration and
person read lives in a slice's `queries.ts`. A slice holds only the modules it needs:

- `queries.ts` for reads;
- `actions.ts` or an act's own module, such as `features/spiele/saveSpiel.ts`, for its actions;
- `schemas.ts` for its Zod schemas;
- `sweep.ts` for its hourly pass.

**Imports run one way**, which ESLint holds (`fl_frontend/eslint.config.mjs`): `src/core/` imports
neither `src/shared/` nor `src/features/`, `src/shared/` not `src/features/`, and `src/kit/` neither
`src/features/` nor `src/app/`. A module some `src/core/` module imports belongs in `src/core/`.
Exports are named and no folder has a barrel file.

## Season pages

**A season's Übersicht is `/saisons/<saison>`, and its other public pages stand under it**, the
Spielplan at `/saisons/<saison>/spielplan`. The rail lists all six
(`fl_frontend/src/core/routes.ts :: SAISON_PAGES`), and the phone's bar, which holds four, leaves
Teams and Torschützen to „Mehr“ (`fl_frontend/src/app/saisons/layout.tsx`).

**An address naming no season, such as `/saisons/tabelle`, leads to the active season's page**, or
to the next planned season's while none is active
(`fl_frontend/src/features/saisons/resolvers.ts :: standardSaisonOf`).

**A planned season's Übersicht shows its stages, and its other pages say that nothing is there
yet**, since its draw may still change until the activation. The backend answers 404 for its
matches, clubs and scorers, which a season page shows as its empty state and a club's or a match's
page as not found.

## Data flow

**Reads are cached with `"use cache"`, and a write is a server action** built by
`fl_frontend/src/core/action.ts :: action`, as `fl_frontend/eslint-rules/server-action.mjs` holds.
Every cached scope carries the one tag `fl_frontend/src/core/siteCache.ts :: SITE_CACHE_TAG`, so no
write names the reads it moves, and the builder clears it after an action whose body sent a backend
write that may have landed. **The administration's reads are not cached**: each runs through
`fl_frontend/src/shared/utils/adminRead.ts :: runAdminRead`, which judges the session first.

**A change no save makes, a background pass's or an edit made straight in MongoDB, is served stale
for at most the `minutes` lifetime**: the clear lives in the spines, and nothing clears the tag from
outside a request ([`../ops/runbooks.md`](../ops/runbooks.md#20-after-a-hand-edit-in-mongodb)).

**The backend's contract is generated** from `fl_backend/openapi.json` by
`fl_frontend/orval.config.ts`, its client server-only. `pnpm run contract` in `fl_frontend`
regenerates it after a change to the backend's routes or models, and the gate's db scope fails a
tree where it is stale. A value list is the generated value, never a copy.

**Every form a person sends is `fl_frontend/src/kit/HeldForm.tsx`**, a dialog's included, which
ESLint holds. Each box's rule is read off the input its action's lane declares and handed to the
form as plain data (`fl_frontend/src/core/boxRules.ts`), so no schema reaches a client bundle.

**A page a mail opens answers a refusal naming an end with one of its end states, never
`failure.stale`** (`fl_frontend/src/kit/MailedPage.tsx :: MailedState`). Where an answer stands, the
first press forgot the link in that browser, so the page read again would show the link no longer
valid rather than the end. Its action catches each such code, and what the code says decides the
end:

- the link spent or lapsed: the link no longer valid, whatever stands behind it, since the code is
  about the link;
- the end the press asked already holds: that end's done page, a confirmation's adding that the
  earlier choices stand, since the record keeps the first press's choices;
- another end stands: the link opened again, naming that end;
- some end stands, without naming which: the link's view, read after the refusal, decides. It
  answers as the end asked where it shows that end, as another end where it shows another, and as
  the link no longer valid where it shows none.

The address change's answer reaches the link no longer valid on every refusal, so its link tells its
holder nothing of who holds an address. A press reaching its own act's end, or the link opened
again, forgets the link in that browser, as the privacy notice says of a link once used. One
reaching any other end leaves the link's cookie to lapse within its hour, since that press used
nothing the link holds.

## Rendering

**Every read waits for a real request with `await connection()` in the few functions the reads
share**. They are the session reads (`fl_frontend/src/core/auth/session.ts :: readRequestSession`
and the sign-in landing's), and `fl_frontend/src/core/traceScope.ts :: runWithIncomingTrace`, which
every admin, person and uncached public read passes. A component that reaches a `"use cache"` read
or the clock before the URL or any of those awaits `connection()` too. This looks like it defeats
static rendering and is deliberate. The Docker builder stage has no reachable backend or sign-in
store, so a page that tried to prerender its data would fail the image build, and a prefetched shell
carries nothing a read past the wait decides. A `"use cache"` body may not call `connection()`, so
the wait stands at its caller.

**The administration's two mail pages, the list `/admin/mails` and each mail's own, read nothing
from the backend.** A mail's page runs the samples of `fl_frontend/src/core/mail/samples.ts` through
the builders that send, on each request, so its preview is the mail as it goes out.

**Every page arrives whole**: no boundary stands in the tree, and lint refuses `Suspense`,
`next/dynamic` and a route's `loading.tsx` (`fl_frontend/eslint.config.mjs`). A placeholder costs
more than the read it stands for, since React holds a boundary's reveal for 300 ms after the last
one (`FALLBACK_THROTTLE_MS` in `react-reconciler`'s work loop). A browser honouring the root
layout's `expect` link paints a page opened by address once its body is parsed
(`fl_frontend/src/app/layout.tsx`). By
[MDN's compatibility data](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/rel#expect),
those are Chrome and Edge from 124, Safari from 18.2 and Firefox from 162. An older browser paints
the page as it parses it, so a list's columns that take their width from their rows
(`fl_frontend/src/kit/Table.tsx`) settle as the rows arrive. Where the element the link expects
never comes, the end of parsing lifts the block.

**A client navigation keeps the page it leaves until the next one is complete**
(`fl_frontend/src/kit/WholePage.tsx :: WholePages`). Every navigating control goes through
`WholePage.tsx :: NavigationLink`, the one reader of `next/link`, which lint holds, or
`useNavigate`, so the address a navigation goes to is one fact every pending sign reads.

**Whether a form asks before its typed input is dropped follows the form.** An editor's draft asks
on each of its frame's ways out (`fl_frontend/src/kit/LeaveGuard.tsx`) and on a reload or a closed
tab (`fl_frontend/src/kit/useUnsavedChangesWarning.ts`). An open dialog asks on Escape and „Zurück“
(`fl_frontend/src/kit/Dialog.tsx`). The Bewerbung asks on unload alone, a short form never.

**A frame's part that differs by page reads the address on the client**, never a route group's
layout, since a layout stays mounted across a navigation (`fl_frontend/src/kit/FrameNav.tsx`). The
lint allows the editor template under an `(editor)` folder alone, so every editor's band leads back
to its list.

## Styling and copy

Tailwind v4, configured in CSS (`src/app/globals.css`). `browserslist` in `fl_frontend/package.json`
is Tailwind's own support matrix and does not govern Next's polyfills.

**Consistency breaks a tie between two designs**: one value, declared once as a token in
`src/app/tokens.css`, wins over a value that looks better in one place alone, which reads as drift.
An exception is allowed by name where the check holding the scale is
(`fl_frontend/eslint.config.mjs :: TOGGLE_OFFSET`).

**A block chooses its form by a container query on its own box, never by the screen's width**,
because the rail opens and closes under one viewport. Lists, tables and bordered boxes stack below
`@2xl` (`fl_frontend/src/kit/Table.tsx`), and a block keeping a form of its own sets it in its file.
A frame, a classic page's own layout and a part answering a phone's touch switch by the screen at
`lg` instead (`fl_frontend/src/kit/ClassicPage.tsx`).

**On a phone, a control is 40 px tall**, set by the coarse pointer (`pointer-coarse:h-10`, as in
`fl_frontend/src/kit/Tabs.tsx`). That is less than Apple's 44 pt and Android's 48 dp, since the
league's visitors are mostly young and a larger control reads as bulky.

**Every string a visitor reads comes from the catalogue**, and the lint refuses one typed into a
page: [`copy.md`](copy.md) says where each string, date and number comes from and how it is written.

## Authentication and authorization

Better Auth, with a six-digit code mailed to sign in and a passkey, which only an administrator sets
up. **This is the one place the frontend touches MongoDB directly**: a separate `auth` database
holding sessions and passkeys and no league data (`fl_frontend/src/core/db.ts :: signInStore`),
because the library's adapter has no HTTP transport and sits on every authorization check.

**Administration is a stored grant, read on every request**, and admits only a session a passkey
signed in (`fl_frontend/src/core/auth/guards.ts :: isAdminSession`); the backend checks the grant
again on every administration request. An act on the passkey touch's fixed list runs for an
administrator only on a passkey sign-in made seconds before
(`fl_frontend/src/core/action.ts :: Touched`).

**Route protection is layered**: `src/proxy.ts` turns away a page request to a signed-in area
carrying no session cookie. No layout turns a session away, because Next renders a page whatever its
layout decides, so the session and the grant are judged where the data is read.

## Configuration and tests

`fl_frontend/src/core/config.ts` validates the environment at startup and hands each secret to the
one module that may read it. A test sits beside its module as `*.test.ts`, or `*.db.test.ts` where
it needs the sign-in store's MongoDB, and fakes only the edges beneath our modules
(`fl_frontend/eslint-rules/no-own-module-double.mjs`).

## Read next

- [`copy.md`](copy.md) — how every string a visitor reads is written
- [`../glossary.md`](../glossary.md) — the German domain vocabulary
- [`../backend/overview.md`](../backend/overview.md) — the API this consumes
- [`../ops/overview.md`](../ops/overview.md) — the container this runs in
