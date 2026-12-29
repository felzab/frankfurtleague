from collections.abc import Mapping
from typing import Any, Final

import pytest

from app.api.registrierungen.services import compose_person_update
from app.shared.einwilligung_evidence import compose_choices, compose_initial, compose_mail_withdrawal, compose_renewed, is_given
from tests.documents import person_choices

# Three instants, in order, spelled as the clock stamps one.
GIVEN_AT: Final = "2026-04-01T10:30:00+00:00"
WITHDRAWN_AT: Final = "2026-05-02T07:00:00+00:00"
LATER: Final = "2026-07-04T12:00:00+00:00"

# The label a person confirmed under, and a later wording's a press is given under.
CONFIRMED_LABEL: Final = "2026-10-schiedsrichterseite-4"
ACCOUNT_LABEL: Final = "2026-10-schiedsrichterkonto"

GRANT: Final = {"at": GIVEN_AT, "text_version": CONFIRMED_LABEL}

# A referee's record as their confirmation left it: name and pictures granted on the website.
CONFIRMED: Final[Mapping[str, Any]] = compose_initial(
    confirmed_at="2026-04-01",
    chosen={"website_name": True, "website_media": True},
    at=GIVEN_AT,
    text_version=CONFIRMED_LABEL,
)

# The same record once a press withdrew the pictures.
MEDIA_WITHDRAWN: Final[Mapping[str, Any]] = {
    **CONFIRMED,
    "website_media": False,
    "evidence": {**CONFIRMED["evidence"], "website_media": {"at": WITHDRAWN_AT, "text_version": ACCOUNT_LABEL, "given_before": GRANT}},
}


@pytest.mark.parametrize(
    ("block", "given"),
    # `1 == True` in Python: a stored integer is no consent.
    [({"website_media": True}, True), ({"website_media": False}, False), ({"website_media": 1}, False), ({}, False), (None, False)],
)
def test_only_a_stored_yes_grants(block: Any, given: bool):
    assert is_given(block, "website_media") is given


def pressed(saved: Mapping[str, Any], *, value: bool, at: str) -> dict[str, Any]:
    return compose_choices(path="einwilligung", saved=saved, chosen={"website_media": value}, at=at, text_version=ACCOUNT_LABEL)


class TestTheEvidenceOfOneChoice:
    """A press sets the moved choice and its evidence dotted, so `confirmed_at` and every other choice stay as stored."""

    @pytest.mark.parametrize(
        ("saved", "value", "ended"),
        [
            pytest.param(MEDIA_WITHDRAWN, True, None, id="a grant, which keeps nothing of what was before"),
            pytest.param(CONFIRMED, False, GRANT, id="a withdrawal, which keeps the grant it ended"),
            pytest.param(MEDIA_WITHDRAWN, False, GRANT, id="a withdrawal restated, which keeps the grant the first one ended"),
            pytest.param({}, False, None, id="a first no, which ends nothing"),
        ],
    )
    def test_it_keeps_when_under_which_label_and_the_grant_it_ended(self, saved: Mapping[str, Any], value: bool, ended: Any):
        receipt = {"at": LATER, "text_version": ACCOUNT_LABEL, **({} if ended is None else {"given_before": ended})}

        assert pressed(saved, value=value, at=LATER) == {
            "einwilligung.website_media": value,
            "einwilligung.evidence.website_media": receipt,
        }


# A registration confirmed between the record's confirmation and its withdrawal: the name withheld, the pictures granted.
REGISTERED_AT: Final = "2026-04-15T09:00:00+00:00"
REGISTERED_RECEIPT: Final = {"at": REGISTERED_AT, "text_version": "2026-10-spielerseite-5"}
REGISTERED: Final[Mapping[str, Any]] = {
    "website_name": False,
    "website_media": True,
    "confirmed_at": "2026-04-15",
    "evidence": {"website_name": REGISTERED_RECEIPT, "website_media": REGISTERED_RECEIPT},
}


