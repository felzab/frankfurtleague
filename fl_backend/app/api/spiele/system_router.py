from typing import Final

from fastapi import APIRouter

from app.api.spiele.schemas import FLSpielAnnouncement, FLSpielAnnouncementSpielort, FLSpielAnnouncementsResponse, FLSpielJoinedListAdapter
from app.api.spiele.services import build_spiele_pipeline
from app.core.clock import days_after, german_instant
from app.core.collections import Collection
from app.core.crud import aggregate_many_from_db, pull_whole_from_db
from app.core.dependencies import GermanDay, ReadDb
from app.core.security import SYSTEM_TIER

# System tier: the hourly pass that announces the fixtures holds no session.
router = APIRouter(
    prefix="/spiele",
    dependencies=SYSTEM_TIER,
)

# A match nobody turned up to is often entered only days after it, and the shop lists an event for two weeks after its start.
ANNOUNCED_DAYS_AFTER: Final = 13


@router.get(
    "/announcements",
    summary="The running season's Spiele as a ticket shop announces them",
)
async def get_announcements(db: ReadDb, today: GermanDay) -> FLSpielAnnouncementsResponse:
    """Every match of the running season still to come, undated ones included, and those of the last 13 days.

    Each holds its two teams, its kick-off as an instant once day and time are set, its ground with the address, and
    what befell it, and nothing about a person.
    """

    running = await pull_whole_from_db(collection=db[Collection.SAISONS], db_filter={"status": "active"}, projection=["_id"])
    since = days_after(day=today, days=-ANNOUNCED_DAYS_AFTER)
    spiele = FLSpielJoinedListAdapter.validate_python(
        await aggregate_many_from_db(
            collection=db[Collection.SPIELE],
            pipeline=build_spiele_pipeline(
                db_filter={
                    "saison_id": {"$in": [saison["_id"] for saison in running]},
                    "$or": [{"date": None}, {"date": {"$gte": since}}],
                },
                sort_by=[("saison_id", 1), ("spiel_nr", 1)],
            ),
        )
    )
    spielorte = {
        spielort["_id"]: FLSpielAnnouncementSpielort.model_validate(spielort)
        for spielort in await pull_whole_from_db(
            collection=db[Collection.SPIELORTE],
            db_filter={"_id": {"$in": list({spiel.spielort.spielort_id for spiel in spiele if spiel.spielort is not None})}},
            projection=["name", "address"],
        )
    }

    return FLSpielAnnouncementsResponse(
        spiele=[
            FLSpielAnnouncement(
                id=spiel.id,
                saison_id=spiel.saison_id,
                spiel_nr=spiel.spiel_nr,
                saison_phase=spiel.saison_phase,
                for_third_place=spiel.for_third_place,
                team1=None if spiel.team1 is None else spiel.team1.name,
                team2=None if spiel.team2 is None else spiel.team2.name,
                start=None if spiel.date is None or spiel.time is None else german_instant(spiel.date, spiel.time),
                spielort=None if spiel.spielort is None else spielorte[spiel.spielort.spielort_id],
                sonderereignis=spiel.sonderereignis,
            )
            for spiel in spiele
        ]
    )
