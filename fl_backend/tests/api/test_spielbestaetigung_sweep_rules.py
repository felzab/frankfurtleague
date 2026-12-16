from datetime import date, datetime, time, timedelta
from typing import Any

import pytest
from bson import ObjectId

from app.api.spielbestaetigungen.services import (
    AnsetzungState,
    asked_with_its_move,
    compose_ansetzung,
    compose_spielbestaetigung,
    kostenbeitrag_of,
    notice_owed,
    reason_to_close,
    request_is_due,
    team_state_of,
    teams_asked_as_it_stands,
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
        """Read off the row the mint writes, so the deadline it stores is the one judged."""

        minted = compose_spielbestaetigung(
            row_id=ObjectId(), saison_id="2026", spiel=spiel(date=days_after(day=TODAY, days=days_out)), party=TEAM, today=TODAY, asked=True
        )

        assert minted["deadline"] == days_after(day=TODAY, days=due_in)


class TestATeamsKostenbeitrag:
    """A wrong, rounded or missing figure reaches every team asked, and nobody checks it."""

    @pytest.mark.parametrize(
        ("days_out", "overrides", "kostenbeitrag"),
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
    def test_its_halves_and_its_due_day(self, days_out: int, overrides: dict[str, Any], kostenbeitrag: tuple[float, float | None, str]):
        asked_about = spiel(date=days_after(day=TODAY, days=days_out), **overrides)

        assert kostenbeitrag_of(spiel=asked_about, asked_on=TODAY) == kostenbeitrag


class TestAChangedShareReachesTheTeamsAskedAboutTheSpielAsItStands:
    """Told besides, a club reads costs of a slot its match has left, or of a match that is off or played."""

    @pytest.mark.parametrize(
        ("overrides", "now", "told"),
        [
            pytest.param({}, NOW, {ALPHA, BETA}, id="as asked"),
            pytest.param({"date": days_after(day=TODAY, days=8)}, NOW, set(), id="moved in the same save"),
            pytest.param({"team2": {"team_id": GAMMA, "tore": None}}, NOW, set(), id="a club replaced"),
            pytest.param({"sonderereignis": "ausgefallen"}, NOW, set(), id="called off"),
            pytest.param({}, noon(days_after(day=TODAY, days=8)), set(), id="past the kick-off"),
        ],
    )
    def test_whom_it_reaches(self, overrides: dict[str, Any], now: datetime, told: set[ObjectId]):
        asked = [row(TEAM), row({"kind": "team", "team_id": BETA}), row(SCHIEDSRICHTER_PARTY)]

        assert teams_asked_as_it_stands(rows=asked, spiel=spiel(**overrides), austritte={}, now=now) == told


class TestTheMintFirstAsksInsideItsWindow:
    def test_a_spiel_today_is_not_asked(self):
        """The floor's edge is a day and not the kick-off: a request's deadline lies before the day, so a match today is asked of nobody."""

        assert request_is_due(spiel=spiel(date=TODAY), austritte={}, now=NOW, asked_before=False) is False

    def test_a_team_gone_after_the_spiel_is_still_asked(self):
        """Its exit the day after the fixture, the club still plays it: only an exit by the fixture's day shuts the row."""

        assert request_is_due(spiel=spiel(), austritte={ALPHA: days_after(day=spiel()["date"], days=1)}, now=NOW, asked_before=False) is True

    def test_a_team_gone_on_the_spiels_day_is_not_asked(self):
        """The next close shuts a row its club left by the fixture's day, so a request here would be minted afresh every pass."""

        assert request_is_due(spiel=spiel(), austritte={ALPHA: spiel()["date"]}, now=NOW, asked_before=False) is False

    def test_a_spiel_past_the_window_is_not_asked_first(self):
        assert request_is_due(spiel=spiel(date=days_after(day=TODAY, days=60)), austritte={}, now=NOW, asked_before=False) is False


class TestAPartyAskedIsAskedAboutAMoveAtOnce:
    """Left to the window, a party told only of the move hears of no later move, call-off or exit until the window reaches it."""

    @pytest.mark.parametrize(
        ("moved_to", "asked"),
        [
            pytest.param(days_after(day=TODAY, days=60), True, id="past the window"),
            # Nobody is asked about a match on its own day, so the move is told with no promise.
            pytest.param(TODAY, False, id="onto today"),
        ],
    )
    def test_its_row_is_the_mints_to_close(self, moved_to: str, asked: bool):
        assert asked_with_its_move(row=row(TEAM, asked_at=TODAY), spiel=spiel(date=moved_to), austritte={}, now=NOW) is asked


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
            *(
                pytest.param(
                    party,
                    {"team2": {"team_id": GAMMA, "tore": None}},
                    {BETA: TODAY},
                    "ansetzung_changed",
                    id=f"the {kind} of a match whose departed club another replaced",
                )
                for kind, party in (("opponent", TEAM), ("referee", SCHIEDSRICHTER_PARTY))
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


class TestANoticeIsAboutASlotStillToCome:
    """Judged by the day instead, a party would be told of a match already under way, or not, by the hour the next pass ran."""

    def test_a_call_off_entered_after_the_anpfiff_tells_nobody(self):
        asked = row(TEAM, asked_at=TODAY)
        called_off = spiel(sonderereignis="ausgefallen")

        owed = [notice_owed(row=asked, reason="cancelled", spiel=called_off, now=now) for now in A_MINUTE_BEFORE_AND_AT_THE_ANPFIFF]

        assert owed == [True, False]

    @pytest.mark.parametrize(
        ("now", "moved_to", "told"),
        [
            pytest.param(THE_DAY_AFTER, days_after(day=spiel()["date"], days=7), True, id="off a day gone by"),
            pytest.param(NOW, days_after(day=TODAY, days=-1), True, id="onto a day gone by"),
            pytest.param(THE_DAY_AFTER, TODAY, False, id="from one day gone by to another"),
        ],
    )
    def test_a_move_is_told_while_either_day_is_to_come(self, now: datetime, moved_to: str, told: bool):
        """Its slot left void and the fixture's asked afresh, a party is told of either while it still lies ahead."""

        asked = row(TEAM, asked_at=TODAY)

        assert notice_owed(row=asked, reason="ansetzung_changed", spiel=spiel(date=moved_to), now=now) is told

    def test_a_party_never_mailed_is_told_nothing(self):
        """A row no request was owed for: its party never heard of the match, so its call-off is no news to them."""

        assert notice_owed(row=row(TEAM, asked_at=None), reason="cancelled", spiel=spiel(sonderereignis="ausgefallen"), now=NOW) is False

    def test_a_closing_other_than_a_move_is_about_the_slot_its_row_asked(self):
        """The referee change ranks ahead of the move, so its notice would be about a slot gone by: the referee is told nothing."""

        asked = row(SCHIEDSRICHTER_PARTY, asked_at=TODAY)
        moved_and_taken_off = spiel(schiedsrichter=None, date=days_after(day=spiel()["date"], days=7))

        # The premise: the close shuts the row for the referee change, not the move.
        assert reason_to_close(row=asked, spiel=moved_and_taken_off, austritte={}, now=ANPFIFF) == "schiedsrichter_switched"
        assert notice_owed(row=asked, reason="schiedsrichter_switched", spiel=moved_and_taken_off, now=ANPFIFF) is False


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
