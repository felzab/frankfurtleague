from typing import Any

import pytest
from bson import ObjectId
from pydantic import ValidationError

from app.api.saisons.schemas import FLPatchSaisonPayload
from app.api.spieler.schemas import (
    FLPatchKaderRowPayload,
    FLPatchSpielerSaisonPayload,
    FLSpielerRecord,
)
from app.api.spieltage.schemas import FLPatchSpieltagPayload
from app.api.teams.schemas import FLAustrittPayload
from tests.documents import spieler_document


class TestSpieler:
    @pytest.mark.parametrize(
        "extra",
        [pytest.param({"team_id": str(ObjectId())}, id="team_id"), pytest.param({"is_nachnominiert": True}, id="is_nachnominiert")],
    )
    def test_a_kader_edit_refuses_a_field_it_does_not_declare(self, extra: dict[str, Any], assert_rejects):
        """A seat holder's edit `$set`s this model's fields, and each of these two is refused by `extra="forbid"` alone.

        `team_id` would move a pupil to another club, and `is_nachnominiert` would let a seat holder stand a row outside
        `max_kader_size`.
        """

        body = {"nummer": "11", "position": "Tor", "stufe": "Q1", "rolle": None, "version": 0}

        # The body parses as it stands, so the refusal is the extra field's.
        FLPatchKaderRowPayload.model_validate(body)
        refused = assert_rejects(FLPatchKaderRowPayload, {**body, **extra}, next(iter(extra)))

        assert [error["type"] for error in refused.errors()] == ["extra_forbidden"]

    def test_the_record_refuses_a_person_stored_without_an_address(self):
        """No write stores such a person, so the read-back is the one place a hand edit blanking one shows.

        Without an address the person is out of every erasure's reach, each finding a person by address.
        """

        with pytest.raises(ValidationError):
            FLSpielerRecord.model_validate(spieler_document(ObjectId(), first_name="Max", last_name="Mustermann", email=None))

    @pytest.mark.parametrize("absent", [True, False], ids=["absent", "null"])
    def test_the_person_patch_requires_a_birthdate(self, absent: bool):
        """No default and no null, so neither a form that forgot the field nor a cleared picker clears a stored date."""

        names = {"first_name": "Max", "last_name": "Mustermann", "nummer": None, "position": None, "stufe": None, "rolle": None, "version": 0}

        with pytest.raises(ValidationError):
            FLPatchSpielerSaisonPayload.model_validate(names if absent else {**names, "birth_date": None})


class TestEinwilligung:
    """The consent record: what may be published, and whether anyone confirmed it."""

    def test_the_patch_payload_carries_no_consent_field(self):
        """`patch_spieler_saison` `$set`s this model's fields, so a field here would let a name correction rewrite what somebody agreed to."""

        assert "einwilligung" not in FLPatchSpielerSaisonPayload.model_fields


class TestTheMatchdaysSpan:
    """`refuse_reversed_span` under the matchday payload, which names the span by its kind."""

    def test_refuses_a_matchday_ending_before_it_begins(self):
        with pytest.raises(ValidationError) as failure:
            FLPatchSpieltagPayload.model_validate({"start": "2026-09-05", "end": "2026-09-04", "version": 0})

        # At the end it judges, as the wire's path names it: a refusal at the model's own path reaches no box.
        assert [(error["type"], error["loc"], error.get("ctx")) for error in failure.value.errors()] == [
            ("spieltag_ends_before_start", ("end",), {"start": "2026-09-05"})
        ]


class TestTheSeasonsSpans:
    """`refuse_reversed_span` under every caller, each naming its span by a kind of its own."""

    @staticmethod
    def payload(saison, **overrides: Any) -> dict[str, Any]:
        """The stored season narrowed to the payload's keys: `extra="forbid"` refuses `_id` and `status`."""

        stored = saison()

        return {
            "start_date": stored["start_date"],
            "end_date": stored["end_date"],
            "rules": stored["rules"],
            "bewerbung": {"open": True, "start": "2025-09-01", "end": "2025-10-31"},
            "registrierung": {"open": True, "end": "2025-12-15"},
            "version": 0,
            **overrides,
        }

    @pytest.mark.parametrize(
        ("overrides", "refused"),
        [
            pytest.param(
                {"start_date": "2026-06-30", "end_date": "2026-01-01"},
                ("saison_ends_before_start", ("end_date",), {"start": "2026-06-30"}),
                id="the season's end",
            ),
            pytest.param(
                {"bewerbung": {"open": True, "start": "2025-10-31", "end": "2025-09-01"}},
                ("bewerbung_window_ends_before_start", ("bewerbung", "end"), {"start": "2025-10-31"}),
                id="the application window's end",
            ),
        ],
    )
    def test_refuses_each_span_at_its_end_with_its_kind_and_bound(self, saison, overrides, refused):
        """Each rule sits at the end it judges: one raised at the model's own path reaches the wire naming no box, and no form shows it.

        The wire's `path` is this `loc`, `app/core/exception_handlers.py :: _refused_field` dropping only FastAPI's `body`.
        """
        assert saison()["start_date"] == "2026-01-01"

        with pytest.raises(ValidationError) as failure:
            FLPatchSaisonPayload.model_validate(self.payload(saison, **overrides))

        assert [(error["type"], error["loc"], error.get("ctx")) for error in failure.value.errors()] == [refused]


class TestTheSeasonsWindowsAreRequiredWithNoDefault:
    """Parametrised over both windows: a default added to either would leave the other's case green."""

    @pytest.mark.parametrize("field", ["bewerbung", "registrierung"])
    def test_a_payload_omitting_a_window_is_refused_rather_than_closing_it(self, saison, field, assert_rejects):
        body = {key: value for key, value in TestTheSeasonsSpans.payload(saison).items() if key != field}

        assert_rejects(FLPatchSaisonPayload, body, field)


def test_a_payload_refuses_spaces_alone_where_its_field_has_a_floor(assert_rejects):
    """`min_length` counts characters, so without the payload base's strip spaces alone are stored and served as empty."""

    body = {"type": "rueckzug", "reason": "Zu wenige Spieler", "date": "2026-03-01"}

    # The body parses as it stands, or a mistyped key would be refused under the field's own name.
    FLAustrittPayload.model_validate(body)
    assert_rejects(FLAustrittPayload, {**body, "reason": "   "}, "reason")
