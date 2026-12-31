"""One module for every kind of own record, deciding from what the routers pass."""

from collections.abc import Awaitable, Callable, Collection, Iterable, Mapping, Sequence
from collections.abc import Set as AbstractSet
from dataclasses import dataclass
from datetime import datetime
from functools import partial
from http import HTTPStatus
from typing import Any, Final, Literal, Protocol

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection
from pymongo.asynchronous.database import AsyncDatabase

from app.api.bewerbungen.services import build_own_bewerbung_filter, pull_schule_name, seat_counts_of
from app.api.grants.crud import read_grants
from app.api.grants.services import in_effect
from app.api.identity.schemas import FLEinwilligungWithdrawalReport, FLSubjectSeat
from app.api.identity.services import holds_a_seat, is_own_registrierung, own_seats
from app.api.kontakte.services import rows_seating
from app.api.outbox.schemas import FLWithdrawalNoticeChoice, FLWithdrawalNoticeData, FLWithdrawalNoticeSeat
from app.api.outbox.services import OwedMail, enqueue_mails
from app.api.photos.crud import remove_picture_in_session
from app.api.registrierungen.services import build_erasure_registrierung_filter, build_own_registrierung_filter
from app.api.saisons.services import SAISON_AS, SAISON_LOOKUP
from app.api.schiedsrichter.services import EINWILLIGUNG_FIELD, SELF_SCHIEDSRICHTER_ORDER, build_self_schiedsrichter_filter
from app.api.spieler.services import SELF_PUPIL_ORDER, build_self_pupil_filter
from app.core.clock import german_day, utc_stamp
from app.core.codes import Code
from app.core.collections import Collection as DbCollection
from app.core.crud import aggregate_many_from_db, patch_past_the_version_in_db
from app.core.exceptions import APIError
from app.core.journal import Journal
from app.core.readonly import ReadDatabase
from app.core.recording import record_act
from app.core.transactions import transact
from app.shared.einwilligung_evidence import (
    CHOICES,
    FLEinwilligungChoice,
    compose_choices,
    compose_mail_withdrawal,
    is_given,
)
from app.shared.folding import name_of
from app.shared.schemas.einwilligung import (
    FLSchiedsrichterEinwilligungPayload,
    FLSeatChoices,
    FLSeatEinwilligungPayload,
    FLSpielerEinwilligungPayload,
    chosen_in,
)
from app.shared.schemas.literals import KONTAKT_SEATS


def _moves(block: Mapping[str, Any], chosen: Mapping[FLEinwilligungChoice, bool]) -> dict[FLEinwilligungChoice, bool]:
    return {choice: value for choice, value in chosen.items() if value != is_given(block, choice)}


def gives_anything(*, blocks: Iterable[Mapping[str, Any]], chosen: Mapping[FLEinwilligungChoice, bool]) -> bool:
    """Whether a press grants a choice any stored block withholds."""

    # Only a grant asks its record's grant predicate: a withdrawal is admitted on every confirmed one (Art. 7(3) DSGVO).
    return any(value for block in blocks for value in _moves(block, chosen).values())


def compose_press(
    *, blocks: Mapping[str, Mapping[str, Any]], chosen: Mapping[FLEinwilligungChoice, bool], at: str, text_version: str
) -> dict[str, dict[str, Any]] | None:
    """The update moving a person's blocks, keyed by path, by the choices that change on each; `None` where none does."""

    # Never `confirmed_at`: each press's label is its evidence's.
    set_fields: dict[str, Any] = {}
    for path, saved in blocks.items():
        set_fields.update(compose_choices(path=path, saved=saved, chosen=_moves(saved, chosen), at=at, text_version=text_version))

    return {"$set": set_fields} if set_fields else None


def withdrawal_line(*, blocks: Iterable[Mapping[str, Any]], chosen: Mapping[FLEinwilligungChoice, bool]) -> tuple[FLEinwilligungChoice, ...]:
    """The choices a press moved off a grant on any of `blocks`, for its journal line; empty where it withdrew none."""

    # A grant is never journalled: a restore taking one back leaves the person less exposed, never more.
    held = list(blocks)

    return tuple(choice for choice, value in chosen.items() if not value and any(is_given(block, choice) for block in held))


