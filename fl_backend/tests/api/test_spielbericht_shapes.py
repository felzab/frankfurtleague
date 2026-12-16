from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from bson import ObjectId
from pydantic import ValidationError

from app.api.spielberichte.schemas import FLSpielberichtBericht, FLSpielberichtBerichtPayload
from app.api.spielberichte.services import (
    BerichtContext,
    bericht_reminder_until,
    bericht_state_of,
    compose_bericht_update,
    compose_new_bericht,
    count_nameless,
    find_cancelled_refusal,
    find_not_in_kader_refusal,
    find_not_played_refusal,
    find_not_refereed_refusal,
    judge_bericht,
    kader_is_open,
    newly_named,
    takes_a_bericht,
)
from app.core import clock
from app.core.codes import Code
from app.core.exceptions import APIError, FieldPath
from app.shared.schemas.literals import FLSpielSide
from tests.documents import bericht_document

TEAM1 = ObjectId("650000000000000000000201")
TEAM2 = ObjectId("650000000000000000000202")
SCHIEDSRICHTER = ObjectId("650000000000000000000203")
LIVE1 = ObjectId("650000000000000000000211")
DEREGISTERED_1 = ObjectId("650000000000000000000212")
LIVE2 = ObjectId("650000000000000000000221")
SPIEL_ID = ObjectId("650000000000000000000209")

TODAY = "2027-05-14"
NOW = datetime(2027, 5, 14, 20, tzinfo=UTC)


def tor(side: str, spieler_id: ObjectId | None = None, *, eigentor: bool = False, minute: str = "10") -> dict[str, Any]:
    return {"side": side, "spieler_id": spieler_id, "minute": minute, "eigentor": eigentor}


def payload(scorers: list[dict[str, Any]], *, elfmeterschiessen: Any = None, sonderereignis: str | None = None) -> dict[str, Any]:
    return {
        "ergebnis_vorschlag": {"elfmeterschiessen": elfmeterschiessen, "sonderereignis": sonderereignis},
        "scorers": scorers,
        "cards": [],
        "remarks": None,
    }


def spiel(**fields: Any) -> dict[str, Any]:
    return {
        "_id": SPIEL_ID,
        "saison_id": "2027",
        "saison_phase": "gruppenphase",
        "date": TODAY,
        "time": "18:00:00",
        "team1": {"team_id": TEAM1, "tore": None},
        "team2": {"team_id": TEAM2, "tore": None},
        "schiedsrichter": {"schiedsrichter_id": SCHIEDSRICHTER},
        "sonderereignis": None,
        "ergebnis": None,
        "elfmeterschiessen": None,
        **fields,
    }


def context(*, saison_status: str = "active", elfmeterschiessen_in_gruppenphase: bool = False, **spiel_fields: Any) -> BerichtContext:
    return BerichtContext(
        saison_status=saison_status,
        elfmeterschiessen_in_gruppenphase=elfmeterschiessen_in_gruppenphase,
        spiel=spiel(**spiel_fields),
        kader=[
            {"spieler_id": LIVE1, "team_id": TEAM1, "first_name": "Lina", "last_name": "Krause", "nummer": "7", "inactive_since": None},
            {
                "spieler_id": DEREGISTERED_1,
                "team_id": TEAM1,
                "first_name": "Ole",
                "last_name": "Brettschneider",
                "nummer": None,
                "inactive_since": "2027-04-01",
            },
            {"spieler_id": LIVE2, "team_id": TEAM2, "first_name": "Mia", "last_name": "Westphal", "nummer": "9", "inactive_since": None},
        ],
    )


def refused_with(code: str, refusal: Any) -> bool:
    return refusal is not None and refusal.error_code == code


def proposed(body: dict[str, Any]) -> tuple[int | None, int | None]:
    vorschlag = FLSpielberichtBerichtPayload.model_validate(body).proposed()

    return vorschlag.team1_tore, vorschlag.team2_tore


