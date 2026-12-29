from collections.abc import Mapping, Sequence
from typing import Any

from fastapi import APIRouter, status
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.address_change.services import build_incoming_filter
from app.api.ban_list.crud import find_address_barred_refusal, read_ban_list
from app.api.ban_list.schemas import FLBanListResponse, FLBanListRow, FLPostBanListEntryPayload, FLPostBanListEntryResponse
from app.api.ban_list.services import find_admin_refusal, last_day_of, seat_teams
from app.api.grants.crud import pull_the_list_to_judge, read_grants
from app.api.grants.guard import ADMIN_TIER
from app.api.identity.crud import roles_of
from app.api.identity.lookup import SubjectLookup
from app.api.outbox.schemas import FLBanData
from app.api.outbox.services import OwedMail, enqueue_mails
from app.core.crud import delete_many_from_db, post_one_to_db, refuse_faults
from app.core.dependencies import (
    AddressChangeReadCollection,
    BanListCollection,
    BanListReadCollection,
    DBClient,
    GermanDay,
    GermanyNow,
    GrantsCollection,
    OutboxCollection,
    SnapshotSession,
)
from app.core.exceptions import DocumentNotFoundError
from app.core.recording import record_act
from app.core.routing import SAFE_WHEN, DryRun, by_id
from app.core.transactions import transact
from app.shared.schemas.custom import CustomObjectId

router = APIRouter(
    prefix="/ban_list",
    dependencies=ADMIN_TIER,
)


@router.get("", summary="List the banned addresses")
async def get_ban_list_entries(ban_list_collection: BanListReadCollection) -> FLBanListResponse:
    """Every ban, newest first, with the address, why, since which day and until which."""

    rows = await read_ban_list(ban_list_collection=ban_list_collection)

    return FLBanListResponse(ban_list=[FLBanListRow.model_validate({**row, "last_day": last_day_of(row["created_at"])}) for row in rows])


@router.post(
    "",
    summary="Ban an email address",
    openapi_extra=SAFE_WHEN,
)
async def post_ban_list_entry(
    ban_list_data: FLPostBanListEntryPayload,
    ban_list_collection: BanListCollection,
    grants_collection: GrantsCollection,
    address_changes_collection: AddressChangeReadCollection,
    outbox_collection: OutboxCollection,
    records: SubjectLookup,
    db: DBClient,
    session: SnapshotSession,
    today: GermanDay,
    germany_now: GermanyNow,
    dry_run: DryRun = False,
) -> FLPostBanListEntryResponse:
    """Ban an address: it cannot sign in, and no mail leaves for it but the ban's own notice, sent where `notify` is set.

    The ban runs a fixed number of years, to 31 December, and it and its reason outlive the person's erasure.
    """

    address = str(ban_list_data.email)

    async def judge(grants: Sequence[Mapping[str, Any]], session: AsyncClientSession) -> FLPostBanListEntryResponse:
        holders = [str(grant["address"]) for grant in grants]
        incoming = await address_changes_collection.find_one(
            build_incoming_filter(email=address, holders=holders), projection={"_id": 1}, session=session
        )
        refuse_faults(
            find_admin_refusal(address=address, administrators=holders, incoming=incoming is not None),
            # Read as well as indexed: a dry run inserts nothing for `uniq_ban_list_address` to refuse, and the index
            # still refuses the second of two bans racing past this read.
            await find_address_barred_refusal(ban_list_collection=ban_list_collection, address=address, session=session),
        )

        # The sign-in's own judgement of who holds a seat, so a warning never names a club the address is not mailed for.
        return FLPostBanListEntryResponse(teams=seat_teams((await roles_of(address, records, session=session)).seats))

    if dry_run:
        return await judge(await read_grants(grants_collection=grants_collection, session=session), session)

    async def judge_and_ban(session: AsyncClientSession) -> FLPostBanListEntryResponse:
        # Through the grants' anchor: a grant of this address committing beside this ban writes the
        # same rows, so one of the two retries and meets the other's refusal.
        report = await judge(await pull_the_list_to_judge(grants_collection=grants_collection, session=session), session)

        document: dict[str, Any] = {
            "address": address,
            "ban_reason": ban_list_data.ban_reason,
            "created_at": today,
        }

        created = await post_one_to_db(collection=ban_list_collection, document=document, session=session)
        # No label: the log holds no person's address.
        await record_act(collection=ban_list_collection, action="ban.added", record_id=created.inserted_id, session=session)
        if ban_list_data.notify:
            await enqueue_mails(
                outbox_collection=outbox_collection,
                session=session,
                mails=[
                    OwedMail(
                        key=f"ban/{created.inserted_id}",
                        to=address,
                        data=FLBanData(kind="ban", ban_reason=ban_list_data.ban_reason, last_day=last_day_of(today)),
                    )
                ],
                now=germany_now,
            )

        return report

    return await transact(db, judge_and_ban)


@router.delete(
    by_id("ban_list_entry_id"),
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Lift a ban",
)
async def delete_ban_list_entry(
    ban_list_entry_id: CustomObjectId,
    ban_list_collection: BanListCollection,
    db: DBClient,
) -> None:
    """Lift a ban before it lapses, deleting its row for good."""

    async def lift_the_ban(session: AsyncClientSession) -> None:
        if not (await delete_many_from_db(collection=ban_list_collection, db_filter={"_id": ban_list_entry_id}, session=session)).deleted_count:
            raise DocumentNotFoundError()
        await record_act(collection=ban_list_collection, action="ban.removed", record_id=ban_list_entry_id, session=session)

    await transact(db, lift_the_ban)
