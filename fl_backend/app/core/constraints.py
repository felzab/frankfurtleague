from collections.abc import Sequence

from pymongo import ASCENDING, DESCENDING, IndexModel
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import OperationFailure

from app.core.collections import Collection
from app.core.crud import GERMAN_CASELESS_COLLATION, GERMAN_COLLATION
from app.shared.schemas.bounds import ACTION_LOG_ENTRY_RETENTION_SECONDS, ADDRESS_CHANGE_RETENTION_DAYS, MAILBOX_ANCHOR_RETENTION_SECONDS
from app.shared.schemas.literals import KONTAKT_SEATS

# A name never changes: the boot only adds, so a renamed index would stand in production beside the old one.
# An option a rule does not need is left out rather than passed as `None`: the server refuses a name held at other options.

# One document per key. Dropping one of these costs correctness: only the database sees two writes racing for a key.
UNIQUE_INDEXES: Sequence[tuple[Collection, IndexModel]] = (
    (Collection.SAISON_TEAMS, IndexModel(["saison_id", "team_id"], name="uniq_saison_id_team_id", unique=True)),
    (Collection.SAISON_SPIELER, IndexModel(["spieler_id", "saison_id"], name="uniq_spieler_id_saison_id", unique=True)),
    (Collection.SPIELE, IndexModel(["saison_id", "spiel_nr"], name="uniq_saison_id_spiel_nr", unique=True)),
    (Collection.TEAMS, IndexModel(["shorthand"], name="uniq_shorthand", unique=True)),
    # Retired clubs included, and case set aside, so a returning school finds its own club; every read judging a name
    # states this collation, or it walks none of these keys.
    (Collection.TEAMS, IndexModel(["name"], name="uniq_team_name_de", unique=True, collation=GERMAN_CASELESS_COLLATION)),
    # Retired rows included, and refused at the create, since nothing merges two venues of one name.
    (Collection.SPIELORTE, IndexModel(["name"], name="uniq_spielort_name", unique=True)),
    # The phase is a key, not a filter: positions restart at 1 in each phase.
    (
        Collection.SPIELTAGE,
        IndexModel(["saison_id", "saison_phase", "position"], name="uniq_saison_id_saison_phase_position", unique=True),
    ),
    # Also the read path of every ban lookup, so dropping it costs a collection scan per read as well as the rule.
    (Collection.BAN_LIST, IndexModel(["address"], name="uniq_ban_list_address", unique=True)),
    # `$type` rather than an equality on `None`, which a partial filter takes in no form and which matches a missing key.
    (
        Collection.INVITATIONS,
        IndexModel(
            ["saison_id", "team_id"], name="uniq_invitation_live", unique=True, partialFilterExpression={"revoked_at": {"$type": "null"}}
        ),
    ),
    # One live referee per address, so one person is one row, one link and one place in the booking picker; a retired
    # row holds no place, and its reactivation is refused where a live row took the address since.
    (
        Collection.SCHIEDSRICHTER,
        IndexModel(
            ["kontakt.email"], name="uniq_schiedsrichter_live_email", unique=True, partialFilterExpression={"inactive_since": {"$type": "null"}}
        ),
    ),
    (Collection.BEWERBUNGEN, IndexModel(["idempotency_key"], name="uniq_bewerbung_idempotency_key", unique=True)),
    (Collection.REGISTRIERUNGEN, IndexModel(["idempotency_key"], name="uniq_registrierung_idempotency_key", unique=True)),
    # Fires where two admissions for one new address race; an equality read carries the `$type` term, or it scans.
    (
        Collection.SPIELER,
        IndexModel(["email"], name="uniq_spieler_email", unique=True, partialFilterExpression={"email": {"$type": "string"}}),
    ),
    # Checked at each write rather than at the commit, so a rollover demotes the active season before it promotes the next.
    (Collection.SAISONS, IndexModel(["status"], name="uniq_saison_active", unique=True, partialFilterExpression={"status": "active"})),
    # Also the read path of every admin-tier request, and what refuses a hand-run `mongosh` file granting an address twice.
    (Collection.GRANTS, IndexModel(["address"], name="uniq_grant_address", unique=True)),
    # At most one owner. Checked at each write rather than at the commit, so a handover demotes before it promotes.
    (Collection.GRANTS, IndexModel(["admin_tier"], name="uniq_grant_owner", unique=True, partialFilterExpression={"admin_tier": "owner"})),
    # One open confirmation per party per Ansetzung, so a pass run twice mints once; the party id a row lacks indexes as
    # null.
    (
        Collection.SPIELBESTAETIGUNGEN,
        IndexModel(
            [
                "spiel_id",
                "party.kind",
                "party.team_id",
                "party.schiedsrichter_id",
                "ansetzung.date",
                "ansetzung.time",
                "ansetzung.spielort_id",
                "ansetzung.team1_id",
                "ansetzung.team2_id",
            ],
            name="uniq_spielbestaetigung_open",
            unique=True,
            partialFilterExpression={"answer": {"$type": "null"}, "closed": {"$type": "null"}},
        ),
    ),
    # One report per fixture: what makes two first writes of one fixture's report one document, the second insert
    # meeting this.
    (Collection.SPIELBERICHTE, IndexModel(["spiel_id"], name="uniq_spielbericht_spiel_id", unique=True)),
    # The club and never the side: a side re-fielded by a knockout correction keeps no other club's line-up.
    (Collection.AUFSTELLUNGEN, IndexModel(["spiel_id", "team_id"], name="uniq_aufstellung_spiel_id_team_id", unique=True)),
    # Two racing starts on one address meet here as a write conflict; a keyed read carries the `$type` term too, or the
    # planner scans.
    (
        Collection.ADDRESS_CHANGES,
        IndexModel(
            ["address"],
            name="uniq_address_change_address",
            unique=True,
            partialFilterExpression={"ended": {"$type": "null"}, "address": {"$type": "string"}},
        ),
    ),
    # Also the read path by which an enqueue finds a replay's row.
    (Collection.OUTBOX, IndexModel(["key"], name="uniq_outbox_key", unique=True)),
    # One photo a pupil and one logo a club; a match picture, the one kind holding a season, stands outside the filter.
    (
        Collection.PICTURES,
        IndexModel(["owner_id"], name="uniq_picture_owner_id", unique=True, partialFilterExpression={"saison_id": {"$type": "null"}}),
    ),
)


