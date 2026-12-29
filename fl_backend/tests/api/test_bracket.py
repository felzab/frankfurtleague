from collections.abc import Callable, Mapping
from typing import Any, get_args

import pytest

from app.api.spiele.schemas import FLSpielListAdapter
from app.api.spiele.services import resolve_bracket
from app.api.teams.tabelle import DecidedTabelle
from app.shared.schemas.literals import FLGruppenNames, FLSonderereignis
from tests.payloads import PayloadFactory, SpielFactory, gruppenplatz, sieger

SPIEL_ID = "6890a1b2c3d4e5f60718{:04d}"
BRACKET_TEAM_ID = "6890a1b2c3d4e5f60719{:04d}"

SideFactory = Callable[..., dict[str, Any]]


Tabellen = Mapping[FLGruppenNames, DecidedTabelle]


def resolved(documents: list[dict[str, Any]], tabellen: Tabellen | None = None) -> dict[int, tuple[str | None, str | None]]:
    """Match-fed unless a case hands in a standing, each advanced side named by its club, since a resolution moves a team id alone."""

    resolution = resolve_bracket(FLSpielListAdapter.validate_python(documents), tabellen or {})
    names = {
        **{
            str(side["team_id"]): side["name"]
            for document in documents
            for side in (document["team1"], document["team2"])
            if side and "name" in side
        },
        **{str(team.id): team.name for tabelle in (tabellen or {}).values() for team in tabelle.by_platz.values()},
    }

    return {
        advancement.spiel_nr: (
            names[str(advancement.team1.team_id)] if advancement.team1 is not None else None,
            names[str(advancement.team2.team_id)] if advancement.team2 is not None else None,
        )
        for advancement in resolution.advancements
    }


def faults(documents: list[dict[str, Any]], tabellen: Tabellen | None = None) -> list[tuple[int, str]]:
    resolution = resolve_bracket(FLSpielListAdapter.validate_python(documents), tabellen or {})

    return [(fault.spiel_nr, fault.reason) for fault in resolution.bracket_faults]


@pytest.fixture
def side(spiel_team_field: PayloadFactory) -> SideFactory:
    """Seeds stay single-digit: `shorthand` is exactly two characters."""

    def make(seed: int, tore: int | None = None) -> dict[str, Any]:
        return spiel_team_field(
            team_id=BRACKET_TEAM_ID.format(seed), name=f"Team {seed}", shorthand=f"T{chr(65 + seed // 26)}{chr(65 + seed % 26)}", tore=tore
        )

    return make


def drawn_phase(nr: int) -> str:
    """The round a real draw gives this number, so a feeder numbered below its slot plays in a strictly earlier round."""

    if nr <= 28:
        return "viertelfinale"

    return "halbfinale" if nr <= 30 else "finale"


@pytest.fixture
def spiel_at(spiel: PayloadFactory) -> SpielFactory:
    def make(
        nr: int,
        *,
        team1: dict[str, Any] | None = None,
        team2: dict[str, Any] | None = None,
        quelle1: dict[str, Any] | None = None,
        quelle2: dict[str, Any] | None = None,
        ergebnis: str | None = None,
        # Declared, not left to `**overrides`: that would pass `saison_phase` twice. A case about the
        # phase rule itself passes one, and every other takes the round its number was drawn into.
        saison_phase: str | None = None,
        **overrides: Any,
    ) -> dict[str, Any]:
        return spiel(
            _id=SPIEL_ID.format(nr),
            spiel_nr=nr,
            saison_phase=saison_phase or drawn_phase(nr),
            team1=team1,
            team2=team2,
            team1_quelle=quelle1,
            team2_quelle=quelle2,
            ergebnis=ergebnis,
            **overrides,
        )

    return make