class TestTheErgebnisVorschlagsCountsAreItsEntries:
    def test_each_side_is_credited_its_entries_and_an_eigentor_counts_for_the_other_side(self):
        """`side: team2, eigentor` credits team 1 and `side: team1, eigentor` team 2: the cases a count by `side` alone gets wrong."""

        assert proposed(payload([tor("team1"), tor("team2", LIVE2, eigentor=True), tor("team2")])) == (2, 1)
        assert proposed(payload([tor("team1", LIVE1, eigentor=True)])) == (0, 1)

    def test_a_no_show_proposes_the_sonderereignis_alone(self):
        assert proposed(payload([], sonderereignis="nichtantreten_team2")) == (None, None)

        with pytest.raises(ValidationError) as with_an_elfmeterschiessen:
            FLSpielberichtBerichtPayload.model_validate(
                payload([], sonderereignis="nichtantreten_team2", elfmeterschiessen={"team1": 4, "team2": 3})
            )
        with pytest.raises(ValidationError) as with_a_scorer:
            FLSpielberichtBerichtPayload.model_validate(payload([tor("team1")], sonderereignis="nichtantreten_team2"))

        assert [error["type"] for error in with_an_elfmeterschiessen.value.errors()] == ["nichtantreten_with_elfmeterschiessen"]
        assert [error["type"] for error in with_a_scorer.value.errors()] == ["nichtantreten_with_scorers"]

    def test_an_elfmeterschiessen_follows_an_unentschieden_alone(self):
        elfmeterschiessen = {"team1": 4, "team2": 3}

        assert FLSpielberichtBerichtPayload.model_validate(payload([tor("team1"), tor("team2")], elfmeterschiessen=elfmeterschiessen))

        with pytest.raises(ValidationError) as raised:
            FLSpielberichtBerichtPayload.model_validate(
                payload([tor("team1"), tor("team1"), tor("team2")], elfmeterschiessen=elfmeterschiessen)
            )

        assert [error["type"] for error in raised.value.errors()] == ["elfmeterschiessen_without_draw"]


# `spiel`'s kick-off, 18:00 in Berlin on a summer day.
ANPFIFF = datetime(2027, 5, 14, 16, tzinfo=UTC)
# The first instant of `TODAY` in Berlin, the day before in UTC.
TODAYS_FIRST_MINUTE = datetime(2027, 5, 13, 22, tzinfo=UTC)


class TestASpielberichtFollowsTheAnpfiff:
    """Played from the kick-off on Germany's clock, never from the morning of its day; from its day where no time is set."""

    @pytest.mark.parametrize(
        ("date", "time", "now"),
        [
            pytest.param(None, None, NOW, id="undated"),
            pytest.param("2027-05-15", None, NOW, id="an untimed day to come"),
            pytest.param(TODAY, "18:00:00", ANPFIFF - timedelta(minutes=1), id="before the kick-off on its day"),
        ],
    )
    def test_a_spiel_not_yet_played_is_refused(self, date: str | None, time: str | None, now: datetime):
        assert refused_with(Code.BERICHT_NOT_PLAYED, find_not_played_refusal(date=date, time=time, now=now))

    @pytest.mark.parametrize(
        ("date", "time", "now"),
        [
            pytest.param(TODAY, "18:00:00", ANPFIFF, id="from the kick-off"),
            pytest.param(TODAY, None, TODAYS_FIRST_MINUTE, id="an untimed spiel from its day"),
            # The night summer time ends: a 02:30 kick-off is the first 02:30 (00:30 UTC), and `now` is read in Berlin as a
            # request reads it, at 02:15 in the repeated hour, so both carry one zone and only the instants order them.
            pytest.param(
                "2026-10-25",
                "02:30:00",
                datetime(2026, 10, 25, 1, 15, tzinfo=UTC).astimezone(clock.GERMANY),
                id="from the kick-off when the clock goes back",
            ),
        ],
    )
    def test_a_spiel_played_is_taken(self, date: str, time: str | None, now: datetime):
        assert find_not_played_refusal(date=date, time=time, now=now) is None

    def test_each_caller_hands_the_rule_the_spiels_anpfiff(self):
        """The write's judgement and the reads' flag alike: given the day alone, either would take a report all morning."""

        spielbericht = FLSpielberichtBerichtPayload.model_validate(payload([]))
        none_new: dict[FLSpielSide, set[ObjectId]] = {"team1": set(), "team2": set()}
        early = ANPFIFF - timedelta(minutes=1)

        with pytest.raises(APIError) as refused:
            judge_bericht(context=context(), payload=spielbericht, new=none_new, nameless=0, now=early)
        judge_bericht(context=context(), payload=spielbericht, new=none_new, nameless=0, now=ANPFIFF)

        assert refused.value.error_code == Code.BERICHT_NOT_PLAYED
        assert (takes_a_bericht(spiel(), now=early), takes_a_bericht(spiel(), now=ANPFIFF)) == (False, True)


