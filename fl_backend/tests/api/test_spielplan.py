from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from itertools import combinations, product
from typing import Any

import pytest
from bson import ObjectId

from app.api.saisons.schedule import (
    gruppe_spiele_per_spieltag,
    gruppe_spieltage,
    knockout_phases_for,
    qualifier_count,
    schedule_for,
)
from app.api.saisons.schemas import MAX_TEAMS_PER_GRUPPE, MIN_TEAMS_PER_GRUPPE, FLSaisonRules
from app.api.saisons.services import (
    DRAWN_HOLDING_ITS_SIDES,
    RECORDED_FACT_FIELDS,
    find_rules_refusal,
    find_shape_refusal,
    find_spielplan_refusal,
    holds_a_recorded_fact,
)
from app.api.saisons.spielplan import EnteredTeam, Spielplan, bracket_seeding, circle_rounds, draw_spielplan
from app.api.spiele.schemas import PHASE_ORDER, PHASE_RANK
from app.core.codes import Code
from app.core.exceptions import APIError
from app.shared.schemas.literals import GRUPPEN_NAMES, FLGruppenNames, FLSaisonPhase
from tests.bracket_reference import BRACKET_SEEDING
from tests.documents import rules_document

SAISON_ID = "2026"

Seeding = tuple[tuple[FLGruppenNames, int], ...]
Score = tuple[tuple[int, ...], tuple[int, ...]]

GRUPPE_SIZES = range(MIN_TEAMS_PER_GRUPPE, MAX_TEAMS_PER_GRUPPE + 1)

# `(number_of_gruppen, teams_per_gruppe, qualifiers_per_gruppe)`. Every `BRACKET_SEEDING` row is drawn by one of these.
SHAPES: tuple[tuple[int, int, int], ...] = (
    (1, 7, 4),
    (1, 8, 8),
    (2, 4, 2),
    (2, 6, 4),
    (4, 2, 2),
    (4, 5, 1),
    (4, 4, 4),
    (2, 8, 8),
)


def rules(*, gruppen: int, teams: int, qualifiers: int) -> FLSaisonRules:
    return FLSaisonRules.model_validate(
        rules_document(
            qualifiers_per_gruppe=qualifiers, number_of_gruppen=gruppen, teams_per_gruppe=teams, allowed_stufen=["E1", "E2", "Q1", "Q2"]
        )
    )


def entered_for(gruppen: int, teams: int) -> tuple[EnteredTeam, ...]:
    """Every club of a full season in entry order, the groups interleaved so a draw partitioning by position pairs clubs that never meet."""

    return tuple(
        EnteredTeam(
            row_id=ObjectId(f"6890a1b2c3d4e5f6071{index:05d}"),
            team_id=ObjectId(f"6890a1b2c3d4e5f6072{index:05d}"),
            gruppe=gruppe,
        )
        for index, (_, gruppe) in enumerate(product(range(teams), GRUPPEN_NAMES[:gruppen]))
    )


def draw(gruppen: int, teams: int, qualifiers: int, entered: Sequence[EnteredTeam] | None = None) -> Spielplan:
    saison = rules(gruppen=gruppen, teams=teams, qualifiers=qualifiers)
    return draw_spielplan(saison_id=SAISON_ID, rules=saison, entered=entered_for(gruppen, teams) if entered is None else entered)


def spieltag_phases(plan: Spielplan) -> dict[ObjectId, FLSaisonPhase]:
    return {spieltag["_id"]: spieltag["saison_phase"] for spieltag in plan.spieltage}


def quelle_key(quelle: dict[str, Any] | None) -> tuple[tuple[str, Any], ...] | None:
    return None if quelle is None else tuple(sorted(quelle.items()))