def ended_by_a_holder(ended: Iterable[FLEinwilligungChoice]) -> list[FLWithdrawalNoticeChoice]:
    """The ended choices a holder carries out by hand: every one but the name on the website, which the next read withholds."""

    return [choice for choice in ended if choice != "website_name"]


async def club_named_with(
    kind: DbCollection, row: Mapping[str, Any], *, db: ReadDatabase, session: AsyncClientSession
) -> FLWithdrawalNoticeSeat | None:
    """The club and the season a person's record leads to, the newest season begun ahead of a planned one; `None` where it leads to none."""

    if kind == DbCollection.BEWERBUNGEN:
        schule = await pull_schule_name(bewerbung_raw=row, db=db, session=session)
        return FLWithdrawalNoticeSeat(team=schule, saison_id=row["saison_id"])

    if kind == DbCollection.SPIELER:
        # A row ausgetragen too: the squad was shown with the name on it.
        pipeline = [{"$match": {"spieler_id": row["_id"]}}, {"$project": {"_id": 0, "saison_id": 1, "team_id": 1}}]
        held = await aggregate_many_from_db(collection=db[DbCollection.SAISON_SPIELER], pipeline=pipeline, session=session)
    else:
        # A referee's row names a club and no season, so it leads to each season of the club.
        held = [{field: row[field] for field in ("saison_id", "team_id") if field in row}]
    # Never asked of no row: the server refuses an empty `$or`.
    if not held:
        return None
    clubs = await aggregate_many_from_db(
        collection=db[DbCollection.SAISON_TEAMS],
        pipeline=[{"$match": {"$or": held}}, {"$project": {"saison_id": 1, "name": 1}}, SAISON_LOOKUP],
        session=session,
    )
    newest = max(clubs, key=lambda club: (club[SAISON_AS][0]["status"] != "future", club["saison_id"]), default=None)

    return None if newest is None else FLWithdrawalNoticeSeat(team=newest["name"], saison_id=newest["saison_id"])


async def tell_the_holders_of_the_withdrawal_in_session(
    *,
    db: AsyncDatabase,
    # The record the person is named from, as `collection/id`, which keys the notice and never names an address.
    about: str,
    name: str,
    seat: FLWithdrawalNoticeSeat | None,
    withdrawn: Sequence[FLWithdrawalNoticeChoice],
    erased: bool,
    now: datetime,
    session: AsyncClientSession,
    # A seat's or a referee's, the two kinds of record WhatsApp is granted on.
    phone: str | None = None,
    as_schiedsrichter: bool = False,
    # The address whose other entries may still allow WhatsApp; none where the act reached every entry.
    identifier: str | None = None,
) -> None:
    """Owe every holder in effect, in the act's transaction, the word of what it ended that a holder carries out, if anything."""

    if not withdrawn:
        return
    grants = await read_grants(db=db, session=session)
    holders = {str(row["address"]): str(row["_id"]) for row in grants if in_effect(row, now)}
    data = FLWithdrawalNoticeData(
        kind="withdrawal_notice",
        name=name,
        as_schiedsrichter=as_schiedsrichter,
        seat=seat,
        phone=phone if "whatsapp" in withdrawn else None,
        withdrawn=list(withdrawn),
        whatsapp_elsewhere=identifier is not None and "whatsapp" in withdrawn and await _allows_whatsapp(identifier, db=db, session=session),
        erased=erased,
        withdrawn_on=german_day(now),
    )
    await enqueue_mails(
        db=db,
        session=session,
        mails=[
            # Each holder keyed by its grant, and the act by its own instant, which a retried transaction keeps.
            OwedMail(key=f"withdrawal/{about}/{now.isoformat()}/{grant_id}", to=address, data=data)
            for address, grant_id in sorted(holders.items())
        ],
        now=now,
    )


async def end_the_photo_in_session(
    *, ended: Iterable[FLEinwilligungChoice], db: AsyncDatabase, spieler_id: ObjectId, session: AsyncClientSession
) -> None:
    """Delete the pupil's own photo once an act ended either website choice, since the photo stands on both."""

    if not set(ended) & {"website_name", "website_media"}:
        return
    await remove_picture_in_session(db=db, db_filter={"owner_id": spieler_id}, session=session)


def role_not_held() -> APIError:
    """`role_not_held` on a person's own record: the address holds no record this operation may read or change."""

    # One answer for another person's id, an unconfirmed record and none at all, so the refusal tells nobody which ids exist.
    return APIError(HTTPStatus.FORBIDDEN, Code.ROLE_NOT_HELD)


