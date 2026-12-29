from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.saisons.public_router import get_landing, get_stages
from app.api.saisons.schemas import FLLandingBeforeStart, FLLandingDecided, FLLandingRunning
from app.api.saisons.services import decided_podium
from app.api.spiele.schemas import FLSpielElfmeterschiessen, FLSpielJoinedInternal, FLSpielTeamFieldJoinedInternal
from app.api.spiele.services import podium_of
from app.api.teams.schemas import FLAustritt
from app.core import clock
from app.core.collections import Collection
from app.shared.schemas.literals import FLSonderereignis
from tests import documents
from tests.database import a_clean_database
from tests.handles import wired
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_saisons_landing_view_test")

SAISON = "2026"
TODAY = "2026-03-05"
# Past a 14:00 kick-off on `TODAY`, so a match of that day has started.
NOW = clock.german_instant(TODAY, "18:00:00")
ALPHA, BETA = ObjectId("6890a1b2c3d4e5f607440001"), ObjectId("6890a1b2c3d4e5f607440002")
DORA = ObjectId("6890a1b2c3d4e5f607440005")
FINALE_DAY = ObjectId("6890a1b2c3d4e5f607440013")


def side(team_id: ObjectId, tore: int | None) -> dict[str, Any]:
    return {"team_id": team_id, "tore": tore}


def match(
    spiel_nr: int,
    spieltag_id: ObjectId,
    date: str | None,
    tore: tuple[int, int] | None,
    *,
    names: tuple[str, str] = ("Alpha", "Beta"),
    saison_phase: str = "gruppenphase",
) -> dict[str, Any]:
    """Alpha against Beta unless `names` says otherwise, any other name a club of its own."""

    ids = {"Alpha": ALPHA, "Beta": BETA, "Dora": DORA}
    home, away = (side(ids.get(name) or ObjectId(), None if tore is None else tore[index]) for index, name in enumerate(names))

    return documents.spiel_document(
        spiel_id=ObjectId(),
        saison_id=SAISON,
        spiel_nr=spiel_nr,
        spieltag_id=spieltag_id,
        saison_phase=saison_phase,
        team1=home,
        team2=away,
        date=date,
        time="14:00:00",
        ergebnis=None if tore is None else f"{tore[0]}:{tore[1]}",
    )


async def seed(database: AsyncDatabase, collections: dict[str, list[dict[str, Any]]], *, start_date: str = "2026-01-01") -> None:
    """The season the site is on, starting on `start_date`, and these documents."""

    await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON, "active", start_date=start_date))
    for name, rows in collections.items():
        await database[name].insert_many(rows)


async def landing_over(url: str, collections: dict[str, list[dict[str, Any]]]) -> Any:
    """The landing at `NOW`, over the season the site is on and these documents."""

    async with a_clean_database(url, DATABASE_NAME) as (_, database):
        await seed(database, collections)

        return await get_landing(**wired(get_landing, database), germany_now=NOW)


@pytest.mark.db
async def test_a_platz_decided_after_its_team_left_is_served_vacant_and_the_saison_decided(mongo_replica_set_url: str):
    """Cara left the season the day before the match for third place, which it lost: fourth is in, and nobody's."""

    cara = ObjectId("6890a1b2c3d4e5f607440004")
    landed = await landing_over(
        mongo_replica_set_url,
        {
            Collection.SAISON_TEAMS: [
                *(
                    documents.saison_team_document(SAISON, team_id, name, name[:3].upper())
                    for team_id, name in ((ALPHA, "Alpha"), (BETA, "Beta"), (DORA, "Dora"))
                ),
                documents.saison_team_document(
                    SAISON, cara, "Cara", "CAR", austritt={"type": "disqualifikation", "reason": "Ausgeschlossen", "date": "2026-02-28"}
                ),
            ],
            Collection.SPIELTAGE: [documents.spieltag_document(FINALE_DAY, SAISON, 1, saison_phase="finale")],
            Collection.SPIELE: [
                {**match(2, FINALE_DAY, "2026-03-01", (0, 3), names=("Cara", "Dora"), saison_phase="finale"), "team1": side(cara, 0)},
                match(3, FINALE_DAY, "2026-03-01", (2, 1), saison_phase="finale"),
            ],
        },
    )

    saison = landed.saison

    assert type(saison) is FLLandingDecided
    assert [platz and platz.name for platz in saison.podium] == ["Alpha", "Beta", "Dora", None]


