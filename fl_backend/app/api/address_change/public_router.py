from collections.abc import Mapping
from datetime import datetime
from typing import Any

from fastapi import APIRouter, status
from pymongo import ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.address_change.crud import (
    end_the_change_in_session,
    judge_the_effect_in_session,
    owe_the_refusal_notice_in_session,
    read_the_holdings,
    refusal_of,
    tell_the_holders_in_session,
    tell_the_holders_of_the_end_in_session,
)
from app.api.address_change.schemas import (
    FLAddressChangeAnswerPayload,
    FLAddressChangeAnswerResponse,
    FLAddressChangeViewEnded,
    FLAddressChangeViewNew,
    FLAddressChangeViewPrevious,
    FLAddressChangeViewResponse,
)
from app.api.address_change.services import (
    build_either_link_filter,
    build_open_link_terms,
    compose_confirmation_update,
    find_ended_refusal,
    find_nothing_refusal,
    find_unknown_refusal,
    is_expired,
    masked_address,
    new_state,
    side_of,
    stored_instant,
)
from app.api.identity.lookup import MoveHandles, SubjectLookup
from app.core.clock import german_day
from app.core.crud import patch_one_in_db, refuse
from app.core.dependencies import (
    AddressChangeCollection,
    AddressChangeReadCollection,
    DBClient,
    GermanyNow,
    GrantsCollection,
    GrantsReadCollection,
    OutboxCollection,
)
from app.core.recording import ACT_BY_SYSTEM, record_act
from app.core.routing import SAFE
from app.core.security import BASE_TIER
from app.core.transactions import transact
from app.shared.schemas.confirmation import FLTokenPayload
from app.shared.tokens import hash_token

# The token is the whole credential, so these endpoints are base-tier.
router = APIRouter(
    prefix="/address_change/confirmation",
    dependencies=BASE_TIER,
)

# What a link's view reads: the addresses for the judgement alone, and the new link's hashes, which say
# which of the two links a token is.
_FIELDS: Mapping[str, int] = {
    "address": 1,
    "email": 1,
    "valid_until": 1,
    "confirmed_at": 1,
    "effective_from": 1,
    "ended": 1,
    "token_hashes": 1,
}


def _day_of(moment: datetime | None) -> str | None:
    return None if moment is None else german_day(moment)


# A POST that reads, so the token travels in a body and never in a second URL.
@router.post(
    "/view",
    summary="What one address link opens",
    openapi_extra=SAFE,
)
async def get_address_change_view(
    view_data: FLTokenPayload,
    address_changes_collection: AddressChangeReadCollection,
    records: SubjectLookup,
    grants_collection: GrantsReadCollection,
    germany_now: GermanyNow,
) -> FLAddressChangeViewResponse:
    """What this token opens: the new mailbox's link, the link the address on file was mailed, or how either's change ended.

    Each side is served in the state its press would meet, and an ended change's links answer for as long as its record
    is kept.
    """

    token_hash = hash_token(view_data.token)
    # `find_one` rather than `pull_one_from_db`: a miss is this endpoint's own refusal, never a 404.
    record = await address_changes_collection.find_one(build_either_link_filter(token_hash), projection=dict(_FIELDS))
    refuse(find_unknown_refusal(found=record is not None))
    assert record is not None
    side = side_of(record, token_hash)
    confirmed_at = stored_instant(record.get("confirmed_at"))

    ended = record.get("ended")
    if isinstance(ended, Mapping):
        ended_at = stored_instant(ended["at"])
        assert ended_at is not None
        return FLAddressChangeViewEnded(
            side=side,
            state="ended",
            kind=ended["kind"],
            ended_on=german_day(ended_at),
            confirmed_on=_day_of(confirmed_at) if side == "new" else None,
        )

    effective_from = stored_instant(record.get("effective_from"))
    if side == "previous":
        return FLAddressChangeViewPrevious(
            side="previous", state="open", effective_from=effective_from, email=masked_address(str(record["email"]))
        )

    not_confirmable = False
    if record.get("confirmed_at") is None:
        # Every judgement the press makes, read here too, so the page never offers a confirmation the press refuses.
        holdings = await read_the_holdings(str(record["address"]), records=records, grants_collection=grants_collection, session=None)
        verdict = await judge_the_effect_in_session(
            record=record,
            holdings=holdings,
            records=records,
            grants_collection=grants_collection,
            expired=False,
            session=None,
        )
        # An address left holding nothing to move too: the press refuses `address_change_nothing`, and the link lapses.
        not_confirmable = verdict.cause is not None or verdict.empty

    state = new_state(record, now=germany_now, not_confirmable=not_confirmable)

    return FLAddressChangeViewNew(
        side="new",
        state=state,
        effective_from=effective_from,
        email=str(record["email"]) if state == "valid" else None,
        confirmed_on=_day_of(confirmed_at),
    )


