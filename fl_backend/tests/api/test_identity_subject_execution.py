from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
from pymongo.asynchronous.database import AsyncDatabase

from app.api.identity.schemas import FLSubjectPayload, FLSubjectResponse
from app.api.identity.system_router import get_subject
from app.core.collections import Collection
from tests.app_client import app_client, app_under_test
from tests.config import SYSTEM_AUTH
from tests.database import a_clean_database, held_corpus, shared_client
from tests.records import call_sign_in, record_collections
from tests.subject_corpus import (
    ADMIN_STORED,
    GRANT_STORED_OID,
    IDENTIFIER,
    UNCONFIRMED,
    the_subjects_corpus,
)
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_identity_subject_test")
# The one case that moves a grant seeds its own copy of the corpus here.
WRITING_DATABASE = worker_database("fl_identity_subject_write_test")

PATH = "/api/identity/subject"


# Holding nothing, at the unconfirmed mailbox's local part: a read wider than the address takes that mailbox's records.
UNCONFIRMED_ELSEWHERE = UNCONFIRMED.replace("@schule.example.org", "@anderswo.example.org")

# Past every grant the seed dates.
NOW = datetime(2026, 6, 1, tzinfo=UTC)


# Module-scoped, under the shipped indexes: every case reading it writes nothing, which `held_corpus` keeps from being
# left as a claim.
@pytest.fixture(scope="module")
async def seeded_league(mongo_replica_set_url: str) -> AsyncIterator[str]:
    async with held_corpus(mongo_replica_set_url, DATABASE_NAME, the_subjects_corpus):
        yield mongo_replica_set_url


async def call_subject(database: AsyncDatabase, email: str) -> FLSubjectResponse:
    return await get_subject(
        subject_data=FLSubjectPayload(email=email),
        records=record_collections(database),
        grants_collection=database[Collection.GRANTS],
        germany_now=NOW,
    )


async def answered(url: str, email: str = IDENTIFIER) -> FLSubjectResponse:
    return await call_subject(shared_client(url)[DATABASE_NAME], email)


@pytest.mark.db
async def test_an_address_sharing_only_a_local_part_with_unconfirmed_records_awaits_no_confirmation(seeded_league: str):
    """The flag raised, the sign-in gate admits a mailbox the league holds nothing for."""

    answer = await answered(seeded_league, UNCONFIRMED_ELSEWHERE)

    assert (answer.unconfirmed, answer.seats, answer.spieler, answer.schiedsrichter) == (False, [], None, [])


@pytest.mark.db
async def test_a_seat_carries_its_own_season_s_status(seeded_league: str):
    """The one read of `saisons` a seat costs. Two seasons of differing status, so a status taken from whichever sorted first is wrong here."""

    assert [seat.saison_status for seat in (await answered(seeded_league)).seats] == ["past", "active", "active"]


@pytest.mark.db
class TestTheGrant:
    """`admin_tier`: the one stored answer, read off `grants` on the folded identifier."""

    async def test_a_waiting_row_answers_no_tier_on_either_route(self, mongo_replica_set_url: str):
        """A named person is no administrator until the wait ends, which the owner may yet stop: a tier here admits them early."""

        async with a_clean_database(mongo_replica_set_url, WRITING_DATABASE, constraints=True) as (_, database):
            await the_subjects_corpus(database)
            await database[Collection.GRANTS].update_one({"_id": GRANT_STORED_OID}, {"$set": {"effective_from": NOW + timedelta(hours=1)}})
            subject = await call_subject(database, ADMIN_STORED)
            sign_in = await call_sign_in(database, ADMIN_STORED, germany_now=NOW)

        assert (subject.admin_tier, subject.granted_since, sign_in.admin_tier) == (None, None, None)

    async def test_the_instant_is_served_with_its_offset(self, seeded_league: str):
        """The driver reads a stored instant back with no offset, which the frontend would compare as its own local time."""

        async with app_client(seeded_league, app=app_under_test(DATABASE_NAME)) as http:
            response = await http.post(PATH, headers=SYSTEM_AUTH, json={"email": ADMIN_STORED})

        assert response.json()["granted_since"] == "2026-01-01T00:00:00Z"
        assert response.json()["admin_tier"] == "administration"
