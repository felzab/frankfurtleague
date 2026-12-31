# The domain model

How the league's records hang together, what a season may become at each stage of its life, and
which rules are the competition's rather than the code's. For whoever changes a rule, or asks
whether a state they found is a fault.

Schools apply to play a season, and the league enters each accepted team into one of its groups.
Every group plays a single round robin, and the best of each carry into a knockout bracket up to the
final. **How many groups, how big, how many qualify and what a win is worth, each season chooses for
itself**: a number that looks like a constant of the league is nearly always one season's.

- [The entities](#the-entities-and-what-holds-them-together): where a fact belongs
- [The life of a season](#the-life-of-a-season): what each stage opens and closes
- [The competition's own rules](#the-competitions-own-rules)
- [Stored and computed](#what-is-stored-and-what-is-computed)
- [What a write is checked against](#what-a-write-is-checked-against)
- [What the model permits](#what-the-model-permits-on-purpose): states that look like faults
- [The contract's terms](#the-contracts-terms-on-the-site): each clause's place on the site

A word in `code` after a rule is the code the backend refuses with; search for it to find the rule.

---

## The entities, and what holds them together

**Whether a fact outlives a season decides where it stands.**

- **It does:** the club, the person, the ground and the referee (`teams`, `spieler`, `spielorte`,
  `schiedsrichter`), each as it is today.
- **It does not:** the season (`saisons`), and a club's and a person's row in it (`saison_teams`,
  `saison_spieler`), which hold the group, the shirt colour, the contacts, the name played under and
  the squad.
- **Drawn from both:** the matchdays and the matches (`spieltage`, `spiele`).
- **Alone:** an application (`bewerbungen`), a registration (`registrierungen`) and its link
  (`invitations`), an answer about a match (`spielbestaetigungen`), a report (`spielberichte`), a
  line-up (`aufstellungen`), a picture (`pictures`), an address change (`address_changes`), a barred
  address (`ban_list`), an administrator's access (`grants`), a mail owed (`outbox`), a mailbox a
  form named (`mailbox_anchors`) and a recorded act (`action_log`).

### What is held true together

- **Saving a match is a write to its whole season.** A result fills the bracket in the same
  transaction and rewrites matches the request never named.
- **A matchday is held to nothing but the other matchdays of its phase.** How many matches it should
  hold follows from the season's rules, and only the draw writes both.
- **An application holds nothing after its acceptance.** `status` says a `saison_teams` row _was_
  written, not that it still stands. The acceptance is held to the rules of any entry
  (`fl_backend/app/api/teams/services.py :: find_entry_refusal`).
- **An answer about a match stays true however the match moves**, since it names the Ansetzung it
  was given for. No answer writes a match but a referee's decline, which lifts their booking. A row
  the match has moved past is closed by the hourly pass, or at once on the match day.
- **The log is a copy.** `record_id` names a record that may since be gone. An erasure reaches the
  log for the two addresses it can hold, an administrator's and a grant's.

---

## The life of a season

| Stage   | What opens it                         | What may happen                                                                                                                                                | What ends it                                                                                                                                                                                                                                          |
| ------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Planned | Creating it; always `future`          | Applications within their window, entries, the draw, an undraw. The public sees its stages alone                                                               | The activation, which nothing takes back                                                                                                                                                                                                              |
| Drawn   | `POST /saisons/{saison_id}/spielplan` | Dating the matchdays, booking grounds and referees. Its groups and shape stand (`rules_shape_after_spielplan`, `entry_gruppe_locked`)                          | An undraw, which gives up every booking, until an active season's start (`spielplan_undraw_outside_its_window`) and while no result, call-off or side set by hand (`spielplan_spiele_recorded`) and no report (`spielplan_berichte_submitted`) stands |
| Active  | `POST /saisons/{saison_id}/activate`  | Registrations until their window ends, before the start (`registrierung_window_reaches_saison_start`); a departed club's replacement and the swap of two clubs | Its `start_date`                                                                                                                                                                                                                                      |
| Started | The day of its start                  | Results, reports, line-ups. Points, seeding, order of ties and the forfeit's score stand (`rules_saison_started`)                                              | The next season's activation, once nothing is left unplayed (`activate_saison_unfinished`)                                                                                                                                                            |
| Past    | The next season's activation          | Correcting its last day. Its contacts reach no team page any more                                                                                              | Nothing: one closed by mistake is repaired at the database                                                                                                                                                                                            |

**Entering a club.**

1. An application is complete once its contacts have confirmed their own seats
   (`bewerbung_kontakte_unconfirmed`), the Trainer's within its own time or not at all.
2. Its acceptance founds the club, or enters the club that bears the name already, capitals aside, a
   retired one revived with its history.
3. A club is entered only into a planned season (`entry_saison_not_future`), into a group it runs
   (`entry_gruppe_not_offered`) with room (`entry_gruppe_full`), and never by hand while its own
   application is open (`team_entry_bewerbung_open`), whose people would confirm twice.
4. Once the groups are full, an application enters only in a departed club's place, until the start
   (`replace_saison_started`). From that start the hourly pass deletes what is still undecided.

**Changing the rules after the draw** means undrawing, changing them and drawing again. Every date,
booking, answer and line-up goes with the old Spielplan, and whoever was told of a match still to
come is mailed that it no longer holds. No club is taken out of a season, so the groups can then
only grow (`rules_gruppen_in_use`, `rules_capacity_below_use`). The squad's cap may fall as far as
the largest squad (`rules_kader_below_use`).

**Each of these judges the step, never the state it finds**, so a season with an odd value stays
repairable. The start day moves until a match has taken place (`saison_start_taken_place`), which
unlocks a season frozen too early. A season's id is the year of its start, given once at its
creation, and its two days stay in that year (`saison_outside_year`), since what belongs to it is
deleted by that year.

### What is retired and what is deleted

- **A season and a club's place in one are never deleted**: every record points at them.
- **A club, a ground, a referee and a squad row are retired by a day**, `inactive_since`, and
  revived by clearing it. Nothing else follows from it. A retired one is chosen for nothing new
  (`team_retired`, `booking_unknown_resource`), and one still needed is not retired
  (`retire_blocked`, `spielort_still_booked`, `schiedsrichter_still_assigned`).
- **A retired row keeps its name**: a new club or ground of that name is refused (`duplicate_key`),
  and it is the old one that returns. Referees may share a name, but no two live ones an address
  (`kontakt_email_taken`).
- **An erasure deletes a person.** A match they played keeps its shape and names nobody, „anonym“ on
  the pages; one still to come is open to fill again
  ([the privacy record](datenschutz.md#5-erasure-reaches-everyone-who-asks)).

---

## The competition's own rules

### Scoring

- What a result is worth is the season's `points`, in order from the win down
  (`rules_points_out_of_order`).
- A season either lets a level group match stand as a draw or sends it to a shoot-out. Where it
  does, no level result is saved without one, an abandoned match's included, since a forgotten one
  would cost the winner points in silence.
- A level knockout match is settled by a shoot-out, stored beside the result and never inside it.
- A no-show, and a match the league declares lost, take the score the season sets for a forfeit. It
  always names a winner (`rules_forfeit_sieger_not_ahead`), and the table counts it like any other.
  A report of a match declared lost counts for nothing.

### Groups and bracket

- A season runs the first of the groups `A` to `P`. Round _k_ of every group is matchday _k_, so no
  club plays twice on one and all groups finish together. An odd group leaves one club out a round.
- Groups times qualifiers is a power of two (`rules_bracket_impossible`). Every bracket plays for
  third place, on the final's matchday.
- **The whole season is drawn before anybody has qualified.** A side of a knockout match names what
  feeds it, a group's place or an earlier match, and a result fills it in. A group's places are
  decided on its last match's day, never while one of its matches has none.
- **A match that has been played keeps its clubs.** A save that would change who plays a later match
  with a result is refused (`later_result_stands`): that result goes first, on its own page.

### Playing

- Nothing is recorded before the season's start (`ergebnis_before_saison_start`), save that a match
  is called off or annulled. So the swap and a replacement, which the start locks, never hand one
  club's goals to another.
- A club leaves a season from the draw on (`austritt_before_spielplan`); before it another takes its
  place. A match before that day is still the club's; one from that day on is reported. Its place in
  the group falls to the club below, one on the podium stays empty. Its exit tells the opponents,
  its contacts and its pupils, and deletes its open registrations. Correcting an exit mails nobody.
- A goal or a card names a pupil of that side's squad (`spieler_not_in_kader`) or „Nicht erkannt“.
- A pupil stands in a line-up only once the league has released them (`spieler_not_released`). A
  squad still waiting shows on the Übersicht once the registration window is over.
- A line-up closes to the team some hours before kick-off
  (`fl_backend/app/shared/schemas/bounds.py :: AUFSTELLUNG_LOCK_HOURS`, `aufstellung_locked`). At
  that moment the public sees it, so neither side can answer the other's. One that is missing stops
  no match.

### Asking and telling

- A team is asked about each match once a signatory has confirmed, and answers seven days before it,
  or by the end of the next day for one set later, the site's reading of „unverzüglich“
  (`fl_backend/app/api/spielbestaetigungen/services.py :: deadline_of`). A late yes still counts,
  until kick-off, and a late no does not. A referee answers until kick-off.
- The request states what the team pays, due seven days before the match, or within two days for one
  set later (`:: kostenanteil_of`). A share changed since is told again, once a referee is booked.
- **Whoever was told of a match hears once what has changed since.** Each party's row holds the
  match as a mail last told it, the hourly pass compares, and what was taken back in between is told
  to nobody (`fl_backend/app/api/spielbestaetigungen/plan.py :: plan_of`).

---

## What is stored, and what is computed

- **The table and the scorers are counted on every read** from the matches and the adopted reports,
  so no correction leaves an old figure behind.
- **A match stores ids and no names.** A rename therefore reaches every match. A club's name comes
  from its row in that season, so a past season keeps the name it was played under; a ground's and a
  referee's are today's.
- **Two figures stay on the match, the rent and the fee**, since they are what this match agreed to
  pay and not a copy of today's price.
- **What the server composes is stored, what follows from other records is not**: a match's result
  text is, how many matches a matchday should have is not.

---

## What a write is checked against

Each rule stands in the one layer that can see what it judges:

- **The models**: a value's type, range and pattern, and how one payload's fields fit together.
- **The unique indexes** (`fl_backend/app/core/constraints.py :: UNIQUE_INDEXES`): one record per
  key, since only the database sees two writes racing for it.
- **The refusals in the services**: everything that spans several records. They answer with a code,
  and the frontend words it.
- **The pages** offer only what is allowed, and never replace a refusal, since a form may be out of
  date and a request need not come from it.

The database itself refuses no wrong shape, so
[a read-back follows every migration](backend/overview.md#data-access).

**Booking a referee** is judged once, for the save and for the list the editor offers
(`fl_backend/app/api/spiele/services.py :: judge_schiedsrichter_booking`): not one who is retired,
unconfirmed (`booking_unconfirmed_schiedsrichter`), whose licence nobody has seen
(`booking_without_schein`) or that ends before the match (`booking_schein_expires`), or whose own
club plays (`booking_own_team`).

**Who may see a value is another question than whether it may exist.** The router's guard decides
who may read, and the response model what they are shown: the public read of a match holds neither
money figure, though the record does.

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

| Clause                                               | What it governs                                                                                                                          | Its home on the site                                                                                                                                                                                                                                        |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Footer of every page                                 | The association's register entry                                                                                                         | `fl_frontend/src/core/brand.ts :: VEREINSREGISTER`, on the Impressum                                                                                                                                                                                        |
| Rubrum, § 2(1) and (4): „Mannschaftsverantwortliche“ | The two people who sign for a team                                                                                                       | The contact seats Ansprechperson and Stellvertretung ([`kontakte`](glossary.md#kontakte)), `fl_backend/app/shared/schemas/literals.py :: SIGNATORY_SEATS`; `SERVER_COPY.landing.questions.kontaktpersonen`; `SERVER_COPY.guide.kontakt.overview.contract`   |
| p. 1, § 2(3)                                         | The data a signatory gives and keeps current                                                                                             | `SERVER_COPY.legal.privacyNotice.provided`                                                                                                                                                                                                                  |
| § 2(7), p. 7: „Eventueller dritter Ansprechpartner“  | That a third contact, such as the Trainer, is optional and binds the team to nothing                                                     | The Trainer seat, which confirms no fixture and admits no pupil, and without which an application stands and is accepted; `SERVER_COPY.landing.questions.kontaktpersonen`                                                                                   |
| § 7(1), Anlage 1 D: „Turnierleitung“                 | Who states the official results and tables, a lasting tie and a no-show among them                                                       | The league's administration, which places a lasting tie by hand and records a no-show in the match editor                                                                                                                                                   |
| Anlage 1                                             | The competition's rules, word for word                                                                                                   | The page `fl_frontend/src/core/routes.ts :: ROUTES.spielordnung`, its text `SERVER_COPY.legal.spielordnung`, dated `fl_frontend/src/core/league.ts :: SPIELORDNUNG_AS_OF`                                                                                   |
| Anlage 1 A 1                                         | The groups and the knockout rounds                                                                                                       | The season's `rules.number_of_gruppen`, `rules.teams_per_gruppe` and `rules.qualifiers_per_gruppe`; `fl_backend/app/api/saisons/spielplan.py :: draw_spielplan`                                                                                             |
| Anlage 1 B 1: „Nachmeldungen“                        | That a late entry plays only with the league's prior consent                                                                             | `fl_backend/app/api/spieler/crud.py :: release_the_kader`                                                                                                                                                                                                   |
| Anlage 1 B 1 and B 2                                 | Which school year a pupil plays for                                                                                                      | The season's `rules.allowed_stufen`; `SERVER_COPY.landing.about.who` and `:: questions.playerAge`                                                                                                                                                           |
| Anlage 1 C 1                                         | A match's length                                                                                                                         | `SERVER_COPY.landing.about.rules`; `SERVER_COPY.guide.schiedsrichter.match`                                                                                                                                                                                 |
| Anlage 1 C 2 to C 4                                  | How a draw is decided, when a team substitutes and what a card costs                                                                     | `SERVER_COPY.guide.schiedsrichter.match`                                                                                                                                                                                                                    |
| Anlage 1 C 2 and D                                   | The points a result earns                                                                                                                | The season's `rules.points`                                                                                                                                                                                                                                 |
| Anlage 1 D                                           | The order that separates clubs level on points                                                                                           | The season's `rules.tiebreak_order`, applied by `fl_backend/app/api/teams/tabelle.py :: _break_tie`                                                                                                                                                         |
| Anlage 1 E 2                                         | The score a no-show is awarded                                                                                                           | The season's `rules.forfeit_ergebnis`; `SERVER_COPY.landing.questions.noShow`                                                                                                                                                                               |
| Anlage 2 B 1                                         | The shirt colour a club is assigned                                                                                                      | The [`trikot_farbe`](glossary.md#the-leagues-words) on the club's `saison_teams` row                                                                                                                                                                        |
| Anlage 2 B 3                                         | The shirt numbers a squad gives out                                                                                                      | `fl_backend/app/api/spieler/schemas.py :: KADER_NUMMER_MIN`, `:: KADER_NUMMER_MAX` and `:: KADER_NUMMER_RESERVE_KEEPER`                                                                                                                                     |
| § 1(3)                                               | When the agreement ends                                                                                                                  | `SERVER_COPY.landing.questions.months`                                                                                                                                                                                                                      |
| § 3(2)                                               | When a club confirms a fixture                                                                                                           | `fl_backend/app/shared/schemas/bounds.py :: SPIELBESTAETIGUNG_DEADLINE_DAYS`; `fl_backend/app/api/spielbestaetigungen/services.py :: deadline_of`                                                                                                           |
| § 3(2): who confirms                                 | That a club's signatories confirm a fixture in text form                                                                                 | `fl_backend/app/api/spielbestaetigungen/person_router.py :: _answering_seat`                                                                                                                                                                                |
| § 4(5): the team's release                           | That a club's signatories admit a pupil to its squad                                                                                     | `fl_backend/app/api/identity/crud.py :: refuse_without_a_signatory_seat`, through `fl_backend/app/api/registrierungen/person_router.py :: admit`; `SERVER_COPY.landing.join.register`, `:: questions.joinKader` and `SERVER_COPY.mail.invitation.admission` |
| § 4(5): the league's release                         | That a pupil plays only once the league has released them too                                                                            | `fl_backend/app/api/spieler/crud.py :: release_the_kader`; `fl_backend/app/api/aufstellungen/services.py :: find_unreleased_refusal`; `SERVER_COPY.landing.join.register`, `:: questions.joinKader` and `SERVER_COPY.mail.kader.lead`                       |
| § 4(5): the rules                                    | That a registering pupil acknowledges and accepts Anlage 1                                                                               | The form's required box, `fl_frontend/src/app/(classic)/registrierung/submitRegistrierung.ts :: submitRegistrierung`                                                                                                                                        |
| § 7(1), Anlage 3 E                                   | Who decides a fine                                                                                                                       | `SERVER_COPY.landing.questions.noShow`                                                                                                                                                                                                                      |
| Anlage 3 A 1, § 5(1)                                 | That a team pays no participation fee                                                                                                    | `SERVER_COPY.landing.questions.costs`                                                                                                                                                                                                                       |
| Anlage 3 A 2: the Kostenbeitrag                      | The fixed sum a team pays for each match                                                                                                 | `fl_frontend/src/core/bounds.ts :: KOSTENBEITRAG_EUROS`; `SERVER_COPY.landing.questions.costs`                                                                                                                                                              |
| Anlage 3 A 3: the passed-on costs                    | That the rent and the referee's fee are passed on                                                                                        | `fl_backend/app/api/spielbestaetigungen/services.py :: kostenanteil_of`; `SERVER_COPY.landing.questions.costs`                                                                                                                                              |
| Anlage 3 A 3: telling the amount                     | That a club is told its costs with the fixture                                                                                           | The request mail, `fl_backend/app/api/outbox/schemas.py :: FLSpielRequestData`, and the Kostenanteil when it changes, `:: FLSpielKostenbeitragData`                                                                                                         |
| Anlage 3 A 3: the cap                                | The Kostenanteil above which a team must agree in text form                                                                              | `fl_frontend/src/core/bounds.ts :: KOSTENANTEIL_CAP_EUROS`                                                                                                                                                                                                  |
| Anlage 3 A 4                                         | When the Kostenbeitrag and the Kostenanteil fall due                                                                                     | `fl_backend/app/api/spielbestaetigungen/services.py :: KOSTENBEITRAG_DUE_DAYS` and `:: KOSTENBEITRAG_SHORT_NOTICE_DAYS`                                                                                                                                     |
| Anlage 3 B 1 and B 2                                 | The admission prices, and the members' free entry                                                                                        | `SERVER_COPY.landing.about.admission`                                                                                                                                                                                                                       |
| Anlage 3 B 3 and B 4                                 | Who keeps the presale, and the split of the takings at the gate; the agreement names no online sale, whose takings the association keeps | `SERVER_COPY.landing.about.purpose`; `SERVER_COPY.landing.questions.tickets`, each worded anew while the association sells online too                                                                                                                       |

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
