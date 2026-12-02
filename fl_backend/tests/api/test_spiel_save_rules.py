from __future__ import annotations

from collections.abc import Callable
from datetime import datetime
from typing import Any, NoReturn, cast

import pytest
from bson import ObjectId
from pydantic import TypeAdapter
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.api.saisons.schemas import FLSaisonForfeitErgebnis, FLSaisonRules
from app.api.spiele.crud import advance_bracket_winners, apply_release_to_spiel, bracket_faults_of
from app.api.spiele.schemas import (
    SONDEREREIGNIS_KEEPING_ITS_SLOT,
    SONDEREREIGNIS_WITHOUT_A_RESULT,
    FLBracketFault,
    FLPatchSpielDataPayload,
    FLSpiel,
    FLSpielJoinedAdmin,
    FLSpielJoinedInternal,
    FLSpielJoinedInternalListAdapter,
    FLSpielListAdapter,
    FLSpielSchiedsrichterFieldRecord,
    FLSpielSlotHolder,
    FLSpielTeamField,
)
from app.api.spiele.services import (
    BookedReferee,
    BookedSlot,
    BookedVenue,
    ResolvedReferences,
    SaisonMembership,
    SlotAdvancement,
    SpieltagRelease,
    apply_payload_to_spiel,
    build_slot_holder_filter,
    days_a_clash_can_reach,
    find_advancement_occupancy_refusal,
    find_booking_refusal,
    find_claims_made,
    find_clash_refusal,
    find_departed_occupants,
    find_double_bookings,
    find_double_entries,
    find_eligibility_refusal,
    find_referee_to_anchor,
    find_result_removal_refusal,
    find_retired_bookings,
    find_slot_claims,
    find_state_refusal,
    find_team_not_in_saison_refusal,
    judge_spieltag_occupancy,
    reopens,
    resolve_bracket,
    slots_booked_against,
)
from app.core import clock
from app.core.codes import Code
from app.core.exceptions import APIError, FieldFault, FieldPath
from app.core.readonly import ReadCollection
from tests import documents
from tests.isolation import refused_code
from tests.payloads import PayloadFactory, sieger, spiel_patch_body

MATCH_ID = "6890a1b2c3d4e5f60720{:04d}"
SPIELTAG_ONE = "6890a1b2c3d4e5f607210001"
SPIELTAG_TWO = "6890a1b2c3d4e5f607210002"

# Must match what `tests/conftest.py :: spiel` stores: a season-scoped read given any other value
# answers an empty corpus.
SAISON_ID = "2026"

# Four clubs, so a clash needs no reuse of the id standing for the team under test.
ADLER = "6890a1b2c3d4e5f607220001"
BIEBER = "6890a1b2c3d4e5f607220002"
CRONBERG = "6890a1b2c3d4e5f607220003"
DORNBUSCH = "6890a1b2c3d4e5f607220004"

# The season's own copy of each club's name, which is what a saved side is composed from.
TEAMS = {ADLER: "Adler", BIEBER: "Bieber", CRONBERG: "Cronberg", DORNBUSCH: "Dornbusch"}

# A forfeit is composed from the SEASON's regulation, so the two sets below share no number: a
# constant 3:0 would satisfy the first and fail the second.
STANDARD_FORFEIT = FLSaisonForfeitErgebnis(sieger_tore=3, verlierer_tore=0)
UNUSUAL_FORFEIT = FLSaisonForfeitErgebnis(sieger_tore=2, verlierer_tore=1)

RULES = FLSaisonRules(
    win_points=3,
    draw_points=1,
    loss_points=0,
    qualifiers_per_gruppe=2,
    number_of_gruppen=4,
    teams_per_gruppe=4,
    tiebreak_order="tordifferenz",
    max_kader_size=18,
    forfeit_ergebnis=STANDARD_FORFEIT,
    allowed_stufen=["E1"],
)


def team(team_id: str, name: str, tore: int | None = None) -> dict[str, Any]:
    """A side, the name and shorthand a read joins beside it; the payload and the stored model keep the team and its goals."""

    return {"team_id": team_id, "name": name, "tore": tore, "shorthand": name[:3].upper()}


def membership_of(team_id: str, departed_from: str | None = None) -> SaisonMembership:
    """One junction row as `pull_saison_membership` answers it."""

    return SaisonMembership(name=TEAMS[team_id], departed_from=departed_from)


def references(**overrides: Any) -> ResolvedReferences:
    """The rows a save judges its venue and referee by: none unless an override names one."""

    return ResolvedReferences(**overrides)


@pytest.fixture
def spiel_at(spiel: PayloadFactory) -> Callable[..., dict[str, Any]]:
    def make(nr: int, phase: str, spieltag_id: str, **overrides: Any) -> dict[str, Any]:
        # `ergebnis` defaults to unplayed and stays overridable, so one fixture can carry a result.
        return spiel(_id=MATCH_ID.format(nr), spiel_nr=nr, saison_phase=phase, spieltag_id=spieltag_id, **{"ergebnis": None, **overrides})

    return make


@pytest.fixture
def saison(spiel_at: Callable[..., dict[str, Any]]) -> list[dict[str, Any]]:
    """Two group fixtures on one Spieltag, two knockouts on another. Spiel 2 carries a result, so releasing its side destroys something."""

    return [
        spiel_at(1, "gruppenphase", SPIELTAG_ONE, team1=team(ADLER, "Adler"), team2=team(BIEBER, "Bieber")),
        spiel_at(
            2,
            "gruppenphase",
            SPIELTAG_ONE,
            team1=team(CRONBERG, "Cronberg", tore=3),
            team2=team(DORNBUSCH, "Dornbusch", tore=1),
            ergebnis="3:1",
        ),
        spiel_at(29, "halbfinale", SPIELTAG_TWO, team1=team(ADLER, "Adler"), team2=None, team1_quelle=None, team2_quelle=sieger(1)),
        spiel_at(30, "halbfinale", SPIELTAG_TWO, team1=None, team2=None, team1_quelle=None, team2_quelle=None),
    ]


@pytest.fixture
def resolved_knockout(saison: list[dict[str, Any]], spiel_at: Callable[..., dict[str, Any]]) -> list[dict[str, Any]]:
    """`saison` with spiel 30 holding BOTH occupants.

    A no-show is refused beside an unresolved slot by `state_nichtantreten_without_two_sides`, which runs first, so a knockout
    case built on the empty shape tests a payload no save can carry.
    """

    return [
        *(doc for doc in saison if doc["spiel_nr"] != 30),
        spiel_at(
            30,
            "halbfinale",
            SPIELTAG_TWO,
            team1=team(CRONBERG, "Cronberg"),
            team2=team(DORNBUSCH, "Dornbusch"),
            team1_quelle=None,
            team2_quelle=None,
        ),
    ]


def stored_spiel(saison_docs: list[dict[str, Any]], nr: int) -> dict[str, Any]:
    return next(doc for doc in saison_docs if doc["spiel_nr"] == nr)


def payload_for(saison_docs: list[dict[str, Any]], nr: int, **overrides: Any) -> FLPatchSpielDataPayload:
    """Everything as stored plus `overrides`, so the default is the no-op edit every occupant rule turns on."""

    stored = stored_spiel(saison_docs, nr)

    return FLPatchSpielDataPayload.model_validate(spiel_patch_body(stored, **overrides))


def eligibility_refusal_for(
    saison_docs: list[dict[str, Any]], nr: int, membership: dict[str, str | None], **overrides: Any
) -> APIError | tuple[FieldFault, ...]:
    """The gate for a club with no row in the season where it refuses, else each side's fault, as the save asks them.

    `membership` maps a club to the day it is disqualified from, or `None` while it competes — `pull_saison_membership`'s
    rows, keyed.
    """

    stored = stored_spiel(saison_docs, nr)
    judged = (
        ObjectId(stored["_id"]),
        payload_for(saison_docs, nr, **overrides),
        FLSpielListAdapter.validate_python(saison_docs),
        {ObjectId(team_id): membership_of(team_id, disqualified_from) for team_id, disqualified_from in membership.items()},
    )

    return find_team_not_in_saison_refusal(*judged) or find_eligibility_refusal(*judged)


def eligibility_for(saison_docs: list[dict[str, Any]], nr: int, membership: dict[str, str | None], **overrides: Any) -> str | None:
    """The code a side's eligibility refuses with: the first side's fault's, or the gate's for a club with no row in the season."""

    refusal = eligibility_refusal_for(saison_docs, nr, membership, **overrides)
    if isinstance(refusal, APIError):
        return refusal.error_code

    return refusal[0].code if refusal else None


def occupancy_for(saison_docs: list[dict[str, Any]], nr: int, **overrides: Any):
    stored = stored_spiel(saison_docs, nr)

    return judge_spieltag_occupancy(
        ObjectId(stored["_id"]),
        payload_for(saison_docs, nr, **overrides),
        FLSpielListAdapter.validate_python(saison_docs),
    )


# Every club in the season, none disqualified — the base each eligibility case departs from.
ALL_ELIGIBLE: dict[str, str | None] = {team_id: None for team_id in TEAMS}

# The shared factory dates every fixture the same day; these three straddle it.
BEFORE_THE_SPIEL = "2026-03-14"
ON_THE_SPIEL_DAY = "2026-03-15"
AFTER_THE_SPIEL = "2026-03-16"

# Neither is the one the shared fixture stores, so a payload naming one MOVES the booking.
ANOTHER_SPIELORT = "6890a1b2c3d4e5f607230001"
ANOTHER_SCHIEDSRICHTER = "6890a1b2c3d4e5f607230002"

A_DIFFERENT_SPIELORT = {"spielort_id": ANOTHER_SPIELORT, "mietpreis": 95}
A_DIFFERENT_SCHIEDSRICHTER = {"schiedsrichter_id": ANOTHER_SCHIEDSRICHTER, "payment": 35}

