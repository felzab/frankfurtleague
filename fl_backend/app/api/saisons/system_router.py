from collections.abc import Awaitable, Callable, Mapping
from typing import Any

from fastapi import APIRouter
from pymongo import ASCENDING, ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.ban_list.services import build_lapsed_bans_filter
from app.api.bewerbungen.services import build_lapsed_seats_filter, compose_lapsed_seats_update, lapsed_seats
from app.api.kontakte.crud import remove_the_seats_reasons
from app.api.photos.crud import strip_the_saisons_pictures
from app.api.spielberichte.crud import strip_the_saisons_spielberichte
from app.api.spielbestaetigungen.crud import strip_the_saisons_spielbestaetigungen
from app.api.spielbestaetigungen.services import HeldSeats
from app.core.crud import delete_many_from_db, patch_many_in_db, patch_one_in_db, pull_many_from_db
from app.core.dependencies import (
    BanListCollection,
    DBClient,
    GermanDay,
    InvitationsCollection,
    PicturesCollection,
    SaisonsCollection,
    SaisonTeamsCollection,
    SpielberichteCollection,
    SpielbestaetigungenCollection,
)
from app.core.middlewares import PASS
from app.core.recording import ACT_BY_SYSTEM, record_act
from app.core.security import SYSTEM_TIER
from app.core.transactions import Saved, pass_each, save_each
from app.shared.retention import oldest_kept_saison_id
from app.shared.schemas.bounds import LIST_LIMIT_DEFAULT
from app.shared.schemas.responses import FLSaisonRetentionResponse

# System tier: the hourly passes hold no session, so `bind_actor` would refuse them.
router = APIRouter(prefix="/saisons", dependencies=SYSTEM_TIER)