class TestResolveBracket:
    def test_advances_every_played_spiel_at_once(self, spiel_at: SpielFactory, side: SideFactory):
        spiele = [
            spiel_at(25, team1=side(1, 3), team2=side(2, 1), ergebnis="3:1"),
            spiel_at(26, team1=side(3), team2=side(4)),
            spiel_at(27, team1=side(5), team2=side(6)),
            spiel_at(28, team1=side(7, 0), team2=side(8, 2), ergebnis="0:2"),
            spiel_at(29, quelle1=sieger(25), quelle2=sieger(27)),
            spiel_at(30, quelle1=sieger(26), quelle2=sieger(28)),
            spiel_at(31, quelle1=sieger(29), quelle2=sieger(30)),
        ]

        assert resolved(spiele) == {29: ("Team 1", None), 30: (None, "Team 8")}

    def test_a_corrected_ergebnis_reaches_every_round_still_to_be_played(self, spiel_at: SpielFactory, side: SideFactory):
        """The final's club came out of a semi-final somebody else now plays, so the final empties too."""

        spiele = [
            spiel_at(25, team1=side(1, 1), team2=side(2, 3), ergebnis="1:3"),
            spiel_at(27, team1=side(5, 4), team2=side(6, 0), ergebnis="4:0"),
            spiel_at(29, team1=side(1), team2=side(5), quelle1=sieger(25), quelle2=sieger(27)),
            spiel_at(31, team1=side(1), quelle1=sieger(29)),
        ]

        assert resolved(spiele) == {29: ("Team 2", "Team 5"), 31: (None, None)}
        assert faults(spiele) == []

    def test_a_deleted_ergebnis_empties_the_slot_again(self, spiel_at: SpielFactory, side: SideFactory):
        spiele = [
            spiel_at(25, team1=side(1), team2=side(2)),
            spiel_at(29, team1=side(1), quelle1=sieger(25)),
        ]

        assert resolved(spiele) == {29: (None, None)}

    def test_a_second_pass_over_its_own_output_writes_nothing(self, spiel_at: SpielFactory, side: SideFactory):
        """Writes applied as the save applies them, then re-run: a resolver that appended rather than recomputed fails only here."""

        spiele = [
            spiel_at(25, team1=side(1, 3), team2=side(2, 1), ergebnis="3:1"),
            spiel_at(29, quelle1=sieger(25)),
            spiel_at(31, team1=side(2), quelle1=sieger(29)),
        ]
        by_nr = {document["spiel_nr"]: document for document in spiele}

        first = resolve_bracket(FLSpielListAdapter.validate_python(spiele), {}).advancements
        assert [advancement.spiel_nr for advancement in first] == [29, 31]

        for advancement in first:
            document = by_nr[advancement.spiel_nr]
            for slot, team in (("team1", advancement.team1), ("team2", advancement.team2)):
                document[slot] = None if team is None else team.model_dump(mode="json")

        assert resolved(list(by_nr.values())) == {}

    def test_a_resolved_spiel_keeps_its_own_ergebnis(self, spiel_at: SpielFactory, side: SideFactory):
        spiele = [
            spiel_at(25, team1=side(1, 3), team2=side(2, 1), ergebnis="3:1"),
            spiel_at(27, team1=side(5, 4), team2=side(6, 0), ergebnis="4:0"),
            spiel_at(29, team1=side(1, 2), team2=side(5, 0), quelle1=sieger(25), quelle2=sieger(27), ergebnis="2:0"),
            spiel_at(31, quelle1=sieger(29)),
        ]

        assert resolved(spiele) == {31: ("Team 1", None)}

    def test_a_drawn_knockout_with_no_elfmeterschiessen_advances_nobody(self, spiel_at: SpielFactory, side: SideFactory):
        spiele = [
            spiel_at(25, team1=side(1, 2), team2=side(2, 2), ergebnis="2:2"),
            spiel_at(29, quelle1=sieger(25)),
        ]

        assert resolved(spiele) == {}

    def test_an_elfmeterschiessen_decides_a_level_knockout(self, spiel_at: SpielFactory, side: SideFactory):
        spiele = [
            spiel_at(25, team1=side(1, 2), team2=side(2, 2), ergebnis="2:2", elfmeterschiessen={"team1": 4, "team2": 3}),
            spiel_at(29, quelle1=sieger(25)),
        ]

        assert resolved(spiele) == {29: ("Team 1", None)}

    def test_an_elfmeterschiessen_also_decides_the_loser(self, spiel_at: SpielFactory, side: SideFactory):
        """Not redundant with the winner case: reading the higher count alone would pass that one."""

        spiele = [
            spiel_at(25, team1=side(1, 2), team2=side(2, 2), ergebnis="2:2", elfmeterschiessen={"team1": 4, "team2": 3}),
            spiel_at(29, quelle1={"type": "spiel", "spiel_nr": 25, "ausgang": "verlierer"}),
        ]

        assert resolved(spiele) == {29: ("Team 2", None)}

    def test_an_elfmeterschiessen_is_ignored_where_the_tore_already_decided_it(self, spiel_at: SpielFactory, side: SideFactory):
        """A hand edit only: `patch_spiel` discards it and no validator holds a cross-field rule. Reading it advances the loser."""

        spiele = [
            spiel_at(25, team1=side(1, 3), team2=side(2, 1), ergebnis="3:1", elfmeterschiessen={"team1": 2, "team2": 4}),
            spiel_at(29, quelle1=sieger(25)),
        ]

        assert resolved(spiele) == {29: ("Team 1", None)}

    def test_an_elfmeterschiessen_without_an_ergebnis_advances_nobody(self, spiel_at: SpielFactory, side: SideFactory):
        spiele = [
            spiel_at(25, team1=side(1), team2=side(2), ergebnis=None, elfmeterschiessen={"team1": 4, "team2": 3}),
            spiel_at(29, quelle1=sieger(25)),
        ]

        assert resolved(spiele) == {}

    @pytest.mark.parametrize("sonderereignis", get_args(FLSonderereignis.__value__))
    def test_an_ergebnis_advances_its_winner_whatever_the_sonderereignis_says(
        self, spiel_at: SpielFactory, side: SideFactory, sonderereignis: str
    ):
        """A forfeit counts and the walk reads no event, so the bracket follows the `ergebnis` the table scores."""

        spiele = [
            spiel_at(25, team1=side(1, 3), team2=side(2, 0), ergebnis="3:0", sonderereignis=sonderereignis),
            spiel_at(29, quelle1=sieger(25)),
        ]

        assert resolved(spiele) == {29: ("Team 1", None)}

    def test_a_slot_with_no_quelle_is_never_touched(self, spiel_at: SpielFactory, side: SideFactory):
        """Clearing the source is the manual override, and the only one."""

        spiele = [
            spiel_at(25, team1=side(1, 2), team2=side(2, 2), ergebnis="2:2"),
            spiel_at(29, team1=side(1), quelle1=None),
        ]

        assert resolved(spiele) == {}

    def test_the_sibling_slot_of_an_unresolvable_one_still_resolves(self, spiel_at: SpielFactory, side: SideFactory):
        """The guard is per side, not per match, and the unusable side is cyclic rather than dangling."""

        spiele = [
            spiel_at(25, team1=side(1, 3), team2=side(2, 1), ergebnis="3:1"),
            spiel_at(29, quelle1=sieger(30), quelle2=sieger(25)),
            spiel_at(30, quelle1=sieger(29)),
        ]

        assert resolved(spiele) == {29: (None, "Team 1")}

    def test_a_refused_collisions_stored_state_still_feeds_downstream(self, spiel_at: SpielFactory, side: SideFactory):
        collision = {"quelle1": sieger(25), "quelle2": sieger(25)}
        spiele = [
            spiel_at(25, team1=side(1, 3), team2=side(2, 1), ergebnis="3:1"),
            spiel_at(29, team1=side(1, 1), team2=side(3, 0), ergebnis="1:0", saison_phase="halbfinale", **collision),
            # Holds the wrong club: the stored semi says Team 1 won.
            spiel_at(31, team1=side(9), quelle1=sieger(29), saison_phase="finale"),
        ]

        assert resolved(spiele) == {31: ("Team 1", None)}

    def test_a_dangling_quelle_moves_nothing_downstream_in_a_saison_at_rest(self, spiel_at: SpielFactory, side: SideFactory):
        """A slot the walk does not follow keeps what it holds, and what comes after it is fed from that."""

        spiele = [
            spiel_at(25, team1=side(1, 3), team2=side(2, 1), ergebnis="3:1"),
            spiel_at(29, team1=side(1, 1), team2=side(3, 0), quelle1=sieger(25), quelle2=sieger(99), ergebnis="1:0", saison_phase="halbfinale"),
            spiel_at(31, team1=side(1), quelle1=sieger(29), saison_phase="finale"),
        ]

        assert resolved(spiele) == {}


