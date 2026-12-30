from collections.abc import Mapping, Sequence
from dataclasses import replace
from datetime import datetime
from typing import Any

from pymongo import ASCENDING, AsyncMongoClient
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.outbox.services import OwedMail, enqueue_mails
from app.api.spielbestaetigungen.crud import (
    ASKED_SPIEL_FIELDS,
    PassCollections,
    PassCount,
    anchor_the_schiedsrichter_told,
    anchor_the_spiele_acted_on,
    pull_junctions,
    pull_named_spiele,
)
from app.api.spielbestaetigungen.plan import SpielState, plan_of
from app.api.spielbestaetigungen.services import build_holding_filter, last_request_day
from app.api.spiele.schemas import team_id_of
from app.core import clock
from app.core.crud import patch_one_in_db, post_many_to_db, pull_whole_from_db
from app.core.transactions import Saved, save_each
from app.shared.schemas.literals import SIDES

# What a plan reads of a row, as an allow-list: no reason a party typed. An unanswered row then holds no `answer` at all.
ROW_FIELDS = ["saison_id", "spiel_id", "party", "ansetzung", "deadline", "asked_at", "reminded_at", "answer.kind", "closed", "told"]


async def settle_spiele(*, db: AsyncMongoClient, collections: PassCollections, saison_id: str, now: datetime) -> Saved[PassCount]:
    """Every fixture of the season a party may be owed a word about, soonest first, each in a transaction of its own."""

    spielbestaetigungen = collections.spielbestaetigungen_collection
    asked = await spielbestaetigungen.distinct("spiel_id", {"saison_id": saison_id})
    held = await spielbestaetigungen.distinct("spiel_id", {"saison_id": saison_id, **build_holding_filter()})
    spiele = await pull_whole_from_db(
        collection=collections.spiele_collection,
        db_filter=build_settle_filter(saison_id=saison_id, today=clock.german_day(now), asked=asked, held=held),
        sort_by=[("date", ASCENDING), ("time", ASCENDING), ("_id", ASCENDING)],
        projection=["_id"],
    )

    async def settle_one(session: AsyncClientSession, listed: Mapping[str, Any]) -> PassCount:
        return await settle_spiel(collections=collections, spiel_id=listed["_id"], now=now, session=session)

    return await save_each(db=db, rows=spiele, save=settle_one, what="Confirmation", clock="settle")


def build_settle_filter(*, saison_id: str, today: str, asked: Sequence[Any], held: Sequence[Any]) -> dict[str, Any]:
    """The fixtures a plan may write about: one holding a question, one asked about and not gone by, and one inside the window."""

    return {
        "saison_id": saison_id,
        "$or": [
            {"_id": {"$in": list(held)}},
            {"_id": {"$in": list(asked)}, "$or": [{"date": None}, {"date": {"$gte": today}}]},
            {"date": {"$gte": today, "$lte": last_request_day(today=today)}},
        ],
    }


async def settle_spiel(*, collections: PassCollections, spiel_id: Any, now: datetime, session: AsyncClientSession) -> PassCount:
    """Read one fixture whole, and write what its plan closes, asks and tells."""

    state = await _pull_state(collections=collections, spiel_id=spiel_id, now=now, session=session)
    if state is None:
        return PassCount()
    plan = plan_of(state)
    if not plan.inserts and not plan.changes:
        return PassCount()

    # Ahead of the writes: the fixture and the referees judged, so one moved, erased or re-addressed since conflicts with
    # this write rather than a mail telling the slot or the mailbox it left.
    await anchor_the_spiele_acted_on(spiele_collection=collections.spiele_collection, spiel_ids=[spiel_id], session=session)
    await anchor_the_schiedsrichter_told(
        schiedsrichter_collection=collections.schiedsrichter_collection,
        schiedsrichter_ids=sorted(state.schiedsrichter, key=str),
        session=session,
    )

    for row_id, fields in plan.changes.items():
        await patch_one_in_db(
            collection=collections.spielbestaetigungen_collection, db_filter={"_id": row_id}, update={"$set": fields}, session=session
        )
    if plan.inserts:
        await post_many_to_db(collection=collections.spielbestaetigungen_collection, documents=plan.inserts, session=session)
    await enqueue_mails(outbox_collection=collections.outbox_collection, session=session, mails=plan.mails, now=now)

    return PassCount(closed=plan.closed, asked=plan.asked, reminded=plan.reminded, mails=len(plan.mails))


