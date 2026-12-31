from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any, get_args

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase

from app.api.account.services import club_named_with, ended_by_a_holder, tell_the_holders_of_the_withdrawal_in_session
from app.api.action_log.crud import reattribute_administrator_in_session
from app.api.address_change.crud import (
    build_erasure_address_change_pipeline,
    end_an_emptied_change_in_session,
    end_the_address_changes_in_session,
    others_naming,
)
from app.api.address_change.services import masked_address
from app.api.bewerbungen.services import person_of
from app.api.grants.crud import read_grants
from app.api.grants.erasure import erase_grants_in_session
from app.api.identity.schemas import FLErasure, FLSignIn, FLSubject, FLSubjectSchiedsrichter, FLSubjectSeat, FLSubjectSpieler
from app.api.identity.services import (
    EntryKind,
    awaits_confirmation,
    build_bewerbung_pipeline,
    build_booked_spiele_pipeline,
    build_erasure_due_page_pipeline,
    build_erasure_grant_pipeline,
    build_erasure_pupil_pipeline,
    build_erasure_registrierung_pipeline,
    build_erasure_schiedsrichter_pipeline,
    build_erasure_seat_pipeline,
    build_open_registrierungen_pipeline,
    build_pupil_pipeline,
    build_registrierung_pipeline,
    build_schiedsrichter_pipeline,
    build_seat_pipeline,
    erasure_due,
    find_no_owner_refusal,
    find_role_refusal,
    find_signatory_refusal,
    folds_to,
    grants_a_panel,
    is_live,
    is_own_schiedsrichter,
    is_own_spieler,
    not_exited,
    open_addresses,
    own_entries,
    own_seats,
    referenced_addresses,
    schiedsrichter_address,
    seat_saisons,
    seats_naming,
    unreferenced,
)
from app.api.kontakte.crud import erase_kontaktperson_in_session
from app.api.outbox.schemas import FLWithdrawalNoticeChoice
from app.api.outbox.services import ERASURE_SPARED_KINDS
from app.api.registrierungen.crud import erase_registrierungen_in_session
from app.api.registrierungen.services import build_own_registrierung_filter
from app.api.saisons.services import SAISON_AS
from app.api.schiedsrichter.crud import erase_schiedsrichter_in_session
from app.api.spiele.schemas import is_played
from app.api.spieler.crud import erase_person_in_session
from app.core.clock import german_day
from app.core.collections import Collection
from app.core.concurrency import concurrently
from app.core.crud import aggregate_many_from_db, delete_many_from_db, patch_many_in_db, refuse
from app.core.readonly import ReadCollection, ReadDatabase
from app.core.recording import ERASED_ACTOR_MARKER
from app.shared.einwilligung import is_confirmed, seat_is_confirmed
from app.shared.einwilligung_evidence import CHOICES, is_given
from app.shared.folding import name_of, sign_in_identifier
from app.shared.retention import oldest_kept_saison_id

Rows = list[Mapping[str, Any]]


def _reads(identifier: str, db: ReadDatabase) -> tuple[tuple[ReadCollection, Rows], ...]:
    """The three record reads a Funktion stands on, unbounded, since a capped list reads as a person holding fewer records."""

    return (
        (db[Collection.SAISON_TEAMS], build_seat_pipeline(identifier)),
        (db[Collection.SCHIEDSRICHTER], build_schiedsrichter_pipeline(identifier)),
        (db[Collection.SPIELER], build_pupil_pipeline(identifier)),
    )


