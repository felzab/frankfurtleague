from typing import Annotated

from fastapi import APIRouter, Query
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.grants.guard import ADMIN_TIER
from app.api.spielberichte.crud import set_aside_a_differing_bericht
from app.api.spiele.crud import save_spiel_in_session
from app.api.spiele.editor import FLSpieleAdminSingleResponse, read_spiel_editor
from app.api.spiele.schemas import (
    FLPatchSpielDataPayload,
    FLPatchSpielDataResponse,
)
from app.api.spiele.services import (
    build_spiele_pipeline,
)
from app.api.spieltage.schemas import FLSpieleSpielplanAdminResponse
from app.api.spieltage.services import build_admin_spielplan, first_open_spieltag_id
from app.core.collections import Collection
from app.core.concurrency import concurrently
from app.core.crud import aggregate_many_from_db, pull_many_from_db, pull_one_from_db
from app.core.dependencies import GermanyNow, ReadDb, WriteDb
from app.core.routing import by_id
from app.core.transactions import transact
from app.shared.schemas.bounds import LIST_LIMIT_DEFAULT
from app.shared.schemas.custom import CustomObjectId

router = APIRouter(
    prefix="/spiele",
    dependencies=ADMIN_TIER,
)


@router.get(
    "",
    summary="One Saison's Spiele by matchday, for the admin Spiele list",
)
async def get_spiele_spielplan(
    saison_id: Annotated[str, Query(description="The season whose matchdays and knockout rounds the list shows")],
    db: ReadDb,
) -> FLSpieleSpielplanAdminResponse:
    """Every matchday and knockout round of one season, a planned one included, its matches in the admin shape, in play order.

    `current_spieltag_id` is the matchday to open on: the first holding a match still to be played, else the last.
    """

    saison_raw, spieltage_raw, spiele_raw = await concurrently(
        pull_one_from_db(collection=db[Collection.SAISONS], db_filter={"_id": saison_id}, projection=["status"]),
        pull_many_from_db(collection=db[Collection.SPIELTAGE], db_filter={"saison_id": saison_id}, limit=LIST_LIMIT_DEFAULT),
        aggregate_many_from_db(collection=db[Collection.SPIELE], pipeline=build_spiele_pipeline(db_filter={"saison_id": saison_id})),
    )

    spieltage = build_admin_spielplan(spieltage_raw, spiele_raw)

    return FLSpieleSpielplanAdminResponse(
        spieltage=spieltage, current_spieltag_id=first_open_spieltag_id(spieltage, saison_status=saison_raw["status"])
    )


@router.get(
    by_id("spiel_id"),
    summary="One Spiel and all the match editor offers and shows beside it",
)
async def get_spiel_admin(spiel_id: CustomObjectId, db: ReadDb, germany_now: GermanyNow) -> FLSpieleAdminSingleResponse:
    """The match editor's one read: the fixture in the admin shape, money and `version` included, and its season's status.

    Beside it come the venues and referees to book, the clubs a knockout fixture may field, the fixture's report,
    confirmation rows, line-up counts and pictures, and whom no picture may show.
    """

    return await read_spiel_editor(spiel_id=spiel_id, db=db, now=germany_now)


@router.patch(
    by_id("spiel_id"),
    summary="Update a Spiel",
)
async def patch_spiel(
    spiel_id: CustomObjectId,
    spiel_data: FLPatchSpielDataPayload,
    db: WriteDb,
    germany_now: GermanyNow,
    adopts_bericht: Annotated[
        int | None,
        Query(ge=0, description="The `version` of the fixture's Spielbericht the editor was seeded from, to stamp it adopted"),
    ] = None,
    shows_bericht: Annotated[
        int | None,
        Query(
            ge=0,
            description=(
                "The `version` of the fixture's Spielbericht the editor showed, to set it aside where the result differs while it"
                " still stands at that version, so a correction sent since stays open"
            ),
        ),
    ] = None,
) -> FLPatchSpielDataResponse:
    """Save one Spiel wholesale and resolve the season's bracket, answering every fixture the save moved beyond it.

    A change to who plays a later match is refused while that match's result stands.
    """

    async def write_and_resolve_the_bracket(session: AsyncClientSession) -> FLPatchSpielDataResponse:
        saved = await save_spiel_in_session(
            spiel_id=spiel_id, payload=spiel_data, db=db, adopts_bericht=adopts_bericht, now=germany_now, session=session
        )
        # The administrator's save decides the report it disagrees with, so the report leaves the open work.
        if shows_bericht is not None:
            await set_aside_a_differing_bericht(db=db, spiel_id=spiel_id, version=shows_bericht, session=session)
        return saved

    # `transact` rather than a bare `start_transaction`: two saves in one season can
    # write-conflict on the same advanced fixture.
    return await transact(db, write_and_resolve_the_bracket)
