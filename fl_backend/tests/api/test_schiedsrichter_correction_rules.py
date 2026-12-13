"""An administrator's save of an unanswered referee as the editor composes it: who typed the address the row holds."""

from typing import Any

import pytest
from bson import ObjectId

from app.api.schiedsrichter.services import EINWILLIGUNG_FIELD, compose_correction_update

CLUB = ObjectId("6890a1b2c3d4e5f607840001")
TYPED = "erika.mustermann@example.com"
TODAY = "2026-04-01"


def club_entry(*, inactive_since: str | None) -> dict[str, Any]:
    """The fields the editor's save projects of a referee the club entered, who has not answered."""

    return {"kontakt": {"email": TYPED}, EINWILLIGUNG_FIELD: None, "inactive_since": inactive_since, "entered_by_team_id": CLUB}


@pytest.mark.parametrize("inactive_since", [None, "2026-03-01"], ids=["live", "retired"])
def test_a_corrected_address_is_the_leagues_entry_and_a_kept_one_stays_the_clubs(inactive_since: str | None):
    """The club's card shows an unanswered referee's address only where the club typed it, so the league's typing takes it off."""

    stored = club_entry(inactive_since=inactive_since)

    def saved(email: str) -> dict[str, Any]:
        update, _ = compose_correction_update(
            stored=stored, payload={"kontakt": {"phone": None, "email": email}}, payload_email=email, today=TODAY
        )
        return update["$set"]

    assert saved("erika.m@example.com")["entered_by_team_id"] is None
    assert "entered_by_team_id" not in saved(TYPED)