# Whether the record the press found may take a grant, asked only of a press granting something: the
# read behind it is the Funktion lookup, and a withdrawal needs none.
MayGive = Callable[[], Awaitable[bool]]


async def may_always_give(_session: AsyncClientSession) -> bool:
    """`press_own_einwilligung`'s `may_give` of a record no state of which refuses a grant: a pupil's, live wherever confirmed."""

    return True


async def judge_press(
    *,
    blocks: Collection[Mapping[str, Any]],
    shown: Iterable[FLEinwilligungChoice],
    chosen: Mapping[FLEinwilligungChoice, bool],
    may_give: MayGive | None,
) -> None:
    """Refuse a press from a page showing other consents than are stored, or granting where the record may not take a grant.

    `may_give` is `None` where it takes none.
    """

    if set(shown) != {choice for choice in CHOICES if any(is_given(block, choice) for block in blocks)}:
        raise APIError(HTTPStatus.CONFLICT, Code.CHOICES_STALE)

    if gives_anything(blocks=blocks, chosen=chosen) and (may_give is None or not await may_give()):
        raise APIError(HTTPStatus.FORBIDDEN, Code.GIVING_NOT_ALLOWED)


# A seat's projection: the address `own_seats` judges it by, the block a withdrawal moves, and who the holders' notice names.
_SEAT_FIELDS: Final = {
    f"kontakte.{seat}.{field}": 1 for seat in KONTAKT_SEATS for field in ("email", "einwilligung", "first_name", "last_name", "phone")
}


class OwnWrite(Protocol):
    """A kind's write of a press's move onto its found record; which count it moves is the kind's (`app/core/crud.py :: VERSION_FIELD`)."""

    def __call__(
        self, *, collection: AsyncCollection, db_filter: Mapping[str, Any], update: Mapping[str, Any], session: AsyncClientSession
    ) -> Awaitable[object]: ...


async def press_own_einwilligung(
    *,
    einwilligung_data: FLSpielerEinwilligungPayload | FLSchiedsrichterEinwilligungPayload,
    kind: DbCollection,
    own_entry: Mapping[str, Any],
    projection: Mapping[str, Any],
    owns: Callable[[Mapping[str, Any]], bool],
    identifier: str,
    may_give: Callable[[AsyncClientSession], Awaitable[bool]] | None,
    write: OwnWrite,
    db: AsyncDatabase,
    now: datetime,
) -> None:
    """One press on a person's own consent record of `kind`, refused unless it `owns` it; `may_give` is `None` where the kind takes no grant."""

    chosen = chosen_in(einwilligung_data)
    # One instant for every attempt.
    at = utc_stamp(now)
    journal = Journal()

    @journal.attempted
    async def write_the_press(session: AsyncClientSession) -> None:
        # With the name, and the club, the season and the telephone number where the record holds them, for the holders' notice.
        named = dict.fromkeys(("first_name", "last_name", "saison_id", "team_id", "kontakt.phone"), 1)
        row = await db[kind].find_one(own_entry, projection={**projection, **named}, session=session)
        if row is None or not owns(row):
            raise role_not_held()
        saved = row["einwilligung"]

        await judge_press(
            blocks=[saved],
            shown=einwilligung_data.shown,
            chosen=chosen,
            may_give=None if may_give is None else partial(may_give, session),
        )

        update = compose_press(blocks={"einwilligung": saved}, chosen=chosen, at=at, text_version=einwilligung_data.text_version)
        if update is not None:
            await write(collection=db[kind], db_filter={"_id": row["_id"]}, update=update, session=session)
        if moved := withdrawal_line(blocks=[saved], chosen=chosen):
            journal.note("withdrawal", [f"{kind}/{row['_id']}"], choices=list(moved))
            if kind == DbCollection.SPIELER:
                await end_the_photo_in_session(ended=moved, db=db, spieler_id=row["_id"], session=session)
            await tell_the_holders_of_the_withdrawal_in_session(
                db=db,
                about=f"{kind}/{row['_id']}",
                name=name_of(row),
                seat=await club_named_with(kind, row, db=db, session=session),
                phone=(row.get("kontakt") or {}).get("phone"),
                as_schiedsrichter=kind == DbCollection.SCHIEDSRICHTER,
                identifier=identifier,
                withdrawn=ended_by_a_holder(moved),
                erased=False,
                now=now,
                session=session,
            )

    async with journal:
        await transact(db, write_the_press)


