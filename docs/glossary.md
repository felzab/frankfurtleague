# Glossary

What each German word of the league and of the website means, and what the code calls it. **A thing
of the league keeps its German word in code; a thing of the website has an English one.**
[The writing rules](writing.md#names) say how a new name is chosen.

A word that is easily mixed up with another has an entry of its own. The rest stand in the table
that opens each part.

## The league's words

German in code as on screen, save an umlaut written out.

| Word                                    | What it is                                                                     | In code                                                                      |
| --------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `Saison`                                | One competition year with its own rules; its id is the year as text            | `fl_backend/app/api/saisons/schemas.py :: FLSaison`                          |
| `saison_phase`                          | The stage of a season, in the bracket's order                                  | `fl_backend/app/api/spiele/schemas.py :: PHASE_ORDER`                        |
| `Gruppe`                                | A group, `A` to `P`, on a team's `saison_teams` row                            | `fl_backend/app/shared/schemas/literals.py :: FLGruppenNames`                |
| `Spielplan`                             | A season's whole draw, and the page showing it                                 | `fl_backend/app/api/saisons/spielplan.py :: draw_spielplan`                  |
| `K.-o.-Runde` · `K.-o.-Baum`            | The knockout stage and its page; the tree it is drawn as                       | `fl_frontend/src/core/routes.ts :: ROUTES.kORunde`                           |
| `spiel_nr`                              | A match's number, unique within its season                                     | `fl_backend/app/core/constraints.py :: uniq_saison_id_spiel_nr`              |
| `Tore`                                  | The goals of a side, null while the match is unplayed                          | `fl_backend/app/api/spiele/schemas.py :: FLSpiel`                            |
| `Ergebnis`                              | The final score as text, composed from the goals; never a shoot-out            | `fl_backend/app/api/spiele/schemas.py :: FLSpiel`                            |
| `Elfmeterschießen`                      | The shoot-out's own score, on a level match alone                              | `fl_backend/app/api/spiele/schemas.py :: FLSpielElfmeterschiessen`           |
| `Sieg` · `Unentschieden` · `Niederlage` | A win, a draw, a loss; one by shoot-out is counted apart                       | `fl_backend/app/api/teams/schemas.py :: FLTeamStatistik`                     |
| `punkte`                                | What a team holds in the table; what a result is worth is `rules.points`       | `fl_backend/app/api/teams/schemas.py :: FLTeamStatistik`                     |
| `Tabelle` · `Statistik`                 | The standings on screen, and their figures, counted on every read              | `fl_backend/app/api/teams/services.py :: build_statistik_by_team`            |
| `Torschützen`                           | A season's scorers, ranked by goals on every read                              | `fl_backend/app/api/saisons/torschuetzen.py :: count_tore`                   |
| `Platz`                                 | A rank: in the table, on the podium or among the scorers                       | `fl_backend/app/api/teams/schemas.py :: FLTabelleRow`                        |
| `Quelle`                                | What feeds a side of the bracket: a group's place or a match                   | `fl_backend/app/api/spiele/schemas.py :: FLSpielQuelle`                      |
| `Ausgang`                               | Which side of that match, `sieger` or `verlierer`                              | `fl_backend/app/api/spiele/schemas.py :: FLSpielQuelle`                      |
| `Spielort`                              | A ground; its `note` says what everybody coming has to know                    | `fl_backend/app/api/spielorte/schemas.py :: FLSpielort`                      |
| `Schiedsrichter`                        | A referee; one address holds one live row                                      | `fl_backend/app/api/schiedsrichter/schemas.py :: FLSchiedsrichter`           |
| `Schiedsrichterschein`                  | A referee's licence, looked up by an administrator, valid through a day        | `fl_backend/app/api/schiedsrichter/schemas.py :: schein_state_of`            |
| `mietpreis` · `default_mietpreis`       | The rent one match agreed to pay; the ground's current rent                    | `fl_backend/app/api/spiele/schemas.py :: FLSpielortFieldPayload`             |
| `payment` · `default_payment`           | „Honorar“: the fee one match agreed to pay; the referee's current fee          | `fl_backend/app/api/spiele/schemas.py :: FLSpielSchiedsrichterFieldPayload`  |
| `nummer`                                | A shirt number, as text                                                        | `fl_backend/app/api/spieler/schemas.py :: FLSaisonSpielerRow`                |
| `is_nachnominiert`                      | A player registered after the season's window, counted outside the squad's cap | `fl_backend/app/api/saisons/services.py :: entry_is_a_nominee`               |
| `stufe`                                 | A pupil's half-year of the Oberstufe                                           | `fl_backend/app/shared/schemas/literals.py :: FLSpielerStufe`                |
| `stufengroesse`                         | On an application, how many pupils the whole year group has                    | `fl_backend/app/api/bewerbungen/schemas.py :: FLBewerbung`                   |
| `wunschgegner`                          | On an application, whom the school would like to meet first, as free text      | `fl_backend/app/api/bewerbungen/schemas.py :: FLBewerbung`                   |
| `schulform`                             | The kind of school; null where nobody recorded it                              | `fl_backend/app/shared/schemas/literals.py :: FLSchulform`                   |
| `Kürzel`, in code `shorthand`           | A team's letters, unique in the league                                         | `fl_backend/app/shared/schemas/custom.py :: CustomShorthand`                 |
| `trikot_farbe`                          | The shirt colour a team is assigned for a season; `wunschfarbe` is its wish    | `fl_frontend/src/core/trikotFarben.ts :: TRIKOT_FARBEN`                      |
| `Formation`                             | The shape the starters stand in, such as `4-4-2`, or `ohne`                    | `fl_backend/app/shared/schemas/literals.py :: FLAufstellungFormation`        |
| `Einsatz`                               | A match booked to a referee, on their own page                                 | `fl_backend/app/api/schiedsrichter/schemas.py :: FLSchiedsrichterSpiel`      |
| `Einteilung`                            | The mail telling a referee of that booking                                     | `fl_backend/app/api/outbox/schemas.py :: FLSpielEinteilungData`              |
| `saison_teams` · `saison_spieler`       | A team's and a player's row in one season                                      | `fl_backend/app/api/teams/schemas.py :: FLSaisonTeamRecord`                  |
| `Vorstand` · `amt`                      | The association's board and each member's office                               | `fl_frontend/src/core/brand.ts :: VORSTAND`                                  |
| `Disziplinarausschuss`                  | The committee that decides fines and an abandoned match                        | `fl_frontend/src/core/serverCopy.ts :: SERVER_COPY.landing.questions.noShow` |

### `Spiel`

One match. The table, the bracket and every result are views of matches. It is never a `Spieltag`,
the round it belongs to (`fl_backend/app/api/spiele/schemas.py :: FLSpiel`).

### `Spieltag`

One round of matches within a phase, with its place in that phase and, once set, its first and last
day (`fl_backend/app/api/spieltage/schemas.py :: FLSpieltag`).

### `Paarung`

Who meets in a match and what came of it: the two teams, their goals, the shoot-out and the
`sonderereignis`. When and where is the `Ansetzung`.

### `Ansetzung`

The day, hour, ground and two sides a match is set for. A change to any of the five is a new one,
and every party answers anew
(`fl_backend/app/api/spielbestaetigungen/services.py :: ansetzung_values_of`).

### `Team`

A club as it stands today. Its group, its colour, its people and the name it played a season under
stand on its `saison_teams` row. The people who run the league are never a `Team`: on screen they
are „Organisation“ (`fl_backend/app/api/teams/schemas.py :: FLTeam`).

### `Spieler`

A player, as a person. Shirt number, position and captaincy belong to one season, on a
`saison_spieler` row (`fl_backend/app/api/spieler/schemas.py :: FLSpielerRecord`).

### `Kader`

A team's squad in one season, everybody taken out of it included
(`fl_backend/app/api/spieler/schemas.py :: FLKaderResponse`). It is not the `Aufstellung`. An
application's `kader` is the school's estimate in two counts.

### `Aufstellung`

A team's line-up for one match, picked from its `Kader`: who starts, in which `Formation` and on
which `slot`, 0 the keeper, then each line from the back, left to right. An entry naming nobody is a
pupil erased since (`fl_backend/app/api/aufstellungen/schemas.py :: FLAufstellung`).

### `Spielbericht`

The referee's report of a match. It proposes a result, `ergebnis_vorschlag`, and changes none: an
administrator's save of the match does, and the report then reads `adopted` or set aside
(`fl_backend/app/api/spielberichte/services.py :: bericht_state_of`).

### `sonderereignis`

What befell a match besides being played: called off, annulled, abandoned, a side that stayed away,
or a side the league declared the loser, „Spielverlust“. The match keeps its place, and an awarded
result counts (`fl_backend/app/shared/schemas/literals.py :: FLSonderereignis`).

### `Bewerbung`

A school's application to play a season, for a team of the league or a new one, decided once by an
administrator (`fl_backend/app/api/bewerbungen/schemas.py :: FLBewerbung`). A pupil's is a
`Registrierung`.

### `Registrierung`

A pupil's registration to play a season for one team, sent through that team's
[`Einladung`](#einladung--invitation). It puts the pupil on no squad until the team admits them,
which deletes it (`fl_backend/app/api/registrierungen/schemas.py :: FLRegistrierungRecord`).

### `Spielbestätigung`

A party's answer about one `Ansetzung`, a team's or the referee's
(`fl_backend/app/api/spielbestaetigungen/schemas.py :: FLSpielbestaetigungRecord`). It says nothing
about the person answering, which a [`Bestätigung`](#bestätigung--confirmation) does.

### `vorschlag`

The other day a team proposes when it declines an `Ansetzung`. As a state it is what the other team
sees meanwhile. A proposal moves nothing by itself
(`fl_backend/app/api/spielbestaetigungen/schemas.py :: FLSpielbestaetigungState`).

### `Zusage` · `Absage`

Each word has two senses. A team or a referee agrees to an `Ansetzung` or declines it, in code
`agreed` and `declined`; the league accepts a `Bewerbung` or refuses it. A match called off is
neither: it reads „Ausgefallen“.

### `austritt`

A team's leaving one season, with the way it left, never the league
(`fl_backend/app/api/teams/schemas.py :: FLAustritt`). Leaving the league is `inactive_since`.

### `inactive_since`

The day a team, a player's season row, a ground or a referee was retired, null while it is current.
On screen a season row is „ausgetragen“ and every other „stillgelegt“, in code both are `retire`.

### `Freigabe` · `released_on`

The league's release of one admitted pupil for play, a late one included; until then no line-up may
name them (`fl_backend/app/api/aufstellungen/services.py :: find_unreleased_refusal`). The team's
own step before it is [`aufnehmen`](#aufnehmen--admit).

### `kontakte`

The people the league reaches a team through in one season: Ansprechperson, Stellvertretung and
Trainer. The first two are the agreement's „Mannschaftsverantwortliche“, who sign for the team, so
only they answer for a match and admit a pupil. The Trainer may be a minor and binds the team to
nothing (`fl_backend/app/api/teams/schemas.py :: FLSaisonTeamKontakte`).

### `seat`

One place in `kontakte`, „Sitz“ on screen. One person holds two where `trainer_is_also` says so
(`fl_backend/app/shared/schemas/literals.py :: FLKontaktSeat`). It is no `rolle`.

### `rolle`

Captain or vice-captain of a squad, or null
(`fl_backend/app/api/spieler/schemas.py :: FLSpielerRolle`). It is neither a `seat` nor a
[`Funktion`](#funktion--role).

### `admin_tier`

The rank of an administrator: `owner`, „Leitung“ on screen and held by exactly one, or
`administration`, „Verwaltung“ (`fl_backend/app/shared/schemas/literals.py :: FLAdminTier`).

### `Einwilligung` · `Kenntnisnahme`

Both are stored under `einwilligung`. A pupil and a referee give an Einwilligung, their consent. A
person on a `seat` gives a Kenntnisnahme, that they know the league holds their details. Each choice
in it, a name or pictures, on the website or on Instagram, or WhatsApp, stands alone
(`fl_backend/app/shared/schemas/einwilligung.py`).

### `Kostenbeitrag` · `Kostenanteil`

What a team pays for a match. The Kostenbeitrag is the fixed sum of the agreement. The Kostenanteil
is the team's half of the rent and of the referee's fee, and alone has a cap. Neither is stored on
the match. The stored names beginning `kostenbeitrag_` and the mail `spiel_kostenbeitrag` hold the
Kostenanteil, since renaming one is a migration
(`fl_backend/app/api/spielbestaetigungen/services.py :: kostenanteil_of`).

### `Spielordnung`

Anlage 1 of the agreement, and the page `/spielordnung` that shows it word for word. The agreement
itself names it three ways. A pupil accepts it with their `Registrierung`
(`fl_frontend/src/core/serverCopy.ts :: SERVER_COPY.legal.spielordnung`). It is not the
[`Nutzungsbedingungen`](#nutzungsbedingungen--terms).

## The website's words

English in code. The first word of each pair is the screen's or the owner's, the second the code's.

| Word                              | What it is                                                              | In code                                                            |
| --------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `Konto` · `account`               | What a person signs in to, `/account`                                   | `fl_backend/app/api/identity/services.py :: own_entries`           |
| `Kontakt` · `contact`             | The page of the league's own contact ways, `/contact`                   | `fl_frontend/src/core/routes.ts :: ROUTES.contact`                 |
| `area`                            | `/area`, where the pages behind a sign-in stand                         | `fl_frontend/src/proxy.ts :: config`                               |
| `Anpfiff` · `anpfiff_at`          | The opening match's kick-off, which the start page counts down to       | `fl_backend/app/api/saisons/schemas.py :: FLLandingOpeningSpiel`   |
| `Postausgang` · `outbox`          | The one queue every mail leaves through                                 | `fl_backend/app/api/outbox/services.py :: enqueue_mails`           |
| `Zustellstand` · `delivery.state` | What the mail provider reported of one mail                             | `fl_backend/app/api/outbox/schemas.py :: FLOutboxDelivery`         |
| `Foto` · `photo`                  | A picture of a pupil or of a match                                      | `fl_backend/app/api/photos/schemas.py :: FLPictureKind`            |
| `Logo` · `logo`                   | A team's one picture; `picture` means either                            | `fl_backend/app/api/photos/schemas.py :: FLPictureKind`            |
| `Dublette` · `duplicate`          | Open applications of one season naming one team, „Team doppelt“         | `fl_backend/app/api/bewerbungen/services.py :: is_duplicate`       |
| `trace_id`                        | The number joining an act to its request's log lines                    | `fl_backend/app/core/recording.py :: record_act`                   |
| `slice`                           | One entity's folder, on either side                                     | `fl_backend/app/api/<slice>/`, `fl_frontend/src/features/<slice>/` |
| `base` · `system` · `admin`       | The three keys the frontend calls the backend with, no rank of a person | [`backend/overview.md`](backend/overview.md#authorization)         |

### `Bestätigung` · `confirmation`

A person's own answer to the link mailed about their own record: a `seat`, a `Registrierung` or a
referee's row. Its other answer is the `Widerspruch`, in code `objection`, which removes them. That
is not the objection of Art. 21 DSGVO
(`fl_backend/app/api/bewerbungen/schemas.py :: FLBewerbungConfirmationRecord`).

### `Einladung` · `invitation`

A team's link for its pupils' registrations, „Registrierungslink“ on screen. It names nobody and
opens nothing in anybody's name, so it is stored readable and shown to the team's contacts
(`fl_backend/app/api/invitations/schemas.py :: FLInvitationRecord`).

### `aufnehmen` · `admit`

A team's taking a registered pupil into its squad. Accepting a school's `Bewerbung` is `annehmen`,
in code `accept` (`fl_backend/app/api/registrierungen/person_router.py :: admit`).

### `Berechtigung` · `grant`

One address's access to the administration, „Zugang“ on screen
(`fl_backend/app/api/grants/guard.py :: verify_actor_is_admin`).

### `Funktion` · `role`

What a signed-in person is: a `seat`, a pupil, a referee or an administrator, each opening pages of
its own. All but the last are read from the league's records
(`fl_backend/app/api/identity/crud.py :: roles_of`).

### `subject`

Everything the league holds at one address, put together on each read
(`fl_backend/app/api/identity/crud.py :: find_subject`).

### `address_change`

The „Adressänderung“, which moves every record at an address at once. A person makes it with a code
from either mailbox, stored nowhere. For a lost mailbox an administrator starts it, and it waits
seven days (`fl_backend/app/api/address_change/crud.py :: move_the_address_in_session`).

### `Löschung` · `erasure`

Deleting what the league holds of a person: „auf Anfrage“ for one address, and by the yearly rule
(`fl_backend/app/api/identity/crud.py :: erase_everything`).

### `Widerruf` · `withdrawal`

Taking back a consent, by the person's own press or entered by an administrator from their mail. It
never gives one (`fl_backend/app/api/account/services.py :: withdraw_at_address`).

### `Sperrliste` · `ban_list`

The addresses that may neither sign in nor get the league's mail. An address is barred, never a
person (`fl_backend/app/api/ban_list/schemas.py :: FLBanListRow`).

### `Aktion` · `action_log_entry`

One recorded act, a line of the „Protokoll“: who did what to which record, and when. It names no
person but an administrator or whom a grant names
(`fl_backend/app/core/recording.py :: record_act`).

### `Meldung` · `report`

A visitor's report of a picture. A `Spielbericht` is never a `report` in code there
(`fl_backend/app/api/photos/schemas.py :: FLPictureReport`).

### `Nutzungsbedingungen` · `terms`

What whoever uploads a picture accepts, at `/terms`
(`fl_frontend/src/core/serverCopy.ts :: SERVER_COPY.legal.terms`).

### `Fassung` · `wording`

The exact words a person consented to, under a label stored with each choice. New words are a new
label, and an old label's words never change
(`fl_frontend/src/core/einwilligungWordings.ts :: EINWILLIGUNG_WORDINGS`).
