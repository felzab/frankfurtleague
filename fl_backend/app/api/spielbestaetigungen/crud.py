from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Final

from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase

from app.api.outbox.services import enqueue_mails
from app.api.spielbestaetigungen.services import (
    ANSETZUNG_QUELLEN,
    AnsetzungState,
    austritt_notices_of,
    build_austritt_spiele_filter,
    build_saison_reasons_filter,
)
from app.api.spiele.schemas import team_id_of
from app.api.spiele.services import build_named_spiele_pipeline
from app.core.collections import Collection
from app.core.crud import (
    aggregate_many_from_db,
    anchor_in_db,
    patch_many_in_db,
    pull_whole_from_db,
)
from app.core.readonly import ReadDatabase
from app.core.recording import ACT_BY_SYSTEM, record_act
from app.shared.schemas.literals import SIDES

# What a judgement, a page or a mail reads off a fixture through the name join: never the rent or the referee's payment.
JUDGED_SPIEL_FIELDS: Mapping[str, int] = {
    "_id": 1,
    **dict.fromkeys(ANSETZUNG_QUELLEN.values(), 1),
    **dict.fromkeys(("team1.name", "team2.name", "team1.tore", "team2.tore", "spielort.name", "spielort.maps_query", "spielort.note"), 1),
    **dict.fromkeys(("spiel_nr", "ergebnis", "sonderereignis", "schiedsrichter.schiedsrichter_id"), 1),
}

ASKED_SPIEL_FIELDS: Final[Mapping[str, int]] = {**JUDGED_SPIEL_FIELDS, "spielort.mietpreis": 1, "schiedsrichter.payment": 1}


@dataclass(frozen=True, kw_only=True)
class PassCount:
    """What one step did in one transaction."""

    closed: int = 0
    asked: int = 0
    reminded: int = 0
    # One per recipient.
    mails: int = 0


async def pull_named_spiele(
    *,
    db: ReadDatabase,
    db_filter: Mapping[str, Any],
    projection: Mapping[str, Any],
    sort_by: Sequence[tuple[str, int]] | None = None,
    limit: int | None = None,
    session: AsyncClientSession | None = None,
) -> list[Mapping[str, Any]]:
    """Through the name join: the stored fixture holds no name, so a reader naming a side or the ground reads it here, never by `find`."""

    return await aggregate_many_from_db(
        collection=db[Collection.SPIELE],
        pipeline=build_named_spiele_pipeline(db_filter, projection=projection, sort_by=sort_by, limit=limit),
        session=session,
    )


# What a row's state judges of its clubs' season rows, each club's exit and no seat holder; every read judging a state
# projects it, so a field a judge comes to read is added once.
JUDGED_JUNCTION_FIELDS: Final[Mapping[str, int]] = {"_id": 0, "team_id": 1, "austritt.date": 1}

# The clubs' season rows as an answer reads them: what the close judges, and the name the act records.
JUNCTION_FIELDS: Final[Mapping[str, int]] = {**JUDGED_JUNCTION_FIELDS, "name": 1}


async def pull_ansetzung_state(
    *, db: ReadDatabase, spielbestaetigung_raw: Mapping[str, Any], junction_projection: Mapping[str, Any], session: AsyncClientSession | None
) -> AnsetzungState | None:
    """`None` where the fixture is gone: an undraw removes it with its rows, so a row read outside a transaction can outlive it."""

    # The stored fixture whole, which a judgement validates as `FLSpiel` and which names nothing.
    spiel = await db[Collection.SPIELE].find_one({"_id": spielbestaetigung_raw["spiel_id"]}, session=session)
    if spiel is None:
        return None

    snapshot = spielbestaetigung_raw["ansetzung"]
    junctions = await pull_whole_from_db(
        collection=db[Collection.SAISON_TEAMS],
        db_filter={"saison_id": spielbestaetigung_raw["saison_id"], "team_id": {"$in": [snapshot["team1_id"], snapshot["team2_id"]]}},
        projection=junction_projection,
        session=session,
    )

    return AnsetzungState(spiel=spiel, junctions=junctions)


# What the match editor reads of a row, as an allow-list, so a block a row still carries that no administrator reads,
# an old seat's address among them, never leaves the database.
ADMIN_ROW_FIELDS: Final = ["party", "ansetzung", "deadline", "asked_at", "answer", "closed"]


