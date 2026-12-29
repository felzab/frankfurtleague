from collections.abc import Mapping
from functools import cache
from itertools import product
from typing import Any

import pytest
from bson import ObjectId

from app.api.saisons.schemas import FLSaisonRules
from app.api.saisons.spielplan import EnteredTeam, Spielplan, draw_spielplan
from app.api.spiele.schemas import FLPatchSpielDataPayload, FLSpiel, FLSpielListAdapter
from app.api.spiele.services import find_wiring_refusal, judge_spieltag_occupancy, resolve_bracket
from app.api.teams.tabelle import DecidedTabelle
from app.shared.schemas.literals import GRUPPEN_NAMES, FLGruppenNames
from tests.documents import rules_document
from tests.payloads import spiel_patch_body

SAISON_ID = "2026"

Shape = tuple[int, int, int]

# `(number_of_gruppen, teams_per_gruppe, qualifiers_per_gruppe)`. The last is the largest season
# `FLSaisonRules` admits, so the widest bracket and the longest round robin are both judged here.
SHAPES: tuple[Shape, ...] = ((1, 4, 4), (2, 3, 2), (4, 5, 1), (4, 4, 4), (8, 3, 1), (16, 8, 1))
SHAPE_IDS = (
    "one group of four into a semi-final",
    "two odd groups into a semi-final",
    "four odd groups into a semi-final",
    "four groups of four into a round of sixteen",
    "the 2027 agreement's eight groups of three into a quarter-final",
    "the largest season the rules bounds allow",
)


def rules(*, number_of_gruppen: int, teams: int, qualifiers: int) -> FLSaisonRules:
    return FLSaisonRules.model_validate(
        rules_document(
            qualifiers_per_gruppe=qualifiers,
            number_of_gruppen=number_of_gruppen,
            teams_per_gruppe=teams,
            allowed_stufen=["E1", "E2", "Q1", "Q2"],
        )
    )


def entered_for(number_of_gruppen: int, teams: int) -> tuple[EnteredTeam, ...]:
    """Every club of a full season, in entry order, the groups interleaved so no rule reads a partition by list position."""

    return tuple(
        EnteredTeam(
            row_id=ObjectId(f"6890a1b2c3d4e5f6071{index:05d}"),
            team_id=ObjectId(f"6890a1b2c3d4e5f6072{index:05d}"),
            gruppe=gruppe,
        )
        for index, (_, gruppe) in enumerate(product(range(teams), GRUPPEN_NAMES[:number_of_gruppen]))
    )


@cache
def drawn(shape: Shape) -> Spielplan:
    """One season's draw, cached: the widest shape draws 495 fixtures and every class below judges the same one."""

    number_of_gruppen, teams, qualifiers = shape

    return draw_spielplan(
        saison_id=SAISON_ID,
        rules=rules(number_of_gruppen=number_of_gruppen, teams=teams, qualifiers=qualifiers),
        entered=entered_for(number_of_gruppen, teams),
    )


@cache
def saison_of(shape: Shape) -> tuple[FLSpiel, ...]:
    """The drawn fixtures as the write path reads them, each with the `version` its insert stamps, the whole season every rule's slice."""

    return tuple(FLSpielListAdapter.validate_python([{**raw, "version": 0} for raw in drawn(shape).spiele]))


def with_the_slot_cleared(saison: tuple[FLSpiel, ...], spiel_id: Any) -> tuple[FLSpiel, ...]:
    """`saison` with this fixture stripped of its own sources, so resubmitting them moves them, which is what the rule judges."""

    return tuple(spiel if spiel.id != spiel_id else spiel.model_copy(update={"team1_quelle": None, "team2_quelle": None}) for spiel in saison)


class TestTheDrawnWiringIsWiringTheWritePathAccepts:
    """Run rather than restated: the emitted season judged by the rule an admin's own edit meets."""

    @pytest.mark.parametrize("shape", SHAPES, ids=SHAPE_IDS)
    def test_no_emitted_spiel_carries_a_wiring_its_own_endpoint_would_refuse(self, shape: Shape):
        """Wiring the write path refuses is wiring an admin who cleared the slot could never point back at, a group outside the shape's too."""

        number_of_gruppen, _, _ = shape
        saison = saison_of(shape)

        refused = [
            (raw["spiel_nr"], refusal.error_code)
            for raw in drawn(shape).spiele
            if (
                refusal := find_wiring_refusal(
                    raw["_id"],
                    FLPatchSpielDataPayload.model_validate(spiel_patch_body(raw)),
                    with_the_slot_cleared(saison, raw["_id"]),
                    number_of_gruppen=number_of_gruppen,
                )
            )
            is not None
        ]

        assert refused == []