def roles_from(identifier: str, seat_rows: Rows, schiedsrichter_rows: Rows, pupil_rows: Rows) -> FLSubject:
    """The subject the three reads give, each list the live part of the address's own records."""

    # Live rows alone, here and in the flag: a retired referee and a withdrawn team grant nothing, and
    # confirming one would open nothing.
    live_seat_rows = [row for row in seat_rows if not_exited(row)]
    live_schiedsrichter = [row for row in schiedsrichter_rows if is_live(row) and folds_to(schiedsrichter_address(row), identifier)]

    # Every live seat naming the address and not only its confirmed ones: the flag below reads an
    # unconfirmed seat's season too, so a seat whose season has no row stays loud whichever list counts it.
    saisons = seat_saisons(row for row, _ in seats_naming(live_seat_rows, identifier))

    # The confirmation and the season narrow here, through the predicates every reader shares, and never at a caller:
    # a caller-side check leaves the sign-in gate mailing, and a panel drawn for, a person nobody confirmed.
    return FLSubject(
        seats=[
            # `model_validate` rather than the constructor: the seat is a plain string here, and the
            # wire's closed set is what refuses one no endpoint publishes.
            FLSubjectSeat.model_validate(
                {
                    "saison_id": row["saison_id"],
                    "team_id": row["team_id"],
                    "seat": seat,
                    "team_name": row["name"],
                    "team_shorthand": row["shorthand"],
                    "saison_status": saisons[row["saison_id"]]["status"],
                    "saison_start_date": saisons[row["saison_id"]]["start_date"],
                    "saison_end_date": saisons[row["saison_id"]]["end_date"],
                }
            )
            for row in live_seat_rows
            if grants_a_panel(saisons[row["saison_id"]]["status"])
            for seat in own_seats(row, identifier)
        ],
        # One row at most, `uniq_spieler_email` holding one pupil per address, which the selection matches by equality.
        spieler=next((FLSubjectSpieler(spieler_id=row["_id"]) for row in pupil_rows if is_own_spieler(row)), None),
        schiedsrichter=[
            FLSubjectSchiedsrichter(schiedsrichter_id=row["_id"]) for row in live_schiedsrichter if is_own_schiedsrichter(row, identifier)
        ],
        # Over the records that could grant a panel alone: confirming a
        # seat on a `past` season opens nothing, so it neither raises the flag nor holds it down.
        unconfirmed=awaits_confirmation(
            [
                seat_is_confirmed(person_of(row.get("kontakte"), seat))
                for row, seat in seats_naming(live_seat_rows, identifier)
                if grants_a_panel(saisons[row["saison_id"]]["status"])
            ]
            + [is_confirmed(row.get("einwilligung")) for row in [*pupil_rows, *live_schiedsrichter]]
        ),
    )


async def find_subject(identifier: str, db: ReadDatabase) -> FLSubject:
    """Every confirmed, live record this folded identifier matches, and whether its granting records are all unconfirmed."""

    seat_rows, schiedsrichter_rows, pupil_rows = await concurrently(
        *(aggregate_many_from_db(collection=collection, pipeline=pipeline) for collection, pipeline in _reads(identifier, db))
    )

    return roles_from(identifier, seat_rows, schiedsrichter_rows, pupil_rows)


async def find_own_entries(identifier: str, db: ReadDatabase) -> tuple[FLSubject, frozenset[tuple[EntryKind, Any]]]:
    """The gate's five reads, judged twice: the subject's answer, and every own record of the address."""

    seat_rows, schiedsrichter_rows, pupil_rows, bewerbung_rows, registrierung_rows = await concurrently(
        *(aggregate_many_from_db(collection=collection, pipeline=pipeline) for collection, pipeline in _reads(identifier, db)),
        aggregate_many_from_db(collection=db[Collection.BEWERBUNGEN], pipeline=build_bewerbung_pipeline(identifier)),
        aggregate_many_from_db(collection=db[Collection.REGISTRIERUNGEN], pipeline=build_registrierung_pipeline(identifier)),
    )

    subject = roles_from(identifier, seat_rows, schiedsrichter_rows, pupil_rows)

    return subject, own_entries(
        identifier,
        seat_rows=seat_rows,
        schiedsrichter_rows=schiedsrichter_rows,
        pupil_rows=pupil_rows,
        bewerbung_rows=bewerbung_rows,
        registrierung_rows=registrierung_rows,
    )


async def find_sign_in(identifier: str, db: ReadDatabase) -> FLSignIn:
    """What the sign-in gate asks of the records: the subject's flag, and whether the address holds any record of its own."""

    subject, entries = await find_own_entries(identifier, db)

    return FLSignIn(unconfirmed=subject.unconfirmed, account=bool(entries))


