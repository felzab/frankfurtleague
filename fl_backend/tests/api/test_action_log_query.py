from datetime import UTC, datetime
from typing import Any

import pytest

from app.api.action_log.schemas import FLActionLogFilterPayload
from app.api.action_log.services import build_action_log_query
from tests.app_client import app_under_test

# Escaped, so a typed bracket finds a bracket: left raw it is a group that matches rows it should not, or a pattern the server refuses.
ADLER_U17: dict[str, Any] = {"$regex": r"Adler\ \(U17\)", "$options": "i"}


def utc(month: int, day: int, hour: int) -> datetime:
    return datetime(2026, month, day, hour, tzinfo=UTC)


@pytest.mark.parametrize(
    ("filters", "query"),
    [
        pytest.param(
            {"from_day": "2026-07-01"},
            {"at": {"$gte": utc(6, 30, 22)}},
            id="a summer day, two hours ahead of UTC",
        ),
        pytest.param(
            {"from_day": "2026-03-29"},
            {"at": {"$gte": utc(3, 28, 23)}},
            id="the day the clock moves, which starts an hour ahead",
        ),
        pytest.param(
            {"q": " Adler (U17) "},
            {"$or": [{"team": ADLER_U17}, {"saison_id": ADLER_U17}, {"label": ADLER_U17}]},
            id="a metacharacter in the search",
        ),
        pytest.param({"q": "   "}, {}, id="a blank search, which is none"),
        pytest.param(
            {"q": "Adler (U17)", "q_actions": ["ban.added"], "type": ["ban"]},
            {
                "action": {"$in": ["ban.added", "ban.removed"]},
                "$or": [{"team": ADLER_U17}, {"saison_id": ADLER_U17}, {"label": ADLER_U17}, {"action": {"$in": ["ban.added"]}}],
            },
            id="the acts a search names, one more place it is found, inside the type chosen",
        ),
        pytest.param(
            {"type": ["ban", "address_change"]},
            {"action": {"$in": ["ban.added", "ban.removed", "address_change.started", "address_change.discarded", "address_change.stopped"]}},
            id="the type's expansion",
        ),
        pytest.param({"by": "kontakt"}, {"by": "kontakt"}, id="who, an equality"),
        # Every season numbers its fixtures from 1 again, so the number alone would find another season's too.
        pytest.param({"saison_id": "2026", "spiel_nr": 1}, {"saison_id": "2026", "spiel_nr": 1}, id="a fixture, by its season and number"),
    ],
)
def test_a_filter_compiles_to_what_the_store_compares(filters: dict[str, Any], query: dict[str, Any]):
    """A wrong term hides rows and nothing fails: the page reads as a shorter log."""

    assert build_action_log_query(FLActionLogFilterPayload.model_validate(filters)) == query


def test_the_read_puts_nothing_in_a_query_string():
    """`http.answered` keeps a query string for 30 days and scrubs only an address from it, so a filter there keeps what a search typed."""

    operation = app_under_test().openapi()["paths"]["/api/action_log/view"]["post"]

    assert [parameter for parameter in operation.get("parameters", []) if parameter["in"] == "query"] == []