GRUPPE_DAY = ObjectId("6890a1b2c3d4e5f607440011")


@pytest.mark.db
@pytest.mark.parametrize(
    ("spiele", "recent", "upcoming"),
    [
        pytest.param(
            [
                match(1, GRUPPE_DAY, "2026-02-01", (2, 0)),
                match(2, GRUPPE_DAY, "2026-03-01", (3, 2)),
                match(3, GRUPPE_DAY, "2026-02-15", (1, 1)),
            ],
            [2, 3],
            [],
            id="no coming match serves the two latest results",
        ),
        pytest.param(
            # The opening kicked off today, its result not yet in.
            [match(1, GRUPPE_DAY, "2026-04-01", None), match(2, GRUPPE_DAY, "2026-03-20", None), match(3, GRUPPE_DAY, TODAY, None)],
            [],
            [3, 2],
            id="no past match serves the two next matches",
        ),
        pytest.param(
            [
                match(1, GRUPPE_DAY, "2026-02-15", (1, 1)),
                match(2, GRUPPE_DAY, "2026-03-01", (3, 2)),
                match(3, GRUPPE_DAY, "2026-03-10", None),
                match(4, GRUPPE_DAY, "2026-03-20", None),
            ],
            [2],
            [3],
            id="both sides serve their nearest match each",
        ),
    ],
)
async def test_a_running_saison_serves_two_spiele_the_nearest_first(
    mongo_replica_set_url: str, spiele: list[dict[str, Any]], recent: list[int], upcoming: list[int]
):
    landed = await landing_over(
        mongo_replica_set_url,
        {
            Collection.SAISON_TEAMS: [
                documents.saison_team_document(SAISON, team_id, name, name[:3].upper()) for team_id, name in ((ALPHA, "Alpha"), (BETA, "Beta"))
            ],
            Collection.SPIELTAGE: [documents.spieltag_document(GRUPPE_DAY, SAISON, 1)],
            Collection.SPIELE: spiele,
        },
    )

    saison = landed.saison

    assert type(saison) is FLLandingRunning
    assert ([spiel.spiel_nr for spiel in saison.recent], [spiel.spiel_nr for spiel in saison.upcoming]) == (recent, upcoming)


# The finished season before the one the site is on, and the planned one after it, whose matches the public may not read.
PAST_SAISON, PLANNED_SAISON = "2025", "2027"
# Two clubs that have left the league: Bea after playing the finished season, Cara after playing the running one.
BEA, CARA = ObjectId("6890a1b2c3d4e5f607440006"), ObjectId("6890a1b2c3d4e5f607440007")


def counted(saison_id: str, spiel_nr: int, sides: tuple[ObjectId, ObjectId], tore: tuple[int, int] | None) -> dict[str, Any]:
    """A group match of `saison_id` between two of its clubs, played to `tore` or not yet played."""

    return {
        **match(spiel_nr, GRUPPE_DAY, f"{saison_id}-03-01", tore),
        "saison_id": saison_id,
        "team1": side(sides[0], None if tore is None else tore[0]),
        "team2": side(sides[1], None if tore is None else tore[1]),
    }


