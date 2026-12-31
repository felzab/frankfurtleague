"""What one fixture's parties are asked and told, pass after pass, played without a database."""

from datetime import date, datetime, time
from typing import Any

import pytest
from bson import ObjectId

from app.api.spielbestaetigungen.plan import SpielState, plan_of
from app.core import clock
from app.core.clock import days_after
from tests.documents import kontaktperson_document

TODAY = "2126-04-01"
DAY = days_after(day=TODAY, days=7)
FAR = days_after(day=TODAY, days=60)

ALPHA = ObjectId("6890a1b2c3d4e5f607760001")
BETA = ObjectId("6890a1b2c3d4e5f607760002")
GAMMA = ObjectId("6890a1b2c3d4e5f607760003")
NAMES = {ALPHA: "Alpha", BETA: "Beta", GAMMA: "Gamma"}
PFIFF = ObjectId("6890a1b2c3d4e5f6077600c1")
FLAGGE = ObjectId("6890a1b2c3d4e5f6077600c2")

# Whoever a mail reaches, by the address it goes to.
CLUBS = {"Alpha", "Beta"}
EVERYBODY = {*CLUBS, "Pfiff"}


def side(team_id: ObjectId, tore: int | None = None) -> dict[str, Any]:
    return {"team_id": team_id, "name": NAMES[team_id], "tore": tore}


def booked(schiedsrichter_id: ObjectId = PFIFF, payment: int = 20) -> dict[str, Any]:
    return {"schiedsrichter_id": schiedsrichter_id, "payment": payment}


def club(team_id: ObjectId, **fields: Any) -> dict[str, Any]:
    """A club's season row, its Ansprechperson alone seated, so a mail to the club is one mail."""

    ansprechperson = {**kontaktperson_document("Anwen", confirmed_at=TODAY), "email": NAMES[team_id]}
    kontakte = {"trainer": None, "ansprechperson": ansprechperson, "stellvertretung": None, "trainer_is_also": None}

    return {"_id": ObjectId(), "team_id": team_id, "name": NAMES[team_id], "kontakte": kontakte, "austritt": None, **fields}


SPORTPARK: dict[str, Any] = {
    "spielort_id": ObjectId("6890a1b2c3d4e5f6077600b1"),
    "name": "Sportpark",
    "maps_query": "Sportpark",
    "note": None,
    "mietpreis": 80,
}
HALLE_NORD: dict[str, Any] = {**SPORTPARK, "spielort_id": ObjectId("6890a1b2c3d4e5f6077600b2"), "name": "Halle Nord"}


def noon(day: str) -> datetime:
    return datetime.combine(date.fromisoformat(day), time(12), tzinfo=clock.GERMANY)


class Match:
    """A fixture a week ahead, and the rows and mails its passes left."""

    def __init__(self, *, clubs: tuple[dict[str, Any], ...] = (), **spiel: Any) -> None:
        self.rows: list[dict[str, Any]] = []
        self.clubs = {row["team_id"]: row for row in (club(ALPHA), club(BETA), club(GAMMA), *clubs)}
        self.spiel: dict[str, Any] = {
            "_id": ObjectId(),
            "saison_id": "2126",
            "spiel_nr": 1,
            "date": DAY,
            "time": "18:00:00",
            "spielort": SPORTPARK,
            "team1": side(ALPHA),
            "team2": side(BETA),
            "schiedsrichter": booked(),
            "ergebnis": None,
            "sonderereignis": None,
            **spiel,
        }

    def a_pass(self, on: str = TODAY, **changed: Any) -> dict[str, list[Any]]:
        """Change the fixture, run one pass on `on` and keep what it writes: by each address, the mails it was owed."""

        self.spiel |= changed
        plan = plan_of(
            SpielState(
                spiel=self.spiel,
                rows=self.rows,
                junctions=self.clubs,
                schiedsrichter={PFIFF: "Pfiff", FLAGGE: "Flagge"},
                now=noon(on),
            )
        )
        for row in self.rows:
            row.update(plan.changes.get(row["_id"], {}))
        self.rows += plan.inserts
        assert len({mail.key for mail in plan.mails}) == len(plan.mails)

        mails: dict[str, list[Any]] = {}
        for mail in plan.mails:
            mails.setdefault(mail.to, []).append(mail.data)
        return mails

    def closed(self) -> list[Any]:
        """The reason each row was closed for, oldest row first."""

        return [None if row["closed"] is None else row["closed"]["reason"] for row in self.rows]

    def row_of(self, party: ObjectId) -> dict[str, Any]:
        return [row for row in self.rows if party in row["party"].values()][-1]


