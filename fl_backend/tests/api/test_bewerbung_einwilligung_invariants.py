from collections.abc import Mapping
from typing import Any

from app.api.bewerbungen.services import paired_seat
from app.shared.schemas.literals import KONTAKT_SEATS
from app.shared.tokens import hash_token
from tests.documents import kontaktperson_document, minted_confirmations

TODAY = "2026-04-01"


# Fixed rather than minted, so a case names the same hash every run; the raw values are never
# needed here, only what the database would hold.
HASHES: Mapping[str, str] = {seat: hash_token(f"raw-{seat}") for seat in KONTAKT_SEATS}
CONFIRMATIONS: Mapping[str, Any] = minted_confirmations(hashes=HASHES, today=TODAY)


def kontakte(**overrides: Any) -> dict[str, Any]:
    return {
        "trainer": kontaktperson_document("Quillhilde"),
        "ansprechperson": kontaktperson_document("Ansgar"),
        "stellvertretung": kontaktperson_document("Stellan"),
        "trainer_is_also": None,
        **overrides,
    }


class TestThePairedSeat:
    """The double-seated Trainer: one click answers for the person, whichever of their two links they opened."""

    def test_a_trainer_who_is_the_stellvertretung_is_paired_both_ways(self):
        block = kontakte(trainer_is_also="stellvertretung")

        assert paired_seat(kontakte=block, confirmations=CONFIRMATIONS, seat="trainer") == "stellvertretung"
        assert paired_seat(kontakte=block, confirmations=CONFIRMATIONS, seat="stellvertretung") == "trainer"
