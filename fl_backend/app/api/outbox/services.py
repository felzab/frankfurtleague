"""Every mail the league owes, one row per recipient, written in the transaction of the write owing it.

The transactional outbox, its rows drained by polling: the write and its mail commit or fail together, and a drain the
frontend runs hands each row out under a lease of its own, so two drains never hold one row and a drain that dies leaves
its rows to the next once the lease lapses. Delivery is at least once; the provider's idempotency key per hand-out is
what keeps a repeated send of one hand-out from being a second mail in the inbox.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Final, Literal

from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.api.outbox.schemas import (
    FLOutboxData,
    FLOutboxDeliveryState,
    FLOutboxKind,
    FLOutboxLink,
    FLOutboxReference,
    FLOutboxResultKind,
    FLOutboxRowState,
    FLOutboxTeam,
)
from app.core.collections import Collection
from app.core.crud import anchor_in_db, patch_many_in_db, post_many_to_db, pull_whole_from_db
from app.shared.folding import sign_in_identifier

# The rows one claim hands out.
PAGE: Final = 10

# How long one claim holds its rows: past a page at its worst, so a drain still sending is never overtaken. The frontend's
# drain runs under no deadline but each call's own bound, so the worst is the claim's answer, then each of `PAGE` sends
# and its report, at the frontend's `FETCH_TIMEOUT_MS` a call and `MAIL_TIMEOUT_MS` a send: (1 + 2 x 10) x 15 s, 315 s.
# A drain a stopping container cuts leaves its rows to the next once this lapses.
LEASE_DURATION: Final = timedelta(minutes=10)

# How long a send that failed waits before a drain may hand it out again: a provider refusing for its own reasons (its
# daily quota, a moment's outage) is not asked again by every drain the next writes start.
REPETITION_AFTER: Final = timedelta(minutes=1)

# How old a mail may grow unsent before it is given up, the one bound on its retries: past the provider's daily quota
# resetting once, so a busy day delays a mail rather than losing it. A sign-in mail's bound is its secret's lapse.
# Published, since the privacy notice states how long a deletion's notice may wait.
type FLDeliveryDeadlineDays = Literal[2]
DELIVERY_DEADLINE_DAYS: Final[FLDeliveryDeadlineDays] = 2
DELIVERY_DEADLINE: Final = timedelta(days=DELIVERY_DEADLINE_DAYS)

# A finished row's retention, matching the provider's own, so the delivery state lives as long as the message it is about.
# Published, since the privacy notice states it.
type FLOutboxRetentionDays = Literal[30]
RETENTION_DAYS: Final[FLOutboxRetentionDays] = 30
RETENTION: Final = timedelta(days=RETENTION_DAYS)

# The sign-in library's kinds, each tied to the sign-in it was asked from.
SIGN_IN_KINDS: Final[frozenset[FLOutboxKind]] = frozenset({"sign_in_code", "passkey_added", "passkey_erased", "account_erasure"})

# The kinds tried once: a failed code or deletion link is repaired by asking for a fresh one. A passkey notice is not
# among them, since its holder never learns one was owed, so nothing would ask again.
TRIED_ONCE_KINDS: Final[frozenset[FLOutboxKind]] = frozenset({"sign_in_code", "account_erasure"})

# The kinds an erasure leaves in place: the deletion link, which asks for that erasure, and whatever tells the person of it.
ERASURE_SPARED_KINDS: Final[frozenset[FLOutboxKind]] = frozenset({"account_erasure", "deletion_notice"})

# The kinds whose address no erasure reaches once owed, so the row goes at its deadline rather than a retention later:
# the notice an erasure spares, and the mail to a replaced address.
SHORT_LIVED_KINDS: Final[frozenset[FLOutboxKind]] = frozenset({"deletion_notice", "address_change_effective"})

# The one kind of mail a ban does not stop: the ban's own notice.
UNBARRED: Final[frozenset[FLOutboxKind]] = frozenset({"ban"})

# The final state each reported outcome settles a row in; a send to be tried again ends there only where it may not be.
FINAL_STATE: Final[Mapping[FLOutboxResultKind, FLOutboxRowState]] = {
    "sent": "sent",
    "held": "held",
    "abandon": "abandoned",
    "retry": "abandoned",
}

# Each delivery state, and the states a row may hold for an event to move it there: never back from a later one, the
# provider sending events in any order.
FOLLOWS: Final[Mapping[FLOutboxDeliveryState, tuple[FLOutboxDeliveryState | None, ...]]] = {
    "delayed": (None,),
    "delivered": (None, "delayed"),
    "undeliverable": (None, "delayed"),
    "suppressed": (None, "delayed"),
    "complaint": (None, "delayed", "delivered"),
}


@dataclass(frozen=True)
class OwedMail:
    """One mail a league write owes one recipient.

    `data` is the kind's member of `FLOutboxData`, whose `kind` is the row's.
    `key` is the mail's identity: the same on a replay of the write, so the replay finds the row its first run
    wrote and owes nothing twice, and distinct for every recipient and every mail the write owes. `link` mints a link at
    the hand-out on the record `reference` names. `valid_until` ends the row where its link dies before `DELIVERY_DEADLINE`:
    the mail states the link's life, which a late send would make false. `team` names the club whose contact seats the
    mail goes to, every such mail naming it: the hand-out drops it where no confirmed seat there holds `to` any more, and
    `enqueue_mails` anchors its season row.
    """

    key: str
    to: str
    data: FLOutboxData
    reference: FLOutboxReference | None = None
    link: FLOutboxLink | None = None
    valid_until: datetime | None = None
    team: FLOutboxTeam | None = None


def reference_filter(reference: FLOutboxReference) -> dict[str, Any]:
    """The mails about one record and seat: equality on the three keys of the `outbox_reference` index."""

    return {"reference.collection": str(reference.collection), "reference.id": reference.id, "reference.seat": reference.seat}


async def enqueue_mails(
    *,
    outbox_collection: AsyncCollection,
    session: AsyncClientSession,
    mails: Sequence[OwedMail],
    now: datetime,
) -> None:
    """Owe every mail one write owes, inside its transaction, in two commands however many: one read of the keys, one insert.

    A key already stored is a replay's, and owes nothing again. The keys must be distinct. Mails naming a club anchor the
    season rows they name, one command more. A mail whose link supersedes the record's earlier ones drops every other
    open mail about its record and seat that would supersede them too, one command more: handed out after it, such a mail
    would replace its link with an older one.
    """

    if not mails:
        return
    if len({mail.key for mail in mails}) != len(mails):
        raise ValueError("every mail one write owes carries a key of its own")

    # A first run committed before this snapshot is found; one committed after it makes the insert a write conflict the
    # caller's `transact` retries, which then finds it.
    stored = await pull_whole_from_db(
        collection=outbox_collection, db_filter={"key": {"$in": [mail.key for mail in mails]}}, projection={"key": 1, "_id": 0}, session=session
    )
    owed = {row["key"] for row in stored}
    new = [mail for mail in mails if mail.key not in owed]
    if not new:
        return

    # Ahead of the insert: the season rows whose seats the club mails were read off, so an erasure, a Widerspruch or an
    # address moved on one of them beside this write conflicts with it rather than leaving the mailbox it left told. The
    # rows' own database handle, as `record_act` reaches the action log, so no caller hands it in.
    teams = {(mail.team.saison_id, mail.team.team_id) for mail in new if mail.team is not None}
    if teams:
        await anchor_in_db(
            collection=outbox_collection.database[Collection.SAISON_TEAMS],
            db_filter={"$or": [{"saison_id": saison_id, "team_id": team_id} for saison_id, team_id in sorted(teams, key=str)]},
            session=session,
        )

    await post_many_to_db(
        collection=outbox_collection,
        documents=[row_of(mail, now=now, secret=None, valid_until=mail.valid_until) for mail in new],
        session=session,
    )

    replaced = [reference_filter(mail.reference) for mail in new if mail.reference is not None and mail.link is not None and mail.link.replaced]
    if replaced:
        await patch_many_in_db(
            collection=outbox_collection,
            db_filter={"$or": replaced, "state": "open", "link.replaced": True, "key": {"$nin": [mail.key for mail in new]}},
            update=final_update("dropped", now=now),
            session=session,
        )


def row_of(mail: OwedMail, *, now: datetime, secret: str | None, valid_until: datetime | None) -> dict[str, Any]:
    """One owed mail's row as `outbox` stores it. `valid_until` is its deadline, and the row's deletion too where it holds a `secret`."""

    if secret is not None and valid_until is None:
        raise ValueError("a secret is held until it lapses, and this one names no lapse")
    if mail.link is not None and mail.reference is None:
        raise ValueError("a link is minted on the record a mail is about, and this mail names none")

    # Every span here is added to a UTC value: added to a Berlin one it would count the wall clock, an hour out across a
    # clock change.
    deadline = valid_until if valid_until is not None else now.astimezone(UTC) + DELIVERY_DEADLINE
    reference = mail.reference

    return {
        "key": mail.key,
        "kind": mail.data.kind,
        # Folded here rather than trusted from each caller: a recipient read off a row the database holds unfolded, a grant
        # pasted by hand among them, would store a `to` every lookup by address misses. The fold that never raises, so a
        # mail to an address no rule takes today is still owed.
        "to": sign_in_identifier(mail.to),
        # JSON, so an instant keeps its offset and reads back as the aware value its member requires.
        "data": mail.data.model_dump(mode="json"),
        "secret": secret,
        # Spelled field by field: the id type dumps as its hex string, which no stored id equals.
        "reference": None if reference is None else {"collection": str(reference.collection), "id": reference.id, "seat": reference.seat},
        "link": None if mail.link is None else mail.link.model_dump(),
        # Field by field, so `team_id` is stored as an id rather than its hex string.
        "team": None if mail.team is None else {"saison_id": mail.team.saison_id, "team_id": mail.team.team_id},
        "state": "open",
        "recorded_at": now,
        "deadline": deadline,
        # A secret goes with its lapse; any other row at the latest a retention after its deadline, which its final
        # state brings forward (`final_update`).
        "erase_at": deadline if secret is not None or mail.data.kind in SHORT_LIVED_KINDS else deadline.astimezone(UTC) + RETENTION,
        "lease": None,
        "leased_until": None,
        "attempts": 0,
        "delivery_reason": None,
        "delivery": None,
    }


def final_update(state: FLOutboxRowState, *, now: datetime) -> Mapping[str, Any]:
    """A row's final state: the claim released, the data and any secret removed, deleted a retention from now.

    `$min`, so a sign-in row keeps its own lapse, which is sooner, and an ordinary row's retention dates from this state.
    """

    return {
        "$set": {"state": state, "lease": None, "leased_until": None},
        "$unset": {"data": "", "secret": ""},
        "$min": {"erase_at": now.astimezone(UTC) + RETENTION},
    }


# What a settled row keeps once an address change replaces the address it went to: its key, kind, state and dates, so a
# pass or a replay deciding by the key owes nothing again, and nothing naming the mailbox it went to, what that mailbox
# reported, or the record and seat a delivery is read by.
TOMBSTONE_UPDATE: Final[Mapping[str, Any]] = {
    "$set": {"to": None, "reference": None, "link": None, "team": None, "delivery_reason": None, "delivery": None}
}


def retry_update(*, now: datetime) -> Mapping[str, Any]:
    """A failed send handed back: no claim holds it, and no drain takes it before the wait has passed."""

    return {"$set": {"lease": None, "leased_until": now.astimezone(UTC) + REPETITION_AFTER}}
