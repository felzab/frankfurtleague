from typing import Final

import pytest
from pydantic import TypeAdapter, ValidationError

from app.api.identity.schemas import FLErasureAddressPayload
from app.shared.schemas.kontakt import CustomEmail

# The league's address type, as every address payload under `app/` declares it.
ADDRESS: Final = TypeAdapter(CustomEmail)


def test_the_refusal_quotes_nothing_of_the_address():
    """A refusal re-raised with the address in its message fails here, which `payload_refused` would log: the library refuses this input."""

    local_part = "zorbanax"
    with pytest.raises(ValidationError) as raised:
        ADDRESS.validate_python(f"{local_part}..x@schule.example.org")

    assert local_part not in raised.value.errors()[0]["msg"]


# One address the league's rule refuses and one the installed `EmailStr` does: the field runs neither, and the erasure's
# own payload inherits it.
@pytest.mark.parametrize(
    "email",
    [
        pytest.param("jürgen@schule.example.org", id="an address the league's rule refuses"),
        pytest.param("anna..mueller@schule.example.org", id="an address the installed EmailStr refuses"),
    ],
)
def test_the_erasure_looks_up_an_address_no_address_rule_admits(email: str):
    """GDPR Art. 17: a seat stored before today's rules may hold an address they refuse, and refusing it here leaves that person unerasable."""

    assert FLErasureAddressPayload(email=email).email == email
