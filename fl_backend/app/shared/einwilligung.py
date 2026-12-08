from collections.abc import Mapping
from typing import Any, Final, TypeGuard


def is_confirmed(einwilligung: Any) -> bool:
    """Whether a consent record carries its own person's confirmation."""

    # `confirmed_at` alone: the one key a seat's `Kenntnisnahme` and a person's `Einwilligung` share. A seat's
    # record is null until its person answers.
    return isinstance(einwilligung, Mapping) and einwilligung.get("confirmed_at") is not None


def seat_is_confirmed(person: Mapping[str, Any] | None) -> TypeGuard[Mapping[str, Any]]:
    """Whether a contact seat's stored person has confirmed it; an emptied seat holds null and confirms nothing."""

    # `TypeGuard` rather than `TypeIs`: a false answer may still be a person, one who has not confirmed.
    return isinstance(person, Mapping) and is_confirmed(person.get("einwilligung"))


# Whether a base-tier read may serve a person's name, failing closed, and judged by `$type`, as an absent key and a
# stored null are one state.
NAME_IS_PUBLIC: Final[Mapping[str, Any]] = {
    "$and": [
        {"$eq": [{"$type": "$einwilligung"}, "object"]},
        {"$eq": ["$einwilligung.scope", "kader_public"]},
        {"$eq": [{"$type": "$einwilligung.confirmed_at"}, "string"]},
    ]
}
