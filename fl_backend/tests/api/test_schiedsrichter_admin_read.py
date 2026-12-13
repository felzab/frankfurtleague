"""The administration's reads of the referees: where each entry stands, and nothing of the person past what a page shows.

Beside them, whether bringing a referee back mints a link.
"""

from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.schiedsrichter.admin_router import get_schiedsrichter, get_schiedsrichter_by_id
from app.api.schiedsrichter.services import owes_reactivation_mint, state_of
from app.core.collections import Collection
from tests.database import a_clean_database
from tests.documents import (
    confirmed_schiedsrichter_document,
    saison_document,
    saison_team_document,
    schiedsrichter_document,
    spiel_document,
    team_document,
)
from tests.handles import wired
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_schiedsrichter_admin_read_test")

TODAY = "2026-11-19"
YESTERDAY = "2026-11-18"

ANSWERED = {"confirmed_at": "2026-11-03"}


def link(deadline: str) -> dict[str, Any]:
    """A link block as the hand-out stores it, its deadline what the state is judged by."""

    return {"token_hashes": [], "sent_at": "2026-11-01", "deadline": deadline}


@pytest.mark.parametrize(
    ("einwilligung", "confirmation", "state"),
    [
        pytest.param(ANSWERED, link(YESTERDAY), "confirmed", id="an answer over a lapsed link"),
        pytest.param(None, link(TODAY), "valid", id="a link on its last day"),
        pytest.param(None, link(YESTERDAY), "expired", id="a link past its last day"),
    ],
)
def test_where_an_entry_stands(einwilligung: Mapping[str, Any] | None, confirmation: Mapping[str, Any], state: str):
    assert state_of(einwilligung=einwilligung, confirmation=confirmation, today=TODAY) == state


def test_bringing_back_a_schiedsrichter_whose_stored_address_the_rule_refuses_mints_no_link():
    """A record stored before the rule moved: a mint would queue a mail nobody receives and restart the deletion clock."""

    stored = schiedsrichter_document(
        ObjectId(), email="no-address", name="Dora Dietz", default_payment=20, einwilligung=None, inactive_since="2026-11-01"
    )

    assert owes_reactivation_mint(stored=stored) is False


ANNA_OID = ObjectId("6890a1b2c3d4e5f608510001")
BEN_OID = ObjectId("6890a1b2c3d4e5f608510002")
CARL_OID = ObjectId("6890a1b2c3d4e5f608510003")
HOME_OID, AWAY_OID = ObjectId("6890a1b2c3d4e5f608510011"), ObjectId("6890a1b2c3d4e5f608510012")
BIRKE_OID = ObjectId("6890a1b2c3d4e5f608510013")
SAISON_ID = "2026"


