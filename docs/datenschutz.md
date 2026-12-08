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
  only the nameless slot is published on this basis, in a squad, a line-up, beside a goal or card or
  on a season's Torschützen. It carries no name, no number, no position and no record id linking the
  pupil's seasons. A line-up's slot says whether it starts, a goal's its minute, its side and
  whether it was an own goal, a card's its minute, its side and its colour, and one on the
  Torschützen its club, its place and its goals of the season
  ([section 4](#4-what-is-published-and-on-what-basis)). It is weighed as personal data, since
  teammates and classmates can very probably tell whose it is, and the notice says it stands
  whatever the name's consent. No birthdate reaches a public read, and anyone may object under Art.
  21 or be erased by a mail. The notice tells each person what is kept and for how long.
- **Contract, Art. 6(1)(b), is the basis refused**: a minor may not be able to conclude alone the
  agreement it would rest on.
- **Every participant answers for themselves, and nobody consents on anybody else's behalf.** A
  pupil registers themselves. A referee is entered by an administrator, and a contact person by
  whoever submits their school's application or by an administrator on a team's season row. Each
  confirms their own entry through their own link and enters their own birthdate there. No
  administrative payload grants a consent choice; the one naming a choice, an administrator's entry
  of a withdrawal asked for by mail, withholds alone. The one write creating a player is a team's
  admission of the pupil's own confirmed registration. There is no guardian workflow: the consent
  record names nobody else as its source.
- **A contact seat's confirmation is a `Bestätigung` under Art. 6(1)(f), not an Einwilligung**; the
  only consents on its block are the optional WhatsApp scope and the media answer
  ([`glossary.md`](glossary.md#einwilligung--kenntnisnahme)).
- **The minimum age is 16 for every seat, squad place and referee, and 18 for the Ansprechperson and
  the Stellvertretung**, the two seats that commit the school. That 18 is contractual capacity
  rather than a consent. A grant to the administration judges no age and stores no birthdate. A
  contact person's date reaches the database only through their own confirmation. Each confirmation
  judges the typed birthdate against its role's floor before anything is written, a contact person's
  against the floor of their seat.
- **No consent has an age floor of its own.** Every form taking one asks at least 16 already, so the
  name's, the media and the WhatsApp consent are each given alone from 16.
- **Two consents cover what the league publishes of a pupil, the name's and the media one**, each
  for this site and the league's Instagram account. A referee's name consent covers the fixture list
  alone, and a contact person gives the media one alone. A pupil's name was asked for the site alone
  under the label `2026-11-name-kader-1`. A yes under it stays good for the site and covers nothing
  on Instagram, and a press names `2026-12-name-kader-2`, whose question names both.
- **Each consent choice keeps its own evidence**: when its person last set it, under which wording's
  label, and on a withdrawal the grant it ended. The action log holds no act from before 2026-10-28
  08:25 (Europe/Berlin). Each label names one wording of its consent, frozen with its words. Only
  the person's own act grants a choice or stamps evidence under a label. An administrator's entry of
  a withdrawal the person asked for by mail, on „Widerrufe“, withholds the named choices on every
  record the address holds and marks its evidence `via` `mail` in a label's place, since the person
  read none of the league's words. It acts for the address the mail came from alone, and
  [`ops/runbooks.md`](ops/runbooks.md#5-when-somebody-asks-for-their-data-or-asks-us-to-change-it)
  is the procedure. One migration, run with the deploy of 2026-11-13, re-pointed every label stored
  before it to its consent's wording of that day. A record stamped before that deploy therefore
  names words its person may not have been shown, which is a question put to a Datenschutzexperte
  ([issue 240](https://github.com/felzab/frankfurtleague/issues/240)). A label stamped since names
  the words its person saw. Every WhatsApp choice a contact seat held before the deploy of
  2026-12-06 was cleared with its evidence, so each contact person answers anew under the words
  naming the WhatsApp groups. The agreement the groups' members gave at a meeting of the league
  covers the time until 2027-01-06, when a member whom no seat then holds with WhatsApp allowed is
  removed from the groups.
- **Some refusals are taken by the code alone**, each before anything is written. Whether any meets
  Art. 22 is put to a Datenschutzexperte
  ([issue 240](https://github.com/felzab/frankfurtleague/issues/240)). They are:
  - a birthdate outside a role's span;
  - an address the ban list holds, on a sign-in by any route, refused as its session would be
    created;
  - a full squad;
  - Cloudflare's bot check on the sign-in code request, the application form and the registration
    form;
  - an address that is not plain ASCII, which the browser's copy of that rule refuses first, before
    anything is sent;
  - the code sign-in's limits, the per-address count of mails asked among them, which an account's
    deletion link shares: past it the link is neither minted nor mailed and the answer reads as
    sent;
  - a right code typed in a browser that did not ask for it.
- **A mailbox past the forms' bound is mailed nothing, and nobody is refused.** Once a mailbox holds
  three unanswered links of the season, its plus-tagged forms among them, the next application or
  registration naming it sends it no link. That press stores as any other and is answered alike.
  Each form counts its own and each season its own, so a mailbox named on both forms, or in two
  running seasons, can hold three of each. The seat stands unmailed, owed no reminder and no notice,
  until an administrator sends its link. Unsent, it goes with its application on the application's
  day, and a registration on its own. A real person's seat can stand so behind a stranger's presses,
  which both administrators' lists say on its row („Nicht gesendet“).

## 3. The processing activities

Each activity's controller is the association (section 1), its transfers are section 7's and its
measures section 8's. "Administrators" are the holders of a grant to the administration.

- **Applications and contact seats** (`bewerbungen`; `saison_teams.kontakte`).
  - Purpose and basis: admitting a school's team to a season and reaching it while the season runs;
    Art. 6(1)(f), the WhatsApp scope and the media answer on consent.
  - People and data: a school's three contact persons per application and per season row. Each has a
    name, an address, a telephone number and the birthdate their own confirmation types, their
    confirmation or Widerspruch, and each consent choice with its evidence. Beside them, the
    school's details, its address among them. The persons are named by whoever submits the
    application or by an administrator, so their data is taken from a third party (Art. 14).
  - Recipients: administrators; an application's Ansprechperson, who is told which seats objected,
    naming no holder, at an address that may be unconfirmed; every seat holder of a season row, who
    sees on the team's overview each other seat's holder by name, the seats they hold and whether
    they confirmed, never their address, telephone number or birthdate.
- **Squads** (`registrierungen`, `spieler`, `saison_spieler`, `invitations`).
  - Purpose and basis: entering a pupil in a team's squad and fielding them; Art. 6(1)(f), the
    name's publication and media on consent.
  - People and data:
    - pupils from 16, with name, address, birthdate, shirt number, position and Stufe;
    - the role of Kapitän or Co-Kapitän, where a team's contact seat sets one;
    - the publication scope and the media answer, with their evidence;
    - the registration link's entry, naming its team and season.
  - Recipients: administrators; the team's seats, who decide an admission; the booked referee, who
    reads both squads for their fixture's report while the fixture takes one and its season runs;
    the public, as section 4 says; Meta, of the name and the media on Instagram (section 7).
- **Referees** (`schiedsrichter`).
  - Purpose and basis: booking and paying who officiates; Art. 6(1)(f), the name on a fixture and
    media on consent.
  - People and data: referees from 16, with name, address, telephone number, school, fee, birthdate,
    the consent record with its evidence and the link. The address is required, since the link is
    how they learn of their entry (Art. 14(3)).
  - Recipients: administrators; the confirmed contact seats of a fixture's two teams, whose request
    and reminder mails state half of the booked referee's fee, which doubled is the whole; the
    public, as section 4 says.
- **Fixtures, their confirmations, their line-ups and their reports** (`spiele`,
  `spielbestaetigungen`, `aufstellungen`, `spielberichte`).
  - Purpose and basis: scheduling, confirming and recording matches; Art. 6(1)(f).
  - People and data:
    - a fixture's note (free text), its booked referee and their `payment`;
    - each party's answer with its reason (free text) and, for a club, the seat that gave it and
      never its holder;
    - each club's line-up by pupil (`aufstellungen`);
    - a report's goals and cards by pupil, and the remarks (free text).
  - Recipients: administrators; the booked referee; the two teams' confirmed contact seats, mailed
    half of the `payment`; the public, as section 4 says.
- **Clubs and seasons** (`teams`, `saison_teams`, `saisons`).
  - Purpose and basis: the league's public record; Art. 6(1)(f).
  - Data: a club's name, school, address and description, and a team's reason for leaving a season,
    all public; free text may name a person.
- **Sign-in and accounts** (the `auth` database: `user`, `session`, `verification`, `passkey`;
  `address_changes`).
  - Purpose and basis: signing a person in to their own records and keeping the account safe; Art.
    6(1)(f).
  - People and data:
    - everyone who signed in;
    - the address of anyone who submits the sign-in form, held in `verification` before the send
      gate is consulted;
    - sessions with their factor, expiry and last use;
    - an administrator's passkeys, no other account holding one, with their public key, credential
      id and counter, the reported authenticator model, whether it can be backed up and whether it
      is, the transports the device reports, when each was set up and any name the holder gives one,
      never a private key; they go with the grant, and within the hour of the address holding none;
    - the per-address count of mails asked, under a keyed hash;
    - an address change's two addresses, until it ends and its sign-in account has moved.
  - Recipients: the person; administrators, of a non-holder's running change, both addresses; the
    owner alone, of a holder's; every holder by mail, its old address and its new one masked.
- **Administration access and the ban list** (`grants`, `ban_list`).
  - Purpose and basis: who may administer the league, and refusing an address the league declined;
    Art. 6(1)(f).
  - People and data: a grant's address and tier, in plain, a waiting addition's or handover's date
    among them; a ban's barred address, in plain, its free-text reason and the last season it
    covers.
  - Recipients: administrators, of a grant's and a ban's rows. Every holder in effect and the person
    named, by mail, of each change of access. That mail names the address it concerns, save an
    erasure's, which names none, and it names nobody who acted.
- **The action log and the privacy lines** (`action_log`; the `journal.act` lines).
  - Purpose and basis: who did what, and repeating what a restore would undo; Art. 6(1)(f).
  - Data:
    - in a log row, each act's who: an administrator by address, anyone else by role and team, or
      the system's mark. Beside it the record's id, the season and the fixture's number it was
      about, a label of other league data, a pass's count, a grant act's grantee by address and an
      erasure's typed reference. The row also holds the `trace_id` joining it to the edge's line for
      that request, stored and never served;
    - in a privacy line, its act, the random id joining an act's lines, the request's `trace_id` and
      record ids. An erasure's line adds its seats, a confirmed one with that seat's confirmation
      day, and each other field it took the person off, by row id and field name. A withdrawal's
      line adds its choices, and a seat's withdrawal or objection the seats it took. No line holds
      an address or a name.
  - Recipients: administrators.
- **Mail** (`outbox`; the league's mailbox; WhatsApp and the league's WhatsApp community; the
  messages of the league's Instagram account and Threads profile; the repository's private
  vulnerability reports).
  - Purpose and basis: telling people what concerns them, and answering them; Art. 6(1)(f), WhatsApp
    on consent.
  - Data: each message's recipient, facts until it is sent, and its delivery state; what anyone
    writes to a league address, which arrives in the league's mailbox; a number and messages on
    WhatsApp, and in each group of the league's WhatsApp community a member's name and number; what
    anyone sends the league on Instagram or Threads, with the account it comes from, which arrives
    in the league's account there; a vulnerability report sent through GitHub's private form, which
    `SECURITY.md` names first, with its reporter's GitHub account, read by those who maintain the
    repository.
  - Recipients: Resend, Google, private mailboxes, WhatsApp, Meta and GitHub (section 7); the other
    members of each WhatsApp group a person is in; every holder in effect, by mail, of a person
    ending the WhatsApp, the media or a pupil's name consent, by their own withdrawal, own erasure
    or a new registration's answer at its admission, naming the person and, for a seat's withdrawal,
    its club and season.
- **Delivering the website** (the server's journal, the browser).
  - Purpose and basis: serving and protecting the site; Art. 6(1)(f), and § 25(2) Nr. 2 TDDDG for
    what is stored in or read from the browser.
  - Data:
    - each request's access line: the visitor's address, the time, the method, the path without its
      query, the status, the durations, the size and the browser identifier. A mailed or shared link
      carries its token in the query, so no token reaches the line;
    - nginx's error lines. A refusal writes none, and neither does any request to a page a mailed or
      shared link opens, so no token reaches one. Every other line, an upstream failure's among
      them, repeats the request line whole, its query and referrer with it
      ([`ops/spec.md`](ops/spec.md#13-nginx-routing));
    - the application's log lines;
    - in the browser, the session cookie, a passkey ceremony's cookie, a mailed or shared link's
      cookie holding its token for an hour, the theme in local storage and Turnstile's frame;
    - in the browser too, the code sign-in's cookie, `__Host-auth.code_asked` over https. It holds a
      signed token carrying a keyed digest of the typed address, is set on every ask for a code, a
      member's and a stranger's alike, and lives as long as the code.
  - Recipients: Hetzner and Cloudflare (section 7).
- **Media and the organisers' names.**
  - Purpose and basis: showing the league; consent.
  - Data:
    - photographs, videos and interviews, on this site and the league's Instagram account;
    - the organisers' first names. Each organiser is a member of the association and agreed by word,
      and no agreement is written down;
    - the board's full names in the Impressum, on § 18(1) MStV and, where it reaches this site, § 5
      DDG.
  - Recipients: the public; Meta, of the media, and GitHub, of the source code and the published
    frontend builds holding the organisers' and the board's names (section 7).

## 4. What is published, and on what basis

- **A club's street address is public, and the application form and the acceptance screen say so.**
  **Datenschutzexperte consulted.**
- **A pupil's name is published only on their own consent, given alone from 16**, on this site and
  the league's Instagram account. Every public read of a pupil decides by one predicate. It asks
  that the consent record be present, its `scope` `kader_public` and its `confirmed_at` stamped.
  Every other row is a nameless slot, „anonym“, served after the named rows. It carries no number,
  no position and no record id, which would say whose it is or link its seasons. The gate fails
  closed. A squad's Kapitän and Co-Kapitän carry a mark after their name on the public squad and in
  a match's line-ups, and a nameless slot carries none. The mark is served only where the name is,
  so it publishes nothing about a pupil whose name is withheld.
- **A squad post on Instagram names whom the squad page names**, for seasons from 2027, whose pupils
  were asked for both places. A post showing a face beside a name needs both of that person's
  consents. No code reaches Instagram, so a withdrawn name goes from there by an organiser's hand.
- **A referee's name stands on a fixture only on their own consent, and only once they agreed to the
  booking**, through the same predicate. No fixture carries the referee's record id.
- **A match's page publishes the clubs' line-ups and, on an adopted report, each goal's and card's
  minute and pupil and each card's colour.** Every pupil passes the squad's rule above, and the
  remarks are never published. A report and a line-up store a pupil by record id alone, and the read
  joins the name from the pupil's row. A name therefore stands only while that row exists: the
  season rule or an erasure leaves the slot naming nobody, as
  [section 5](#5-erasure-reaches-everyone-who-asks) says. Whether a card may stand beside a named
  pupil of 16 or 17 is open ([issue 240](https://github.com/felzab/frankfurtleague/issues/240)), and
  the read is served while it is.
- **A season's page „Torschützen“ publishes each scorer's goals of that season, under their club.**
  The goals are those of the adopted reports, counted on each read and stored nowhere. A pupil taken
  out of the squad since stays listed. Every pupil passes the squad's rule above. One whose name is
  withheld is ranked by their goals like every other, as a nameless slot showing its place, the club
  and the count alone, after the named pupils level with them.
- **A photograph, a video or an interview needs its person's media consent, given alone from 16**,
  published on this site and the league's Instagram account. A withdrawal takes it down from both,
  which the notice promises. No code publishes media, so the takedown is the organisers' step by
  hand.
- **The organisers' names stand in the public source code**, so a withdrawal takes a name off the
  site and out of the current code, and earlier versions stay in the repository's public history and
  in the frontend builds already published (section 7).
- **The free texts on public pages stay public**: a fixture's note, a withdrawal's reason and a
  club's description.
- **AI-training crawlers are turned away at the edge**, by the settings
  [`ops/spec.md`](ops/spec.md#18-the-edges-declared-state) declares.

## 5. Erasure reaches everyone who asks

- **Anyone can have their data erased, with the least asymmetry between roles.** A signed-in person
  erases on Konto, which refuses only the owner, who hands over first. Anyone else asks by mail, and
  an administrator erases on „Löschungen“. Both run the one erasure, and each lists the records it
  reaches for confirmation first, read through the erasure's own selection.
- **One address is one person: enforced among pupils, and assumed across the collections.** Every
  record stored under a folded address is that one person's, and so is the account the sign-in store
  keys on it. Among pupils a unique index enforces it. An admission writes into the person the
  address resolves to, asking the team first where the name or birthdate differs. Across the
  collections nothing compares names; the registration form and the application's seats tell the
  person so. A mailbox shared anyway is one account, and an erasure keyed on it takes every record
  under it. Every erasure is keyed on a mailbox, so a hand edit emptying a row's address puts it out
  of reach.
- **What an erasure deletes or leaves naming nobody**, in one transaction:
  - every record the address holds, outright rather than nulled;
  - a referee's bookings of fixtures still to come, removed; a played fixture keeps its booking and
    `payment`, naming nobody;
  - a pupil's goals and cards, and their entries on the line-ups of played fixtures, left naming
    nobody; their entries on the line-ups of fixtures still to come are removed;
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
- **What outlives an erasure:**
  - the database's snapshots, about 8 days, taken daily (section 7). A restore runs every erasure
    since its snapshot again, found by the ids its lines name
    ([`ops/runbooks.md`](ops/runbooks.md#13-after-a-restore-from-a-snapshot));
  - Resend's copies of every message, for its own period (section 7);
  - a message the person wrote to the league, deleted from the league's mailbox on request, for
    Google's own period after a deletion (section 7);
  - the copy of it passed on to a member of the association's mailbox, deleted on request, a private
    provider's backups beyond reach;
  - a message the person sent the league on Instagram or Threads, deleted from the league's account
    there on request, and whatever Meta keeps of it as a controller of its own (section 7);
  - a message exchanged with the league on WhatsApp, deleted from the league's chats on request, and
    whatever WhatsApp and the other members of a WhatsApp group keep of it (section 7);
  - a vulnerability report the person sent through GitHub's private form, held at GitHub, which the
    erasure does not reach (section 7);
  - the access notices already delivered to other holders' private mailboxes, each naming the
    address it concerns, beyond reach as section 7 says;
  - the holders' notices of each consent the person ended (section 3), naming the person, their
    facts until sent and the delivered copies beyond reach as section 7 says;
  - half of their fee in the request and reminder mails to the two teams' contact people, naming
    nobody: in one still owed until it is sent or given up, and in the delivered copies, beyond
    reach;
  - their name and number in each group of the league's WhatsApp community, until an organiser
    removes them (section 7);
  - their name on the league's Instagram account, and the photos, videos and interviews of them
    published there and on this site, until an organiser takes them down, and whatever Meta keeps of
    them (section 7);
  - each request's record at the edge: the server journal's access lines for its age limit (section
    6), and Cloudflare's own record for its period (section 7);
  - the privacy lines, which name a record's id and a seat's confirmation day and no address or
    name, for their own bound (section 6);
  - a ban's row, holding the address and a reason possibly naming the person, until its bound
    (section 6);
  - a reason they typed in a fixture answer from a seat they have since left, the answer recording
    the seat and never its holder, until that season's contact seats are cleared (section 6);
  - the link of each seat they confirmed on an accepted application, with the day they confirmed it,
    naming no name or address: reopened, it shows that day alone, until the application goes once a
    later season has ended (section 6);
  - the link of each seat they objected from, with the day of their Widerspruch, naming no name or
    address: reopened, it shows that day alone, until the seat is filled again, or until its
    application goes or, on a season row, the link's own day passes and the hourly pass empties the
    seat with its link (section 6);
  - free text typed about others and keyed on no address. Only a name search could find it, and a
    name search would take a namesake's text with it. It covers:
    - a fixture's note;
    - an application's wished opponent and decision reason;
    - a team's leaving reason;
    - a registration's decision reason;
    - a club's description;
    - a reason another seat's holder or an administrator typed in a fixture answer;
    - a report's remarks naming a pupil by name or by shirt number;
    - an erasure's typed reference;
  - the deletion link's Postausgang row, until its secret lapses with the link, 24 hours after it
    was minted;
  - the row of the deletion notice, and of the notice to an address a change replaced, until the
    row's two-day deadline;
  - a mail telling of a passkey added or removed, still owed to an address an address change
    replaced: it goes to that address and keeps it until 30 days after it is sent or given up;
  - a registration link's entry, which names no subject, with no period (section 6);
  - a mailbox's hash in `mailbox_anchors`, for its hour (section 6);
  - after a deletion by a period, the league's own mails to the address, their facts until sent and
    the rest 30 days after, as section 6 bounds a Postausgang row. Only an erasure on request runs
    the mail step, since a period's deletion takes one role of an address that may still be owed
    mail under another.
- **A retired row is never removed because of its age**: a confirmed referee who stopped, a club
  that left and a past season keep their rows. A person's row goes only by an erasure or by section
  6's clocks, a pupil's season rule and a referee's unconfirmed entry. **Datenschutzexperte
  consulted.**

## 6. Retention is bounded where a bound was chosen

Each bound is read from the symbol beside it; nothing compares this table with the notice's. A
bound's conditions follow the table.

| Store                                                          | Bound                                                                                     | Enforced by                                                                                                                                                                              |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An application not every seat confirmed                        | An unconfirmed seat's 14 days                                                             | `fl_backend/app/shared/schemas/bounds.py :: CONFIRMATION_DEADLINE_DAYS`, `fl_backend/app/api/bewerbungen/services.py :: build_deletion_filter`                                           |
| An application undecided at its season's end                   | Its season's end                                                                          | `fl_backend/app/api/bewerbungen/system_router.py :: sweep_saison`                                                                                                                        |
| A declined application                                         | 14 days after the decision                                                                | `fl_backend/app/api/bewerbungen/system_router.py :: sweep_saison`                                                                                                                        |
| An accepted application                                        | The end of a later season                                                                 | `fl_backend/app/api/bewerbungen/system_router.py :: sweep_saison`                                                                                                                        |
| A season row's contact seats                                   | The end of the season after theirs                                                        | `fl_backend/app/api/saisons/system_router.py :: sweep_saison_retention`                                                                                                                  |
| A season row's unconfirmed seat                                | Its own 14 days                                                                           | `fl_backend/app/api/bewerbungen/services.py :: lapsed_seats`, `fl_backend/app/api/saisons/system_router.py :: sweep_saison_retention`                                                    |
| Fixture answers and match reports                              | The league's record                                                                       | `fl_backend/app/api/saisons/system_router.py :: strip_the_spielbestaetigungen`, `:: strip_the_spielberichte`                                                                             |
| An unconfirmed registration                                    | 14 days from the link                                                                     | `fl_backend/app/shared/schemas/bounds.py :: CONFIRMATION_DEADLINE_DAYS`, `fl_backend/app/api/registrierungen/services.py :: build_unconfirmed_filter`                                    |
| A registration undecided at its season's end                   | Its season's end                                                                          | `fl_backend/app/api/registrierungen/system_router.py :: sweep_registrierungen`, `fl_backend/app/api/registrierungen/services.py :: build_undecided_filter`                               |
| A declined registration                                        | 14 days after the decision                                                                | `:: build_decline_filter`                                                                                                                                                                |
| An admitted registration                                       | The admission                                                                             | `fl_backend/app/api/registrierungen/person_router.py :: admit`                                                                                                                           |
| A pupil                                                        | A season after their last squad season                                                    | `fl_frontend/src/features/spieler/sweep.ts :: runErasureSweep`                                                                                                                           |
| A registration link's entry                                    | No period                                                                                 | Nothing deletes it; the link itself ends by `fl_backend/app/api/registrierungen/services.py :: saison_takes_registrierungen`                                                             |
| A referee unconfirmed                                          | 14 days from the latest link                                                              | `fl_backend/app/shared/schemas/bounds.py :: CONFIRMATION_DEADLINE_DAYS`, `fl_backend/app/api/schiedsrichter/system_router.py :: sweep_schiedsrichter`                                    |
| A confirmed referee                                            | An administrator's deletion of the row or the referee's request                           | `fl_backend/app/api/identity/crud.py :: erase_everything`                                                                                                                                |
| A ban                                                          | Five full seasons after its own                                                           | `fl_backend/app/shared/schemas/bounds.py :: BAN_DURATION_SAISONS`                                                                                                                        |
| A grant                                                        | Its removal or an erasure, a waiting addition's withdrawal too                            | `fl_backend/app/api/grants/admin_router.py :: delete_grant`                                                                                                                              |
| An address change                                              | 30 days after its end                                                                     | `fl_backend/app/shared/schemas/bounds.py :: ADDRESS_CHANGE_VALID_HOURS`, `:: ADDRESS_CHANGE_RETENTION_DAYS`                                                                              |
| A sign-in account                                              | An hour after no record holds it                                                          | `fl_frontend/src/features/account/sweep.ts :: runAccountSweep`                                                                                                                           |
| An administrator's passkeys                                    | The grant's removal or an erasure; at the latest an hour after no grant holds the address | `fl_frontend/src/core/auth/passkeys.ts :: deletePasskeysAt`, `fl_frontend/src/core/auth/accounts.ts :: deleteAccountFor`, `fl_frontend/src/features/account/sweep.ts :: runAccountSweep` |
| A session                                                      | 14 days after its last use                                                                | `fl_frontend/src/core/sessionLifetimes.ts :: SESSION_EXPIRES_IN_DAYS`, [`ops/runbooks.md`](ops/runbooks.md#14-the-auth-databases-indexes)                                                |
| A sign-in code; an address's mails asked                       | 10 minutes; an hour a mail asked                                                          | `fl_frontend/src/core/signInCode.ts :: CODE_VALIDITY_MINUTES`, `:: CODE_MAIL_WINDOW_HOURS`, [`ops/runbooks.md`](ops/runbooks.md#14-the-auth-databases-indexes)                           |
| A Postausgang row                                              | 30 days after it is sent or given up                                                      | `fl_backend/app/api/outbox/services.py :: RETENTION`, `:: row_of`                                                                                                                        |
| Mail to the league; messages on WhatsApp, Instagram or Threads | As soon as its matter is closed                                                           | The hand of whoever reads it for the league; no setting deletes it                                                                                                                       |
| A place in the WhatsApp groups                                 | Until the person's seat ends or they withdraw                                             | The hand of an organiser; nothing in the code reaches WhatsApp                                                                                                                           |
| Published media                                                | Until the person withdraws or is erased                                                   | The hand of an organiser; nothing in the code publishes media                                                                                                                            |
| A vulnerability report at GitHub                               | No period                                                                                 | Nothing here deletes it; a published advisory only GitHub Support                                                                                                                        |
| A mailbox's document                                           | An hour after the last press                                                              | `fl_backend/app/shared/schemas/bounds.py :: MAILBOX_ANCHOR_RETENTION_SECONDS`, `fl_backend/app/core/constraints.py :: TTL_INDEXES`                                                       |
| The action log                                                 | 12 months a row                                                                           | `fl_backend/app/shared/schemas/bounds.py :: ACTION_LOG_ENTRY_RETENTION_SECONDS`                                                                                                          |
| The server's journal                                           | The journal's own age limit                                                               | `docker-compose.yml :: x-logging`, `scripts/ops/deploy.sh :: JOURNAL_SETTINGS`, [`ops/runbooks.md`](ops/runbooks.md#7-the-journals-age-limit)                                            |

- **An application not every seat confirmed** goes whether or not the Ansprechperson's mail arrived.
  Each person who confirmed a seat is owed the deletion notice in that same write.
- **An application undecided at its season's end** goes whatever was confirmed. Each person who
  confirmed a seat is owed the notice in the same write.
- **A declined application or registration**: the decline's mail says when it goes, for a
  registration to a confirmed pupil.
- **An accepted application** moves its three people to the season row at its acceptance and empties
  its own seats, keeping each seat's link and the day its person confirmed it, which a reopened link
  shows.
- **A season row's contact seats** go with their links. **Its unconfirmed seat** is emptied by the
  first hourly pass past its bound, whatever the season's status, its link and any reason typed from
  it with it.
- **Fixture answers and match reports** lose their reasons and remarks when the season row's contact
  seats are cleared.
- **An unconfirmed registration** goes the day after its stored deadline.
- **An admitted registration** takes every other pending registration of its address that season
  with it, in the admission's own transaction.
- **A pupil** goes by the hourly passes after the activation.
- **A registration link's entry** stays, since nothing deletes it. The link ends with its season,
  its team's Austritt, or when withdrawn or replaced.
- **A referee unconfirmed** is erased by the first hourly pass past its stored deadline's day. A
  referee's Widerspruch erases the entry in its own write, as a contact seat's empties the seat.
- **An address change**'s links each last 24 hours, and a lapsed change is ended within the hour. An
  ended change keeps its two addresses only until its sign-in account has moved to the new one, at
  the confirming press or by the next hourly pass. It then keeps no address.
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
  secret lapses.
- **Mail to the league** stays restorable for Google's own period after the deletion (section 7).
  The copy passed on to a member of the association's mailbox keeps that mailbox's own rule.
- **Messages on Instagram or Threads** stay at Meta, a controller of its own, as Meta keeps them
  after the league deletes them (section 7).
- **Messages on WhatsApp** stay as WhatsApp and a group's other members keep them after the league
  deletes its copy (section 7).
- **A vulnerability report at GitHub** stays as GitHub, its controller, keeps it (section 7). GitHub
  names one deletion, of a published advisory by contacting its Support
  (<https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/fix-reported-vulnerabilities/delete-repository-advisories>,
  read 2026-12-05).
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
- **Only a person who confirmed is told once an application is deleted.** A seat never confirmed may
  be a stranger's. A Widerspruch's mail names the deletion day to the Ansprechperson, who, where
  they confirmed, is told again when the deletion happens. An Absage names the deletion, and no
  notice follows it; an application that served ends with no mail.
- **No delivery state has a clock of its own**: each goes with what holds it, the Postausgang row
  its message was sent from or the link entry it went out for. No open or click tracking is
  subscribed ([`ops/runbooks.md`](ops/runbooks.md#10-the-mail-providers-dashboard)).
- **A registration's deadline is stored at the mint**, so a raised bound never moves a link already
  in somebody's inbox. Every link asking a person to confirm being named or registered is ruled to
  live 14 days, and every unconfirmed or declined item to go 14 days after, which the notice states;
  a Widerspruch erases a referee's entry at once. An address change moving an unconfirmed
  registration mails a fresh link to the new address. It stores a deadline 14 days on, which that
  mail states. A move mailing none keeps the stored deadline, so a registration nobody can confirm
  is kept no day longer for the move. A move mails none where the new mailbox holds its three links
  or the registration's link is over.
- **A sent mail's row goes once an address change replaces its address**, as an erasure deletes it.
  Two writes decide by such a row whether a mail is owed, and may owe the new address one mail
  again: the line-up reminder, to a club whose every reminded seat moved since, and the team's own
  invitation mail, pressed again on the same day.
- **A ban removes itself on the league's calendar rather than a count of days**, at the activation
  that passes its bound: somebody too young stays barred until too old. Its row goes with no
  message. The one sent at the ban goes to an address holding a sign-in account alone, and names its
  season, its reason, that the ban outlasts an erasure of the person's other data, where to ask for
  a copy or a deletion, and how to object. A lift mails nobody.
- **One deletion notice tells its person once a confirmed account or application is deleted**,
  whoever caused it, save a person's own deletion of their account, which the page that made it
  confirms. It never holds the deletion up.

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
- **Cloudflare.**
  - What reaches it: every request, in plaintext at the edge. Cloudflare keeps its own record of
    each request, rather than any setting here. Its request analytics reach back at least 31 days on
    every plan (<https://developers.cloudflare.com/analytics/graphql-api/limits/>, last modified
    2026-11-23, read 2026-12-05). Its privacy policy names no period after which it deletes such a
    record (section 11, <https://www.cloudflare.com/privacypolicy/>, effective 2025-11-04, read
    2026-12-05). Turnstile's signals on three forms, in analytics for 7 days: the window the
    Turnstile dashboard shows, rather than a period Cloudflare states.
  - Agreement: its standard addendum, every service included (read 2026-10-25); the owner holds a
    saved copy (2026-11-04). For Turnstile it is a processor for the check and a controller of the
    same signals for its own bot detection (read 2026-10-04).
  - Where: worldwide at the edge; the Data Privacy Framework, with standard clauses as its fallback.
- **MongoDB Atlas.**
  - What reaches it: the league's database and the `auth` database, and the cluster's daily
    snapshots, each holding what the cluster held on its day for about 8 days.
  - Agreement: its standard addendum, accepted with the account; the owner holds a saved copy
    (2026-11-04).
  - Where: Frankfurt am Main.
- **Resend (Plus Five Five, Inc.).**
  - What reaches it: every address the league mails and every message in full; a link or a code in
    one is a credential.
  - Agreement: its standard addendum, in force on sign-up. Its executed copy with the standard
    clauses is on file, the owner holding it.
  - Where: the United States for stored data; the Data Privacy Framework and standard clauses.
- **Google Cloud EMEA Limited, Dublin (Google Workspace for Nonprofits), the league's mailbox.**
  - What reaches it: every message to a league address, its attachments included. A member of the
    board reads the mailbox, which passes each message on to a member of the association. The board
    also keeps the association's own papers there, such as its minutes, and none of the site's data.
  - Agreement: Google's Cloud Data Processing Addendum, accepted in the Workspace admin console on
    2026-11-11. Google names this entity for a Workspace customer in Europe outside France, Italy
    and Poland (<https://cloud.google.com/terms/google-entity>, last modified 2026-11-24, read
    2026-12-05).
  - Where: no data region is chosen, which the Nonprofits edition does not offer. The data may be
    processed in any country where Google or its subprocessors keep facilities (the addendum's
    section 10.1, <https://cloud.google.com/terms/data-processing-addendum>, last modified
    2026-10-30, read 2026-11-12). Data reaches the United States on Google LLC's certification under
    the Data Privacy Framework, and any other third country on the processor-to-processor standard
    clauses of the addendum's Appendix 3, section 4.1
    (<https://cloud.google.com/terms/alternative-transfer-solution>, last modified 2026-09-29, read
    2026-11-12).
- **Private mailboxes.**
  - What reaches them: every access notice to a holder, and every notice of a consent a person ended
    (section 3), at the address the grant holds. Every message to a league address too, where the
    member of the association it is passed on to reads it in one.
  - Agreement: **none**, and no safeguard for a transfer outside an adequacy decision: a gap
    accepted and disclosed (2026-10-25).
  - Where: not committed; Proton (Switzerland) and Gmail on 2026-10-25.
- **WhatsApp (the consumer app).**
  - What reaches it: the numbers and messages of the people the league writes to there. The league
    deletes a message once its matter is closed
    ([`ops/runbooks.md`](ops/runbooks.md#5-when-somebody-asks-for-their-data-or-asks-us-to-change-it)),
    and what WhatsApp and a group's other members keep is beyond reach. A contact person who allows
    WhatsApp may also be added to the league's WhatsApp community, in a group for each Gruppe of the
    season and in others. Each group's other members see their name and number, and so are
    recipients of them too. A withdrawal of the WhatsApp consent also takes the person out of the
    groups, and so does the end of their seat. Nothing in the code reaches WhatsApp, so that is a
    step by hand, on the occasions
    [`ops/runbooks.md`](ops/runbooks.md#28-ending-the-leagues-whatsapp-contact-with-a-person) lists.
    An organiser learns of an own withdrawal or an own erasure by the holders' notice (section 3).
  - Agreement: **none**: a gap accepted, the consent's line naming the channel.
  - Where: Ireland, onward to the United States on the Framework (its policy effective 2026-12-02,
    read 2026-12-05).
- **Meta (the league's Instagram account and its Threads profile).**
  - What reaches it: a pupil's name and the photos, videos and interviews the league publishes
    there, each on its person's consent, and every message a person sends the league on Instagram or
    Threads, with the account it comes from. The league deletes a message there once its matter is
    closed
    ([`ops/runbooks.md`](ops/runbooks.md#5-when-somebody-asks-for-their-data-or-asks-us-to-change-it)),
    and the account and the profile when the league ends
    ([`ops/runbooks.md`](ops/runbooks.md#26-when-the-league-ends)).
  - Agreement: **none**; Meta is a controller of its own.
  - Where: not committed; Meta Platforms, Inc. is on the Framework list (read 2026-09-22).
- **GitHub (GitHub, Inc.), the repository's host.**
  - What reaches it: the repository, its public history with it (section 4); the two public image
    packages at ghcr.io, `ghcr.io/felzab/frankfurtleague-frontend` and
    `ghcr.io/felzab/frankfurtleague-backend`, each frontend build in them carrying the organisers'
    first names and the board's names; and each private vulnerability report sent through its form,
    with the reporter's GitHub account. Those who maintain the repository are notified of a report,
    and GitHub adds its reporter to the advisory it proposes
    (<https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately>,
    read 2026-12-05). The packages and then the repository are deleted when the league ends
    ([`ops/runbooks.md`](ops/runbooks.md#26-when-the-league-ends)). A fork of the public repository
    keeps its history past that deletion
    (<https://docs.github.com/en/repositories/creating-and-managing-repositories/deleting-a-repository>,
    read 2026-11-28).
  - Agreement: **none**; GitHub is a controller of its own. Its terms of service bind the
    repository's account together with its privacy statement, which names GitHub the data controller
    unless an organisation supplies the account under a data protection agreement
    (<https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement>,
    effective 2026-04-27, read 2026-11-28). GitHub's data protection agreement forms part of its
    Customer Agreement, a written and executed agreement of which none is on file
    (<https://github.com/customer-terms/github-data-protection-agreement>, version October 2025,
    read 2026-11-28).
  - Where: not committed; GitHub stores and processes personal data "in a variety of locations", and
    its privacy statement says it generally relies on the standard contractual clauses and also
    complies with the Data Privacy Framework (read 2026-12-05). GitHub, San Francisco, is active on
    the Framework list under the EU-U.S. Framework, the Swiss-U.S. Framework and the UK Extension,
    each for non-HR data (<https://www.dataprivacyframework.gov/list>, read 2026-11-28).

Beside the list:

- **Resend keeps every message, its events and its logs for 30 days, its backups up to 7 days
  longer**, on its Free, Pro and Scale plans alike (<https://resend.com/security/gdpr>), and this
  account is on one of them. No erasure of ours reaches those copies; Resend removes named messages
  earlier on a request carrying their ids, which the erasure does not send (same page).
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
  figures. A grant is granted and revoked as
  [`ops/runbooks.md`](ops/runbooks.md#3-granting-or-revoking-admin-access) says. Every administrator
  runs the whole league, and so needs all of its data. The mail that tells a new administrator of
  their access instructs them to use the data only for the league's tasks and on its instructions
  (Art. 29 and 32(4) DSGVO). A person reaches only the records under their own address.
- **The origin.** A remotely managed tunnel is the only route to the origin, so every request passes
  Cloudflare first ([`ops/spec.md`](ops/spec.md#18-the-edges-declared-state)).
- **Hashing.** A mailbox's document holds an unkeyed SHA-256 hash of the address rather than the
  address, which anyone can test against a guessed address, for its hour.
- **Minimisation.** No birthdate reaches a public read; a public row names no record id that links a
  withheld person's seasons; an access line holds a request's path and never its query.
- **Integrity and recovery.** Daily snapshots; the privacy lines naming what a restore undid
  ([`ops/runbooks.md`](ops/runbooks.md#13-after-a-restore-from-a-snapshot)); the breach procedure in
  [`ops/runbooks.md`](ops/runbooks.md#6-when-personal-data-has-been-exposed).
- **Copies of production's data.** Production's snapshot of 2026-11-11, every database of the
  cluster, was kept on the development machine to rehearse the migration, and its downloaded file,
  its folder and the rehearsal's containers and volumes were deleted on 2026-11-12, the checkout's
  empty `.local-db/` on 2026-11-13 and the local stack's database volume on 2026-11-16, though
  whether that volume ever held the snapshot is not established; there is no other development
  machine and no copy on any machine (the owner, 2026-11-16).

## 9. The deletion concept

Every store of section 6 but a registration link's entry and a vulnerability report, which nothing
here deletes, ends by one of four triggers, each with its mechanism:

- **A clock from a stored day**: the database deletes the row by a TTL index (the sign-in store's in
  [`ops/runbooks.md`](ops/runbooks.md#14-the-auth-databases-indexes)), an hourly pass judges it due,
  or journald drops a line of the server's journal past its age limit
  ([`ops/runbooks.md`](ops/runbooks.md#7-the-journals-age-limit)).
- **A condition on the league's calendar**: a season's `status`, judged by the hourly pass or at the
  activation, never a count of days, so a record lasts exactly as long as its purpose can.
- **A person's request**: the erasure of section 5, run at once.
- **The purpose standing**: a confirmed referee, a grant, a club's record, deleted by a decision and
  nothing else, and a message to the league by mail, or on WhatsApp, Instagram or Threads, deleted
  by hand once its matter is closed. A place in the WhatsApp groups is removed by hand once its seat
  ends or its person withdraws, and published media once its person withdraws or is erased.

Every hourly pass reports to the heartbeat monitor
([`ops/runbooks.md`](ops/runbooks.md#9-checking-that-the-hourly-passes-have-run)). One switch holds
every pass back while a restore or a change to a stored shape is under way
([`ops/runbooks.md`](ops/runbooks.md#what-the-hold-stops)). A claim that a period was honoured rests
on the monitor and on each job's line in the log. A deletion takes the record outright, never
nulling it, so no third state needs a clock. What a deletion cannot reach is section 5's list.
