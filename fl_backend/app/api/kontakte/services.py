from collections.abc import Mapping, Sequence
from typing import Any, Literal

from app.api.outbox.schemas import FLOutboxLink, FLOutboxReference
from app.core.collections import Collection
from app.shared.folding import person_name_key, sign_in_identifier
from app.shared.schemas.literals import KONTAKT_SEATS, FLKontaktSeat


def rows_seating(*identifiers: str) -> Mapping[str, Any]:
    """The rows seating any of these people, season rows and applications alike: the one stage every reader of a person's seats takes."""

    # One clause per seat, each served by its own index: an `$or` with an unindexed clause scans the collection.
    # Folded here, the form every seat stores.
    folded = sorted({sign_in_identifier(identifier) for identifier in identifiers})

    return {"$or": [{f"kontakte.{seat}.email": {"$in": folded}} for seat in KONTAKT_SEATS]}


def find_matching_seats(row: Mapping[str, Any], identifier: str) -> tuple[str, ...]:
    """Which of this row's seats this person holds, each stored address on the sign-in fold the identifier was taken on."""

    # Every shape checked before it is read: a block or a seat may stand emptied, and a person's Widerspruch must not
    # answer 500 over one.
    kontakte = row.get("kontakte")
    persons = [kontakte.get(seat) for seat in KONTAKT_SEATS] if isinstance(kontakte, Mapping) else [None] * len(KONTAKT_SEATS)
    emails = [person.get("email") if isinstance(person, Mapping) else None for person in persons]

    named = zip(KONTAKT_SEATS, emails, strict=True)

    return tuple(seat for seat, email in named if isinstance(email, str) and sign_in_identifier(email) == identifier)


# Which fields say who holds a seat. The telephone number is not one: it is a way to reach a person
# rather than a claim about which person sits there.
SEAT_IDENTITY_FIELDS: tuple[str, ...] = ("email", "first_name", "last_name")


def _identity_of(person: Mapping[str, Any]) -> tuple[str, ...]:
    """Who a seat's stored person is, folded so two spellings of one person compare equal."""

    # The address as sign-in folds it, so a stamp never crosses to another inbox, and re-typing „ida“
    # as „Ida“ still costs nobody a fresh confirmation.
    return tuple(
        sign_in_identifier(str(person.get(field) or "")) if field == "email" else person_name_key(person.get(field))
        for field in SEAT_IDENTITY_FIELDS
    )


def seat_held_by(stored_person: Mapping[str, Any] | None, *, person: Mapping[str, Any]) -> Mapping[str, Any] | None:
    """The stored seat where it holds the same person as the one being written, else `None`."""

    if stored_person is None:
        return None

    # A difference the fold keeps is a handover even where it is a corrected typo, since only this direction refuses a
    # record saying one person answered for another.
    if _identity_of(stored_person) != _identity_of(person):
        return None

    return stored_person


def build_clearing_update(seats: Sequence[str], *, confirmations: bool) -> Mapping[str, Any]:
    """Null the named seats and their confirmation bookkeeping where the caller found a block."""

    # Dotted keys, so the block itself survives: a season row's block requires all four fields, and on an application the
    # block is non-nullable outright.
    cleared: dict[str, Any] = {f"kontakte.{seat}": None for seat in seats}

    # The seat's confirmation bookkeeping goes with the person, on an application and on a season row
    # alike: a live link would otherwise outlive the erasure and confirm a seat that names nobody.
    if confirmations:
        cleared.update({f"confirmations.{seat}": None for seat in seats})

    return {"$set": cleared}


def seat_reference(
    collection: Literal[Collection.BEWERBUNGEN, Collection.SAISON_TEAMS], record_id: Any, seats: Sequence[FLKontaktSeat]
) -> FLOutboxReference:
    """The record and the person's seat a delivery is read by: the one the Trainer mirrors, where they hold two."""

    return FLOutboxReference(collection=collection, id=record_id, seat=min(seats, key=lambda seat: seat == "trainer"))


def seat_link(seats: Sequence[FLKontaktSeat], *, replaced: bool) -> FLOutboxLink:
    """Where one person's link lives, on every seat they hold; all but a reminder's supersede the seat's links at their hand-out."""

    return FLOutboxLink(
        paths=[f"confirmations.{seat}.token_hashes" for seat in seats],
        # Minted only while each seat still holds the address, so a save moving the seat on before the hand-out drops the mail.
        addresses=[f"kontakte.{seat}.email" for seat in seats],
        replaced=replaced,
    )
