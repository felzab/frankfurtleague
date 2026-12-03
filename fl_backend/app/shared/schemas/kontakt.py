from typing import Annotated, Final

from pydantic import AfterValidator, BaseModel, StringConstraints

from app.shared.folding import league_address, sign_in_identifier
from app.shared.schemas.bounds import KONTAKT_EMAIL_MAX_LENGTH
from app.shared.schemas.custom import PERSON_NAME_PATTERN, CustomOptionalPhoneString
from app.shared.schemas.responses import BasePayload

# Never `EmailStr`, which never turns `allow_smtputf8` off and so stores a Unicode local part and
# domain. The published schema states the bounds and no `format`: this check is the one authority,
# and a generated pattern would be a second rule beside it.
# `min_length` publishes what `league_address` already refuses, an empty address, so the contract names the box required.
CustomEmail = Annotated[str, StringConstraints(min_length=1, max_length=KONTAKT_EMAIL_MAX_LENGTH), AfterValidator(league_address)]


class FLEmailPayload(BasePayload):
    """One mailbox, in the body: an address on a path or in a query reaches the edge's access line."""

    email: CustomEmail


def _held_folded(address: str) -> str:
    if address != sign_in_identifier(address):
        raise ValueError("a stored address is held in its sign-in fold")

    return address


# Every stored address field's type on a record model, and on no read a page takes: every lookup of a person by
# address is an equality on the asker's fold, so a row stored otherwise is missed in silence. The fold alone and
# never the address rule, whose tables move without us.
CustomStoredAddress = Annotated[str, StringConstraints(min_length=1), AfterValidator(_held_folded)]


# `PERSON_NAME_PATTERN` bounds the alphabet and not the length: generous against a hyphenated double name and a
# multi-part surname both.
KONTAKT_NAME_MAX_LENGTH: Final = 80


# A person's name, or one part of one: what the public application form takes, and every payload
# held to refuse what that form refuses, a referee's whole name among them.
CustomKontaktName = Annotated[
    str,
    # The ceiling and the pattern count what arrives, so a name opening on a space is refused and the
    # published schema is what the backend accepts. The strip then takes the trailing spaces the
    # pattern's class admits, so they are never stored nor shown wherever the name is read back.
    StringConstraints(max_length=KONTAKT_NAME_MAX_LENGTH, pattern=PERSON_NAME_PATTERN),
    AfterValidator(str.strip),
    StringConstraints(min_length=1),
]


# Neither member carries a rule: a stored number the phone rule was
# narrowed past would answer 500 for the whole referee list over one row.
class FLKontakt(BaseModel):
    # No empty-string coercion: a read answers the value as stored rather than a repaired copy of it.
    phone: str | None
    email: str | None


# What both referee payloads embed. The address rule belongs where a refusal reaches a box, and
# `email-validator`'s own tables move without us, so a read judging one ages into a 500. Derived
# from the read shape and never the other way round: `extra` is inherited, so forbidding on a base
# would refuse a stored key the collection has grown.
class FLKontaktPayload(FLKontakt, BasePayload):
    phone: CustomOptionalPhoneString
    # Required where the telephone is not: an administrator enters a referee, and the address is the
    # only route by which that person learns they were entered (Art. 14(3) GDPR).
    email: CustomEmail
