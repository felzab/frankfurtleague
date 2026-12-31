# Decisions

What this project leaves out on purpose, where neither a check nor the code beside it gives the
reason. A line closes on the harm it prevents, in italics. One marked (owner) changes only by a new
decision of the owner: tell them the line and your evidence. Any other changes where the evidence is
better, in the commit that makes the change, and its pull request says so.

## The league

- **bracket** — Flag an override beside `quelle`. _A null `quelle` already marks a side set by
  hand._
- **labels** — Store or serve a German label, of a `Spieltag` or a side of the bracket. _The
  frontend words every label._
- **saisons** — Drop the rollover guard. _A closed season never reopens, so its unfinished fixtures
  would stay unplayed for good._
- **spiele** — Store what a read derives: the season's state on a match, a shoot-out's winner, a
  bracket fault. _A copy goes stale, or contradicts what it was made from._
- **spiele** — Refuse a `sonderereignis` that would overwrite a stored result. _The result a save
  destroys is named to the administrator, who then decides._
- **spiele** — Add a POST or a DELETE to `/spiele`. _The draw creates every fixture, and the bracket
  is wired to their numbers._
- **spieltage** — Refuse a side set by hand as unqualified. _It is usually a deliberate
  replacement._
- **spieltage** — Order the matchdays by anything but the place the draw stored: no reorder
  endpoint, no tabs sorted anew. _A second order would disagree with the fixtures._

- **tickets** (owner) — Sell or count tickets on the site, or show how many are left. _StubPunch
  does it, and a second count would sell a place twice._
- **tickets** (owner) — Set a match's price, places or sale period on the site. _They stand in
  StubPunch, where its administrator changes them for one match or for all._

## The frontend

- **forms** (owner) — Judge a typed field between keystrokes; return the editor to a dialog.
  _Judging mid-typing raises errors, and a page gives every record an address to return to._
- **forms** — Ask "are you sure?" before a save that destroys nothing. _A question at every save is
  clicked past, the ones it exists for included._
- **pages** — Remove an `await connection()`. _It looks needless, but without it the build reads the
  backend, and a prefetched page carries what a session decides._
- **spiele** — Save a match outside `saveSpiel.ts`. _The write replaces the whole match, so a second
  way would lose what its screen does not show._
- **structure** — Add a barrel file, an unrequired default export, a folder inside a slice. _A
  barrel pulls a slice into client bundles, and a default import compiles misnamed._

## The backend

- **tests** — Mark a test `db` for a decision the default tier reaches. _The db tier needs Docker,
  and a test runs once, at the lowest tier that sees it._

## Operations and CI

- **ci** (owner) — Skip a scope on any event, whatever paths it changed. _A map from paths to scopes
  once left a scope unrun with every job green._
- **images** — Merge the two images into one package; make either package private. _The deploy pulls
  with no registry login, and one package would mix two services' tags._
- **logging** (owner) — Rewrite Next's or a library's console output into our own form. _It doubled
  every crash line._

## Security and data

- **db** — Add a second direct `MongoClient`. _League data reaches the database only through the
  backend, which validates every write._
- **grants** (owner) — Hold a second `owner`, or make one outside the handover. _One person has the
  last word, and no two owners can remove each other._
- **grants** (owner) — Make a removal wait, or tell only the person who started it of a wait.
  _Access that was misused ends at once, and a wait begun from a stolen session must reach people
  who can raise the alarm._
- **migrations** (owner) — Add a one-off migration to the repository, or load a copy of production
  onto another computer to rehearse one. _It runs once, and the copy holds every participant's data.
  The server's own copy before a migration stays on the server._
- **system** — Remove the system key. _The background passes, the Postausgang's hand-out and the
  sign-in's reads authenticate with it._
