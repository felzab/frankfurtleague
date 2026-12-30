"""The deletion of pupils, decided from the rows handed in."""

from typing import Any

import pytest

from app.api.identity.services import erasure_due, open_addresses
from app.shared.retention import oldest_kept_saison_id

ADDRESS = "thessaly.okonkwo@beispielschule.example.org"


def due_for_erasure(kader: list[str], *, today: str = "2026-04-01", pending: frozenset[str] = frozenset(), email: Any = ADDRESS) -> bool:
    return erasure_due(email=email, kader_saison_ids=kader, pending_addresses=pending, oldest_kept=oldest_kept_saison_id(today))


class TestTheDueJudgement:
    @pytest.mark.parametrize(
        ("kader", "today", "due"),
        [
            pytest.param(["2023", "2024"], "2025-12-31", False, id="the last day of the year after"),
            pytest.param(["2023", "2024"], "2026-01-01", True, id="the day after it"),
            pytest.param(["2024", "2025"], "2026-12-31", False, id="a later row beside an old one"),
            pytest.param([], "2026-01-01", True, id="no squad row at all"),
        ],
    )
    def test_a_pupil_is_kept_through_the_year_after_their_last_kader(self, kader: list[str], today: str, due: bool):
        assert due_for_erasure(kader, today=today) is due

    def test_a_pending_registrierung_keeps_its_pupil(self):
        pending = open_addresses([{"status": "submitted", "email": ADDRESS}])

        assert pending == {ADDRESS}
        assert not due_for_erasure([], pending=pending)

    def test_a_declined_registrierung_keeps_nobody(self):
        assert open_addresses([{"status": "declined", "email": ADDRESS}]) == frozenset()

    def test_a_pupil_holding_no_address_is_never_due(self):
        """The erasure goes by address, and nothing else may erase by a name."""

        assert not due_for_erasure([], email=None)