async def roles_of(
    identifier: str,
    db: ReadDatabase,
    *,
    # A person endpoint judges this inside the session it reads or writes in, so a caller
    # forgetting it is a TypeError rather than a read outside its own write.
    session: AsyncClientSession,
) -> FLSubject:
    """What a person endpoint may authorise against: `find_subject`'s answer, read inside the caller's session."""

    # Folded whatever arrived: a header spelled otherwise than the store would otherwise authorise
    # nothing, every read matching the stored fold by equality.
    folded = sign_in_identifier(identifier)

    # One read at a time: a session runs one operation at a time, which PyMongo documents and never refuses.
    seat_rows, schiedsrichter_rows, pupil_rows = [
        await aggregate_many_from_db(collection=collection, pipeline=pipeline, session=session) for collection, pipeline in _reads(folded, db)
    ]

    return roles_from(folded, seat_rows, schiedsrichter_rows, pupil_rows)


async def refuse_without_a_seat(identifier: str, db: ReadDatabase, *, team_id: ObjectId, saison_id: str, session: AsyncClientSession) -> None:
    """`role_not_held` unless the person holds a seat on this team in this season, judged in the caller's session, as a seat may end."""

    subject = await roles_of(identifier, db, session=session)

    refuse(find_role_refusal(seats=subject.seats, team_id=team_id, saison_id=saison_id))


async def refuse_without_a_signatory_seat(
    identifier: str, db: ReadDatabase, *, team_id: ObjectId, saison_id: str, session: AsyncClientSession
) -> None:
    """`role_not_held` unless the person holds a seat binding this team in this season, judged in the caller's session."""

    subject = await roles_of(identifier, db, session=session)

    refuse(find_signatory_refusal(seats=subject.seats, team_id=team_id, saison_id=saison_id))


def _seat_entry(collection: Collection, row: Mapping[str, Any], seat: str) -> str:
    entry = f"{collection}/{row['_id']}/{seat}"
    person = person_of(row.get("kontakte"), seat)

    # A confirmed seat adds its `confirmed_at`, telling a replay whether the snapshot's row still seats this person.
    return f"{entry}/{person['einwilligung']['confirmed_at']}" if seat_is_confirmed(person) else entry


@dataclass(frozen=True, kw_only=True)
class Subject:
    """Every record one folded address holds, read before the erasure's first step writes, which a later read would miss."""

    identifier: str
    saison_teams: Rows
    bewerbungen: Rows
    schiedsrichter: Rows
    # One row at most, `uniq_spieler_email` holding one pupil per address, which the selection matches by equality.
    spieler: Mapping[str, Any] | None
    registrierungen: Rows
    # The live changes naming this address, its own and another address's whose new address it is.
    address_change: Rows
    grants: Rows

    def records(self) -> list[str]:
        """Each record this address alone holds as `collection/id`: what repeats its erasure after a restore."""

        pupil = self.spieler
        kinds: tuple[tuple[Collection, Rows], ...] = (
            (Collection.SCHIEDSRICHTER, self.schiedsrichter),
            (Collection.SPIELER, [] if pupil is None else [pupil]),
            (Collection.REGISTRIERUNGEN, self.registrierungen),
            (Collection.ADDRESS_CHANGES, [row for row in self.address_change if row["address"] == self.identifier]),
            (Collection.GRANTS, self.grants),
        )

        return [f"{collection}/{row['_id']}" for collection, rows in kinds for row in rows]

    def seats(self) -> list[str]:
        """Each seat the address sits in as `collection/id/seat`, so a restore's replay reads this person's address."""

        kinds: tuple[tuple[Collection, Rows], ...] = ((Collection.SAISON_TEAMS, self.saison_teams), (Collection.BEWERBUNGEN, self.bewerbungen))

        return [_seat_entry(collection, row, seat) for collection, rows in kinds for row, seat in seats_naming(rows, self.identifier)]

    def changes_naming_it(self) -> list[str]:
        """Each other address's change whose new address this is, as `collection/id/path`."""

        return [f"{Collection.ADDRESS_CHANGES}/{row['_id']}/email" for row in others_naming(self.address_change, self.identifier)]