# Each query repeated on a collection growing with the league, under the collation its reads use, since a read under
# another walks none of the string keys; a partial filter is stated whole by its reads, or the planner may skip it.
SUPPORT_INDEXES: Sequence[tuple[Collection, IndexModel]] = (
    # A season's applications in one status, oldest first; the season's whole list sorts in memory, work bounded by one
    # season rather than by the archive an anonymous form can grow.
    (
        Collection.BEWERBUNGEN,
        IndexModel(
            [("saison_id", ASCENDING), ("status", ASCENDING), ("submitted_at", DESCENDING), ("_id", DESCENDING)],
            name="bewerbungen_saison_id_status_queue",
        ),
    ),
    # A registration's link, on rows strangers grow; multikey, a row keeping every link it was mailed.
    (Collection.REGISTRIERUNGEN, IndexModel([("confirmation.token_hashes", ASCENDING)], name="registrierungen_confirmation_token_hashes")),
    # A contact seat's link, one per clause of its lookup's `$or` over applications and season rows alike.
    *(
        (collection, IndexModel([(f"confirmations.{seat}.token_hashes", ASCENDING)], name=f"{collection}_confirmations_{seat}_token_hashes"))
        for collection in (Collection.BEWERBUNGEN, Collection.SAISON_TEAMS)
        for seat in KONTAKT_SEATS
    ),
    # A club's registration link, which anybody holding it opens.
    (Collection.INVITATIONS, IndexModel([("token", ASCENDING)], name="invitations_token")),
    # A referee's confirmation link, and the hourly pass's read of the unconfirmed entries past their deadline, which
    # leads with the confirmation: every confirmed referee's first deadline lies behind it.
    (Collection.SCHIEDSRICHTER, IndexModel([("confirmation.token_hashes", ASCENDING)], name="schiedsrichter_confirmation_token_hashes")),
    (
        Collection.SCHIEDSRICHTER,
        IndexModel(
            [("einwilligung.confirmed_at", ASCENDING), ("confirmation.deadline", ASCENDING)],
            name="schiedsrichter_einwilligung_confirmed_at_confirmation_deadline",
        ),
    ),
    # One team's registrations of a season, newest first; `status` follows the sort keys, which an index serves a sort by
    # only where every key before them is matched by equality.
    (
        Collection.REGISTRIERUNGEN,
        IndexModel(
            [("saison_id", ASCENDING), ("team_id", ASCENDING), ("submitted_at", DESCENDING), ("_id", DESCENDING), ("status", ASCENDING)],
            name="registrierungen_saison_id_team_id_queue",
        ),
    ),
    # The confirmed rows alone, which the index above reaches only through every unconfirmed row a stranger's press writes.
    (
        Collection.REGISTRIERUNGEN,
        IndexModel(
            [("saison_id", ASCENDING), ("team_id", ASCENDING), ("submitted_at", DESCENDING), ("_id", DESCENDING)],
            name="registrierungen_saison_id_team_id_confirmed_queue",
            partialFilterExpression={"status": "submitted", "einwilligung.confirmed_at": {"$type": "string"}},
        ),
    ),
    (
        Collection.SPIELBESTAETIGUNGEN,
        IndexModel([("saison_id", ASCENDING), ("spiel_id", ASCENDING)], name="spielbestaetigungen_saison_id_spiel_id"),
    ),
    # A referee's rows at their erasure, which states no season or fixture the index above could narrow by.
    (
        Collection.SPIELBESTAETIGUNGEN,
        IndexModel(
            [("party.schiedsrichter_id", ASCENDING), ("saison_id", ASCENDING)], name="spielbestaetigungen_party_schiedsrichter_id_saison_id"
        ),
    ),
    # A referee's own fixtures, read with no fixture a season-leading index could narrow by; the season second, for one
    # season's list.
    (
        Collection.SPIELE,
        IndexModel(
            [("schiedsrichter.schiedsrichter_id", ASCENDING), ("saison_id", ASCENDING)],
            name="spiele_schiedsrichter_schiedsrichter_id_saison_id",
        ),
    ),
    # A venue's fixtures still to come, which its editor lists in this order and its retirement refusal names, neither by season.
    (
        Collection.SPIELE,
        IndexModel(
            [("spielort.spielort_id", ASCENDING), ("saison_id", ASCENDING), ("spiel_nr", ASCENDING)],
            name="spiele_spielort_spielort_id_saison_id_spiel_nr",
        ),
    ),
    # The double-booking check, which states no season, as a booking crosses competitions: its days are the narrow term.
    (Collection.SPIELE, IndexModel([("date", ASCENDING)], name="spiele_date")),
    (Collection.SPIELBERICHTE, IndexModel([("saison_id", ASCENDING)], name="spielberichte_saison_id")),
    # A leaving pupil's reports, kept with no retention bound: one per clause of the erasure's `$or`, which uses indexes
    # only when every clause has one.
    *(
        (
            Collection.SPIELBERICHTE,
            IndexModel([(f"bericht.{entries}.spieler_id", ASCENDING)], name=f"spielberichte_bericht_{entries}_spieler_id"),
        )
        for entries in ("scorers", "cards")
    ),
    # A leaving pupil's line-ups, kept with no retention bound as the reports are.
    (Collection.AUFSTELLUNGEN, IndexModel([("spieler.spieler_id", ASCENDING)], name="aufstellungen_spieler_spieler_id")),
    (Collection.AUFSTELLUNGEN, IndexModel([("saison_id", ASCENDING), ("team_id", ASCENDING)], name="aufstellungen_saison_id_team_id")),
    # Under the collation every read of one club's squad states, since the squad's names sort by it.
    (
        Collection.SAISON_SPIELER,
        IndexModel([("saison_id", ASCENDING), ("team_id", ASCENDING)], name="saison_spieler_saison_id_team_id_de", collation=GERMAN_COLLATION),
    ),
    # A club's season rows, which the club pipeline's `$lookup` joins under the German collation on every public page.
    (
        Collection.SAISON_TEAMS,
        IndexModel([("team_id", ASCENDING), ("saison_id", ASCENDING)], name="saison_teams_team_id_saison_id_de", collation=GERMAN_COLLATION),
    ),
    (
        Collection.SAISON_TEAMS,
        IndexModel([("saison_id", ASCENDING), ("name", ASCENDING)], name="saison_teams_saison_id_name_de", collation=GERMAN_COLLATION),
    ),
    # A person's seats, read on every signed-in page: one per clause of each `$or`, which uses indexes only when every
    # clause has one.
    *(
        (Collection.SAISON_TEAMS, IndexModel([(f"kontakte.{seat}.email", ASCENDING)], name=f"saison_teams_kontakte_{seat}_email"))
        for seat in KONTAKT_SEATS
    ),
    *(
        (Collection.BEWERBUNGEN, IndexModel([(f"kontakte.{seat}.email", ASCENDING)], name=f"bewerbungen_kontakte_{seat}_email"))
        for seat in KONTAKT_SEATS
    ),
    # Every row at an address, the retired ones the unique index leaves out included, as a person's own reads reach them.
    (Collection.SCHIEDSRICHTER, IndexModel([("kontakt.email", ASCENDING)], name="schiedsrichter_kontakt_email")),
    # Name order under the German collation, which the unique name key lacks: each read takes most of its collection.
    (Collection.TEAMS, IndexModel([("name", ASCENDING)], name="teams_name_de", collation=GERMAN_COLLATION)),
    # Compound, so the sign-in's `status` term is read off the index.
    (Collection.REGISTRIERUNGEN, IndexModel([("email", ASCENDING), ("status", ASCENDING)], name="registrierungen_email_status")),
    # Every pending registration's address, which the hourly erasure pass keeps a pupil for.
    (Collection.REGISTRIERUNGEN, IndexModel([("status", ASCENDING)], name="registrierungen_status")),
    # Who acted, the log page's filter options.
    (Collection.ACTION_LOG, IndexModel([("by", ASCENDING)], name="action_log_by")),
    # The changes naming an address as their new one.
    (Collection.ADDRESS_CHANGES, IndexModel([("email", ASCENDING)], name="address_change_email")),
    # The drain's claim of the open rows, oldest first: equality on `state` and the claim's own sort after it; the lease
    # and the deadline are read off the open rows alone.
    (Collection.OUTBOX, IndexModel([("state", ASCENDING), ("recorded_at", ASCENDING), ("_id", ASCENDING)], name="outbox_open")),
    # The newest mail about one record and seat, which says whether its holder's mail arrives.
    (
        Collection.OUTBOX,
        IndexModel(
            [
                ("reference.collection", ASCENDING),
                ("reference.id", ASCENDING),
                ("reference.seat", ASCENDING),
                ("recorded_at", DESCENDING),
                ("_id", DESCENDING),
            ],
            name="outbox_reference",
        ),
    ),
    # One record's pictures, which a join by the owner alone asks for, stating no season the unique index could serve; with
    # the id it asks for, so the index answers it and no picture's bytes are read.
    (Collection.PICTURES, IndexModel([("owner_id", ASCENDING), ("_id", ASCENDING)], name="pictures_owner_id_id")),
    # A season's match pictures, which the hourly strip asks every past season for.
    (Collection.PICTURES, IndexModel([("saison_id", ASCENDING)], name="pictures_saison_id")),
    # The reported pictures, longest waiting first, so their list reads no other picture's bytes.
    (
        Collection.PICTURES,
        IndexModel(
            [("reports.received_at", ASCENDING)],
            name="pictures_reports_received_at",
            partialFilterExpression={"reports.received_at": {"$type": "date"}},
        ),
    ),
)


