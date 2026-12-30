from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

import pytest
from bson import ObjectId

from app.api.saisons.schemas import FLLandingOpeningSpiel, FLLandingSide, FLPodium, FLSaisonRecord, FLSaisonStagesResponse
from app.api.saisons.services import compose_stages
from app.api.spieltage.schemas import FLSpieltag
from app.api.spieltage.services import build_spielplan, next_spieltag_id
from tests.documents import joined_spiel_document, saison_document, spiel_document, spieltag_document

SAISON = "2027"

FIRST, SECOND, FINALE = (ObjectId(f"6890a1b2c3d4e5f60730000{place}") for place in (1, 2, 3))

FIRST_END = "2027-03-24"
# The first matchday's end once a postponed match of it has its new day, over the second matchday's dates.
STRETCHED = "2027-05-05"


def spieltag_rows(first_end: str = FIRST_END) -> list[dict[str, Any]]:
    """Out of playing order, as a read without a sort may answer them."""

    return [
        spieltag_document(spieltag_id, SAISON, position, saison_phase=phase, start=start, end=end)
        for spieltag_id, position, phase, start, end in (
            (FINALE, 1, "finale", "2027-05-09", "2027-05-09"),
            (SECOND, 2, "gruppenphase", "2027-04-10", "2027-04-14"),
            (FIRST, 1, "gruppenphase", "2027-03-20", first_end),
        )
    ]


SPIELTAGE = [FLSpieltag.model_validate(row) for row in spieltag_rows()]

PODIUM: FLPodium = (FLLandingSide(name="Ahorn", shorthand="AHO"), None, None, None)

WINDOWS: dict[str, Any] = {
    "start_date": "2027-03-15",
    "end_date": "2027-06-30",
    "bewerbung": {"open": True, "start": "2026-11-06", "end": "2027-01-05"},
    "registrierung": {"open": True, "end": "2027-03-01"},
}
NO_WINDOW = {"registrierung": None}
PAUSED = {"bewerbung": {**WINDOWS["bewerbung"], "open": False}, "registrierung": {**WINDOWS["registrierung"], "open": False}}


def stages(
    status: str,
    today: str,
    *,
    spieltage: Sequence[FLSpieltag] = SPIELTAGE,
    unplayed: tuple[ObjectId, ...] = (FIRST, SECOND, FINALE),
    opening_spiel: FLLandingOpeningSpiel | None = None,
    podium: FLPodium | None = None,
    **fields: Any,
) -> FLSaisonStagesResponse:
    """A drawn season on `today`, its matchdays in `unplayed` each holding a match still to be played, which has no day."""

    saison = saison_document(SAISON, status, **{**WINDOWS, "spielplan": {"generated_at": "2027-02-01"}, **fields})

    return compose_stages(
        saison=FLSaisonRecord.model_validate(saison),
        spieltage=spieltage,
        unplayed=[(spieltag_id, None) for spieltag_id in unplayed],
        opening_spiel=opening_spiel,
        podium=podium,
        today=today,
    )


@pytest.mark.parametrize(
    ("status", "time", "served"),
    [
        # 18:30 on a winter day in Berlin, which a day and time read as UTC would place an hour late.
        pytest.param("active", "18:30:00", {"time": "18:30:00", "anpfiff_at": datetime(2027, 3, 20, 17, 30, tzinfo=UTC)}, id="a-timed-opening"),
        pytest.param("active", None, {"time": None, "anpfiff_at": None}, id="an-untimed-opening"),
        pytest.param("future", "18:30:00", None, id="a-planned-saison-withholds-it"),
    ],
)
def test_the_opening_spiel_is_served_with_its_kick_off_once_the_draw_is_shown(status: str, time: str | None, served: dict[str, Any] | None):
    """The kick-off is what the countdown counts to, and a planned season's opening day would tell a visitor of its draw."""

    opening = FLLandingOpeningSpiel(date="2027-03-20", time=time, spieltag_position=1, team1=None, team2=None, sonderereignis=None)
    answer = stages(status, "2027-03-01", opening_spiel=opening).model_dump()["opening_spiel"]

    assert (answer and {key: answer[key] for key in ("time", "anpfiff_at")}) == served