class TestAPlayedSpielKeepsItsTeams:
    """What a later result is worth once the match before it changes is the league's to decide, so no resolution takes one."""

    @pytest.mark.parametrize(
        "played",
        [
            pytest.param({"tore": (2, 0), "ergebnis": "2:0"}, id="goals"),
            pytest.param({"tore": (2, 2), "ergebnis": "2:2", "elfmeterschiessen": {"team1": 4, "team2": 3}}, id="a shoot-out"),
            pytest.param({"tore": (0, 3), "ergebnis": "0:3", "sonderereignis": "nichtantreten_team1"}, id="a no-show"),
            pytest.param({"tore": (0, 3), "ergebnis": "0:3", "sonderereignis": "abgebrochen"}, id="an abandonment awarded"),
        ],
    )
    def test_the_spiel_and_the_rounds_after_it_stand_and_it_is_reported(
        self, spiel_at: SpielFactory, side: SideFactory, played: dict[str, Any]
    ):
        tore1, tore2 = played["tore"]
        stored = {key: value for key, value in played.items() if key != "tore"}
        spiele = [
            spiel_at(25, team1=side(1, 1), team2=side(2, 3), ergebnis="1:3"),
            spiel_at(29, team1=side(1, tore1), team2=side(3, tore2), quelle1=sieger(25), **stored),
            spiel_at(31, team1=side(1 if tore1 >= tore2 else 3), quelle1=sieger(29)),
        ]

        assert resolved(spiele) == {}
        assert faults(spiele) == [(29, "result_stands")]

    def test_one_whose_feeder_lost_its_ergebnis_stands_too(self, spiel_at: SpielFactory, side: SideFactory):
        spiele = [
            spiel_at(25, team1=side(1), team2=side(2)),
            spiel_at(29, team1=side(1, 2), team2=side(3, 0), ergebnis="2:0", quelle1=sieger(25)),
        ]

        assert resolved(spiele) == {}
        assert faults(spiele) == [(29, "result_stands")]

    def test_a_called_off_spiel_holds_no_ergebnis_and_takes_the_team(self, spiel_at: SpielFactory, side: SideFactory):
        spiele = [
            spiel_at(25, team1=side(1, 1), team2=side(2, 3), ergebnis="1:3"),
            spiel_at(29, team1=side(1), team2=side(3), quelle1=sieger(25), sonderereignis="ausgefallen"),
        ]

        assert resolved(spiele) == {29: ("Team 2", "Team 3")}