@router.post(
    "/sweep",
    summary="Run the bans' clock and every season's over what it holds of people",
    openapi_extra=PASS,
)
async def sweep_saison_retention(
    saison_teams_collection: SaisonTeamsCollection,
    saisons_collection: SaisonsCollection,
    spielbestaetigungen_collection: SpielbestaetigungenCollection,
    spielberichte_collection: SpielberichteCollection,
    pictures_collection: PicturesCollection,
    invitations_collection: InvitationsCollection,
    ban_list_collection: BanListCollection,
    db: DBClient,
    today: GermanDay,
) -> FLSaisonRetentionResponse:
    """Delete each ban past its last day, each season's personal data once the year after it ends, and each seat past its own day unconfirmed.

    A season's contact blocks, registration links and match pictures go, and its fixture answers and match reports keep the
    league's record alone. What cannot be written is counted in `failed` and met again by the next pass.
    """

    oldest_kept = oldest_kept_saison_id(today)

    async def lift_the_lapsed_bans(session: AsyncClientSession, _: Mapping[str, Any]) -> None:
        lapsed = await delete_many_from_db(collection=ban_list_collection, db_filter=build_lapsed_bans_filter(today=today), session=session)
        if lapsed.deleted_count:
            await record_act(
                collection=ban_list_collection, action="retention.bans", by=ACT_BY_SYSTEM, count=lapsed.deleted_count, session=session
            )

    async def sweep_one(saison_raw: Mapping[str, Any]) -> Saved[None]:
        saison_id = str(saison_raw["_id"])
        # The one row of a step the season takes whole, which a failure's line names.
        the_saison = [{"_id": saison_id}]

        # One write rather than one a row: no validator guards what it writes and no unique index the rows it takes, so no
        # row can fail alone, and a write that fails leaves every row due and is logged under the season.
        async def clear_the_blocks() -> Saved[int]:
            async def clear_them(session: AsyncClientSession, _: Mapping[str, Any]) -> int:
                result = await patch_many_in_db(
                    collection=saison_teams_collection,
                    # Either block standing, not `kontakte` alone, so no row's links, and their delivery records,
                    # outlive its people whichever write cleared them.
                    db_filter={"saison_id": saison_id, "$or": [{"kontakte": {"$ne": None}}, {"confirmations": {"$ne": None}}]},
                    # The links go with their people: each holds a token hash and the delivery record of the
                    # message it went out in, and no delivery state has a clock of its own.
                    update={"$set": {"kontakte": None, "confirmations": None}},
                    session=session,
                )
                if result.modified_count:
                    await record_act(
                        collection=saison_teams_collection,
                        action="retention.kontakte",
                        by=ACT_BY_SYSTEM,
                        saison_id=saison_id,
                        count=result.modified_count,
                        session=session,
                    )

                return result.modified_count

            return await save_each(db=db, rows=the_saison, save=clear_them, what="Season", clock="contact block")

        async def clear_the_lapsed_seats() -> Saved[int]:
            """A season row's seat past its own day unconfirmed, one row at a time."""

            clock = build_lapsed_seats_filter(saison_id=saison_id, today=today)

            async def clear_one(session: AsyncClientSession, row: Mapping[str, Any]) -> int:
                stored = await saison_teams_collection.find_one(
                    {"_id": row["_id"], **clock}, {"team_id": 1, "kontakte": 1, "confirmations": 1}, session=session
                )
                if stored is None:
                    return 0

                stored_kontakte = stored.get("kontakte")
                seats = lapsed_seats(kontakte=stored_kontakte, confirmations=stored.get("confirmations"), today=today)
                # A `$set` of nothing is refused, and the filter already says a seat lapsed.
                if not seats:
                    return 0

                await patch_one_in_db(
                    collection=saison_teams_collection,
                    db_filter={"_id": stored["_id"]},
                    update=compose_lapsed_seats_update(kontakte=stored_kontakte, seats=seats),
                    session=session,
                    expected_version=None,
                    return_document=ReturnDocument.BEFORE,
                )
                # The seats' people leave as a Widerspruch's do.
                await remove_the_seats_reasons(
                    spielbestaetigungen_collection=spielbestaetigungen_collection,
                    held=[HeldSeats(saison_id=saison_id, team_id=stored["team_id"], seats=tuple(seats))],
                    session=session,
                )
                await record_act(
                    collection=saison_teams_collection,
                    action="retention.kontakte",
                    by=ACT_BY_SYSTEM,
                    saison_id=saison_id,
                    count=len(seats),
                    session=session,
                )

                return len(seats)

            rows = await pull_many_from_db(collection=saison_teams_collection, db_filter=clock, projection=["_id"], limit=LIST_LIMIT_DEFAULT)

            return await save_each(db=db, rows=rows, save=clear_one, what="Season team", clock="lapsed seat")

        async def strip_the_spielbestaetigungen() -> Saved[None]:
            """A transaction apart from the blocks', so a failing strip holds back no block."""

            async def strip(session: AsyncClientSession, _: Mapping[str, Any]) -> None:
                await strip_the_saisons_spielbestaetigungen(
                    spielbestaetigungen_collection=spielbestaetigungen_collection, saison_id=saison_id, session=session
                )

            # Every pass strips what is still left, whether or not a block clears on it.
            return await save_each(db=db, rows=the_saison, save=strip, what="Season", clock="confirmation strip")

        async def strip_the_spielberichte() -> Saved[None]:
            """A transaction apart from the strip of the Spielbestätigungen, so neither failure holds the other."""

            async def strip(session: AsyncClientSession, _: Mapping[str, Any]) -> None:
                await strip_the_saisons_spielberichte(spielberichte_collection=spielberichte_collection, saison_id=saison_id, session=session)

            return await save_each(db=db, rows=the_saison, save=strip, what="Season", clock="report strip")

        async def strip_the_pictures() -> Saved[None]:
            """A transaction apart from the reports', so neither failure holds the other."""

            async def strip(session: AsyncClientSession, _: Mapping[str, Any]) -> None:
                await strip_the_saisons_pictures(pictures_collection=pictures_collection, saison_id=saison_id, session=session)

            return await save_each(db=db, rows=the_saison, save=strip, what="Season", clock="picture strip")

        async def delete_the_registration_links() -> Saved[None]:
            async def delete_them(session: AsyncClientSession, _: Mapping[str, Any]) -> None:
                await delete_many_from_db(collection=invitations_collection, db_filter={"saison_id": saison_id}, session=session)

            return await save_each(db=db, rows=the_saison, save=delete_them, what="Season", clock="registration link")

        steps: list[Callable[[], Awaitable[Saved[Any]]]] = (
            [clear_the_blocks, strip_the_spielbestaetigungen, strip_the_spielberichte, strip_the_pictures, delete_the_registration_links]
            if saison_id < oldest_kept
            # Never beside the blocks, which take the seats with them.
            else [clear_the_lapsed_seats]
        )

        swept: Saved[None] = Saved()
        for step in steps:
            saved = await step()
            swept.failed += saved.failed
            # The deadline cut it, and every later step would meet the same deadline.
            if saved.cut:
                swept.cut = True
                break

        return swept

    bans = await save_each(db=db, rows=[{"_id": "ban_list"}], save=lift_the_lapsed_bans, what="Ban list", clock="last day")
    # Every status: a `future` season's rows have clocks too.
    saisons = await pull_many_from_db(
        collection=saisons_collection, db_filter={}, projection=["_id"], sort_by=[("_id", ASCENDING)], limit=LIST_LIMIT_DEFAULT
    )
    walked = await pass_each(rows=saisons, run=sweep_one, what="Season", clock="retention")

    return FLSaisonRetentionResponse(failed=bans.failed + walked.failed)
