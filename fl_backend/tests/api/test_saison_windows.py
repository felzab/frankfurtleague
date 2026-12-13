from http import HTTPStatus
from typing import Any, ClassVar

import pytest
from pydantic import ValidationError

from app.api.bewerbungen.services import saison_takes_bewerbungen
from app.api.registrierungen.services import saison_takes_registrierungen
from app.api.saisons.schemas import FLPatchSaisonPayload, FLSaisonRegistrierung
from app.api.saisons.services import entry_is_a_nominee, find_registrierung_window_refusal
from app.core.codes import Code
from app.core.exceptions import FieldFault

START, END = "2026-03-01", "2026-04-30"

# A day inside the span, so a case moving one field moves the only thing under test.
INSIDE = "2026-04-01"


class TestTheBewerbungWindow:
    """A closed application window taking a submission puts a school in the triage queue the league said it would not take."""

    WINDOW: ClassVar[dict[str, Any]] = {"open": True, "start": START, "end": END}

    def runs(self, *, bewerbung: Any = WINDOW, today: str = INSIDE, saison_status: str = "future") -> bool:
        return saison_takes_bewerbungen(saison_status=saison_status, bewerbung=bewerbung, today=today)

    @pytest.mark.parametrize("today", ["2026-02-28", "2026-05-01"], ids=["the day before", "the day after"])
    def test_a_day_outside_the_span_takes_none(self, today: str):
        assert self.runs(today=today) is False

    @pytest.mark.parametrize("today", [START, END], ids=["the first day", "the last day"])
    def test_each_bound_day_takes_one(self, today: str):
        """A bound read as excluded turns away a school applying on the day the league named."""

        assert self.runs(today=today) is True

    def test_a_paused_window_takes_none_inside_its_span(self):
        """The dates still run, and the pause is the whole answer: a paused form taking a submission is a pause doing nothing."""

        assert self.runs(bewerbung={**self.WINDOW, "open": False}) is False

    def test_a_saison_recording_no_window_takes_none(self):
        assert self.runs(bewerbung=None) is False

    @pytest.mark.parametrize("saison_status", ["active", "past"])
    def test_a_saison_that_has_begun_takes_none_while_its_dates_still_run(self, saison_status: str):
        """Only a planned season takes an entry, so an application taken later waits for its deletion mail, accepted never."""

        assert self.runs(saison_status=saison_status) is False


class TestTheRegistrierungWindow:
    """A link open where the league closed it, or shut to a late pupil, whose window's `end` makes a nominee rather than closing."""

    WINDOW: ClassVar[dict[str, Any]] = {"open": True, "end": END}

    def runs(self, *, registrierung: Any = WINDOW, saison_status: str = "active") -> bool:
        return saison_takes_registrierungen(saison_status=saison_status, registrierung=registrierung)

    def test_a_saison_not_yet_activated_takes_none(self):
        """The window opens at the activation: a link minted while the season is `future` opens nothing before it."""

        assert self.runs(saison_status="future") is False

    def test_a_saison_that_has_ended_takes_none(self):
        """A link minted while the season ran outlives it, and its stored dates alone would still admit."""

        assert self.runs(saison_status="past") is False

    def test_a_paused_link_takes_none(self):
        """The window still runs, and the pause is the whole answer."""

        assert self.runs(registrierung={**self.WINDOW, "open": False}) is False

    def test_a_saison_recording_no_window_takes_none(self):
        assert self.runs(registrierung=None) is False

    @pytest.mark.parametrize(
        ("end", "refused"),
        [("2026-02-28", False), (START, True)],
        ids=["ending the day before the start", "ending on the start"],
    )
    def test_a_window_reaching_the_start_is_refused_on_its_end(self, end: str, refused: bool):
        """Saved, a window reaching the start enters a pupil joining after play began as an ordinary registration."""

        fault = find_registrierung_window_refusal(start_date=START, registrierung=FLSaisonRegistrierung(open=True, end=end))

        assert fault == (
            FieldFault(
                path=("registrierung", "end"),
                code=Code.REGISTRIERUNG_WINDOW_REACHES_SAISON_START,
                status=HTTPStatus.UNPROCESSABLE_CONTENT,
                bounds={"latest": "2026-02-28"},
            )
            if refused
            else None
        )


class TestTheNominee:
    """The one verdict the marker, the cap and the link's page read: wrong, a late pupil is capped or an early one marked for good."""

    WINDOW: ClassVar[dict[str, Any]] = {"open": True, "end": END}

    def test_the_last_day_of_the_window_is_an_ordinary_entry(self):
        assert entry_is_a_nominee(registrierung=self.WINDOW, day=END) is False

    def test_the_day_after_it_is_a_nominee(self):
        assert entry_is_a_nominee(registrierung=self.WINDOW, day="2026-05-01") is True

    def test_a_saison_storing_no_window_never_closes_it(self):
        assert entry_is_a_nominee(registrierung=None, day="2026-05-01") is False


class TestTheSaisonsSpans:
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
        """Each rule sits at the end it judges: one raised at the model's own path reaches the wire naming no box, and no form shows it."""
        assert saison()["start_date"] == "2026-01-01"

        with pytest.raises(ValidationError) as failure:
            FLPatchSaisonPayload.model_validate(self.payload(saison, **overrides))

        # The wire's `path` is this `loc`, less FastAPI's `body`.
        assert [(error["type"], error["loc"], error.get("ctx")) for error in failure.value.errors()] == [refused]


class TestTheSaisonsWindowsAreRequiredWithNoDefault:
    """Parametrised over both windows: a default added to either would leave the other's case green."""

    @pytest.mark.parametrize("field", ["bewerbung", "registrierung"])
    def test_a_payload_omitting_a_window_is_refused_rather_than_closing_it(self, saison, field, assert_rejects):
        body = {key: value for key, value in TestTheSaisonsSpans.payload(saison).items() if key != field}

        assert_rejects(FLPatchSaisonPayload, body, field)
