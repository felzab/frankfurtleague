"""The administration's reads of the referees: where each entry stands, and nothing of the person past what a page shows."""

from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.schiedsrichter.admin_router import get_schiedsrichter, get_schiedsrichter_by_id
from app.api.schiedsrichter.schemas import FLSchiedsrichterAdmin
from app.api.schiedsrichter.services import compose_admin_editor, state_of
from app.core.collections import Collection
from tests.database import a_clean_database
from tests.documents import confirmed_schiedsrichter_document, schiedsrichter_document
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


DORA_OID = ObjectId("6890a1b2c3d4e5f608510004")
RETIRED = {"inactive_since": "2026-11-01"}


def unanswered(*, email: str = "dora@example.org", **fields: Any) -> dict[str, Any]:
    """Dora, who never answered her link."""

    return schiedsrichter_document(DORA_OID, email=email, name="Dora Dietz", default_payment=20, einwilligung=None, **fields)


@pytest.mark.parametrize(
    ("stored", "mails"),
    [
        pytest.param(unanswered(**RETIRED), True, id="retired, never answered, an address the rule takes"),
        pytest.param(unanswered(), False, id="not retired"),
        pytest.param(
            confirmed_schiedsrichter_document(DORA_OID, "dora@example.org", "Dora Dietz", confirmed_at="2026-11-03", **RETIRED),
            False,
            id="retired, answered",
        ),
        # Stored before the address rule moved: the rule refuses it, and every record still holds one.
        pytest.param(unanswered(email="no-address", **RETIRED), False, id="retired, never answered, a stored address the rule refuses"),
    ],
)
def test_the_editor_is_told_whether_bringing_the_schiedsrichter_back_mails_them(stored: Mapping[str, Any], mails: bool):
    """A question before the press naming a mail it never sends, or none it does, misleads the administrator about whom it reaches."""

    served = FLSchiedsrichterAdmin.model_validate(compose_admin_editor(stored, today=TODAY))

    assert served.reactivation_mails_link is mails


ANNA_OID = ObjectId("6890a1b2c3d4e5f608510001")
BEN_OID = ObjectId("6890a1b2c3d4e5f608510002")
CARL_OID = ObjectId("6890a1b2c3d4e5f608510003")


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