async def press_own_seats(
    *,
    einwilligung_data: FLSeatEinwilligungPayload,
    kind: DbCollection,
    own_entry: Mapping[str, Any],
    identifier: str,
    may_give: Callable[[AsyncClientSession], Awaitable[bool]] | None,
    db: AsyncDatabase,
    now: datetime,
) -> None:
    """`press_own_einwilligung` on every seat the person holds on one season row or application, each keeping a choice left null."""

    chosen = chosen_in(einwilligung_data)
    # One instant for every attempt, so a retried transaction stamps the press as its first attempt did.
    at = utc_stamp(now)
    journal = Journal()

    @journal.attempted
    async def write_the_press(session: AsyncClientSession) -> None:
        # With what names the club and the season, for the holders' notice.
        row = await db[kind].find_one(
            own_entry,
            projection={"saison_id": 1, "team_id": 1, "schule.team_name": 1, **_SEAT_FIELDS},
            session=session,
        )
        if row is None or not (held := _held_on_the_seats(row, identifier)).seats:
            raise role_not_held()

        await judge_press(
            blocks=held.blocks.values(),
            shown=einwilligung_data.shown,
            chosen=chosen,
            may_give=None if may_give is None else partial(may_give, session),
        )

        update = compose_press(blocks=held.blocks, chosen=chosen, at=at, text_version=einwilligung_data.text_version)
        if update is not None:
            # Past the count: the team editor saves no consent and keeps each kept seat's record as its own read in session
            # finds it, and an application's decision read before this press still lands.
            await patch_past_the_version_in_db(collection=db[kind], db_filter={"_id": row["_id"]}, update=update, session=session)
        if ended := withdrawal_line(blocks=held.blocks.values(), chosen=chosen):
            journal.note("withdrawal", [f"{kind}/{row['_id']}"], choices=list(ended), seats=held.seats)
            await tell_the_holders_of_the_withdrawal_in_session(
                db=db,
                about=f"{kind}/{row['_id']}",
                name=held.name,
                seat=await club_named_with(kind, row, db=db, session=session),
                phone=held.phone,
                identifier=identifier,
                withdrawn=ended_by_a_holder(ended),
                erased=False,
                now=now,
                session=session,
            )

    async with journal:
        await transact(db, write_the_press)


@dataclass(frozen=True, kw_only=True)
class Held:
    """The consent blocks one record holds of a person, keyed by path, who the holders' notice names, and on a seat's record their seats."""

    blocks: Mapping[str, Mapping[str, Any]]
    name: str
    phone: str | None
    seats: Sequence[str] = ()


def _held_by_the_record(row: Mapping[str, Any], _identifier: str) -> Held:
    """A pupil's, a referee's or a registration's own block; none before its person confirmed it."""

    block = row.get("einwilligung")

    return Held(
        blocks={"einwilligung": block} if isinstance(block, Mapping) else {},
        name=name_of(row),
        phone=(row.get("kontakt") or {}).get("phone"),
    )


def _held_on_the_seats(row: Mapping[str, Any], identifier: str) -> Held:
    """Every confirmed seat of a season row or an application at the address, as their own press moves them together."""

    held = {seat: row["kontakte"][seat] for seat in own_seats(row, identifier)}

    return Held(
        blocks={f"kontakte.{seat}.einwilligung": person["einwilligung"] for seat, person in held.items()},
        # The first seat's, as the team's overview names a person holding two.
        name=name_of(next(iter(held.values()), {})),
        # The number of the first seat granting WhatsApp, since a person's seats may store two.
        phone=next((person["phone"] for person in held.values() if is_given(person["einwilligung"], "whatsapp")), None),
        seats=list(held),
    )


# The kinds of record an address holds a consent on, each as `FLEinwilligungWithdrawalReport` names it.
type WithdrawalKind = Literal["spieler", "schiedsrichter", "kontakt_seats", "bewerbung_seats", "registrierungen"]


