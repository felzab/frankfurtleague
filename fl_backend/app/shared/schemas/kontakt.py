from typing import Annotated, Final

from pydantic import AfterValidator, BaseModel, BeforeValidator, StringConstraints, WithJsonSchema

from app.shared.folding import league_address, plain_name, sign_in_identifier
from app.shared.schemas.bounds import KONTAKT_EMAIL_MAX_LENGTH
from app.shared.schemas.custom import PERSON_NAME_INPUT_PATTERN, PERSON_NAME_PATTERN, CustomOptionalPhoneString
from app.shared.schemas.responses import BasePayload

# Never `EmailStr`, which never turns `allow_smtputf8` off and so stores a Unicode address, and no published `format`,
# which a generated client would judge as a second rule beside this one.
# `min_length` publishes what `league_address` already refuses, an empty address, so the contract names the box required.
CustomEmail = Annotated[
    str,
    # Never the payload base's strip, whose set adds U+0085, which the page refuses at an address's end: `league_address`
    # trims the page's own set.
    StringConstraints(min_length=1, max_length=KONTAKT_EMAIL_MAX_LENGTH, strip_whitespace=False),
    AfterValidator(league_address),
]


class FLEmailPayload(BasePayload):
    """One mailbox, in the body: an address on a path or in a query reaches the edge's access line."""

    email: CustomEmail


def _held_folded(address: str) -> str:
    if address != sign_in_identifier(address):
        raise ValueError("a stored address is held in its sign-in fold")

    return address


# Every stored address on a record model, never on a page's read: a lookup by address is an equality on the asker's
# fold, so a row stored otherwise is missed in silence; the fold alone, since the address rule's tables move without us.
CustomStoredAddress = Annotated[str, StringConstraints(min_length=1), AfterValidator(_held_folded)]


# `PERSON_NAME_PATTERN` bounds the alphabet and not the length: generous against a hyphenated double name and a
# multi-part surname both.
KONTAKT_NAME_MAX_LENGTH: Final = 80


# A person's name, or one part of one: what the public application form takes, and every payload
# held to refuse what that form refuses, a referee's two names among them. Plain before the pattern judges it, so the
# request side publishes what the page may let through.
CustomKontaktName = Annotated[
    str,
    StringConstraints(min_length=1, max_length=KONTAKT_NAME_MAX_LENGTH, pattern=PERSON_NAME_PATTERN),
    BeforeValidator(plain_name),
    WithJsonSchema(
        {"type": "string", "minLength": 1, "maxLength": KONTAKT_NAME_MAX_LENGTH, "pattern": PERSON_NAME_INPUT_PATTERN}, mode="validation"
    ),
]


# Neither member carries a rule: a read never refuses a stored value, since one number refused, such as a hand edit can
# leave, would answer 500 for the whole referee list.
class FLKontakt(BaseModel):
    # No empty-string coercion: a read answers the value as stored rather than a repaired copy of it.
    phone: str | None
    email: str | None


# Derived from the read shape, never the reverse: `extra` is inherited, so a forbidding base would refuse a stored key on
# read, and the address rule, whose tables move without us, stays off the read lest it age into a 500.
class FLKontaktPayload(FLKontakt, BasePayload):
    phone: CustomOptionalPhoneString
    # Required where the telephone is not: an administrator enters a referee, and the address is the
    # only route by which that person learns they were entered (Art. 14(3) GDPR).
    email: CustomEmail