@router.post(
    "",
    summary="Confirm or decline a pending address",
)
async def post_address_change_answer(
    answer_data: FLAddressChangeAnswerPayload,
    collections: MoveHandles,
    db: DBClient,
    germany_now: GermanyNow,
) -> FLAddressChangeAnswerResponse:
    """Record whether the mailbox this link was sent to is the person's: `confirmed` confirms it, `declined` ends the change.

    A confirmed change takes effect once its waiting period ends, at `effective_from`; the address on file's link only stops it.
    """

    token_hash = hash_token(answer_data.token)

    async def answer_the_link(session: AsyncClientSession) -> FLAddressChangeAnswerResponse:
        """A second press meets the spent link and is refused rather than writing twice."""

        record = await collections.address_changes_collection.find_one({"token_hashes": token_hash}, session=session)
        refuse(find_unknown_refusal(found=record is not None))
        assert record is not None
        refuse(find_ended_refusal(is_open=record.get("ended") is None and record.get("confirmed_at") is None))
        db_filter = {"_id": record["_id"], **build_open_link_terms(token_hash)}

        # A decline is refused none of the judgements below: it removes an address nobody proved.
        if answer_data.answer == "declined":
            await end_the_change_in_session(
                address_changes_collection=collections.address_changes_collection,
                db_filter=db_filter,
                kind="declined",
                now=germany_now,
                session=session,
            )
            return FLAddressChangeAnswerResponse(answer="declined", effective_from=None)

        holdings = await read_the_holdings(
            str(record["address"]), records=collections.records, grants_collection=collections.grants_collection, session=session
        )
        verdict = await judge_the_effect_in_session(
            record=record,
            holdings=holdings,
            records=collections.records,
            grants_collection=collections.grants_collection,
            expired=is_expired(record, now=germany_now),
            session=session,
        )
        refuse(refusal_of(verdict.cause))
        # Refused rather than ended, so this 409 keeps its code's published promise: the hourly pass ends the change as its link lapses.
        refuse(find_nothing_refusal(empty=verdict.empty))

        confirmed: Mapping[str, Any] = await patch_one_in_db(
            collection=collections.address_changes_collection,
            db_filter=db_filter,
            update=compose_confirmation_update(now=germany_now),
            session=session,
            expected_version=None,
            return_document=ReturnDocument.AFTER,
        )
        effective_from = stored_instant(confirmed["effective_from"])
        if holdings.grant is not None:
            await record_act(
                collection=collections.address_changes_collection,
                action="grant.address_change_started",
                by=ACT_BY_SYSTEM,
                record_id=record["_id"],
                label=holdings.identifier,
                session=session,
            )
            await tell_the_holders_in_session(
                record,
                stage="started",
                effective_from=effective_from,
                grants_collection=collections.grants_collection,
                outbox_collection=collections.outbox_collection,
                now=germany_now,
                session=session,
            )

        return FLAddressChangeAnswerResponse(answer="confirmed", effective_from=effective_from)

    return await transact(db, answer_the_link)


@router.post(
    "/stop",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Stop a pending address change",
)
async def post_address_change_stop(
    stop_data: FLTokenPayload,
    address_changes_collection: AddressChangeCollection,
    grants_collection: GrantsCollection,
    outbox_collection: OutboxCollection,
    db: DBClient,
    germany_now: GermanyNow,
) -> None:
    """Stop the change the address on file was mailed about, its new address going, at any time until the change ends."""

    stop_hash = hash_token(stop_data.token)

    async def stop_the_change(session: AsyncClientSession) -> None:
        record = await address_changes_collection.find_one({"stop.token_hashes": stop_hash}, session=session)
        refuse(find_unknown_refusal(found=record is not None))
        assert record is not None
        refuse(find_ended_refusal(is_open=record.get("ended") is None))
        # A stop hands nothing over, so no deadline refuses it.
        await end_the_change_in_session(
            address_changes_collection=address_changes_collection,
            db_filter={"_id": record["_id"]},
            kind="stopped",
            now=germany_now,
            session=session,
        )
        # An address still unproven may be a stranger's, and waits for nothing.
        if record.get("confirmed_at") is not None:
            await owe_the_refusal_notice_in_session(record, outbox_collection=outbox_collection, now=germany_now, session=session)
        await tell_the_holders_of_the_end_in_session(
            record,
            grants_collection=grants_collection,
            outbox_collection=outbox_collection,
            now=germany_now,
            session=session,
        )
        await record_act(
            collection=address_changes_collection,
            action="address_change.stopped",
            # The link alone stopped it, which says nothing of who opened it.
            by=ACT_BY_SYSTEM,
            record_id=record["_id"],
            session=session,
        )

    await transact(db, stop_the_change)
