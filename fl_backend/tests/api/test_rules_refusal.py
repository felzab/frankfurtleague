from typing import Any

import pytest

from app.api.saisons.schemas import FLSaisonRules
from app.api.saisons.services import find_rules_freeze_refusal, find_rules_refusal, find_shape_refusal, find_undraw_refusal
from app.core.codes import Code
from app.core.crud import refuse, refuse_faults
from app.core.exceptions import APIError
from app.shared.schemas.literals import FLGruppenNames
from tests.documents import elfmeterschiessen_points, rules_document, unentschieden_points


def rules(**overrides: Any) -> FLSaisonRules:
    return FLSaisonRules.model_validate(rules_document(**overrides))


def judge(
    *,
    status: str = "active",
    stored: FLSaisonRules | None = None,
    proposed: FLSaisonRules | None = None,
    occupancy: dict[FLGruppenNames, int] | None = None,
    largest_kader: int = 0,
    drawn: bool = False,
    started: bool = False,
) -> APIError | None:
    """The judgements in the order `patch_saison` asks them, raised as it raises them: the freeze, the shape, then the rules."""

    stored = rules() if stored is None else stored
    proposed = rules() if proposed is None else proposed
    try:
        refuse(find_rules_freeze_refusal(saison_status=status, started=started, stored=stored, proposed=proposed))
        refuse(find_shape_refusal(stored=stored, proposed=proposed, drawn=drawn))
        refuse_faults(find_rules_refusal(stored=stored, proposed=proposed, occupancy_by_gruppe=occupancy or {}, largest_kader=largest_kader))
    except APIError as refusal:
        return refusal

    return None


# Each frozen field, with the step that changes it.
FROZEN_CASES: tuple[tuple[str, dict[str, Any]], ...] = (
    ("points", {"points": unentschieden_points(draw=0)}),
    ("points' kind", {"points": elfmeterschiessen_points()}),
    ("forfeit_ergebnis", {"forfeit_ergebnis": {"sieger_tore": 2, "verlierer_tore": 0}}),
    ("qualifiers_per_gruppe", {"qualifiers_per_gruppe": 1}),
    ("tiebreak_order", {"tiebreak_order": "direkter_vergleich"}),
)


class TestTheBracketMustHaveAShape:
    @pytest.mark.parametrize(
        ("gruppen", "qualifiers"),
        [
            (4, 3),
            (3, 1),
            (2, 3),
            (4, 5),
            pytest.param(4, 8, id="past MAX_QUALIFIERS, which no phase set reaches"),
            pytest.param(2, 1, id="a final alone, with no semi-finals for the podium's four places"),
        ],
    )
    def test_refuses_a_field_that_cannot_be_paired_down(self, gruppen, qualifiers):
        """`teams_per_gruppe=8` keeps every case's qualifiers within its group, so no box's rule could be answering in its place."""

        refusal = judge(proposed=rules(number_of_gruppen=gruppen, qualifiers_per_gruppe=qualifiers, teams_per_gruppe=8))

        assert refusal is not None
        assert refusal.error_code == Code.RULES_BRACKET_IMPOSSIBLE

    def test_refuses_a_product_the_stored_rules_already_hold(self):
        """Refused outright, a resubmission of the stored rules included: no stored season holds one to tolerate."""

        refusal = judge(
            stored=rules(number_of_gruppen=4, qualifiers_per_gruppe=3, teams_per_gruppe=8),
            proposed=rules(number_of_gruppen=4, qualifiers_per_gruppe=3, teams_per_gruppe=8),
        )

        assert refusal is not None
        assert refusal.error_code == Code.RULES_BRACKET_IMPOSSIBLE


class TestAnUnentschiedenIsNeverWorthMoreThanASieg:
    """Every table the league serves is derived from these two numbers, so a season rewarding a draw above a win scores itself incoherently."""

    def test_refuses_an_excess_the_stored_rules_already_hold(self):
        """Refused outright, a resubmission of the stored rules included: no stored season holds one to tolerate."""

        excess = rules(points=unentschieden_points(win=1, draw=2))
        refusal = judge(stored=excess, proposed=excess)

        assert refusal is not None
        assert refusal.error_code == Code.RULES_POINTS_OUT_OF_ORDER


class TestAForfeitAwardNamesAWinner:
    """A level award scores the club that stayed away like the one that turned up and advances nobody, and a reversed one hands it the win."""

    @pytest.mark.parametrize(
        "awarded", [{"sieger_tore": 0, "verlierer_tore": 0}, {"sieger_tore": 0, "verlierer_tore": 3}], ids=["level", "reversed"]
    )
    def test_refuses_an_award_the_stored_rules_already_hold(self, awarded: dict[str, int]):
        """Refused outright, a resubmission of the stored rules included: no stored season holds one to tolerate."""

        refusal = judge(stored=rules(forfeit_ergebnis=awarded), proposed=rules(forfeit_ergebnis=awarded))

        assert refusal is not None
        assert refusal.error_code == Code.RULES_FORFEIT_SIEGER_NOT_AHEAD


