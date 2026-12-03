from collections.abc import Iterator, Mapping
from typing import Any

import pytest
from pydantic import ValidationError

from app.api.bewerbungen.schemas import FLDeclineBewerbungPayload
from app.api.bewerbungen.services import (
    compose_kontakt_seat_update,
    find_seat_contact_refusal,
    parse_new_team,
)
from app.core.codes import Code
from tests.documents import kontaktperson_document


class ZorbanaxBoom(RuntimeError):
    """Not a `ValidationError`, so it is not the school's fault and may not be answered as one."""


class ExplodingSchule(Mapping[str, Any]):
    """A block whose every read raises, provoking a non-validation failure inside the guard.

    Pydantic reads a mapping to validate it, so what the `except` catches decides whether a fault in
    this code reads to an administrator as the school's fault.
    """

    def __getitem__(self, key: str) -> Any:
        raise ZorbanaxBoom("the block blew up")

    def __iter__(self) -> Iterator[str]:
        raise ZorbanaxBoom("the block blew up")

    def __len__(self) -> int:
        raise ZorbanaxBoom("the block blew up")


class TestOnlyTheSchoolsOwnFaultIsRefused:
    """A widened `except` files every bug on this path under `bewerbung_schule_unusable`."""

    def test_a_failure_that_is_no_validation_error_is_left_to_the_500(self):
        """The repair that refusal offers -- decline it and type the club in by hand -- is then the wrong one."""

        with pytest.raises(ZorbanaxBoom):
            parse_new_team(composed_team=ExplodingSchule())


class TestADeclinesReason:
    """The reason is stored and mailed verbatim, so a NUL or a page break an administrator pasted reaches every person it goes to."""

    @pytest.mark.parametrize("reason", ["Kein\x00Platz", "Kein\x0cPlatz", "Kein\u2028Platz"])
    def test_a_character_no_paragraph_holds_is_refused(self, reason: str):
        with pytest.raises(ValidationError):
            FLDeclineBewerbungPayload(reason=reason, version=0)

    @pytest.mark.parametrize("reason", [pytest.param("   ", id="spaces"), pytest.param("\t\n ", id="tab and newline")])
    def test_a_reason_of_whitespace_alone_is_refused(self, reason: str):
        """Drop the strip and this is accepted: `min_length` counts characters.

        A decline is irreversible, so a reason of spaces stands on the application for good and
        reaches the three people as a rejection giving none.
        """

        with pytest.raises(ValidationError):
            FLDeclineBewerbungPayload(reason=reason, version=0)


class TestWhatASeatWriteMoves:
    """Per seat: a write restarting the application's other seats keeps their details past their own 14 days."""

    def test_only_the_written_seat_restarts(self):
        person = {"first_name": "Berta", "last_name": "Beispiel", "email": "berta@example.net", "phone": "069 90009123"}

        written = compose_kontakt_seat_update(seats=("trainer",), person=person, today="2026-04-01")["$set"]

        assert written["confirmations.trainer"]["deadline"] == "2026-04-15"
        assert not any("ansprechperson" in path or "stellvertretung" in path for path in written)


class TestCorrectingOneContactAddress:
    def test_another_spelling_of_the_address_another_person_is_reached_at_is_refused(self):
        """On the sign-in fold, as the submission compares it: otherwise two people end on one mailbox the erasure cannot tell apart."""

        seats = {
            "trainer": kontaktperson_document("Quillhilde"),
            "ansprechperson": kontaktperson_document("Ansgar"),
            "stellvertretung": kontaktperson_document("Stellan"),
            "trainer_is_also": None,
        }

        refusal = find_seat_contact_refusal(kontakte=seats, seats=("ansprechperson",), email="STELLAN@example.com", phone="069 90009765")

        # Naming the field, or the dialog has no box to say it on.
        assert [(fault.code, fault.path) for fault in refusal] == [(Code.KONTAKT_EMAIL_TAKEN, ("email",))]

    def test_another_spelling_of_the_number_another_person_is_reached_at_is_refused(self):
        """Stored, it reaches the season row at acceptance, where every later write on either person is refused `kontakt_phone_taken`."""

        seats = {
            "trainer": kontaktperson_document("Quillhilde", phone="069 90009010"),
            "ansprechperson": kontaktperson_document("Ansgar", phone="069 90009020"),
            "stellvertretung": kontaktperson_document("Stellan", phone="069 90009030"),
            "trainer_is_also": None,
        }

        refusal = find_seat_contact_refusal(kontakte=seats, seats=("ansprechperson",), email="ansgar@example.com", phone="+49 (0)69 90009030")

        assert [(fault.code, fault.path) for fault in refusal] == [(Code.KONTAKT_PHONE_TAKEN, ("phone",))]

    def test_an_address_and_a_number_two_other_people_hold_are_both_refused_at_once(self):
        """Asked one after the other, the number's fault waits for a press the address's already asked for."""

        seats = {
            "trainer": kontaktperson_document("Quillhilde", phone="069 90009010"),
            "ansprechperson": kontaktperson_document("Ansgar", phone="069 90009020"),
            "stellvertretung": kontaktperson_document("Stellan", phone="069 90009030"),
            "trainer_is_also": None,
        }

        refusal = find_seat_contact_refusal(kontakte=seats, seats=("ansprechperson",), email="quillhilde@example.com", phone="069 90009030")

        assert [(fault.code, fault.path) for fault in refusal] == [
            (Code.KONTAKT_EMAIL_TAKEN, ("email",)),
            (Code.KONTAKT_PHONE_TAKEN, ("phone",)),
        ]