@pytest.mark.parametrize(
    ("today", "fields", "expected"),
    [
        pytest.param("2026-11-05", {}, ("bewerbung", False), id="before-the-window"),
        pytest.param("2026-11-05", {"bewerbung": None}, ("bewerbung", False), id="no-window-set"),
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
        pytest.param("2027-03-14", (FIRST, SECOND, FINALE), NO_WINDOW, ("registrierung", False), ["coming"] * 3, id="no-registration-window"),
        pytest.param(
            "2027-03-15", (FIRST, SECOND, FINALE), NO_WINDOW, ("spieltag", False), ["now", "coming", "coming"], id="no-window-from-the-start-on"
        ),
        pytest.param("2027-03-02", (FIRST, SECOND, FINALE), {}, ("spieltag", False), ["now", "coming", "coming"], id="after-registration"),
        pytest.param("2027-03-20", (FIRST, SECOND, FINALE), {}, ("spieltag", True), ["now", "coming", "coming"], id="a-running-matchday"),
        pytest.param("2027-03-30", (SECOND, FINALE), {}, ("spieltag", False), ["done", "now", "coming"], id="between-matchdays"),
        pytest.param("2027-04-20", (FIRST, FINALE), {}, ("spieltag", False), ["coming", "done", "now"], id="a-postponed-match"),
    ],
)
def test_the_stage_a_running_saison_stands_at(
    today: str, unplayed: tuple[ObjectId, ...], fields: dict[str, Any], expected: tuple[str, bool], states: list[str]
):
    answer = stages("active", today, unplayed=unplayed, **fields)

    assert answer.now is not None and (answer.now.stage, answer.now.running) == expected
    assert [spieltag.id for spieltag in answer.spieltage] == [FIRST, SECOND, FINALE]
    assert [spieltag.state for spieltag in answer.spieltage] == states


def test_a_running_saison_whose_draw_was_taken_back_is_not_over():
    """No stage reads as a season played to its end, which a late player's link and the line's marks both follow."""

    now = stages("active", "2027-03-02", spieltage=(), unplayed=(), spielplan=None).now

    assert now is not None and (now.stage, now.running) == ("spieltag", False)


@pytest.mark.parametrize(
    ("today", "first_end", "unplayed", "states", "running"),
    [
        pytest.param(
            "2027-03-30",
            STRETCHED,
            [(FIRST, STRETCHED), (SECOND, "2027-04-10")],
            ["coming", "now", "done"],
            False,
            id="a-day-between-matchdays",
        ),
        pytest.param(
            "2027-04-12",
            STRETCHED,
            [(FIRST, "2027-04-13"), (SECOND, "2027-04-14")],
            ["now", "coming", "done"],
            True,
            id="the-postponed-match-next",
        ),
        pytest.param(
            "2027-04-12", STRETCHED, [(FIRST, "2027-04-12"), (SECOND, "2027-04-12")], ["coming", "now", "done"], True, id="both-on-one-day"
        ),
        pytest.param(
            STRETCHED, STRETCHED, [(FIRST, STRETCHED), (FINALE, "2027-05-09")], ["now", "done", "coming"], True, id="the-postponed-match's-day"
        ),
        pytest.param(
            "2027-04-11", STRETCHED, [(FIRST, STRETCHED), (SECOND, None)], ["coming", "now", "done"], True, id="the-running-matchday-undated"
        ),
        pytest.param(
            "2027-04-11",
            STRETCHED,
            [(FIRST, STRETCHED), (FIRST, None), (SECOND, "2027-04-14")],
            ["coming", "now", "done"],
            True,
            id="one-postponed-dated-and-one-not",
        ),
        pytest.param(
            "2027-03-10",
            STRETCHED,
            [(FIRST, STRETCHED), (FIRST, None), (SECOND, "2027-04-14")],
            ["now", "coming", "done"],
            False,
            id="a-stretched-matchday-ahead",
        ),
        pytest.param(
            "2027-03-25",
            FIRST_END,
            [(FIRST, FIRST_END), (SECOND, "2027-04-10"), (FINALE, None)],
            ["done", "now", "coming"],
            False,
            id="yesterday's-result-missing",
        ),
        pytest.param("2027-05-10", FIRST_END, [(FIRST, None), (FINALE, "2027-05-09")], ["now", "done", "done"], False, id="no-match-ahead"),
    ],
)
def test_the_stage_and_the_spielplan_stand_on_the_next_match_s_matchday(
    today: str, first_end: str, unplayed: list[tuple[ObjectId, str | None]], states: list[str], running: bool
):
    """One postponed match would otherwise hold both pages on a matchday long past, and nothing fail."""

    rows = spieltag_rows(first_end)
    spiele = [
        joined_spiel_document(spiel_document(spiel_id=ObjectId(), saison_id=SAISON, spiel_nr=nr, spieltag_id=spieltag_id, date=day))
        for nr, (spieltag_id, day) in enumerate(unplayed, start=1)
    ]
    answer = compose_stages(
        saison=FLSaisonRecord.model_validate(saison_document(SAISON, "active", **WINDOWS)),
        spieltage=[FLSpieltag.model_validate(row) for row in rows],
        unplayed=unplayed,
        opening_spiel=None,
        podium=None,
        today=today,
    )

    assert [spieltag.state for spieltag in answer.spieltage] == states
    assert answer.now is not None and answer.now.running is running
    assert next_spieltag_id(build_spielplan(rows, spiele), saison_status="active", today=today) == answer.spieltage[states.index("now")].id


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
        unplayed=[],
        opening_spiel=None,
        podium=None,
        today="2027-02-10",
    )

    assert drawn == undrawn
    assert drawn.spieltage == []