async def resolve_subject(
    identifier: str,
    *,
    db: ReadDatabase,
    # The erasure's transaction, or the preview's snapshot, so the preview names the records of one moment.
    session: AsyncClientSession,
) -> Subject:
    """What `identifier` holds, through the unnarrowed selections: an unconfirmed seat, a retired row and a declined registration included."""

    # One read at a time: a session runs one operation at a time, and gathered reads would race unseen.
    async def read(collection: ReadCollection, pipeline: Sequence[Mapping[str, Any]]) -> Rows:
        return await aggregate_many_from_db(collection=collection, pipeline=pipeline, session=session)

    return Subject(
        identifier=identifier,
        saison_teams=await read(db[Collection.SAISON_TEAMS], build_erasure_seat_pipeline(identifier)),
        bewerbungen=await read(db[Collection.BEWERBUNGEN], build_erasure_seat_pipeline(identifier)),
        schiedsrichter=await read(db[Collection.SCHIEDSRICHTER], build_erasure_schiedsrichter_pipeline(identifier)),
        spieler=next(iter(await read(db[Collection.SPIELER], build_erasure_pupil_pipeline(identifier))), None),
        registrierungen=await read(db[Collection.REGISTRIERUNGEN], build_erasure_registrierung_pipeline(identifier)),
        address_change=await read(db[Collection.ADDRESS_CHANGES], build_erasure_address_change_pipeline(identifier)),
        grants=await read(db[Collection.GRANTS], build_erasure_grant_pipeline(identifier)),
    )


async def count_spiele_to_come(subject: Subject, *, db: ReadDatabase, now: datetime, session: AsyncClientSession) -> int:
    """How many fixtures lose their referee with the subject: the bookings the erasure takes off, a played one keeping its own."""

    if not subject.schiedsrichter:
        return 0
    booked = await aggregate_many_from_db(
        collection=db[Collection.SPIELE], pipeline=build_booked_spiele_pipeline(row["_id"] for row in subject.schiedsrichter), session=session
    )

    return sum(not is_played(date=spiel.get("date"), time=spiel.get("time"), now=now) for spiel in booked)


@dataclass(frozen=True, kw_only=True)
class EndedByHand:
    """What an erasure ends that a holder carries out by hand, and the record naming the person, the highest `ended_by_hand` ranks."""

    collection: Collection
    row: Mapping[str, Any]
    name: str
    phone: str | None
    withdrawn: list[FLWithdrawalNoticeChoice]


def _by_hand(block: Mapping[str, Any] | None) -> list[FLWithdrawalNoticeChoice]:
    return ended_by_a_holder(choice for choice in CHOICES if is_given(block, choice))


def ended_by_hand(subject: Subject) -> EndedByHand | None:
    """The consents a holder carries out by hand that any record the erasure takes grants; `None` where none does."""

    granting: list[tuple[Collection, Mapping[str, Any], str, str | None, list[FLWithdrawalNoticeChoice]]] = []
    for collection, rows in ((Collection.SAISON_TEAMS, subject.saison_teams), (Collection.BEWERBUNGEN, subject.bewerbungen)):
        for row, seat in seats_naming(rows, subject.identifier):
            person = person_of(row.get("kontakte"), seat) or {}
            withdrawn = _by_hand(person.get("einwilligung"))
            granting.append((collection, row, name_of(person), person.get("phone"), withdrawn))
    pupil = [] if subject.spieler is None else [subject.spieler]
    for collection, rows in (
        (Collection.SCHIEDSRICHTER, subject.schiedsrichter),
        (Collection.SPIELER, pupil),
        (Collection.REGISTRIERUNGEN, subject.registrierungen),
    ):
        for row in rows:
            withdrawn = _by_hand(row.get("einwilligung"))
            granting.append((collection, row, name_of(row), (row.get("kontakt") or {}).get("phone"), withdrawn))

    def shown(entry: tuple[Any, ...]) -> tuple[bool, bool, str]:
        collection, row, *_ = entry
        if collection == Collection.SAISON_TEAMS:
            return True, row[SAISON_AS][0]["status"] != "future", row["saison_id"]
        return False, collection != Collection.BEWERBUNGEN, ""

    # A season begun ahead of a planned one, the newest first, and an application last, since nothing was shown of either yet.
    held = sorted((entry for entry in granting if entry[4]), key=shown, reverse=True)
    if not held:
        return None
    ended = {choice for *_, withdrawn in held for choice in withdrawn}
    collection, row, name, *_ = held[0]
    phone = next((phone for *_, phone, withdrawn in held if "whatsapp" in withdrawn), None)

    return EndedByHand(
        collection=collection,
        row=row,
        name=name,
        phone=phone,
        withdrawn=[choice for choice in get_args(FLWithdrawalNoticeChoice.__value__) if choice in ended],
    )


