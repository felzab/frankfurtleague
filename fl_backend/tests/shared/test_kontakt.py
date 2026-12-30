from typing import Annotated

import pytest
from pydantic import StringConstraints, TypeAdapter, ValidationError

from app.readback import RECORD_MODELS
from app.shared.schemas.custom import PERSON_NAME_INPUT_PATTERN
from app.shared.schemas.kontakt import CustomKontaktName, CustomStoredAddress, FLKontakt, FLKontaktPayload
from app.shared.schemas.literals import KONTAKT_SEATS
from tests.whole_database import address_paths


@pytest.mark.parametrize("phone", ["069 abc 123", "+", "12", "0" * 21])
def test_rejects_a_malformed_phone_number(kontakt, phone):
    with pytest.raises(ValidationError):
        FLKontaktPayload.model_validate(kontakt(phone=phone))


@pytest.mark.parametrize("phone", ["+49\t69\t90009123", "069 9000\x0b9123"])
def test_rejects_a_phone_number_carrying_a_control_character(kontakt, phone):
    """A whitespace class inside `^...$` lets a control character through between the digits, stored and rendered as text."""
    with pytest.raises(ValidationError):
        FLKontaktPayload.model_validate(kontakt(phone=phone))


def test_accepts_an_international_phone_number_with_spaces(kontakt):
    assert FLKontaktPayload.model_validate(kontakt(phone="+49 69 90009123")).phone == "+49 69 90009123"


def test_coerces_an_empty_telephone_to_none(kontakt):
    """An untouched telephone box must not fail validation: empty means not provided, never malformed."""
    assert FLKontaktPayload.model_validate(kontakt(phone="")).phone is None


def test_accepts_a_phone_number_written_with_a_slash(kontakt):
    assert FLKontaktPayload.model_validate(kontakt(phone="069/90009123")).phone == "069/90009123"


@pytest.mark.parametrize(
    ("typed", "stored"),
    [
        pytest.param("O\u2019Neill", "O'Neill", id="a phone's apostrophe"),
        pytest.param("St. Clair", "St. Clair", id="a full stop"),
        pytest.param("M\u00fcller\u2011L\u00fcdenscheidt", "M\u00fcller-L\u00fcdenscheidt", id="a copied hyphen"),
        pytest.param("Anna\u00a0Lena ", "Anna Lena", id="a copied space"),
        pytest.param("Ju\u0308rgen", "J\u00fcrgen", id="an umlaut in two characters"),
    ],
)
def test_a_name_typed_on_another_keyboard_is_stored_plain(typed: str, stored: str):
    """Refused, a pupil reads their own name marked wrong; the page judges by the published pattern, so it admits the same."""

    assert TypeAdapter(CustomKontaktName).validate_python(typed) == stored
    assert TypeAdapter(Annotated[str, StringConstraints(pattern=PERSON_NAME_INPUT_PATTERN)]).validate_python(typed) == typed


@pytest.mark.parametrize("typed", ["4711", "Max <b>", "-", "", "Max_Weber"])
def test_a_name_holding_anything_else_is_refused(typed: str):
    with pytest.raises(ValidationError):
        TypeAdapter(CustomKontaktName).validate_python(typed)


class TestTheAddressIsRequired:
    """A referee's address is how they learn an administrator entered them, so no payload stores a referee without one."""

    @pytest.mark.parametrize("email", [None, ""], ids=["null", "an emptied box"])
    def test_a_payload_without_an_address_is_refused(self, kontakt, email):
        """The control first: a body refused for something besides the address would pass the refusal alone."""
        assert isinstance(FLKontaktPayload.model_validate(kontakt()), FLKontaktPayload)

        with pytest.raises(ValidationError):
            FLKontaktPayload.model_validate(kontakt(email=email))


class TestTheReadShapeJudgesNeitherMember:
    """Each value here is one the payload above refuses and a stored row can hold, which is the pair's whole point."""

    def test_a_stored_number_the_rule_would_refuse_is_served(self, kontakt):
        """Trailing punctuation, which a row edited by hand can hold."""
        phone = "(069) 90009123."

        assert FLKontakt.model_validate(kontakt(phone=phone)).phone == phone

    def test_a_stored_address_the_payload_would_refuse_is_served(self, kontakt):
        """`email-validator`'s tables move without us, so an address it accepted once can stop passing."""
        address = "anna@schule"

        assert FLKontakt.model_validate(kontakt(email=address)).email == address


class TestAStoredAddress:
    """Every lookup of a person by address is an equality on the fold, so a row stored otherwise escapes an erasure."""

    def test_every_field_storing_one_is_declared_with_its_type(self):
        """Written out, so a field turned back to a plain string is missed here before an erasure misses its person."""

        assert {f"{collection} {path}" for collection, model in RECORD_MODELS.items() for path in address_paths(model)} == {
            "address_changes address",
            "address_changes email",
            "ban_list address",
            "grants address",
            "outbox to",
            "pictures reports.email",
            "registrierungen email",
            "schiedsrichter kontakt.email",
            "spieler email",
            *(f"{collection} kontakte.{seat}.email" for collection in ("saison_teams", "bewerbungen") for seat in KONTAKT_SEATS),
        }

    @pytest.mark.parametrize("unfolded", ["Tom@beispielschule.example.org", " tom@beispielschule.example.org"])
    def test_the_type_refuses_one_its_fold_would_change(self, unfolded: str):
        adapter = TypeAdapter(CustomStoredAddress)

        assert adapter.validate_python("tom@beispielschule.example.org") == "tom@beispielschule.example.org"
        with pytest.raises(ValidationError):
            adapter.validate_python(unfolded)
