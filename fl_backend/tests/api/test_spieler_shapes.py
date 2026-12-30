import pytest
from bson import ObjectId
from pydantic import ValidationError

from app.api.spieler.schemas import FLPatchSpielerSaisonPayload, FLSpielerRecord
from tests.documents import spieler_document


class TestSpieler:
    def test_the_record_refuses_a_person_stored_without_an_address(self):
        """No write stores such a person, so the read-back alone shows a hand edit blanking one, out of every erasure's reach."""

        with pytest.raises(ValidationError):
            FLSpielerRecord.model_validate(spieler_document(ObjectId(), first_name="Max", last_name="Mustermann", email=None))

    @pytest.mark.parametrize("absent", [True, False], ids=["absent", "null"])
    def test_the_person_patch_requires_a_birthdate(self, absent: bool):
        """No default and no null, so neither a form that forgot the field nor a cleared picker clears a stored date."""

        names = {"first_name": "Max", "last_name": "Mustermann", "nummer": None, "position": None, "stufe": None, "rolle": None, "version": 0}

        with pytest.raises(ValidationError):
            FLPatchSpielerSaisonPayload.model_validate(names if absent else {**names, "birth_date": None})
