from datetime import date, datetime, time, timedelta
from typing import Any

import pytest
from bson import ObjectId

from app.api.spielbestaetigungen.services import (
    AnsetzungState,
    compose_ansetzung,
    deadline_of,
    kostenanteil_of,
    parties_due,
    reason_to_close,
    team_state_of,
)
from app.core import clock
from app.core.clock import days_after

TODAY = "2026-04-01"
ALPHA = ObjectId("6890a1b2c3d4e5f607760001")
BETA = ObjectId("6890a1b2c3d4e5f607760002")
GAMMA = ObjectId("6890a1b2c3d4e5f607760003")
SCHIEDSRICHTER = ObjectId("6890a1b2c3d4e5f6077600c1")


def noon(day: str) -> datetime:
    """Midday of a German day, on the zone the request's clock reads."""

    return datetime.combine(date.fromisoformat(day), time(12), tzinfo=clock.GERMANY)


NOW = noon(TODAY)


def spiel(**overrides: Any) -> dict[str, Any]:
    """A fixture every condition of the mint holds for, a week out, that each case moves one thing of."""

    return {
        "_id": ObjectId("6890a1b2c3d4e5f6077600d1"),
        "date": days_after(day=TODAY, days=7),
        "time": "18:00:00",
        "spielort": {"spielort_id": ObjectId("6890a1b2c3d4e5f6077600b1"), "mietpreis": 80},
        "team1": {"team_id": ALPHA, "tore": None},
        "team2": {"team_id": BETA, "tore": None},
        "schiedsrichter": {"schiedsrichter_id": SCHIEDSRICHTER, "payment": 20},
        "ergebnis": None,
        "elfmeterschiessen": None,
        "sonderereignis": None,
        **overrides,
    }


def row(party: dict[str, Any], **overrides: Any) -> dict[str, Any]:
    """A row about `spiel()`'s Ansetzung as it stands."""

    return {"party": party, "ansetzung": compose_ansetzung(spiel()), **overrides}


TEAM = {"kind": "team", "team_id": ALPHA}
SCHIEDSRICHTER_PARTY = {"kind": "schiedsrichter", "schiedsrichter_id": SCHIEDSRICHTER}


class TestTheDeadline:
    @pytest.mark.parametrize(
        ("days_out", "due_in"),
        [
            pytest.param(1, 0, id="tomorrow is match day"),
            pytest.param(2, 1, id="tomorrow is the day before"),
            pytest.param(7, 1, id="the notice period ends today"),
            pytest.param(9, 2, id="it ends later"),
        ],
    )
    def test_a_short_notice_row_is_due_tomorrow_and_never_on_match_day(self, days_out: int, due_in: int):
        assert deadline_of(date=days_after(day=TODAY, days=days_out), today=TODAY) == days_after(day=TODAY, days=due_in)


class TestATeamsKostenanteil:
    """A wrong, rounded or missing figure reaches every team asked, and nobody checks it."""

    @pytest.mark.parametrize(
        ("days_out", "overrides", "kostenanteil"),
        [
            pytest.param(7, {}, (40.0, 10.0, days_after(day=TODAY, days=2)), id="asked on it"),
            pytest.param(1, {}, (40.0, 10.0, days_after(day=TODAY, days=1)), id="asked the day before the match"),
            pytest.param(8, {"schiedsrichter": None}, (40.0, None, days_after(day=TODAY, days=1)), id="no referee booked"),
            pytest.param(
                8,
                {"spielort": {"mietpreis": 85}, "schiedsrichter": {"payment": 25}},
                (42.5, 12.5, days_after(day=TODAY, days=1)),
                id="odd costs",
            ),
        ],
    )
    def test_its_halves_and_its_due_day(self, days_out: int, overrides: dict[str, Any], kostenanteil: tuple[float, float | None, str]):
        asked_about = spiel(date=days_after(day=TODAY, days=days_out), **overrides)

        assert kostenanteil_of(spiel=asked_about, asked_on=TODAY) == kostenanteil