@dataclass(frozen=True, kw_only=True)
class _Kind:
    """How one kind of record is selected by the address, and which of its blocks the person holds."""

    report: WithdrawalKind
    collection: DbCollection
    # The unnarrowed selection the erasure reads too: a retired row, a finished season and a decided record included.
    select: Callable[[str], Mapping[str, Any]]
    projection: Mapping[str, Any]
    held_of: Callable[[Mapping[str, Any], str], Held]


_KINDS: Final = (
    _Kind(
        report="spieler",
        collection=DbCollection.SPIELER,
        select=build_self_pupil_filter,
        projection={"first_name": 1, "last_name": 1, "einwilligung": 1},
        held_of=_held_by_the_record,
    ),
    _Kind(
        report="schiedsrichter",
        collection=DbCollection.SCHIEDSRICHTER,
        select=build_self_schiedsrichter_filter,
        projection={"first_name": 1, "last_name": 1, "team_id": 1, "kontakt.phone": 1, EINWILLIGUNG_FIELD: 1},
        held_of=_held_by_the_record,
    ),
    _Kind(
        report="kontakt_seats",
        collection=DbCollection.SAISON_TEAMS,
        select=rows_seating,
        projection={"saison_id": 1, "team_id": 1, "name": 1, **_SEAT_FIELDS},
        held_of=_held_on_the_seats,
    ),
    _Kind(
        report="bewerbung_seats",
        collection=DbCollection.BEWERBUNGEN,
        select=rows_seating,
        projection={"saison_id": 1, "team_id": 1, "schule.team_name": 1, **_SEAT_FIELDS},
        held_of=_held_on_the_seats,
    ),
    _Kind(
        report="registrierungen",
        collection=DbCollection.REGISTRIERUNGEN,
        select=build_erasure_registrierung_filter,
        projection={"saison_id": 1, "team_id": 1, "first_name": 1, "last_name": 1, "einwilligung": 1},
        held_of=_held_by_the_record,
    ),
)


@dataclass(frozen=True, kw_only=True)
class _Withdrawal:
    """One record a withdrawal moves: the blocks it withholds on, and the choices it ends there."""

    kind: _Kind
    row: Mapping[str, Any]
    held: Held
    ended: tuple[FLEinwilligungChoice, ...]


async def _withdrawals_at(
    identifier: str, *, choices: AbstractSet[FLEinwilligungChoice], db: ReadDatabase, session: AsyncClientSession
) -> list[_Withdrawal]:
    """Every record at the address on which a named choice is granted, read in `session`, in the kinds' order."""

    withdrawals: list[_Withdrawal] = []
    for kind in _KINDS:
        rows = await aggregate_many_from_db(
            collection=db[kind.collection],
            pipeline=[{"$match": kind.select(identifier)}, {"$project": kind.projection}, {"$sort": {"_id": 1}}],
            session=session,
        )
        for row in rows:
            held = kind.held_of(row, identifier)
            ended = withdrawal_line(blocks=held.blocks.values(), chosen={choice: False for choice in CHOICES if choice in choices})
            if ended:
                withdrawals.append(_Withdrawal(kind=kind, row=row, held=held, ended=ended))

    return withdrawals


# The entries by which a person is in a WhatsApp group: a referee still active, a seat, and a seat on an application nobody has decided.
_WHATSAPP_ENTRIES: Final[Mapping[WithdrawalKind, Mapping[str, Any]]] = {
    "schiedsrichter": {"inactive_since": None},
    "kontakt_seats": {},
    "bewerbung_seats": {"status": "submitted"},
}


async def _allows_whatsapp(identifier: str, *, db: ReadDatabase, session: AsyncClientSession) -> bool:
    """Whether any entry the address holds allows WhatsApp as `session` finds it, the act's own write included."""

    for kind in _KINDS:
        if (standing := _WHATSAPP_ENTRIES.get(kind.report)) is None:
            continue
        rows = await aggregate_many_from_db(
            collection=db[kind.collection],
            pipeline=[{"$match": {"$and": [kind.select(identifier), standing]}}, {"$project": kind.projection}],
            session=session,
        )
        if any(is_given(block, "whatsapp") for row in rows for block in kind.held_of(row, identifier).blocks.values()):
            return True

    return False


