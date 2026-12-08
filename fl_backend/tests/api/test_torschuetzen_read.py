from typing import Any

import pytest
from bson import ObjectId

from app.api.saisons.public_router import get_torschuetzen
from app.api.saisons.scorers import count_tore, rank_torschuetzen
from app.core.collections import Collection
from tests.database import held_corpus, shared_client
from tests.documents import (
    SPIELER_TEXT_VERSIONS,
    bericht_document,
    own_einwilligung_document,
    saison_document,
    saison_spieler_document,
    saison_team_document,
    spiel_document,
    spielbericht_document,
    spieler_document,
)
from tests.handles import wired
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_torschuetzen_read_test")

SAISON = "2027"
TEAM1, TEAM2, OTHER = (ObjectId(f"6890a1b2c3d4e5f60731000{place}") for place in (1, 2, 3))
MIA, NOAH, LENA, KAYA = (ObjectId(f"6890a1b2c3d4e5f60731001{place}") for place in (1, 2, 3, 4))


def tor(side: str, spieler_id: ObjectId | None, *, eigentor: bool = False) -> dict[str, Any]:
    return {"side": side, "spieler_id": spieler_id, "minute": "10", "eigentor": eigentor}


def reported(*scorers: dict[str, Any], adopted: bool = True, **spiel: Any) -> dict[str, Any]:
    """A 2:1 and its report as the season's read joins them, reading `adopted` unless `adopted` or `spiel` says otherwise."""

    return {
        "bericht": bericht_document(
            ergebnis_vorschlag={"team1_tore": 2, "team2_tore": 1, "elfmeterschiessen": None, "sonderereignis": None},
            scorers=list(scorers),
            cards=[],
            sides={"team1": TEAM1, "team2": TEAM2},
            adopted=adopted,
        ),
        "spiel": {
            "team1": {"team_id": TEAM1, "tore": 2},
            "team2": {"team_id": TEAM2, "tore": 1},
            "ergebnis": "2:1",
            "sonderereignis": None,
            "elfmeterschiessen": None,
            **spiel,
        },
    }


def kader_row(spieler_id: ObjectId, first_name: str | None, team_id: ObjectId = TEAM1) -> dict[str, Any]:
    """A scorer's squad row as the read joins it, the name masked at the join and the number and position as stored."""

    return {
        "spieler_id": spieler_id,
        "first_name": first_name,
        "last_name": None if first_name is None else "A.",
        "nummer": "9",
        "position": "Angriff",
        "team_id": team_id,
        "team_name": "Ahorn",
        "team_shorthand": "AHO",
    }


def test_an_own_goal_and_a_goal_naming_nobody_count_for_no_pupil():
    assert count_tore(
        [
            reported(tor("team1", MIA), tor("team1", None), tor("team2", LENA)),
            reported(tor("team1", MIA), tor("team2", NOAH, eigentor=True), tor("team2", LENA)),
        ]
    ) == {MIA: 2, LENA: 2}


@pytest.mark.parametrize(
    "fields",
    [
        pytest.param({"adopted": False}, id="proposed"),
        pytest.param({"team1": {"team_id": TEAM1, "tore": 3}, "ergebnis": "3:1"}, id="differing"),
        pytest.param({"sonderereignis": "annulliert"}, id="cancelled"),
        pytest.param({"team1": {"team_id": OTHER, "tore": 2}}, id="sides_changed"),
    ],
)
def test_a_report_in_any_other_state_counts_no_goal(fields: dict[str, Any]):
    """Each but the first still stores its adoption, so a count by that flag lists goals the match's page hides."""

    assert count_tore([reported(tor("team1", MIA), tor("team2", LENA), **fields)]) == {}