def _mail_sites_naming(row: Mapping[str, Any], identifier: str) -> list[str]:
    """Where one `outbox` row names this folded address in full, compared as stored, since every write stores it folded."""

    held = {"to": row["to"], "data.address": (row.get("data") or {}).get("address") if row["kind"] == "grant" else None}

    return [path for path, value in held.items() if value == identifier]


async def erase_the_mails_in_session(*, db: AsyncDatabase, identifier: str, session: AsyncClientSession) -> list[str]:
    """Every mail to this folded address removed, owed or settled, and every grant notice about it, answering each full naming's path."""

    mask = masked_address(identifier)
    # No index serves the read, the collection holding a month of mail.
    rows = await aggregate_many_from_db(
        collection=db[Collection.OUTBOX],
        pipeline=[
            {"$match": {"kind": {"$nin": sorted(ERASURE_SPARED_KINDS)}}},
            {"$project": {"to": 1, "kind": 1, "data.address": 1, "data.new_address": 1}},
        ],
        session=session,
    )
    # A notice stores a change's new address masked, which the fold cannot find; another person's mask reading alike costs that notice.
    masked = {row["_id"] for row in rows if row["kind"] == "grant" and (row.get("data") or {}).get("new_address") == mask}
    named = {row["_id"]: sites for row in rows if (sites := _mail_sites_naming(row, identifier))}
    ids = [*named, *(masked - named.keys())]
    if ids:
        await delete_many_from_db(collection=db[Collection.OUTBOX], db_filter={"_id": {"$in": ids}}, session=session)

    # A row matched by its mask alone names nobody a replay could read off it, so it stands on no line.
    return [f"{db[Collection.OUTBOX].name}/{row_id}/{path}" for row_id, sites in named.items() for path in sites]


async def take_the_address_off_reports_in_session(*, db: AsyncDatabase, identifier: str, session: AsyncClientSession) -> list[str]:
    """Take this folded address off every open report holding it, the report standing, and answer each path it stood at."""

    rows = await aggregate_many_from_db(
        collection=db[Collection.PICTURES],
        # The date term is the open reports' index, without which the read walks every picture's bytes.
        pipeline=[
            {"$match": {"reports.received_at": {"$type": "date"}, "reports.email": identifier}},
            {"$project": {"place": {"$indexOfArray": ["$reports.email", identifier]}}},
        ],
        session=session,
    )
    if rows:
        await patch_many_in_db(
            collection=db[Collection.PICTURES],
            db_filter={"_id": {"$in": [row["_id"] for row in rows]}},
            update={"$set": {"reports.$[report].email": None}},
            array_filters=[{"report.email": identifier}],
            session=session,
        )

    # By its place, since the picture's other reports hold other people's addresses.
    return [f"{Collection.PICTURES}/{row['_id']}/reports.{row['place']}.email" for row in rows]


async def log_rows_naming(*, db: ReadDatabase, identifier: str, session: AsyncClientSession) -> list[str]:
    """The log fields `reattribute_administrator_in_session` takes this folded address off, as `collection/id/path`, read ahead of it."""

    rows = await aggregate_many_from_db(
        collection=db[Collection.ACTION_LOG],
        pipeline=[{"$match": {"$or": [{"by": identifier}, {"label": identifier}]}}, {"$project": {"by": 1, "label": 1}}],
        session=session,
    )

    return [f"{Collection.ACTION_LOG}/{row['_id']}/{field}" for row in rows for field in ("by", "label") if row[field] == identifier]


@dataclass(frozen=True)
class Erasure:
    """Where the person stood, by id, for the erasure's lines."""

    records: list[str]
    seats: list[str]
    # Every other field that named the address as `collection/id/path`, so an address holding no record of its own still
    # replays after a restore, and a row naming two people says which one this is.
    rows: list[str]


