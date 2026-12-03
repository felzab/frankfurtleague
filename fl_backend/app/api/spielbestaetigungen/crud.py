from collections.abc import Iterable, Mapping, Sequence
from datetime import datetime
from typing import Any, Final

from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.api.outbox.services import enqueue_mails
from app.api.spielbestaetigungen.services import (
    ANSETZUNG_QUELLEN,
    CLOSE_FIELDS,
    AnsetzungState,
    austritt_notices_of,
    austritt_recipients_of,
    build_austritt_spiele_filter,
    build_held_filter,
    build_saison_reasons_filter,
)
from app.api.spiele.schemas import FLSpielRecipient
from app.api.spiele.services import build_named_spiele_pipeline, recipients_named
from app.core.crud import (
    aggregate_many_from_db,
    anchor_in_db,
    patch_many_in_db,
    pull_many_from_db,
    pull_whole_from_db,
)
from app.core.readonly import ReadCollection
from app.core.recording import ACT_BY_SYSTEM, record_act
from app.shared.schemas.literals import SIDES

# What a judgement, a page or a mail reads off a fixture through the name join: never the rent or the note.
JUDGED_SPIEL_FIELDS: Mapping[str, int] = {
    "_id": 1,
    **dict.fromkeys(ANSETZUNG_QUELLEN.values(), 1),
    **dict.fromkeys(("team1.name", "team2.name", "team1.tore", "team2.tore", "spielort.name", "spielort.maps_query"), 1),
    **dict.fromkeys(("ergebnis", "sonderereignis", "schiedsrichter.schiedsrichter_id"), 1),
}


async def pull_named_spiele(
    *,
    spiele_collection: ReadCollection,
    db_filter: Mapping[str, Any],
    projection: Mapping[str, Any],
    sort_by: Sequence[tuple[str, int]] | None = None,
    limit: int | None = None,
    session: AsyncClientSession | None = None,
) -> list[Mapping[str, Any]]:
    """Through the name join: the stored fixture holds no name, so a reader naming a side or the ground reads it here, never by `find`."""

    return await aggregate_many_from_db(
        collection=spiele_collection,
        pipeline=build_named_spiele_pipeline(db_filter, projection=projection, sort_by=sort_by, limit=limit),
        session=session,
    )


# What a row's state judges of its clubs' season rows, each club's exit and no seat holder; every read judging a state
# projects it, so a field a judge comes to read is added once.
JUDGED_JUNCTION_FIELDS: Final[Mapping[str, int]] = {"_id": 0, "team_id": 1, "austritt.date": 1}

# The clubs' season rows as an answer reads them: what the close judges, and the name the act records.
JUNCTION_FIELDS: Final[Mapping[str, int]] = {**JUDGED_JUNCTION_FIELDS, "name": 1}


async def pull_ansetzung_state(
    *,
    spiele_collection: ReadCollection,
    saison_teams_collection: ReadCollection,
    spielbestaetigung_raw: Mapping[str, Any],
    junction_projection: Mapping[str, Any],
    session: AsyncClientSession | None = None,
) -> AnsetzungState | None:
    """`None` where the fixture is gone: an undraw removes it with its rows, so a row read outside a transaction can outlive it."""

    # The stored fixture whole, which a judgement validates as `FLSpiel` and which names nothing.
    spiel = await spiele_collection.find_one({"_id": spielbestaetigung_raw["spiel_id"]}, session=session)
    if spiel is None:
        return None

    snapshot = spielbestaetigung_raw["ansetzung"]
    junctions = await pull_whole_from_db(
        collection=saison_teams_collection,
        db_filter={"saison_id": spielbestaetigung_raw["saison_id"], "team_id": {"$in": [snapshot["team1_id"], snapshot["team2_id"]]}},
        projection=junction_projection,
        session=session,
    )

    return AnsetzungState(spiel=spiel, junctions=junctions)


# What the match editor reads of a row, as an allow-list, so a block a row still carries that no administrator reads,
# an old seat's address among them, never leaves the database.
ADMIN_ROW_FIELDS: Final = ["party", "ansetzung", "deadline", "asked_at", "answer", "closed"]


async def pull_admin_rows(*, spielbestaetigungen_collection: ReadCollection, db_filter: Mapping[str, Any]) -> list[Mapping[str, Any]]:
    return await pull_whole_from_db(
        collection=spielbestaetigungen_collection,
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
    spielbestaetigungen_collection: AsyncCollection,
    saison_id: str,
    # The caller has judged the season after ended, outside this session: a past season never reopens, so that still holds.
    session: AsyncClientSession,
) -> int:
    """Once the season after has ended, clear every reason left on the season's rows, answering how many rows that took."""

    reasons = await patch_many_in_db(
        collection=spielbestaetigungen_collection,
        db_filter=build_saison_reasons_filter(saison_id),
        update={"$set": {"answer.reason": None}},
        session=session,
    )

    stripped = reasons.modified_count
    if stripped:
        await record_act(
            collection=spielbestaetigungen_collection,
            action="retention.spielbestaetigungen",
            by=ACT_BY_SYSTEM,
            saison_id=saison_id,
            count=stripped,
            session=session,
        )

    return stripped


async def anchor_the_schiedsrichter_told(
    *,
    schiedsrichter_collection: AsyncCollection,
    schiedsrichter_ids: Sequence[Any],
    # Committed on its own, the anchor conflicts with no erasure.
    session: AsyncClientSession,
) -> None:
    """Write the referees a step tells: an erasure deletes only the rows its snapshot holds, never the mint's insert beside it."""

    await anchor_in_db(collection=schiedsrichter_collection, db_filter={"_id": {"$in": list(schiedsrichter_ids)}}, session=session)