def signature(plan: Spielplan) -> list[tuple[Any, ...]]:
    """A draw with its generated ids removed -- what two calls must agree on, `_id` being fresh each time."""

    slot = {spieltag["_id"]: (spieltag["saison_phase"], spieltag["position"]) for spieltag in plan.spieltage}

    return [
        (
            spiel["spiel_nr"],
            spiel["saison_phase"],
            slot[spiel["spieltag_id"]],
            None if spiel["team1"] is None else spiel["team1"]["team_id"],
            None if spiel["team2"] is None else spiel["team2"]["team_id"],
            quelle_key(spiel["team1_quelle"]),
            quelle_key(spiel["team2_quelle"]),
        )
        for spiel in plan.spiele
    ]


class TestTheCircleMethodPairsAGruppe:
    """The schedule's counts are the independent oracle, taken from a combination rather than by pairing anyone."""

    @pytest.mark.parametrize("teams", GRUPPE_SIZES)
    def test_it_plays_the_rounds_the_schedule_counts(self, teams: int):
        """The round count is the matchday count, because round k of every group is matchday k."""

        assert len(circle_rounds(teams)) == gruppe_spieltage(teams)

    @pytest.mark.parametrize("teams", GRUPPE_SIZES)
    def test_every_round_holds_the_spiele_a_spieltag_expects(self, teams: int):
        """One group's share of a group matchday's matches; an odd group pairs all but the club on its bye."""

        assert [len(pairs) for pairs in circle_rounds(teams)] == [gruppe_spiele_per_spieltag(1, teams)] * gruppe_spieltage(teams)

    @pytest.mark.parametrize("teams", GRUPPE_SIZES)
    def test_every_team_meets_every_other_exactly_once(self, teams: int):
        """A round robin by definition, and what makes the group table a fair one."""

        played = [frozenset(pair) for pairs in circle_rounds(teams) for pair in pairs]

        assert sorted(played, key=sorted) == sorted((frozenset(pair) for pair in combinations(range(teams), 2)), key=sorted)

    @pytest.mark.parametrize("teams", GRUPPE_SIZES)
    def test_nobody_is_paired_twice_in_one_round(self, teams: int):
        """A club fielded twice on one matchday is a state no Spieltag may hold."""

        for pairs in circle_rounds(teams):
            sides = [side for pair in pairs for side in pair]
            assert len(set(sides)) == len(sides)


def ceiling(field: str) -> int:
    """The `le` a rules field states, read off the model so widening one widens the sweep rather than leaving it under the old bound."""

    return next(constraint.le for constraint in FLSaisonRules.model_fields[field].metadata if hasattr(constraint, "le"))


def legal_combinations() -> set[tuple[int, int]]:
    """Every `(number_of_gruppen, qualifiers_per_gruppe)` a create passes the write path with."""

    return {
        (gruppen, qualifiers)
        for gruppen in range(1, ceiling("number_of_gruppen") + 1)
        # `qualifiers_per_gruppe` states no `le` of its own; the excess rule caps it at `teams_per_gruppe`.
        for qualifiers in range(1, ceiling("teams_per_gruppe") + 1)
        if find_shape_refusal(stored=None, proposed=(proposed := rules(gruppen=gruppen, teams=max(qualifiers, 2), qualifiers=qualifiers)))
        is None
        and not find_rules_refusal(stored=None, proposed=proposed, occupancy_by_gruppe={})
    }


def meeting_round(slot: int, other: int) -> int:
    """Which round two slots meet in with both winning throughout: the halving that first puts them in one block."""

    return (slot ^ other).bit_length()


def score(seeding: Seeding) -> Score:
    """Each clash kind's meeting rounds ascending, larger better: same-group clashes as late as they go, same-placing ones breaking ties."""

    same_gruppe: list[int] = []
    same_platz: list[int] = []
    for slot, (gruppe, platz) in enumerate(seeding):
        for other in range(slot + 1, len(seeding)):
            if seeding[other][0] == gruppe:
                same_gruppe.append(meeting_round(slot, other))
            if seeding[other][1] == platz:
                same_platz.append(meeting_round(slot, other))

    return tuple(sorted(same_gruppe)), tuple(sorted(same_platz))


