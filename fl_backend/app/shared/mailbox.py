import hashlib
import re
from collections.abc import Iterable
from typing import Final

# A form's unanswered links of one season a mailbox may hold before a press naming it mails it nothing, refusing nobody:
# a refusal would be a lock a stranger can aim at a real school.
# A press with room anchors the mailbox's document after the count, never before it, so a rival is a write conflict; past
# the bound only a club's referee entry anchors, so two of its presses on one new address meet there too.
OPEN_LINKS_PER_MAILBOX: Final = 3


def mailbox_of(address: str) -> str:
    """The mailbox a stored address reaches, its plus-tag off, while a provider's own aliases, such as Gmail's dots, stay out of reach."""

    local, _, domain = address.rpartition("@")

    return f"{local.partition('+')[0]}@{domain}"


def mailbox_anchor_ids(*, addresses: Iterable[str]) -> list[str]:
    """Each of these addresses' mailbox as its document's `_id`, one hashed document, sorted so two presses meet in one order."""

    # Unkeyed: the id is a write-conflict key that lapses in an hour, for a press whose row holds the address plain.
    return sorted({hashlib.sha256(mailbox_of(address).encode("utf-8")).hexdigest() for address in addresses})


def mailbox_pattern(address: str) -> str:
    """A `$regex` matching this address's mailbox and each plus-tagged form of it, on the stored fold; its fixed prefix keeps it on an index."""

    local, _, domain = mailbox_of(address).rpartition("@")

    return f"^{re.escape(local)}(\\+[^@]*)?@{re.escape(domain)}$"