class TestEachRefusalNamesItsBound:
    """A bound computed wrong words the field's line with a figure the next save is refused for again, and nothing else checks it."""

    @pytest.mark.parametrize(
        ("judged", "code", "field", "bounds"),
        [
            pytest.param(
                {
                    "stored": rules(number_of_gruppen=4, qualifiers_per_gruppe=2),
                    "proposed": rules(number_of_gruppen=2, qualifiers_per_gruppe=4),
                    "occupancy": {"A": 1, "C": 1},
                },
                Code.RULES_GRUPPEN_IN_USE,
                ("rules", "number_of_gruppen"),
                {"min": 3},
                id="the groups in use run to the last occupied one",
            ),
            pytest.param(
                {"stored": rules(teams_per_gruppe=6), "proposed": rules(teams_per_gruppe=4), "occupancy": {"A": 6, "B": 2}},
                Code.RULES_CAPACITY_BELOW_USE,
                ("rules", "teams_per_gruppe"),
                {"min": 6},
                id="the capacity holds the fullest group",
            ),
            pytest.param(
                {"proposed": rules(qualifiers_per_gruppe=5, teams_per_gruppe=4)},
                Code.RULES_QUALIFIERS_ABOVE_GRUPPE,
                ("rules", "qualifiers_per_gruppe"),
                {"max": 4},
                id="the qualifiers stay within a group",
            ),
            pytest.param(
                {"proposed": rules(points=unentschieden_points(win=3, draw=4))},
                Code.RULES_POINTS_OUT_OF_ORDER,
                ("rules", "points", "draw_points"),
                {"min": 0, "max": 3},
                id="a draw is worth at most a win",
            ),
            pytest.param(
                {"proposed": rules(points=unentschieden_points(win=3, draw=1, loss=2))},
                Code.RULES_POINTS_OUT_OF_ORDER,
                ("rules", "points", "loss_points"),
                {"min": 0, "max": 1},
                id="a loss is worth at most a draw",
            ),
            pytest.param(
                {"proposed": rules(points=elfmeterschiessen_points(win=3, elfmeterschiessen_win=4, elfmeterschiessen_loss=1))},
                Code.RULES_POINTS_OUT_OF_ORDER,
                ("rules", "points", "elfmeterschiessen_win_points"),
                {"min": 1, "max": 3},
                id="a shoot-out won is worth at most a win",
            ),
            pytest.param(
                {"proposed": rules(points=elfmeterschiessen_points(win=3, elfmeterschiessen_win=1, elfmeterschiessen_loss=2, loss=0))},
                Code.RULES_POINTS_OUT_OF_ORDER,
                ("rules", "points", "elfmeterschiessen_loss_points"),
                {"min": 0, "max": 1},
                id="a shoot-out lost is worth at most one won",
            ),
            pytest.param(
                {"proposed": rules(points=elfmeterschiessen_points(win=3, elfmeterschiessen_win=1, elfmeterschiessen_loss=1, loss=2))},
                Code.RULES_POINTS_OUT_OF_ORDER,
                ("rules", "points", "loss_points"),
                {"min": 0, "max": 1},
                id="a loss is worth at most a shoot-out lost",
            ),
            pytest.param(
                {"proposed": rules(points=elfmeterschiessen_points(win=3, elfmeterschiessen_win=4, elfmeterschiessen_loss=5))},
                Code.RULES_POINTS_OUT_OF_ORDER,
                ("rules", "points", "elfmeterschiessen_win_points"),
                {"min": 0, "max": 3},
                id="a worth under it out of order too reads as the floor",
            ),
            pytest.param(
                {"stored": rules(max_kader_size=18), "proposed": rules(max_kader_size=10), "largest_kader": 12},
                Code.RULES_KADER_BELOW_USE,
                ("rules", "max_kader_size"),
                {"min": 12},
                id="the squad cap holds the largest squad",
            ),
            pytest.param(
                {"proposed": rules(forfeit_ergebnis={"sieger_tore": 2, "verlierer_tore": 2})},
                Code.RULES_FORFEIT_SIEGER_NOT_AHEAD,
                ("rules", "forfeit_ergebnis", "sieger_tore"),
                {"min": 3},
                id="a forfeit's winner scores one more than its loser",
            ),
        ],
    )
    def test_the_rule_names_its_field_and_the_figure_it_holds_it_to(
        self, judged: dict[str, Any], code: Code, field: tuple[str, ...], bounds: dict[str, int]
    ):
        refusal = judge(**judged)

        assert refusal is not None
        assert (refusal.error_code, [(fault.path, dict(fault.bounds)) for fault in refusal.faults]) == (code, [(field, bounds)])


