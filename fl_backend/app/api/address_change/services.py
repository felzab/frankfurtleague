"""A lost mailbox's pending change, keyed by the address: its shape, steps, filters and refusals, decided without a read or a write."""

from collections.abc import Mapping
from datetime import UTC, datetime, timedelta
from http import HTTPStatus
from typing import Any, Final, Literal

from app.core.codes import Code
from app.core.exceptions import APIError, FieldFault, link_invalid
from app.shared.folding import sign_in_identifier
from app.shared.schemas.bounds import ADDRESS_CHANGE_VALID_HOURS, ADDRESS_CHANGE_WAITING_PERIOD_DAYS
from app.shared.schemas.literals import FLAddressChangeEndKind, FLAddressChangeWaitsOn

# What the new mailbox's link shows while the change stands.
type FLAddressChangeNewState = Literal["valid", "expired", "not_confirmable", "confirmed"]

# The one filter every read of a live change carries: `uniq_address_change_address` indexes these rows alone.
LIVE_TERMS: Final[Mapping[str, Any]] = {"ended": {"$type": "null"}}

# Every running change, the key's type stated beside the live terms so the read matches the partial index's filter.
LIVE_KEYED_TERMS: Final[Mapping[str, Any]] = {"address": {"$type": "string"}, **LIVE_TERMS}


def stored_instant(moment: Any) -> datetime | None:
    """A field a stage of the change may leave empty; `None` for anything else."""

    return moment if isinstance(moment, datetime) else None


def valid_until_from(now: datetime) -> datetime:
    """When the new mailbox's link, mailed at `now`, lapses."""

    return now.astimezone(UTC) + timedelta(hours=ADDRESS_CHANGE_VALID_HOURS)


def compose_record(
    *,
    address: str,
    email: str,
    now: datetime,
) -> dict[str, Any]:
    """The whole record a start inserts, both links' arrays empty: each mail's hand-out mints its link into them."""

    return {
        "address": address,
        "email": email,
        "token_hashes": [],
        "stop": {"token_hashes": []},
        "valid_until": valid_until_from(now),
        "confirmed_at": None,
        "effective_from": None,
        "ended": None,
    }


def compose_link_update(*, now: datetime) -> dict[str, Any]:
    """A re-send's fresh deadline for the new mailbox's link; its own link stays until the hand-out replaces it."""

    return {"$set": {"valid_until": valid_until_from(now)}}


def compose_confirmation_update(*, now: datetime) -> dict[str, Any]:
    """The new mailbox's confirmation: its deadline goes, its token's hash stays, and the waiting period runs from here."""

    confirmed_at = now.astimezone(UTC)

    return {
        "$set": {
            "valid_until": None,
            "confirmed_at": confirmed_at,
            "effective_from": confirmed_at + timedelta(days=ADDRESS_CHANGE_WAITING_PERIOD_DAYS),
        }
    }


def compose_end_update(*, kind: FLAddressChangeEndKind, now: datetime) -> dict[str, Any]:
    """An ended change's tombstone: its addresses go, and its hashes stay so each link answers how it ended until the TTL removes it."""

    return {
        "$set": {
            "address": None,
            "email": None,
            "ended": {"kind": kind, "at": now.astimezone(UTC)},
        }
    }


def build_address_filter(address: str) -> dict[str, Any]:
    """The live change of one folded address, the key's type stated so the planner reads it as `uniq_address_change_address`'s subset."""

    return {"address": {"$eq": address, "$type": "string"}, **LIVE_TERMS}


def build_addresses_filter(addresses: list[str]) -> dict[str, Any]:
    """The live changes of these folded addresses, the key's type stated so the planner reads it as the index's subset."""

    return {"address": {"$in": addresses, "$type": "string"}, **LIVE_TERMS}


def build_incoming_filter(*, email: str, holders: list[str]) -> dict[str, Any]:
    """A live change of one of these folded addresses, moving it to `email`."""

    return {**build_addresses_filter(holders), "email": email}


# A change waiting on the new mailbox: one confirmed has no link to re-send.
RESENDABLE_TERMS: Final[Mapping[str, Any]] = {"confirmed_at": None}