async def anchor_the_spiele_acted_on(
    *,
    spiele_collection: AsyncCollection,
    spiel_ids: Iterable[Any],
    # Committed on its own, the anchor conflicts with no save.
    session: AsyncClientSession,
) -> None:
    """Write the fixtures a write judged, so a save moving one conflicts and the retry judges it, never mailing a slot it left."""

    await anchor_in_db(collection=spiele_collection, db_filter={"_id": {"$in": sorted(set(spiel_ids), key=str)}}, session=session)


# What an exit's notices judge and list of a fixture, which holds no name: each club's comes off its season row.
AUSTRITT_SPIEL_FIELDS: Final = ["team1", "team2", "date", "time", "ergebnis", "sonderereignis"]


async def owe_the_austritt_notices_in_session(
    *,
    spiele_collection: ReadCollection,
    saison_teams_collection: ReadCollection,
    outbox_collection: AsyncCollection,
    saison_id: str,
    team_id: Any,
    austritt_day: str,
    now: datetime,
    # The exit and its notices commit or fail together.
    session: AsyncClientSession,
) -> None:
    """Owe each opponent of a club leaving the season its notice, at the exit's own write, which happens once."""

    spiele = await pull_whole_from_db(
        collection=spiele_collection,
        db_filter=build_austritt_spiele_filter(saison_id=saison_id, team_id=team_id, austritt_day=austritt_day),
        projection=AUSTRITT_SPIEL_FIELDS,
        session=session,
    )
    sides = {(spiel.get(side) or {}).get("team_id") for spiel in spiele for side in SIDES}
    junctions = await pull_whole_from_db(
        collection=saison_teams_collection,
        db_filter={"saison_id": saison_id, "team_id": {"$in": list({team_id, *sides} - {None})}},
        projection=["team_id", "name", "kontakte", "austritt"],
        session=session,
    )

    notices = austritt_notices_of(
        saison_id=saison_id, team_id=team_id, spiele=spiele, junctions={row["team_id"]: row for row in junctions}, now=now
    )
    if not notices:
        return

    await enqueue_mails(
        outbox_collection=outbox_collection, session=session, mails=[mail for mails in notices.values() for mail in mails], now=now
    )


# What the exit's recipients judge a fixture by: the notices' fields, and the ground and booked referee a referee row's
# close compares.
AUSTRITT_RECIPIENT_SPIEL_FIELDS: Final = [*AUSTRITT_SPIEL_FIELDS, "spielort.spielort_id", "schiedsrichter.schiedsrichter_id"]


async def pull_party_names(
    *,
    parties: Sequence[Mapping[str, Any]],
    team_names: Mapping[Any, str | None],
    schiedsrichter_collection: ReadCollection,
    session: AsyncClientSession,
) -> dict[tuple[str, Any], str | None]:
    """The name each of `parties` holds on its own record: a club its season row's, read by the caller, a referee their own."""

    schiedsrichter_ids = list({party["schiedsrichter_id"] for party in parties if party["kind"] == "schiedsrichter"})
    schiedsrichter = (
        await pull_many_from_db(
            collection=schiedsrichter_collection,
            db_filter={"_id": {"$in": schiedsrichter_ids}},
            projection={"name": 1},
            # `_id` is unique, so `len(schiedsrichter_ids)` rows is the whole answer.
            limit=len(schiedsrichter_ids),
            session=session,
        )
        if schiedsrichter_ids
        else []
    )

    return {
        **{("team", team_id): name for team_id, name in team_names.items()},
        **{("schiedsrichter", row["_id"]): row["name"] for row in schiedsrichter},
    }


async def pull_austritt_recipients(
    *,
    spiele_collection: ReadCollection,
    spielbestaetigungen_collection: ReadCollection,
    schiedsrichter_collection: ReadCollection,
    saison_id: str,
    team_id: Any,
    start_date: str,
    junctions: Mapping[Any, Mapping[str, Any]],
    now: datetime,
    # A snapshot outside a transaction, so a referee erased under it is either named or reached by no row, never unnamed.
    session: AsyncClientSession,
) -> list[tuple[str | None, list[FLSpielRecipient]]]:
    """Whom an exit of the club would mail, each by name beside the day an exit reaches them from."""

    spiele = await pull_whole_from_db(
        collection=spiele_collection,
        # An exit is taken from the season's start on, so these are every fixture one can reach.
        db_filter=build_austritt_spiele_filter(saison_id=saison_id, team_id=team_id, austritt_day=start_date),
        projection=AUSTRITT_RECIPIENT_SPIEL_FIELDS,
        session=session,
    )
    rows = (
        await pull_whole_from_db(
            collection=spielbestaetigungen_collection,
            db_filter={**build_held_filter(saison_id=saison_id, spiel_ids=[spiel["_id"] for spiel in spiele]), "party.kind": "schiedsrichter"},
            projection=CLOSE_FIELDS,
            session=session,
        )
        if spiele
        else []
    )
    reached = austritt_recipients_of(team_id=team_id, spiele=spiele, junctions=junctions, rows=rows, now=now)

    names = await pull_party_names(
        parties=[party for _, party in reached],
        team_names={junction_team_id: row.get("name") for junction_team_id, row in junctions.items()},
        schiedsrichter_collection=schiedsrichter_collection,
        session=session,
    )

    by_day: dict[str | None, list[Mapping[str, Any]]] = {}
    for day, party in reached:
        by_day.setdefault(day, []).append(party)

    return [(day, recipients_named(parties, names=names)) for day, parties in by_day.items()]