class TestTheDrawnSaisonFieldsNobodyTwiceOnASpieltag:
    """Asked of the shipped judge, not of the pairing the draw happens to have produced."""

    @pytest.mark.parametrize("shape", SHAPES, ids=SHAPE_IDS)
    def test_resubmitting_a_spiel_neither_refuses_nor_releases_a_team_from_another(self, shape: Shape):
        """A release is the same fault as the refusal seen from the other slot: the judge found this club already standing on the matchday."""

        saison = saison_of(shape)

        verdicts = [
            (raw["spiel_nr"], judge_spieltag_occupancy(raw["_id"], FLPatchSpielDataPayload.model_validate(spiel_patch_body(raw)), saison))
            for raw in drawn(shape).spiele
        ]

        assert [nr for nr, verdict in verdicts if verdict.refusal is not None] == []
        assert [nr for nr, verdict in verdicts if verdict.releases] == []


class TestAFreshSpielplanResolvesToAnEmptyBracket:
    """Nobody has qualified before a ball is kicked, so the resolver must move no team and report no fault."""

    @pytest.mark.parametrize("shape", SHAPES, ids=SHAPE_IDS)
    def test_the_bracket_resolver_writes_nothing_and_faults_nothing(self, shape: Shape):
        """An advancement here would be a team seeded off a table nobody has played; a fault would be wiring the draw itself wrote wrong."""

        number_of_gruppen, teams, _ = shape
        # Spelled from `GRUPPEN_NAMES`, never read from `offered_gruppen`: the draw partitions by that
        # helper, and an expectation taken from the code under test can only ever agree with it.
        gruppen = GRUPPEN_NAMES[:number_of_gruppen]

        # `eligible` is the group's size, which is what tells a `platz` the group can never produce
        # from one it has simply not decided yet -- the first is a fault, the second an empty slot.
        tabellen: Mapping[FLGruppenNames, DecidedTabelle] = {
            gruppe: DecidedTabelle(eligible=teams, is_complete=False, by_platz={}) for gruppe in gruppen
        }

        resolution = resolve_bracket(saison_of(shape), tabellen)

        assert resolution.advancements == []
        assert resolution.bracket_faults == []


def played_up_to_the_finale(shape: Shape) -> tuple[tuple[FLSpiel, ...], dict[int, tuple[ObjectId, ObjectId]]]:
    """The drawn season with every knockout round before the Finale won 1:0 by `team1`, and each such match's `(loser, winner)`."""

    number_of_gruppen, teams, _ = shape
    entered = entered_for(number_of_gruppen, teams)
    teams_by_gruppe = {gruppe: [team for team in entered if team.gruppe == gruppe] for gruppe in GRUPPEN_NAMES[:number_of_gruppen]}
    came_out: dict[tuple[int, str], EnteredTeam] = {}
    decided: dict[int, tuple[ObjectId, ObjectId]] = {}

    played: list[dict[str, Any]] = []
    for raw in drawn(shape).spiele:
        if raw["saison_phase"] in ("gruppenphase", "finale"):
            played.append(raw)
            continue

        one, other = (
            teams_by_gruppe[quelle["gruppe"]][quelle["platz"] - 1]
            if quelle["type"] == "gruppe"
            else came_out[(quelle["spiel_nr"], quelle["ausgang"])]
            for quelle in (raw["team1_quelle"], raw["team2_quelle"])
        )
        came_out[(raw["spiel_nr"], "sieger")], came_out[(raw["spiel_nr"], "verlierer")] = one, other
        decided[raw["spiel_nr"]] = (other.team_id, one.team_id)
        # Each side the club its source names, so the walk keeps every result; group references cleared as an override
        # clears them, since no standing is handed in and the walk would report a placing with none as wiring.
        played.append(
            {
                **raw,
                "team1": {"team_id": one.team_id, "tore": 1},
                "team2": {"team_id": other.team_id, "tore": 0},
                "ergebnis": "1:0",
                **{key: None for key in ("team1_quelle", "team2_quelle") if raw[key]["type"] == "gruppe"},
            }
        )

    return tuple(FLSpielListAdapter.validate_python([{**raw, "version": 0} for raw in played])), decided


class TestTheBracketWalkFillsTheSpielForThirdPlace:
    """The draw's `verlierer` pair, resolved by the walk that fills the final."""

    @pytest.mark.parametrize("shape", SHAPES, ids=SHAPE_IDS)
    def test_the_semi_finals_losers_meet_and_their_winners_reach_the_final(self, shape: Shape):
        """Every shape: each bracket the rules admit has semi-finals, so each plays for third place."""

        saison, decided = played_up_to_the_finale(shape)
        semi_finals = sorted(spiel.spiel_nr for spiel in saison if spiel.saison_phase == "halbfinale")
        third_place, final = sorted(spiel.spiel_nr for spiel in saison if spiel.saison_phase == "finale")

        resolution = resolve_bracket(saison, {})

        assert resolution.bracket_faults == []
        assert [
            (
                advanced.spiel_nr,
                None if advanced.team1 is None else advanced.team1.team_id,
                None if advanced.team2 is None else advanced.team2.team_id,
            )
            for advanced in resolution.advancements
        ] == [
            (third_place, decided[semi_finals[0]][0], decided[semi_finals[1]][0]),
            (final, decided[semi_finals[0]][1], decided[semi_finals[1]][1]),
        ]