def build_either_link_filter(token_hash: str) -> dict[str, Any]:
    """The change either of whose links a token is, each clause answered by its own index."""

    return {"$or": [{"token_hashes": token_hash}, {"stop.token_hashes": token_hash}]}


def side_of(record: Mapping[str, Any], token_hash: str) -> Literal["new", "previous"]:
    """Which link of `record` a token is, read with its `token_hashes`: the new mailbox's, or the one the address on file was mailed."""

    return "new" if token_hash in record.get("token_hashes", ()) else "previous"


def build_open_link_terms(token_hash: str) -> dict[str, Any]:
    """The new mailbox's link while the change waits on it: confirmed once, it takes no second answer."""

    return {"token_hashes": token_hash, "confirmed_at": None}


# Every instant is stored as a BSON date, and a filter on one carries `$type: "date"`, so a null never compares.
def build_lapsed_terms(now: datetime) -> dict[str, Any]:
    """A live change whose link's question lapsed at or before `now`; a confirmed change holds no deadline."""

    return {**LIVE_TERMS, "valid_until": {"$type": "date", "$lte": now}}


def build_due_terms(now: datetime) -> dict[str, Any]:
    """A confirmed change whose wait ended at or before `now`: only a confirmation sets `effective_from`."""

    return {**LIVE_TERMS, "effective_from": {"$type": "date", "$lte": now}}


def is_expired(record: Mapping[str, Any], *, now: datetime) -> bool:
    """Whether the link's question a live change waits on has lapsed, judged as `build_lapsed_terms` removes it."""

    valid_until = stored_instant(record.get("valid_until"))

    return valid_until is not None and valid_until <= now


def waits_on(record: Mapping[str, Any]) -> FLAddressChangeWaitsOn:
    return "new_address" if record.get("confirmed_at") is None else "waiting_period"


def new_state(record: Mapping[str, Any], *, now: datetime, not_confirmable: bool) -> FLAddressChangeNewState:
    """What the new mailbox's link shows, in the order the confirmation judges, so a refused press names what a reload shows."""

    if record.get("confirmed_at") is not None:
        return "confirmed"

    if is_expired(record, now=now):
        return "expired"

    return "not_confirmable" if not_confirmable else "valid"


def masked_address(email: str) -> str:
    """The pending address a change shows its address on file: the start may be a pretext for learning a person's new mailbox."""

    # Folded, never judged by the address rule, whose tables move without us: a stored value it came to
    # refuse would answer the account page a 500.
    local, _, domain = sign_in_identifier(email).rpartition("@")
    labels = domain.split(".")
    shortened = f"{labels[0][:1]}•••" + (f".{labels[-1]}" if len(labels) > 1 else "")

    return f"{local[:1]}•••@{shortened}"


def find_unknown_refusal(*, found: bool) -> APIError | None:
    """`link_invalid`: the link matches no change, live or kept, and so answers nothing about one."""

    return None if found else link_invalid()


def find_ended_refusal(*, is_open: bool) -> APIError | None:
    """`address_change_ended`: the change this link or id names has ended, or this link was answered already."""

    if is_open:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.ADDRESS_CHANGE_ENDED)


def find_taken_refusal(*, taken: bool) -> FieldFault | None:
    """`address_change_taken`, one code whoever holds the new address."""

    if not taken:
        return None

    return FieldFault(path=("email",), code=Code.ADDRESS_CHANGE_TAKEN, status=HTTPStatus.CONFLICT)


def find_unchanged_refusal(*, address: str, folded: str) -> FieldFault | None:
    """`address_change_unchanged` on the new address: it signs in as the one on file, so it would ask a mailbox already proved."""

    if folded != address:
        return None

    return FieldFault(path=("email",), code=Code.ADDRESS_CHANGE_UNCHANGED, status=HTTPStatus.CONFLICT)


def find_nothing_refusal(*, empty: bool) -> APIError | None:
    """`address_change_nothing`: the address holds nothing a change moves, so there is nothing to change."""

    if not empty:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.ADDRESS_CHANGE_NOTHING)
