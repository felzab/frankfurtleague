import pytest
from pydantic import ValidationError

from app.api.spiele.schemas import FLSpiel


@pytest.mark.parametrize("ergebnis", ["3:", ":1", "1:2:3", " 3:1"])
def test_rejects_a_malformed_ergebnis(spiel, ergebnis):
    """A score is the two sides' goals and nothing else, as a save composes it from the two `tore`."""
    with pytest.raises(ValidationError):
        FLSpiel.model_validate(spiel(ergebnis=ergebnis))


class TestElfmeterschiessen:
    """A scoreline of its own, never a third number in `ergebnis`, which holds the two sides' goals alone."""

    def test_rejects_a_level_elfmeterschiessen(self, spiel, assert_rejects):
        """The one value the field could hold and still name nobody."""
        assert_rejects(FLSpiel, spiel(ergebnis="2:2", elfmeterschiessen={"team1": 3, "team2": 3}), "elfmeterschiessen")