class TestEveryBoxAtFaultIsNamedOnce:
    """One answer names each box the rules refuse, but a bound read off a box another fault refuses, which the repair moves."""

    @pytest.mark.parametrize(
        ("judged", "named"),
        [
            pytest.param(
                {
                    "stored": rules(number_of_gruppen=4, teams_per_gruppe=6),
                    "proposed": rules(
                        number_of_gruppen=2,
                        teams_per_gruppe=6,
                        points=unentschieden_points(win=3, draw=4),
                        forfeit_ergebnis={"sieger_tore": 2, "verlierer_tore": 2},
                    ),
                    "occupancy": {"C": 1},
                },
                [("rules", "points", "draw_points"), ("rules", "forfeit_ergebnis", "sieger_tore"), ("rules", "number_of_gruppen")],
                id="independent boxes, each named",
            ),
            pytest.param(
                {"proposed": rules(points=elfmeterschiessen_points(win=1, elfmeterschiessen_win=3, elfmeterschiessen_loss=5, loss=7))},
                [("rules", "points", "elfmeterschiessen_win_points")],
                id="the worths under one out of order wait on it",
            ),
            pytest.param(
                {
                    "stored": rules(teams_per_gruppe=6, qualifiers_per_gruppe=2),
                    "proposed": rules(teams_per_gruppe=3, qualifiers_per_gruppe=4),
                    "occupancy": {"A": 5},
                },
                [("rules", "teams_per_gruppe")],
                id="the qualifiers wait on the teams per group their bound reads",
            ),
        ],
    )
    def test_the_answer_names_the_boxes(self, judged: dict[str, Any], named: list[tuple[str, ...]]):
        refusal = judge(**judged)

        assert refusal is not None
        assert [fault.path for fault in refusal.faults] == named


class TestAStartedSaisonFreezes:
    @pytest.mark.parametrize(("field", "changed"), FROZEN_CASES, ids=[field for field, _ in FROZEN_CASES])
    def test_refuses_a_change_to_any_frozen_field(self, field: str, changed: dict[str, Any]):
        """The league table is derived, so editing a running season's scoring rewrites the standings on the next read."""

        refusal = judge(status="active", started=True, stored=rules(), proposed=rules(**changed))

        assert refusal is not None
        assert refusal.error_code == Code.RULES_SAISON_STARTED

    def test_a_finished_saison_stays_frozen_whatever_its_dates(self):
        """`past` freezes too, so a finished season none of whose group fixtures carries a date is not reopened."""

        # One field, since the status is judged once ahead of the field comparison the case above walks.
        _, changed = FROZEN_CASES[0]
        refusal = judge(status="past", stored=rules(), proposed=rules(**changed))

        assert refusal is not None
        assert refusal.error_code == Code.RULES_SAISON_STARTED


class TestADrawnSaisonKeepsTheShapeItWasDrawnFrom:
    """The three numbers a season's fixture list is generated from."""

    @pytest.mark.parametrize(
        ("label", "changed"),
        [
            ("number_of_gruppen", {"number_of_gruppen": 2, "qualifiers_per_gruppe": 4}),
            ("teams_per_gruppe", {"teams_per_gruppe": 6}),
            ("qualifiers_per_gruppe", {"qualifiers_per_gruppe": 4}),
        ],
        ids=["number_of_gruppen", "teams_per_gruppe", "qualifiers_per_gruppe"],
    )
    def test_a_change_to_any_of_them_is_refused(self, label: str, changed: dict[str, Any]):
        """Each case leaves the bracket legal, so nothing but this rule can be answering."""

        refusal = judge(stored=rules(), proposed=rules(**changed), drawn=True)

        assert refusal is not None
        assert refusal.error_code == Code.RULES_SHAPE_AFTER_SPIELPLAN


# Every state of the window, and whether the undraw runs in it.
UNDRAW_WINDOW_CASES: tuple[tuple[str, int, bool], ...] = (
    ("future", 0, True),
    ("future", 2, False),
    ("active", 0, False),
    ("past", 0, False),
)

# In case order: a row added above without one here fails `parametrize` rather than mislabelling a case.
WINDOW_IDS: tuple[str, ...] = ("planned and untouched", "planned but carrying a record", "running", "finished")


class TestTheUndrawWindow:
    """`spielplan_undraw_outside_its_window`: a planned season with nothing recorded against it, and no other."""

    @pytest.mark.parametrize(("status", "recorded", "undraw_runs"), UNDRAW_WINDOW_CASES, ids=WINDOW_IDS)
    def test_the_undraw_runs_only_inside_the_window(self, status: str, recorded: int, undraw_runs: bool):
        assert (find_undraw_refusal(saison_status=status, recorded_spiele=recorded) is None) is undraw_runs


class TestAGruppeCannotQualifyMoreThanItHolds:
    """More qualifiers than teams asks each group for a placing no standing will ever hold; a browser warning alone lets the save through."""

    def test_refuses_an_excess_the_stored_rules_already_hold(self):
        """Refused outright, a resubmission of the stored rules included: no stored season holds one to tolerate."""

        refusal = judge(
            stored=rules(number_of_gruppen=2, qualifiers_per_gruppe=4, teams_per_gruppe=2),
            proposed=rules(number_of_gruppen=2, qualifiers_per_gruppe=4, teams_per_gruppe=2),
        )

        assert refusal is not None
        assert refusal.error_code == Code.RULES_QUALIFIERS_ABOVE_GRUPPE