def kinds(mails: dict[str, list[Any]]) -> dict[str, list[str]]:
    return {to: [data.kind for data in owed] for to, owed in mails.items()}


def asked() -> Match:
    """The fixture, every party asked about it once and nobody twice."""

    match = Match()
    assert kinds(match.a_pass()) == {"Alpha": ["spiel_request"], "Beta": ["spiel_request"], "Pfiff": ["spiel_einteilung"]}
    assert match.a_pass() == {}

    return match


class TestAChangeIsToldOnceFromWhatWasLastTold:
    def test_a_move_is_told_in_the_question_about_the_new_slot(self):
        """However far out it went: left to the window, a party would keep the old day free for months."""

        match = asked()
        moved = match.a_pass(date=FAR)

        assert kinds(moved) == {"Alpha": ["spiel_request"], "Beta": ["spiel_request"], "Pfiff": ["spiel_einteilung"]}
        assert {(data.moved_from.date, data.ansetzung.date, data.reinstated) for owed in moved.values() for data in owed} == {(DAY, FAR, False)}
        assert {data.asked_again for to in CLUBS for data in moved[to]} == {True}
        assert match.closed() == ["ansetzung_changed"] * 3 + [None] * 3
        assert match.a_pass() == {}

    @pytest.mark.parametrize(
        ("changed", "told"),
        [
            pytest.param({"spielort": HALLE_NORD}, True, id="the ground alone"),
            pytest.param({"spielort": HALLE_NORD, "date": FAR}, True, id="with the day"),
            pytest.param({"date": FAR}, False, id="the day alone"),
            pytest.param({"spielort": None}, False, id="the ground taken away"),
        ],
    )
    def test_a_move_says_whether_the_ground_is_another(self, changed: dict[str, Any], told: bool):
        """The mail names the ground it is played on now, and a party reads that name as the one it knows."""

        moved = asked().a_pass(**changed)

        assert set(moved) == EVERYBODY
        assert {data.spielort_changed for owed in moved.values() for data in owed} == {told}

    def test_a_change_taken_back_before_a_pass_tells_nobody(self):
        match = asked()
        match.spiel["sonderereignis"] = "ausgefallen"
        match.spiel["time"] = "20:00:00"

        assert match.a_pass(sonderereignis=None, time="18:00:00") == {}
        assert match.closed() == [None] * 3

    def test_a_match_nobody_was_asked_about_is_planned_in_silence(self):
        match = Match(date=FAR)

        assert [match.a_pass(**change) for change in ({}, {"time": "19:00:00"}, {"sonderereignis": "ausgefallen"})] == [{}, {}, {}]

    @pytest.mark.parametrize(
        ("changed", "told"),
        [pytest.param({}, (True, None), id="on its day"), pytest.param({"date": FAR}, (False, DAY), id="on another, as a move")],
    )
    def test_a_call_off_reaches_everybody_and_its_lifting_asks_them_again_in_one_mail(
        self, changed: dict[str, Any], told: tuple[bool, str | None]
    ):
        """Told of another day that the match takes place after all, a party reads it as a second match."""

        match = asked()
        called_off = match.a_pass(sonderereignis="ausgefallen")
        again = match.a_pass()
        lifted = match.a_pass(sonderereignis=None, **changed)

        assert kinds(called_off) == {to: ["spiel_cancelled"] for to in EVERYBODY}
        assert again == {}
        assert kinds(lifted) == {"Alpha": ["spiel_request"], "Beta": ["spiel_request"], "Pfiff": ["spiel_einteilung"]}
        assert {(data.reinstated, data.moved_from and data.moved_from.date) for owed in lifted.values() for data in owed} == {told}

    def test_a_party_taken_off_is_told_so_and_the_others_are_asked_about_the_new_pairing(self):
        match = asked()
        refielded = match.a_pass(team2=side(GAMMA), schiedsrichter=booked(FLAGGE))

        [beta], [pfiff] = refielded["Beta"], refielded["Pfiff"]
        assert (beta.kind, beta.stays, beta.moved_to, beta.appointment.team2) == ("spiel_moved", False, None, "Beta")
        assert (pfiff.kind, pfiff.appointment.date) == ("spiel_einteilung_lifted", DAY)
        assert [(data.kind, data.moved_from and data.moved_from.team2) for data in refielded["Alpha"]] == [("spiel_request", "Beta")]
        # Neither was ever told of the match, so neither reads of a change.
        assert {(refielded[to][0].moved_from, refielded[to][0].reinstated) for to in ("Gamma", "Flagge")} == {(None, False)}
        assert match.a_pass() == {}

    def test_an_emptied_side_is_told_to_its_club_alone_until_another_holds_it(self):
        """A correction upstream empties a knockout side, and the date told as moved had never moved for the parties still on it."""

        match = asked()
        emptied = match.a_pass(team1=None)
        waiting = match.a_pass()
        refielded = match.a_pass(team1=side(GAMMA))

        assert {to: (data.kind, data.moved_to, data.stays) for to, [data] in emptied.items()} == {"Alpha": ("spiel_moved", None, False)}
        assert waiting == {}
        assert {to: data.moved_from and (data.moved_from.team1, data.moved_from.date) for to, [data] in refielded.items()} == {
            "Gamma": None,
            "Beta": ("Alpha", DAY),
            "Pfiff": ("Alpha", DAY),
        }

    def test_a_replaced_club_is_named_by_the_one_that_took_its_place(self):
        """Its season row went to the incoming club, and its people with it, so nobody there is told."""

        match = asked()
        del match.clubs[ALPHA]
        replaced = match.a_pass(team1=side(GAMMA))

        assert set(replaced) == {"Gamma", "Beta", "Pfiff"}
        assert replaced["Beta"][0].moved_from.team1 == "Gamma"

    def test_a_match_without_an_hour_is_told_as_moved_and_asked_about_once_it_has_one(self):
        match = asked()
        untimed = match.a_pass(time=None)
        waiting = match.a_pass()
        timed = match.a_pass(time="20:00:00")

        assert {(data.kind, data.stays, data.moved_to) for owed in untimed.values() for data in owed} == {("spiel_moved", True, None)}
        assert set(untimed) == EVERYBODY
        assert waiting == {}
        assert {data.moved_from.time for owed in timed.values() for data in owed} == {"18:00:00"}

    def test_a_referee_who_declined_is_told_nothing_and_booked_again_afresh(self):
        match = asked()
        match.row_of(PFIFF)["closed"] = {"reason": "schiedsrichter_declined"}
        declined = match.a_pass(schiedsrichter=None)
        rebooked = match.a_pass(schiedsrichter=booked())

        assert declined == {}
        assert [(data.kind, data.moved_from, data.reinstated) for data in rebooked["Pfiff"]] == [("spiel_einteilung", None, False)]