# Each keyed on one date field: a compound TTL index or a non-date value expires no row, and nothing reports it.
TTL_INDEXES: Sequence[tuple[Collection, IndexModel]] = (
    (
        Collection.ACTION_LOG,
        IndexModel([("at", ASCENDING)], name="action_log_retention", expireAfterSeconds=ACTION_LOG_ENTRY_RETENTION_SECONDS),
    ),
    # A live change holds no date at `ended.at`, so it never expires: the hourly pass ends it.
    (
        Collection.ADDRESS_CHANGES,
        IndexModel([("ended.at", ASCENDING)], name="address_change_ended_at", expireAfterSeconds=ADDRESS_CHANGE_RETENTION_DAYS * 86400),
    ),
    # Zero: `erase_at` is the delete date itself.
    (Collection.OUTBOX, IndexModel([("erase_at", ASCENDING)], name="outbox_erase_at", expireAfterSeconds=0)),
    (
        Collection.MAILBOX_ANCHORS,
        IndexModel([("anchored_at", ASCENDING)], name="mailbox_anchors_anchored_at", expireAfterSeconds=MAILBOX_ANCHOR_RETENTION_SECONDS),
    ),
)


async def apply_constraints(db: AsyncDatabase) -> int:
    """Build every declared index on `db` and return how many are declared."""

    declared = (*UNIQUE_INDEXES, *SUPPORT_INDEXES, *TTL_INDEXES)
    # One command per index rather than one per collection: a command building several fails as one, and the server's
    # message would then be all that says which index broke.
    for collection, index in declared:
        try:
            await db[collection].create_indexes([index])
        except OperationFailure as failure:
            # The server's code and never its message, which for a duplicate quotes the duplicated value. `from None`,
            # since the traceback uvicorn logs for a failed start would otherwise print that message as the cause.
            raise RuntimeError(f"Could not build index '{collection}.{index.document['name']}': server code {failure.code}") from None

    return len(declared)
