import re
import unicodedata
from collections.abc import Mapping
from typing import Any, Final, LiteralString

from email_validator import EmailNotValidError, ValidatedEmail, validate_email

from app.core.codes import Rule
from app.core.exceptions import rule_refusal

# ECMAScript's `WhiteSpace` and `LineTerminator` as code points, never `str.strip()`'s set, which takes U+0085 and leaves
# U+FEFF, so the two ends would part on a character nobody can see.
_TRIMMED: Final = "".join(
    chr(point)
    for point in (0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x20, 0xA0, 0x1680, *range(0x2000, 0x200B), 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF)
)

# ASCII's letters alone, never `str.lower`, whose tables move with the interpreter's Unicode release:
# the frontend lowers the same 26, so this step cannot part the two folds.
_ASCII_LOWER: Final = str.maketrans("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz")

_REFUSAL: Final[tuple[Rule, LiteralString]] = ("email_not_accepted", "this is no email address the league accepts")


def trimmed(address: str) -> str:
    """`address` as a page's `.trim()` leaves it, so a value judged on both sides starts from one spelling."""

    return address.strip(_TRIMMED)


def refuse_a_domain_beyond_ascii(address: str) -> str:
    """`address` as given, refused where its domain is beyond ASCII, since every stored domain is ASCII and a Unicode lookup finds nothing."""

    if not address.rpartition("@")[2].isascii():
        raise rule_refusal(*_REFUSAL)

    return address


def _validated(address: str) -> ValidatedEmail:
    bare = trimmed(address)
    # Before the library, which would take a Unicode domain and answer it in punycode: a second spelling of one
    # mailbox, which no fold of the typed address meets.
    if not bare.isascii():
        raise rule_refusal(*_REFUSAL)

    try:
        return validate_email(bare, allow_smtputf8=False, check_deliverability=False)
    except EmailNotValidError:
        # `from None`: the library's message can quote part of the address it rejected, and no address reaches a
        # traceback or a log line.
        raise rule_refusal(*_REFUSAL) from None


def league_address(address: str) -> str:
    """The form every address payload stores, the sign-in fold of an accepted ASCII address; `ValueError` where the rule refuses it."""

    validated = _validated(address)
    # Set wherever `allow_smtputf8` is off, which refuses every address that would leave it unset.
    assert validated.ascii_email is not None
    return sign_in_identifier(validated.ascii_email)


def sign_in_identifier(address: str) -> str:
    """The frontend's `asSignInIdentifier` in Python, trimmed and lower-cased, never raising, so an address no rule takes still folds."""

    return trimmed(address).translate(_ASCII_LOWER)


# Both spellings of the country code. Neither arm can take the other's value -- `0049…` does not
# start with `49` -- so the order carries nothing.
_PHONE_COUNTRY_CODES = ("0049", "49")


def normalise_phone(value: str) -> str:
    """One spelling per telephone number, digits alone and a country code folded back to the trunk `0`, so `+49 170` equals `0170`."""

    digits = re.sub(r"[^0-9]", "", value)

    for country_code in _PHONE_COUNTRY_CODES:
        if digits.startswith(country_code):
            # The second `removeprefix` takes the trunk zero written as `(0)`, the standard German notation, which an
            # international number never carries as a real digit.
            return f"0{digits.removeprefix(country_code).removeprefix('0')}"

    return digits


def composed_name(value: Any) -> str:
    """NFC, each run of spaces one space, capitals kept: a decomposed umlaut is one name typed on another keyboard."""

    return " ".join(unicodedata.normalize("NFC", str(value or "")).split())


# The apostrophes and hyphens a phone's keyboard or a copied text sets in place of the plain two.
_PLAIN_SEPARATORS: Final = str.maketrans(dict.fromkeys("\u2019\u2018\u02bc\u00b4`", "'") | dict.fromkeys("\u2010\u2011\u2013", "-"))


def plain_name(value: Any) -> Any:
    """A typed name as the league stores it, `composed_name` with the plain apostrophe and hyphen in place of a keyboard's own."""

    return composed_name(value).translate(_PLAIN_SEPARATORS) if isinstance(value, str) else value


def name_of(person: Mapping[str, Any]) -> str:
    """A person as their record names them, its name fields joined."""

    return " ".join(str(person.get(field) or "").strip() for field in ("first_name", "last_name")).strip()


def person_name_key(value: Any) -> str:
    """`composed_name` and `lower`, never `casefold`: „Weiß“ and „Weiss“ are two families."""

    return composed_name(value).lower()