class TestTheMintFirstAsksInsideItsWindow:
    def test_a_spiel_today_is_asked_of_its_referee_alone_until_the_kick_off(self):
        """A stand-in booked in the morning is asked by mail as anybody; a club's deadline lies before the day."""

        today = spiel(date=TODAY)
        before, after = (clock.german_instant(TODAY, time) for time in ("00:00:00", "23:59:00"))
        due = [parties_due(spiel=today, austritte={}, now=now, asked_before=False) for now in (before, after)]

        assert due == [[SCHIEDSRICHTER_PARTY], []]

    def test_a_team_gone_after_the_spiel_is_still_asked(self):
        """Its exit the day after the fixture, the club still plays it: only an exit by the fixture's day shuts the row."""

        assert parties_due(spiel=spiel(), austritte={ALPHA: days_after(day=spiel()["date"], days=1)}, now=NOW, asked_before=False)

    def test_a_team_gone_on_the_spiels_day_is_not_asked(self):
        """The next close shuts a row its club left by the fixture's day, so a request here would be minted afresh every pass."""

        assert parties_due(spiel=spiel(), austritte={ALPHA: spiel()["date"]}, now=NOW, asked_before=False) == []

    def test_a_spiel_is_first_asked_twenty_one_days_ahead(self):
        """A deadline a week before the match, and two weeks to answer."""

        ahead = [spiel(date=days_after(day=TODAY, days=days)) for days in (21, 22)]

        assert [bool(parties_due(spiel=each, austritte={}, now=NOW, asked_before=False)) for each in ahead] == [True, False]


class TestWhyARowCloses:
    @pytest.mark.parametrize(
        ("party", "overrides", "austritte", "reason"),
        [
            pytest.param(TEAM, {"time": "19:00:00"}, {}, "ansetzung_changed", id="a new hour"),
            pytest.param(TEAM, {"ergebnis": "1:0", "time": "19:00:00"}, {}, "spiel_decided", id="decided and moved"),
            pytest.param(TEAM, {"sonderereignis": "ausgefallen"}, {}, "cancelled", id="called off"),
            pytest.param(TEAM, {"sonderereignis": "nichtantreten_team2"}, {}, "cancelled", id="a no-show entered before the day"),
            pytest.param(TEAM, {"sonderereignis": "nichtantreten_team2", "date": TODAY}, {}, "spiel_decided", id="a no-show on the day"),
            pytest.param(TEAM, {"time": "19:00:00"}, {BETA: TODAY}, "austritt", id="the opponent gone, ahead of the move"),
            # Closed for the exit, the referee would be told the booking is off and asked about the same slot in one pass,
            # and the opponent asked about the new pairing as though for the first time.
            pytest.param(
                SCHIEDSRICHTER_PARTY,
                {"team2": {"team_id": GAMMA, "tore": None}},
                {BETA: TODAY},
                "ansetzung_changed",
                id="the referee of a match whose departed club another replaced",
            ),
            # The exit's own write told the opponent, so a no-show entered after it is no call-off to mail again; the
            # referee is still told the booking is off.
            *(
                pytest.param(
                    party,
                    {"sonderereignis": "nichtantreten_team2", "date": days_after(day=TODAY, days=1)},
                    {BETA: TODAY},
                    "austritt",
                    id=f"the {kind} told of an exit, ahead of a no-show before the day",
                )
                for kind, party in (("club", TEAM), ("referee", SCHIEDSRICHTER_PARTY))
            ),
            pytest.param(SCHIEDSRICHTER_PARTY, {"schiedsrichter": None}, {}, "schiedsrichter_switched", id="the referee taken off"),
            pytest.param(
                SCHIEDSRICHTER_PARTY,
                {"schiedsrichter": None, "time": "19:00:00"},
                {},
                "schiedsrichter_switched",
                id="taken off, ahead of the move",
            ),
            pytest.param(TEAM, {"schiedsrichter": None}, {}, None, id="a club's row keeps its referee change"),
            # A party taken off is told so, never of a call-off of a match it no longer plays or officiates.
            pytest.param(
                SCHIEDSRICHTER_PARTY,
                {"schiedsrichter": None, "sonderereignis": "ausgefallen"},
                {},
                "schiedsrichter_switched",
                id="the referee taken off, ahead of the call-off",
            ),
            pytest.param(
                TEAM,
                {"team1": {"team_id": GAMMA, "tore": None}, "sonderereignis": "ausgefallen"},
                {},
                "ansetzung_changed",
                id="the club taken off, ahead of the call-off",
            ),
            # Told it no longer plays or officiates the match, never that it was decided, which reaches nobody.
            pytest.param(
                SCHIEDSRICHTER_PARTY,
                {"schiedsrichter": None, "team1": {"team_id": ALPHA, "tore": 2}, "team2": {"team_id": BETA, "tore": 1}},
                {},
                "schiedsrichter_switched",
                id="the referee taken off, ahead of the decision",
            ),
            pytest.param(
                TEAM,
                {"team1": {"team_id": GAMMA, "tore": 2}, "team2": {"team_id": BETA, "tore": 1}},
                {},
                "ansetzung_changed",
                id="the club taken off, ahead of the decision",
            ),
            # Nor of the call-off an early no-show records.
            pytest.param(
                SCHIEDSRICHTER_PARTY,
                {"schiedsrichter": None, "sonderereignis": "nichtantreten_team1"},
                {},
                "schiedsrichter_switched",
                id="the referee taken off, ahead of a no-show before the day",
            ),
        ],
    )
    def test_the_reason(self, party: dict[str, Any], overrides: dict[str, Any], austritte: dict[Any, str], reason: str | None):
        assert reason_to_close(row=row(party), spiel=spiel(**overrides), austritte=austritte, now=NOW) == reason