class TestTheMatchDay:
    """No club is asked about a match on its own day, so a notice alone tells it, from the slot it was last told."""

    def test_each_move_and_call_off_and_its_lifting_is_told_once(self):
        match = asked()
        told = [
            match.a_pass(DAY, **change)
            for change in (
                {"time": "20:00:00"},
                {},
                {"time": "20:30:00"},
                {"sonderereignis": "ausgefallen"},
                {},
                {"sonderereignis": None},
                {},
                {"sonderereignis": "ausgefallen"},
                {"sonderereignis": None, "time": "21:00:00"},
            )
        ]

        assert [kinds(mails).get("Alpha") for mails in told] == [
            ["spiel_moved"],
            None,
            ["spiel_moved"],
            ["spiel_cancelled"],
            None,
            ["spiel_reinstated"],
            None,
            ["spiel_cancelled"],
            ["spiel_moved"],
        ]
        assert [(data.appointment.time, data.moved_to.time) for data in (told[step]["Alpha"][0] for step in (0, 2, 8))] == [
            ("18:00:00", "20:00:00"),
            ("20:00:00", "20:30:00"),
            ("20:30:00", "21:00:00"),
        ]
        assert [told[step]["Alpha"][0].appointment.time for step in (3, 5)] == ["20:30:00", "20:30:00"]
        # The referee answers until the kick-off, so each change but the call-off asks them.
        assert [kinds(mails).get("Pfiff") for mails in told] == [
            ["spiel_einteilung"],
            None,
            ["spiel_einteilung"],
            ["spiel_cancelled"],
            None,
            ["spiel_einteilung"],
            None,
            ["spiel_cancelled"],
            ["spiel_einteilung"],
        ]

    def test_a_call_off_lifted_on_another_ground_names_it(self):
        """No later mail does, so a club told only that the match takes place goes to the ground it knows."""

        match = asked()
        match.a_pass(DAY, sonderereignis="ausgefallen")
        lifted = match.a_pass(DAY, sonderereignis=None, spielort=HALLE_NORD)

        assert {(data.kind, data.spielort_changed, data.moved_to.spielort) for to in CLUBS for data in lifted[to]} == {
            ("spiel_moved", True, "Halle Nord")
        }
        assert match.a_pass(DAY) == {}

    def test_a_no_show_on_the_day_decides_the_match_and_calls_nothing_off(self):
        match = asked()

        assert match.a_pass(DAY, sonderereignis="nichtantreten_team2") == {}
        # Its going asks the referee alone, whose question ended with the decision.
        assert kinds(match.a_pass(DAY, sonderereignis=None)) == {"Pfiff": ["spiel_einteilung"]}

    @pytest.mark.parametrize(
        ("changed", "told"),
        [
            pytest.param({"sonderereignis": "ausgefallen"}, False, id="a call-off entered after the kick-off"),
            pytest.param({"schiedsrichter": None}, False, id="a referee taken off after it"),
            pytest.param({"date": days_after(day=DAY, days=7)}, True, id="a replay"),
            pytest.param({"date": days_after(day=DAY, days=-1)}, False, id="another day gone by"),
        ],
    )
    def test_a_slot_gone_by_is_told_of_only_where_another_is_to_come(self, changed: dict[str, Any], told: bool):
        assert bool(asked().a_pass(days_after(day=DAY, days=1), **changed)) is told