def test_a_missing_bericht_is_reminded_of_from_a_day_to_seven_days_after_the_anpfiff():
    """Ahead of it the referee has had no day to write; without an end a report never written is asked for again every month."""

    opens_at, ends_at, tick = ANPFIFF + timedelta(days=1), ANPFIFF + timedelta(days=7), timedelta(microseconds=1)

    assert [bericht_reminder_until(date=TODAY, time="18:00:00", now=now) for now in (opens_at - tick, opens_at, ends_at - tick, ends_at)] == [
        None,
        ends_at,
        ends_at,
        None,
    ]


class TestACalledOffSpielTakesNoSpielbericht:
    def test_a_called_off_spiel_is_refused(self):
        assert refused_with(Code.BERICHT_CANCELLED, find_cancelled_refusal(sonderereignis="ausgefallen"))

    def test_its_form_serves_no_kaders(self):
        """The referee's page reads this rather than the refusal, so the pupils' names stay off a fixture that takes no report."""

        assert kader_is_open(context(sonderereignis="ausgefallen"), now=NOW) is False


class TestASpielATeamLeftTakesNoSpielberichtFromItsSchiedsrichter:
    """The pass told the referee they no longer referee it: still taken, their report would stand on a match the club left."""

    @pytest.mark.parametrize(
        ("austritt", "record", "refused"),
        [
            pytest.param(TODAY, {}, True, id="the club gone by the match's day"),
            pytest.param("2027-05-15", {}, False, id="the club gone after it"),
            # The walkover a fixture against a departed club is reported with, which decides it ahead of the exit.
            pytest.param(TODAY, {"sonderereignis": "nichtantreten_team1", "ergebnis": "0:3"}, True, id="the club gone and reported absent"),
            # An exit dated back over a match already played, whose referee officiated and was told nothing.
            pytest.param(TODAY, {"ergebnis": "2:1"}, False, id="a match played before an exit dated back over it"),
        ],
    )
    def test_the_booked_schiedsrichter(self, austritt: str, record: dict[str, Any], refused: bool):
        left = spiel(team1={"team_id": TEAM1, "tore": None, "austritt": {"date": austritt}}, **record)

        assert (
            refused_with(Code.BERICHT_NOT_OFFICIATED, find_not_refereed_refusal(spiel_raw=left, schiedsrichter_ids=[SCHIEDSRICHTER])) is refused
        )


class TestANewlyNamedPupilIsInTheKader:
    def test_a_pupil_outside_the_second_sides_live_kader_is_refused(self):
        """Each side is judged against its own squad, the second as the first: a goal must never be stored under a pupil nobody fielded."""

        new = newly_named(FLSpielberichtBerichtPayload.model_validate(payload([tor("team2", ObjectId())])), None, spiel())

        assert refused_with(Code.SPIELER_NOT_IN_KADER, find_not_in_kader_refusal(context=context(), new=new))

    def test_a_live_pupil_of_the_other_side_is_refused(self):
        """The second side's pupil credited to the first: a squad of the two sides together would take them."""

        new = newly_named(FLSpielberichtBerichtPayload.model_validate(payload([tor("team1", LIVE2)])), None, spiel())

        assert refused_with(Code.SPIELER_NOT_IN_KADER, find_not_in_kader_refusal(context=context(), new=new))