@pytest.mark.db
async def test_the_figures_count_the_saisons_the_public_reads_and_the_teams_their_pages_list(mongo_replica_set_url: str):
    """Every figure an over-count or an under-count would leave plausible on the landing, so each is asked by value."""

    landed = await landing_over(
        mongo_replica_set_url,
        {
            Collection.SAISONS: [
                documents.saison_document(PAST_SAISON, "past"),
                documents.saison_document(PLANNED_SAISON, "future"),
            ],
            Collection.TEAMS: [
                documents.team_document(ALPHA, "Alpha", "ALP"),
                documents.team_document(BEA, "Bea", "BEA", inactive_since="2025-08-01"),
                documents.team_document(CARA, "Cara", "CAR", inactive_since="2026-02-01"),
                documents.team_document(DORA, "Dora", "DOR"),
            ],
            Collection.SAISON_TEAMS: [
                documents.saison_team_document(PAST_SAISON, ALPHA, "Alpha", "ALP"),
                documents.saison_team_document(PAST_SAISON, BEA, "Bea", "BEA"),
                documents.saison_team_document(SAISON, ALPHA, "Alpha", "ALP"),
                documents.saison_team_document(SAISON, CARA, "Cara", "CAR"),
                documents.saison_team_document(PLANNED_SAISON, DORA, "Dora", "DOR"),
            ],
            # The matchday the running season's opening match names, which the landing reads in every state.
            Collection.SPIELTAGE: [documents.spieltag_document(GRUPPE_DAY, SAISON, 1)],
            Collection.SPIELE: [
                counted(PAST_SAISON, 1, (ALPHA, BEA), (2, 1)),
                counted(SAISON, 1, (ALPHA, CARA), (1, 1)),
                counted(SAISON, 2, (CARA, ALPHA), None),
                counted(PLANNED_SAISON, 1, (DORA, ALPHA), (4, 0)),
            ],
        },
    )

    # The planned season's result and club stay out; Bea counts for the finished season she played, and Cara, gone while
    # the running season lists her row, for neither.
    assert landed.counts.model_dump() == {"count_saisons": 2, "count_schulen": 2, "count_spiele": 2, "count_tore": 5}


START, OPENING_DAY = "2026-03-01", "2026-03-07"


@pytest.mark.db
@pytest.mark.parametrize(
    ("time", "now", "state"),
    [
        pytest.param(None, ("2026-02-20", "12:00:00"), "before_start", id="an untimed opening before the start"),
        pytest.param("18:30:00", ("2026-03-05", "12:00:00"), "before_start", id="a timed opening counted to past the start day"),
        pytest.param("18:30:00", (OPENING_DAY, "18:30:00"), "running", id="a timed opening's kick-off runs the season"),
        pytest.param(None, ("2026-03-05", "12:00:00"), "running", id="an untimed opening leaves the start day deciding"),
    ],
)
async def test_the_landing_runs_the_saison_from_the_kick_off_its_stages_serve(
    mongo_replica_set_url: str, time: str | None, now: tuple[str, str], state: str
):
    """Between the start day and a later kick-off the countdown has time left, and the overview names the landing's match."""

    at = clock.german_instant(*now)
    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
        await seed(
            database,
            {
                Collection.SAISON_TEAMS: [
                    documents.saison_team_document(SAISON, team_id, name, name[:3].upper())
                    for team_id, name in ((ALPHA, "Alpha"), (BETA, "Beta"))
                ],
                Collection.SPIELTAGE: [documents.spieltag_document(GRUPPE_DAY, SAISON, 1)],
                Collection.SPIELE: [
                    {**match(1, GRUPPE_DAY, OPENING_DAY, None), "time": time},
                    match(2, GRUPPE_DAY, "2026-03-14", None),
                    # Another season's earlier match, which neither read may take for this one's opening.
                    {**match(1, GRUPPE_DAY, START, None), "saison_id": PLANNED_SAISON},
                ],
            },
            start_date=START,
        )
        landed = await get_landing(**wired(get_landing, database), germany_now=at)
        staged = await get_stages(**wired(get_stages, database, saison_id=SAISON, today=clock.german_day(at)))

    saison, opening_spiel = landed.saison, staged.opening_spiel

    assert saison is not None and saison.state == state
    assert opening_spiel is not None and opening_spiel.date == OPENING_DAY
    assert type(saison) is not FLLandingBeforeStart or saison.opening_spiel == opening_spiel


# The numbers the draw gives a bracket with semi-finals: theirs, then the match for third place, then the final.
THIRD_NR, FINAL_NR = 23, 24
# The day both Finale matches are played on, the one an exit is ordered against.
SPIEL_DAY = "2026-06-20"