class TestReportingAFault:
    """Containment and reporting are separate properties, so every case pairs its fault with `resolved(...) == {}`."""

    def test_a_quelle_naming_no_spiel_is_reported(self, spiel_at: SpielFactory, side: SideFactory):
        """Followed, the number would raise a `KeyError` inside the transaction of every result save."""

        spiele = [
            spiel_at(25, team1=side(1, 3), team2=side(2, 1), ergebnis="3:1"),
            spiel_at(29, team1=side(1), quelle1=sieger(99)),
        ]

        assert faults(spiele) == [(29, "wiring")]
        assert resolved(spiele) == {}

    def test_two_quellen_resolving_to_one_team_are_reported(self, spiel_at: SpielFactory, side: SideFactory):
        spiele = [
            spiel_at(25, team1=side(1, 3), team2=side(2, 1), ergebnis="3:1"),
            spiel_at(29, quelle1=sieger(25), quelle2=sieger(25)),
        ]

        assert faults(spiele) == [(29, "same_team")]
        assert resolved(spiele) == {}

    def test_a_manual_side_colliding_with_a_maintained_one_is_reported(self, spiel_at: SpielFactory, side: SideFactory):
        """The one fault the write path cannot refuse: `find_wiring_refusal` guards only a side a source maintains."""

        spiele = [
            spiel_at(25, team1=side(1, 3), team2=side(2, 1), ergebnis="3:1"),
            spiel_at(29, team1=side(1), quelle1=None, quelle2=sieger(25)),
        ]

        assert faults(spiele) == [(29, "same_team")]
        assert resolved(spiele) == {}

    def test_a_collision_already_stored_is_reported_on_a_pass_that_moves_nothing(self, spiel_at: SpielFactory, side: SideFactory):
        """The report must not key on the containment guard: a fixture already at rest would hide its fault forever."""

        spiele = [
            spiel_at(25, team1=side(1, 3), team2=side(2, 1), ergebnis="3:1"),
            spiel_at(29, team1=side(1), team2=side(1), quelle2=sieger(25)),
        ]

        assert faults(spiele) == [(29, "same_team")]
        assert resolved(spiele) == {}

    @pytest.mark.parametrize("quelle", ["spiel", "gruppe"])
    def test_a_quelle_feeding_two_spiele_is_reported_on_both(self, spiel_at: SpielFactory, side: SideFactory, quelle: str):
        """Followed into both, it would field one club twice, and on one Spieltag refuse every result save of the season."""

        # Undecided, so following the placing would empty both slots the stored clubs hold.
        tabellen: Tabellen = {"A": DecidedTabelle(eligible=2, is_complete=False, by_platz={})}
        if quelle == "spiel":
            spiele = [
                spiel_at(25, team1=side(1, 3), team2=side(2, 1), ergebnis="3:1"),
                spiel_at(29, team1=side(5), quelle1=sieger(25)),
                spiel_at(30, team1=side(6), quelle1=sieger(25)),
            ]
            expected = [(29, "wiring"), (30, "wiring")]
        else:
            spiele = [
                spiel_at(25, team1=side(1), quelle1=gruppenplatz("A", 1)),
                spiel_at(26, team1=side(2), quelle1=gruppenplatz("A", 1)),
            ]
            expected = [(25, "wiring"), (26, "wiring")]

        assert faults(spiele, tabellen) == expected
        assert resolved(spiele, tabellen) == {}

    def test_a_reference_on_a_gruppe_spiel_is_reported(self, spiel_at: SpielFactory, side: SideFactory):
        """Following it would rewrite the sides of a match the schedule drew and void its result."""

        spiele = [
            spiel_at(1, team1=side(1, 1), team2=side(2, 0), ergebnis="1:0", quelle1=sieger(25), saison_phase="gruppenphase"),
            spiel_at(25, team1=side(3, 2), team2=side(4, 1), ergebnis="2:1"),
        ]

        assert faults(spiele) == [(1, "wiring")]
        assert resolved(spiele) == {}

    def test_a_quelle_in_the_gruppenphase_is_reported(self, spiel_at: SpielFactory, side: SideFactory):
        """A decided group match names a winner, so this seeds a bracket slot from the table's own answer."""

        spiele = [
            spiel_at(1, team1=side(1, 2), team2=side(2, 0), ergebnis="2:0", saison_phase="gruppenphase"),
            spiel_at(29, team1=side(3), quelle1=sieger(1)),
        ]

        assert faults(spiele) == [(29, "wiring")]
        assert resolved(spiele) == {}

    @pytest.mark.parametrize("feeder_nr", [30, 31], ids=["same-round", "later-round"])
    def test_a_quelle_not_played_first_is_reported(self, spiel_at: SpielFactory, side: SideFactory, feeder_nr: int):
        """Both arms of the round comparison, which also ends a stored cycle and a fixture naming itself."""

        spiele = [
            spiel_at(29, team1=side(1), quelle1=sieger(feeder_nr)),
            spiel_at(feeder_nr, team1=side(2, 3), team2=side(3, 1), ergebnis="3:1"),
        ]

        assert faults(spiele) == [(29, "wiring")]
        assert resolved(spiele) == {}

    def test_a_platz_seeding_a_later_round_is_reported(self, spiel_at: SpielFactory, side: SideFactory):
        """The season holds an earlier round, so this Finale slot is one a match feeds rather than a table."""

        spiele = [
            spiel_at(25, team1=side(1), team2=side(2)),
            spiel_at(31, team1=side(3), quelle1=gruppenplatz("A", 1)),
        ]
        tabellen: Tabellen = {"A": DecidedTabelle(eligible=2, is_complete=False, by_platz={})}

        assert faults(spiele, tabellen) == [(31, "wiring")]
        assert resolved(spiele, tabellen) == {}

    def test_a_gruppe_handed_no_tabelle_is_reported(self, spiel_at: SpielFactory, side: SideFactory):
        """A group the season does not run is a wiring fault, never a table too short, since its repair is the reference."""

        spiele = [spiel_at(25, team1=side(1), quelle1=gruppenplatz("C", 1))]

        assert faults(spiele) == [(25, "wiring")]
        assert resolved(spiele) == {}