def _report_of(withdrawals: Sequence[_Withdrawal]) -> FLEinwilligungWithdrawalReport:
    """Per kind, the choices the entry ends on any of its records, in the order of `CHOICES`."""

    ended: dict[WithdrawalKind, set[FLEinwilligungChoice]] = {kind.report: set() for kind in _KINDS}
    for withdrawal in withdrawals:
        ended[withdrawal.kind.report].update(withdrawal.ended)

    return FLEinwilligungWithdrawalReport.model_validate(
        {kind: [choice for choice in CHOICES if choice in chosen] for kind, chosen in ended.items()}
    )


async def preview_withdrawal_at_address(
    identifier: str, *, choices: AbstractSet[FLEinwilligungChoice], db: ReadDatabase, session: AsyncClientSession
) -> FLEinwilligungWithdrawalReport:
    """What `withdraw_at_address` would end, read in a snapshot session and writing nothing: the entry's dry run."""

    return _report_of(await _withdrawals_at(identifier, choices=choices, db=db, session=session))


async def withdraw_at_address(
    identifier: str, *, choices: AbstractSet[FLEinwilligungChoice], db: AsyncDatabase, now: datetime
) -> FLEinwilligungWithdrawalReport:
    """An administrator's entry of a withdrawal the person asked for by mail, on every record the address holds, in one write.

    The records are read again inside the transaction, so a record changed since the dry run is judged as it stands.
    """

    at = utc_stamp(now)
    journal = Journal()

    @journal.attempted
    async def write_the_withdrawals(session: AsyncClientSession) -> FLEinwilligungWithdrawalReport:
        withdrawals = await _withdrawals_at(identifier, choices=choices, db=db, session=session)
        for withdrawal in withdrawals:
            row, kind = withdrawal.row, withdrawal.kind
            # Past the count, as the person's own press is: no form saves the consent, and the read above in this
            # transaction is what a second withdrawal or a press is judged against.
            await patch_past_the_version_in_db(
                collection=db[kind.collection],
                db_filter={"_id": row["_id"]},
                update={"$set": compose_mail_withdrawal(blocks=withdrawal.held.blocks, choices=withdrawal.ended, at=at)},
                session=session,
            )
            if kind.collection == DbCollection.SPIELER:
                await end_the_photo_in_session(ended=withdrawal.ended, db=db, spieler_id=row["_id"], session=session)
            await _record(withdrawal, db=db, session=session)
            journal.note("withdrawal", [f"{kind.collection}/{row['_id']}"], choices=list(withdrawal.ended), seats=withdrawal.held.seats)
            await tell_the_holders_of_the_withdrawal_in_session(
                db=db,
                about=f"{kind.collection}/{row['_id']}",
                name=withdrawal.held.name,
                seat=await club_named_with(kind.collection, row, db=db, session=session),
                phone=withdrawal.held.phone,
                as_schiedsrichter=kind.collection == DbCollection.SCHIEDSRICHTER,
                withdrawn=ended_by_a_holder(withdrawal.ended),
                erased=False,
                now=now,
                session=session,
            )

        return _report_of(withdrawals)

    async with journal:
        return await transact(db, write_the_withdrawals)


async def _record(withdrawal: _Withdrawal, *, db: AsyncDatabase, session: AsyncClientSession) -> None:
    """The Protokoll's row of one record moved: a season row by its club and the row's name, an application by its school."""

    row = withdrawal.row
    # Each act a literal at its own call, so the closed list of acts is held to the lines recording them.
    match withdrawal.kind.report:
        case "spieler":
            await record_act(db=db, action="spieler.einwilligung_withdrawn", record_id=row["_id"], session=session)
        case "schiedsrichter":
            await record_act(db=db, action="schiedsrichter.einwilligung_withdrawn", record_id=row["_id"], session=session)
        case "kontakt_seats":
            await record_act(
                db=db, action="team.seat_einwilligung_withdrawn", record_id=row["team_id"], label=str(row["name"]), session=session
            )
        case "bewerbung_seats":
            schule = await pull_schule_name(bewerbung_raw=row, db=db, session=session)
            await record_act(db=db, action="bewerbung.seat_einwilligung_withdrawn", record_id=row["_id"], label=schule, session=session)
        case "registrierungen":
            await record_act(db=db, action="registrierung.einwilligung_withdrawn", record_id=row["_id"], session=session)


def context_teams_lookup(local_field: str) -> Mapping[str, Any]:
    """The clubs a record's `local_field` names, read today as `teams`: the name a registration's or a referee's entry shows."""

    return {
        "$lookup": {
            "from": DbCollection.TEAMS,
            "localField": local_field,
            "foreignField": "_id",
            "pipeline": [{"$project": {"name": 1}}],
            "as": "teams",
        }
    }


