from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Query
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.grants.guard import ADMIN_TIER
from app.api.outbox.services import enqueue_mails
from app.api.spielbestaetigungen.crud import JUDGED_SPIEL_FIELDS, anchor_the_referees_told, pull_named_spiele
from app.api.spielbestaetigungen.services import build_call_off_told_filter, reinstated_mails_of, reinstated_notice_of
from app.api.spiele.crud import (
    SpielSaveCollections,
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
from app.api.spieltage.services import build_admin_spielplan, current_spieltag_id
from app.core.collections import Collection
from app.core.concurrency import concurrently
from app.core.crud import aggregate_many_from_db, pull_many_from_db, pull_one_from_db, pull_whole_from_db
from app.core.dependencies import (
    AufstellungenReadCollection,
    DBClient,
    GermanyNow,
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
from app.core.readonly import ReadCollection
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
    """
    Every matchday and knockout round of one season, a planned one included, its matches in the admin shape, in play order.

    `current_spieltag_id` is the matchday to open on: the first holding a match still to be played, else the last.
    """

    saison_raw, spieltage_raw, spiele_raw = await concurrently(
        pull_one_from_db(collection=saisons_collection, db_filter={"_id": saison_id}, projection=["status"]),
        pull_many_from_db(collection=spieltage_collection, db_filter={"saison_id": saison_id}, limit=LIST_LIMIT_DEFAULT),
        aggregate_many_from_db(collection=spiele_collection, pipeline=build_spiele_pipeline(db_filter={"saison_id": saison_id})),
    )

    spieltage = build_admin_spielplan(spieltage_raw, spiele_raw)

    return FLSpieleSpielplanAdminResponse(
        spieltage=spieltage, current_spieltag_id=current_spieltag_id(spieltage, saison_status=saison_raw["status"])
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
    germany_now: GermanyNow,
) -> FLSpieleAdminSingleResponse:
    """
    The match editor's one read: the fixture in the admin shape, money and `version` included, and its season's status.

    Beside it come the venues and referees to book, the clubs a knockout fixture may field, and the fixture's report,
    confirmation rows and line-up counts.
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
    # Read on a `dry_run`, for whom the confirmation pass would mail of the save, and by a save lifting a call-off, for
    # the rows its notices were about.
    spielbestaetigungen_collection: SpielbestaetigungenReadCollection,
    session: SnapshotSession,
    germany_now: GermanyNow,
    adopts_bericht: Annotated[
        int | None,
        Query(ge=0, description="The `version` of the fixture's Spielbericht the editor was seeded from, to stamp it adopted"),
    ] = None,
    dry_run: Annotated[bool, Query(description="Report what this payload would move and destroy, and write nothing")] = False,
) -> FLPatchSpielDataResponse:
    """
    Save one Spiel wholesale and resolve the season's bracket, answering every fixture the save moved beyond it.

    A save storing what stands, where the bracket's resolution would move nothing either, writes no fixture and raises
    no `version`: with `adopts_bericht` it stamps the Spielbericht alone, and it is refused where that stamp matches
    nothing. A `dry_run` writes nothing and answers the same report, with the parties the confirmation pass would mail and the
    later results the save would delete, which the save's `voided_ergebnisse` must name back. A save lifting a call-off
    owes each mailbox the call-off told the notice that the match takes place after all.
    """

    if dry_run:
        return await preview_spiel_save(
            spiel_id=spiel_id,
            payload=spiel_data,
            collections=collections,
            spielbestaetigungen_collection=spielbestaetigungen_collection,
            now=germany_now,
            session=session,
        )

    async def write_and_resolve_the_bracket(session: AsyncClientSession) -> FLPatchSpielDataResponse:
        # Ahead of the save, which writes over it: whether the fixture stood called off.
        stored = await pull_one_from_db(
            collection=collections.spiele_collection, db_filter={"_id": spiel_id}, projection=["sonderereignis"], session=session
        )
        saved = await save_spiel_in_session(
            spiel_id=spiel_id, payload=spiel_data, collections=collections, adopts_bericht=adopts_bericht, now=germany_now, session=session
        )
        if stored.get("sonderereignis") is not None:
            await _tell_a_lifted_call_off(
                spiel_id=spiel_id,
                collections=collections,
                spielbestaetigungen_collection=spielbestaetigungen_collection,
                now=germany_now,
                session=session,
            )

        return saved

    # `transact` rather than a bare `start_transaction`: two saves in one season can
    # write-conflict on the same advanced fixture.
    return await transact(db, write_and_resolve_the_bracket)


async def _tell_a_lifted_call_off(
    *,
    spiel_id: CustomObjectId,
    collections: SpielSaveCollections,
    spielbestaetigungen_collection: ReadCollection,
    now: datetime,
    session: AsyncClientSession,
) -> None:
    """Owe every mailbox a call-off of this fixture told the notice that it takes place after all, where the save lifted it.

    The call-off closed the rows it told about, and the mint asks nobody about a fixture on its own day, so this save is
    the one write left to tell them. Only those the call-off told, read off its own mails: a seat filled since was told
    nothing, and is asked by the mint where the fixture's day is still ahead.
    """

    found = await pull_named_spiele(
        spiele_collection=collections.spiele_collection, db_filter={"_id": spiel_id}, projection=JUDGED_SPIEL_FIELDS, session=session
    )
    if found[0].get("sonderereignis") is not None or (data := reinstated_notice_of(found[0], now=now)) is None:
        return

    rows = await pull_whole_from_db(
        collection=spielbestaetigungen_collection,
        db_filter={"spiel_id": spiel_id, "closed.reason": "cancelled"},
        projection={"_id": 1, "party": 1},
        session=session,
    )
    if not rows:
        return

    # The fixtures' own database handle, as `record_act` reaches the action log, so the save takes no dependency of its own.
    outbox_collection = collections.spiele_collection.database[Collection.OUTBOX]
    told = await pull_whole_from_db(
        collection=outbox_collection,
        db_filter=build_call_off_told_filter([row["_id"] for row in rows]),
        projection={"_id": 0, "to": 1, "reference": 1, "team": 1},
        session=session,
    )
    parties = {row["_id"]: row["party"] for row in rows}
    told_parties = [parties[notice["reference"]["id"]] for notice in told]
    referee_ids = sorted({party["schiedsrichter_id"] for party in told_parties if party["kind"] == "schiedsrichter"}, key=str)
    referee_addresses: dict[Any, str] = {}
    if referee_ids:
        referees = await pull_whole_from_db(
            collection=collections.schiedsrichter_collection,
            db_filter={"_id": {"$in": referee_ids}},
            projection=["kontakt.email"],
            session=session,
        )
        referee_addresses = {referee["_id"]: referee["kontakt"]["email"] for referee in referees}
        # The referees whose addresses were read, so an erasure or an address moved beside this save conflicts with it
        # rather than leaving the address it left told.
        await anchor_the_referees_told(
            schiedsrichter_collection=collections.schiedsrichter_collection, schiedsrichter_ids=referee_ids, session=session
        )

    mails = reinstated_mails_of(told=told, parties=parties, referee_addresses=referee_addresses, data=data)
    await enqueue_mails(outbox_collection=outbox_collection, session=session, mails=mails, now=now)