def best_possible(gruppen: int, qualifiers: int) -> Score:
    """The score no banded seeding beats, both objectives reaching their own bound at once."""

    # Members of one group, and of one placing alike, spread one per block, so a pair's round follows
    # the two block indices and nothing inside a block can move it.
    def spread(members: int, block_bits: int, copies: int) -> tuple[int, ...]:
        rounds = [block_bits + (one ^ other).bit_length() for one in range(members) for other in range(one + 1, members)]
        return tuple(sorted(rounds * copies))

    return spread(qualifiers, gruppen.bit_length() - 1, gruppen), spread(gruppen, qualifiers.bit_length() - 1, qualifiers)


class TestTheTableCoversTheWritePath:
    def test_the_construction_answers_every_combination_a_saison_can_be_saved_in(self):
        """Derived from the rules bounds and the refusal, so widening either cannot strand a legal season with nothing to draw from."""

        for gruppen, qualifiers in legal_combinations():
            row = bracket_seeding(number_of_gruppen=gruppen, qualifiers_per_gruppe=qualifiers)

            # The one check holding a shape outside the reference table to every qualifier once, a repeat `score` cannot see.
            assert sorted(row) == sorted((gruppe, platz) for gruppe in GRUPPEN_NAMES[:gruppen] for platz in range(1, qualifiers + 1))