class TestAGoalNamesItsPupil:
    """Through the judgement the write asks: a goal naming nobody is missing from its scorer's count, which nobody sees."""

    def refused(self, scorers: list[dict[str, Any]], stored: dict[str, Any] | None) -> list[tuple[str, FieldPath]]:
        none_new: dict[FLSpielSide, set[ObjectId]] = {"team1": set(), "team2": set()}
        spielbericht = FLSpielberichtBerichtPayload.model_validate(payload(scorers))
        try:
            judge_bericht(context=context(), payload=spielbericht, new=none_new, nameless=count_nameless(stored), now=NOW)
        except APIError as refusal:
            return [(fault.code, fault.path) for fault in refusal.faults]

        return []

    def test_a_new_one_naming_nobody_is_refused_on_its_box_an_eigentor_too(self):
        scorers = [tor("team1", LIVE1), tor("team1"), tor("team2", eigentor=True)]

        assert self.refused(scorers, None) == [
            (Code.SPIELER_NOT_IN_KADER, ("bericht", "scorers", 1, "spieler_id")),
            (Code.SPIELER_NOT_IN_KADER, ("bericht", "scorers", 2, "spieler_id")),
        ]

    def test_one_stored_naming_nobody_is_kept_and_one_beside_it_refused(self):
        """An erasure leaves one: refused, its referee could never correct that report again."""

        stored = bericht_document(scorers=[tor("team1"), tor("team2", LIVE2)])

        assert self.refused([tor("team1"), tor("team2", LIVE2)], stored) == []
        assert self.refused([tor("team1"), tor("team2")], stored) == [(Code.SPIELER_NOT_IN_KADER, ("bericht", "scorers", 1, "spieler_id"))]


# The clubs `spiel` fields, as the report's last write found them.
SIDES: dict[FLSpielSide, ObjectId | None] = {"team1": TEAM1, "team2": TEAM2}


def saved(**fields: Any) -> FLSpielberichtBericht:
    return FLSpielberichtBericht.model_validate(bericht_document(**{"sides": SIDES, **fields}))


def played(team1: int, team2: int, **fields: Any) -> dict[str, Any]:
    return spiel(
        team1={"team_id": TEAM1, "tore": team1},
        team2={"team_id": TEAM2, "tore": team2},
        ergebnis=f"{team1}:{team2}",
        **fields,
    )