async def erase_the_pupil_in_session(
    identifier: str,
    *,
    # The address's pupil row as the erasure's selection read it, or none.
    pupil: Mapping[str, Any] | None,
    # Every registration of the address, a declined one included.
    registrierungen: Rows,
    db: AsyncDatabase,
    now: datetime,
    session: AsyncClientSession,
) -> FLErasure:
    """Erase what this folded address holds as a pupil, in the caller's transaction, answering the counts the sweep totals."""

    # A seat, a referee row, a grant, a mail or a log line at the same address is another purpose's, so nothing here reaches one.
    erased_registrierungen = await erase_registrierungen_in_session(db=db, registrierungen=registrierungen, session=session)

    spieler, saison_spieler = 0, 0
    if pupil is not None:
        erased = await erase_person_in_session(db=db, spieler_id=pupil["_id"], now=now, session=session)
        spieler, saison_spieler = erased.spieler, erased.saison_spieler

    # After the pupil's records went: the season's erasure leaves the address's other records, and their change, standing.
    await end_an_emptied_change_in_session(db=db, identifier=identifier, now=now, session=session)

    return FLErasure(spieler=spieler, saison_spieler=saison_spieler, registrierungen=erased_registrierungen)


async def erase_everything(
    subject: Subject,
    *,
    db: AsyncDatabase,
    now: datetime,
    # The caller's transaction, the one `subject` was resolved in, every step committing together or none.
    session: AsyncClientSession,
) -> Erasure:
    """Erase every record of the subject's folded address, in the caller's transaction, and owe the holders the word of it.

    Every step reaching a person's references runs before the step removing the person.
    """

    identifier = subject.identifier
    # Before the erasure, which takes the squad rows naming a pupil's club.
    ended = ended_by_hand(subject)
    seat = None if ended is None else await club_named_with(ended.collection, ended.row, db=db, session=session)

    await erase_kontaktperson_in_session(
        db=db, identifier=identifier, saison_team_rows=subject.saison_teams, bewerbung_rows=subject.bewerbungen, session=session
    )

    # A change belongs to the address, whatever it holds, and another address's to that one.
    await end_the_address_changes_in_session(db=db, identifier=identifier, rows=subject.address_change, now=now, session=session)

    for row in subject.schiedsrichter:
        await erase_schiedsrichter_in_session(db=db, schiedsrichter_id=row["_id"], now=now, session=session)

    await erase_the_pupil_in_session(
        identifier, pupil=subject.spieler, registrierungen=subject.registrierungen, db=db, now=now, session=session
    )

    # A grant is an address's whatever else it holds, which is why the pupil's share above never reaches it.
    await erase_grants_in_session(db=db, identifier=identifier, now=now, session=session)
    named = subject.changes_naming_it()
    named += await take_the_address_off_reports_in_session(db=db, identifier=identifier, session=session)

    # After the grants' step, which owes this erasure's notices to the administrators who remain: a mail to the address
    # is owed it whatever it holds.
    named += await erase_the_mails_in_session(db=db, identifier=identifier, session=session)

    # Last, for every erased address, a grantee stopped before it took effect included: a grant act's label holds that address.
    named += await log_rows_naming(db=db, identifier=identifier, session=session)
    await reattribute_administrator_in_session(db=db, identifier=identifier, value=ERASED_ACTOR_MARKER, session=session)

    if ended is not None:
        await tell_the_holders_of_the_withdrawal_in_session(
            db=db,
            about=f"{ended.collection}/{ended.row['_id']}",
            name=ended.name,
            seat=seat,
            phone=ended.phone,
            as_schiedsrichter=ended.collection == Collection.SCHIEDSRICHTER,
            withdrawn=ended.withdrawn,
            erased=True,
            now=now,
            session=session,
        )

    return Erasure(records=subject.records(), seats=subject.seats(), rows=named)


