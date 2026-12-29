# The domain model

How the league fits together: what holds which collections true against each other, and what a
season's data may become at each stage of its life. It also says which of the rules governing it
belong to the competition rather than to the code.

**The competition.** Schools apply to play a season, and the league enters each accepted club into
one of that season's groups. Every group plays a single round robin; the best few of each group
carry into a knockout bracket, which runs to a final. Almost none of that shape is fixed in code:
how many groups, how big, how many qualify, what a win is worth, which figure separates two clubs
level on points. A number that reads like a constant of this league is nearly always one some season
chose for itself.

| Section                                                             | Answers                                                        |
| ------------------------------------------------------------------- | -------------------------------------------------------------- |
| [The entities](#the-entities-and-what-holds-them-together)          | What there is, where a fact belongs, and what is held together |
| [The life of a season](#the-life-of-a-season)                       | What each stage opens, what it closes, and the one way back    |
| [The competition's own rules](#the-competitions-own-rules)          | What would be different in another league                      |
| [Stored and computed](#what-is-stored-and-what-is-computed)         | Which facts a document holds and which follow from the matches |
| [What a write is checked against](#what-a-write-is-checked-against) | Why a rule lives in the model, the index or the endpoint       |
| [What the model permits](#what-the-model-permits-on-purpose)        | The states no write refuses, and why refusing would be wrong   |
| [The contract's terms](#the-contracts-terms-on-the-site)            | Where on the site each clause of the agreement is acted on     |

---

## The entities, and what holds them together

**What decides where a fact goes is whether it outlives a season.**

- **Season-independent** — the club, the person, the venue and the referee (`teams`, `spieler`,
  `spielorte`, `schiedsrichter`). Each document is the row as it stands today.
- **Season-scoped** — the season itself (`saisons`), and the two junctions that make a club and a
  person season-scoped at all (`saison_teams`, `saison_spieler`). A club's group, its kit colour,
  the people the league reaches it through and the name it played one season under are all junction
  fields, none of them on the club.
- **Drawn** — the matchdays and the fixtures (`spieltage`, `spiele`), composed by one operation from
  a season's rules and the clubs entered into it.
- **Standing apart** — each of these collections holds one record of its own:
  - one school's application to play one season (`bewerbungen`);
  - one pupil's registration to play it (`registrierungen`);
  - one minted registration link (`invitations`);
  - one party's answer about one fixture's Ansetzung (`spielbestaetigungen`);
  - one fixture's report by its referee (`spielberichte`);
  - one club's line-up for one fixture (`aufstellungen`);
  - one picture, a pupil's photo, a club's logo or one of a match (`pictures`);
  - one change of a lost mailbox's address, started by an administrator (`address_changes`);
  - one barred address (`ban_list`);
  - one address's access to the administration (`grants`);
  - one mail the league owes one recipient (`outbox`);
  - one mailbox a public form named (`mailbox_anchors`);
  - one recorded write (`action_log`).

A school's kind survives the year and its Trainer does not, which is what puts those two on
different documents.

### What is held true together

A boundary is the collections a rule holds true together, and a reference between documents is not
one.

**A match write is a season write.** Entering one result resolves the whole bracket in the same
transaction and rewrites fixtures the request never named, so `PATCH /spiele/{spiel_id}` looks like
a single-document write and is not one. The boundary is the season's entire fixture set.

**A matchday is its own boundary, even though fixtures point at it.** Nothing holds a matchday and
its fixtures true together: its place is unique among the other matchdays of its phase, and its
expected match count comes from the season's rules rather than from the fixtures attached to it. The
one operation that writes both, the season's draw, writes them as a season's decision.

**An application, a pupil's registration and a log row are each held true against nothing.** An
application's `status` says a junction row _was written_, not that one still stands. Accepting an
application does write outside its own boundary, writing the `saison_teams` row and founding a new
school's club in one transaction. What holds those writes to the season's rules is
`fl_backend/app/api/teams/services.py :: find_entry_refusal`, which belongs to the season's boundary
and is reused rather than restated.

**Creating a club enters it into no season** (`POST /teams`).

**A fixture confirmation is held true against nothing too, and is not in the season's boundary
however close it sits.** A row states what one party answered about one Ansetzung, which stays true
however the fixture moves afterwards. The two reach each other three ways alone:

- an answer writes no fixture but a referee's decline, which lifts that referee's booking and
  nothing else of it;
- no fixture write reaches a row but an undraw of the draw, which removes the season's rows with its
  fixtures;
- the sweep closes a row a move overtook up to an hour later, or at once behind the save where the
  fixture's old or new day is today, and behind every Vorschlag the league adopts.

The answer compares the row's stored `ansetzung` values against the fixture's at the press. The
collection also holds one rule alone, one open row per party per Ansetzung.

**The log names no person but an administrator and a grant act's grantee**, each by address, so an
erasure reaches it once, in its own transaction, for that address. `action_log.record_id` is a
copied id that nothing maintains: the document it names may since have been edited, retired or
removed outright, with no row here brought up to date.

---

## The life of a season

- **Created** — always `future`. Nothing an admin submits sets `status`, and the activation below is
  the only code path in the system that writes it.
- **Applications** — a school applies while the day falls between the two dates of the season's own
  window, both included, and the season is still `future` (`bewerbung_window_closed`), since an
  `active` season takes a new club only into a departed club's place. Pausing the window (`open`)
  closes it at once, its dates untouched. Accepting an application creates the club where no club
  bears the school's name, capitals aside, and otherwise enters the club that does, which keeps its
  code, and writes its junction row, held to the same entry rules a direct entry meets. It waits
  until each contact person has confirmed their own seat (`bewerbung_kontakte_unconfirmed`), since
  the confirmation is where that person agrees to hold the seat and gives the birth date their age
  floor is judged on, and the acceptance seats them as they confirmed. While every group is full, a
  complete application enters only through a replacement, which accepts it into a departed club's
  place with its people and its „Zusage“, as an acceptance would. An acceptance enters its club only
  while the season is `future`, save through the replacement, which also enters an `active` season
  until its start (`replace_saison_started`). From that start an `active` season's undecided
  applications are deleted by the next hourly pass, since none can enter any more.
- **Registration** — the season records a second window of its own, `registrierung`, which holds an
  end alone. It opens when the season is activated and runs to that end, which falls before the
  season's start (`registrierung_window_reaches_saison_start`), and its `open` flag pauses the link
  without moving either. It is judged apart from the application window above, so the two may run in
  any order or not at all.
- **Entry** — a club takes a place in a group only while the season is `future`
  (`entry_saison_not_future`), only in a group the season runs (`entry_gruppe_not_offered`), and
  only while that group has room (`entry_gruppe_full`). A club an open application of the season
  names, by the club or by its new school's name, capitals aside, enters only by that application's
  acceptance (`team_entry_bewerbung_open`): entered by hand, its people would confirm twice and the
  application would lapse with a deletion mail to a school that plays.
- **The draw** — `POST /saisons/{saison_id}/spielplan` composes every matchday and every fixture of
  the season in one operation, from the rules and the clubs entered. Nothing it writes carries a
  date; dating a matchday is a separate write afterwards.
- **Activation** — `POST /saisons/{saison_id}/activate` is the only path to `active`. It refuses a
  season holding no fixtures (`activate_target_undrawn`) and one whose matchdays are not all dated
  (`activate_spieltage_undated`). It demotes the incumbent to `past`, which is refused while that
  incumbent still has fixtures neither played nor cancelled, or a knockout fixture stored level
  without its shoot-out (`activate_saison_unfinished`).
- **`past`** — the end, and there is no way out of it. A finished season's points, its groups and
  the table derived from them are the record of what happened, and activating it again would reopen
  all three (`saison_past`). A season closed by mistake is repaired at the database. Its clubs'
  seats admit nobody to the team's area, since the seats exist to reach a club while its season runs
  ([the privacy record](datenschutz.md#3-the-processing-activities)).

**Until its activation a season is public as its stages alone**: its application window, the end of
its registration and its start. The draw may change until then.

**A season is never deleted, and neither is a club's place in one.** No endpoint removes a `saisons`
document, which would orphan every `saison_id` in the database, and none removes a `saison_teams`
row. A club leaves a season by an `austritt` record, or by a replacement repointing that row at
another club, and the row survives both.

**Retirement everywhere else is a date and never a delete, and it never cascades.** `inactive_since`
retires a row and clearing it revives one. A new club or venue whose shorthand or name a retired row
holds is refused `duplicate_key`, a club's name compared with its capitals aside, so that a school
returning in other capitals is no second club. Referees may share a name; a write giving a live
referee row an address another live row holds is refused `kontakt_email_taken`, the league's entry,
a club's entry, the editor's correction and a reactivation alike, since that person stands in the
league already. A retired row holds no place, and its person returns by its reactivation unless they
were entered again since. An application whose new school bears a retired club's name revives that
club instead, with its history, its name and its code, and the club takes the application's full
name, `schulform` and address, and its website where it gives one. A registration's admission
rewrites its person's retired squad row of that season, which then waits on the league's
[`Freigabe`](glossary.md#freigabe--released_on) as a new row does. What a retired row loses is new
work. A retired club is entered into no season (`team_retired`). A retired venue or referee is
assigned to no fixture that does not already hold it, nor kept on one a save makes unplayed again
(`booking_unknown_resource`). A retired referee is also kept on no match to be played whose day or
side a save moves. Both judge the reference being made rather than one merely stored, and reopening
a fixture makes its references again. That is what lets a venue retire while played or called-off
fixtures still name it. `retire_blocked`, `spielort_still_booked` and
`schiedsrichter_still_assigned` are every refusal a retirement meets.

**Where a document really is removed, the removal is what the operation is for.** An undraw takes a
season's matchdays and fixtures away and writes nothing back, and what it is for is
[the rules below](#what-freezes-a-seasons-rules-and-the-way-back). An erasure removes a pupil or a
referee in one transaction that asks no retirement first, and judges each match they stand in by its
kick-off. A played match keeps its shape: the booking, the line-up entry, the goal or the card
stands naming nobody, a null id in storage rather than a placeholder record, and every page reads it
„anonym“. A match still to come loses the person, and the place is open to fill again.
[Section 5 of the privacy record](datenschutz.md#5-erasure-reaches-everyone-who-asks) says what else
an erasure deletes.

### What freezes a season's rules, and the way back

**What freezes the season's shape is the draw, never `status` alone**
(`rules_shape_after_spielplan`). Once a season holds fixtures, the three numbers those fixtures were
drawn from move only with the fixtures they produced, because the shape and the draw are one fact.
An `active` season is held to its shape and so is a `future` one.

**The route back is an undraw, and it closes with the window below.** Past that window there is no
route back at all, and the three shape rules are fixed for the season's life. It is the whole reason
`DELETE /saisons/{saison_id}/spielplan` exists: undraw, patch the rules, change the entries, draw
again. The group moves a drawn season locks (`entry_gruppe_locked`) open again in between.

**Changing the entries can only mean adding them.** No endpoint takes a club back out of a season,
and an `austritt` leaves its row occupying the place, so a group's occupancy never falls. An undraw
reopens the group count and the group size upward alone. Either of them below what the groups
already hold is refused whatever is undrawn (`rules_gruppen_in_use`, `rules_capacity_below_use`).

**Not every bound over stored rows behaves that way.** `max_kader_size` is held above the largest
squad, counted over rows no retirement has taken out and no nominee holds (`rules_kader_below_use`).
Retiring players therefore lowers that cap, where nothing lowers a group's occupancy.

**The window is a planned season with nothing recorded.** An undraw is held to a `future` season
with nothing recorded against a fixture (`spielplan_undraw_outside_its_window`), so what it destroys
is a schedule nobody has played.

One freeze sits outside that one:

- **A started season's scoring and seeding are frozen** (`rules_saison_started`) from its stored
  `start_date` (`fl_backend/app/api/saisons/services.py :: has_started`, the start every start lock
  reads). The landing's countdown is no lock: it counts to the opening match's kick-off where that
  match is dated and timed, and to that start otherwise, and the card gives way to the season's
  matches only at that instant (`fl_backend/app/api/saisons/public_router.py :: _landing_saison`).
  The points, the qualifiers per group and the tie-break order hold: the table is derived from them
  on every read, and the bracket was seeded from the placings the order decides. The forfeit award
  holds too: a save composes a forfeit's goals into its fixture, so an award changed mid-season
  would score two forfeits of one season apart. A `past` season stays frozen whatever its start
  date.

**Every one of these judges the step and not the state it arrives in**, which is what keeps a season
repairable: a date-only edit resubmits the whole `rules` object and passes whatever the stored
values already say. The dates themselves sit outside `rules`. The end date stays editable even on a
finished season, correcting a mistyped one changing nothing anybody competed for. The start date
moves until a fixture of the season has taken place (`saison_start_taken_place`), so a season frozen
too early is unlocked by moving its start; after a match it would reopen what the start locks
closed.

---

## The competition's own rules

- **Nothing about scoring is a constant.** What each result is worth is the season's `points`, and
  the only bounds on the worths are their order, from the win down to the loss, each at most the one
  before it (`rules_points_out_of_order`), and the model's: no worth below nothing, and a win worth
  more.
- **A season decides whether a level group match stands as a draw or goes to a shoot-out**, by the
  kind of its `points` (`fl_backend/app/api/teams/schemas.py :: FLSaisonPoints`). A season of draws
  holds the worths of a win, a draw and a loss; a season of shoot-outs holds those of a win, a win
  and a loss in the shoot-out, and a loss, and no draw's worth, since no draw stands in it. There
  the match editor refuses a level group result without its shoot-out whatever befell the match, an
  abandoned one included, since a forgotten one would cost the winner points in silence. Where no
  winner can be named, the committee leaves an abandoned match without a result while it decides,
  then has it replayed, awards a score that is not level, or annuls it; the `Spielbericht` of such a
  match may propose its level score without a shoot-out, since a proposal counts for nothing.
- **A season runs a prefix of a closed group set**, whose members are [`glossary.md`](glossary.md)'s
  `Gruppe` entry. The count and the size are the season's
  (`fl_backend/app/api/saisons/schemas.py :: NumberOfGruppen`, `:: TeamsPerGruppe`), and each is
  bounded as one field.
- **Every group plays one round robin, and the groups play in step.** Round _k_ of every group is
  matchday _k_, which is what keeps a club from standing twice on one matchday and makes every group
  finish together. An odd-sized group leaves one club on a bye each round rather than shortening the
  phase.
- **The bracket has to have a shape.** Groups times qualifiers-per-group must be a power of two from
  four up to what the round set can hold (`rules_bracket_impossible`). A knockout ladder halves each
  round down to one final, and the podium needs semi-finals to fill four places. The rounds are
  `fl_backend/app/api/spiele/schemas.py :: KNOCKOUT_PHASES`, declared in playing order, and each of
  them is one matchday. Every bracket therefore plays for third place: the two semi-final losers
  meet on the Finale's matchday, ahead of the final and under its phase, where the draw writes that
  match (`fl_backend/app/api/saisons/spielplan.py :: draw_spielplan`).
- **A bracket fixture is drawn naming its sources rather than its teams.** A side is fed by a group
  placing, or by which side came out of an earlier fixture. So the whole season is drawn end to end
  before anybody has qualified for anything, and entering a result is what fills the slots
  downstream. A group's placings are decided on its last fixture's day, never while any of its
  fixtures is undated, and a podium place on its own match's day.
- **A level knockout fixture is settled by a shoot-out**, whose own scoreline is stored beside the
  result and never inside it. A no-show is awarded a scoreline the season configures, which names a
  winner: the side that turned up scores more (`rules_forfeit_sieger_not_ahead`), since a drawn
  forfeit would score the club that stayed away alike and leave a knockout round with nobody to
  advance.
- **A match the league declares lost counts the forfeit's scoreline.** When the league upholds a
  protest it records `spielverlust_team1` or `spielverlust_team2`, and the save composes the goals
  from the season's award exactly as for a no-show, so the table and the bracket count them like any
  result and never read the event. The referee's report of such a match reads `awarded`, never
  `adopted`, so its goals and cards count for nothing. The save mails both clubs of the match.
- **A played match keeps the clubs that played it.** A save that would change who plays a later
  match whose result stands is refused, naming that match (`later_result_stands`): its result is
  removed first, on its own page, and the way back starts at the last round played. Changes
  elsewhere fill every slot still to be played at once. An exit dated back behind a played match is
  recorded all the same, and the overview names the match until the league has decided on it.
- **A club leaves one season, never the league.** An `austritt` record says which of the two routes
  out it took, and the club's own document is untouched by it. It is taken from the draw on
  (`austritt_before_spielplan`): before it, another club takes the place. Its kind, day and reason
  are corrected without a mail; nothing lifts it but a replacement, which runs until the season's
  start. The group swap takes no departed club. No rule reads which route it took: only a day
  strictly before the record's date is still the club's. A fixture fielding the club from that date
  on is reported, a group placing decided from then falls to the club below, and a podium place
  stands vacant. Every page naming such a fixture marks the club by its route out, judged by the
  fixture's own day and never by today's, so a match it played before leaving stays unmarked. The
  exit's write mails each opponent of such a fixture that it will probably not take place, and the
  club's contact seats and its pupils that their club has left the season, and deletes the club's
  open registrations, telling each pupil who confirmed one; a replacement mails the outgoing club's
  seats and pupils the same way, the pupils of no other club among them.
- **No match takes a result before its season's start** (`ergebnis_before_saison_start`, judged by
  `has_started`): goals, a shoot-out, a forfeit and an abandonment are refused, and a call-off or a
  strike-out, which records nothing, is saved. The save is what keeps a record off a fixture before
  the start. So the group swap and a replacement, which the start locks, rewrite a side without
  handing anybody's goals to another club, and a result fixes the start date only once the season
  has begun.
- **A goal or a card a referee reports names a pupil of that side's live squad**, in the line-up or
  not, an own goal too (`spieler_not_in_kader`), or nobody, where the referee did not recognise the
  player („Nicht erkannt“).
- **A club's line-up names only pupils the league has released.** Every admission waits on an
  administrator's [`Freigabe`](glossary.md#freigabe--released_on), a late entry's included. One
  press on the Übersicht or the club's page releases every waiting live row of a squad, and a press
  beside a pupil's name on the club's page releases that pupil alone. Each mails the club's
  confirmed seats how many it took. A club still in the season whose squad holds a waiting live row
  stands on the administrators' Übersicht once the registration window has ended, or at once where
  the season has none. A save newly naming a pupil whose row waits is refused
  (`spieler_not_released`), from a seat and an administrator alike. A pupil a stored line-up already
  names who waits again is marked there until the lock, and a save keeps them.
- **A club's line-up closes to its seats before kick-off.** The contact seats enter it until
  `fl_backend/app/shared/schemas/bounds.py :: AUFSTELLUNG_LOCK_HOURS` before kick-off, counted in
  real hours, and from then on only the administration changes it (`aufstellung_locked`). A missing
  one shows on the administrators' Übersicht and refuses nothing: the match counts either way.
- **The same lock opens a club's line-up to the public.** The match's page serves neither side's
  line-up before it, so no club reads the other's formation while it can still answer it
  (`fl_backend/app/api/aufstellungen/services.py :: compose_public_aufstellungen`).
- **A club's answer falls due by the league's contract.** A club is asked once its Ansprechperson or
  its Stellvertretung is confirmed. The contract has it confirm a fixture seven calendar days before
  it, and „unverzüglich“ where it is set later. The site reads that word as the end of the next day,
  or of the day asked where the next is match day
  (`fl_backend/app/api/spielbestaetigungen/services.py :: deadline_of`).
- **A referee is asked by mail whenever they are booked**, on the match day itself too, and answers
  until the kick-off.
- **The league's contract sets one day for what a club pays.** The fixed
  [`Kostenbeitrag`](glossary.md#kostenbeitrag--kostenanteil) and the Kostenanteil, the club's half
  of the rent and of the referee's fee, are due seven calendar days before the fixture. For one set
  later they are due within two calendar days of the request and before kick-off, which the site
  reads as match day at the latest
  (`fl_backend/app/api/spielbestaetigungen/services.py :: kostenanteil_of`).
- **A club is told what it pays with the request, and its Kostenanteil again when it changes.** The
  request names the Kostenbeitrag, the Kostenanteil's two halves as they stand and their sum, the
  fee's half open and no sum stated while no referee is booked. A Kostenanteil changed since, by a
  referee's first booking too, is mailed to each club asked, whatever it answered. A rent changed
  before a referee is booked is told with the booking, and from the kick-off on nothing is.
- **Whoever was told of a match hears once of what has changed since.** Each party's row holds the
  match as a mail last told it. The hourly pass compares that with the match as it stands, and tells
  a difference in one mail: a new day, hour, ground or pairing, a call-off, its lifting, a booking
  lifted, a new Kostenanteil. Where the party is asked about the new slot, the question is that
  mail. A change taken back before a pass tells nobody, and neither does one to a match nobody was
  asked about. A save of a match on its own day runs the pass at once
  (`fl_backend/app/api/spielbestaetigungen/plan.py :: plan_of`).

---

## What is stored, and what is computed

**The league table is stored nowhere and cached nowhere.** It is aggregated from the season's
matches on every read, using that season's own points, so there is no figure to fall out of date and
none to rebuild after a correction.

**A season's Torschützen are counted on every read too**, from the reports that read `adopted`. A
pupil stands once, under the club of their squad row of that season, a retired row included. An own
goal counts for nobody, and neither does a goal naming nobody.

**A club's group and its `austritt` are joined from the junction rather than copied onto the club**,
so recording either reaches every surface at once instead of needing a fan-out.

**A match stores the ids of its teams, its venue and its referee, and no name.** Every read joins
the names (`fl_backend/app/api/spiele/services.py :: build_spiele_pipeline`), so a rename reaches
every fixture at once and nothing holds a copy to go stale. A side's name and shorthand are its
club's row in the fixture's own season (`saison_teams`), so a past season keeps the name a club
played it under. That is the competition's rule: a finished season is the record of the name it was
played under. A venue's and a referee's are their rows' current names, a referee's two names joined,
neither being season-scoped; a venue that moves is a new venue record. A side whose club holds no
row in the fixture's season is a state no write makes, and a read serving it fails.

**Two figures deliberately stay on the match beside the ids** — what this fixture paid for its
venue, and what it paid its referee. Each is what _this fixture_ agreed rather than a copy of a
current default, so joining one would replace an agreed figure with a price nobody agreed to.

**A field the server composes is still stored; a derived one is on no document at all.** A match's
result string is stored, composed from the two goal counts so the string cannot disagree with them;
a matchday's match count follows from the season's rules and is held nowhere.

---

## What a write is checked against

Each rule lives in the one layer that can see what it judges:

- **The Pydantic models** hold types, required keys, closed sets, ranges, patterns, lengths and a
  payload's cross-field shape. Every write passes its payload model, and every served read its
  response model, so a wrong value is loud.
- **The unique indexes** hold one document per key
  (`fl_backend/app/core/constraints.py :: UNIQUE_INDEXES`), since only the database sees two writes
  racing for one key.
- **The refusals in the services** hold everything spanning more than one document, which no model
  sees.
- **The pages that offer** offer only legal choices and report the permitted states. A page is never
  the only enforcement, since a direct API call bypasses it.

Nothing in the database refuses a document of another shape, so
[a read-back follows every migration](backend/overview.md#data-access).

The pages narrow the offer and name what they cannot narrow; they never replace the refusal. The
entry form disables a group it can see is full, and the endpoint still judges the entry, because a
stale form and a direct request each reach it; on a public page the direct request is anyone's.

A referee is booked onto a match only once confirmed, with a licence the league has seen live that
runs through the match's day, and never onto a match their own club plays.
`fl_backend/app/api/spiele/services.py :: judge_schiedsrichter_booking` judges it for the save and
for the match editor's picker alike, which greys each referee the save would refuse with the reason.
It refuses:

- a retired referee (`booking_unknown_resource`);
- an unconfirmed one (`booking_unconfirmed_schiedsrichter`);
- a licence never seen or ended (`booking_without_schein`);
- one ending before the day (`booking_schein_expires`, naming its last day);
- the referee's club as a side (`booking_own_team`).

The save judges a referee it books, one a fixture it reopens keeps, and one kept on a match still to
be played whose day or side it moves.

Every refusal reaches a client as a code and never as a message, since the frontend writes every
word a person reads ([the failure body](backend/overview.md#errors)).

**The layers above are about validity: may this value exist? Read visibility is a different
question: may this caller see a value that legitimately does?** Neither the models nor the refusal
functions can settle it, both judging a document and never a caller. The guard on the router decides
who may make a read at all, and the response model decides what that read serves. Which tier is
served which field is therefore the response models' to decide: a base-tier fixture read is served
neither money figure, though the document holds both.

---

## What the model permits on purpose

**Each state below is reachable and refused by no write, because refusing it would block a
legitimate act rather than a mistake.** Where a page reports one, the report is computed on the read
and never stored, so no later feature can come to depend on a flag.

- **A matchday whose fixtures differ from the count its phase implies.** The draw writes every phase
  at that count and `rules_shape_after_spielplan` holds the shape to the fixtures drawn from it, so
  only a stored row no current write produces holds the gap. Refusing it on the rules patch would
  latch such a season shut, its dates included. The matchday editor names both counts.
- **Two players of one squad wearing the same number.** The participation agreement gives out each
  number from 1 to 30 once a squad, and 99 to the reserve keeper. A save bringing any other number
  is refused (`kader_nummer_outside_range`), while a second use of one is only reported, since two
  players trading numbers are saved one after the other. The report compares the number as typed,
  because `07` is a printed shirt and not `7`.
- **A bracket slot the resolution filled with a club that later left.** `eligibility_disqualified`
  judges a side a request fields; a slot no request touched is reported as a fault, since only a
  person chooses between a forfeit and a replacement.
- **A fixture still to be played booked onto a retired venue or referee.**
  `booking_unknown_resource` judges what a save books, and a retirement is refused while a fixture
  to come names the row; the two landing in the same moment store the pair, which is reported as a
  fault.
- **A referee booked onto a match their club now plays, or past their licence's last day.** The
  bracket filling a knockout side inside a result's save, and a change on the referee's own record,
  their club set or their licence's day moved earlier, are judged by no save: the first would refuse
  a result about another fixture, and the second concerns one referee of about a dozen, whose
  matches to come are listed on the page the change is made on. The match editor names the booked
  referee's reason beside them.
- **One venue or referee claimed by two fixtures under three hours apart.** `spiel_double_booked`
  refuses only a claim a save newly makes. Two saves landing in the same moment store a clash, which
  is reported, because which fixture moves is a competition call.
- **A Spieltag on which a club already stands twice.** `spieltag_occupied` and
  `spieltag_occupied_by_the_resolution` refuse only a pair the write would create, since refusing
  over a standing fault would block its repair; each standing appearance is reported.
- **A departed club holding drawn fixtures.** It keeps its row in its group and its opponents need a
  fixture to record the walkover on; `eligibility_disqualified` refuses only a request disturbing
  one.
- **A group phase in which every club qualifies.** A seeding-only group stage is a real format, so
  `rules_qualifiers_above_gruppe` bounds the qualifiers from above alone.
- **A matchday of a later phase dated before one of an earlier phase.**
  `spieltag_start_out_of_order` finds its neighbour on the indexed
  `(saison_id, saison_phase, position)`, and no stored key orders the phases. The matchday list
  sections a season by phase in played order, so such dates read as running backwards.
- **A `future` season holding recorded results.** Binding a result to the status would make the
  one-way activation a precondition for recording a match already played, so both windows that
  destroy a draw judge the recorded count and the status apart.
- **An abandoned fixture carrying any result, or none.** An abandonment has three lawful outcomes,
  the score awarded, the match replayed or the match annulled, and the Disziplinarausschuss decides
  among them by its „Spielwertung“, which no write can judge. A level group result needs its
  shoot-out in a season of shoot-outs all the same.
- **A pupil whose age no squad rule judges.** The age is judged once, at the registration's
  confirmation (`confirmation_age`); entering or bringing back a squad row judges none.
- **A person holding no squad row.** Reachable only by a database edit: the administration's lists
  read a season's squad rows, so such a person stands in none until a registration through a team's
  link gives them a row.
- **A retired row kept indefinitely.** No sweep selects on `inactive_since`, which records when a
  row retired and never when it may go; every admin list badges the day it retired.

---

## The contract's terms on the site

**The league's agreement with each team's two „Mannschaftsverantwortliche“, the „Teilnahme- und
Durchführungsvereinbarung“, is the home of a season's terms, and the site follows it.** The school
is no party to it (p. 1). The table names, for each clause the site acts on, the one place on the
site that acts on it, and no figure, so it never disagrees with either side. Each agreement's new
version is compared with it as [the runbook says](ops/runbooks.md#31-when-the-contract-changes).

| Clause                                               | What it governs                                                                      | Its home on the site                                                                                                                                                                                                                                        |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Footer of every page                                 | The association's register entry                                                     | `fl_frontend/src/core/brand.ts :: VEREINSREGISTER`, on the Impressum                                                                                                                                                                                        |
| Rubrum, § 2(1) and (4): „Mannschaftsverantwortliche“ | The two people who sign for a team                                                   | The contact seats Ansprechperson and Stellvertretung ([`kontakte`](glossary.md#kontakte)), `fl_backend/app/shared/schemas/literals.py :: SIGNATORY_SEATS`; `SERVER_COPY.landing.questions.kontaktpersonen`                                                  |
| p. 1, § 2(3)                                         | The data a signatory gives and keeps current                                         | `SERVER_COPY.legal.privacyNotice.provided`                                                                                                                                                                                                                  |
| § 2(7), p. 7: „Eventueller dritter Ansprechpartner“  | That a third contact, such as the Trainer, is optional and binds the team to nothing | The Trainer seat, which confirms no fixture and admits no pupil, and without which an application stands and is accepted; `SERVER_COPY.landing.questions.kontaktpersonen`                                                                                   |
| § 7(1), Anlage 1 D: „Turnierleitung“                 | Who states the official results and tables, a lasting tie and a no-show among them   | The league's administration, which places a lasting tie by hand and records a no-show in the match editor                                                                                                                                                   |
| Anlage 1                                             | The competition's rules, word for word                                               | The page `fl_frontend/src/core/routes.ts :: ROUTES.spielordnung`, its text `SERVER_COPY.legal.spielordnung`, dated `fl_frontend/src/core/league.ts :: SPIELORDNUNG_AS_OF`                                                                                   |
| Anlage 1 A 1                                         | The groups and the knockout rounds                                                   | The season's `rules.number_of_gruppen`, `rules.teams_per_gruppe` and `rules.qualifiers_per_gruppe`; `fl_backend/app/api/saisons/spielplan.py :: draw_spielplan`                                                                                             |
| Anlage 1 B 1: „Nachmeldungen“                        | That a late entry plays only with the league's prior consent                         | `fl_backend/app/api/spieler/crud.py :: release_the_kader`                                                                                                                                                                                                   |
| Anlage 1 B 1 and B 2                                 | Which school year a pupil plays for                                                  | The season's `rules.allowed_stufen`; `SERVER_COPY.landing.about.who` and `:: questions.playerAge`                                                                                                                                                           |
| Anlage 1 C 1                                         | A match's length                                                                     | `SERVER_COPY.landing.about.rules`                                                                                                                                                                                                                           |
| Anlage 1 C 2 and D                                   | The points a result earns                                                            | The season's `rules.points`                                                                                                                                                                                                                                 |
| Anlage 1 D                                           | The order that separates clubs level on points                                       | The season's `rules.tiebreak_order`, applied by `fl_backend/app/api/teams/tabelle.py :: _break_tie`                                                                                                                                                         |
| Anlage 1 E 2                                         | The score a no-show is awarded                                                       | The season's `rules.forfeit_ergebnis`; `SERVER_COPY.landing.questions.noShow`                                                                                                                                                                               |
| Anlage 2 B 1                                         | The shirt colour a club is assigned                                                  | The [`trikot_farbe`](glossary.md#trikot_farbe) on the club's `saison_teams` row                                                                                                                                                                             |
| Anlage 2 B 3                                         | The shirt numbers a squad gives out                                                  | `fl_backend/app/api/spieler/schemas.py :: KADER_NUMMER_MIN`, `:: KADER_NUMMER_MAX` and `:: KADER_NUMMER_RESERVE_KEEPER`                                                                                                                                     |
| § 1(3)                                               | When the agreement ends                                                              | `SERVER_COPY.landing.questions.months`                                                                                                                                                                                                                      |
| § 3(2)                                               | When a club confirms a fixture                                                       | `fl_backend/app/shared/schemas/bounds.py :: SPIELBESTAETIGUNG_DEADLINE_DAYS`; `fl_backend/app/api/spielbestaetigungen/services.py :: deadline_of`                                                                                                           |
| § 3(2): who confirms                                 | That a club's signatories confirm a fixture in text form                             | `fl_backend/app/api/spielbestaetigungen/person_router.py :: _answering_seat`                                                                                                                                                                                |
| § 4(5): the team's release                           | That a club's signatories admit a pupil to its squad                                 | `fl_backend/app/api/identity/crud.py :: refuse_without_a_signatory_seat`, through `fl_backend/app/api/registrierungen/person_router.py :: admit`; `SERVER_COPY.landing.join.register`, `:: questions.joinKader` and `SERVER_COPY.mail.invitation.admission` |
| § 4(5): the league's release                         | That a pupil plays only once the league has released them too                        | `fl_backend/app/api/spieler/crud.py :: release_the_kader`; `fl_backend/app/api/aufstellungen/services.py :: find_unreleased_refusal`; `SERVER_COPY.landing.join.register`, `:: questions.joinKader` and `SERVER_COPY.mail.kader.lead`                       |
| § 4(5): the rules                                    | That a registering pupil acknowledges and accepts Anlage 1                           | The form's required box, `fl_frontend/src/app/(classic)/registrierung/submitRegistrierung.ts :: submitRegistrierung`                                                                                                                                        |
| § 7(1), Anlage 3 E                                   | Who decides a fine                                                                   | `SERVER_COPY.landing.questions.noShow`                                                                                                                                                                                                                      |
| Anlage 3 A 1, § 5(1)                                 | That a team pays no participation fee                                                | `SERVER_COPY.landing.questions.costs`                                                                                                                                                                                                                       |
| Anlage 3 A 2: the Kostenbeitrag                      | The fixed sum a team pays for each match                                             | `fl_frontend/src/core/bounds.ts :: KOSTENBEITRAG_EUROS`; `SERVER_COPY.landing.questions.costs`                                                                                                                                                              |
| Anlage 3 A 3: the passed-on costs                    | That the rent and the referee's fee are passed on                                    | `fl_backend/app/api/spielbestaetigungen/services.py :: kostenanteil_of`; `SERVER_COPY.landing.questions.costs`                                                                                                                                              |
| Anlage 3 A 3: telling the amount                     | That a club is told its costs with the fixture                                       | The request mail, `fl_backend/app/api/outbox/schemas.py :: FLSpielRequestData`, and the Kostenanteil when it changes, `:: FLSpielKostenbeitragData`                                                                                                         |
| Anlage 3 A 3: the cap                                | The Kostenanteil above which a team must agree in text form                          | `fl_frontend/src/core/bounds.ts :: KOSTENANTEIL_CAP_EUROS`                                                                                                                                                                                                  |
| Anlage 3 A 4                                         | When the Kostenbeitrag and the Kostenanteil fall due                                 | `fl_backend/app/api/spielbestaetigungen/services.py :: KOSTENBEITRAG_DUE_DAYS` and `:: KOSTENBEITRAG_SHORT_NOTICE_DAYS`                                                                                                                                     |
| Anlage 3 B 1 and B 2                                 | The admission prices, and the members' free entry                                    | `SERVER_COPY.landing.about.admission`                                                                                                                                                                                                                       |
| Anlage 3 B 3 and B 4                                 | Who keeps the presale, and the split of the takings at the gate                      | `SERVER_COPY.landing.about.purpose`; `SERVER_COPY.landing.questions.tickets`                                                                                                                                                                                |

**These differences are known and kept.**

- The about page's costs answer says a team learns the details „bei der Generalversammlung“, while
  the agreement names no meeting, only „die Gemeinschaft aller Mannschaftsverantwortlichen“, which
  elects its member of the Disziplinarausschuss (§ 7(2)) and may propose changes (§ 9(1))
  (`SERVER_COPY.landing.questions.costs`).
- Anlage 1 A 1 names the quarter-finals, the semi-finals and the final, and `draw_spielplan` draws a
  match for third place besides (`SERVER_COPY.landing.saisonCourse.platz3`).
- The agreement's footer prints the association's register number with two digits swapped; the
  Impressum's is right (`fl_frontend/src/core/brand.ts :: VEREINSREGISTER`).
- Anlage 1 B 1 names no age, and the site registers no pupil below
  `fl_backend/app/shared/schemas/bounds.py :: REGISTRIERUNG_MIN_AGE_YEARS`
  (`SERVER_COPY.landing.questions.playerAge`).
- Anlage 3 A 3 names no split of the rent and the referee's fee, and the site takes half from each
  club (`fl_backend/app/api/spielbestaetigungen/services.py :: kostenanteil_of`).

---

## See also

- **[`backend/overview.md`](backend/overview.md)** — the backend's slices, routers and guards
- **[`glossary.md`](glossary.md)** — the German vocabulary, which is not optional
