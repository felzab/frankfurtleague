from collections.abc import Awaitable, Callable, Mapping
from typing import Any

from fastapi import APIRouter
from pymongo import ASCENDING
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.registrierungen.reminders import remind_the_teams
from app.api.registrierungen.services import build_decline_filter, build_unconfirmed_filter, build_undecided_filter
from app.core.crud import delete_many_from_db, pull_many_from_db
from app.core.dependencies import (
    DBClient,
    GermanDay,
    GermanyNow,
    OutboxCollection,
    RegistrierungenCollection,
    SaisonsCollection,
    SaisonTeamsCollection,
)
from app.core.middlewares import PASS
from app.core.recording import ACT_BY_SYSTEM, record_act
from app.core.security import SYSTEM_TIER
from app.core.transactions import Saved, pass_each, save_each
from app.shared.retention import saison_is_over
from app.shared.schemas.bounds import LIST_LIMIT_DEFAULT
from app.shared.schemas.responses import FLSaisonRetentionResponse

# System tier: this pass holds no session, so `bind_actor` would refuse it.
router = APIRouter(prefix="/registrierungen", dependencies=SYSTEM_TIER)


@router.post(
    "/sweep",
    summary="Run every season's registration clocks",
    openapi_extra=PASS,
)
async def sweep_registrierungen(
    registrierungen_collection: RegistrierungenCollection,
    saisons_collection: SaisonsCollection,
    saison_teams_collection: SaisonTeamsCollection,
    outbox_collection: OutboxCollection,
    db: DBClient,
    today: GermanDay,
    germany_now: GermanyNow,
) -> FLSaisonRetentionResponse:
    """Erase each season's due registrations, as of today in Europe/Berlin, and remind the teams a pupil waits on.

    A declined one goes once its wait after the decision has run out, an unconfirmed one past its deadline, and every one
    still undecided once the season is `past` or its year over; a clock whose erasure fails is counted in `failed` and met again next pass.
    """

    async def sweep_one(saison_raw: Mapping[str, Any]) -> Saved[int]:
        saison_id = str(saison_raw["_id"])
        # The walk's own read carries the status: this season's own end is a clock.
        saison_status = saison_raw.get("status")

        async def erase(ids: list[Any], session: AsyncClientSession) -> int:
            """Registrations gone with their one row, in their own transaction, so no deletion stands without its row."""

            result = await delete_many_from_db(
                collection=registrierungen_collection, db_filter={"saison_id": saison_id, "_id": {"$in": ids}}, session=session
            )
            if result.deleted_count:
                await record_act(
                    collection=registrierungen_collection,
                    action="retention.registrierungen",
                    by=ACT_BY_SYSTEM,
                    saison_id=saison_id,
                    count=result.deleted_count,
                    session=session,
                )

            return result.deleted_count

        # Each clock is one write rather than one a row: no validator guards what it deletes and no unique index the rows it
        # takes, so no row can fail alone, and a delete that fails leaves every row due and is logged under the season.
        def clock_of(db_filter: Mapping[str, Any]) -> Callable[[AsyncClientSession, Mapping[str, Any]], Awaitable[int]]:
            """A clock's one transaction: one read's worth of the rows its filter selects, erased in one write, the rest the next pass's."""

            async def erase_the_due(session: AsyncClientSession, _: Mapping[str, Any]) -> int:
                rows = await pull_many_from_db(
                    collection=registrierungen_collection, db_filter=db_filter, projection=["_id"], limit=LIST_LIMIT_DEFAULT, session=session
                )

                return await erase([row["_id"] for row in rows], session) if rows else 0

            return erase_the_due

        steps = [("decline", clock_of(build_decline_filter(saison_id=saison_id, today=today)))]
        # The season's end takes every row the deadline clock reads, whatever the pupil answered: no admission is taken for a
        # season that is over.
        if saison_status == "past" or saison_is_over(saison_id, today):
            steps.append(("season's end", clock_of(build_undecided_filter(saison_id=saison_id))))
        else:
            steps.append(("deadline", clock_of(build_unconfirmed_filter(saison_id=saison_id, today=today))))

        swept: Saved[int] = Saved()
        for clock, erase_the_due in steps:
            saved = await save_each(db=db, rows=[{"_id": saison_id}], save=erase_the_due, what="Season", clock=clock)
            swept.failed += saved.failed
            # The deadline cut it, and the next clock would meet the same deadline.
            if saved.cut:
                swept.cut = True
                return swept

        # Only a running season's teams admit anybody.
        if saison_status == "active":
            reminded = await remind_the_teams(
                db=db,
                registrierungen_collection=registrierungen_collection,
                saison_teams_collection=saison_teams_collection,
                outbox_collection=outbox_collection,
                saison_id=saison_id,
                now=germany_now,
            )
            swept.failed += reminded.failed
            swept.cut = reminded.cut

        return swept

    # Every status: a registration is taken for a season still to come.
    saisons = await pull_many_from_db(
        collection=saisons_collection, db_filter={}, projection=["status"], sort_by=[("_id", ASCENDING)], limit=LIST_LIMIT_DEFAULT
    )
    walked = await pass_each(rows=saisons, run=sweep_one, what="Season", clock="registration")

    return FLSaisonRetentionResponse(failed=walked.failed)
