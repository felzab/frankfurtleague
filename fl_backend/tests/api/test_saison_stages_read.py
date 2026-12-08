from typing import Any

import pytest
from bson import ObjectId

from app.api.saisons.schemas import FLLandingSide, FLPodium, FLSaisonRecord, FLSaisonStagesResponse
from app.api.saisons.services import compose_stages
from app.api.spieltage.schemas import FLSpieltag
from tests.documents import saison_document, spieltag_document

SAISON = "2027"

FIRST, SECOND, FINALE = (ObjectId(f"6890a1b2c3d4e5f60730000{place}") for place in (1, 2, 3))

# Out of playing order, as a read without a sort may answer them.
SPIELTAGE = [
    FLSpieltag.model_validate(spieltag_document(spieltag_id, SAISON, position, saison_phase=phase, start=start, end=end))
    for spieltag_id, position, phase, start, end in (
        (FINALE, 1, "finale", "2027-05-09", "2027-05-09"),
        (SECOND, 2, "gruppenphase", "2027-04-10", "2027-04-14"),
        (FIRST, 1, "gruppenphase", "2027-03-20", "2027-03-24"),
    )
]

PODIUM: FLPodium = (FLLandingSide(name="Ahorn", shorthand="AHO"), None, None, None)

WINDOWS: dict[str, Any] = {
    "start_date": "2027-03-15",
    "end_date": "2027-06-30",
    "bewerbung": {"open": True, "start": "2026-11-06", "end": "2027-01-05"},
    "registrierung": {"open": True, "end": "2027-03-01"},
}
PAUSED = {"bewerbung": {**WINDOWS["bewerbung"], "open": False}, "registrierung": {**WINDOWS["registrierung"], "open": False}}


def stages(
    status: str, today: str, *, unplayed: tuple[ObjectId, ...] = (FIRST, SECOND, FINALE), podium: FLPodium | None = None, **fields: Any
) -> FLSaisonStagesResponse:
    """A drawn season on `today`, its matchdays in `unplayed` holding a match still to be played."""

    saison = saison_document(SAISON, status, **{**WINDOWS, "spielplan": {"generated_at": "2027-02-01"}, **fields})

    return compose_stages(saison=FLSaisonRecord.model_validate(saison), spieltage=SPIELTAGE, unplayed_ids=unplayed, podium=podium, today=today)


@pytest.mark.parametrize(
    ("today", "fields", "expected"),
    [
        pytest.param("2026-11-05", {}, ("bewerbung", False), id="before-the-window"),
        pytest.param("2026-11-05", {"bewerbung": None}, ("bewerbung", False), id="no-window-set"),
        pytest.param("2026-11-06", {}, ("bewerbung", True), id="the-window's-first-day"),
        pytest.param("2027-01-05", {}, ("bewerbung", True), id="the-window's-last-day"),
        pytest.param("2026-12-01", PAUSED, ("bewerbung", False), id="a-paused-window"),
        pytest.param("2027-01-06", {}, ("teams", False), id="after-the-window"),
    ],
)
def test_the_stage_a_planned_saison_stands_at(today: str, fields: dict[str, Any], expected: tuple[str, bool]):
    now = stages("future", today, **fields).now

    assert now is not None and (now.stage, now.running) == expected


@pytest.mark.parametrize(
    ("today", "unplayed", "fields", "expected", "states"),
    [
        pytest.param("2027-03-01", (FIRST, SECOND, FINALE), {}, ("registrierung", True), ["coming"] * 3, id="registration"),
        pytest.param("2027-02-20", (FIRST, SECOND, FINALE), PAUSED, ("registrierung", False), ["coming"] * 3, id="registration-paused"),
        pytest.param("2027-03-02", (FIRST, SECOND, FINALE), {}, ("spieltag", False), ["now", "coming", "coming"], id="after-registration"),
        pytest.param("2027-03-20", (FIRST, SECOND, FINALE), {}, ("spieltag", True), ["now", "coming", "coming"], id="a-running-matchday"),
        pytest.param("2027-03-30", (SECOND, FINALE), {}, ("spieltag", False), ["done", "now", "coming"], id="between-matchdays"),
        pytest.param("2027-04-20", (FIRST, FINALE), {}, ("spieltag", False), ["now", "done", "coming"], id="a-postponed-match"),
    ],
)
def test_the_stage_a_running_saison_stands_at(
    today: str, unplayed: tuple[ObjectId, ...], fields: dict[str, Any], expected: tuple[str, bool], states: list[str]
):
    answer = stages("active", today, unplayed=unplayed, **fields)

    assert answer.now is not None and (answer.now.stage, answer.now.running) == expected
    assert [spieltag.id for spieltag in answer.spieltage] == [FIRST, SECOND, FINALE]
    assert [spieltag.state for spieltag in answer.spieltage] == states


# A group match never replayed, beside a podium or in a finished season.
@pytest.mark.parametrize(("status", "podium"), [("active", PODIUM), ("past", None)], ids=["decided", "finished"])
def test_nothing_is_now_or_ahead_once_a_saison_is_over(status: str, podium: FLPodium | None):
    answer = stages(status, "2027-05-20", unplayed=(FIRST,), podium=podium)

    assert (answer.now, answer.podium, [spieltag.state for spieltag in answer.spieltage]) == (None, podium, ["done"] * 3)


def test_a_drawn_planned_saison_answers_as_an_undrawn_one():
    """An administrator draws and rearranges before the activation, so a matchday served then shows a visitor fixtures that still move."""

    drawn = stages("future", "2027-02-10", podium=PODIUM)
    undrawn = compose_stages(
        saison=FLSaisonRecord.model_validate(saison_document(SAISON, "future", **WINDOWS)),
        spieltage=[],
        unplayed_ids=(),
        podium=None,
        today="2027-02-10",
    )

    assert drawn == undrawn
    assert (drawn.spieltage, drawn.phases) == ([], ["gruppenphase", "viertelfinale", "halbfinale", "finale"])