LIVE_SPIELORT = BookedVenue(inactive_since=None)
RETIRED_SPIELORT = BookedVenue(inactive_since="2026-02-01")
LIVE_SCHIEDSRICHTER = BookedReferee(inactive_since=None, confirmed=True)
RETIRED_SCHIEDSRICHTER = BookedReferee(inactive_since="2026-02-01", confirmed=True)
# A referee an administrator entered whose own confirmation has not come in.
UNCONFIRMED_SCHIEDSRICHTER = BookedReferee(inactive_since=None, confirmed=False)

# An hour after the season's fixtures kick off, at 18:00 in Berlin.
AFTER_KICK_OFF = datetime(2026, 3, 15, 19, tzinfo=clock.GERMANY)


def patched_spiel(
    saison_docs: list[dict[str, Any]],
    nr: int,
    *,
    rules: FLSaisonRules = RULES,
    now: datetime = AFTER_KICK_OFF,
    **overrides: Any,
) -> FLSpiel:
    """The fixture as this patch leaves it — the one function `patch_spiel` applies for the save and for the `dry_run` preview alike."""

    stored = FLSpiel.model_validate(stored_spiel(saison_docs, nr))

    return apply_payload_to_spiel(stored, payload_for(saison_docs, nr, **overrides), rules, now=now)


class TestApplyingThePayload:
    """The normalisation, which is the one thing the preview and the save must never do differently."""

    def test_ergebnis_is_derived_from_the_two_goal_counts(self, saison):
        patched = patched_spiel(saison, 1, team1=team(ADLER, "Adler", tore=4), team2=team(BIEBER, "Bieber", tore=2))

        assert patched.ergebnis == "4:2"

    def test_an_unresolved_side_strips_the_other_sides_goals(self, saison):
        patched = patched_spiel(saison, 1, team1=team(ADLER, "Adler", tore=4), team2=None)

        assert patched.ergebnis is None
        assert patched.team1 is not None and patched.team1.tore is None

    def test_a_shoot_out_is_discarded_on_a_group_spiel(self, saison):
        """A group draw is a final result and has no tie to break."""
        patched = patched_spiel(
            saison,
            1,
            team1=team(ADLER, "Adler", tore=2),
            team2=team(BIEBER, "Bieber", tore=2),
            elfmeterschiessen={"team1": 4, "team2": 3},
        )

        assert patched.ergebnis == "2:2"
        assert patched.elfmeterschiessen is None

    def test_a_shoot_out_is_discarded_when_the_goals_already_decided_it(self, saison):
        patched = patched_spiel(
            saison,
            29,
            team1=team(ADLER, "Adler", tore=3),
            team2=team(BIEBER, "Bieber", tore=1),
            elfmeterschiessen={"team1": 4, "team2": 3},
        )

        assert patched.elfmeterschiessen is None

    def test_a_shoot_out_survives_a_level_knockout(self, saison):
        patched = patched_spiel(
            saison,
            29,
            team1=team(ADLER, "Adler", tore=2),
            team2=team(BIEBER, "Bieber", tore=2),
            elfmeterschiessen={"team1": 4, "team2": 3},
        )

        assert patched.elfmeterschiessen is not None
        assert patched.elfmeterschiessen.team1 == 4

    def test_the_second_sides_quelle_and_the_note_reach_the_spiel(self, saison):
        """Each dropped, the save would report success and keep what the fixture held before."""

        patched = patched_spiel(saison, 30, team2_quelle=sieger(2), note="Anpfiff auf dem Nebenplatz")

        assert patched.team2_quelle is not None
        assert (patched.team2_quelle.model_dump(), patched.note) == (sieger(2), "Anpfiff auf dem Nebenplatz")


class TestComposingAForfeit:
    """A no-show's goals come from the season's regulation, never from the client: a typed figure can disagree with the rule it states."""

    def test_a_no_show_by_team1_awards_the_result_against_it(self, saison):
        """The goals submitted are overwritten rather than trusted, which is what makes the award the regulation's."""

        patched = patched_spiel(
            saison,
            1,
            sonderereignis="nichtantreten_team1",
            team1=team(ADLER, "Adler", tore=9),
            team2=team(BIEBER, "Bieber", tore=9),
        )

        assert patched.ergebnis == "0:3"
        assert patched.team1 is not None and patched.team1.tore == 0
        assert patched.team2 is not None and patched.team2.tore == 3

    def test_a_no_show_by_team2_awards_it_the_other_way_round(self, saison):
        """Not redundant with the case above: a composition reading one side only passes that one and reverses this."""

        patched = patched_spiel(saison, 1, sonderereignis="nichtantreten_team2", team1=team(ADLER, "Adler"), team2=team(BIEBER, "Bieber"))

        assert patched.ergebnis == "3:0"
        assert patched.team1 is not None and patched.team1.tore == 3
        assert patched.team2 is not None and patched.team2.tore == 0

    def test_a_season_regulating_a_different_award_gets_a_different_score(self, saison):
        """The reason `rules` is an argument at all: a constant here would freeze one competition's regulation into every season."""

        unusual = RULES.model_copy(update={"forfeit_ergebnis": UNUSUAL_FORFEIT})
        patched = patched_spiel(
            saison,
            1,
            rules=unusual,
            sonderereignis="nichtantreten_team2",
            team1=team(ADLER, "Adler"),
            team2=team(BIEBER, "Bieber"),
        )

        assert patched.ergebnis == "2:1"

    def test_an_abandoned_spiel_keeps_the_score_that_stood(self, saison):
        """Only a no-show is composed; an abandonment is unconstrained, so whatever was entered when play stopped survives."""

        patched = patched_spiel(
            saison, 1, sonderereignis="abgebrochen", team1=team(ADLER, "Adler", tore=1), team2=team(BIEBER, "Bieber", tore=0)
        )

        assert patched.ergebnis == "1:0"

    def test_a_composed_forfeit_discards_a_shoot_out_it_lands_level_with(self, saison):
        """`FLSaisonForfeitErgebnis` permits 0:0, and a shoot-out surviving one would advance the club that never turned up."""

        goalless = RULES.model_copy(update={"forfeit_ergebnis": FLSaisonForfeitErgebnis(sieger_tore=0, verlierer_tore=0)})
        patched = patched_spiel(
            saison,
            29,
            rules=goalless,
            sonderereignis="nichtantreten_team2",
            team1=team(ADLER, "Adler"),
            team2=team(BIEBER, "Bieber"),
            elfmeterschiessen={"team1": 4, "team2": 3},
        )

        assert patched.ergebnis == "0:0"
        assert patched.elfmeterschiessen is None

    def test_the_event_itself_reaches_the_spiel(self, saison):
        """A composition that awarded the goals and dropped the event would leave a scoreline nothing explains."""

        patched = patched_spiel(saison, 1, sonderereignis="nichtantreten_team2", team1=team(ADLER, "Adler"), team2=team(BIEBER, "Bieber"))

        assert patched.sonderereignis == "nichtantreten_team2"


class TestComposingTheBookings:
    """A saved booking is the payload's reference and its money: what THIS fixture pays rather than the row's current default."""

    def test_a_moved_venue_stores_the_payloads_rent(self, saison):
        moved = {"spielort_id": ANOTHER_SPIELORT, "mietpreis": 95}
        patched = patched_spiel(saison, 1, spielort=moved)

        assert patched.spielort is not None
        assert (str(patched.spielort.spielort_id), patched.spielort.mietpreis) == (ANOTHER_SPIELORT, 95)

    def test_an_unchanged_referee_keeps_the_fee_the_payload_states(self, saison):
        """Without the carry-through an edited Honorar dies in a save reporting success."""

        booked = {"schiedsrichter_id": stored_spiel(saison, 1)["schiedsrichter"]["schiedsrichter_id"], "payment": 45}
        patched = patched_spiel(saison, 1, schiedsrichter=booked)

        assert patched.schiedsrichter is not None
        assert patched.schiedsrichter.payment == 45

    def test_clearing_a_booking_stores_nothing(self, saison):
        patched = patched_spiel(saison, 1, spielort=None, schiedsrichter=None)

        assert patched.spielort is None and patched.schiedsrichter is None


def booking_refusal(saison_docs: list[dict[str, Any]], nr: int, resolved: ResolvedReferences, **overrides: Any) -> tuple[FieldFault, ...]:
    stored = stored_spiel(saison_docs, nr)

    return find_booking_refusal(
        ObjectId(stored["_id"]),
        payload_for(saison_docs, nr, **overrides),
        FLSpielListAdapter.validate_python(saison_docs),
        resolved,
        RULES,
    )


def booking_refusal_for(
    saison_docs: list[dict[str, Any]], nr: int, resolved: ResolvedReferences, **overrides: Any
) -> tuple[str, tuple[FieldPath, ...]] | None:
    """The refusal's code and the fields it names, which pick the editor's sentence: one wording per booked row.

    Every case here refuses one code, so a second code among the faults fails here rather than hiding behind the first.
    """

    faults = booking_refusal(saison_docs, nr, resolved, **overrides)
    if not faults:
        return None

    (code,) = {fault.code for fault in faults}
    return code, tuple(fault.path for fault in faults)


SPIELORT_PATH: FieldPath = ("spielort", "spielort_id")
SCHIEDSRICHTER_PATH: FieldPath = ("schiedsrichter", "schiedsrichter_id")