class TestTheAdoptedStateIsDerivedFromTwo:
    """The administrator's decision and the stored result; the 1:0 proposal of `bericht_document` throughout."""

    def test_adopted_and_matching_reads_adopted(self):
        assert bericht_state_of(saved(adopted=True), played(1, 0)) == "adopted"

    def test_a_decision_over_another_result_reads_set_aside(self):
        """Closed: read as differing, a report the administrator decided against would stay open for good."""

        assert bericht_state_of(saved(adopted=True), played(0, 1)) == "set_aside"

    def test_an_ergebnis_matching_a_spielbericht_nobody_adopted_reads_proposed_and_one_not_matching_differing(self):
        """A typed result, or a report corrected since adopted, reads differing only where the goals differ, or it could never be adopted."""

        assert bericht_state_of(saved(), played(1, 0)) == "proposed"
        assert bericht_state_of(saved(), played(2, 0)) == "differing"

    def test_a_spiel_holding_no_ergebnis_reads_proposed_however_it_was_stamped(self):
        assert bericht_state_of(saved(), spiel()) == "proposed"
        assert bericht_state_of(saved(adopted=True), spiel()) == "proposed"

    def test_a_no_show_matches_on_its_sonderereignis_whatever_tore_the_forfeit_composed(self):
        no_show = {"team1_tore": None, "team2_tore": None, "elfmeterschiessen": None, "sonderereignis": "nichtantreten_team2"}
        bericht = saved(adopted=True, ergebnis_vorschlag=no_show, scorers=[])

        assert bericht_state_of(bericht, played(3, 0, sonderereignis="nichtantreten_team2")) == "adopted"
        assert bericht_state_of(bericht, played(0, 3, sonderereignis="nichtantreten_team1")) == "set_aside"

    def test_a_spiel_called_off_since_the_spielbericht_reads_cancelled(self):
        """Read-only and awaiting nobody: no write can adopt a report on a match that took no place."""

        assert bericht_state_of(saved(), spiel(sonderereignis="ausgefallen")) == "cancelled"
        assert bericht_state_of(saved(adopted=True), spiel(sonderereignis="ausgefallen")) == "cancelled"

    def test_a_spiel_the_league_declared_lost_reads_awarded(self):
        """Awaiting nobody and counting for nothing: the result is the season's forfeit, so the report's goals and cards are no record."""

        awarded = played(0, 3, sonderereignis="spielverlust_team1")

        assert bericht_state_of(saved(), awarded) == "awarded"
        assert bericht_state_of(saved(adopted=True), awarded) == "awarded"

    def test_an_abandonment_saved_without_its_ergebnis_reads_proposed(self):
        """It still owes a result, so nothing stands to differ from."""

        assert bericht_state_of(saved(), spiel(sonderereignis="abgebrochen")) == "proposed"


class TestASpielberichtAboutOtherTeamsReadsItsOwnState:
    """A knockout correction fields another club on a side the report credits goals and entries to."""

    @pytest.mark.parametrize("side", ["team1", "team2"])
    def test_a_side_fielding_another_team_reads_sides_changed_whatever_the_ergebnis(self, side: str):
        """Adopted and matching, or holding no result: the proposal still names the clubs that left."""

        bericht = saved(adopted=True, sides={**SIDES, side: ObjectId()})

        assert bericht_state_of(bericht, played(1, 0)) == "sides_changed"
        assert bericht_state_of(bericht, spiel()) == "sides_changed"

    def test_a_slot_filled_since_an_open_one_was_reported_reads_sides_changed(self):
        assert bericht_state_of(saved(sides={**SIDES, "team2": None}), spiel()) == "sides_changed"

    def test_a_spiel_called_off_reads_cancelled_first(self):
        assert bericht_state_of(saved(sides={**SIDES, "team1": ObjectId()}), spiel(sonderereignis="ausgefallen")) == "cancelled"


def level(team1: int, team2: int, elfmeterschiessen: dict[str, int] | None) -> FLSpielberichtBericht:
    """An adopted 1:1 proposal, with or without a shoot-out."""

    vorschlag = {"team1_tore": team1, "team2_tore": team2, "elfmeterschiessen": elfmeterschiessen, "sonderereignis": None}
    return saved(adopted=True, ergebnis_vorschlag=vorschlag)


class TestAnElfmeterschiessenIsComparedWhereTheSpielKeepsOne:
    """By its counts, as `apply_payload_to_spiel` stored them."""

    @pytest.mark.parametrize(
        ("stored", "state"),
        [
            pytest.param({"team1": 4, "team2": 3}, "adopted", id="the-same-shoot-out"),
            pytest.param({"team1": 3, "team2": 4}, "set_aside", id="the-other-winner"),
            pytest.param(None, "set_aside", id="saved-without-one"),
        ],
    )
    def test_a_level_knockout_matches_on_its_elfmeterschiessen(self, stored: dict[str, int] | None, state: str):
        spiel = played(1, 1, saison_phase="achtelfinale", elfmeterschiessen=stored)

        assert bericht_state_of(level(1, 1, {"team1": 4, "team2": 3}), spiel) == state

    def test_a_level_knockout_proposing_none_differs_from_one_saved_with_one(self):
        spiel = played(1, 1, saison_phase="achtelfinale", elfmeterschiessen={"team1": 4, "team2": 3})

        assert bericht_state_of(level(1, 1, None), spiel) == "set_aside"


