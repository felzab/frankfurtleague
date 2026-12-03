from collections.abc import Collection, Iterable, Mapping
from typing import Any, NamedTuple

from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.bewerbungen.services import form_window_state, saison_takes_bewerbungen
from app.api.saisons.schemas import FIRST_SAISON_RULES, FLSaisonRules
from app.api.saisons.services import next_saison_id
from app.api.spiele.schemas import FLSpielJoinedInternal, FLSpielJoinedInternalListAdapter
from app.api.spiele.services import build_spiele_pipeline
from app.core.crud import aggregate_many_from_db, pull_whole_from_db
from app.core.readonly import ReadCollection

CURRENT_SAISON_FILTER = {"status": "active"}


class CreateState(NamedTuple):
    """What the next create makes and judges: the id it mints, the rules it carries on, and whether a `future` season stands."""

    saison_id: str
    rules: FLSaisonRules
    future_stands: bool


def listed_create_state(saisons_raw: Iterable[Mapping[str, Any]]) -> tuple[str, bool]:
    """The id the next create mints and whether a `future` season stands, judged over every season already read."""

    saisons = list(saisons_raw)
    newest = max((str(raw["_id"]) for raw in saisons), default=None)

    return next_saison_id(newest), any(raw["status"] == "future" for raw in saisons)


async def pull_create_state(*, saisons_collection: ReadCollection, session: AsyncClientSession | None = None) -> CreateState:
    """What the create judges and makes, carrying on the newest season's rules, or the league's first season's where none is stored."""

    newest = await saisons_collection.find_one({}, projection={"_id": 1, "rules": 1}, sort=[("_id", -1)], session=session)
    future = await saisons_collection.find_one({"status": "future"}, projection={"_id": 1}, session=session)

    return CreateState(
        saison_id=next_saison_id(None if newest is None else str(newest["_id"])),
        rules=FIRST_SAISON_RULES if newest is None else FLSaisonRules.model_validate(newest["rules"]),
        future_stands=future is not None,
    )


async def pull_governing_saison_id(saisons_collection: ReadCollection, session: AsyncClientSession) -> str | None:
    """The running season a count of seasons is reckoned from, or `None` where none runs, for the caller to judge."""

    running = await saisons_collection.find_one(CURRENT_SAISON_FILTER, projection=["_id"], session=session)

    # Never the newest `past` season instead: after the first activation no route leaves the
    # league without a running one, and a ban counted from a guessed season bars a person for the wrong five.
    return None if running is None else str(running["_id"])


class LandingWindows(NamedTuple):
    """The landing's two facts of the application windows, read off one list of seasons."""

    # The season taking applications today, its window and status alone.
    open: Mapping[str, Any] | None
    opens_on: str | None


async def pull_landing_windows(*, saisons_collection: ReadCollection, today: str) -> LandingWindows:
    """The season taking applications today and the day the next window opens, each `None` where there is none.

    Judged by the rules the submission refuses on, never a filter restating them, so the landing offers no window the submission
    refuses; newest first, since an administrator can open two windows and an arbitrary pick would move between reads.
    """

    candidates = await pull_whole_from_db(
        collection=saisons_collection,
        db_filter={"status": {"$ne": "past"}},
        sort_by=[("_id", -1)],
        projection=["bewerbung", "status"],
    )
    windowed = [raw for raw in candidates if raw.get("bewerbung") is not None]

    return LandingWindows(
        open=next(
            (raw for raw in windowed if saison_takes_bewerbungen(saison_status=raw["status"], bewerbung=raw["bewerbung"], today=today)),
            None,
        ),
        opens_on=min(
            (
                str(raw["bewerbung"]["start"])
                for raw in windowed
                if form_window_state(saison_status=raw["status"], bewerbung=raw["bewerbung"], today=today) == "upcoming"
            ),
            default=None,
        ),
    )


async def pull_finale_by_saison(*, spiele_collection: ReadCollection, saison_ids: Collection[str]) -> dict[str, list[FLSpielJoinedInternal]]:
    """Each of these seasons' Finale matches, joined as every match read joins them, keyed by season; a season holding none is absent."""

    by_saison: dict[str, list[FLSpielJoinedInternal]] = {}
    for spiel in FLSpielJoinedInternalListAdapter.validate_python(
        await aggregate_many_from_db(
            collection=spiele_collection,
            pipeline=build_spiele_pipeline(db_filter={"saison_id": {"$in": list(saison_ids)}, "saison_phase": "finale"}),
        )
    ):
        by_saison.setdefault(spiel.saison_id, []).append(spiel)

    return by_saison


async def count_teams_by_saison(*, saison_teams_collection: ReadCollection, saison_ids: Collection[str]) -> dict[str, int]:
    """How many clubs each of these seasons holds, counted on every read; a season holding none is absent.

    Every row, a club that left included: a team never leaves a season, and the season's Teams page lists it with its Austritt.
    """

    rows = await aggregate_many_from_db(
        collection=saison_teams_collection,
        pipeline=[{"$match": {"saison_id": {"$in": list(saison_ids)}}}, {"$group": {"_id": "$saison_id", "teams": {"$sum": 1}}}],
    )

    return {str(row["_id"]): int(row["teams"]) for row in rows}


async def count_spiele_by_saison(*, spiele_collection: ReadCollection, saison_ids: Collection[str]) -> dict[str, int]:
    """How many fixtures each of these seasons holds, counted on every read; a season holding none is absent.

    Off the stored fixtures, which every draw write judges, never off a stored copy of the count.
    """

    rows = await aggregate_many_from_db(
        collection=spiele_collection,
        pipeline=[{"$match": {"saison_id": {"$in": list(saison_ids)}}}, {"$group": {"_id": "$saison_id", "spiele": {"$sum": 1}}}],
    )

    return {str(row["_id"]): int(row["spiele"]) for row in rows}
