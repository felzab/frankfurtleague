from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase

from app.api.outbox.schemas import FLAustrittDepartedData, FLAustrittDepartedWay
from app.api.spielbestaetigungen.crud import owe_the_austritt_notices_in_session
from app.core.collections import Collection
from app.core.transactions import transaction_session
from tests import documents
from tests.austritt_corpus import (
    AUSTRITT_DAY,
    DAY_BEFORE,
    DEPARTED,
    DEPARTED_ROW,
    EARLIER_OPPONENT,
    GONE_TOO,
    LATER,
    OPPONENT,
    SAISON_ID,
    addresses,
    spiel,
    the_league,
    told,
)
from tests.database import a_clean_database
from tests.handles import wired
from tests.outbox import MAIL_NOW, drained
from tests.team_writes import record_the_austritt
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_austritt_notice_test")


@asynccontextmanager
async def on_a_league(url: str, *, spiele: list[dict[str, Any]]) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (client, database):
        await the_league(database, spiele=spiele)

        yield database, client


async def save_the_austritt(database: AsyncDatabase, client: AsyncMongoClient) -> None:
    """The exit's one write, dated `AUSTRITT_DAY`."""

    async def owe(session: AsyncClientSession) -> None:
        await owe_the_austritt_notices_in_session(
            **wired(owe_the_austritt_notices_in_session, database),
            saison_id=SAISON_ID,
            team_id=DEPARTED,
            austritt_day=AUSTRITT_DAY,
            now=MAIL_NOW,
            session=session,
        )

    async with transaction_session(client) as session:
        await session.with_transaction(owe)


class TestAnOpponentHearsOfAnAustrittAtTheAustrittsOwnWrite:
    """No confirmation row names a fixture past the asking window, so a notice reaching only rows already asked leaves an opponent unaware."""

    async def test_each_opponent_is_owed_one_notice_over_its_open_spiele_and_the_departed_team_nothing(self, mongo_replica_set_url: str):
        spiele = [
            spiel(1, DEPARTED, OPPONENT, LATER),
            # On the exit's own day, and the departed club on the other side: `decision_of` counts the day as out.
            spiel(2, OPPONENT, DEPARTED, AUSTRITT_DAY),
            spiel(3, DEPARTED, OPPONENT, None),
            # A day the club still played, a result, a call-off, and a side the draw has yet to settle: none is open between two clubs.
            spiel(4, DEPARTED, OPPONENT, DAY_BEFORE),
            spiel(5, DEPARTED, OPPONENT, LATER, tore=1),
            spiel(6, DEPARTED, OPPONENT, LATER, sonderereignis="ausgefallen"),
            spiel(7, DEPARTED, None, LATER),
            # An opponent whose only fixture lies before the exit, and one out itself by the fixture's day.
            spiel(8, DEPARTED, EARLIER_OPPONENT, DAY_BEFORE),
            spiel(9, DEPARTED, GONE_TOO, LATER),
        ]

        async with on_a_league(mongo_replica_set_url, spiele=spiele) as (database, client):
            await save_the_austritt(database, client)

            rows, notices = await database[Collection.OUTBOX].find().to_list(), await told(database, client)

        assert sorted(notices) == addresses(OPPONENT)
        for notice in notices.values():
            assert (notice.team, notice.saison_id) == ("Goethe", SAISON_ID)
            # By day, the undated one last.
            assert [(row.team1, row.team2, row.date) for row in notice.spiele] == [
                ("Schiller", "Goethe", AUSTRITT_DAY),
                ("Goethe", "Schiller", LATER),
                ("Goethe", "Schiller", None),
            ]
        # Never the opponent's seat: the team editor reads a seat's last mail as the delivery of its link.
        assert {(row["reference"]["id"], row["reference"]["seat"]) for row in rows} == {(DEPARTED_ROW, None)}


# The departed club's live pupil, one who left its squad earlier, one holding a seat's address too, and the opponent's.
PUPIL = ObjectId("6890a1b2c3d4e5f6077600c1")
LEFT_EARLIER = ObjectId("6890a1b2c3d4e5f6077600c2")
SEAT_HOLDER = ObjectId("6890a1b2c3d4e5f6077600c3")
OPPONENTS_PUPIL = ObjectId("6890a1b2c3d4e5f6077600c4")


class TestTheDepartedTeamHearsOfItsOwnAustritt:
    """Owed in the exit's own write, since nothing else tells a club's pupils that their team is out of the season."""

    async def test_its_confirmed_seats_its_live_pupils_and_its_waiting_ones_are_told_once_and_no_other_teams_pupil(
        self, mongo_replica_set_url: str
    ):
        """The club's open registrations end with it, since only its own seats decide one: left standing, each pupil waits out the season."""

        async with on_a_league(mongo_replica_set_url, spiele=[spiel(1, DEPARTED, OPPONENT, LATER)]) as (database, client):
            seat_address = addresses(DEPARTED)[0]
            await database[Collection.SPIELER].insert_many(
                [
                    documents.spieler_document(PUPIL, "Paula", "Pohl"),
                    documents.spieler_document(LEFT_EARLIER, "Lena", "Lang"),
                    documents.spieler_document(SEAT_HOLDER, "Sina", "Sitz", email=seat_address),
                    documents.spieler_document(OPPONENTS_PUPIL, "Olga", "Ost"),
                ]
            )
            await database[Collection.SAISON_SPIELER].insert_many(
                [
                    documents.saison_spieler_document(PUPIL, SAISON_ID, DEPARTED),
                    documents.saison_spieler_document(LEFT_EARLIER, SAISON_ID, DEPARTED, inactive_since=DAY_BEFORE),
                    documents.saison_spieler_document(SEAT_HOLDER, SAISON_ID, DEPARTED),
                    documents.saison_spieler_document(OPPONENTS_PUPIL, SAISON_ID, OPPONENT),
                ]
            )
            await database[Collection.REGISTRIERUNGEN].insert_many(
                [
                    documents.pupils_registrierung_document(
                        ObjectId(), email, saison_id=SAISON_ID, team_id=team, token=email, confirmed=confirmed
                    )
                    for email, team, confirmed in (
                        ("waiting@schule.example", DEPARTED, True),
                        # Two links answered for one squad.
                        ("waiting@schule.example", DEPARTED, True),
                        ("nobody.answered@schule.example", DEPARTED, False),
                        ("opponents.waiting@schule.example", OPPONENT, True),
                    )
                ]
            )
            await record_the_austritt(
                database,
                {"type": "disqualifikation", "reason": "Nicht angetreten", "date": AUSTRITT_DAY},
                team_id=DEPARTED,
                saison_id=SAISON_ID,
                today=MAIL_NOW.date().isoformat(),
                germany_now=MAIL_NOW,
            )

            departed = [mail for mail in await drained(database, client) if isinstance(mail.data, FLAustrittDepartedData)]
            registered = [row["email"] async for row in database[Collection.REGISTRIERUNGEN].find()]

        assert sorted(mail.to for mail in departed) == sorted([*addresses(DEPARTED), f"{PUPIL}@schule.example", "waiting@schule.example"])
        assert registered == ["opponents.waiting@schule.example"]
        told = FLAustrittDepartedData(
            kind="austritt_departed",
            team="Goethe",
            saison_id=SAISON_ID,
            austritt=FLAustrittDepartedWay(type="disqualifikation", date=AUSTRITT_DAY),
        )
        assert [mail.data for mail in departed] == [told] * len(departed)
