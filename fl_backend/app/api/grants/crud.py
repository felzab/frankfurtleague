from collections.abc import Mapping, Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

from pymongo import ASCENDING, ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.api.grants.services import ADMINISTRATION, OWNER, Notice, compose_handover_end, compose_notice, in_effect
from app.api.outbox.schemas import FLGrantData
from app.api.outbox.services import OwedMail, enqueue_mails
from app.core.crud import (
    anchor_in_db,
    delete_many_from_db,
    patch_many_in_db,
    patch_one_in_db,
    post_one_to_db,
    pull_whole_from_db,
)
from app.core.readonly import ReadCollection
from app.core.recording import ACT_BY_SYSTEM, record_act
from app.shared.schemas.bounds import GRANT_WAIT_HOURS, OWNER_WAIT_DAYS
from app.shared.schemas.literals import FLAdminTier


async def read_grants(*, grants_collection: ReadCollection, session: AsyncClientSession | None = None) -> list[Mapping[str, Any]]:
    """Every grant as stored, by address, a waiting row among them: the judgements read the whole list."""

    return await pull_whole_from_db(collection=grants_collection, db_filter={}, sort_by=[("address", ASCENDING)], session=session)


async def pull_the_list_to_judge(
    *,
    grants_collection: AsyncCollection,
    # Required: the anchor is what closes the race, so forgetting the session has to be a TypeError
    # at the call rather than a silent reopening of it.
    session: AsyncClientSession,
) -> list[Mapping[str, Any]]:
    """Read every grant, then write each one in the caller's transaction, so a rival judging the list writes the same rows and retries."""

    grants = await read_grants(grants_collection=grants_collection, session=session)

    # Exactly the rows the read returned, each named: the rows judged are the rows a rival must meet.
    await anchor_in_db(
        collection=grants_collection,
        db_filter={"_id": {"$in": [grant["_id"] for grant in grants]}},
        session=session,
    )

    return grants


async def read_admin_tier_of(
    *,
    grants_collection: ReadCollection,
    address: str,
    now: datetime,
    # The admin guard's snapshot, which an admin view shares; a caller reading the grant alone needs none.
    session: AsyncClientSession | None = None,
) -> tuple[FLAdminTier, datetime] | None:
    """The tier this folded address holds at `now`, and when it took effect, or `None`, a waiting row holding nothing yet."""

    found = await grants_collection.find_one({"address": address}, {"admin_tier": 1, "effective_from": 1}, session=session)
    if found is None or not in_effect(found, now):
        return None

    return found["admin_tier"], found["effective_from"]


async def read_holders_in_effect(*, grants_collection: ReadCollection, now: datetime, session: AsyncClientSession) -> dict[str, str]:
    """Each holder in effect at `now`, read on the caller's session, its address keyed to its grant's id."""

    grants = await read_grants(grants_collection=grants_collection, session=session)

    return {str(row["address"]): str(row["_id"]) for row in grants if in_effect(row, now)}


def _named_recipients(data: FLGrantData) -> set[str]:
    """Who a notice names, beyond the holders: a completed address change's old address alone has its short-lived mail."""

    # A row kept here would hold that address for the outbox's retention past an erasure.
    if data.address is None or (data.change == "address" and data.stage == "completed"):
        return set()

    return {data.address}


async def owe_in_session(
    notices: Sequence[Notice],
    *,
    outbox_collection: AsyncCollection,
    grants_collection: AsyncCollection,
    now: datetime,
    session: AsyncClientSession,
) -> None:
    """Owe each notice, in the caller's transaction, to every holder in effect and to the address it names, one row apiece.

    The starter is among them: on a hijacked session the mail is how its owner learns of it. The holders are read after the
    caller's write, on its session, so a removed one is told only as the address named. A barred recipient is stopped at the
    hand-out, not here.
    """

    if not notices:
        return
    # Each recipient is keyed by its own grant row, one per address (`uniq_grant_address`), and the one address a notice
    # names beyond them by `named`: never by the address, which a key keeps past an address move and an erasure.
    in_force = [row for row in await read_grants(grants_collection=grants_collection, session=session) if in_effect(row, now)]
    holders = {str(row["address"]): str(row["_id"]) for row in in_force}
    owners = {str(row["address"]) for row in in_force if row["admin_tier"] == OWNER}

    mails: list[OwedMail] = []
    for notice in notices:
        data = notice.data
        recipients = {address: "named" for address in _named_recipients(data)} | holders
        mails.extend(
            OwedMail(
                # The write's own instant keeps two notices about one record apart.
                key=f"grant/{notice.grant_id}/{data.change}/{data.stage}/{now.isoformat()}/{recipient}",
                to=address,
                data=data.model_copy(update={"concerned": address == notice.concerned, "owner": address in owners}),
                reference=None,
            )
            for address, recipient in sorted(recipients.items())
        )
    await enqueue_mails(outbox_collection=outbox_collection, session=session, mails=mails, now=now)


async def grant_in_session(
    *,
    address: str,
    grants_collection: AsyncCollection,
    outbox_collection: AsyncCollection,
    now: datetime,
    session: AsyncClientSession,
) -> None:
    """Write an addition, which holds once its wait ends, and owe its notice."""

    # In UTC: added to a Berlin value the hours would be the wall clock's, 23 or 25 across a clock change.
    effective_from = now.astimezone(UTC) + timedelta(hours=GRANT_WAIT_HOURS)
    # The row stands from the first moment, so the address counts as held for everyone reading the list as stored.
    created = await post_one_to_db(
        collection=grants_collection,
        document={
            "address": address,
            "admin_tier": ADMINISTRATION,
            "effective_from": effective_from,
        },
        session=session,
    )
    await record_act(collection=grants_collection, action="grant.added", record_id=created.inserted_id, label=address, session=session)
    await owe_in_session(
        [
            compose_notice(
                grant_id=created.inserted_id,
                change="granted",
                stage="started",
                address=address,
                effective_from=effective_from,
            )
        ],
        outbox_collection=outbox_collection,
        grants_collection=grants_collection,
        now=now,
        session=session,
    )


