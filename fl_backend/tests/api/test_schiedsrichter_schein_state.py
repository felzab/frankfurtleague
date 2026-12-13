"""A referee's licence as every page reads it: judged once, on the server's day, so no page compares a date to its own clock."""

import pytest

from app.api.schiedsrichter.schemas import schein_state_of

TODAY = "2027-03-15"


@pytest.mark.parametrize(
    ("expires_on", "state"),
    [(None, "missing"), ("2027-03-14", "missing"), ("2027-03-15", "valid")],
    ids=["never seen", "expired yesterday", "valid through today"],
)
def test_a_licence_stands_through_its_last_day_and_never_without_a_look(expires_on: str | None, state: str):
    """A licence read as standing past its day, or without one, lets a booking name a referee whose licence nobody saw live."""

    assert schein_state_of(expires_on=expires_on, today=TODAY) == state