OUT_TODAY = {"austritt": {"date": TODAY}}


class TestAnAustritt:
    def test_the_referee_is_told_the_booking_is_lifted_and_the_opponent_by_the_exit_alone(self):
        match = asked()
        match.clubs[BETA] |= OUT_TODAY
        gone = match.a_pass()
        no_show = match.a_pass(sonderereignis="nichtantreten_team2")
        rebooked = match.a_pass(schiedsrichter=booked(FLAGGE))

        assert kinds(gone) == {"Pfiff": ["spiel_einteilung_lifted"]}
        assert (no_show, rebooked) == ({}, {})

    def test_an_exit_moved_past_the_match_asks_everybody_afresh(self):
        match = asked()
        match.clubs[BETA] |= OUT_TODAY
        match.a_pass()
        match.clubs[BETA] |= {"austritt": {"date": days_after(day=DAY, days=1)}}

        assert {to: [(data.moved_from, data.reinstated) for data in owed] for to, owed in match.a_pass().items()} == {
            to: [(None, False)] for to in EVERYBODY
        }

    def test_a_pairing_with_a_club_already_out_is_told_at_once(self):
        """No question can go out about it, so a notice tells the parties still on it."""

        match = Match(clubs=(club(GAMMA, **OUT_TODAY),))
        match.a_pass()
        refielded = match.a_pass(team2=side(GAMMA))

        assert {to: data.stays for to, [data] in refielded.items()} == {"Alpha": True, "Beta": False, "Pfiff": True}