@asynccontextmanager
async def on_a_league(url: str) -> AsyncGenerator[AsyncDatabase]:
    """Three referees, one in each state: Anna confirmed, Ben asked, Carl's link lapsed."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (_, database):
        await database[Collection.SCHIEDSRICHTER].insert_many(
            [
                confirmed_schiedsrichter_document(
                    ANNA_OID, "anna@example.org", "Anna Arndt", confirmed_at="2026-11-03", confirmation=link(YESTERDAY), birth_date="2008-05-17"
                ),
                schiedsrichter_document(
                    BEN_OID, email="ben@example.org", name="Ben Berg", default_payment=20, einwilligung=None, confirmation=link(TODAY)
                ),
                schiedsrichter_document(
                    CARL_OID, email="carl@example.org", name="Carl Cramer", default_payment=20, einwilligung=None, confirmation=link(YESTERDAY)
                ),
            ]
        )

        yield database


def keys_anywhere(served: Any) -> set[str]:
    """Every key the served answer holds, however deep."""

    if isinstance(served, Mapping):
        return {*served.keys(), *(key for value in served.values() for key in keys_anywhere(value))}
    if isinstance(served, list):
        return {key for value in served for key in keys_anywhere(value)}
    return set()


@pytest.mark.db
class TestTheAdministrationsReads:
    async def test_the_list_serves_each_schiedsrichter_where_their_entry_stands(self, mongo_replica_set_url: str):
        """Its read is projected, so a state judged on a field the projection drops misreads every referee."""

        async with on_a_league(mongo_replica_set_url) as database:
            listed = await get_schiedsrichter(**wired(get_schiedsrichter, database), today=TODAY)

        assert [(row.name, row.state) for row in listed.schiedsrichter] == [
            ("Anna Arndt", "confirmed"),
            ("Ben Berg", "valid"),
            ("Carl Cramer", "expired"),
        ]

    async def test_neither_read_serves_a_birthdate_or_the_einwilligungs_evidence(self, mongo_replica_set_url: str):
        """Both are stored for the age check and the proof, and no page of the administration shows either."""

        async with on_a_league(mongo_replica_set_url) as database:
            listed = (await get_schiedsrichter(**wired(get_schiedsrichter, database), today=TODAY)).model_dump(mode="json", by_alias=True)
            editor = (
                await get_schiedsrichter_by_id(schiedsrichter_id=ANNA_OID, **wired(get_schiedsrichter_by_id, database), today=TODAY)
            ).model_dump(mode="json", by_alias=True)

        assert keys_anywhere(listed) & {"birth_date", "evidence", "einwilligung"} == set()
        assert keys_anywhere(editor) & {"birth_date", "evidence"} == set()
        assert (editor["schiedsrichter"]["state"], editor["schiedsrichter"]["einwilligung"]["confirmed_at"]) == ("confirmed", "2026-11-03")

    async def test_the_editor_serves_the_fixtures_still_to_come_that_book_the_schiedsrichter(self, mongo_replica_set_url: str):
        """The page names what holds up „Stilllegen“ before the press: Anna referees match 2 still to come, and refereed match 1."""

        sides = {"team1": {"team_id": HOME_OID, "tore": None}, "team2": {"team_id": AWAY_OID, "tore": None}}
        booking = {"schiedsrichter": {"schiedsrichter_id": ANNA_OID, "payment": 20}, "spieltag_id": ObjectId()}
        played = {"ergebnis": "1:0", "team1": {"team_id": HOME_OID, "tore": 1}, "team2": {"team_id": AWAY_OID, "tore": 0}}

        async with on_a_league(mongo_replica_set_url) as database:
            await database[Collection.SAISONS].insert_one(saison_document(SAISON_ID, "active"))
            await database[Collection.SAISON_TEAMS].insert_many(
                [saison_team_document(SAISON_ID, HOME_OID, "Alpha", "ALP"), saison_team_document(SAISON_ID, AWAY_OID, "Beta", "BET")]
            )
            await database[Collection.SPIELE].insert_many(
                [
                    spiel_document(spiel_id=ObjectId(), saison_id=SAISON_ID, spiel_nr=1, **{**booking, **played}),
                    spiel_document(spiel_id=ObjectId(), saison_id=SAISON_ID, spiel_nr=2, **{**booking, **sides}),
                ]
            )
            editor = await get_schiedsrichter_by_id(schiedsrichter_id=ANNA_OID, **wired(get_schiedsrichter_by_id, database), today=TODAY)

        assert [spiel.spiel_nr for spiel in editor.bookings] == [2]

    async def test_the_team_picker_offers_every_live_club_and_the_editors_own_retired_one(self, mongo_replica_set_url: str):
        """A club the picker misses is one the box shows empty, and the editor's next save would clear it from the referee."""

        retired = {"inactive_since": "2026-08-01"}
        async with on_a_league(mongo_replica_set_url) as database:
            await database[Collection.TEAMS].insert_many(
                [
                    team_document(HOME_OID, "Zeder", "ZED"),
                    team_document(AWAY_OID, "Ahorn", "AHO"),
                    team_document(BIRKE_OID, "Birke", "BIR", **retired),
                    team_document(ObjectId(), "Eiche", "EIC", **retired),
                ]
            )
            await database[Collection.SCHIEDSRICHTER].update_one({"_id": BEN_OID}, {"$set": {"team_id": BIRKE_OID}})
            listed = await get_schiedsrichter(**wired(get_schiedsrichter, database), today=TODAY)
            editor = await get_schiedsrichter_by_id(schiedsrichter_id=BEN_OID, **wired(get_schiedsrichter_by_id, database), today=TODAY)

        assert [team.name for team in listed.teams] == ["Ahorn", "Zeder"]
        assert [(team.id, team.name) for team in editor.teams] == [(AWAY_OID, "Ahorn"), (BIRKE_OID, "Birke"), (HOME_OID, "Zeder")]