class TestTheBookingRefusal:
    """`booking_unknown_resource`: a fixture is booked into a venue and a referee the league still has, and only a MOVED reference is judged."""

    def test_a_newly_assigned_venue_that_resolves_to_no_row_is_refused(self, saison):
        assert booking_refusal_for(saison, 1, references(), spielort=A_DIFFERENT_SPIELORT) == (Code.BOOKING_UNKNOWN_RESOURCE, (SPIELORT_PATH,))

    def test_a_newly_assigned_retired_venue_is_refused(self, saison):
        """Distinct from the case above, and it must not pass because the id resolved: retirement is the other half of the rule."""

        assert booking_refusal_for(saison, 1, references(spielort=RETIRED_SPIELORT), spielort=A_DIFFERENT_SPIELORT) == (
            Code.BOOKING_UNKNOWN_RESOURCE,
            (SPIELORT_PATH,),
        )

    @pytest.mark.parametrize(
        "resolved_schiedsrichter",
        [pytest.param(None, id="a referee no row answers to"), pytest.param(RETIRED_SCHIEDSRICHTER, id="a retired referee")],
    )
    def test_the_referee_is_judged_by_the_same_rule(self, saison, resolved_schiedsrichter):
        """Not redundant with the venue cases: a rule reading one reference only would pass that one and miss this."""

        resolved = references(schiedsrichter=resolved_schiedsrichter)

        assert booking_refusal_for(saison, 1, resolved, schiedsrichter=A_DIFFERENT_SCHIEDSRICHTER) == (
            Code.BOOKING_UNKNOWN_RESOURCE,
            (SCHIEDSRICHTER_PATH,),
        )


# One row retired and the other live, so a refusal can only be the retired one's.
ONE_RETIRED = {
    "spielort": {"spielort": RETIRED_SPIELORT, "schiedsrichter": LIVE_SCHIEDSRICHTER},
    "schiedsrichter": {"spielort": LIVE_SPIELORT, "schiedsrichter": RETIRED_SCHIEDSRICHTER},
}


