from typing import Annotated

from fastapi import APIRouter, Query
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.grants.guard import ADMIN_TIER
from app.api.spielberichte.crud import set_aside_a_differing_bericht
from app.api.spiele.crud import (
    SpielSaveHandles,
    preview_spiel_save,
    save_spiel_in_session,
)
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
from app.core.concurrency import concurrently
from app.core.crud import aggregate_many_from_db, pull_many_from_db, pull_one_from_db
from app.core.dependencies import (
    AufstellungenReadCollection,
    DBClient,
    GermanyNow,
    PicturesReadCollection,
    SaisonSpielerReadCollection,
    SaisonsReadCollection,
    SaisonTeamsReadCollection,
    SchiedsrichterReadCollection,
    SnapshotSession,
    SpielberichteReadCollection,
    SpielbestaetigungenReadCollection,
    SpieleReadCollection,
    SpielerReadCollection,
    SpielorteReadCollection,
    SpieltageReadCollection,
)
from app.core.routing import SAFE_WHEN, by_id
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
    saisons_collection: SaisonsReadCollection,
    spieltage_collection: SpieltageReadCollection,
    spiele_collection: SpieleReadCollection,
) -> FLSpieleSpielplanAdminResponse:
    """Every matchday and knockout round of one season, a planned one included, its matches in the admin shape, in play order.

    `current_spieltag_id` is the matchday to open on: the first holding a match still to be played, else the last.
    """

    saison_raw, spieltage_raw, spiele_raw = await concurrently(
        pull_one_from_db(collection=saisons_collection, db_filter={"_id": saison_id}, projection=["status"]),
        pull_many_from_db(collection=spieltage_collection, db_filter={"saison_id": saison_id}, limit=LIST_LIMIT_DEFAULT),
        aggregate_many_from_db(collection=spiele_collection, pipeline=build_spiele_pipeline(db_filter={"saison_id": saison_id})),
    )

    spieltage = build_admin_spielplan(spieltage_raw, spiele_raw)

    return FLSpieleSpielplanAdminResponse(
        spieltage=spieltage, current_spieltag_id=first_open_spieltag_id(spieltage, saison_status=saison_raw["status"])
    )


@router.get(
    by_id("spiel_id"),
    summary="One Spiel and all the match editor offers and shows beside it",
)
async def get_spiel_admin(
    spiel_id: CustomObjectId,
    spiele_collection: SpieleReadCollection,
    saisons_collection: SaisonsReadCollection,
    spielorte_collection: SpielorteReadCollection,
    schiedsrichter_collection: SchiedsrichterReadCollection,
    spieler_collection: SpielerReadCollection,
    spielberichte_collection: SpielberichteReadCollection,
    spielbestaetigungen_collection: SpielbestaetigungenReadCollection,
    saison_teams_collection: SaisonTeamsReadCollection,
    aufstellungen_collection: AufstellungenReadCollection,
    saison_spieler_collection: SaisonSpielerReadCollection,
    pictures_collection: PicturesReadCollection,
    germany_now: GermanyNow,
) -> FLSpieleAdminSingleResponse:
    """The match editor's one read: the fixture in the admin shape, money and `version` included, and its season's status.

    Beside it come the venues and referees to book, the clubs a knockout fixture may field, the fixture's report,
    confirmation rows, line-up counts and pictures, and whom no picture may show.
    """

    return await read_spiel_editor(
        spiel_id=spiel_id,
        spiele_collection=spiele_collection,
        saisons_collection=saisons_collection,
        spielorte_collection=spielorte_collection,
        schiedsrichter_collection=schiedsrichter_collection,
        spieler_collection=spieler_collection,
        spielberichte_collection=spielberichte_collection,
        spielbestaetigungen_collection=spielbestaetigungen_collection,
        saison_teams_collection=saison_teams_collection,
        aufstellungen_collection=aufstellungen_collection,
        saison_spieler_collection=saison_spieler_collection,
        pictures_collection=pictures_collection,
        now=germany_now,
    )


@router.patch(
    by_id("spiel_id"),
    summary="Update a Spiel",
    openapi_extra=SAFE_WHEN,
)
async def patch_spiel(
    spiel_id: CustomObjectId,
    spiel_data: FLPatchSpielDataPayload,
    db: DBClient,
    collections: SpielSaveHandles,
    session: SnapshotSession,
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
    dry_run: Annotated[bool, Query(description="Report what this payload would move and destroy, and write nothing")] = False,
) -> FLPatchSpielDataResponse:
    """Save one Spiel wholesale and resolve the season's bracket, answering every fixture the save moved beyond it.

    A save moving nothing writes no fixture and raises no `version`, with `adopts_bericht` stamping the Spielbericht alone
    and refused where that stamp matches nothing. A save lifting a call-off tells each party the call-off told, still the
    fixture's, at its address as it stands, that the match takes place after all. Until a pass asks those parties afresh,
    or, from the fixture's day on, the parties a pass told of a move, each later change of the fixture, by this save or
    as another fixture's save rewrites it, tells each of them what the pass would tell a party still asked about the slot
    the fixture stood at: that it moved, that it is off, or, to a referee taken off it, that the booking is lifted. A
    `dry_run` writes nothing and answers the same report, with the later results it would delete, which the save's
    `voided_ergebnisse` must name back.
    """

    if dry_run:
        return await preview_spiel_save(spiel_id=spiel_id, payload=spiel_data, collections=collections, now=germany_now, session=session)

    async def write_and_resolve_the_bracket(session: AsyncClientSession) -> FLPatchSpielDataResponse:
        saved = await save_spiel_in_session(
            spiel_id=spiel_id, payload=spiel_data, collections=collections, adopts_bericht=adopts_bericht, now=germany_now, session=session
        )
        # The administrator's save decides the report it disagrees with, so the report leaves the open work.
        if shows_bericht is not None:
            await set_aside_a_differing_bericht(
                spiele_collection=collections.spiele_collection,
                spielberichte_collection=collections.spielberichte_collection,
                spiel_id=spiel_id,
                version=shows_bericht,
                session=session,
            )
        return saved

    # `transact` rather than a bare `start_transaction`: two saves in one season can
    # write-conflict on the same advanced fixture.
    return await transact(db, write_and_resolve_the_bracket)