def _account_einwilligung(block: Mapping[str, Any]) -> dict[str, Any]:
    return {choice: block[choice] for choice in CHOICES if choice in block}


def _compose_spieler_person(row: Mapping[str, Any]) -> dict[str, Any]:
    return {
        "spieler_id": row["_id"],
        "first_name": row["first_name"],
        "last_name": row.get("last_name"),
        "birth_date": row.get("birth_date"),
    }


def build_account_pupil_pipeline(identifier: str) -> list[Mapping[str, Any]]:
    """This address's pupil row as its account entry and the Funktionen the page judges a grant by read it."""

    return [
        {"$match": build_self_pupil_filter(identifier)},
        {"$project": {"first_name": 1, "last_name": 1, "birth_date": 1, "einwilligung": 1}},
        {
            "$lookup": {
                "from": DbCollection.PICTURES,
                "localField": "_id",
                "foreignField": "owner_id",
                "pipeline": [{"$project": {"_id": 1}}],
                "as": "photos",
            }
        },
        {"$sort": SELF_PUPIL_ORDER},
    ]


def compose_spieler_account(row: Mapping[str, Any]) -> dict[str, Any]:
    """The pupil's account entry: its stored data, its photo and its consent."""

    return {
        **_compose_spieler_person(row),
        "photo_id": next((photo["_id"] for photo in row["photos"]), None),
        "einwilligung": _account_einwilligung(row["einwilligung"]),
    }


def _compose_schiedsrichter_person(row: Mapping[str, Any]) -> dict[str, Any]:
    return {
        "schiedsrichter_id": row["_id"],
        "name": name_of(row),
        "schein_expires_on": row["schein_expires_on"],
        "kontakt": row["kontakt"],
        "birth_date": row.get("birth_date"),
    }


def build_account_schiedsrichter_pipeline(identifier: str) -> list[Mapping[str, Any]]:
    """This address's referee rows as their account entries and the Funktionen the page judges a grant by read them."""

    return [
        {"$match": build_self_schiedsrichter_filter(identifier)},
        {
            "$project": {
                "first_name": 1,
                "last_name": 1,
                "team_id": 1,
                "schein_expires_on": 1,
                "kontakt": 1,
                "birth_date": 1,
                "default_payment": 1,
                "inactive_since": 1,
                EINWILLIGUNG_FIELD: 1,
            }
        },
        {"$sort": SELF_SCHIEDSRICHTER_ORDER},
        context_teams_lookup("team_id"),
    ]


def compose_schiedsrichter_account(row: Mapping[str, Any], *, givable: bool) -> dict[str, Any]:
    """One referee row's account entry: its stored data, its fee and its consent."""

    return {
        **_compose_schiedsrichter_person(row),
        "default_payment": row["default_payment"],
        "team_name": next((team["name"] for team in row["teams"]), None),
        "einwilligung": _account_einwilligung(row["einwilligung"]),
        "givable": givable,
    }


# What a held seat's entry serves of its person beside the address and the consent, which `_seat_persons` reads.
_SEAT_PERSON_FIELDS: Final = ("first_name", "last_name", "phone", "birth_date")


def build_self_seat_pipeline(identifier: str) -> list[Mapping[str, Any]]:
    """Every season row one of whose seats names the address, `own_seats` judging each seat."""

    return [
        # No `austritt` term: a withdrawal reaches a withdrawn team's seat too.
        {"$match": rows_seating(identifier)},
        {
            "$project": {
                "saison_id": 1,
                "team_id": 1,
                "name": 1,
                "shorthand": 1,
                # With the season joined below, what the Funktionen the page judges a grant by read off these rows.
                "austritt": 1,
                **{f"kontakte.{seat}.{field}": 1 for seat in KONTAKT_SEATS for field in ("email", "einwilligung", *_SEAT_PERSON_FIELDS)},
            }
        },
        # A past season's row after a running one's, the last key unique so no two rows tie.
        {"$sort": {"saison_id": -1, "name": 1, "team_id": 1}},
        SAISON_LOOKUP,
    ]