async def move_the_grant_in_session(
    grant: Mapping[str, Any],
    *,
    new_address: str,
    grants_collection: AsyncCollection,
    now: datetime,
    session: AsyncClientSession,
) -> None:
    """Move a holder's grant to their new address at the switch, a session older than the switch holding nothing of it."""

    await patch_one_in_db(
        collection=grants_collection,
        db_filter={"_id": grant["_id"]},
        # `$max` rather than `$set`: a grant still waiting keeps its own later date, or the move would cut its wait short.
        update={"$set": {"address": new_address}, "$max": {"effective_from": now}},
        expected_version=None,
        session=session,
        return_document=ReturnDocument.BEFORE,
    )


async def revoke_in_session(
    *,
    grant: Mapping[str, Any],
    grants_collection: AsyncCollection,
    outbox_collection: AsyncCollection,
    now: datetime,
    session: AsyncClientSession,
) -> None:
    """Remove one grant, owing the notice of its end, or of the addition's withdrawal where it had not taken effect."""

    holds = in_effect(grant, now)
    await delete_many_from_db(collection=grants_collection, db_filter={"_id": grant["_id"]}, session=session)
    await record_act(
        collection=grants_collection,
        action="grant.removed" if holds else "grant.addition_withdrawn",
        record_id=grant["_id"],
        label=str(grant["address"]),
        session=session,
    )
    # After the removal, so the holders told are the ones who remain, and the removed one as the address named.
    await owe_in_session(
        [
            compose_notice(
                grant_id=grant["_id"],
                change="revoked" if holds else "granted",
                stage="completed" if holds else "withdrawn",
                address=str(grant["address"]),
            ),
            # A handover waiting on the row ends with it, whose holders were told a date, so that ending is owed too.
            *compose_handover_end(grant, address=str(grant["address"])),
        ],
        outbox_collection=outbox_collection,
        grants_collection=grants_collection,
        now=now,
        session=session,
    )


async def start_the_handover_in_session(
    grant: Mapping[str, Any],
    *,
    grants_collection: AsyncCollection,
    outbox_collection: AsyncCollection,
    now: datetime,
    session: AsyncClientSession,
) -> None:
    """Date the named row's handover and owe its notice: the tier moves only at the pass, the owner staying the owner until then."""

    owner_from = now.astimezone(UTC) + timedelta(days=OWNER_WAIT_DAYS)
    await patch_one_in_db(
        collection=grants_collection,
        db_filter={"_id": grant["_id"]},
        update={"$set": {"owner_from": owner_from}},
        expected_version=None,
        session=session,
        return_document=ReturnDocument.BEFORE,
    )
    await record_act(
        collection=grants_collection, action="grant.handover_started", record_id=grant["_id"], label=str(grant["address"]), session=session
    )
    await owe_in_session(
        [
            compose_notice(
                grant_id=grant["_id"],
                change="handover",
                stage="started",
                address=str(grant["address"]),
                effective_from=owner_from,
            )
        ],
        outbox_collection=outbox_collection,
        grants_collection=grants_collection,
        now=now,
        session=session,
    )


async def stop_the_handover_in_session(
    grant: Mapping[str, Any],
    *,
    grants_collection: AsyncCollection,
    outbox_collection: AsyncCollection,
    now: datetime,
    session: AsyncClientSession,
) -> None:
    """Take a waiting handover back: the field is stored only while one waits."""

    await patch_one_in_db(
        collection=grants_collection,
        db_filter={"_id": grant["_id"]},
        update={"$unset": {"owner_from": ""}},
        expected_version=None,
        session=session,
        return_document=ReturnDocument.BEFORE,
    )
    await record_act(
        collection=grants_collection, action="grant.handover_withdrawn", record_id=grant["_id"], label=str(grant["address"]), session=session
    )
    await owe_in_session(
        [
            compose_notice(grant_id=grant["_id"], change="handover", stage="withdrawn", address=str(grant["address"])),
        ],
        outbox_collection=outbox_collection,
        grants_collection=grants_collection,
        now=now,
        session=session,
    )


async def complete_the_handover_in_session(
    grant: Mapping[str, Any],
    *,
    grants_collection: AsyncCollection,
    outbox_collection: AsyncCollection,
    now: datetime,
    session: AsyncClientSession,
) -> None:
    """Move the owner role to the named row, the date set to now so the new owner's older sessions hold nothing of it."""

    # Demoted first: `uniq_grant_owner` is checked at each write, so the other order meets it inside the transaction.
    await patch_many_in_db(
        collection=grants_collection,
        db_filter={"admin_tier": OWNER},
        update={"$set": {"admin_tier": ADMINISTRATION}},
        session=session,
    )
    await patch_one_in_db(
        collection=grants_collection,
        db_filter={"_id": grant["_id"]},
        update={"$set": {"admin_tier": OWNER, "effective_from": now}, "$unset": {"owner_from": ""}},
        expected_version=None,
        session=session,
        return_document=ReturnDocument.BEFORE,
    )
    await record_act(
        collection=grants_collection,
        action="grant.handover_completed",
        by=ACT_BY_SYSTEM,
        record_id=grant["_id"],
        label=str(grant["address"]),
        session=session,
    )
    await owe_in_session(
        [compose_notice(grant_id=grant["_id"], change="handover", stage="completed", address=str(grant["address"]))],
        outbox_collection=outbox_collection,
        grants_collection=grants_collection,
        now=now,
        session=session,
    )