async def unreferenced_of(
    identifiers: Sequence[str],
    db: ReadDatabase,
) -> list[str]:
    """Which of these addresses no record references, each collection read once for the whole batch."""

    folded = sorted({sign_in_identifier(identifier) for identifier in identifiers})

    if not folded:
        return []

    # No ban read beside these: a ban keeps no account, a barred address's going once no record holds it.
    (seat_rows, bewerbung_rows, schiedsrichter_rows, pupil_rows, registrierung_rows, grant_rows) = await concurrently(
        # The sign-in gate's selections, asked for the batch: an address the gate admits is one the sweep keeps.
        aggregate_many_from_db(collection=db[Collection.SAISON_TEAMS], pipeline=build_seat_pipeline(*folded)),
        aggregate_many_from_db(collection=db[Collection.BEWERBUNGEN], pipeline=build_bewerbung_pipeline(*folded)),
        aggregate_many_from_db(collection=db[Collection.SCHIEDSRICHTER], pipeline=build_schiedsrichter_pipeline(*folded)),
        aggregate_many_from_db(collection=db[Collection.SPIELER], pipeline=build_pupil_pipeline(*folded)),
        aggregate_many_from_db(collection=db[Collection.REGISTRIERUNGEN], pipeline=build_registrierung_pipeline(*folded)),
        # Every row as stored, never `read_admin_tier_of`: a waiting grant's account stands too.
        read_grants(db=db),
    )

    # Before any address is judged: the whole batch answers nothing rather than all of it unreferenced, which the account
    # sweep would act on by deleting every account.
    refuse(find_no_owner_refusal(grant_rows))

    referenced = referenced_addresses(
        seat_rows=seat_rows,
        bewerbung_rows=bewerbung_rows,
        schiedsrichter_rows=schiedsrichter_rows,
        pupil_rows=pupil_rows,
        registrierung_rows=registrierung_rows,
        grant_rows=grant_rows,
    )

    return unreferenced(identifiers, referenced=referenced)


async def _pending_addresses(db: ReadDatabase) -> frozenset[str]:
    return open_addresses(
        await aggregate_many_from_db(collection=db[Collection.REGISTRIERUNGEN], pipeline=build_open_registrierungen_pipeline())
    )


async def erasure_due_page(
    *,
    today: str,
    size: int,
    db: ReadDatabase,
) -> list[Mapping[str, Any]]:
    """The first `size` due pupils with their id and address, read outside any transaction: each erasure judges its pupil again."""

    pipeline = build_erasure_due_page_pipeline(
        oldest_kept=oldest_kept_saison_id(today), pending_addresses=await _pending_addresses(db), size=size
    )

    return await aggregate_many_from_db(collection=db[Collection.SPIELER], pipeline=pipeline)


async def erase_if_still_due(
    spieler_id: Any,
    *,
    db: AsyncDatabase,
    now: datetime,
    # The judgement and the erasure commit together, so a squad row or a registration
    # landing between the population read and this transaction keeps the person.
    session: AsyncClientSession,
) -> FLErasure | None:
    """Erase one pupil's own data where the rule holds in this transaction, or answer `None` where it does not."""

    # The address is read off the row here and never handed in: an address change moves it between two reads.
    pupils = await aggregate_many_from_db(
        collection=db[Collection.SPIELER], pipeline=[{"$match": {"_id": spieler_id}}, {"$project": {"email": 1}}], session=session
    )
    email = pupils[0].get("email") if pupils else None
    if not isinstance(email, str):
        return None

    kader = await aggregate_many_from_db(
        collection=db[Collection.SAISON_SPIELER],
        pipeline=[{"$match": {"spieler_id": spieler_id}}, {"$project": {"saison_id": 1}}],
        session=session,
    )
    registrierungen = await aggregate_many_from_db(
        collection=db[Collection.REGISTRIERUNGEN],
        pipeline=[{"$match": build_own_registrierung_filter(email)}, {"$project": {"status": 1, "email": 1}}],
        session=session,
    )
    if not erasure_due(
        email=email,
        kader_saison_ids=[row["saison_id"] for row in kader],
        pending_addresses=open_addresses(registrierungen),
        oldest_kept=oldest_kept_saison_id(german_day(now)),
    ):
        return None

    # Of every status, where the judgement read the pending ones alone: a declined registration holds the pupil too.
    every_registrierung = await aggregate_many_from_db(
        collection=db[Collection.REGISTRIERUNGEN], pipeline=build_erasure_registrierung_pipeline(email), session=session
    )

    return await erase_the_pupil_in_session(email, pupil=pupils[0], registrierungen=every_registrierung, db=db, now=now, session=session)