def test_a_tie_shares_a_place_the_nameless_last_and_without_number_or_position():
    ranked = rank_torschuetzen(
        {MIA: 1, NOAH: 3, LENA: 3, KAYA: 3}, [kader_row(KAYA, None), kader_row(LENA, "Lena"), kader_row(MIA, "Mia"), kader_row(NOAH, "Noah")]
    )

    assert [(row.platz, row.first_name, row.last_name, row.nummer, row.position, row.tore) for row in ranked] == [
        (1, "Lena", "A.", "9", "Angriff", 3),
        (1, "Noah", "A.", "9", "Angriff", 3),
        (1, None, None, None, None, 3),
        (4, "Mia", "A.", "9", "Angriff", 1),
    ]


def test_a_pupil_who_changed_clubs_holds_one_row_under_the_squad_row_s_club():
    tore = count_tore([reported(tor("team1", MIA)), reported(tor("team2", MIA))])

    assert [(row.team_id, row.tore) for row in rank_torschuetzen(tore, [kader_row(MIA, "Mia", TEAM2)])] == [(TEAM2, 2)]


@pytest.mark.db
async def test_the_join_masks_a_hidden_name_and_keeps_a_retired_row_and_a_departed_club(mongo_replica_set_url: str):
    """The database tier, since the mask and the rows kept are the pipeline's: a name a pupil hid would show publicly, and nothing fail."""

    consents = {
        scope: own_einwilligung_document(text_versions=SPIELER_TEXT_VERSIONS, confirmed_at="2027-01-20", scope=scope)
        for scope in ("kader_public", "internal")
    }
    joined = reported(tor("team1", MIA), tor("team1", KAYA), tor("team2", LENA))
    sides = {key: joined["spiel"][key] for key in ("team1", "team2", "ergebnis")}
    spiel = spiel_document(
        spiel_id=ObjectId(), saison_id=SAISON, spiel_nr=1, spieltag_id=ObjectId(), date="2027-03-20", time="14:00:00", **sides
    )
    exit_record = {"type": "rueckzug", "reason": "Zu wenige Spieler", "date": "2027-04-01"}

    async def seed(database: Any) -> None:
        await database[Collection.SAISONS].insert_one(saison_document(SAISON, "active"))
        await database[Collection.SAISON_TEAMS].insert_many(
            [saison_team_document(SAISON, TEAM1, "Ahorn", "AHO"), saison_team_document(SAISON, TEAM2, "Kastanie", "KAS", austritt=exit_record)]
        )
        await database[Collection.SPIELER].insert_many(
            [
                spieler_document(MIA, "Mia", "Ahornberg", einwilligung=consents["kader_public"]),
                spieler_document(KAYA, "Kaya", "Kunz", einwilligung=consents["internal"]),
                spieler_document(LENA, "Lena", "Kastner", einwilligung=consents["kader_public"]),
            ]
        )
        await database[Collection.SAISON_SPIELER].insert_many(
            [
                saison_spieler_document(MIA, SAISON, TEAM1, nummer="9", inactive_since="2027-04-02"),
                saison_spieler_document(KAYA, SAISON, TEAM1, nummer="10"),
                saison_spieler_document(LENA, SAISON, TEAM2, nummer="7"),
                # Another season's row of the same pupil, which would list them twice.
                saison_spieler_document(MIA, "2026", TEAM1, nummer="3"),
            ]
        )
        await database[Collection.SPIELE].insert_one(spiel)
        await database[Collection.SPIELBERICHTE].insert_one(spielbericht_document(spiel, bericht=joined["bericht"]))

    async with held_corpus(mongo_replica_set_url, DATABASE_NAME, seed):
        answer = await get_torschuetzen(saison_id=SAISON, **wired(get_torschuetzen, shared_client(mongo_replica_set_url)[DATABASE_NAME]))

    assert [(row.platz, row.first_name, row.last_name, row.nummer, row.team_name) for row in answer.torschuetzen] == [
        (1, "Lena", "K.", "7", "Kastanie"),
        (1, "Mia", "A.", "9", "Ahorn"),
        (1, None, None, None, "Ahorn"),
    ]