def finale_spiel(
    team1: tuple[str, int | None],
    team2: tuple[str, int | None],
    *,
    third: bool,
    elfmeterschiessen: tuple[int, int] | None = None,
    left: dict[str, str] | None = None,
    sonderereignis: FLSonderereignis | None = None,
) -> FLSpielJoinedInternal:
    """`third` is the read's mark; `left` names a club by name and the day it left the season; every match is played on `SPIEL_DAY`."""

    def joined(name: str, tore: int | None) -> FLSpielTeamFieldJoinedInternal:
        austritt = None if left is None or name not in left else FLAustritt(type="disqualifikation", reason="Ausgeschlossen", date=left[name])
        return FLSpielTeamFieldJoinedInternal(
            team_id=ObjectId(), name=name, shorthand=name[:3].upper(), gruppe="A", tore=tore, logo_id=None, austritt=austritt, exited=None
        )

    return FLSpielJoinedInternal.model_construct(
        date=SPIEL_DAY,
        spiel_nr=THIRD_NR if third else FINAL_NR,
        for_third_place=third,
        team1=joined(*team1),
        team2=joined(*team2),
        ergebnis=None if team1[1] is None or team2[1] is None else f"{team1[1]}:{team2[1]}",
        sonderereignis=sonderereignis,
        elfmeterschiessen=None
        if elfmeterschiessen is None
        else FLSpielElfmeterschiessen(team1=elfmeterschiessen[0], team2=elfmeterschiessen[1]),
    )


@pytest.mark.parametrize(
    ("finale", "plaetze"),
    [
        pytest.param(
            [
                finale_spiel(("Cara", 0), ("Dora", 1), third=True),
                finale_spiel(("Alpha", 2), ("Beta", 2), third=False, elfmeterschiessen=(3, 4)),
            ],
            [(1, "Beta"), (2, "Alpha"), (3, "Dora"), (4, "Cara")],
            id="the final by its shoot-out, third place by its goals",
        ),
        pytest.param(
            [finale_spiel(("Cara", None), ("Dora", None), third=True), finale_spiel(("Alpha", 1), ("Beta", 0), third=False)],
            [(1, "Alpha"), (2, "Beta")],
            id="third place still to play",
        ),
        pytest.param([finale_spiel(("Alpha", 1), ("Beta", 1), third=False)], [], id="a level final with no shoot-out names nobody"),
        pytest.param(
            [finale_spiel(("Alpha", 1), ("Beta", 0), third=False), finale_spiel(("Cara", 0), ("Dora", 1), third=True)],
            [(1, "Alpha"), (2, "Beta"), (3, "Dora"), (4, "Cara")],
            id="the Finale's two read in either order",
        ),
        pytest.param(
            [
                finale_spiel(("Cara", 0), ("Dora", 3), third=True, left={"Cara": SPIEL_DAY}),
                finale_spiel(("Alpha", 1), ("Beta", 0), third=False),
            ],
            [(1, "Alpha"), (2, "Beta"), (3, "Dora"), (4, None)],
            id="a club that left on the match's day leaves its place vacant",
        ),
        pytest.param(
            [
                finale_spiel(("Cara", 0), ("Dora", 3), third=True, left={"Cara": "2026-06-21"}),
                finale_spiel(("Alpha", 1), ("Beta", 0), third=False),
            ],
            [(1, "Alpha"), (2, "Beta"), (3, "Dora"), (4, "Cara")],
            id="a club that left the day after keeps it",
        ),
    ],
)
def test_the_podium_places_each_pair_its_spiel_has_decided(finale: list[FLSpielJoinedInternal], plaetze: list[tuple[int, str | None]]):
    assert [(platz, side and side.name) for platz, side in podium_of(finale)] == plaetze


@pytest.mark.parametrize(
    ("third", "names"),
    [
        pytest.param(
            finale_spiel(("Cara", None), ("Dora", None), third=True, sonderereignis="ausgefallen"),
            ["Alpha", "Beta", None, None],
            id="called off",
        ),
        pytest.param(finale_spiel(("Cara", 1), ("Dora", 1), third=True), ["Alpha", "Beta", None, None], id="left level"),
        pytest.param(finale_spiel(("Cara", None), ("Dora", None), third=True), None, id="still to play"),
    ],
)
def test_the_final_decides_the_saison_once_the_match_for_third_place_is_over(third: FLSpielJoinedInternal, names: list[str | None] | None):
    """Waiting for four clubs instead, a match for third place nobody plays leaves the champion unnamed for good."""

    podium = decided_podium([third, finale_spiel(("Alpha", 2), ("Beta", 1), third=False)])

    assert (podium and [side and side.name for side in podium]) == names
