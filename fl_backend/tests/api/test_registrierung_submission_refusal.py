from typing import Any

import pytest
from pydantic import ValidationError

from app.api.registrierungen.schemas import FLPostRegistrierungPayload


def payload(**overrides: Any) -> dict[str, Any]:
    """A whole registration, valid, that each case moves one field of."""

    return {
        "token": "hwGqQ4kP6yJr3VnZbT8sXeM2dLuF9aCwR1oY5iN7pKg",
        "first_name": "Thessaly",
        "last_name": "Okonkwo-Brandt",
        "email": "thessaly@beispielschule.example.org",
        "position": None,
        "nummer": None,
        "stufe": None,
        "spielordnung_accepted": True,
        **overrides,
    }


class TestTheSpielordnungIsAccepted:
    """The agreement makes the acceptance a condition of registering, and a client can post without the form."""

    def test_a_registration_accepting_it_is_taken(self):
        assert FLPostRegistrierungPayload.model_validate(payload()).spielordnung_accepted is True

    def test_a_registration_refusing_it_is_refused(self):
        with pytest.raises(ValidationError) as failure:
            FLPostRegistrierungPayload.model_validate(payload(spielordnung_accepted=False))

        assert [error["loc"] for error in failure.value.errors()] == [("spielordnung_accepted",)]

    def test_a_registration_leaving_it_out_is_refused(self):
        body = payload()
        del body["spielordnung_accepted"]

        with pytest.raises(ValidationError) as failure:
            FLPostRegistrierungPayload.model_validate(body)

        assert [error["loc"] for error in failure.value.errors()] == [("spielordnung_accepted",)]