class TestAClubsShare:
    """Half of the rent and of the referee's fee, told where it differs from the one last stated."""

    def shares(self, mails: dict[str, list[Any]]) -> dict[str, list[tuple[str, float, float | None]]]:
        return {to: [(data.kind, data.kostenanteil_mietpreis, data.kostenanteil_payment) for data in owed] for to, owed in mails.items()}

    def test_a_booking_after_the_request_tells_each_club_once(self):
        match = Match(schiedsrichter=None)
        requests = match.a_pass()
        first = match.a_pass(schiedsrichter=booked())
        same_fee = match.a_pass(schiedsrichter=booked(FLAGGE))
        dearer = match.a_pass(schiedsrichter=booked(FLAGGE, payment=30))

        assert self.shares(requests) == {to: [("spiel_request", 40.0, None)] for to in CLUBS}
        assert {to: self.shares({to: first[to]})[to] for to in CLUBS} == {to: [("spiel_kostenanteil", 40.0, 10.0)] for to in CLUBS}
        assert set(same_fee) == {"Pfiff", "Flagge"}
        assert self.shares(dearer) == {to: [("spiel_kostenanteil", 40.0, 15.0)] for to in CLUBS}

    def test_a_move_beside_it_states_it_in_the_request(self):
        match = asked()

        assert self.shares({to: match.a_pass(time="20:00:00", schiedsrichter=booked(payment=30))[to] for to in ("Alpha",)}) == {
            "Alpha": [("spiel_request", 40.0, 15.0)]
        }

    def test_a_match_called_off_or_played_costs_nobody_anything_new(self):
        match = asked()

        assert kinds(match.a_pass(sonderereignis="ausgefallen", schiedsrichter=booked(payment=30)))["Alpha"] == ["spiel_cancelled"]
        assert asked().a_pass(ergebnis="2:1", schiedsrichter=booked(payment=30)) == {}


class TestAClubWithoutASignatory:
    """The Trainer reads the mails and may not answer: asked alone, the club would never answer."""

    def trainer_alone(self, match: Match) -> None:
        kontakte = match.clubs[ALPHA]["kontakte"]
        match.clubs[ALPHA]["kontakte"] = {**kontakte, "trainer": kontakte["ansprechperson"], "ansprechperson": None}

    def test_it_is_asked_once_one_confirms(self):
        match = Match()
        signed = match.clubs[ALPHA]["kontakte"]
        self.trainer_alone(match)
        first = match.a_pass()
        match.clubs[ALPHA]["kontakte"] = signed

        assert set(first) == {"Beta", "Pfiff"}
        # Never mailed before, it is told of no move and of no payment made.
        assert [(data.moved_from, data.asked_again) for data in match.a_pass(time="20:00:00")["Alpha"]] == [(None, False)]

    @pytest.mark.parametrize(("days_ahead", "due_in"), [pytest.param(3, 1, id="days before the match"), pytest.param(0, None, id="on its day")])
    def test_one_confirming_past_the_deadline_is_asked_until_the_match_day(self, days_ahead: int, due_in: int | None):
        """Left at the row's own deadline, the club was never asked, and nobody was told that it never would be."""

        match = Match()
        signed = match.clubs[ALPHA]["kontakte"]
        self.trainer_alone(match)
        match.a_pass()
        match.clubs[ALPHA]["kontakte"] = signed
        today = days_after(day=DAY, days=-days_ahead)
        due = None if due_in is None else days_after(day=today, days=due_in)

        assert [data.deadline for data in match.a_pass(today).get("Alpha", [])] == ([] if due is None else [due])
        assert due is None or match.row_of(ALPHA)["deadline"] == due

    def test_asked_before_it_is_told_of_a_move_and_asked_once_one_confirms_again(self):
        match = asked()
        signed = match.clubs[ALPHA]["kontakte"]
        self.trainer_alone(match)
        moved = match.a_pass(time="20:00:00")
        later = match.a_pass()
        match.clubs[ALPHA]["kontakte"] = signed
        asked_again = match.a_pass()

        assert [(data.kind, data.moved_to.time) for data in moved["Alpha"]] == [("spiel_moved", "20:00:00")]
        assert later == {}
        assert [(data.kind, data.moved_from) for data in asked_again["Alpha"]] == [("spiel_request", None)]


