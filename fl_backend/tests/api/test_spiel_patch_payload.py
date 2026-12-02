import pytest
from pydantic import ValidationError

from app.api.spiele.schemas import FLPatchSpielDataPayload
from tests.payloads import spiel_patch_body


class TestPatchPayload:
    """The admin write path. Its empty-string coercion is what lets the form clear a field."""

    def _payload(self, spiel_factory, **overrides):
        return spiel_patch_body(spiel_factory(), **overrides)

    def test_requires_the_shootout_field(self, spiel):
        """An omitted key is written as an overwrite, so this would retract a recorded shoot-out on the next kick-off edit."""
        incomplete = self._payload(spiel)
        del incomplete["elfmeterschiessen"]

        with pytest.raises(ValidationError) as excinfo:
            FLPatchSpielDataPayload.model_validate(incomplete)

        assert excinfo.value.errors()[0]["loc"][-1] == "elfmeterschiessen"

    @pytest.mark.parametrize("field", ["team1_quelle", "team2_quelle"])
    def test_requires_the_source_fields(self, spiel, field):
        """The handler writes back wholesale with `$set`, so an omitted source erases a bracket's wiring on the next edit."""
        incomplete = self._payload(spiel)
        del incomplete[field]

        with pytest.raises(ValidationError) as excinfo:
            FLPatchSpielDataPayload.model_validate(incomplete)

        assert excinfo.value.errors()[0]["loc"][-1] == field