def renew(saved: Mapping[str, Any], renewed: Mapping[str, Any]) -> dict[str, Any]:
    return compose_renewed(path="einwilligung", saved=saved, renewed=renewed)


class TestARenewalFromTheSamePersonsLaterAnswers:
    """`compose_renewed`, the admission's renewal: each choice goes to whichever answer is the newer."""

    def test_a_newer_answer_renews_its_choice_and_an_older_one_leaves_the_stored(self):
        """The stored withdrawal of the pictures postdates the registration; the name's grant does not."""

        assert renew(MEDIA_WITHDRAWN, REGISTERED) == {
            "einwilligung.confirmed_at": "2026-04-15",
            "einwilligung.website_name": False,
            "einwilligung.evidence.website_name": {**REGISTERED_RECEIPT, "given_before": GRANT},
        }

    @pytest.mark.parametrize(
        ("registered_on", "carried"),
        [
            pytest.param("2026-03-15", False, id="confirmed before the stored record"),
            pytest.param("2026-04-01", True, id="confirmed the same day"),
            pytest.param("2026-04-15", True, id="confirmed after it"),
        ],
    )
    def test_an_older_registrierung_moves_not_the_records_stamp(self, registered_on: str, carried: bool):
        """Admitted after a newer one, it keeps the newer choices and must not date the record by its older confirmation."""

        update = renew(CONFIRMED, {**REGISTERED, "confirmed_at": registered_on})

        assert ("einwilligung.confirmed_at" in update) is carried, "the stamp moved against the stored confirmation's day"

    def test_a_returning_pupil_takes_the_answers_they_gave(self):
        """Every no lands, each naming the grant it ended, or the name would stay published."""

        saved = compose_initial(
            confirmed_at="2025-09-01", chosen=dict.fromkeys(person_choices(), True), at="2025-09-01T08:00:00+00:00", text_version="2025-09"
        )
        registrierung = {
            "first_name": "Ida",
            "last_name": "Muster",
            "birth_date": "2009-05-04",
            "einwilligung": compose_initial(
                confirmed_at="2026-10-01", chosen=person_choices(), at="2026-10-01T08:00:00+00:00", text_version="2026-10"
            ),
        }

        update = compose_person_update(registrierung_raw=registrierung, saved=saved, address="ida@example.com")

        assert set(update) == {"$set"}
        stamp = {
            "at": "2026-10-01T08:00:00+00:00",
            "text_version": "2026-10",
            "given_before": {"at": "2025-09-01T08:00:00+00:00", "text_version": "2025-09"},
        }
        assert {key: value for key, value in update["$set"].items() if key.startswith("einwilligung.")} == {
            "einwilligung.confirmed_at": "2026-10-01",
            **{f"einwilligung.{choice}": False for choice in person_choices()},
            **{f"einwilligung.evidence.{choice}": stamp for choice in person_choices()},
        }

    def test_instants_are_compared_as_instants(self):
        """Two spellings of one instant are a tie, which a comparison of the strings would order."""

        # `CONFIRMED`'s name was given at `GIVEN_AT`, spelled here in German summer time.
        offset = {
            **REGISTERED,
            "evidence": {**REGISTERED["evidence"], "website_name": {"at": "2026-04-01T12:30:00+02:00", "text_version": "x"}},
        }

        assert "einwilligung.website_name" not in renew(CONFIRMED, offset)

    def test_a_withdrawal_by_mail_on_the_registrierung_is_carried_with_its_mark(self):
        """It cites no wording, the person having used their own words, and names the grant it ended on the pupil's record."""

        granted = {**REGISTERED, "website_name": True}
        moved = compose_mail_withdrawal(blocks={"einwilligung": granted}, choices=["website_name"], at=WITHDRAWN_AT)
        withdrawn = {
            **granted,
            "website_name": False,
            "evidence": {**granted["evidence"], "website_name": moved["einwilligung.evidence.website_name"]},
        }

        assert renew(CONFIRMED, withdrawn)["einwilligung.evidence.website_name"] == {
            "at": WITHDRAWN_AT,
            "via": "mail",
            "given_before": GRANT,
        }
