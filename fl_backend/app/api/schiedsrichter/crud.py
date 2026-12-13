from datetime import datetime
from typing import Any

from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.api.outbox.schemas import FLOutboxLink, FLOutboxReference, FLSchiedsrichterConfirmationData
from app.api.outbox.services import OwedMail, enqueue_mails
from app.api.schiedsrichter.services import ADDRESS_PATH, TOKEN_HASHES_PATH, build_assignment_filter
from app.api.spielbestaetigungen.services import build_schiedsrichter_rows_filter
from app.api.spiele.schemas import is_played
from app.api.teams.schemas import FLTeamEntryTeam
from app.core.collections import Collection
from app.core.crud import (
    GERMAN_COLLATION,
    aggregate_many_from_db,
    delete_many_from_db,
    patch_many_in_db,
    pull_one_from_db,
    pull_whole_from_db,
)
from app.core.readonly import ReadCollection
from app.shared.schemas.custom import CustomObjectId


async def judge_the_club(*, teams_collection: AsyncCollection, team_id: Any, session: AsyncClientSession) -> None:
    """The club a referee is said to belong to, which must stand: an id naming no club 404s, as a club's season entry does."""

    if team_id is not None:
        await pull_one_from_db(collection=teams_collection, db_filter={"_id": team_id}, projection={"_id": 1}, session=session)


async def pull_team_offer(*, teams_collection: ReadCollection, own_team_id: Any) -> list[FLTeamEntryTeam]:
    """The clubs a referee's „Team“ picker offers, by the name each is stored under: every live one, and the referee's own however it stands.

    No season: a referee belongs to a club, not to a season's row of it.
    """

    # The own club even retired, or the editor's box would show it empty and its next save would clear it.
    live = {"inactive_since": None}
    db_filter = live if own_team_id is None else {"$or": [live, {"_id": own_team_id}]}
    teams = await pull_whole_from_db(
        collection=teams_collection, db_filter=db_filter, projection=["name"], sort_by=[("name", 1)], collation=GERMAN_COLLATION
    )

    return [FLTeamEntryTeam.model_validate(team) for team in teams]


async def entering_club_name(*, teams_collection: ReadCollection, entered_by_team_id: Any, session: AsyncClientSession | None) -> str | None:
    """The name of the club whose contact person entered a referee, which their link's mail and page open on; null for the league's entry."""

    if entered_by_team_id is None:
        return None

    # The club's own name and no season's: a referee is bound to none, and a link may be sent again in any season.
    team = await pull_one_from_db(collection=teams_collection, db_filter={"_id": entered_by_team_id}, projection={"name": 1}, session=session)
    return str(team["name"])


async def owe_the_confirmation(
    *,
    outbox_collection: AsyncCollection,
    schiedsrichter_id: Any,
    email: str,
    deadline: str,
    # The referee's `version` after the write owing the mail: the same on a retry of that write, another on every other.
    version: int,
    now: datetime,
    # The mail is owed by the write that minted the block, and stands or falls with it.
    session: AsyncClientSession,
) -> None:
    """Owe the referee their confirmation link at the address the write left them, the link minted when it is handed out.

    The mail names the club that entered the referee, read off the row here, so no write owing it can leave it out.
    """

    # The outbox's own database handle, as `record_act` reaches the log: every write owing this mail calls here.
    database = outbox_collection.database
    stored = await pull_one_from_db(
        collection=database[Collection.SCHIEDSRICHTER],
        db_filter={"_id": schiedsrichter_id},
        projection={"entered_by_team_id": 1},
        session=session,
    )
    team = await entering_club_name(
        teams_collection=database[Collection.TEAMS], entered_by_team_id=stored.get("entered_by_team_id"), session=session
    )

    await enqueue_mails(
        outbox_collection=outbox_collection,
        session=session,
        mails=[
            OwedMail(
                key=f"schiedsrichter/{schiedsrichter_id}/confirmation/{version}",
                to=email,
                data=FLSchiedsrichterConfirmationData(kind="schiedsrichter_confirmation", deadline=deadline, team=team),
                reference=FLOutboxReference(collection=Collection.SCHIEDSRICHTER, id=schiedsrichter_id, seat=None),
                # Minted only while the record still holds this address, so a correction since stops the mail rather than
                # sending a live link to the replaced mailbox.
                link=FLOutboxLink(paths=[TOKEN_HASHES_PATH], addresses=[ADDRESS_PATH], replaced=True),
            )
        ],
        now=now,
    )


async def erase_schiedsrichter_in_session(
    *,
    schiedsrichter_collection: AsyncCollection,
    spiele_collection: AsyncCollection,
    spielbestaetigungen_collection: AsyncCollection,
    schiedsrichter_id: CustomObjectId,
    # The erasing request's clock, which judges each fixture played or still to come.
    now: datetime,
    # Required, so a caller forgetting it is a TypeError rather than writes committing one by one.
    session: AsyncClientSession,
) -> None:
    """Delete the referee, every confirmation row they are the party of, and their bookings of fixtures still to come.

    A played fixture's booking stands naming nobody, its `payment` kept: it records what that match agreed.
    """

    # In-session, so the 404 for an id already erased is decided on the snapshot the delete below writes, and a rival
    # rename conflicts rather than landing between them.
    await pull_one_from_db(
        collection=schiedsrichter_collection,
        db_filter={"_id": schiedsrichter_id},
        projection={"_id": 1},
        session=session,
    )

    # Removed rather than emptied: a row asks its party, and nobody can answer.
    await delete_many_from_db(
        collection=spielbestaetigungen_collection, db_filter=build_schiedsrichter_rows_filter([schiedsrichter_id]), session=session
    )

    booked = await aggregate_many_from_db(
        collection=spiele_collection,
        pipeline=[{"$match": build_assignment_filter(schiedsrichter_id)}, {"$project": {"_id": 1, "date": 1, "time": 1}}],
        session=session,
    )
    played = sorted((spiel["_id"] for spiel in booked if is_played(date=spiel.get("date"), time=spiel.get("time"), now=now)), key=str)
    to_come = sorted((spiel["_id"] for spiel in booked if spiel["_id"] not in played), key=str)

    # No write for none: most referees are erased holding no booking.
    if played:
        await patch_many_in_db(
            collection=spiele_collection,
            db_filter={"_id": {"$in": played}},
            update={"$set": {"schiedsrichter.schiedsrichter_id": None}},
            session=session,
        )
    if to_come:
        await patch_many_in_db(
            collection=spiele_collection,
            db_filter={"_id": {"$in": to_come}},
            update={"$set": {"schiedsrichter": None}},
            session=session,
        )

    await delete_many_from_db(
        collection=schiedsrichter_collection,
        db_filter={"_id": schiedsrichter_id},
        session=session,
    )