async def owe_the_undraw_notices_in_session(
    *, collections: PassCollections, saison_id: str, now: datetime, session: AsyncClientSession
) -> None:
    """Tell each party told of a match still to come that it no longer holds, on the rows as they stand before the undraw deletes them."""

    told = {"saison_id": saison_id, "told": {"$ne": None}}
    asked = await collections.spielbestaetigungen_collection.distinct("spiel_id", told, session=session)
    mails: list[OwedMail] = []
    told_schiedsrichter: set[Any] = set()
    for spiel_id in asked:
        state = await _pull_state(collections=collections, spiel_id=spiel_id, now=now, session=session)
        if state is None:
            continue
        # The fixture as the undraw leaves it: nobody's, on no day. Each side keeps its name, which a notice of a replaced club reads.
        sides = {side: {"team_id": None, "name": (state.spiel.get(side) or {}).get("name", "")} for side in SIDES}
        gone = {**state.spiel, **sides, "schiedsrichter": None, "spielort": None, "date": None, "time": None}
        mails += plan_of(replace(state, spiel=gone)).mails
        told_schiedsrichter |= set(state.schiedsrichter)

    # So a referee erased or re-addressed since conflicts with this write, as in the pass.
    if told_schiedsrichter:
        await anchor_the_schiedsrichter_told(
            schiedsrichter_collection=collections.schiedsrichter_collection,
            schiedsrichter_ids=sorted(told_schiedsrichter, key=str),
            session=session,
        )
    await enqueue_mails(outbox_collection=collections.outbox_collection, session=session, mails=mails, now=now)


async def _pull_state(*, collections: PassCollections, spiel_id: Any, now: datetime, session: AsyncClientSession) -> SpielState | None:
    """The fixture with its rows, clubs and referees as this transaction reads them, `None` where an undraw removed it."""

    found = await pull_named_spiele(
        spiele_collection=collections.spiele_collection,
        db_filter={"_id": spiel_id},
        projection={**ASKED_SPIEL_FIELDS, "saison_id": 1},
        session=session,
    )
    if not found:
        return None
    spiel = found[0]

    # Whole: a cut read would mint a second row for a party that already answered.
    rows = await pull_whole_from_db(
        collection=collections.spielbestaetigungen_collection,
        db_filter={"saison_id": spiel["saison_id"], "spiel_id": spiel_id},
        sort_by=[("_id", ASCENDING)],
        projection=ROW_FIELDS,
        session=session,
    )
    slots = [row["ansetzung"] for row in rows] + [row["told"]["ansetzung"] for row in rows if row.get("told") is not None]
    junctions = await pull_junctions(
        saison_teams_collection=collections.saison_teams_collection,
        saison_id=spiel["saison_id"],
        team_ids=[*(team_id_of(spiel, side) for side in SIDES), *(slot[key] for slot in slots for key in ("team1_id", "team2_id"))],
        session=session,
    )

    booked = (spiel.get("schiedsrichter") or {}).get("schiedsrichter_id")
    named = {booked, *(row["party"].get("schiedsrichter_id") for row in rows)} - {None}
    schiedsrichter = await pull_whole_from_db(
        collection=collections.schiedsrichter_collection,
        db_filter={"_id": {"$in": sorted(named, key=str)}},
        projection=["kontakt.email"],
        session=session,
    )

    return SpielState(
        spiel=spiel,
        rows=rows,
        junctions=junctions,
        schiedsrichter={record["_id"]: record["kontakt"]["email"] for record in schiedsrichter},
        now=now,
    )