def _seats_einwilligung(held: Sequence[Mapping[str, Any]]) -> dict[FLEinwilligungChoice, bool]:
    """Each choice over one person's seats on a row: on where any held seat's is, so a withdrawal stays offered."""

    # One person's seats on a row may disagree, each seat's link being answered on its own.
    blocks = [person["einwilligung"] for person in held]

    return {choice: any(is_given(block, choice) for block in blocks) for choice in CHOICES if choice in FLSeatChoices.model_fields}


def _seat_persons(row: Mapping[str, Any], seats: Sequence[str]) -> list[dict[str, Any]]:
    """What each held seat stores of its person, in the seats' order: one person may be typed two ways on two seats."""

    return [{"seat": seat, **{field: row["kontakte"][seat].get(field) for field in _SEAT_PERSON_FIELDS}} for seat in seats]


def compose_seats_self(
    rows: Sequence[Mapping[str, Any]],
    identifier: str,
    *,
    seats_with_panel: Sequence[FLSubjectSeat],
) -> list[dict[str, Any]]:
    """One entry per season row on which this address holds a confirmed seat, the seat PATCH moving a person's seats together."""

    entries = []
    for row in rows:
        seats = own_seats(row, identifier)
        if not seats:
            continue
        held = [row["kontakte"][seat] for seat in seats]
        entries.append(
            {
                "team_id": row["team_id"],
                "team_name": row["name"],
                "saison_id": row["saison_id"],
                "seats": seats,
                "persons": _seat_persons(row, seats),
                "einwilligung": _seats_einwilligung(held),
                "givable": holds_a_seat(seats_with_panel, team_id=row["team_id"], saison_id=row["saison_id"]),
            }
        )

    return entries


def build_self_bewerbung_pipeline(identifier: str) -> list[Mapping[str, Any]]:
    """Every pending application with a seat at the address, `own_seats` then keeping the confirmed ones as on a season row."""

    return [
        {"$match": build_own_bewerbung_filter(identifier)},
        {
            "$project": {
                "saison_id": 1,
                **{f"kontakte.{seat}.{field}": 1 for seat in KONTAKT_SEATS for field in ("email", "einwilligung", *_SEAT_PERSON_FIELDS)},
            }
        },
        {"$sort": {"saison_id": -1, "_id": 1}},
    ]


def compose_bewerbung_seats_self(rows: Sequence[Mapping[str, Any]], identifier: str) -> list[dict[str, Any]]:
    """One entry per pending application on which this address holds a confirmed seat, as `compose_seats_self` answers a row."""

    entries = []
    for row in rows:
        seats = own_seats(row, identifier)
        if not seats:
            continue
        held = [row["kontakte"][seat] for seat in seats]
        entries.append(
            {
                "bewerbung_id": row["_id"],
                "saison_id": row["saison_id"],
                # A pending application's stamps are its seats' own, so no kept confirmation is read.
                **seat_counts_of(kontakte=row["kontakte"], confirmations=None),
                "seats": seats,
                "persons": _seat_persons(row, seats),
                "einwilligung": _seats_einwilligung(held),
            }
        )

    return entries


def build_self_registrierung_pipeline(identifier: str) -> list[Mapping[str, Any]]:
    """Every pending registration at the address, `is_own_registrierung` then keeping the confirmed ones as the gate does."""

    return [
        {"$match": build_own_registrierung_filter(identifier)},
        {
            "$project": {
                field: 1
                for field in (
                    "saison_id",
                    "team_id",
                    "status",
                    "email",
                    "first_name",
                    "last_name",
                    "birth_date",
                    "einwilligung",
                )
            }
        },
        {"$sort": {"saison_id": -1, "_id": 1}},
        context_teams_lookup("team_id"),
    ]


def compose_registrierungen_self(
    rows: Sequence[Mapping[str, Any]], identifier: str, *, teams: Mapping[Any, Mapping[str, Any]]
) -> list[dict[str, Any]]:
    """One entry per pending registration of this address its pupil confirmed."""

    entries = []
    for row in rows:
        if not is_own_registrierung(row, identifier):
            continue
        block = row["einwilligung"]
        team = teams.get(row["team_id"])
        entries.append(
            {
                "registrierung_id": row["_id"],
                "team_name": None if team is None else team.get("name"),
                "saison_id": row["saison_id"],
                "einwilligung": _account_einwilligung(block),
                **{field: row.get(field) for field in ("first_name", "last_name", "birth_date")},
            }
        )

    return entries