class TestARowsEnd:
    """What the public page and each party's own read off a closed row."""

    @pytest.mark.parametrize(
        ("changed", "on", "closed"),
        [
            pytest.param({}, days_after(day=DAY, days=1), {"reason": "spiel_past", "matched": True}, id="its slot gone by"),
            pytest.param({"time": "19:00:00"}, TODAY, {"reason": "ansetzung_changed", "matched": False}, id="the match moved"),
            # The kick-off corrected as the result is entered: the agreement was to the match played.
            pytest.param(
                {"time": "18:30:00", "team1": side(ALPHA, 2), "team2": side(BETA, 1), "ergebnis": "2:1"},
                days_after(day=DAY, days=1),
                {"reason": "spiel_decided", "matched": True},
                id="retimed as it is decided",
            ),
        ],
    )
    @pytest.mark.parametrize("discarded", [False, True], ids=["an agreement", "a discarded decline"])
    def test_it_stores_whether_the_row_answered_the_match(self, changed: dict[str, Any], on: str, closed: dict[str, Any], discarded: bool):
        match = asked()
        row = match.row_of(ALPHA)
        row |= {"answer": {"kind": "declined"}, "closed": {"reason": "discarded"}} if discarded else {"answer": {"kind": "agreed"}}
        assert match.a_pass() == {}, "the club was asked again about the date it answered"
        match.a_pass(on, **changed)

        assert row["closed"] == ({**closed, "discarded": True} if discarded else closed)

    def test_the_match_day_itself_closes_nothing(self):
        match = asked()

        assert (match.a_pass(DAY), match.closed()) == ({}, [None] * 3)


class TestTheReminder:
    FORTNIGHT = days_after(day=TODAY, days=14)
    # The deadline a week before the match, and the reminder three days before that.
    REMINDER = days_after(day=TODAY, days=4)

    def test_it_goes_on_its_day_alone_and_once(self):
        match = Match(date=self.FORTNIGHT)
        days = [TODAY, days_after(day=self.REMINDER, days=-1), self.REMINDER, self.REMINDER, days_after(day=self.REMINDER, days=1)]

        assert [kinds(match.a_pass(day)).get("Alpha") for day in days] == [["spiel_request"], None, ["spiel_reminder"], None, None]

    def test_a_club_that_answered_or_was_asked_the_same_day_is_not_reminded(self):
        match = Match(date=self.FORTNIGHT)
        match.a_pass()
        match.row_of(ALPHA)["answer"] = {"kind": "agreed"}
        # Its deadline three days off, so today is its reminder's day too.
        short_notice = Match(date=days_after(day=TODAY, days=10))

        assert kinds(match.a_pass(self.REMINDER)) == {"Beta": ["spiel_reminder"]}
        assert kinds(short_notice.a_pass())["Alpha"] == ["spiel_request"]
        assert short_notice.a_pass() == {}


def test_a_referee_no_record_holds_leaves_the_clubs_asked_and_told():
    """Only a hand edit books one: nobody to ask, and no reason to keep a call-off from the clubs."""

    unknown = booked(ObjectId())
    match = Match(schiedsrichter=unknown)

    assert set(match.a_pass()) == CLUBS
    assert kinds(match.a_pass(sonderereignis="ausgefallen")) == {to: ["spiel_cancelled"] for to in CLUBS}