class TestEveryRowIsAWholeDraw:
    @pytest.mark.parametrize("key", sorted(legal_combinations()))
    def test_round_one_draws_plaetze_summing_to_one_past_the_qualifier_count(self, key: tuple[int, int]):
        """What seeding is for, over every shape the write path admits: a group winner draws the weakest qualifier left."""

        qualifiers = key[1]
        row = bracket_seeding(number_of_gruppen=key[0], qualifiers_per_gruppe=qualifiers)

        assert [row[slot][1] + row[slot + 1][1] for slot in range(0, len(row), 2)] == [qualifiers + 1] * (len(row) // 2)


class TestTheConstructionIsTheTable:
    @pytest.mark.parametrize("key", sorted(BRACKET_SEEDING))
    def test_it_reproduces_the_reference_row(self, key: tuple[int, int]):
        """A difference here is the construction wrong: the rows were checked by hand and outrank it."""

        assert bracket_seeding(number_of_gruppen=key[0], qualifiers_per_gruppe=key[1]) == BRACKET_SEEDING[key]


class TestTheConstructionScoresTheBestThereIs:
    @pytest.mark.parametrize("key", sorted(legal_combinations()))
    def test_it_reaches_the_closed_form_bound(self, key: tuple[int, int]):
        """Every shape the write path admits, never the reference table's keys, which a widened rules bound may leave behind."""

        assert score(bracket_seeding(number_of_gruppen=key[0], qualifiers_per_gruppe=key[1])) == best_possible(*key)


class TestTheSpielplanIsTheSaisonTheRulesDescribe:
    @pytest.mark.parametrize("shape", SHAPES)
    def test_each_phase_gets_the_spieltage_its_schedule_names(self, shape: tuple[int, int, int]):
        gruppen, teams, qualifiers = shape
        plan = draw(*shape)
        drawn = [(spieltag["saison_phase"], spieltag["position"]) for spieltag in plan.spieltage]

        assert drawn == [
            (entry.phase, position)
            for entry in schedule_for(rules(gruppen=gruppen, teams=teams, qualifiers=qualifiers))
            for position in range(1, entry.spieltage + 1)
        ]

    @pytest.mark.parametrize("shape", SHAPES)
    def test_every_spieltag_holds_the_spiele_its_phase_expects(self, shape: tuple[int, int, int]):
        """A matchday off this count plays a season its rules do not describe."""

        gruppen, teams, qualifiers = shape
        saison = rules(gruppen=gruppen, teams=teams, qualifiers=qualifiers)
        plan = draw(*shape)
        phases = spieltag_phases(plan)

        held: dict[ObjectId, int] = {spieltag_id: 0 for spieltag_id in phases}
        for spiel in plan.spiele:
            held[spiel["spieltag_id"]] += 1

        per_spieltag = {entry.phase: entry.spiele_per_spieltag for entry in schedule_for(saison)}

        assert held == {spieltag_id: per_spieltag[phase] for spieltag_id, phase in phases.items()}

    @pytest.mark.parametrize("shape", SHAPES)
    def test_the_bracket_halves_down_to_one_final(self, shape: tuple[int, int, int]):
        """And the Finale's matchday adds the match for third place wherever semi-finals precede it."""

        gruppen, teams, qualifiers = shape
        saison = rules(gruppen=gruppen, teams=teams, qualifiers=qualifiers)
        remaining = qualifier_count(saison)
        drawn: dict[FLSaisonPhase, int] = {}
        for spiel in draw(*shape).spiele:
            if spiel["saison_phase"] != "gruppenphase":
                drawn[spiel["saison_phase"]] = drawn.get(spiel["saison_phase"], 0) + 1

        expected: dict[FLSaisonPhase, int] = {}
        for phase in knockout_phases_for(remaining):
            expected[phase] = remaining // 2
            remaining //= 2
        if "halbfinale" in expected:
            expected["finale"] += 1

        assert drawn == expected

    @pytest.mark.parametrize("shape", SHAPES)
    def test_a_gruppe_spiel_takes_its_sides_in_the_order_the_paarung_names(self, shape: tuple[int, int, int]):
        """Every other pairing assertion here compares unordered pairs, so a draw swapping `team1` and `team2` would pass them all."""

        gruppen, teams, _ = shape
        entered = entered_for(gruppen, teams)
        teams_by_gruppe = {gruppe: [team for team in entered if team.gruppe == gruppe] for gruppe in GRUPPEN_NAMES[:gruppen]}
        drawn = [(spiel["team1"]["team_id"], spiel["team2"]["team_id"]) for spiel in draw(*shape).spiele if spiel["team1"] is not None]

        assert drawn == [
            (teams_by_gruppe[gruppe][one].team_id, teams_by_gruppe[gruppe][other].team_id)
            for pairs in circle_rounds(teams)
            for gruppe in GRUPPEN_NAMES[:gruppen]
            for one, other in pairs
        ]

    @pytest.mark.parametrize("shape", SHAPES)
    def test_no_team_stands_twice_on_one_spieltag(self, shape: tuple[int, int, int]):
        """The rule `judge_spieltag_occupancy` enforces at the write path, held here by construction instead."""

        seen: set[tuple[ObjectId, ObjectId]] = set()
        for spiel in draw(*shape).spiele:
            for side in (spiel["team1"], spiel["team2"]):
                if side is not None:
                    assert (spiel["spieltag_id"], side["team_id"]) not in seen
                    seen.add((spiel["spieltag_id"], side["team_id"]))


class TestSpielNrRunsOnceThroughTheSaison:
    @pytest.mark.parametrize("shape", SHAPES)
    def test_it_runs_in_playing_order(self, shape: tuple[int, int, int]):
        """Phase, then matchday, then group -- so reading a season by number reads it in the order it is played."""

        gruppen, teams, _ = shape
        gruppe_of = {team.team_id: team.gruppe for team in entered_for(gruppen, teams)}
        plan = draw(*shape)
        slot = {spieltag["_id"]: spieltag["position"] for spieltag in plan.spieltage}

        keys = [
            (
                PHASE_RANK[spiel["saison_phase"]],
                slot[spiel["spieltag_id"]],
                "" if spiel["team1"] is None else gruppe_of[spiel["team1"]["team_id"]],
            )
            for spiel in sorted(plan.spiele, key=lambda spiel: spiel["spiel_nr"])
        ]

        assert keys == sorted(keys)


class TestTheEmittedDocumentsReadBack:
    def test_each_document_holds_only_what_the_spielplan_decides(self):
        """No date, venue, referee, result or matchday span, each a later decision a placeholder would read as made."""

        # True of every shape, so asked of one holding group and knockout fixtures alike.
        plan = draw(2, 4, 2)
        phases = spieltag_phases(plan)

        for spieltag in plan.spieltage:
            # `type(...) is int`, since `bson.Int64` fails the declared `"int"` and passes `isinstance`.
            assert isinstance(spieltag["_id"], ObjectId) and type(spieltag["position"]) is int
            assert (spieltag["saison_id"], spieltag["start"], spieltag["end"]) == (SAISON_ID, None, None)

        for spiel in plan.spiele:
            assert spiel["saison_id"] == SAISON_ID
            assert [
                spiel[field] for field in ("date", "time", "spielort", "schiedsrichter", "ergebnis", "elfmeterschiessen", "sonderereignis")
            ] == [None] * 7
            assert isinstance(spiel["_id"], ObjectId) and type(spiel["spiel_nr"]) is int
            # By phase as well as by id: two fixtures swapping matchdays keep every matchday's count.
            assert phases.get(spiel["spieltag_id"]) == spiel["saison_phase"]
            for side in (spiel["team1"], spiel["team2"]):
                assert side is None or (isinstance(side["team_id"], ObjectId) and side["tore"] is None)
            if spiel["saison_phase"] == "gruppenphase":
                assert None not in (spiel["team1"], spiel["team2"]) and (spiel["team1_quelle"], spiel["team2_quelle"]) == (None, None)


class TestASpielIsEitherDrawnOrWired:
    @pytest.mark.parametrize("shape", SHAPES)
    def test_a_bracket_spiel_names_both_quellen_and_no_team(self, shape: tuple[int, int, int]):
        """Absence is modelled rather than impersonated: nobody has qualified yet, so neither side holds a club."""

        for spiel in draw(*shape).spiele:
            if spiel["saison_phase"] != "gruppenphase":
                assert spiel["team1"] is None and spiel["team2"] is None
                assert spiel["team1_quelle"] is not None and spiel["team2_quelle"] is not None

    @pytest.mark.parametrize("shape", SHAPES)
    def test_the_first_bracket_round_wires_the_reference_row(self, shape: tuple[int, int, int]):
        """The one round no earlier fixture can feed, so its sides name a group and a placing instead."""

        gruppen, teams, qualifiers = shape
        saison = rules(gruppen=gruppen, teams=teams, qualifiers=qualifiers)
        opening = knockout_phases_for(qualifier_count(saison))[0]
        wired = [
            (quelle["gruppe"], quelle["platz"])
            for spiel in draw(*shape).spiele
            if spiel["saison_phase"] == opening
            for quelle in (spiel["team1_quelle"], spiel["team2_quelle"])
        ]

        assert wired == list(BRACKET_SEEDING[(gruppen, qualifiers)])

    @pytest.mark.parametrize("shape", SHAPES)
    def test_a_later_bracket_round_names_the_two_spiele_feeding_it(self, shape: tuple[int, int, int]):
        """Left to right, winners only: the one `verlierer` pair is the match for third place, judged on its own below."""

        gruppen, teams, qualifiers = shape
        saison = rules(gruppen=gruppen, teams=teams, qualifiers=qualifiers)
        rounds = knockout_phases_for(qualifier_count(saison))
        plan = draw(*shape)
        by_phase: dict[FLSaisonPhase, list[int]] = {}
        for spiel in plan.spiele:
            if spiel["saison_phase"] != "gruppenphase":
                by_phase.setdefault(spiel["saison_phase"], []).append(spiel["spiel_nr"])

        for earlier, later in zip(rounds, rounds[1:], strict=False):
            feeding = by_phase[earlier]
            wired = [
                (spiel["team1_quelle"], spiel["team2_quelle"])
                for spiel in plan.spiele
                if spiel["saison_phase"] == later and spiel["team1_quelle"]["ausgang"] == "sieger"
            ]
            assert wired == [
                (
                    {"type": "spiel", "spiel_nr": feeding[slot], "ausgang": "sieger"},
                    {"type": "spiel", "spiel_nr": feeding[slot + 1], "ausgang": "sieger"},
                )
                for slot in range(0, len(feeding), 2)
            ]


class TestTheSemiFinalLosersPlayForThirdPlace:
    @pytest.mark.parametrize("shape", SHAPES)
    def test_the_finale_spieltag_opens_with_the_two_semi_finals_losers(self, shape: tuple[int, int, int]):
        """Before the final, so the matchday is played in the order its numbers read."""

        plan = draw(*shape)
        semi_finals = [spiel["spiel_nr"] for spiel in plan.spiele if spiel["saison_phase"] == "halbfinale"]
        finale = [
            (spiel["team1_quelle"], spiel["team2_quelle"])
            for spiel in sorted(plan.spiele, key=lambda spiel: spiel["spiel_nr"])
            if spiel["saison_phase"] == "finale"
        ]

        assert finale == [
            tuple({"type": "spiel", "spiel_nr": nr, "ausgang": "verlierer"} for nr in semi_finals),
            tuple({"type": "spiel", "spiel_nr": nr, "ausgang": "sieger"} for nr in semi_finals),
        ]


class TestTheSpielplanFollowsTheEntryOrderAlone:
    @pytest.mark.parametrize("shape", SHAPES)
    def test_the_entry_order_is_the_row_id_and_not_the_order_the_caller_passed(self, shape: tuple[int, int, int]):
        """A read handing the rows back in another order must not redraw the season."""

        gruppen, teams, qualifiers = shape
        entered = entered_for(gruppen, teams)

        assert signature(draw(gruppen, teams, qualifiers, entered=tuple(reversed(entered)))) == signature(draw(*shape))


RULES = FLSaisonRules.model_validate(rules_document(teams_per_gruppe=6))

FULL: Mapping[FLGruppenNames, int] = {"A": 6, "B": 6, "C": 6, "D": 6}


def refusal_for(
    *,
    saison_status: str = "future",
    spiele_drawn: int = 0,
    occupancy: Mapping[FLGruppenNames, int] = FULL,
    rules: FLSaisonRules = RULES,
) -> APIError | None:
    return find_spielplan_refusal(saison_status=saison_status, spiele_drawn=spiele_drawn, rules=rules, occupancy_by_gruppe=occupancy)


class TestAFinishedSaison:
    """`saison_past`: a finished season's table is the record of what happened, and a draw would reopen it."""

    def test_a_past_saison_refuses_the_spielplan(self):
        refusal = refusal_for(saison_status="past")

        assert refusal is not None
        assert refusal.error_code == Code.SAISON_PAST


class TestWhetherEveryOfferedGruppeHoldsItsSize:
    """`spielplan_gruppen_off_rules` for a group short of `teams_per_gruppe`, a group past it, and a club in a group not offered."""

    def test_a_short_gruppe_refuses_the_spielplan(self):
        refusal = refusal_for(occupancy={**FULL, "B": 4})

        assert refusal is not None
        assert refusal.error_code == Code.SPIELPLAN_GRUPPEN_OFF_RULES

    def test_a_gruppe_holding_more_than_the_rules_ask_refuses_the_spielplan(self):
        """The other direction: a group past `teams_per_gruppe` draws more fixtures than its matchdays account for."""

        refusal = refusal_for(occupancy={**FULL, "A": 7})

        assert refusal is not None
        assert refusal.error_code == Code.SPIELPLAN_GRUPPEN_OFF_RULES

    def test_a_gruppe_beyond_the_offered_ones_refuses_the_spielplan(self):
        """A club in a group the season does not run draws into no round robin at all."""

        two_gruppen = RULES.model_copy(update={"number_of_gruppen": 2})
        refusal = refusal_for(occupancy={"A": 6, "B": 6, "C": 1}, rules=two_gruppen)

        assert refusal is not None
        assert refusal.error_code == Code.SPIELPLAN_GRUPPEN_OFF_RULES


ADLER = "68f0a1b2c3d4e5f607600011"
BIEBER = "68f0a1b2c3d4e5f607600012"
SPIELORT = "68f0a1b2c3d4e5f607600001"
SCHIEDSRICHTER = "68f0a1b2c3d4e5f607600002"

# Off the enum rather than spelled: every phase but the one the draw seats its sides on is judged
# the same way, so whichever comes first stands for all of them.
BRACKET_PHASE: FLSaisonPhase = next(phase for phase in PHASE_ORDER if phase != DRAWN_HOLDING_ITS_SIDES)

# A group fixture exactly as the draw wrote it: both sides seated, no wiring, every field a record
# could land in empty.
UNTOUCHED_SPIEL: Mapping[str, Any] = {
    "saison_phase": DRAWN_HOLDING_ITS_SIDES,
    "ergebnis": None,
    "elfmeterschiessen": None,
    "sonderereignis": None,
    "team1": {"team_id": ADLER, "tore": None},
    "team2": {"team_id": BIEBER, "tore": None},
    "team1_quelle": None,
    "team2_quelle": None,
    # No block, as the draw writes neither: a referee's block naming nobody is a record of its own.
    "spielort": None,
    "schiedsrichter": None,
    "note": None,
}

# The other shape the same draw writes, and the one an admin seeds by hand: a knockout slot wired to
# a placing and holding nobody.
UNTOUCHED_BRACKET: Mapping[str, Any] = {
    **UNTOUCHED_SPIEL,
    "saison_phase": BRACKET_PHASE,
    "team1": None,
    "team2": None,
    "team1_quelle": {"type": "gruppe", "gruppe": "A", "platz": 1},
    "team2_quelle": {"type": "gruppe", "gruppe": "B", "platz": 2},
}


@dataclass(frozen=True)
class RecordedEdit:
    """One projected field, and what somebody entering something in that field looks like."""

    # Carried into the assertion, so a narrowed predicate names the fact it stopped seeing.
    why: str
    gruppe: Mapping[str, Any]
    # Declared for the fields the draw leaves inverted between the two shapes, and only those.
    ko: Mapping[str, Any] | None = None


# Keyed by the whole path, never its head, so a leaf added under `team1` owes an entry of its own rather than
# folding into one already here and passing unweighed.
RECORDED_EDITS: Mapping[str, RecordedEdit] = {
    # No record of its own -- it is the discriminator, so its edit is the flip under a pair of sides
    # nobody touched. Read the wrong one and every drawn season is misjudged in one direction.
    "saison_phase": RecordedEdit(
        why="the phase, which records nothing itself and decides which shape the sides are read against",
        gruppe={"saison_phase": BRACKET_PHASE},
        ko={"saison_phase": DRAWN_HOLDING_ITS_SIDES},
    ),
    "team1.team_id": RecordedEdit(
        why="the side a Spieltag release empties, and the bracket slot a resolution seeded",
        gruppe={"team1": None},
        ko={"team1": {"team_id": ADLER, "tore": None}},
    ),
    "team2.team_id": RecordedEdit(
        why="the same on the other side, which a loop over one slot would miss",
        gruppe={"team2": None},
        ko={"team2": {"team_id": BIEBER, "tore": None}},
    ),
    # Its side left seated and unwired, so nothing but the goal count can be what answers.
    "team1.tore": RecordedEdit(why="a goal count standing without a result", gruppe={"team1": {"team_id": ADLER, "tore": 0}}),
    "team2.tore": RecordedEdit(why="the same count on the other side", gruppe={"team2": {"team_id": BIEBER, "tore": 0}}),
    "team1_quelle": RecordedEdit(
        why="wiring `wiring_unsupported` refuses on a group fixture, and a bracket slot whose wiring an admin cleared",
        gruppe={"team1_quelle": {"type": "gruppe", "gruppe": "A", "platz": 1}},
        ko={"team1_quelle": None},
    ),
    "team2_quelle": RecordedEdit(
        why="the same on the other side",
        gruppe={"team2_quelle": {"type": "gruppe", "gruppe": "B", "platz": 2}},
        ko={"team2_quelle": None},
    ),
    "ergebnis": RecordedEdit(why="a result", gruppe={"ergebnis": "2:1"}),
    # The value awarding nothing on purpose: `has_taken_place` reads it as untouched, so reaching for
    # that narrower question instead of this window is the mistake this entry is here to fail.
    "sonderereignis": RecordedEdit(why="a cancellation, which awards nothing and is still a record", gruppe={"sonderereignis": "ausgefallen"}),
    "spielort.spielort_id": RecordedEdit(why="a booked venue", gruppe={"spielort": {"spielort_id": SPIELORT}}),
    "schiedsrichter.schiedsrichter_id": RecordedEdit(why="a booked referee", gruppe={"schiedsrichter": {"schiedsrichter_id": SCHIEDSRICHTER}}),
    "note": RecordedEdit(why="an admin's note, which only `PATCH /spiele/{spiel_id}` writes", gruppe={"note": "Platz gesperrt"}),
}


class TestWhatCountsAsRecordedAgainstASpiel:
    """`holds_a_recorded_fact`, which the undraw's refusal only counts: the window closes on a cancellation and a booking as on a result."""

    def test_every_projected_field_is_answered_by_an_edit_and_nothing_else_is(self):
        """A field added to `RECORDED_FACT_FIELDS` fails here by name, since one projected and never read changes no answer."""

        unanswered = sorted(set(RECORDED_FACT_FIELDS) - set(RECORDED_EDITS))
        stale = sorted(set(RECORDED_EDITS) - set(RECORDED_FACT_FIELDS))

        assert (unanswered, stale) == ([], [])

    def test_a_spiel_as_the_spielplan_wrote_it_leaves_the_window_open(self):
        """The premise of every case below: a shape already reading as recorded makes each of them pass whatever it edits."""

        assert (holds_a_recorded_fact(UNTOUCHED_SPIEL), holds_a_recorded_fact(UNTOUCHED_BRACKET)) == (False, False)

    @pytest.mark.parametrize(("projected", "edit"), RECORDED_EDITS.items(), ids=list(RECORDED_EDITS))
    def test_a_spiel_carrying_that_edit_closes_the_window(self, projected: str, edit: RecordedEdit):
        """Stop reading any one of these and an undraw deletes the work it records, the endpoint answering 204."""

        assert holds_a_recorded_fact({**UNTOUCHED_SPIEL, **edit.gruppe}) is True, f"{projected} left the group window open: {edit.why}"

        if edit.ko is not None:
            assert holds_a_recorded_fact({**UNTOUCHED_BRACKET, **edit.ko}) is True, f"{projected} left the bracket window open: {edit.why}"

    def test_a_booking_naming_nobody_closes_the_window(self):
        """A played match's booking keeps its fee once its referee was erased: read by its id, it would read as no record."""

        assert holds_a_recorded_fact({**UNTOUCHED_SPIEL, "schiedsrichter": {"schiedsrichter_id": None}}) is True


class TestASideMovedOffTheSpielplanClosesTheWindow:
    """What the map above cannot state: a pair moved together, and a move no stored field records."""

    def test_a_slot_whose_wiring_was_cleared_and_then_filled_is_recorded(self):
        """The manual pick `find_wiring_refusal` invites, the quelle cleared and the team named: the shape an admin reaches."""

        picked = {**UNTOUCHED_BRACKET, "team1_quelle": None, "team1": {"team_id": ADLER, "tore": None}}

        assert holds_a_recorded_fact(picked) is True
