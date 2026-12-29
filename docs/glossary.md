# Glossary

**Purpose:** what each German word of the league and of the website means, and where it lives in the
code.

Translating it in your head is fine; translating it in code is not.

---

## Core entities

### `Saison`

**Is:** the competition year, carrying the `rules` that configure how it is played and the windows
for applying to play it and registering for it. Its id is the year as a fixed-length string, never
an ObjectId.\
**In code:** `fl_backend/app/api/saisons/schemas.py :: FLSaison`, its windows `:: FLSaisonBewerbung`
and `:: FLSaisonRegistrierung`.\
**See:** [`domain.md`](domain.md#the-life-of-a-season).

### `Spiel`

**Is:** one match, the central entity: fixtures, results, the league table and the bracket are all
views of matches. A match stores its teams' ids and no name, and is never a `Spieltag`, the round it
belongs to.\
**In code:** `fl_backend/app/api/spiele/schemas.py :: FLSpiel` stored, `:: FLSpielJoined` and
`:: FLSpielJoinedAdmin` served.\
**See:** [`domain.md`](domain.md#what-is-stored-and-what-is-computed).

### `Spieltag`

**Is:** a matchday, a block of matches within one phase of a season and never a single `Spiel`. It
holds its `position` in that phase and, once somebody sets one, a date range. Its label is derived
on read and stored nowhere.\
**In code:** `fl_backend/app/api/spieltage/schemas.py :: FLSpieltag`; the label is
`fl_frontend/src/features/spieltage/spieltagLabel.ts :: spieltagLabel`.\
**See:** [`domain.md`](domain.md#what-is-held-true-together).

### `Team`

**Is:** a club as it stands today, in a season-independent `teams` document; its group, its
`austritt`, the name a season was played under and its table come from a `saison_teams` row and the
matches. The people who run the league are never a `Team`: on screen they are „Organisation“.\
**In code:** `fl_backend/app/api/teams/schemas.py :: FLTeam`, joined by
`fl_backend/app/api/teams/services.py :: build_team_pipeline`.\
**See:** [`domain.md`](domain.md#the-entities-and-what-holds-them-together).

### `Spieler`

**Is:** a player, a person whose season-specific facts (squad membership, captaincy, retirement)
live on a `saison_spieler` row rather than on the person. The shirt `nummer` is a string, never a
number.\
**In code:** `fl_backend/app/api/spieler/schemas.py :: FLSpielerRecord` stored, `:: FLSpielerPublic`
served to the base tier.

### `Kader`

**Is:** one team's squad in one season, as its own contact seats see it: every `saison_spieler` row
the team holds for that season, live and ausgetragen alike. The seats read and edit it, and the code
names it `kader` wherever it means it, its cap included. The word also names an application's
`kader`, the school's estimate in two counts, and a pupil's own squad row of one season.\
**In code:** `fl_backend/app/api/spieler/schemas.py :: FLKaderResponse` over `:: FLKaderRow`, its
cap `fl_backend/app/api/spieler/schemas.py :: FLKaderRoom`; the other senses
`fl_backend/app/api/bewerbungen/schemas.py :: FLBewerbungKader` and
`fl_backend/app/api/spieler/schemas.py :: FLSpielerSelfKaderRow`.

### `Schiedsrichter`

**Is:** a referee, entered by their address, by the league or by a contact person of their club, who
gives their name on their confirmation; two referees may share a name, and one address holds one
live row. On a match a referee is referenced as `{schiedsrichter_id, payment}`, the two names joined
beside it at read; a null `schiedsrichter_id` names nobody, a played match's referee erased since.\
**In code:** `fl_backend/app/api/schiedsrichter/schemas.py :: FLSchiedsrichter`; on a match
`fl_backend/app/api/spiele/schemas.py :: FLSpielSchiedsrichterFieldRecord`.

### `Schiedsrichterschein`

**Is:** a referee's licence, which an administrator checks live in the DFBnet app and records as its
last day, `schein_expires_on`, beside who looked and when. The server judges it on its own Berlin
day as `schein_state`: `valid` through its last day, else `missing`, a licence nobody has seen
included.\
**In code:** `fl_backend/app/api/schiedsrichter/schemas.py :: schein_state_of`.

### `Spielort`

**Is:** a venue, the playing location, referenced on a match as `{spielort_id, mietpreis}`, the
venue's current `name`, `maps_query` and `note` joined beside it at read. `maps_query` is the
venue's name and whole postal address in one string, searched on Google Maps. `note` says what
everybody coming has to know, such as which gate is open; pages and mails show it.\
**In code:** `fl_backend/app/api/spielorte/schemas.py :: FLSpielort`; on a match
`fl_backend/app/api/spiele/schemas.py :: FLSpielortFieldRecord`.

### `Bewerbung`

**Is:** one school's application to play one season, naming either a club already in the league
(`team_id`) or a new school (`schule`), its contact persons and its wishes, and decided once by an
administrator. It is not a `Registrierung`, a pupil's entry into a team already playing.\
**In code:** `fl_backend/app/api/bewerbungen/schemas.py :: FLBewerbung`.\
**See:** [`domain.md`](domain.md#what-is-held-true-together).

### `Registrierung`

**Is:** one pupil's registration to play one season for one team, submitted through that team's
`Einladung` and decided by its Ansprechperson or Stellvertretung; `status` is `submitted` or
`declined`, because an admission deletes the row. It is not a `Bewerbung`, a school applying to
play, and it puts the pupil on no squad until one of those two admits them.\
**In code:** `fl_backend/app/api/registrierungen/schemas.py :: FLRegistrierungRecord`.\
**See:** [`domain.md`](domain.md#what-is-held-true-together).

### `Spielbestätigung` · `Spielbestaetigung`

**Is:** one party's answer about one `Ansetzung` of one fixture, stored as a row of
`spielbestaetigungen`: a club's, given by whichever of its confirmed Ansprechperson and
Stellvertretung answers first, a booked referee's, or one an administrator records for either. It is
not a [`Bestätigung`](#bestätigung--confirmation), and it confirms nothing about the person
answering.\
**In code:** `fl_backend/app/api/spielbestaetigungen/schemas.py :: FLSpielbestaetigungRecord`, its
state `fl_backend/app/api/spielbestaetigungen/services.py :: state_of`.\
**See:** [`domain.md`](domain.md#what-is-held-true-together).

### `Spielbericht`

**Is:** one played fixture's report in `spielberichte`, written by its booked referee. While it is
missing, the site reminds the referee once, by mail, from a day after the kick-off. It proposes a
result (`ergebnis_vorschlag`, never a club's `vorschlag` of a date): the fixture's result is never
written from it, only by an administrator in the match editor. Its `bericht.adopted` flag holds that
an administrator's save decided on what the referee last wrote, and the referee's next write lowers
it: the report reads adopted where the saved result is the proposal, and set aside where the save
kept another, so it awaits nothing and leaves the Übersicht. A null `spieler_id` is a pupil erased
since, or a card's player nobody could name.\
**In code:** `fl_backend/app/api/spielberichte/schemas.py :: FLSpielbericht`, its state
`fl_backend/app/api/spielberichte/services.py :: bericht_state_of`.\
**See:** [`domain.md`](domain.md#what-is-held-true-together).

### `Aufstellung`

**Is:** one club's line-up for one fixture: the pupils it fields, which of them start, the
`Formation` they start in and each starter's `slot`, one document per club per fixture in
`aufstellungen`, entered by the club's contact seats until it locks. A `slot` is a spot among the
formation's eleven, 0 the keeper, then each line from the back, left to right, and null under
`ohne`; it counts for a starter alone. An entry with a null `spieler_id` names nobody, a played
match's pupil erased since, and keeps its `slot`. It is no part of the `Spielbericht`, and not the
`Kader` it picks from.\
**In code:** `fl_backend/app/api/aufstellungen/schemas.py :: FLAufstellung`, its clocks
`fl_backend/app/api/aufstellungen/services.py :: aufstellung_marks`.\
**See:** [`domain.md`](domain.md#the-competitions-own-rules).

---

## Attributes and values

### `Tore`

**Is:** the goals each side scored, `None` while the match is unplayed. In the statistics
`tore_scored` and `tore_conceded` are two counts, not two spellings of one.\
**In code:** `fl_backend/app/api/spiele/schemas.py :: FLSpiel`.

### `Ergebnis`

**Is:** the result, the final score as a string, `"3:1"`, or null when unplayed, composed by the
server from the two `tore` values. A shoot-out is never part of it.\
**In code:** `fl_backend/app/api/spiele/schemas.py :: FLSpiel`.

### `Elfmeterschießen`

**Is:** `elfmeterschiessen` on a match, the penalty shoot-out's own scoreline, null on every match
that did not finish level, on every no-show and on every match the league declares lost. In the
knockout it decides who advances. A group match holds one only in a season whose `points` are of the
kind `elfmeterschiessen`, and the table then counts the match by it.\
**In code:** `fl_backend/app/api/spiele/schemas.py :: FLSpielElfmeterschiessen`.\
**See:** [`domain.md`](domain.md#the-competitions-own-rules).

### `Gruppe`

**Is:** a group within a season, one of the closed set `A` through `P` on the `saison_teams` row; a
season runs the first `rules.number_of_gruppen` of them.\
**In code:** `fl_backend/app/shared/schemas/literals.py :: FLGruppenNames`.

### `Spielplan`

**Is:** a season's whole draw, every matchday and every fixture of one season, composed in one
operation from its `rules` and the clubs entered. Whether a season is drawn is read off its stored
fixtures, never off the `spielplan` watermark, which only dates the draw. It is also the public page
showing it, whose address segment is `spielplan`.\
**In code:** `fl_backend/app/api/saisons/spielplan.py :: draw_spielplan`; the watermark
`fl_backend/app/api/saisons/schemas.py :: FLSaisonSpielplan`.\
**See:** [`domain.md`](domain.md#the-life-of-a-season).

### `spiel_nr`

**Is:** a match's number within its season, an `int` above 0 that is unique within the season rather
than globally, by which a `Quelle` names a match.\
**In code:** `fl_backend/app/core/constraints.py :: uniq_saison_id_spiel_nr`.

### `saison_phase`

**Is:** the stage of the season, a stored closed set in bracket order.\
**In code:** `fl_backend/app/api/spiele/schemas.py :: PHASE_ORDER`.

### `sonderereignis`

**Is:** what happened to a fixture beyond being played, one of a closed set, or `null` where there
is nothing to say. It is not a delete: the match keeps its row, its `spiel_nr` and its bracket slot,
and a no-show still counts in the table through its awarded result. `spielverlust_team1` and
`spielverlust_team2` name the side a played match is declared lost for, the rules' „Spielverlust“,
on the public pages „Von der Liga gewertet“ and in the match editor „Spielverlust“ with the club's
name.\
**In code:** `fl_backend/app/shared/schemas/literals.py :: FLSonderereignis`; the groupings each
reader asks, `fl_backend/app/api/spiele/schemas.py :: SONDEREREIGNIS_FORFEITED_BY` among them.\
**See:** [`domain.md`](domain.md#the-competitions-own-rules).

### `Paarung`

**Is:** which two clubs meet in one fixture and what they produced: each side's club and goals, the
shoot-out record and the `sonderereignis`. It is neither the `Aufstellung`, the pupils a club
fields, nor the `Ansetzung`, when and where the fixture is set.\
**In code:** `fl_backend/app/api/spiele/schemas.py :: FLSpiel`'s `team1`, `team2`,
`elfmeterschiessen` and `sonderereignis`.

### `Formation`

**Is:** the shape an `Aufstellung`'s starters stand in on the pitch, its outfield lines from the
back such as `4-4-2`, or `ohne` for a line-up drawn without one. It is „Formation“ on screen and
`formation` in code, never „Aufstellung“, which is the line-up.\
**In code:** `fl_backend/app/shared/schemas/literals.py :: FLAufstellungFormation`.

### `Ansetzung`

**Is:** the `date`, `time`, ground and two sides a fixture is set for, as a `Spielbestätigung`
answers about them; a change to any of the five is a new Ansetzung. It is neither the `Paarung` nor
the `Spieltag`.\
**In code:** `fl_backend/app/api/spielbestaetigungen/services.py :: ANSETZUNG_QUELLEN` and
`:: ansetzung_values_of`; stored on a row as
`fl_backend/app/api/spielbestaetigungen/schemas.py :: FLSpielbestaetigungAnsetzung`.

### `Einteilung`

**Is:** the mail telling a booked referee of one fixture's current `Ansetzung`, owed once per
referee and Ansetzung and leading to their panel. It is not the booking, which is the match editor's
write.\
**In code:** `fl_backend/app/api/outbox/schemas.py :: FLSpielEinteilungData`; the mail
`fl_frontend/src/core/mail/spielEmail.ts :: buildSpielEinteilungEmail`.

### `Einsatz`

**Is:** a fixture booked to a referee, as their own Übersicht of one season lists it, with the
newest `Spielbestätigung` row asking them about it.\
**In code:** `fl_backend/app/api/schiedsrichter/schemas.py :: FLSchiedsrichterSpiel`, served by
`fl_backend/app/api/schiedsrichter/person_router.py :: get_self_spiele`.

### `vorschlag`

**Is:** `answer.vorschlag`, the date and hour a club's decline proposes instead of the Ansetzung;
and, as a row's state, what a club still to answer sees while the other club's decline proposes a
date. The state never means this club proposed anything, and a proposal moves nothing: one the
league turns down leaves the date settled, „Termin bleibt“ on screen.\
**In code:** `fl_backend/app/api/spielbestaetigungen/schemas.py :: FLSpielbestaetigungState` and
`:: FLSpielbestaetigungAppointment`.

### `Zusage`

**Is:** two acts sharing the word and nothing else: a club's or a booked referee's agreement to an
Ansetzung (`answer.kind` `agreed`, pressed as „Zusagen“), and the league's acceptance of a
`Bewerbung` and the mail announcing it. Neither is a `Bestätigung`, a person's own answer about
their own record.\
**In code:** `fl_backend/app/api/spielbestaetigungen/schemas.py :: FLSpielbestaetigungAnswerKind`;
`fl_frontend/src/core/mail/bewerbungEmail.ts :: buildBewerbungZusageEmail`.

### `Absage`

**Is:** the league's or a team's refusal of an application or a registration and its mail; and, in
code alone, a referee's decline of a booking (`answer.kind` `declined`), which on screen is
„Ablehnen“ and reads „Abgelehnt“. A fixture called off is neither: a page names it by its
`sonderereignis`'s own word, such as „Ausgefallen“, where the confirmation rows read `cancelled`.\
**In code:** `fl_frontend/src/core/mail/bewerbungEmail.ts :: buildBewerbungAbsageEmail`,
`fl_frontend/src/core/mail/registrierungEmail.ts :: buildRegistrierungAbsageEmail`;
`fl_frontend/src/app/area/(person)/schiedsrichter/(list)/[saison]/answerEinsatz.ts :: declineEinsatz`.

### `Quelle`

**Is:** where a side of a fixture comes from: `team1_quelle` and `team2_quelle`, a structural
reference naming what feeds that side of the bracket, a group placing or a match outcome, never
display text.\
**In code:** `fl_backend/app/api/spiele/schemas.py :: FLSpielQuelle`, resolved by
`fl_backend/app/api/spiele/services.py :: resolve_bracket`.

### `Platz`

**Is:** the `platz` a Tabelle row and a bracket reference carry, `1` being the group winner. It is
also a place on the podium, one to four, served by position rather than as a field, and a scorer's
rank on the Torschützen, which pupils level on goals share.\
**In code:** `fl_backend/app/api/spiele/schemas.py :: FLSpielQuelle`;
`fl_backend/app/api/teams/schemas.py :: FLTabelleRow`; the podium
`fl_backend/app/api/saisons/schemas.py :: FLLandingDecided`; the scorer's
`fl_backend/app/api/saisons/torschuetzen.py :: FLTorschuetze`.

### `Ausgang`

**Is:** which side of a match a reference names: `ausgang` inside a `spiel` reference, `sieger` or
`verlierer`, `verlierer` feeding only the match for third place. A level match with no shoot-out has
neither.\
**In code:** `fl_backend/app/api/spiele/schemas.py :: FLSpielQuelle`.\
**See:** [`domain.md`](domain.md#the-competitions-own-rules).

### `Herkunft`

**Is:** the German for three origins sharing nothing but the word: what feeds a side of a knockout
fixture, the kind of actor behind a logged act, and whether an application names a new school. None
is a stored field of its own.\
**In code:** `fl_frontend/src/features/spiele/blocks.ts :: quelleWords`;
`fl_backend/app/api/action_log/schemas.py :: FLActionLogRecord`'s `by`;
`fl_backend/app/api/bewerbungen/schemas.py :: FLBewerbungListRow`'s `new_school`.

### `austritt`

**Is:** a record on the `saison_teams` row: a team out of one season, never out of the league. Its
absence is the null, and no boolean records the same fact.\
**In code:** `fl_backend/app/api/teams/schemas.py :: FLAustritt`; its German is
`fl_frontend/src/core/copy/shared.ts :: COPY.shared.austritt`, read through
`fl_frontend/src/features/teams/team.ts :: austrittState` and `:: austrittChip`.\
**See:** [`domain.md`](domain.md#the-competitions-own-rules).

### `is_nachnominiert`

**Is:** a marker on a squad row entered later: its registration was submitted after the season's
registration window ended, which stands the row outside `max_kader_size`.\
**In code:** `fl_backend/app/api/spieler/schemas.py :: FLSaisonSpielerRow`; the verdict
`fl_backend/app/api/saisons/services.py :: entry_is_a_nominee`.

### `Freigabe` · `released_on`

**Is:** the league's release of one squad row for play, which the participation agreement requires
before a registered pupil plays, a late entry included: the day it was given, on the
`saison_spieler` row, null while the row waits. Every admission writes it null, a retired row's
re-admission included. An administrator releases every waiting live row of one club's squad in one
press, or one pupil's alone, „Freigeben“ on screen and `release` in code.\
**In code:** `fl_backend/app/api/spieler/schemas.py :: FLSaisonSpielerRow`; the squad's press
`fl_backend/app/api/teams/admin_router.py :: post_kader_release`, one pupil's
`POST /spieler/{spieler_id}/saisons/{saison_id}/release`; the line-up's refusal
`fl_backend/app/api/aufstellungen/services.py :: find_unreleased_refusal`.

### `rolle`

**Is:** which of a squad's leading roles a player holds, the Kapitän or the Co-Kapitän of one team
for one season. It is held on the `saison_spieler` row as one nullable closed set, null being the
ordinary state, and it is never a contact [`seat`](#seat).\
**In code:** `fl_backend/app/api/spieler/schemas.py :: FLSpielerRolle`.

### `admin_tier`

**Is:** `owner` or `administration`, the tier of access to the league's administration a grant row
holds; `owner` stands on exactly one row and alone adds, removes and hands over administrators. In
code `admin` names the administration area, so the tier is always `admin_tier`, and it is neither
`rolle` nor the session's `isAdmin`. On screen the `owner` tier is „Leitung“ and the
`administration` tier „Verwaltung“.\
**In code:** `fl_backend/app/shared/schemas/literals.py :: FLAdminTier`, held to one owner by
`fl_backend/app/core/constraints.py :: UNIQUE_INDEXES`' `uniq_grant_owner`; the screen words
`fl_frontend/src/core/copy.ts :: OWNER_TIER` and
`fl_frontend/src/core/copy/shared.ts :: COPY.shared.administration`.

### `stufe`

**Is:** the Halbjahr of the Hessen Oberstufe a player is in, a nullable closed set on the
`saison_spieler` row, of which each season's `allowed_stufen` names those its squad form offers. It
is not an age, and inside `oberstufengymnasium` and `stufengroesse` the word means something else.\
**In code:** `fl_backend/app/shared/schemas/literals.py :: FLSpielerStufe`;
`fl_backend/app/api/saisons/schemas.py :: FLSaisonRules`' `allowed_stufen`.

### `stufengroesse`

**Is:** one number on an application: how many pupils are in the whole Abi-Jahrgang the team comes
from, pupils who will never play included, rather than the squad it expects to field. It counts no
`stufe` and is checked against nothing once submitted.\
**In code:** `fl_backend/app/api/bewerbungen/schemas.py :: FLBewerbung`'s `stufengroesse`.

### `wunschgegner`

**Is:** a school's free-text wish on its application for the side it would like to meet on the first
Spieltag, or null where it named nobody. It is a string, never a club reference, and the `Spielplan`
decides the pairings.\
**In code:** `fl_backend/app/api/bewerbungen/schemas.py :: FLBewerbung`'s `wunschgegner`.

### `Kürzel` · `shorthand`

**Is:** the letters a club is known and identified by league-wide, unique across every club, retired
ones included. A season's read serves the code its `saison_teams` row was played under, so a code on
screen is no key to look the club up by.\
**In code:** `fl_backend/app/shared/schemas/custom.py :: CustomShorthand`, held unique by
`fl_backend/app/core/constraints.py :: uniq_shorthand`.

### `schulform`

**Is:** which kind of school a club is, a closed set on the season-independent `teams` document and
on a new school's application, G8 and G9 being two values. Null means nobody recorded one, never a
school of no kind.\
**In code:** `fl_backend/app/shared/schemas/literals.py :: FLSchulform`; its German
`fl_frontend/src/core/copy/shared.ts :: COPY.team.schulformOption`.

### `trikot_farbe`

**Is:** the kit colour a club plays a season in, one of the league's own colours as a slug, on the
`saison_teams` row, assigned by an administrator or null before one is. An application's
`trikot.wunschfarbe` is the same set as a wish, and nothing copies it into the assignment.\
**In code:** `fl_backend/app/shared/schemas/literals.py :: FLTrikotFarbe`; names and hex
`fl_frontend/src/core/trikotFarben.ts :: TRIKOT_FARBEN`.

### `kontakte`

**Is:** the people the league reaches a team through, in three seats: an Ansprechperson, a
Stellvertretung and a Trainer. They stand on a `saison_teams` row and on an application, and they
are one season's people: a new season collects them again. The Ansprechperson and the
Stellvertretung are the participation agreement's „Mannschaftsverantwortliche“, who sign it for the
team, so only they confirm a fixture and admit a pupil. The Trainer is its „dritter
Ansprechpartner“, who may be a minor and binds the team to nothing: the seat reads every team page
and mail, enters line-ups and edits the squad.\
**In code:** `fl_backend/app/api/teams/schemas.py :: FLSaisonTeamKontakte` over `:: FLKontaktperson`
and `:: FLKontaktKenntnisnahme`.\
**See:** [`domain.md`](domain.md#the-entities-and-what-holds-them-together).

### `seat`

**Is:** one place in `kontakte`, „Sitz“ on screen: the Ansprechperson, the Stellvertretung or the
Trainer, on a `saison_teams` row and on an application. Each seat holds one person, and one person
holds two where `trainer_is_also` names the Trainer's second, acting from the second where it binds
the team. It is never `rolle`, the captaincy.\
**In code:** `fl_backend/app/shared/schemas/literals.py :: FLKontaktSeat`, every module iterating
`:: KONTAKT_SEATS`; a signed-in person's seats
`fl_backend/app/api/identity/schemas.py :: FLSubjectSeat`; the two binding the team
`fl_backend/app/shared/schemas/literals.py :: SIGNATORY_SEATS`.

### `Einwilligung` · `Kenntnisnahme`

**Is:** one stored key over two vocabularies: the block stored under `einwilligung`. On a pupil, a
referee and a pending registration it is an Einwilligung, the person's own consent. On a contact
seat it is a Kenntnisnahme, an acknowledgement that the details are held, and the seat's person's
own answer to their link is a `Bestätigung`. Each consent in it is a choice of its own: a name or
the media, on the website or on Instagram, and on a seat WhatsApp.\
**In code:** `fl_backend/app/api/spieler/schemas.py :: FLEinwilligung`;
`fl_backend/app/api/registrierungen/schemas.py :: FLRegistrierungEinwilligung`;
`fl_backend/app/api/teams/schemas.py :: FLKontaktKenntnisnahme`; the evidence
`fl_backend/app/shared/schemas/einwilligung.py :: FLEinwilligungEvidenceSet`.

### `inactive_since`

**Is:** the day something left: a nullable `YYYY-MM-DD` date on `teams`, `saison_spieler`,
`spielorte` and `schiedsrichter` marking a retired row, null while it is current, a date and never a
boolean. Retiring across the league is _stilllegen_ and taking a row out of one season's squad
_austragen_, both `retire` in code; leaving one season is an `austritt`.\
**In code:** the record model of each of those collections
(`fl_backend/app/readback.py :: RECORD_MODELS`).

### `Statistik`

**Is:** the league table's figures, computed per team and season from the group phase's `spiele` on
every read and stored nowhere.\
**In code:** `fl_backend/app/api/teams/schemas.py :: FLTeamStatistik`, counted by
`fl_backend/app/api/teams/services.py :: build_statistik_by_team`.\
**See:** [`domain.md`](domain.md#what-is-stored-and-what-is-computed).

### `Sieg` · `Unentschieden` · `Niederlage`

**Is:** a win, a draw and a loss, what a played match gives a club, each worth the points the
season's rules set. A group match decided by an `Elfmeterschießen` is a win or a loss in the
shoot-out, counted apart from the three, and a season deciding level group matches so has no draw.\
**In code:** counted as `siege`, `unentschieden`, `niederlagen`, `siege_elfmeterschiessen` and
`niederlagen_elfmeterschiessen` on `fl_backend/app/api/teams/schemas.py :: FLTeamStatistik`, worth
`win_points`, `draw_points`, `loss_points`, `elfmeterschiessen_win_points` and
`elfmeterschiessen_loss_points` on the two kinds of
`fl_backend/app/api/teams/schemas.py :: FLSaisonPoints`.

### `punkte`

**Is:** what a club holds in one season's table, its points: the sum of what its wins, draws and
losses are worth, those in a shoot-out included. The worths are spelled `points`, a season's
`rules.points`.\
**In code:** `fl_backend/app/api/teams/schemas.py :: FLTeamStatistik`'s `punkte`.

### `mietpreis` · `default_mietpreis`

**Is:** two fields of a rental price, never one copy: `mietpreis` is what one fixture agreed to pay
for its venue, stored on the match, and `default_mietpreis` is the venue's current price,
„Mietpreis“ on screen. A change of the venue's price never reaches a fixture.\
**In code:** `fl_backend/app/api/spiele/schemas.py :: FLSpielortFieldPayload`;
`fl_backend/app/api/spielorte/schemas.py :: FLSpielort`.\
**See:** [`domain.md`](domain.md#what-is-stored-and-what-is-computed).

### `payment` · `default_payment`

**Is:** the referee's fee, „Honorar“ on screen, in the same split as `mietpreis`: `payment` is what
one fixture paid its referee, and `default_payment` the referee's current fee.\
**In code:** `fl_backend/app/api/spiele/schemas.py :: FLSpielSchiedsrichterFieldPayload`;
`fl_backend/app/api/schiedsrichter/schemas.py :: FLSchiedsrichter`.\
**See:** [`domain.md`](domain.md#what-is-stored-and-what-is-computed).

### `Kostenbeitrag` · `Kostenanteil`

**Is:** the two parts of what a team pays for each of its fixtures, both due on one day. The
`Kostenbeitrag` is the fixed sum the league's contract sets for every match. The `Kostenanteil` is
the team's half of the fixture's `mietpreis` and half of its `payment`, the costs the league passes
on, and it alone is held to the cap above which the team must agree in text form. The request mail
and its reminder state both, and no fixture stores either. The mail telling an asked club its
Kostenanteil after a change is named after it. Each names the league's account to pay to where the
host sets one, read from the frontend's environment and never stored. The stored names
`kostenbeitrag_mietpreis`, `kostenbeitrag_payment`, `kostenbeitrag_due_on` and the mail kind
`spiel_kostenbeitrag` hold the Kostenanteil under the word `kostenbeitrag`, since renaming a stored
name is a migration.\
**In code:** the two figures, `fl_frontend/src/core/bounds.ts :: KOSTENBEITRAG_EUROS` and
`:: KOSTENANTEIL_CAP_EUROS`; the Kostenanteil
`fl_backend/app/api/spielbestaetigungen/services.py :: kostenanteil_of`, on
`fl_backend/app/api/outbox/schemas.py :: FLSpielRequestData`; the mail
`fl_backend/app/api/outbox/schemas.py :: FLSpielKostenbeitragData`, built by
`fl_frontend/src/core/mail/spielEmail.ts :: buildSpielKostenbeitragEmail`; the account is
`fl_frontend/src/core/config.ts :: environment`'s `KOSTENBEITRAG_IBAN`.\
**See:** [`domain.md`](domain.md#the-competitions-own-rules);
[`ops/spec.md`](ops/spec.md#15-the-environments).

### `saison_teams` · `saison_spieler`

**Is:** the season junctions, two collections joined at read time into a team or a player, which is
what makes a team and a player season-scoped at all. In the address
`/teams/{team_id}/saisons/{saison_id}`, `saisons` names the junction row, not a season.\
**In code:** `fl_backend/app/api/teams/schemas.py :: FLSaisonTeamRecord`;
`fl_backend/app/api/spieler/schemas.py :: FLSaisonSpielerRow`.\
**See:** [`domain.md`](domain.md#the-entities-and-what-holds-them-together).

### `Tabelle`

**Is:** the screen word for one season's standings, the league table, and for the public page
showing them, whose address segment is `tabelle`.\
**In code:** `fl_frontend/src/core/routes.ts :: ROUTES.tabelle`; the figures are the `Statistik`
entry's, served by `fl_backend/app/api/saisons/public_router.py :: get_tabelle`; a group's rows are
drawn by `fl_frontend/src/kit/TabelleTable.tsx :: TabelleTable`.

### `Torschützen`

**Is:** the screen word for one season's scorers ranked by their goals, and for the public page
listing them, whose address segment is `torschuetzen`.\
**In code:** `fl_frontend/src/core/routes.ts :: ROUTES.torschuetzen`; the count and the ranking are
`fl_backend/app/api/saisons/torschuetzen.py :: count_tore` and `:: rank_torschuetzen`; the rows are
drawn by `fl_frontend/src/kit/TorschuetzenTable.tsx :: TorschuetzenTable`.\
**See:** [`domain.md`](domain.md#what-is-stored-and-what-is-computed).

### `Vorstand` · `amt`

**Is:** the four members of the Frankfurt League e. V.'s board, the two chairs first by the list's
order, each with their office (`amt`) as the Impressum renders it, any two representing the
association jointly; content in code, never stored.\
**In code:** `fl_frontend/src/core/brand.ts :: VORSTAND` and `:: VORSTAND_JOINTLY`; the landing's
`fl_frontend/src/core/league.ts :: ORGANISERS`.

### `Disziplinarausschuss`

**Is:** the league's disciplinary committee, which the participation agreement sets up and which
decides the fines it lists, a no-show's among them, and an abandoned match's „Spielwertung“. The
site names it where it says who decides a fine, and records nothing of it.\
**In code:** `fl_frontend/src/core/serverCopy.ts :: SERVER_COPY.landing.questions.noShow`.

### `Spielordnung`

**Is:** the participation agreement's Anlage 1, headed „Wettbewerbs- und Fußballordnung“, and the
public page stating it word for word, `/spielordnung`, which the footer names „Spielordnung“. The
agreement names it three ways: „Spiel- und Verhaltensordnung“ (§ 1(2)), „Wettbewerbs- und
Fußballordnung“ (its own heading and § 7(1)) and „Wettbewerbs- und Verhaltensregeln“ (§ 4(5)). A
pupil accepts it with their `Registrierung`, whose server action refuses an unticked box and which
stores none of it. It is neither the [`Nutzungsbedingungen`](#nutzungsbedingungen--terms) nor a
consent.\
**In code:** `fl_frontend/src/core/routes.ts :: ROUTES.spielordnung`; the text
`fl_frontend/src/core/serverCopy.ts :: SERVER_COPY`'s `legal.spielordnung`, dated
`fl_frontend/src/core/league.ts :: SPIELORDNUNG_AS_OF`; the acceptance
`fl_frontend/src/app/(classic)/registrierung/submitRegistrierung.ts :: submitRegistrierung`.

### `K.-o.-Runde` · `K.-o.-Baum`

**Is:** „K.-o.-Runde“ is the screen word for a season's knockout stage, every round after the
`gruppenphase`, and for its public page, whose address segment is `ko-runde`; „K.-o.-Baum“ is the
tree its fixtures are drawn as.\
**In code:** `fl_frontend/src/core/copy/shared.ts :: COPY.shared.kORunde` and
`:: COPY.shared.kOBaum`; `fl_frontend/src/core/routes.ts :: ROUTES.kORunde`.

---

## The website's words

| Term                        | Actually                                                                                                                                |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `slice`                     | A folder per entity or concern, `fl_frontend/src/features/<slice>/` and `fl_backend/app/api/<slice>/`                                   |
| `surface`                   | A documentation term: frontend, backend, or ops, each with its folder under `docs/`                                                     |
| `base` / `system` / `admin` | The three API key tiers, not user roles. See [`backend/overview.md`](backend/overview.md#authorization)                                 |
| `Widerspruch`               | In code `objection`, the seat's stamp `declined_at` ([its entry](#bestätigung--confirmation))                                           |
| `austragen`                 | In code `retire`, as `stilllegen` is ([its entry](#inactive_since))                                                                     |
| `Anpfiff`                   | Kick-off, on screen the opening match's label; in code `anpfiff_at`, the countdown's target where it is timed (`FLLandingOpeningSpiel`) |
| `Kontakt`                   | On screen the public page of the league's contact channels, `/contact` (`ROUTES.contact`)                                               |

### `Aktion` · `action_log_entry`

**Is:** one recorded act, a row of `action_log`: who did what to which record, and when. It holds no
person's name and no address but an administrator's and a grant act's grantee's.\
**In code:** `fl_backend/app/core/recording.py :: record_act` and `:: FLAction`;
`fl_backend/app/api/action_log/schemas.py :: FLActionLogEntry`.\
**See:** [`domain.md`](domain.md#what-is-held-true-together).

### `Einladung` · `invitation`

**Is:** the link one team registers its players through: one minted registration link for one team's
season, a row of `invitations` that names nobody. It is not a `Bestätigung`: it authorises
submitting one `Registrierung`, which the team's Ansprechperson or Stellvertretung then decides. It
is stored readable and shown to the team's confirmed seats, since it opens nothing in anybody's
name. On screen it is the „Registrierungslink“. Sending it to the confirmed seats, one team's or
every team's of a season, is `mail` in code and „senden“ on screen.\
**In code:** `fl_backend/app/api/invitations/schemas.py :: FLInvitationRecord`, minted by
`fl_backend/app/api/teams/admin_router.py :: post_invitation` and mailed by its
`post_invitation_mail` and `fl_backend/app/api/saisons/admin_router.py :: post_invitations_mail`.

### `aufnehmen` · `admit`

**Is:** a team taking one registered pupil into its squad: the Ansprechperson's or the
Stellvertretung's decision on one confirmed `Registrierung` of their team, pressed as „Aufnehmen“.
The pupil plays once the league's [`Freigabe`](#freigabe--released_on) follows. It is not
`annehmen`, the administrator's acceptance of a school's `Bewerbung`.\
**In code:** `fl_backend/app/api/registrierungen/person_router.py :: admit`.

### `Berechtigung` · `grant`

**Is:** one address's access to the Verwaltung, stored as a row of `grants`. It is the one Funktion
stored rather than derived. On screen it is „Zugang“, and it is not a `Sperrliste` row.\
**In code:** `fl_backend/app/core/collections.py :: Collection.GRANTS`, read on every admin-tier
request by `fl_backend/app/api/grants/guard.py :: verify_actor_is_admin`.

### `Löschung` · `erasure`

**Is:** deleting what the league holds about a person, one erasure by two routes. „Löschung auf
Anfrage“ takes every record held at an address, and the hourly pass deletes a pupil's own data on 1
January, once the year after their last squad season has ended.\
**In code:** `fl_backend/app/api/identity/crud.py :: erase_everything`, the rule's run
`fl_backend/app/api/identity/system_router.py :: sweep_erasure`.

### `Widerruf` · `withdrawal`

**Is:** a person taking back a consent: the withholding of a consent choice its person gave, by
their own press or, asked for by mail, by an administrator. It never grants.\
**In code:** `fl_backend/app/api/account/services.py :: press_own_einwilligung` and
`:: withdraw_at_address`; the page `fl_frontend/src/core/routes.ts :: ROUTES.adminWithdrawals`.

### `Postausgang` · `outbox`

**Is:** every mail the league owes, in the one queue every mail leaves through, the collection
`outbox`. A row is written in the transaction of the write that owes it.\
**In code:** `fl_backend/app/api/outbox/schemas.py :: FLOutboxRow`, written by
`fl_backend/app/api/outbox/services.py :: enqueue_mails`.

### `Sperrliste` · `ban_list`

**Is:** the addresses barred from signing in and from the league's mail, one row per barred address.
It bars the sign-in and the hand-out of a mail alone, and „sperren“ is done to an address, never to
a person.\
**In code:** `fl_backend/app/api/ban_list/schemas.py :: FLBanListRow`; the checks
`fl_backend/app/api/ban_list/crud.py :: address_is_barred` and `:: read_barred_addresses`.

### `Bestätigung` · `confirmation`

**Is:** one person's own answer to the link mailed about their own record (a contact seat, a pending
registration or a referee row). The link's second door, on a seat and a referee row alone, is the
`Widerspruch`: code says `objection`, and it is never the Art. 21 DSGVO objection.\
**In code:** `fl_backend/app/api/bewerbungen/schemas.py :: FLBewerbungConfirmationRecord`,
`fl_backend/app/api/registrierungen/schemas.py :: FLRegistrierungConfirmationRecord`,
`fl_backend/app/api/schiedsrichter/schemas.py :: FLSchiedsrichterConfirmationRecord` and
`fl_backend/app/api/teams/schemas.py :: FLSaisonTeamConfirmationRecord`.

### `address_change`

**Is:** a change of the address every record of one person is keyed on, which moves every record at
that address at once. The person makes it on their account page with a code from either mailbox,
stored nowhere. One an administrator starts for a lost mailbox waits as a record of
`address_changes`: the new mailbox confirms it by a link, and seven days later it takes effect. On
screen it is the „Änderung“ of the „E-Mail-Adresse“, and „Adressänderung“ in the administration.\
**In code:** `fl_backend/app/api/address_change/services.py :: compose_record`, moved by
`fl_backend/app/api/address_change/crud.py :: move_the_address_in_session`.

### `Foto` · `photo`

**Is:** a photograph the site stores and shows: a pupil's, or one of a match. Beside match pictures
the pupil's is the „eigenes Foto“. „Bild“ on screen, `picture` in code, means a Foto or a `Logo`
alike, and the address `/photos/<id>` serves both.\
**In code:** `fl_backend/app/api/photos/schemas.py :: FLPictureRecord`, told apart by
`:: FLPictureKind`; `fl_frontend/src/core/routes.ts :: ROUTES.photo`.

### `Logo` · `logo`

**Is:** a club's one picture of itself, uploaded by any of its contact seats. It belongs to the
`Team` and never to a season.\
**In code:** `fl_backend/app/api/photos/schemas.py :: FLPictureRecord` of the kind `team`, written
by `fl_backend/app/api/photos/person_router.py :: put_logo`.

### `Meldung` · `report`

**Is:** a visitor's report of one `Foto` or `Logo`, which an administrator decides. In the code of
the pictures `report` means this alone and never a `Spielbericht`.\
**In code:** `fl_backend/app/api/photos/schemas.py :: FLPictureReport`, decided in
`fl_backend/app/api/photos/reports.py`.

### `Nutzungsbedingungen` · `terms`

**Is:** the terms whoever uploads a photo of themselves or their team's `Logo` accepts, and the
public page stating them, `/terms`. They are neither the privacy notice nor a consent.\
**In code:** `fl_frontend/src/core/routes.ts :: ROUTES.terms`; the text
`fl_frontend/src/core/serverCopy.ts :: SERVER_COPY`'s `legal.terms`.

### `Fassung` · `wording`

**Is:** the frozen consent wording one kind of person was shown: every box's words under the label
each choice's evidence stamps as `text_version`. A label's words never change: new words are a new
label.\
**In code:** `fl_frontend/src/core/einwilligungWordings.ts :: EINWILLIGUNG_WORDINGS`;
`fl_backend/app/shared/schemas/einwilligung.py :: FLEinwilligungTextVersion`.

### `Dublette` · `duplicate`

**Is:** two or more `submitted` applications to one season naming the same club, which the triage
marks for an administrator to choose between, „Team doppelt“ on screen, and stores nowhere. It is
shown and never refused, and two new schools are never a Dublette.\
**In code:** `fl_backend/app/api/bewerbungen/services.py :: is_duplicate`.

### `subject`

**Is:** the data-protection subject one mailbox stands for: the league records it matches, composed
at read time and stored nowhere. It answers records, never a count of people, and is not yet a
`Funktion`.\
**In code:** `fl_backend/app/api/identity/schemas.py :: FLSubjectResponse`, composed by
`fl_backend/app/api/identity/crud.py :: find_subject`.

### `Funktion` · `role`

**Is:** what a person is on screen: one contact seat, pupil row or referee row, or administration,
each admitting the signed-in person to a panel. Its plural is `Funktionen`, and „Funktion wechseln“
switches between them. It is neither the wire's `subject`, which it is read from, nor a `seat`, the
record one kind of it stands on, nor `rolle`, the captaincy.\
**In code:** `fl_backend/app/api/identity/crud.py :: roles_of`, its seats narrowed by
`fl_backend/app/api/identity/services.py :: grants_a_panel`;
`fl_frontend/src/core/roles.ts :: rolesOf`.

### `Konto` · `account`

**Is:** the account a person signs in to, „Konto“ on screen, at `/account`. A record of the person's
own admits a sign-in to it whether or not it grants a `Funktion`.\
**In code:** `fl_backend/app/api/identity/services.py :: own_entries`;
`fl_backend/app/api/identity/schemas.py :: FLSignInResponse`'s `account`.

### `trace_id`

**Is:** the id joining one act to its request's lines: the trace id of the request that made an act,
stored on its action-log row. No screen word names it.\
**In code:** `fl_backend/app/core/recording.py :: record_act` stamps it;
`fl_backend/app/api/action_log/schemas.py :: FLActionLogRecord` holds it.

### `Zustellstand` · `FLOutboxDeliveryState`

**Is:** what became of the last message to one recipient: what the mail provider reported about one
message the Postausgang sent. It is held as `delivery.state` on that mail's `outbox` row beside the
row's own `state`, and it is not a seat's `Stand`, which is what the person did.\
**In code:** `fl_backend/app/api/outbox/schemas.py :: FLOutboxDelivery` over
`:: FLOutboxDeliveryState`, written by `fl_backend/app/api/outbox/system_router.py :: post_event`.

### `area`

**Is:** `/area`, the first address segment of the pages a person reaches by signing in, which no
screen word names; `team`, `spieler` and `schiedsrichter` follow it, each with a season, and
`roles`, the chooser between a person's places. Its `team` is a club's seats in one season, never
the `Team` document.\
**In code:** `fl_frontend/src/app/area/`; `fl_frontend/src/proxy.ts :: config`.
