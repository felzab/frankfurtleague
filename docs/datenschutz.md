# Datenschutz — the record of processing activities and the deletion concept

**Purpose:** the league's record under Art. 30(1) DSGVO and its deletion concept. It holds each
processing activity with its purpose and basis, the people and data it touches, who receives them
and when they go, and the technical and organisational measures around them. This page changes in
the commit that changes what it describes. The published notice at `/datenschutz` is written from
it.

Nothing here is a legal conclusion. A ruling marked **Datenschutzexperte consulted** was taken after
consulting one; every other is open to a qualified reviewer's correction. The questions put to one
stand in [issue 240](https://github.com/felzab/frankfurtleague/issues/240), and until an answer the
notice and the procedures in [`ops/runbooks.md`](ops/runbooks.md) stand as they are.

| Section                                                                                              | Answers                                                    |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| [1. Responsibility and the request route](#1-responsibility-and-the-request-route)                   | Art. 30(1)(a): who the controller is, where a request goes |
| [2. Consent comes from the person, from 16](#2-consent-comes-from-the-person-from-16)                | The bases, the ages, and who answers for whom              |
| [3. The processing activities](#3-the-processing-activities)                                         | Art. 30(1)(b) to (d): each activity, its people and data   |
| [4. What is published, and on what basis](#4-what-is-published-and-on-what-basis)                    | What a visitor reads about a person, and why               |
| [5. Erasure reaches everyone who asks](#5-erasure-reaches-everyone-who-asks)                         | What an erasure reaches, and what outlives it              |
| [6. Retention is bounded where a bound was chosen](#6-retention-is-bounded-where-a-bound-was-chosen) | Art. 30(1)(f): each store's bound and what enforces it     |
| [7. Processors and third parties](#7-processors-and-third-parties)                                   | Art. 30(1)(d) and (e): recipients and transfers            |
| [8. Technical and organisational measures](#8-technical-and-organisational-measures)                 | Art. 30(1)(g)                                              |
| [9. The deletion concept](#9-the-deletion-concept)                                                   | How the bounds of section 6 are kept, and checked          |

## 1. Responsibility and the request route

- **The controller is the association**, Frankfurt League e. V., Windmühlstraße 5, 60329 Frankfurt
  am Main, reached at <kontakt@frankfurtleague.de> and represented by its board, as the Impressum
  names it. No school and no individual is the controller. The league is run by its pupils as an
  association, and a school-law basis is unavailable. No data protection officer is appointed.
- **A person who signs in changes or withdraws their own consents on the account page.** Each record
  they hold is a box of its own on Konto's „Deine Einträge“, saved by its „Speichern“.
- **Every other request goes to the contact address**: access, rectification, erasure, objection and
  a withdrawal by mail.
  [`ops/runbooks.md`](ops/runbooks.md#5-when-somebody-asks-for-their-data-or-asks-us-to-change-it)
  is the procedure that answers one.

## 2. Consent comes from the person, from 16

- **Taking part rests on legitimate interest, Art. 6(1)(f), for every participant whatever their
  age; publication rests on consent, Art. 6(1)(a).** The interest is running the competition. A
  league of named school teams cannot enter a squad, book a referee, check an age floor, reach a
  team or enforce a ban without knowing who plays, who referees and whom a school put forward. What
  is collected is that and no more, and every record has the end
  [section 6](#6-retention-is-bounded-where-a-bound-was-chosen) names.
- **The interest is weighed against a small minority of participants being 16 or 17.** Of a pupil,
  only the nameless row of [section 4](#4-what-is-published-and-on-what-basis) is published on this
  basis, with its spot on a line-up's pitch, which says where they played and not who they are. It
  is weighed as personal data, since teammates and classmates can very probably tell whose it is. No
  birthdate reaches a public read, and anyone may object under Art. 21 or be erased by a mail. Of a
  referee nothing is published on this basis: without their consent a match names „anonym“.
- **Contract, Art. 6(1)(b), is the basis refused**: a minor may not be able to conclude alone the
  agreement it would rest on.
- **Every participant answers for themselves, and nobody consents on anybody else's behalf.** A
  pupil registers themselves. A referee is entered by an administrator or by a contact person of
  their club, and a contact person by whoever submits their school's application or by an
  administrator on a team's season row. Each confirms their own entry through their own link and
  enters their own birthdate there. There is no guardian workflow: the consent record names nobody
  else as its source.
- **A contact seat's confirmation is a `Bestätigung` under Art. 6(1)(f), not an Einwilligung**; the
  only consents on its block are WhatsApp and the media, each optional
  ([`glossary.md`](glossary.md#einwilligung--kenntnisnahme)).
- **The minimum age is 16 for every seat, squad place and referee.** Whether a person may sign a
  team's contract is contractual capacity, which the league checks at the signing and this site does
  not judge. A referee under 18 needs their parents' consent, which this site tells them and never
  asks for: the league settles it outside the site
  ([`ops/runbooks.md`](ops/runbooks.md#32-before-a-referees-first-booking)). In which form, and how
  long it is kept, waits for a lawyer.
- **Administrators are adults, by the league's own rule.** A grant asks no birthdate, so whoever
  adds an administrator sees to it
  ([`ops/runbooks.md`](ops/runbooks.md#3-granting-or-revoking-admin-access)).
- **No consent has an age floor of its own.** Every form taking one asks at least 16 already, so the
  name's, the media and the WhatsApp consent are each given alone from 16.
- **What the league publishes of a person rests on up to four consents, each given and withdrawn
  alone**: the name on this site, the media on this site, the name on Instagram and the media on
  Instagram. Pupils and referees are asked all four, a contact person the two for the media. A
  contact person and a referee are asked for WhatsApp too, which publishes nothing. Every box starts
  empty. The pupil's wording says what stands beside the name on this site, and the referee's that
  the match's day, time and ground do, from their agreement to the booking on. The pupil's page
  shows the name as the squad would, the surname its initial, since another person may have typed
  it. The labels before 2027 asked one question for both places, but for `2026-11-name-kader-1`,
  which asked the name for this site alone.
- **Each consent choice keeps its own evidence**: when its person last set it, under which wording's
  label, and on a withdrawal the grant it ended. Each label names what one kind of person was shown,
  frozen with its words. Only the person's own act grants a choice or stamps evidence under a label.
  An administrator's entry of a withdrawal the person asked for by mail, on „Widerrufe“, withholds
  the named choices on every record the address holds and marks its evidence `via` `mail` in a
  label's place, since the person read none of the league's words. It acts for the address the mail
  came from alone, and
  [`ops/runbooks.md`](ops/runbooks.md#5-when-somebody-asks-for-their-data-or-asks-us-to-change-it)
  is the procedure. A label stamped before 2026-11-13 may name words its person was not shown.
- **The WhatsApp groups' members gave their agreement at a meeting of the league**, which covers the
  time until 2027-01-06.
- **Some refusals are taken by the code alone**; whether any meets Art. 22 is put to a
  Datenschutzexperte ([issue 240](https://github.com/felzab/frankfurtleague/issues/240)).
- **A mailbox past the forms' bound is mailed nothing, and nobody is refused.** The seat stands
  unmailed, owed no reminder and no notice, until an administrator sends its link.

## 3. The processing activities

Each activity's controller is the association (section 1), its transfers are section 7's and its
measures section 8's. "Administrators" are the holders of a grant to the administration.

- **Applications and contact seats** (`bewerbungen`; `saison_teams.kontakte`).
  - Purpose and basis: admitting a school's team to a season and reaching it while the season runs;
    Art. 6(1)(f), WhatsApp and the media on consent.
  - People and data: a school's contact persons per application and per season row. Each has a name,
    an address, a telephone number and the birthdate their own confirmation types, their
    confirmation or Widerspruch, and each consent choice with its evidence. Beside them, the
    school's details, its address among them. The persons are named by whoever submits the
    application or by an administrator, so their data is taken from a third party (Art. 14).
  - Recipients: administrators; an application's Ansprechperson, who is told which seats objected,
    naming no holder, at an address that may be unconfirmed; each holder of a confirmed seat of a
    pending application, who reads on Konto how many of its seats confirmed, never which; every seat
    holder of a season row, who sees on the team's overview each other seat's holder by name, the
    seats they hold and whether they confirmed, never their address, telephone number or birthdate.
- **The signed contract** (on paper only, kept by the league's management).
  - Purpose and basis: binding a team to a season's terms; Art. 6(1)(f).
  - People and data:
    - a team's Ansprechperson and Stellvertretung, who sign the league's contract (p. 1): name,
      address, telephone number, birthdate, whether the league may reach them over WhatsApp, and the
      place, day and signature of the signing;
    - for a signer under 18, the parents or the guardian: name and the proof of their consent (§
      2(4));
    - an optional third contact, such as the Trainer, who signs nothing (p. 7): name, birthdate,
      address, telephone number and whether the league may reach them over WhatsApp;
    - the two board members signing for the league, by name, office and signature.
  - Recipients: the league's management; each signatory, whose copy (§ 9(3)) holds the other's and
    the third contact's data.
  - How long it may be kept is put to a Datenschutzexperte
    ([issue 240](https://github.com/felzab/frankfurtleague/issues/240)).
- **Squads** (`registrierungen`, `spieler`, `saison_spieler`, `invitations`).
  - Purpose and basis: entering a pupil in a team's squad and fielding them; Art. 6(1)(f), the
    name's publication and media on consent.
  - People and data:
    - pupils from 16, with name, address, birthdate, shirt number, position and Stufe;
    - the role of Kapitän or Co-Kapitän, where a team's contact seat sets one;
    - the day the league released the pupil for play, which an administrator sets for a squad or one
      pupil;
    - each consent choice, with its evidence;
    - the registration link's entry, naming its team and season.
  - Recipients: administrators; the team's seats, of whom the Ansprechperson and the Stellvertretung
    decide an admission; the booked referee, who reads both squads for their fixture's report while
    the fixture takes one and its season runs; the public, as section 4 says; Meta, of the name and
    the media on Instagram (section 7).
- **Referees** (`schiedsrichter`).
  - Purpose and basis: booking and paying who officiates; Art. 6(1)(f), the name's publication, the
    media and WhatsApp on consent.
  - People and data: referees from 16. An administrator enters the address, the club the referee
    belongs to and the fee. A contact person of a club may instead enter the address alone, the club
    being their own, and the row keeps which club entered it, through any correction of the address.
    An administrator later enters the licence's last day, as seen live in the DFBnet app, and the
    action log keeps who entered it and when. The referee's own confirmation types their first and
    last name, telephone number and birthdate. Beside these, the consent record with its evidence
    and the link. The address comes from the administrator or the club's contact person, so it is
    taken from a third party (Art. 14). It is required, since the link, which names the club that
    entered the referee, is how they learn of their entry (Art. 14(3)).
  - Recipients: administrators; the contact seats of the referee's club, who see on the team's
    overview a confirmed referee's name and the state of their entry and licence, and, for an
    unconfirmed referee the club entered, that state and the address as stored, a correction
    included, until they confirm; the contact seats of a club entering an address, which learn from
    its refusal („Schon vergeben“) that a live referee holds it; a fixture's two teams' confirmed
    contact seats, mailed half of the fee; the public, as section 4 says; Meta, of the name and the
    media on Instagram (section 7).
- **Fixtures, their confirmations, their line-ups and their reports** (`spiele`,
  `spielbestaetigungen`, `aufstellungen`, `spielberichte`).
  - Purpose and basis: scheduling, confirming and recording matches; Art. 6(1)(f).
  - People and data:
    - a fixture's booked referee and their `payment`;
    - each party's answer with its reason (free text) and, for a club, the seat that gave it and
      never its holder;
    - each club's line-up by pupil (`aufstellungen`);
    - a report's goals and cards by pupil, and the remarks (free text).
  - Recipients: administrators; the booked referee; the public, as section 4 says.
- **Clubs and seasons** (`teams`, `saison_teams`, `saisons`; a club's logo in `pictures`).
  - Purpose and basis: the league's public record; Art. 6(1)(f).
  - Data: a club's name, school, address, description and logo, and a team's reason for leaving a
    season, all public; free text may name a person. A contact seat uploads the logo, and nothing
    stored names its holder.
- **Sign-in and accounts** (the `auth` database: `user`, `session`, `verification`, `passkey`;
  `address_changes`).
  - Purpose and basis: signing a person in to their own records and keeping the account safe; Art.
    6(1)(f).
  - People and data:
    - everyone who signed in;
    - the address of anyone who submits the sign-in form, held in `verification` before the send
      gate is consulted;
    - sessions with their factor, expiry and last use;
    - an administrator's passkeys, no other account holding one, with their public key and the
      details the device reports, when each was set up and any name the holder gives one;
    - the per-address count of mails asked, under a keyed hash;
    - the two addresses of a change an administrator started, until it ends.
  - Recipients: the person; administrators, of a non-holder's running change, both addresses; the
    owner alone, of a holder's; every holder by mail, its old address and its new one masked.
- **Administration access and the ban list** (`grants`, `ban_list`).
  - Purpose and basis: who may administer the league, and refusing an address the league declined;
    Art. 6(1)(f).
  - People and data: a grant's address and tier, in plain, a waiting addition's date among them; a
    ban's barred address, in plain, its free-text reason and the day it was entered.
  - Recipients: administrators, of a grant's and a ban's rows. Every holder in effect and the person
    named, by mail, of each change of access. That mail names the address it concerns, save an
    erasure's, which names none, and it names nobody who acted.
- **The action log and the privacy lines** (`action_log`; the `journal.act` lines).
  - Purpose and basis: who did what, how many photos of a person the administration removed, which a
    ban is judged on, and repeating what a restore would undo; Art. 6(1)(f).
  - Data:
    - in a log row, each act, a look at a referee's licence among them, and its who: an
      administrator by address, anyone else by role and team, or the system's mark. Beside it the
      record's id, the season and the fixture's number it was about, a label of other league data, a
      pass's count, a grant act's grantee by address and an erasure's typed reference. The row also
      holds the `trace_id` joining it to the edge's line for that request, stored and never served;
    - in a privacy line, its act, the random id joining an act's lines, the request's `trace_id` and
      record ids. An erasure's line adds its seats, a confirmed one with that seat's confirmation
      day, and each other field it took the person off, by row id and field name. A withdrawal's
      line adds its choices, and a seat's withdrawal or objection the seats it took. A removed
      picture's line holds the picture's id. No line holds an address or a name.
  - Recipients: administrators.
- **Mail** (`outbox`; the league's mailbox; WhatsApp and the league's WhatsApp community; the
  messages of the league's Instagram account and Threads profile; the repository's private
  vulnerability reports).
  - Purpose and basis: telling people what concerns them, and answering them; Art. 6(1)(f), WhatsApp
    on consent.
  - Data: each message's recipient, facts until it is sent, and its delivery state; what anyone
    writes to a league address, which arrives in the league's mailbox, the adult a signatory names
    to attend a match (§ 4(2) of the agreement) among it, with mobile number and address, taken from
    a third party (Art. 14); a number and messages on WhatsApp, and in each group of the league's
    WhatsApp community a member's name and number; what anyone sends the league on Instagram or
    Threads, with the account it comes from, which arrives in the league's account there; a
    vulnerability report sent through GitHub's private form, which `SECURITY.md` names first, with
    its reporter's GitHub account, read by those who maintain the repository.
  - Recipients: Resend, Google, private mailboxes, WhatsApp, Meta and GitHub (section 7); the other
    members of each WhatsApp group a person is in; every holder in effect, by mail, of a person
    ending the consent to WhatsApp, to the media or to their name on Instagram, by a withdrawal, an
    erasure, whoever entered either, or a new registration's answer at its admission, naming the
    person, their club and season and, where WhatsApp is among what they ended, their telephone
    number.
- **Delivering the website** (the server's journal, the browser).
  - Purpose and basis: serving and protecting the site; Art. 6(1)(f), and § 25(2) Nr. 2 TDDDG for
    what is stored in or read from the browser.
  - Data:
    - each request's access line: the visitor's address, the time, the method, the path without its
      query, the status, the durations, the size and the browser identifier. A mailed or shared link
      carries its token in the query, so no token reaches the line;
    - nginx's error lines, which can repeat a request's address whole
      ([`ops/spec.md`](ops/spec.md#13-nginx-routing));
    - the application's log lines;
    - in the browser, cookies for the sign-in and for an opened link, the theme, and Turnstile's
      frame.
  - Recipients: Hetzner and Cloudflare (section 7).
- **Reports of a picture** (a picture's `reports` in `pictures`).
  - Purpose and basis: taking an unlawful or unwanted picture off the site, and answering who
    reported it; Art. 6(1)(f).
  - People and data: anyone who reports a picture, with the reason, the note (free text), the
    address where they give one, and the moment. The note may name a person.
  - Recipients: administrators; the owner is mailed the reason of a picture's first open report, and
    nothing of the picture or the reporter. A removed photo's pupil, or a removed logo's contact
    seats, are mailed the removal's reason and nothing else of a report.
- **Media and the organisers' names** (`pictures`; the league's Instagram account).
  - Purpose and basis: showing the league; consent. No match picture rests on Art. 6(1)(f), so
    nobody without the media consent is recognisable in one.
  - Data:
    - a pupil's own photo, which they upload on Konto;
    - the pictures of a match, which an administrator uploads, and its season;
    - photographs, videos and interviews on the league's Instagram account;
    - the organisers' first names. Each organiser is a member of the association and agreed by word,
      and no agreement is written down;
    - the board's full names in the Impressum, on § 18(1) MStV and, where it reaches this site, § 5
      DDG.
  - Recipients: the public; Meta, of the media, and GitHub, of the source code and the published
    frontend builds holding the organisers' and the board's names (section 7).

## 4. What is published, and on what basis

- **A club's street address is public, and the application form and the acceptance screen say so.**
  **Datenschutzexperte consulted.**
- **A pupil's name is published only on their own consent.** Every other row is nameless, „anonym“,
  served after the named rows. It carries no number and no record id, which would say whose it is or
  link its seasons. A squad's Kapitän and Co-Kapitän carry a mark on the public squad and in a
  match's line-ups, and a nameless row carries none. A season's squads show nobody once its people
  are due (section 6), a pupil who plays on included.
- **A nameless starter stands on their spot of the pitch in a match's line-up**, as a named one
  does. A spot says where a pupil played and not who they are.
- **A referee's name is published only on their own consent**, and on a fixture only once they
  agreed to the booking. It then stands beside the match's day, time and ground before the match is
  played, which the consent's words say. No fixture carries the referee's record id.
- **A match's page publishes the clubs' line-ups from one hour before kick-off, with their formation
  and who starts on which spot, and, on an adopted report, each goal's and card's minute, side and
  pupil, which goal was an own goal and each card's colour.** Every pupil passes the squad's rule
  above, and the remarks are never published. Whether a card may stand beside a named pupil of 16 or
  17 is open ([issue 240](https://github.com/felzab/frankfurtleague/issues/240)), and the read is
  served while it is.
- **A season's page „Torschützen“ publishes each scorer's goals of that season, under their club**,
  from the adopted reports, a pupil taken out of the squad since included. Every pupil passes the
  squad's rule above, and a nameless row shows its place, the club and the count alone. It ends with
  the squads.
- **A photograph, a video or an interview needs its person's media consent for the place it is
  shown.** A withdrawal takes it down, as the notice promises: the code deletes the pupil's own
  photo, and the rest goes by hand.
- **A pupil's own photo stands beside their published name alone**, in the squad, on the Torschützen
  and in a match's line-ups. It therefore needs both consents for this site, and either one's
  withdrawal deletes it.
- **A match's pictures stand on the match's page**, under the rule of
  [`ops/runbooks.md`](ops/runbooks.md#29-match-pictures-and-taking-a-picture-down).
- **A club's logo stands on its page, at its matches, in the Tabelle, on „Teams“ and on the start
  page.**
- **Anyone can report a picture, which stays on the site until an administrator removes it.**
- **The organisers' names stand in the public source code**, so a withdrawal takes a name off the
  site and out of the current code, and earlier versions stay in the repository's public history and
  in the frontend builds already published (section 7).
- **The free texts on public pages stay public**: a team's reason for leaving a season and a club's
  description.

## 5. Erasure reaches everyone who asks

- **Anyone can have their data erased, with the least asymmetry between roles.** A signed-in person
  erases on Konto, which refuses only the owner, who hands over first. Anyone else asks by mail, and
  an administrator erases on „Löschungen“. Both run the one erasure, and each lists the records it
  reaches for confirmation first, read through the erasure's own selection.
- **One address is one person: enforced among pupils, and assumed across the collections.** Every
  record stored under a folded address is that one person's, and so is the account the sign-in store
  keys on it. Among pupils a unique index enforces it. An admission writes into the person the
  address resolves to, asking the team first where the name or birthdate differs. Every erasure is
  keyed on a mailbox, so a row whose address was emptied by hand is out of reach.
- **What an erasure deletes or leaves naming nobody**, in one transaction:
  - every record the address holds, outright rather than nulled;
  - a referee's bookings of fixtures still to come, removed; a played fixture keeps its booking and
    `payment`, naming nobody;
  - a pupil's goals and cards, and their entries on the line-ups of played fixtures, left naming
    nobody; their entries on the line-ups of fixtures still to come are removed;
  - a pupil's own photo, its open reports going with it;
  - their address on every open report of a picture, the report itself standing;
  - their address wherever the action log names it, replaced by the marker naming nobody;
  - every reason typed in a fixture answer from a seat they hold, found by team, season and seat,
    with their seats' links, save an accepted application's (below);
  - every mail owed or sent to them but the deletion link that asked for the erasure and the notice
    telling them of it, and every access notice still owed about them;
  - a pending address change of theirs, and another address's change naming theirs as its new one;
    the holders are told of such a change where the new mailbox had confirmed it and the other
    address holds a grant, in a mail naming the other address alone;
  - every grant the address holds, every holder who remains told that a grant ended in a mail naming
    no address;
  - the sign-in account at the address. An account at an earlier address goes with the account sweep
    (section 6).
- **What outlives an erasure**, in four groups, the notice naming all but the third:
  - Until its period:
    - the database's snapshots, about 8 days, taken daily (section 7). A restore runs every erasure
      since its snapshot again, found by the ids its lines name
      ([`ops/runbooks.md`](ops/runbooks.md#13-after-a-restore-from-a-snapshot));
    - the league's mails to the person and the holders' notice of a consent they ended: Resend's
      copies (section 7), and in the Postausgang that notice until it is sent, the deletion link's
      row, the deletion notice's, the row of the notice to an address a change replaced, and a
      passkey mail still owed to such an address (section 6). After a deletion by a period, every
      mail to the address, and the address on a report they sent, until its decision (section 6);
    - what the person wrote to the league, by mail, on WhatsApp, Instagram or Threads. The league
      deletes its own copies on request, the one passed on to a member of the association's mailbox
      among them; what Google restores and what Meta and WhatsApp keep is section 7's;
    - a vulnerability report sent through GitHub's private form (section 7);
    - each request's record at the edge, in the server's journal (section 6) and at Cloudflare
      (section 7);
    - the privacy lines, which name a record's id and a seat's confirmation day and no address or
      name (section 6);
    - a mailbox's hash in `mailbox_anchors` (section 6);
    - a ban's row, holding the address and a reason possibly naming the person (section 6);
    - free text keyed on no address, which only a name search could find, taking a namesake's text
      with it: an application's wished opponent and decision reason, a team's leaving reason, a
      registration's decision reason, a club's description, a reason typed in a fixture answer by
      another person or from a seat they have since left, a match report's remarks, the note on a
      picture's report and an erasure's typed reference.
  - Naming nobody:
    - a played fixture's booking and `payment`, goals, cards and line-up entries;
    - the link of each seat they answered from, with the day of their confirmation or Widerspruch,
      which is all it shows when reopened. A confirmed seat's goes with its accepted application. An
      objected seat's goes once the seat is filled again, or with its application or, on a season
      row, once the link's own day passes (section 6).
  - Until an organiser removes it by hand:
    - their name, photos, videos and interviews on the league's Instagram account, where the person
      asked for the erasure. After a deletion by a period they stand until the person asks;
    - the match pictures of them on this site;
    - their name and number in each group of the league's WhatsApp community;
    - the signed contract, on paper.
  - What others already received (section 7):
    - the access notices and the notices of a consent the person ended, in the holders' private
      mailboxes;
    - half of their fee, naming nobody, in the mails to the two teams' contact people;
    - whatever Meta, WhatsApp and the other members of a WhatsApp group keep.
- **A retired row is never removed because of its age**: a confirmed referee who stopped, a club
  that left and a past season keep their rows. A person's row goes only by an erasure or by section
  6's clocks, a pupil's season rule and a referee's unconfirmed entry. **Datenschutzexperte
  consulted.**

## 6. Retention is bounded where a bound was chosen

Each bound is read from the symbol beside it; nothing compares this table with the notice's. A
bound's conditions follow the table.

| Store                                                          | Bound                                                                                                               | Enforced by                                                                                                                                                                              |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An application a signatory left unconfirmed                    | That seat's 14 days                                                                                                 | `fl_backend/app/shared/schemas/bounds.py :: CONFIRMATION_DEADLINE_DAYS`, `fl_backend/app/api/bewerbungen/services.py :: build_deletion_filter`                                           |
| An application's unconfirmed Trainer                           | The seat's own 14 days                                                                                              | `fl_backend/app/api/bewerbungen/services.py :: build_lapsed_trainer_filter`                                                                                                              |
| An application undecided at its season's start                 | Its season's start, once the season is active, or the end of its season's year                                      | `fl_backend/app/api/bewerbungen/system_router.py :: sweep_saison`                                                                                                                        |
| A declined application                                         | 14 days after the decision                                                                                          | `fl_backend/app/api/bewerbungen/system_router.py :: sweep_saison`                                                                                                                        |
| An accepted application                                        | 31 December of the year after its season                                                                            | `fl_backend/app/shared/retention.py :: oldest_kept_saison_id`, `fl_backend/app/api/bewerbungen/system_router.py :: sweep_saison`                                                         |
| A season row's contact seats                                   | 31 December of the year after its season                                                                            | `fl_backend/app/shared/retention.py :: oldest_kept_saison_id`, `fl_backend/app/api/saisons/system_router.py :: sweep_saison_retention`                                                   |
| A season row's unconfirmed seat                                | Its own 14 days                                                                                                     | `fl_backend/app/api/bewerbungen/services.py :: lapsed_seats`, `fl_backend/app/api/saisons/system_router.py :: sweep_saison_retention`                                                    |
| Fixture answers and match reports                              | The league's record                                                                                                 | `fl_backend/app/api/saisons/system_router.py :: strip_the_spielbestaetigungen`, `:: strip_the_spielberichte`                                                                             |
| A team's description, its reason for leaving a season          | The league's record                                                                                                 | Nothing here deletes them; a person they name asks by mail                                                                                                                               |
| An unconfirmed registration                                    | 14 days from the link                                                                                               | `fl_backend/app/shared/schemas/bounds.py :: CONFIRMATION_DEADLINE_DAYS`, `fl_backend/app/api/registrierungen/services.py :: build_unconfirmed_filter`                                    |
| A registration undecided at its season's end                   | Its season's end, the end of its season's year at the latest, or the day its team leaves the season                 | `fl_backend/app/api/registrierungen/system_router.py :: sweep_registrierungen`, `fl_backend/app/api/registrierungen/services.py :: build_undecided_filter`                               |
| A declined registration                                        | 14 days after the decision                                                                                          | `:: build_decline_filter`                                                                                                                                                                |
| An admitted registration                                       | The admission                                                                                                       | `fl_backend/app/api/registrierungen/person_router.py :: admit`                                                                                                                           |
| A pupil                                                        | 31 December of the year after their last squad season                                                               | `fl_backend/app/shared/retention.py :: oldest_kept_saison_id`, `fl_backend/app/api/identity/services.py :: erasure_due`                                                                  |
| A registration link's entry                                    | 31 December of the year after its season                                                                            | `fl_backend/app/shared/retention.py :: oldest_kept_saison_id`, `fl_backend/app/api/saisons/system_router.py :: sweep_saison_retention`                                                   |
| A referee unconfirmed                                          | 14 days from the latest link                                                                                        | `fl_backend/app/shared/schemas/bounds.py :: CONFIRMATION_DEADLINE_DAYS`, `fl_backend/app/api/schiedsrichter/system_router.py :: sweep_schiedsrichter`                                    |
| A confirmed referee                                            | 31 December of the year after the last season they are booked in, or after their confirmation where none books them | `fl_backend/app/shared/retention.py :: oldest_kept_saison_id`, `fl_backend/app/api/schiedsrichter/services.py :: build_unbooked_due_pipeline`                                            |
| A ban                                                          | 31 December, five years after the year it was entered in                                                            | `fl_backend/app/shared/schemas/bounds.py :: BAN_DURATION_YEARS`, `fl_backend/app/api/ban_list/services.py :: build_lapsed_bans_filter`                                                   |
| A grant                                                        | Its removal or an erasure, a waiting addition's withdrawal too                                                      | `fl_backend/app/api/grants/admin_router.py :: delete_grant`                                                                                                                              |
| An address change                                              | 30 days after its end                                                                                               | `fl_backend/app/shared/schemas/bounds.py :: ADDRESS_CHANGE_VALID_HOURS`, `:: ADDRESS_CHANGE_RETENTION_DAYS`                                                                              |
| A sign-in account                                              | An hour after no record holds it                                                                                    | `fl_frontend/src/features/account/sweep.ts :: runAccountSweep`                                                                                                                           |
| An administrator's passkeys                                    | The grant's removal or an erasure; at the latest an hour after no grant holds the address                           | `fl_frontend/src/core/auth/passkeys.ts :: deletePasskeysAt`, `fl_frontend/src/core/auth/accounts.ts :: deleteAccountFor`, `fl_frontend/src/features/account/sweep.ts :: runAccountSweep` |
| A session                                                      | 14 days after its last use                                                                                          | `fl_frontend/src/core/sessionLifetimes.ts :: SESSION_EXPIRES_IN_DAYS`, [`ops/runbooks.md`](ops/runbooks.md#14-the-auth-databases-indexes)                                                |
| A sign-in code; an address's mails asked                       | 10 minutes; an hour a mail asked                                                                                    | `fl_frontend/src/core/signInCode.ts :: CODE_VALIDITY_MINUTES`, `:: CODE_MAIL_WINDOW_HOURS`, [`ops/runbooks.md`](ops/runbooks.md#14-the-auth-databases-indexes)                           |
| A Postausgang row                                              | 30 days after it is sent or given up                                                                                | `fl_backend/app/api/outbox/services.py :: RETENTION`, `:: row_of`                                                                                                                        |
| Mail to the league; messages on WhatsApp, Instagram or Threads | As soon as its matter is closed                                                                                     | The hand of whoever reads it for the league; no setting deletes it                                                                                                                       |
| A place in the WhatsApp groups                                 | Until the person's seat ends, they stop refereeing or they withdraw                                                 | The hand of an organiser; nothing in the code reaches WhatsApp                                                                                                                           |
| A pupil's own photo                                            | With its pupil; sooner its removal or the withdrawal of either consent for this site                                | `fl_backend/app/api/spieler/crud.py :: erase_person_in_session`, `fl_backend/app/api/account/services.py :: end_the_photo_in_session`                                                    |
| A match's pictures                                             | 31 December of the year after its season; sooner by hand                                                            | `fl_backend/app/api/photos/crud.py :: strip_the_saisons_pictures`                                                                                                                        |
| A picture's report                                             | Its decision or its picture's removal                                                                               | `fl_backend/app/api/photos/reports.py :: decline_report`, `:: remove_for_the_administration`                                                                                             |
| Names, photos, videos and interviews on Instagram              | Until the person withdraws or asks for erasure                                                                      | The hand of an organiser; nothing in the code reaches Instagram                                                                                                                          |
| A vulnerability report at GitHub                               | No period                                                                                                           | Nothing here deletes it; a published advisory only GitHub Support                                                                                                                        |
| A mailbox's document                                           | An hour after the last press                                                                                        | `fl_backend/app/shared/schemas/bounds.py :: MAILBOX_ANCHOR_RETENTION_SECONDS`, `fl_backend/app/core/constraints.py :: TTL_INDEXES`                                                       |
| The action log                                                 | 12 months a row                                                                                                     | `fl_backend/app/shared/schemas/bounds.py :: ACTION_LOG_ENTRY_RETENTION_SECONDS`                                                                                                          |
| The server's journal                                           | The journal's own age limit                                                                                         | `docker-compose.yml :: x-logging`, `scripts/ops/deploy.sh :: JOURNAL_SETTINGS`, [`ops/runbooks.md`](ops/runbooks.md#7-the-journals-age-limit)                                            |

- **An application a signatory left unconfirmed** goes whether or not the Ansprechperson's mail
  arrived. A Trainer's seat is emptied alone, and the application stands without it. Each person who
  confirmed a seat is owed the deletion notice in that same write, save one who holds a confirmed
  seat in another open application of the season or a seat of a club in it.
- **An application undecided at its season's start** goes whatever was confirmed, by the first
  hourly pass that finds the season active on its start date or later. A planned season keeps its
  applications past that date, since it still accepts them, until its year is over. The notice is
  owed as above.
- **What ends with the year after its season** goes with the first hourly pass of the new year,
  whatever any season's status: an id is its season's year, so on 1 January 2029 everything of 2027
  goes. The match results, and the teams, stay as the league's record without a name.
- **A season row's unconfirmed seat** is emptied by the first hourly pass past its bound, whatever
  the season's status, its link and any reason typed from it with it.
- **Fixture answers and match reports** lose their reasons and remarks when the season row's contact
  seats are cleared.
- **An admitted registration** takes every other pending registration of its address that season
  with it, in the admission's own transaction.
- **A referee unconfirmed** is erased by the first hourly pass past its stored deadline's day. A
  referee's Widerspruch erases the entry in its own write, as a contact seat's empties the seat.
- **An address change** a person makes for themselves is stored nowhere but in the action log. One
  an administrator starts has a link lasting 24 hours, is ended within the hour once it lapses, and
  keeps no address once ended.
- **A sign-in account** counts a league record or a grant as holding the address, and never a ban.
- **An administrator's passkeys** take the sessions they made with them, and a waiting addition's
  withdrawal deletes them as a removal does. The hourly account sweep takes those an address keeps
  once it holds no grant, its removal's deletion having failed or the grant having been removed by
  hand.
- **A session** serves a person's own pages until 14 days unused, 30 at most, and the administration
  until 1 hour unused, 24 at most, each judged on every read. Its row goes later, by the TTL index
  on `expiresAt`.
- **A sign-in code**'s row holds the address it was asked for in plain, and its address's count of
  mails asked is kept under a keyed hash.
- **A Postausgang row** holds no facts once sent or given up. A row carrying a secret goes when the
  secret lapses, and the rows of the deletion notice and of the notice to a replaced address at
  their two-day deadline.
- **Mail to the league** stays restorable for Google's own period after the deletion (section 7).
  The copy passed on to a member of the association is deleted from their mailbox at the same time.
- **Messages on Instagram or Threads** stay at Meta, a controller of its own, as Meta keeps them
  after the league deletes them (section 7).
- **Messages on WhatsApp** stay as WhatsApp and a group's other members keep them after the league
  deletes its copy (section 7).
- **A vulnerability report at GitHub** stays as GitHub, its controller, keeps it (section 7).
- **A mailbox's document** holds a hash, never the address, and its hour runs from the last press
  with room to mail it.
- **The server's journal** holds every service's lines, each tagged with its container's name: the
  edge's access and error lines, the application logs and the privacy lines. It is the server's only
  log of them, since it forwards nothing to syslog. Its age limit is the server's own setting, which
  no file in this repository holds. Each deploy reads the age limit and the forwarding before it
  starts and refuses where either differs from the runbook's, warning alone where it cannot read
  them. The notice publishes nine days.
- **A seat an erasure emptied holds no day**, so it takes nobody else: its application goes once no
  seat's link runs.
- **A registration's deadline is stored at the mint**, so a raised bound never moves a link already
  in somebody's inbox. Every link asking a person to confirm being named or registered is ruled to
  live 14 days, and every unconfirmed or declined item to go 14 days after, which the notice states;
  a Widerspruch erases a referee's entry at once. An address change moving an unconfirmed
  registration mails a fresh link to the new address. It stores a deadline 14 days on, which that
  mail states. A move mailing none keeps the stored deadline, so a registration nobody can confirm
  is kept no day longer for the move. A move mails none where the new mailbox holds its three links
  or the registration's link is over.
- **A ban ends on a day the ban's own mail names**, long enough that somebody too young stays barred
  until too old. Its row goes with no message. The one sent at the ban goes to an address holding a
  sign-in account alone, and names its last day, its reason and how to object. A lift mails nobody.

## 7. Processors and third parties

Each entry mirrors that provider's own pages as read on the day given, which move without us, but
the host's, which rests on its signed agreement. The four storage periods the notice states are read
once a year, and [`ops/runbooks.md`](ops/runbooks.md#25-the-providers-storage-periods) keeps the day
each was last read.

- **Hetzner Online, the host.**
  - What reaches it: everything on the server, the edge's logs included.
  - Agreement: an Art. 28 agreement with its technical and organisational measures, concluded; the
    owner holds the signed copy.
  - Where: Nuremberg.
- **Cloudflare** (<https://www.cloudflare.com/privacypolicy/>, read 2026-12-05).
  - What reaches it: every request, in plaintext at the edge, of which Cloudflare keeps its own
    record for a period it does not name. Turnstile's signals on the public forms, in analytics for
    7 days: the window the Turnstile dashboard shows, rather than a period Cloudflare states.
  - Agreement: its standard addendum, every service included; the owner holds a saved copy. For
    Turnstile it is a processor for the check and a controller of the same signals for its own bot
    detection.
  - Where: worldwide at the edge; the Data Privacy Framework, with standard clauses as its fallback.
- **MongoDB Atlas.**
  - What reaches it: the league's database, its pictures included, and the `auth` database, and the
    cluster's daily snapshots, each holding what the cluster held on its day for about 8 days.
  - Agreement: its standard addendum, accepted with the account; the owner holds a saved copy
    (2026-11-04).
  - Where: Frankfurt am Main.
- **Resend (Plus Five Five, Inc.)** (<https://resend.com/security/gdpr>, read 2026-11-28).
  - What reaches it: every address the league mails and every message in full; a link or a code in
    one is a credential. No open or click tracking is subscribed.
  - Agreement: its standard addendum, in force on sign-up. Its executed copy with the standard
    clauses is on file, the owner holding it.
  - Where: the United States for stored data; the Data Privacy Framework and standard clauses.
- **Google Cloud EMEA Limited, Dublin (Google Workspace for Nonprofits), the league's mailbox**
  (<https://cloud.google.com/terms/data-processing-addendum>, read 2026-11-12).
  - What reaches it: every message to a league address, its attachments included. A member of the
    board reads the mailbox, which passes each message on to a member of the association. The board
    also keeps the association's own papers there, such as its minutes, and none of the site's data.
  - Agreement: Google's Cloud Data Processing Addendum, accepted in the Workspace admin console on
    2026-11-11.
  - Where: any country where Google or its subprocessors keep facilities, since the Nonprofits
    edition offers no data region. Data reaches the United States on Google LLC's certification
    under the Data Privacy Framework, and any other third country on the addendum's
    processor-to-processor standard clauses.
- **Private mailboxes.**
  - What reaches them: every notice to a holder of a change of access or an ended consent, and the
    owner's notice that a picture was reported (section 3), at the address the grant holds. Every
    message to a league address too, where the member of the association it is passed on to reads it
    in one.
  - Agreement: **none**, and no safeguard for a transfer outside an adequacy decision: a gap
    accepted and disclosed (2026-10-25).
  - Where: not committed; Proton (Switzerland) and Gmail on 2026-10-25.
- **WhatsApp (the consumer app).**
  - What reaches it: the numbers and messages of the people the league writes to there. The league
    deletes a message once its matter is closed
    ([`ops/runbooks.md`](ops/runbooks.md#5-when-somebody-asks-for-their-data-or-asks-us-to-change-it)),
    and what WhatsApp and a group's other members keep is beyond reach. A contact person or a
    referee who allows WhatsApp may also be added to the league's WhatsApp community: a contact
    person in a group for each Gruppe of the season, either in others. Each group's other members
    see their name and number, and so are recipients of them too. A withdrawal of the WhatsApp
    consent also takes the person out of the groups, and so does the end of their seat or of their
    work as a referee. Nothing in the code reaches WhatsApp, so that is a step by hand, on the
    occasions
    [`ops/runbooks.md`](ops/runbooks.md#28-ending-the-leagues-whatsapp-contact-with-a-person) lists.
    An organiser learns of a withdrawal or an erasure, whoever entered it, by the holders' notice
    (section 3).
  - Agreement: **none**: a gap accepted, the consent's line naming the channel.
  - Where: Ireland, onward to the United States on the Framework (its policy, read 2026-12-05).
- **Meta (the league's Instagram account and its Threads profile).**
  - What reaches it: a pupil's or a referee's name and the photos, videos and interviews the league
    publishes there, each on its person's consent, and every message a person sends the league on
    Instagram or Threads, with the account it comes from. The league deletes a message there once
    its matter is closed
    ([`ops/runbooks.md`](ops/runbooks.md#5-when-somebody-asks-for-their-data-or-asks-us-to-change-it)),
    and the account and the profile when the league ends
    ([`ops/runbooks.md`](ops/runbooks.md#26-when-the-league-ends)).
  - Agreement: **none**; Meta is a controller of its own.
  - Where: not committed; Meta Platforms, Inc. is on the Framework list (read 2026-09-22).
- **GitHub (GitHub, Inc.), the repository's host**
  (<https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement>, read
  2026-12-05).
  - What reaches it: the repository, its public history with it (section 4); the two public image
    packages at ghcr.io, `ghcr.io/felzab/frankfurtleague-frontend` and
    `ghcr.io/felzab/frankfurtleague-backend`, each frontend build in them carrying the organisers'
    first names and the board's names; and each private vulnerability report sent through its form,
    with the reporter's GitHub account. Those who maintain the repository are notified of a report,
    and GitHub adds its reporter to the advisory it proposes. The packages and then the repository
    are deleted when the league ends ([`ops/runbooks.md`](ops/runbooks.md#26-when-the-league-ends)),
    and a fork of the public repository keeps its history past that deletion.
  - Agreement: **none**; GitHub is a controller of its own.
  - Where: not committed; the standard contractual clauses and the Data Privacy Framework.

Beside the list:

- **Resend keeps every message, its events and its logs for 30 days, its backups up to 7 days
  longer**, on its Free, Pro and Scale plans alike, and this account is on one of them. No erasure
  of ours reaches those copies; Resend removes named messages earlier on a request carrying their
  ids, which the erasure does not send.
- **Google keeps a message deleted from the league's mailbox restorable for 30 days, and for 25 more
  by an administrator**
  (<https://knowledge.workspace.google.com/admin/support/troubleshooting/restore-a-users-permanently-deleted-email>).
  It deletes what nobody can restore any longer from its systems within 180 days at most (the
  addendum's section 6.1).
- **On no phone used for league WhatsApp messages is WhatsApp refused access to the phone's
  contacts.** Every number saved on such a phone can therefore reach WhatsApp, the number of a
  league person who did not allow WhatsApp included. The gap is accepted and put to a
  Datenschutzexperte ([issue 240](https://github.com/felzab/frankfurtleague/issues/240)).
- **WhatsApp is the league's channel only for people who chose it**: the league writes there only to
  them, and adds to its community only those who allowed it, never as a requirement, e-mail always
  standing beside it.

## 8. Technical and organisational measures

- **Access.** An administrator acts only with a passkey session inside both of the administrator's
  figures. Every administrator runs the whole league, and so needs all of its data. A grant is
  granted and revoked as [`ops/runbooks.md`](ops/runbooks.md#3-granting-or-revoking-admin-access)
  says. The mail telling a new administrator of their access carries the league's instruction (Art.
  29 and 32(4) DSGVO). A person reaches only the records under their own address.
- **The origin.** A remotely managed tunnel is the only route to the origin, so every request passes
  Cloudflare first ([`ops/spec.md`](ops/spec.md#18-the-edges-declared-state)).
- **Hashing.** A mailbox's document holds an unkeyed SHA-256 hash of the address rather than the
  address, which anyone can test against a guessed address, for its hour.
- **Minimisation.** No birthdate reaches a public read; a public row names no record id that links a
  withheld person's seasons; an access line holds a request's path and never its query; an uploaded
  picture is stored without what its file held beside the image, such as the place it was taken.
- **Integrity and recovery.** Daily snapshots; the privacy lines naming what a restore undid
  ([`ops/runbooks.md`](ops/runbooks.md#13-after-a-restore-from-a-snapshot)); the breach procedure in
  [`ops/runbooks.md`](ops/runbooks.md#6-when-personal-data-has-been-exposed).
- **Copies of production's data.** One copy is made on the server before a change of the stored
  data, readable by root alone and deleted by the server itself within three days
  ([`ops/runbooks.md`](ops/runbooks.md#the-copy-before-a-migration)). No other machine holds one.

### Whether an impact assessment is needed

**The project's own answer is no, and the board has yet to confirm it.** Art. 35 DSGVO asks for a
data protection impact assessment where a processing is likely to carry a high risk, and the
authorities ask that the answer is written down either way
([DSK Kurzpapier 5](https://www.datenschutzkonferenz-online.de/media/kp/dsk_kpnr_5.pdf), read
2026-12-29). None of Art. 35(3)'s three cases is met:

- nobody is scored or judged by a program, and no decision about a person is taken by one;
- no special category of data is asked for, and none is needed: no health data, and a photo is shown
  and never evaluated;
- no public place is watched.

**What speaks for one is weighed**: some of the pupils, contact people and referees are 16 or 17,
such a referee's published name says where they will be and when, and results stand on the internet
for years. Against it stand about 720 pupils a season in one city, a name published by consent
alone, photos by a consent of their own, a birthdate and an address published never, and an erasure
that reaches every record. The answer is looked at again when the league asks for a new kind of
data, publishes more about a person, or hands data to a new kind of recipient.

## 9. The deletion concept

Every store of section 6 but a vulnerability report, which nothing here deletes, ends by one of four
triggers:

- **A clock from a stored day**, judged by a TTL index, an hourly pass or journald's age limit.
- **The league's calendar**, 31 December of a year counted from a season's or a ban's, or a season's
  `status`.
- **A person's request**, a withdrawal or the erasure of section 5.
- **The purpose standing**, ended by a decision or, for a message, a WhatsApp group and what stands
  on Instagram, by hand.

Every hourly pass reports to the heartbeat monitor
([`ops/runbooks.md`](ops/runbooks.md#9-checking-that-the-hourly-passes-have-run)).