class TestAGruppeUnentschiedenFollowsItsSaison:
    """Through the judgement the write asks."""

    def refusal_of(self, body: dict[str, Any], **judged: Any) -> tuple[str, list[FieldPath]] | None:
        none_new: dict[FLSpielSide, set[ObjectId]] = {"team1": set(), "team2": set()}
        try:
            judge_bericht(
                context=context(**judged), payload=FLSpielberichtBerichtPayload.model_validate(body), new=none_new, nameless=0, now=NOW
            )
        except APIError as refusal:
            return refusal.error_code, [fault.path for fault in refusal.faults]

        return None

    def test_where_a_draw_stands_a_proposed_elfmeterschiessen_is_refused(self):
        proposing = payload([], elfmeterschiessen={"team1": 4, "team2": 3})

        assert self.refusal_of(proposing) == (Code.BERICHT_ELFMETER_IN_THE_GRUPPE, [])
        assert self.refusal_of(proposing, saison_phase="achtelfinale") is None
        assert self.refusal_of(proposing, elfmeterschiessen_in_gruppenphase=True) is None

    def test_where_an_elfmeterschiessen_decides_one_a_missing_one_is_refused_on_both_boxes(self):
        vorschlag = ("bericht", "ergebnis_vorschlag", "elfmeterschiessen")

        assert self.refusal_of(payload([]), elfmeterschiessen_in_gruppenphase=True) == (
            Code.PAYLOAD_REFUSED,
            [(*vorschlag, "team1"), (*vorschlag, "team2")],
        )

    @pytest.mark.parametrize(
        ("body", "judged"),
        [
            pytest.param(payload([]), {"elfmeterschiessen_in_gruppenphase": False}, id="a season whose group draw stands"),
            pytest.param(payload([], sonderereignis="abgebrochen"), {}, id="an abandonment, whose result the committee decides"),
            pytest.param(payload([], sonderereignis="nichtantreten_team1"), {}, id="a no-show, whose goals the league composes"),
            pytest.param(payload([tor("team1", LIVE1)]), {}, id="decided by its goals"),
            pytest.param(payload([]), {"saison_phase": "achtelfinale"}, id="a knockout fixture"),
        ],
    )
    def test_every_other_proposal_without_one_passes(self, body: dict[str, Any], judged: dict[str, Any]):
        assert self.refusal_of(body, **{"elfmeterschiessen_in_gruppenphase": True, **judged}) is None


class TestALaterWriteClearsTheAdoption:
    def test_the_first_write_stores_the_counts_its_entries_credit_and_is_unadopted(self):
        block = compose_new_bericht(FLSpielberichtBerichtPayload.model_validate(payload([tor("team1", LIVE1)])), sides=SIDES, now=NOW)

        assert (block["adopted"], block["submitted_at"], block["sides"]) == (False, NOW, SIDES)
        assert block["ergebnis_vorschlag"] == {"team1_tore": 1, "team2_tore": 0, "elfmeterschiessen": None, "sonderereignis": None}

    def test_a_correction_clears_the_adoption_and_keeps_when_the_spielbericht_was_first_sent(self):
        update = compose_bericht_update(FLSpielberichtBerichtPayload.model_validate(payload([tor("team1", LIVE1)])), sides=SIDES)

        assert set(update) == {"$set"}
        assert set(update["$set"]) == {
            "bericht.ergebnis_vorschlag",
            "bericht.scorers",
            "bericht.cards",
            "bericht.remarks",
            # Re-stamped by every write, so a report the referee sends again about the clubs playing now reads adoptable.
            "bericht.sides",
            "bericht.adopted",
        }
        assert update["$set"]["bericht.adopted"] is False
        # Stored as ObjectIds, which every lookup by id matches.
        assert update["$set"]["bericht.scorers"][0]["spieler_id"] == LIVE1
