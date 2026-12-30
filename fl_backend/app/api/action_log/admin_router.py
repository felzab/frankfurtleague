from fastapi import APIRouter
from pymongo import DESCENDING

from app.api.action_log.schemas import FLActionLogByOptionsResponse, FLActionLogFilterPayload, FLActionLogListResponse
from app.api.action_log.services import LICENCE_LOOK, build_action_log_query, build_schiedsrichter_named_query
from app.api.grants.guard import ADMIN_TIER
from app.core.collections import Collection
from app.core.crud import pull_many_from_db
from app.core.dependencies import ReadDb
from app.core.routing import SAFE
from app.shared.folding import name_of
from app.shared.schemas.bounds import ACTION_LOG_PAGE_SIZE, LIST_LIMIT_DEFAULT

router = APIRouter(
    prefix="/action_log",
    dependencies=ADMIN_TIER,
)


# A POST that reads: `by` is an address and `q` whatever was typed, and a query string stands on every `http.answered`
# log line, where the log's scrubber reads no `%40`.
@router.post("/view", summary="List recorded acts", openapi_extra=SAFE)
async def get_action_log(db: ReadDb, filters: FLActionLogFilterPayload) -> FLActionLogListResponse:
    """The newest 50 acts the filters keep, starting after `cursor` where one is given."""

    named = (
        await pull_many_from_db(
            collection=db[Collection.SCHIEDSRICHTER],
            db_filter=build_schiedsrichter_named_query(filters.q),
            projection=["_id"],
            limit=LIST_LIMIT_DEFAULT,
        )
        if filters.q
        else []
    )
    # Paged by a range over `_id` rather than a skip, so no row repeats or drops at a seam, and one past the page costs no count.
    read = await pull_many_from_db(
        collection=db[Collection.ACTION_LOG],
        db_filter=build_action_log_query(filters, named=[row["_id"] for row in named]),
        limit=ACTION_LOG_PAGE_SIZE + 1,
        sort_by=[("_id", DESCENDING)],
    )
    served = read[:ACTION_LOG_PAGE_SIZE]
    looks = {row["_id"]: row["record_id"] for row in served if row["action"] == LICENCE_LOOK}
    seen = await pull_many_from_db(
        collection=db[Collection.SCHIEDSRICHTER],
        db_filter={"_id": {"$in": list(looks.values())}},
        projection=["first_name", "last_name", "kontakt.email"],
        limit=ACTION_LOG_PAGE_SIZE,
    )
    names = {row["_id"]: name_of(row) or row["kontakt"]["email"] for row in seen}
    rows = [{**row, "schiedsrichter": names.get(looks.get(row["_id"]))} for row in served]

    return FLActionLogListResponse.model_validate(
        {"action_log": rows, "cursor": served[-1]["_id"] if len(read) > ACTION_LOG_PAGE_SIZE else None}
    )


# A read of its own rather than a field of every page: a later page needs no options, and a chosen „Wer“ needs them
# before its one filtered read.
@router.get("/by_options", summary="List who acted in the log")
async def get_action_log_by_options(db: ReadDb) -> FLActionLogByOptionsResponse:
    """Every value `by` holds across the whole log, the who filter's options."""

    return FLActionLogByOptionsResponse(by_options=sorted(await db[Collection.ACTION_LOG].distinct("by")))