async def pull_admin_rows(*, db: ReadDatabase, db_filter: Mapping[str, Any]) -> list[Mapping[str, Any]]:
    return await pull_whole_from_db(
        collection=db[Collection.SPIELBESTAETIGUNGEN],
        db_filter=db_filter,
        # Rows carry no creation stamp; an ObjectId's leading bytes are its insert time.
        sort_by=[("_id", -1)],
        projection=ADMIN_ROW_FIELDS,
    )


# What a referee's answer and their own list read of a row: no deadline, a referee answering signed in until the
# fixture's kick-off.
OWN_ROW_FIELDS: Mapping[str, int] = {
    "saison_id": 1,
    "spiel_id": 1,
    "party": 1,
    "ansetzung": 1,
    "answer.kind": 1,
    "closed": 1,
}


async def strip_the_saisons_spielbestaetigungen(
    *,
    db: AsyncDatabase,
    saison_id: str,
    # The caller has judged the season due by the date, which no later write takes back.
    session: AsyncClientSession,
) -> int:
    """Clear every reason left on the season's rows, answering how many rows that took."""

    reasons = await patch_many_in_db(
        collection=db[Collection.SPIELBESTAETIGUNGEN],
        db_filter=build_saison_reasons_filter(saison_id),
        update={"$set": {"answer.reason": None}},
        session=session,
    )

    stripped = reasons.modified_count
    if stripped:
        await record_act(db=db, action="retention.spielbestaetigungen", by=ACT_BY_SYSTEM, saison_id=saison_id, count=stripped, session=session)

    return stripped


async def anchor_the_schiedsrichter_told(
    *,
    db: AsyncDatabase,
    schiedsrichter_ids: Sequence[Any],
    # Committed on its own, the anchor conflicts with no erasure.
    session: AsyncClientSession,
) -> None:
    """Write the referees a step tells: an erasure deletes only the rows its snapshot holds, never the mint's insert beside it."""

    await anchor_in_db(collection=db[Collection.SCHIEDSRICHTER], db_filter={"_id": {"$in": list(schiedsrichter_ids)}}, session=session)


async def anchor_the_spiele_acted_on(
    *,
    db: AsyncDatabase,
    spiel_ids: Iterable[Any],
    # Committed on its own, the anchor conflicts with no save.
    session: AsyncClientSession,
) -> None:
    """Write the fixtures a write judged, so a save moving one conflicts and the retry judges it, never mailing a slot it left."""

    await anchor_in_db(collection=db[Collection.SPIELE], db_filter={"_id": {"$in": sorted(set(spiel_ids), key=str)}}, session=session)


async def pull_junctions(
    *, db: ReadDatabase, saison_id: str, team_ids: Iterable[Any], session: AsyncClientSession
) -> dict[Any, Mapping[str, Any]]:
    """The season rows of these clubs, by club: the name and the seats a mail reads, and the exit a judgement does."""

    rows = await pull_whole_from_db(
        collection=db[Collection.SAISON_TEAMS],
        db_filter={"saison_id": saison_id, "team_id": {"$in": list(set(team_ids) - {None})}},
        projection=["team_id", "name", "kontakte", "austritt"],
        session=session,
    )

    return {row["team_id"]: row for row in rows}


async def owe_the_austritt_notices_in_session(
    *,
    db: AsyncDatabase,
    saison_id: str,
    team_id: Any,
    austritt_day: str,
    now: datetime,
    # The exit and its notices commit or fail together.
    session: AsyncClientSession,
) -> None:
    """Owe each opponent of a club leaving the season its notice."""

    spiele = await pull_whole_from_db(
        collection=db[Collection.SPIELE],
        db_filter=build_austritt_spiele_filter(saison_id=saison_id, team_id=team_id, austritt_day=austritt_day),
        projection=["team1", "team2", "date", "time", "ergebnis", "sonderereignis"],
        session=session,
    )
    junctions = await pull_junctions(
        db=db, saison_id=saison_id, team_ids=[team_id, *(team_id_of(spiel, side) for spiel in spiele for side in SIDES)], session=session
    )

    notices = austritt_notices_of(saison_id=saison_id, team_id=team_id, spiele=spiele, junctions=junctions, now=now)
    await enqueue_mails(db=db, session=session, mails=[mail for mails in notices.values() for mail in mails], now=now)