# A club's decline the administrator discarded: its row closed, the decline its answer to the Ansetzung it was asked.
DISCARDED = row(TEAM, asked_at=TODAY, answer={"kind": "declined"}, closed={"reason": "discarded"})

THE_DAY_AFTER = noon(days_after(day=spiel()["date"], days=1))


class TestADiscardEndsWhereAnAgreementWouldEnd:
    """Kept, the discard would count as its club's agreement in the public verdict where an agreement no longer counts."""

    @pytest.mark.parametrize(
        ("overrides", "now", "reason"),
        [
            pytest.param({"team1": {"team_id": ALPHA, "tore": 2}}, NOW, "spiel_decided", id="decided"),
            pytest.param({}, THE_DAY_AFTER, "spiel_past", id="its day gone by"),
            # Its discard told the club the date stands: kept, it would never hear it no longer plays the match.
            pytest.param({"team1": {"team_id": GAMMA, "tore": None}}, NOW, "ansetzung_changed", id="its club taken off"),
            # A move ends it whoever tells of it, the mint's request or the close's notice: kept beside the request, it
            # would owe a second notice of the move, or of the next change, on top of the newer row's.
            pytest.param({"time": "19:00:00"}, NOW, "ansetzung_changed", id="moved, its club asked about the new slot"),
            pytest.param({"date": TODAY}, NOW, "ansetzung_changed", id="moved onto today, nobody asked"),
        ],
    )
    def test_the_close_ends_it(self, overrides: dict[str, Any], now: datetime, reason: str):
        assert reason_to_close(row=DISCARDED, spiel=spiel(**overrides), austritte={}, now=now) == reason


# `spiel()`'s kick-off, on the zone the request's clock reads, as the report's own rule converts it.
ANPFIFF = clock.german_instant(spiel()["date"], spiel()["time"]).astimezone(clock.GERMANY)

A_MINUTE_BEFORE_AND_AT_THE_ANPFIFF = (ANPFIFF - timedelta(minutes=1), ANPFIFF)


class TestATeamsPagesDropARowItsSpielDecided:
    @pytest.mark.parametrize(
        "decided",
        [pytest.param({"ergebnis": "2:1"}, id="a result"), pytest.param({"sonderereignis": "nichtantreten_team2"}, id="a no-show")],
    )
    @pytest.mark.parametrize("answer", [pytest.param(None, id="unanswered"), pytest.param({"kind": "agreed"}, id="agreed")])
    def test_before_the_pass_closes_it(self, decided: dict[str, Any], answer: dict[str, Any] | None):
        """Kept until the hourly close, an unanswered row reads „Abgelaufen“ and „Die Liga entscheidet“ about a match decided."""

        unclosed = row(TEAM, deadline=TODAY, answer=answer, closed=None)
        state = AnsetzungState(spiel=spiel(**decided), junctions=[])

        assert (
            team_state_of(spielbestaetigung_raw=unclosed, ansetzung_state=state, now=ANPFIFF + timedelta(hours=2), vorschlag_open=None) is None
        )

    @pytest.mark.parametrize("answer", [pytest.param(None, id="unanswered"), pytest.param({"kind": "declined"}, id="declined")])
    def test_or_its_opponent_left_by_its_day(self, answer: dict[str, Any] | None):
        """Inside its deadline, an exit ends the question: kept until the close, the row would read „Abgelaufen“ or as its answer."""

        unclosed = row(TEAM, deadline=TODAY, answer=answer, closed=None)
        state = AnsetzungState(spiel=spiel(), junctions=[{"team_id": BETA, "austritt": {"date": TODAY}}])

        assert team_state_of(spielbestaetigung_raw=unclosed, ansetzung_state=state, now=NOW, vorschlag_open=None) is None