def as_seeded(saison_docs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return saison_docs


def called_off_first(saison_docs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """`saison` with spiel 1 called off, which a retirement passes by."""

    return [{**saison_docs[0], "sonderereignis": "ausgefallen"}, *saison_docs[1:]]


# Spiel 2 with its result cleared, which `is_unplayed` reads beside the event.
CLEARED = {"team1": team(CRONBERG, "Cronberg"), "team2": team(DORNBUSCH, "Dornbusch")}

# The two ways a save puts a fixture back among those still to be played.
REOPENING_SAVES = [
    pytest.param(called_off_first, 1, {"sonderereignis": None}, id="lifting a call-off"),
    pytest.param(as_seeded, 2, CLEARED, id="clearing a result"),
]


class TestASpielReopenedBooksWhatItKeeps:
    """`booking_unknown_resource` on a kept reference: a save putting its fixture back among those still to be played books it again."""

    @pytest.mark.parametrize(("seasoned", "nr", "overrides"), REOPENING_SAVES)
    @pytest.mark.parametrize("slot", ["spielort", "schiedsrichter"])
    def test_a_save_reopening_the_spiel_books_the_retired_row_it_kept(self, saison, seasoned, nr, overrides, slot):
        """The retirement's case: the fixture it passed by would stand to be played by a row the league has taken out of service."""

        assert booking_refusal_for(seasoned(saison), nr, references(**ONE_RETIRED[slot]), **overrides) == (
            Code.BOOKING_UNKNOWN_RESOURCE,
            (SPIELORT_PATH if slot == "spielort" else SCHIEDSRICHTER_PATH,),
        )


class TestTheVenueAndTheRefereeAreJudgedApart:
    def test_a_retired_venue_and_an_unconfirmed_referee_are_refused_in_one_answer(self, saison):
        """Each booking on its own box: an answer naming the venue alone leaves the referee for a later press."""

        resolved = references(spielort=RETIRED_SPIELORT, schiedsrichter=UNCONFIRMED_SCHIEDSRICHTER)
        refusal = booking_refusal(saison, 1, resolved, spielort=A_DIFFERENT_SPIELORT, schiedsrichter=A_DIFFERENT_SCHIEDSRICHTER)

        assert [(fault.code, fault.path) for fault in refusal] == [
            (Code.BOOKING_UNKNOWN_RESOURCE, SPIELORT_PATH),
            (Code.BOOKING_UNCONFIRMED_SCHIEDSRICHTER, SCHIEDSRICHTER_PATH),
        ]


class TestAnUnconfirmedRefereeIsNeverBooked:
    """`booking_unconfirmed_schiedsrichter`: a referee is booked only once confirmed, judged on what `booking_unknown_resource` judges."""

    def test_a_newly_assigned_unconfirmed_referee_is_refused(self, saison):
        resolved = references(schiedsrichter=UNCONFIRMED_SCHIEDSRICHTER)

        assert booking_refusal_for(saison, 1, resolved, schiedsrichter=A_DIFFERENT_SCHIEDSRICHTER) == (
            Code.BOOKING_UNCONFIRMED_SCHIEDSRICHTER,
            (SCHIEDSRICHTER_PATH,),
        )

    def test_lifting_a_call_off_books_the_unconfirmed_referee_it_kept(self, saison):
        resolved = references(spielort=LIVE_SPIELORT, schiedsrichter=UNCONFIRMED_SCHIEDSRICHTER)

        assert booking_refusal_for(called_off_first(saison), 1, resolved, sonderereignis=None) == (
            Code.BOOKING_UNCONFIRMED_SCHIEDSRICHTER,
            (SCHIEDSRICHTER_PATH,),
        )


# As an erasure leaves a played fixture's booking: its fee, and nobody named.
NOBODY = {"schiedsrichter_id": None, "payment": 20}


def booked_nobody(saison_docs: list[dict[str, Any]], nr: int) -> list[dict[str, Any]]:
    """`saison` with fixture `nr` booking nobody."""

    return [{**doc, "schiedsrichter": NOBODY} if doc["spiel_nr"] == nr else doc for doc in saison_docs]


class TestABookingNamingNobody:
    """Only an erasure makes one, on a played fixture: a save keeps it there, drops it where the fixture moves to come, and never makes one."""

    @pytest.mark.parametrize(
        "stored", [pytest.param(None, id="no-referee-booked"), pytest.param(A_DIFFERENT_SCHIEDSRICHTER, id="a-referee-booked")]
    )
    def test_a_save_making_one_is_refused_at_the_referee(self, saison, stored):
        """A booking naming nobody that a save could make would stand on a match no erasure touched, its fee owed to nobody."""

        seasoned = [{**doc, "schiedsrichter": stored} if doc["spiel_nr"] == 1 else doc for doc in saison]
        refusal = booking_refusal(seasoned, 1, references(), schiedsrichter=NOBODY)

        assert [(fault.code, fault.path) for fault in refusal] == [(Code.BOOKING_UNKNOWN_RESOURCE, ("schiedsrichter", "schiedsrichter_id"))]

    @pytest.mark.parametrize(
        ("time", "kept"), [pytest.param("18:30:00", True, id="still-played"), pytest.param("20:00:00", False, id="to-come")]
    )
    def test_a_re_timing_keeps_it_on_a_played_match_and_drops_it_on_one_to_come(self, saison, time, kept):
        """A match to come holds nobody it cannot name: its slot stays open for a referee to be booked."""

        patched = patched_spiel(booked_nobody(saison, 1), 1, time=time)

        assert patched.schiedsrichter == (FLSpielSchiedsrichterFieldRecord(schiedsrichter_id=None, payment=20) if kept else None)


def anchored_for(saison_docs: list[dict[str, Any]], nr: int, **overrides: Any) -> ObjectId | None:
    return find_referee_to_anchor(FLSpiel.model_validate(stored_spiel(saison_docs, nr)), payload_for(saison_docs, nr, **overrides), RULES)


def referee_of(saison_docs: list[dict[str, Any]], nr: int) -> ObjectId | None:
    stored = FLSpiel.model_validate(stored_spiel(saison_docs, nr))

    return stored.schiedsrichter.schiedsrichter_id if stored.schiedsrichter is not None else None


class TestTheRefereeASaveAnchors:
    """`find_referee_to_anchor`: a referee either rule judges blind is anchored, and a save moving no claim serialises with nobody."""

    @pytest.mark.parametrize(
        ("seasoned", "nr", "overrides"),
        [
            # The race `booking_unknown_resource` never sees: the referee stays, and the claim moves.
            pytest.param(as_seeded, 1, {"time": "10:00:00"}, id="a kept booking moved to another hour"),
            pytest.param(as_seeded, 1, {"date": "2026-03-14"}, id="a kept booking moved to another day"),
            *REOPENING_SAVES,
        ],
    )
    def test_a_save_claiming_or_booking_the_referee_anew_anchors_them(self, saison, seasoned, nr, overrides):
        """Lifting a call-off makes the claim as well, so both halves anchor them.

        Clearing a result makes no claim, so `find_new_bookings`' half alone anchors them.
        """

        docs = seasoned(saison)
        booked = referee_of(docs, nr)

        assert booked is not None, "the premise: the fixture books a referee"
        assert anchored_for(docs, nr, **overrides) == booked

    def test_a_referee_swapped_at_the_same_hour_is_anchored(self, saison):
        assert anchored_for(saison, 1, schiedsrichter=A_DIFFERENT_SCHIEDSRICHTER) == ObjectId(ANOTHER_SCHIEDSRICHTER)


class TestEligibility:
    def test_newly_fielding_a_team_disqualified_before_the_spiel_is_refused(self, saison):
        assert (
            eligibility_for(saison, 30, {**ALL_ELIGIBLE, CRONBERG: BEFORE_THE_SPIEL}, team1=team(CRONBERG, "Cronberg"))
            == Code.ELIGIBILITY_DISQUALIFIED
        )

    def test_the_day_itself_is_refused(self, saison):
        """An off-by-one is a banned team playing, or an entitled one refused."""

        assert (
            eligibility_for(saison, 30, {**ALL_ELIGIBLE, CRONBERG: ON_THE_SPIEL_DAY}, team1=team(CRONBERG, "Cronberg"))
            == Code.ELIGIBILITY_DISQUALIFIED
        )

    def test_a_spiel_with_no_date_is_refused(self, saison):
        """Refuse-by-default: an unscheduled fixture is more often ahead than behind."""

        assert (
            eligibility_for(saison, 30, {**ALL_ELIGIBLE, CRONBERG: BEFORE_THE_SPIEL}, team1=team(CRONBERG, "Cronberg"), date=None)
            == Code.ELIGIBILITY_DISQUALIFIED
        )

    @pytest.mark.parametrize(
        ("fielded_on", "sonderereignis"),
        [("team1", "nichtantreten_team2"), ("team2", "nichtantreten_team1")],
        ids=["awarded-as-team1", "awarded-as-team2"],
    )
    def test_a_no_show_exempts_only_the_side_that_stayed_away(self, saison, fielded_on, sonderereignis):
        """Where the carve-out is DIRECTIONAL: a no-show composes a real result, so exempting the side that turned up awards it the forfeit."""

        assert (
            eligibility_for(
                saison,
                1,
                {**ALL_ELIGIBLE, CRONBERG: BEFORE_THE_SPIEL},
                sonderereignis=sonderereignis,
                **{fielded_on: team(CRONBERG, "Cronberg")},
            )
            == Code.ELIGIBILITY_DISQUALIFIED
        )

    def test_an_abandoned_group_spiel_is_still_refused(self, saison):
        """The distinction the boolean hid: an abandonment HAPPENED, so a club barred from the season standing on it is the fault."""

        assert (
            eligibility_for(
                saison,
                1,
                {**ALL_ELIGIBLE, CRONBERG: BEFORE_THE_SPIEL},
                team1=team(CRONBERG, "Cronberg"),
                sonderereignis="abgebrochen",
            )
            == Code.ELIGIBILITY_DISQUALIFIED
        )

    def test_an_annulled_knockout_spiel_is_still_refused(self, saison):
        """Where the carve-out stops: a struck-out bracket slot still has to say who advances. The phase comes from the stored fixture."""

        assert (
            eligibility_for(
                saison,
                30,
                {**ALL_ELIGIBLE, CRONBERG: BEFORE_THE_SPIEL},
                team1=team(CRONBERG, "Cronberg"),
                sonderereignis="annulliert",
            )
            == Code.ELIGIBILITY_DISQUALIFIED
        )

    def test_a_group_spiel_recording_an_absence_still_needs_a_membership(self, saison):
        """The carve-out reaches the disqualification rule alone; `eligibility_team_not_in_saison` is a different fact."""

        missing: dict[str, str | None] = {team_id: None for team_id in (ADLER, BIEBER, DORNBUSCH)}

        assert (
            eligibility_for(saison, 1, missing, team1=team(CRONBERG, "Cronberg"), sonderereignis="annulliert")
            == Code.ELIGIBILITY_TEAM_NOT_IN_SAISON
        )

    def test_both_sides_are_refused_on_their_own_boxes(self, saison):
        """Each side judged apart: an answer naming the first alone leaves the second for a later press."""

        refusal = eligibility_refusal_for(
            saison,
            30,
            {**ALL_ELIGIBLE, CRONBERG: BEFORE_THE_SPIEL, ADLER: BEFORE_THE_SPIEL},
            team1=team(CRONBERG, "Cronberg"),
            team2=team(ADLER, "Adler"),
        )

        assert not isinstance(refusal, APIError)
        assert [(fault.code, fault.path) for fault in refusal] == [
            (Code.ELIGIBILITY_DISQUALIFIED, ("team1", "team_id")),
            (Code.ELIGIBILITY_DISQUALIFIED, ("team2", "team_id")),
        ]

    def test_a_club_with_no_row_is_a_gate_the_editor_never_meets(self, saison):
        """The gate is its own check: the editor's fieldable predicate asks the faults alone, which a club with no row passes."""

        missing: dict[str, str | None] = {team_id: None for team_id in (ADLER, BIEBER, DORNBUSCH)}
        stored = stored_spiel(saison, 30)
        judged = (
            ObjectId(stored["_id"]),
            payload_for(saison, 30, team1=team(CRONBERG, "Cronberg")),
            FLSpielListAdapter.validate_python(saison),
            {ObjectId(team_id): membership_of(team_id, departed) for team_id, departed in missing.items()},
        )

        assert find_eligibility_refusal(*judged) == ()
        gate = find_team_not_in_saison_refusal(*judged)
        assert gate is not None and gate.error_code == Code.ELIGIBILITY_TEAM_NOT_IN_SAISON

    def test_re_dating_a_spiel_past_its_occupants_exit_is_refused(self, saison):
        """No side moved and the DATE did, which is the other half of the same predicate: the club is as ineligible either way."""

        assert eligibility_for(saison, 1, {**ALL_ELIGIBLE, ADLER: BEFORE_THE_SPIEL}, date=AFTER_THE_SPIEL) == Code.ELIGIBILITY_DISQUALIFIED

    def test_clearing_the_date_of_a_spiel_a_departed_team_stands_on_is_refused(self, saison):
        """Refuse-by-default reaches an unmoved side too: an unscheduled fixture is more often ahead than behind."""

        assert eligibility_for(saison, 1, {**ALL_ELIGIBLE, ADLER: BEFORE_THE_SPIEL}, date=None) == Code.ELIGIBILITY_DISQUALIFIED

    def test_clearing_the_event_that_permitted_a_departed_team_is_refused(self, spiel_at, saison):
        """The carve-out is not a one-way door.

        The refusal tells an admin to cancel the fixture. Skipping on the side alone would let the
        next save clear that cancellation unrefused, and the rule would never fire again.
        """

        cancelled = [
            spiel_at(
                1,
                "gruppenphase",
                SPIELTAG_ONE,
                team1=team(ADLER, "Adler"),
                team2=team(BIEBER, "Bieber"),
                sonderereignis="ausgefallen",
            ),
            *saison[1:],
        ]
        departed = {**ALL_ELIGIBLE, ADLER: BEFORE_THE_SPIEL}

        assert eligibility_for(cancelled, 1, departed) is None, "the carve-out itself must still permit the cancelled fixture"
        assert eligibility_for(cancelled, 1, departed, sonderereignis=None) == Code.ELIGIBILITY_DISQUALIFIED

    def test_a_knockout_walkover_still_exempts_only_the_side_that_stayed_away(self, resolved_knockout):
        """Ungating the phase did not widen the direction: crediting a departed club a forfeit would restore it to the table."""

        departed = {**ALL_ELIGIBLE, CRONBERG: BEFORE_THE_SPIEL}

        assert eligibility_for(resolved_knockout, 30, departed, sonderereignis="nichtantreten_team2") == Code.ELIGIBILITY_DISQUALIFIED


class TestSpieltagOccupancy:
    """A team plays at most one match per matchday, moved where it can be and refused where it cannot."""

    def test_a_manual_side_on_the_same_spieltag_is_released(self, saison):
        verdict = occupancy_for(saison, 1, team1=team(CRONBERG, "Cronberg"))

        assert verdict.refusal is None
        assert [(release.spiel_nr, release.side) for release in verdict.releases] == [(2, "team1")]

    def test_a_release_names_the_result_it_destroys(self, saison):
        (release,) = occupancy_for(saison, 1, team1=team(CRONBERG, "Cronberg")).releases

        assert release.voided_ergebnis == "3:1"

    def test_a_maintained_side_is_refused_rather_than_released(self, saison):
        """Emptying a side that carries a `quelle` is undone by the next resolution, so it is refused instead."""
        occupied = [doc if doc["spiel_nr"] != 29 else {**doc, "team2": team(BIEBER, "Bieber")} for doc in saison]
        verdict = occupancy_for(occupied, 30, team1=team(BIEBER, "Bieber"))

        assert verdict.refusal is not None
        assert verdict.refusal.error_code == Code.SPIELTAG_OCCUPIED
        assert verdict.releases == []

    def test_one_team_on_both_sides_is_refused(self, saison):
        """The wiring rules cannot see this shape, and the only side to empty is one the caller just filled."""
        verdict = occupancy_for(saison, 30, team1=team(BIEBER, "Bieber"), team2=team(BIEBER, "Bieber"))

        assert verdict.refusal is not None
        assert verdict.refusal.error_code == Code.SPIELTAG_OCCUPIED


def released_spiel(saison_docs: list[dict[str, Any]], **overrides: Any) -> FLSpiel:
    """Spiel 2 as the release leaves it, after Cronberg is fielded on Spiel 1; `overrides` re-seed Spiel 2 first."""

    seeded = [{**doc, **overrides} if doc["spiel_nr"] == 2 else doc for doc in saison_docs]
    (release,) = occupancy_for(seeded, 1, team1=team(CRONBERG, "Cronberg")).releases

    return apply_release_to_spiel(FLSpiel.model_validate(stored_spiel(seeded, release.spiel_nr)), release)


def doubly_released_spiel(saison_docs: list[dict[str, Any]]) -> tuple[list[SpieltagRelease], FLSpiel]:
    """Spiel 2 after BOTH its clubs are fielded on Spiel 1, the two releases folded in turn — the preview's answer to a repeated `spiel_id`."""

    releases = occupancy_for(saison_docs, 1, team1=team(CRONBERG, "Cronberg"), team2=team(DORNBUSCH, "Dornbusch")).releases

    released = FLSpiel.model_validate(stored_spiel(saison_docs, 2))
    for release in releases:
        released = apply_release_to_spiel(released, release)

    return releases, released


class TestApplyingARelease:
    """The emptying itself. The preview and the save share it, so neither can model a release the other would not."""

    def test_the_side_left_behind_loses_its_goals(self, saison):
        """Those goals were scored against the team being removed, so the result they add up to cannot stand either."""

        (release,) = occupancy_for(saison, 1, team1=team(CRONBERG, "Cronberg")).releases
        released = apply_release_to_spiel(FLSpiel.model_validate(stored_spiel(saison, release.spiel_nr)), release)

        assert released.team1 is None
        assert released.team2 is not None and released.team2.tore is None
        assert released.ergebnis is None and released.elfmeterschiessen is None

    def test_a_shoot_out_goes_with_the_goals_it_settled(self, saison):
        """It exists to break a level score, so nothing is left for it to decide once that score is gone."""

        settled = [
            doc
            if doc["spiel_nr"] != 29
            else {
                **doc,
                "team1": team(ADLER, "Adler", tore=2),
                "team2": team(BIEBER, "Bieber", tore=2),
                "ergebnis": "2:2",
                "elfmeterschiessen": {"team1": 4, "team2": 3},
            }
            for doc in saison
        ]

        (release,) = occupancy_for(settled, 30, team1=team(ADLER, "Adler")).releases
        released = apply_release_to_spiel(FLSpiel.model_validate(stored_spiel(settled, release.spiel_nr)), release)

        assert release.voided_elfmeterschiessen is not None
        assert released.elfmeterschiessen is None
        assert released.team2 is not None and released.team2.tore is None

    @pytest.mark.parametrize(
        ("stored_event", "after_the_release"),
        [
            ("nichtantreten_team1", None),
            ("nichtantreten_team2", None),
            ("abgebrochen", "abgebrochen"),
            ("ausgefallen", "ausgefallen"),
        ],
        ids=["the-emptied-side-stayed-away", "the-side-that-stays-stayed-away", "an-abandonment-survives", "a-called-off-match-survives"],
    )
    def test_a_no_show_goes_with_the_slot_it_needs(self, saison, stored_event, after_the_release):
        """`state_nichtantreten_without_two_sides` refuses a no-show beside either unresolved slot: one left behind no save could repair."""

        released = released_spiel(
            saison,
            sonderereignis=stored_event,
            team1=team(CRONBERG, "Cronberg"),
            team2=team(DORNBUSCH, "Dornbusch"),
            ergebnis=None,
        )

        assert released.sonderereignis == after_the_release

    def test_a_spiel_giving_up_both_its_sides_is_left_empty(self, saison):
        """One payload can take both of a fixture's clubs, and the two releases still name one fixture.

        Each is computed against the STORED document, so both see a counterpart to strip -- which is
        why the write has to merge them rather than issue the pair.
        """

        releases, released = doubly_released_spiel(saison)

        assert [(release.spiel_nr, release.side) for release in releases] == [(2, "team1"), (2, "team2")]
        assert all(release.other_side_present for release in releases)
        assert released.team1 is None and released.team2 is None
        assert released.ergebnis is None and released.elfmeterschiessen is None


def joined_side(team_id: str, name: str, disqualified_from: str | None = None, **fields: Any) -> dict[str, Any]:
    """One side as the fault walk reads it: the whole exit record, which is what a fault names its effective day from."""

    # `type` is set and never varied: the rule reads the DATE, so a `rueckzug` would exercise
    # the same branch with a different word in it.
    record = None if disqualified_from is None else {"type": "disqualifikation", "reason": "Nicht angetreten", "date": disqualified_from}

    return {**team(team_id, name), "austritt": record, "austritt_type": None if record is None else record["type"], **fields}


def joined(
    *,
    nr: int,
    date: str | None,
    side_disqualified_from: str | None,
    side: str = "team1",
    sonderereignis: str | None = None,
    saison_phase: str = "gruppenphase",
) -> dict[str, Any]:
    """Carries the whole `austritt` record, so a fault can name its effective day: the internal side.

    The event and the phase are parameters because the report reads both, exactly as the refusal does.
    """

    return {
        "_id": MATCH_ID.format(nr),
        "team1": joined_side(ADLER, "Adler", side_disqualified_from if side == "team1" else None),
        "team2": joined_side(BIEBER, "Bieber", side_disqualified_from if side == "team2" else None),
        "team1_quelle": None,
        "team2_quelle": None,
        "date": date,
        "time": None,
        "spielort": None,
        "schiedsrichter": None,
        "ergebnis": None,
        "elfmeterschiessen": None,
        "spieltag_id": SPIELTAG_ONE,
        "spiel_nr": nr,
        "sonderereignis": sonderereignis,
        "saison_phase": saison_phase,
        "saison_id": SAISON_ID,
        "ansetzung_confirmed": None,
        "for_third_place": False,
        "version": 0,
    }


def occupant_faults(*spiele: dict[str, Any]) -> list:
    return find_departed_occupants(FLSpielJoinedInternalListAdapter.validate_python(list(spiele)))


class TestTheDisqualifiedOccupantFault:
    """Derived, never stored, and it empties nothing: what to do about the fixture is a competition decision."""

    def test_a_spiel_on_the_effective_day_is_reported(self):
        """`date` is the day the disqualification took effect, so that day's fixtures are affected."""

        faults = occupant_faults(joined(nr=1, date="2026-03-15", side_disqualified_from="2026-03-15"))

        assert [fault.reason for fault in faults] == ["departed_occupant"]

    def test_a_spiel_after_the_disqualification_is_reported(self):
        faults = occupant_faults(joined(nr=4, date="2026-04-01", side_disqualified_from="2026-03-15"))

        assert len(faults) == 1
        assert faults[0].spiel_nr == 4
        assert faults[0].side == "team1"
        assert faults[0].exited_since == "2026-03-15"
        assert faults[0].spiel_date == "2026-04-01"

    def test_an_undated_spiel_is_reported(self):
        """Refuse-by-default, matching the write path."""

        faults = occupant_faults(joined(nr=9, date=None, side_disqualified_from="2026-03-15"))

        assert len(faults) == 1
        assert faults[0].spiel_date is None

    def test_either_side_is_reported(self):
        faults = occupant_faults(joined(nr=2, date="2026-04-01", side_disqualified_from="2026-03-15", side="team2"))

        assert [fault.side for fault in faults] == ["team2"]
        assert faults[0].team_name == "Bieber"

    def test_every_affected_spiel_is_reported(self):
        """One fault per remaining fixture: each needs the same decision taken separately."""

        faults = occupant_faults(
            joined(nr=1, date="2026-03-01", side_disqualified_from="2026-03-15"),
            joined(nr=2, date="2026-04-01", side_disqualified_from="2026-03-15"),
            joined(nr=3, date="2026-05-01", side_disqualified_from="2026-03-15"),
        )

        assert [fault.spiel_nr for fault in faults] == [2, 3]

    def test_a_no_show_naming_the_other_side_is_still_reported(self):
        """Directional: the departed club turned up and took the forfeit, so the table still scores it."""

        faults = occupant_faults(joined(nr=1, date="2026-04-01", side_disqualified_from="2026-03-15", sonderereignis="nichtantreten_team2"))

        assert [fault.side for fault in faults] == ["team1"]

    def test_a_called_off_knockout_spiel_is_still_reported(self):
        """A cancelled knockout advances nobody, so the slot still has to say who plays it."""

        faults = occupant_faults(
            joined(nr=1, date="2026-04-01", side_disqualified_from="2026-03-15", sonderereignis="ausgefallen", saison_phase="viertelfinale")
        )

        assert [fault.reason for fault in faults] == ["departed_occupant"]

    def test_an_abandoned_spiel_is_still_reported(self):
        """An abandonment is a fixture that took place, so it records no absence and exempts neither side."""

        faults = occupant_faults(joined(nr=1, date="2026-04-01", side_disqualified_from="2026-03-15", sonderereignis="abgebrochen"))

        assert [fault.reason for fault in faults] == ["departed_occupant"]

    def test_an_undated_spiel_recording_no_absence_is_still_reported(self):
        """The carve-out is judged on the event alone, so clearing the date past it changes nothing."""

        faults = occupant_faults(joined(nr=9, date=None, side_disqualified_from="2026-03-15", sonderereignis="abgebrochen"))

        assert [fault.spiel_date for fault in faults] == [None]


def double_entries(*spiele: dict[str, Any]) -> list:
    return find_double_entries(FLSpielJoinedInternalListAdapter.validate_python([documents.joined_spiel_document(spiel) for spiel in spiele]))


class TestTheTeamFieldedTwiceFault:
    """`spieltag_occupied` refuses this shape at the write, so a stored one arrived another way and is REPORTED rather than refused."""

    def test_a_team_on_two_spiele_of_one_spieltag_is_reported_on_both(self, spiel_at):
        """One entry per appearance: which of the two to correct is a competition decision, so neither is picked here."""

        faults = double_entries(
            spiel_at(1, "gruppenphase", SPIELTAG_ONE, team1=team(ADLER, "Adler"), team2=team(BIEBER, "Bieber")),
            spiel_at(2, "gruppenphase", SPIELTAG_ONE, team1=team(ADLER, "Adler"), team2=team(DORNBUSCH, "Dornbusch")),
        )

        assert [(fault.spiel_nr, fault.side) for fault in faults] == [(1, "team1"), (2, "team1")]

    def test_a_team_on_both_sides_of_one_spiel_is_the_same_fault(self, spiel_at):
        """Counted in SIDES rather than in matches: two sides naming one club are one fault."""

        faults = double_entries(spiel_at(1, "gruppenphase", SPIELTAG_ONE, team1=team(ADLER, "Adler"), team2=team(ADLER, "Adler")))

        assert [(fault.spiel_nr, fault.side) for fault in faults] == [(1, "team1"), (1, "team2")]


def advancement(
    saison_docs: list[dict[str, Any]], nr: int, *, team1: dict[str, Any] | None = None, team2: dict[str, Any] | None = None
) -> SlotAdvancement:
    """One fixture as the resolution would leave it. The three voided fields are the write path's, and no occupancy rule reads them."""

    stored = stored_spiel(saison_docs, nr)

    return SlotAdvancement(
        spiel_id=ObjectId(stored["_id"]),
        spiel_nr=nr,
        team1=None if team1 is None else FLSpielTeamField.model_validate(team1),
        team2=None if team2 is None else FLSpielTeamField.model_validate(team2),
        voided_ergebnis=None,
        voided_elfmeterschiessen=None,
        voided_sonderereignis=None,
    )


def advancement_refusal(saison_docs: list[dict[str, Any]], *advancements: SlotAdvancement) -> APIError | None:
    return find_advancement_occupancy_refusal(FLSpielListAdapter.validate_python(saison_docs), list(advancements))


@pytest.fixture
def unresolved_slot_beside_a_hand_set_one(spiel_at: Callable[..., dict[str, Any]]) -> list[dict[str, Any]]:
    """The shape the refusal is reachable through: nothing refuses Adler on Spiel 29 while Spiel 30's group placing holds nobody yet."""

    return [
        spiel_at(29, "halbfinale", SPIELTAG_TWO, team1=team(ADLER, "Adler"), team2=None, team1_quelle=None, team2_quelle=None),
        spiel_at(
            30,
            "halbfinale",
            SPIELTAG_TWO,
            team1=None,
            team2=None,
            team1_quelle={"type": "gruppe", "gruppe": "A", "platz": 1},
            team2_quelle=None,
        ),
    ]


@pytest.fixture
def team_row(address: PayloadFactory) -> Callable[[str, str], dict[str, Any]]:
    """One club as `build_team_pipeline` serves it, carrying no `statistik`: the resolution replaces it with figures of its own."""

    def make(team_id: str, gruppe: str) -> dict[str, Any]:
        # An `ObjectId` and never its text: the derived figures are keyed on the id a fixture's side
        # carries, so a string leaves every club unplayed and no placing decided.
        return {
            "_id": ObjectId(team_id),
            "name": TEAMS[team_id],
            "shorthand": TEAMS[team_id][:3].upper(),
            "gruppe": gruppe,
            "description": "",
            "full_name": f"{TEAMS[team_id]}-Schule",
            "schulform": "gymnasium_g9",
            "website_url": None,
            "address": address(),
            "austritt": None,
            "inactive_since": None,
        }

    return make


@pytest.fixture
def gruppe_a(team_row: Callable[[str, str], dict[str, Any]]) -> list[dict[str, Any]]:
    """The two clubs the season below plays in Gruppe A: a placing is decided only where a club has a match behind it."""

    return [team_row(ADLER, "A"), team_row(BIEBER, "A")]


@pytest.fixture
def a_decided_gruppe_seating_its_winner_twice(spiel_at: Callable[..., dict[str, Any]]) -> list[dict[str, Any]]:
    """Gruppe A played out, and its first place wired into the Spieltag its winner already stands on.

    The result decides the placing: an undecided one empties the slot rather than seating anybody,
    leaving nothing to refuse.
    """

    return [
        spiel_at(1, "gruppenphase", SPIELTAG_ONE, team1=team(ADLER, "Adler", tore=3), team2=team(BIEBER, "Bieber", tore=1), ergebnis="3:1"),
        spiel_at(29, "halbfinale", SPIELTAG_TWO, team1=team(ADLER, "Adler"), team2=None),
        spiel_at(30, "halbfinale", SPIELTAG_TWO, team1=None, team2=None, team1_quelle={"type": "gruppe", "gruppe": "A", "platz": 1}),
    ]


class _TeamPipelineCollection:
    """The club read as `aggregate_many_from_db` issues it: an awaited `aggregate`, then a cursor."""

    def __init__(self, teams: list[dict[str, Any]]) -> None:
        self.teams = teams

    async def aggregate(self, pipeline: Any, collation: Any = None, session: Any = None) -> _TeamPipelineCollection:
        return self

    async def to_list(self, length: int | None = None) -> list[dict[str, Any]]:
        return self.teams


class _FixedRows:
    """A read-only collection answering every `find` with the same rows, limited or listed bare, and refusing every write.

    The occupancy refusal is asked before the first write, so a resolution reaching one here has
    part-advanced a season no later save reproduces.
    """

    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self.rows = rows

    def find(self, filter: Any, projection: Any = None, collation: Any = None, session: Any = None) -> _FixedRows:
        return self

    def limit(self, count: int) -> _FixedRows:
        return self

    async def to_list(self, length: int | None = None) -> list[dict[str, Any]]:
        return self.rows

    async def find_one_and_update(self, **arguments: Any) -> NoReturn:
        raise AssertionError(f"the resolution wrote {arguments['filter']} before the occupancy refusal was asked")


class TestTheResolutionNeverFieldsATeamTwice:
    """`spieltag_occupied_by_the_resolution`. The advance fields its sides from the wiring; `judge_spieltag_occupancy` sees only a REQUEST's."""

    def test_a_resolution_seating_a_team_beside_itself_is_refused(self, unresolved_slot_beside_a_hand_set_one):
        """Gruppe A's first place settles on Adler, which the slot then seats on the Spieltag Adler already stands on."""

        saison = unresolved_slot_beside_a_hand_set_one
        refusal = advancement_refusal(saison, advancement(saison, 30, team1=team(ADLER, "Adler")))

        assert refusal is not None
        assert refusal.error_code == Code.SPIELTAG_OCCUPIED_BY_THE_RESOLUTION

    def test_a_resolution_seating_a_team_beside_itself_in_the_second_side_is_refused(self, unresolved_slot_beside_a_hand_set_one):
        """The resolution fills either side, so a rule reading only `team1` would seat a club twice through `team2` unrefused."""

        saison = unresolved_slot_beside_a_hand_set_one
        refusal = advancement_refusal(saison, advancement(saison, 30, team2=team(ADLER, "Adler")))

        assert refusal is not None
        assert refusal.error_code == Code.SPIELTAG_OCCUPIED_BY_THE_RESOLUTION

    async def test_the_save_refuses_a_resolution_that_would_field_a_team_twice(self, a_decided_gruppe_seating_its_winner_twice, gruppe_a):
        """Driven through the write path, because a refusal computed and discarded reads the same at the call site as one raised."""

        assert (
            await refused_code(
                advance_bracket_winners(
                    spiele_collection=cast(AsyncCollection, _FixedRows(a_decided_gruppe_seating_its_winner_twice)),
                    teams_collection=cast(AsyncCollection, _TeamPipelineCollection(gruppe_a)),
                    saison_id=SAISON_ID,
                    rules=RULES,
                    session=cast(AsyncClientSession, object()),
                )
            )
            == Code.SPIELTAG_OCCUPIED_BY_THE_RESOLUTION
        )


class TestTheClashComparesRealTime:
    """`spiel_double_booked` across a date boundary, and the read that has to fetch the fixtures the comparison now reaches."""

    def slot(self, date: str, time: str, nr: int = 3) -> BookedSlot:
        return BookedSlot(spiel_id=ObjectId(), saison_id=SAISON_ID, spiel_nr=nr, date=date, time=time, resource="Spielort")

    def test_two_bookings_either_side_of_midnight_clash(self):
        """An hour apart on the clock and a day apart on the calendar: the pair a comparison scoped by date never sees."""

        refusal = find_clash_refusal(date="2026-03-08", time="00:30:00", booked=[self.slot("2026-03-07", "23:30:00")])

        assert [fault.code for fault in refusal] == [Code.SPIEL_DOUBLE_BOOKED]

    def test_the_read_fetches_every_day_the_buffer_reaches(self):
        """A day the rule compares and the read never fetches is a clash nothing sees, so one number has to bound both."""

        assert days_a_clash_can_reach("2026-03-08") == ["2026-03-07", "2026-03-08", "2026-03-09"]

    def test_the_booking_read_is_keyed_on_that_window(self, saison):
        """Narrow this read back to the claim's own date and the rule above goes quiet rather than red, handed no neighbour to refuse."""

        claims = find_slot_claims(payload_for(saison, 1, date="2026-03-08"))

        assert build_slot_holder_filter(claims)["date"] == {"$in": days_a_clash_can_reach("2026-03-08")}

    @pytest.mark.parametrize(
        ("overrides", "claimed"),
        [
            *(
                pytest.param({"sonderereignis": event}, ["Spielort", "Schiedsrichter"], id=f"{event}-keeps-its-slot")
                for event in SONDEREREIGNIS_KEEPING_ITS_SLOT
            ),
        ],
    )
    def test_a_spiel_claims_its_venue_and_its_referee_while_it_keeps_a_slot_at_an_hour(self, saison, overrides, claimed):
        assert [claim.resource for claim in find_slot_claims(payload_for(saison, 1, **overrides))] == claimed

    @pytest.mark.parametrize(
        ("seasoned", "overrides", "made"),
        [
            pytest.param(as_seeded, {"time": "10:00:00"}, ["Spielort", "Schiedsrichter"], id="a new hour"),
            pytest.param(as_seeded, {"schiedsrichter": A_DIFFERENT_SCHIEDSRICHTER}, ["Schiedsrichter"], id="a new referee"),
            pytest.param(called_off_first, {"sonderereignis": None}, ["Spielort", "Schiedsrichter"], id="a call-off lifted"),
        ],
    )
    def test_a_claim_is_made_where_the_stored_spiel_did_not_already_make_it(self, saison, seasoned, overrides, made):
        docs = seasoned(saison)
        stored = FLSpiel.model_validate(stored_spiel(docs, 1))

        assert [claim.resource for claim in find_claims_made(stored, payload_for(docs, 1, **overrides))] == made


class TestRemovingATeamFromAPlayedSpiel:
    """`tore` lives inside the side, so emptying it takes the goals and the result collapses; switching keeps them."""

    def removal(self, saison_docs, nr, **overrides):
        stored = stored_spiel(saison_docs, nr)
        refusal = find_result_removal_refusal(
            ObjectId(stored["_id"]),
            payload_for(saison_docs, nr, **overrides),
            FLSpielListAdapter.validate_python(saison_docs),
        )

        return None if refusal is None else refusal.error_code

    def test_emptying_a_side_that_carries_goals_is_refused(self, saison):
        assert self.removal(saison, 2, team1=None) == Code.ERGEBNIS_SIDE_EMPTIED

    def test_the_other_side_is_checked_too(self, saison):
        assert self.removal(saison, 2, team2=None) == Code.ERGEBNIS_SIDE_EMPTIED


def state_refusal_for(saison_docs: list[dict[str, Any]], nr: int, **overrides: Any) -> FieldFault | None:
    """`find_state_refusal` reads the payload alone — the event and the two goal counts arrive in one body."""

    return find_state_refusal(payload_for(saison_docs, nr, **overrides))


class TestAnEventThatAwardsNothingCarriesNoResult:
    """`state_ergebnis_on_a_non_event`: the goals are somebody's typing, so a save silently discarding them is how a real result disappears."""

    @pytest.mark.parametrize("sonderereignis", SONDEREREIGNIS_WITHOUT_A_RESULT)
    def test_goals_submitted_beside_it_are_refused(self, saison, sonderereignis):
        refusal = state_refusal_for(saison, 1, sonderereignis=sonderereignis, team1=team(ADLER, "Adler", tore=2))

        assert refusal is not None
        assert (refusal.code, refusal.path) == (Code.STATE_ERGEBNIS_ON_A_NON_EVENT, ("sonderereignis",))

    def test_a_zero_is_a_goal_count_like_any_other(self, saison):
        """`0` is a score somebody entered, not an absent one, and a truthiness test on the value alone would let it through."""

        refusal = state_refusal_for(saison, 1, sonderereignis="ausgefallen", team1=team(ADLER, "Adler", tore=0))

        assert refusal is not None
        assert refusal.code == Code.STATE_ERGEBNIS_ON_A_NON_EVENT


class TestANoShowNeedsBothSides:
    """`state_nichtantreten_without_two_sides`: an unresolved slot has nobody who could fail to appear, and the award no side to land on."""

    @pytest.mark.parametrize("emptied", ["team1", "team2"])
    def test_an_unresolved_slot_is_refused(self, saison, emptied):
        """Either side, because the rule is about the fixture rather than about the club that stayed away."""

        refusal = state_refusal_for(saison, 1, sonderereignis="nichtantreten_team1", **{emptied: None})

        assert refusal is not None
        assert (refusal.code, refusal.path) == (Code.STATE_NICHTANTRETEN_WITHOUT_TWO_SIDES, ("sonderereignis",))


# A list of fixtures as an administrator's read validates each of them.
JOINED_ADMIN_LIST = TypeAdapter(list[FLSpielJoinedAdmin])

# The shared fixture dates every match 2026-03-15, so this exit predates the one below it.
EXIT_BEFORE_THE_SPIEL = "2026-03-01"

# Before that exit, so one season states both halves: the club was eligible where it won its way
# through, and is disqualified where the slot it reached now stands.
FEEDER_DATE = "2026-02-20"
FEEDER_NR = 25
SLOT_NR = 29


@pytest.fixture
def filled_bracket_slot(spiel: PayloadFactory) -> list[FLSpielJoinedInternal]:
    """A knockout slot the resolution filled from the feeder below it, held by a club the season disqualified after that feeder was played."""

    return FLSpielJoinedInternalListAdapter.validate_python(
        [
            documents.joined_spiel_document(
                spiel(
                    _id=MATCH_ID.format(FEEDER_NR),
                    spiel_nr=FEEDER_NR,
                    spieltag_id=SPIELTAG_ONE,
                    saison_phase="viertelfinale",
                    date=FEEDER_DATE,
                    team1=joined_side(ADLER, "Adler", EXIT_BEFORE_THE_SPIEL, tore=2),
                    team2=joined_side(BIEBER, "Bieber", tore=1),
                    ergebnis="2:1",
                )
            ),
            documents.joined_spiel_document(
                spiel(
                    _id=MATCH_ID.format(SLOT_NR),
                    spiel_nr=SLOT_NR,
                    spieltag_id=SPIELTAG_TWO,
                    saison_phase="halbfinale",
                    team1=joined_side(ADLER, "Adler", EXIT_BEFORE_THE_SPIEL),
                    team1_quelle={"type": "spiel", "spiel_nr": FEEDER_NR, "ausgang": "sieger"},
                    # Empty rather than filled: a second occupant would put a second entry in the report
                    # and blur which slot it names.
                    team2=None,
                    ergebnis=None,
                )
            ),
        ]
    )


class TestABracketSlotHeldByADisqualifiedTeam:
    """That the resolution leaves standing a slot it filled whose club was disqualified afterwards."""

    def test_the_resolution_rewrites_nothing(self, filled_bracket_slot):
        """The same fixtures through the resolution, which reads the wiring the slot was filled from and reports nothing of its own."""

        feeder, slot = filled_bracket_slot

        # The slot's own floor: the same wiring holding the club that LOST IS rewritten, so the empty
        # result below is the disqualification being ignored rather than the source never being read.
        assert resolve_bracket([feeder, slot.model_copy(update={"team1": feeder.team2})], {}).advancements

        # `advancements` is the whole of what the resolution writes back
        # (`fl_backend/app/api/spiele/crud.py :: advance_bracket_winners`).
        resolution = resolve_bracket(filled_bracket_slot, {})

        assert resolution.advancements == []
        assert resolution.bracket_faults == []


RETIRED_GROUND = "6890a1b2c3d4e5f607240001"
GROUND_RETIRED_ON = "2026-02-01"
RETIRED_GROUND_BOOKING = {
    "spielort_id": RETIRED_GROUND,
    "name": "Bezirkssportanlage West",
    "maps_query": "Bezirkssportanlage West",
    "mietpreis": 40,
}


@pytest.fixture
def a_semi_final_played_at_a_retired_ground(spiel: PayloadFactory) -> list[dict[str, Any]]:
    """Played where the ground has since retired, which `spielort_still_booked` lets it do."""

    return [
        spiel(
            _id=MATCH_ID.format(SLOT_NR),
            spiel_nr=SLOT_NR,
            spieltag_id=SPIELTAG_TWO,
            saison_phase="halbfinale",
            team1=team(ADLER, "Adler", 2),
            team2=team(BIEBER, "Bieber", 1),
            ergebnis="2:1",
            spielort=RETIRED_GROUND_BOOKING,
            schiedsrichter=None,
        )
    ]


class TestARetiredBookingOnAReopenedSpiel:
    """That a rewrite voiding a played result keeps a retired booking and reports it, while a save newly booking the row stays refused."""

    def test_the_reopened_spiel_is_reported_and_the_played_one_is_not(self, a_semi_final_played_at_a_retired_ground):
        (played,) = JOINED_ADMIN_LIST.validate_python(
            [documents.joined_spiel_document(spiel) for spiel in a_semi_final_played_at_a_retired_ground]
        )
        # What `fl_backend/app/api/spiele/crud.py :: advance_bracket_winners` writes over a slot whose occupant changed.
        reopened = played.model_copy(update={"team1": played.team2, "team2": None, "ergebnis": None})
        retired = {ObjectId(RETIRED_GROUND): GROUND_RETIRED_ON}

        assert reopens(played, ergebnis=reopened.ergebnis, sonderereignis=reopened.sonderereignis)
        assert find_retired_bookings([played], retired_venues=retired, retired_referees={}) == []
        assert [
            (fault.spiel_nr, fault.booking, fault.inactive_since)
            for fault in find_retired_bookings([reopened], retired_venues=retired, retired_referees={})
        ] == [(SLOT_NR, "spielort", GROUND_RETIRED_ON)]

    def test_a_save_keeping_it_passes_and_a_save_newly_booking_it_is_refused(self, a_semi_final_played_at_a_retired_ground):
        """Both directions of `booking_unknown_resource`: the state stands because the reopened fixture's next save books nothing."""

        (document,) = a_semi_final_played_at_a_retired_ground
        reopened_document = {**document, "team1": document["team2"], "team2": None, "ergebnis": None}
        unbooked_document = {**reopened_document, "spielort": None}
        resolved = ResolvedReferences(spielort=BookedVenue(inactive_since=GROUND_RETIRED_ON))

        kept = find_booking_refusal(
            ObjectId(MATCH_ID.format(SLOT_NR)),
            payload_for([reopened_document], SLOT_NR),
            FLSpielListAdapter.validate_python([reopened_document]),
            resolved,
            RULES,
        )
        newly_booked = find_booking_refusal(
            ObjectId(MATCH_ID.format(SLOT_NR)),
            payload_for([reopened_document], SLOT_NR),
            FLSpielListAdapter.validate_python([unbooked_document]),
            resolved,
            RULES,
        )

        assert kept == ()
        assert [fault.code for fault in newly_booked] == [Code.BOOKING_UNKNOWN_RESOURCE]


LIFTED_NO_SHOW_NR, BOOKED_AN_HOUR_LATER_NR = 30, 31


@pytest.fixture
def a_lifted_no_show_beside_a_later_booking(spiel: PayloadFactory) -> list[FLSpielJoinedAdmin]:
    """Two fixtures of one day at one ground, 18:00 and 19:00: the first's no-show has just been lifted by a rewrite."""

    return JOINED_ADMIN_LIST.validate_python(
        [
            documents.joined_spiel_document(
                spiel(
                    _id=MATCH_ID.format(nr),
                    spiel_nr=nr,
                    spieltag_id=SPIELTAG_TWO,
                    saison_phase="halbfinale",
                    team1=None,
                    team2=None,
                    ergebnis=None,
                    time=time,
                    schiedsrichter=None,
                )
            )
            for nr, time in ((LIFTED_NO_SHOW_NR, "18:00:00"), (BOOKED_AN_HOUR_LATER_NR, "19:00:00"))
        ]
    )


def _holders_of(spiele: list[FLSpielJoinedAdmin]) -> list[FLSpielSlotHolder]:
    """The fixtures as the report's read of every claim hands them back."""

    return [FLSpielSlotHolder.model_validate(spiel.model_dump(by_alias=False) | {"_id": spiel.id}) for spiel in spiele]


def _clash_refusal_of(stored: FLSpielJoinedAdmin, holders: list[FLSpielSlotHolder], **changes: Any) -> tuple[FieldFault, ...]:
    """`spiel_double_booked` on a save of `stored` changing `changes`, judged over the claims it makes as `judge` judges them."""

    payload = payload_for([stored.model_dump()], stored.spiel_nr).model_copy(update=changes)
    claims = find_claims_made(stored, payload)

    return find_clash_refusal(
        date=payload.date,
        time=payload.time,
        booked=[slot for claim in claims for slot in slots_booked_against(claim, holders, spiel_id=stored.id)],
    )


class TestADoubleBookingALiftedNoShowLeaves:
    """That a lifted no-show's clash is reported on both fixtures, a save keeping either slot passes, and a new claim beside it is refused."""

    def test_both_claims_are_reported_and_none_while_the_no_show_stood(self, a_lifted_no_show_beside_a_later_booking):
        lifted, later = a_lifted_no_show_beside_a_later_booking
        still_a_no_show = lifted.model_copy(update={"sonderereignis": "nichtantreten_team2"})

        reported = find_double_bookings([lifted, later], _holders_of([lifted, later]))

        assert [(fault.spiel_nr, fault.booking, fault.other_spiel_nr) for fault in reported] == [
            (LIFTED_NO_SHOW_NR, "spielort", BOOKED_AN_HOUR_LATER_NR),
            (BOOKED_AN_HOUR_LATER_NR, "spielort", LIFTED_NO_SHOW_NR),
        ]
        # A no-show freed the slot, and the report's read filters it out as the refusal's does.
        assert find_double_bookings([later], _holders_of([later])) == []
        assert find_slot_claims(still_a_no_show) == []

    def test_a_save_keeping_either_slot_passes_and_a_claim_made_inside_the_buffer_is_refused(self, a_lifted_no_show_beside_a_later_booking):
        """Both directions: a note stands on a claim already made, and a new hour inside the buffer of the other is judged."""

        lifted, later = a_lifted_no_show_beside_a_later_booking
        holders = _holders_of([lifted, later])

        assert _clash_refusal_of(lifted, holders, note="Nur eine Notiz") == ()
        assert _clash_refusal_of(later, holders, note="Nur eine Notiz") == ()

        moved_inside = _clash_refusal_of(lifted, holders, time="17:30:00")
        assert [fault.code for fault in moved_inside] == [Code.SPIEL_DOUBLE_BOOKED]
        assert _clash_refusal_of(lifted, holders, time="13:00:00") == ()


A_SECOND_GROUND = {"spielort_id": "6890a1b2c3d4e5f607240002", "name": "Sportplatz Nord", "maps_query": "Sportplatz Nord", "mietpreis": 40}
AT_THE_FIRST_GROUND_NR, AN_HOUR_LATER_AT_THE_SECOND_NR = 32, 33


class TestARefereeDoubleBookedAtTwoGrounds:
    def test_the_referee_clash_is_reported_beside_a_free_ground(self, spiel: PayloadFactory):
        """A fixture's ground is judged before its referee, so a walk stopping at a free ground would never report the referee."""

        spiele = JOINED_ADMIN_LIST.validate_python(
            [
                documents.joined_spiel_document(spiel(_id=MATCH_ID.format(nr), spiel_nr=nr, ergebnis=None, **booking))
                for nr, booking in (
                    (AT_THE_FIRST_GROUND_NR, {}),
                    (AN_HOUR_LATER_AT_THE_SECOND_NR, {"time": "19:00:00", "spielort": A_SECOND_GROUND}),
                )
            ]
        )

        reported = find_double_bookings(spiele, _holders_of(spiele))

        assert [(fault.spiel_nr, fault.booking, fault.other_spiel_nr) for fault in reported] == [
            (AT_THE_FIRST_GROUND_NR, "schiedsrichter", AN_HOUR_LATER_AT_THE_SECOND_NR),
            (AN_HOUR_LATER_AT_THE_SECOND_NR, "schiedsrichter", AT_THE_FIRST_GROUND_NR),
        ]


CLASHING_FIRST, CLASHING_SECOND, WITH_THE_DEPARTED, SEEDED_FROM_A_GROUP_NOT_RUN = 1, 2, 3, 4
AT_A_RETIRED_GROUND, REFEREED_FIRST, REFEREED_AN_HOUR_LATER = 5, 6, 7

# Each fixture on a matchday of its own but the clashing pair's, so no club on them makes a double entry unplanned.
SWEPT_SPIELTAG = "6890a1b2c3d4e5f60725{:04d}"
TWICE_BOOKED_SCHIEDSRICHTER = {"schiedsrichter_id": "6890a1b2c3d4e5f607250101", "name": "Anna Körner", "payment": 20}

# Two groups, so the slot below names one this season does not run: a season offering every name
# `FLGruppenNames` spells could hold no such reference at all.
SWEPT_RULES = RULES.model_copy(update={"number_of_gruppen": 2})
UNRUN_GRUPPE = "D"


@pytest.fixture
def faulted_saison(spiel_at: Callable[..., dict[str, Any]]) -> list[dict[str, Any]]:
    """One fixture per sweep, as `build_spiele_pipeline` serves it, and only the bracket slot carries a `quelle`.

    The group it names is one this season does not run, so `resolve_bracket` is handed no standing
    for it and reports the slot as wiring: the walk's one fault, and every other below is some sweep's own.
    """

    def one_spiel(
        nr: int,
        team1: dict[str, Any] | None,
        team2: dict[str, Any],
        *,
        spieltag: int | None = None,
        phase: str = "gruppenphase",
        **overrides: Any,
    ) -> dict[str, Any]:
        # Booked by none unless `overrides` books one: the factory's shared ground and referee
        # would otherwise double-book every fixture here against every other.
        booked = {"spielort": None, "schiedsrichter": None, **overrides}
        spieltag_id = SWEPT_SPIELTAG.format(spieltag or nr)
        return spiel_at(nr, phase, spieltag_id, team1=team1, team2=team2, ansetzung_confirmed=None, for_third_place=False, **booked)

    adler, bieber, cronberg = joined_side(ADLER, "Adler"), joined_side(BIEBER, "Bieber"), joined_side(CRONBERG, "Cronberg")
    unrun = {"type": "gruppe", "gruppe": UNRUN_GRUPPE, "platz": 1}

    return [
        one_spiel(CLASHING_FIRST, adler, bieber),
        one_spiel(CLASHING_SECOND, adler, cronberg, spieltag=CLASHING_FIRST),
        one_spiel(WITH_THE_DEPARTED, joined_side(DORNBUSCH, "Dornbusch", EXIT_BEFORE_THE_SPIEL), bieber),
        one_spiel(SEEDED_FROM_A_GROUP_NOT_RUN, None, cronberg, phase="halbfinale", team1_quelle=unrun),
        one_spiel(AT_A_RETIRED_GROUND, bieber, cronberg, spielort=RETIRED_GROUND_BOOKING),
        one_spiel(REFEREED_FIRST, bieber, cronberg, time="18:00:00", schiedsrichter=TWICE_BOOKED_SCHIEDSRICHTER),
        one_spiel(REFEREED_AN_HOUR_LATER, bieber, cronberg, time="19:00:00", schiedsrichter=TWICE_BOOKED_SCHIEDSRICHTER),
    ]


async def sweep(spiele: list[dict[str, Any]]) -> list[FLBracketFault]:
    """`bracket_faults_of` over `spiele`, its double-booking read answered with all of them: which clash is the sweep's to judge."""

    return await bracket_faults_of(
        spiele=FLSpielJoinedInternalListAdapter.validate_python(spiele),
        rules=SWEPT_RULES,
        saison_id=SAISON_ID,
        spiele_collection=cast(ReadCollection, _FixedRows(spiele)),
        teams_collection=cast(ReadCollection, _FixedRows([])),
        spielorte_collection=cast(ReadCollection, _FixedRows([{"_id": ObjectId(RETIRED_GROUND), "inactive_since": GROUND_RETIRED_ON}])),
        schiedsrichter_collection=cast(ReadCollection, _FixedRows([])),
    )


class TestTheFaultSweepReportsWhatItsSweepsFound:
    """That the walk and each sweep beside it are WIRED into the report.

    `bracket_faults_of` feeds the Übersicht alone, so a sweep whose result never
    reaches the return value is a fault the one page built to surface it never shows.
    """

    async def test_every_sweep_reaches_the_report(self, faulted_saison):
        """One equality over every fault, so the diff names the sweep whose result went missing."""

        faults = sorted((fault.reason, fault.spiel_nr) for fault in await sweep(faulted_saison))

        assert faults == [
            ("departed_occupant", WITH_THE_DEPARTED),
            ("double_booked", REFEREED_FIRST),
            ("double_booked", REFEREED_AN_HOUR_LATER),
            ("fielded_twice", CLASHING_FIRST),
            ("fielded_twice", CLASHING_SECOND),
            ("retired_booking", AT_A_RETIRED_GROUND),
            ("wiring", SEEDED_FROM_A_GROUP_NOT_RUN),
        ]
