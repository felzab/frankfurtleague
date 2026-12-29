from collections.abc import Mapping
from typing import Any

from fastapi import APIRouter, status
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.account.schemas import (
    FLAccountAddressChangeOpen,
    FLAccountAddressChangeResponse,
    FLAccountEinwilligungenResponse,
)
from app.api.account.services import (
    build_account_pupil_pipeline,
    build_account_schiedsrichter_pipeline,
    build_self_bewerbung_pipeline,
    build_self_registrierung_pipeline,
    build_self_seat_pipeline,
    compose_bewerbung_seats_self,
    compose_registrierungen_self,
    compose_schiedsrichter_account,
    compose_seats_self,
    compose_spieler_account,
)
from app.api.address_change.crud import (
    Holdings,
    address_taken,
    move_the_address_in_session,
    read_the_holdings,
    replace_the_live_change_in_session,
)
from app.api.address_change.services import (
    build_address_filter,
    find_nothing_refusal,
    find_taken_refusal,
    find_unchanged_refusal,
    is_expired,
    masked_address,
    stored_instant,
    waits_on,
)
from app.api.identity.crud import roles_from
from app.api.identity.lookup import MoveHandles, SubjectLookup
from app.api.identity.services import is_own_schiedsrichter, is_own_spieler, may_grant_on_schiedsrichter
from app.core.concurrency import concurrently
from app.core.crud import aggregate_many_from_db, refuse, refuse_faults
from app.core.dependencies import (
    AddressChangeReadCollection,
    DBClient,
    GermanyNow,
)
from app.core.routing import SAFE_WHEN, DryRun
from app.core.security import PERSON_TIER, PersonIdentifier
from app.core.transactions import transact
from app.shared.schemas.kontakt import FLEmailPayload

router = APIRouter(
    prefix="/account",
    dependencies=PERSON_TIER,
)


@router.get("/einwilligungen", summary="A signed-in person's own consent records")
async def get_einwilligungen(
    identifier: PersonIdentifier,
    records: SubjectLookup,
) -> FLAccountEinwilligungenResponse:
    """Every confirmed consent record the signed-in address holds, pending applications and registrations as withdraw-only.

    An address holding nothing is answered empty, never refused, and retired and past records are served too, so a
    withdrawal stays open wherever a consent stands.
    """

    # No snapshot: a press sends the choices its person moved alone, so a read a write tore grants nothing.
    pupils, schiedsrichter, seat_rows, bewerbung_rows, registrierung_rows = await concurrently(
        aggregate_many_from_db(collection=records.spieler_collection, pipeline=build_account_pupil_pipeline(identifier)),
        aggregate_many_from_db(collection=records.schiedsrichter_collection, pipeline=build_account_schiedsrichter_pipeline(identifier)),
        aggregate_many_from_db(collection=records.saison_teams_collection, pipeline=build_self_seat_pipeline(identifier)),
        aggregate_many_from_db(collection=records.bewerbungen_collection, pipeline=build_self_bewerbung_pipeline(identifier)),
        aggregate_many_from_db(collection=records.registrierungen_collection, pipeline=build_self_registrierung_pipeline(identifier)),
    )

    # From the rows read above, which the subject's own selections choose: a second read would answer the same.
    subject = roles_from(identifier, seat_rows=seat_rows, schiedsrichter_rows=schiedsrichter, pupil_rows=pupils)
    teams = {team["_id"]: team for row in registrierung_rows for team in row["teams"]}

    pupil = next((row for row in pupils if is_own_spieler(row)), None)

    return FLAccountEinwilligungenResponse.model_validate(
        {
            "spieler": None if pupil is None else compose_spieler_account(pupil),
            "schiedsrichter": [
                compose_schiedsrichter_account(row, givable=may_grant_on_schiedsrichter(subject, row["_id"]))
                for row in schiedsrichter
                if is_own_schiedsrichter(row, identifier)
            ],
            "seats": compose_seats_self(seat_rows, identifier, seats_with_panel=subject.seats),
            "bewerbungen": compose_bewerbung_seats_self(bewerbung_rows, identifier),
            "registrierungen": compose_registrierungen_self(registrierung_rows, identifier, teams=teams),
        }
    )


@router.get("/address_change", summary="The address change an administrator started for a signed-in person")
async def get_address_change(
    identifier: PersonIdentifier,
    address_changes_collection: AddressChangeReadCollection,
    germany_now: GermanyNow,
) -> FLAccountAddressChangeResponse:
    """The change an administrator started for the signed-in address, its new address masked; null where none runs."""

    record: Mapping[str, Any] | None = await address_changes_collection.find_one(build_address_filter(identifier))
    # A lapsed one is over for its person before the hourly pass ends it.
    if record is None or is_expired(record, now=germany_now):
        return FLAccountAddressChangeResponse(open=None)

    return FLAccountAddressChangeResponse(
        open=FLAccountAddressChangeOpen(
            email=masked_address(str(record["email"])),
            waits_on=waits_on(record),
            valid_until=stored_instant(record.get("valid_until")),
            effective_from=stored_instant(record.get("effective_from")),
        )
    )


@router.post(
    "/address_change",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Move a signed-in person to a new address",
    openapi_extra=SAFE_WHEN,
)
async def post_address_change(
    identifier: PersonIdentifier,
    address_change_data: FLEmailPayload,
    collections: MoveHandles,
    db: DBClient,
    germany_now: GermanyNow,
    dry_run: DryRun = False,
) -> None:
    """Move everything the signed-in address holds to a new one at once, ending any change an administrator started for it.

    The caller has proved both mailboxes by a code sent to each. A `dry_run` writes nothing and leaves out whether the new
    address is taken, which only its proven mailbox may learn.
    """

    email = address_change_data.email
    records, grants_collection = collections.records, collections.grants_collection

    async def judge(session: AsyncClientSession) -> Holdings:
        holdings = await read_the_holdings(identifier, records=records, grants_collection=grants_collection, session=session)
        refuse(find_nothing_refusal(empty=holdings.empty))
        refuse_faults(find_unchanged_refusal(address=identifier, folded=email))
        return holdings

    if dry_run:
        # Opened here as `get_snapshot_session` opens one, not declared: the person's tier opens no snapshot, and the dry
        # run alone reads outside a transaction.
        async with db.start_session(snapshot=True) as session:
            await judge(session)
        return

    async def move(session: AsyncClientSession) -> None:
        holdings = await judge(session)
        refuse_faults(
            find_taken_refusal(taken=await address_taken(email, records=records, grants_collection=grants_collection, session=session))
        )
        # A sign-in at the address on file proves that mailbox is not lost.
        await replace_the_live_change_in_session(
            identifier,
            address_changes_collection=collections.address_changes_collection,
            grants_collection=grants_collection,
            outbox_collection=collections.outbox_collection,
            now=germany_now,
            session=session,
        )
        await move_the_address_in_session(holdings, new_address=email, by=email, collections=collections, now=germany_now, session=session)

    await transact(db, move)
