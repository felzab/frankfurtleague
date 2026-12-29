from collections.abc import Mapping
from typing import Any

from fastapi import APIRouter
from pymongo import ASCENDING

from app.api.spielbestaetigungen.crud import PassCount, PassHandles
from app.api.spielbestaetigungen.reminders import remind_aufstellungen, remind_schiedsrichter
from app.api.spielbestaetigungen.schemas import FLSpielbestaetigungSweepResponse
from app.api.spielbestaetigungen.settle import settle_spiele
from app.core.crud import pull_many_from_db
from app.core.dependencies import DBClient, GermanyNow, SaisonsCollection
from app.core.middlewares import PASS
from app.core.security import SYSTEM_TIER
from app.core.transactions import Saved, pass_each
from app.shared.schemas.bounds import LIST_LIMIT_DEFAULT

# System tier: the timer holds no session.
router = APIRouter(
    prefix="/spielbestaetigungen",
    dependencies=SYSTEM_TIER,
)


@router.post(
    "/sweep",
    summary="Run every running season's fixture confirmation pass",
    openapi_extra=PASS,
)
async def sweep_spielbestaetigungen(
    collections: PassHandles, saisons_collection: SaisonsCollection, db: DBClient, germany_now: GermanyNow
) -> FLSpielbestaetigungSweepResponse:
    """Ask each running season's parties about their fixtures, tell each one what has changed since it was last told, and send the reminders.

    Each fixture is saved by itself, one that fails passed over and counted in `failed`, and those the call's deadline
    leaves stay due for the next pass.
    """

    async def sweep_one(saison_raw: Mapping[str, Any]) -> Saved[PassCount]:
        walked: Saved[PassCount] = Saved()
        for step in (settle_spiele, remind_aufstellungen, remind_schiedsrichter):
            saved = await step(db=db, collections=collections, saison_id=str(saison_raw["_id"]), now=germany_now)
            walked.answers += saved.answers
            walked.failed += saved.failed
            # The deadline cut this step, and every later one would meet it too.
            if saved.cut:
                walked.cut = True
                break

        return walked

    saisons = await pull_many_from_db(
        collection=saisons_collection,
        db_filter={"status": "active"},
        projection=["status"],
        sort_by=[("_id", ASCENDING)],
        limit=LIST_LIMIT_DEFAULT,
    )
    walked = await pass_each(rows=saisons, run=sweep_one, what="Season", clock="confirmation")

    return FLSpielbestaetigungSweepResponse(
        closed=sum(count.closed for count in walked.answers),
        asked=sum(count.asked for count in walked.answers),
        reminded=sum(count.reminded for count in walked.answers),
        mails=sum(count.mails for count in walked.answers),
        failed=walked.failed,
    )
