from collections.abc import Mapping
from typing import Any

from fastapi import APIRouter, Response, status
from pymongo import ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.grants.guard import ADMIN_TIER
from app.api.outbox.crud import delivery_of
from app.api.outbox.schemas import FLOutboxReference
from app.api.schiedsrichter.crud import judge_the_club, owe_the_confirmation, pull_team_offer
from app.api.schiedsrichter.schemas import (
    FLPatchSchiedsrichterPayload,
    FLPatchSchiedsrichterResponse,
    FLPostSchiedsrichterPayload,
    FLPostSchiedsrichterResponse,
    FLSchiedsrichterAdmin,
    FLSchiedsrichterAdminRow,
    FLSchiedsrichterListResponse,
    FLSchiedsrichterMint,
    FLSchiedsrichterReactivateResponse,
    FLSchiedsrichterSingleResponse,
)
from app.api.schiedsrichter.services import (
    ADMIN_NAME_ORDER,
    ADMIN_NAME_STAGE,
    ADMIN_ROW_FIELDS,
    EINWILLIGUNG_FIELD,
    INVITE_FIELDS,
    build_held_address_filter,
    build_unplayed_assignment_filter,
    compose_admin,
    compose_correction_update,
    compose_entry,
    compose_look_update,
    compose_mint_update,
    find_already_answered_refusal,
    find_confirmed_address_refusal,
    find_held_address_refusal,
    find_missing_address_refusal,
    find_name_refusals,
    find_retired_refusal,
    find_schiedsrichter_retire_refusal,
    owes_reactivation_mint,
)
from app.api.spiele.schemas import FLSpielJoinedAdmin
from app.api.spiele.services import build_spiele_pipeline
from app.core.collections import Collection
from app.core.concurrency import concurrently
from app.core.crud import (
    GERMAN_COLLATION,
    VERSION_FIELD,
    aggregate_many_from_db,
    find_stale_save_refusal,
    insert_live,
    patch_one_in_db,
    pull_one_from_db,
    pull_whole_from_db,
    refuse,
    refuse_faults,
    set_inactive_since,
)
from app.core.dependencies import (
    DBClient,
    GermanDay,
    GermanyNow,
    OutboxCollection,
    OutboxReadCollection,
    SchiedsrichterCollection,
    SchiedsrichterReadCollection,
    SnapshotSession,
    SpieleCollection,
    SpieleReadCollection,
    TeamsCollection,
    TeamsReadCollection,
)
from app.core.exceptions import DocumentNotFoundError
from app.core.recording import record_act
from app.core.routing import DRY_RUN_PASSED, SAFE_WHEN, DryRun, by_id, dry_run_passed
from app.core.security import ActorEmail
from app.core.transactions import transact
from app.shared.links import confirmation_deadline_from
from app.shared.schemas.custom import CustomObjectId

# Admin-guarded, not base: a referee's contact details and club are admin-tier, as every person's are, and so is the
# fee, which is money.
router = APIRouter(
    prefix="/schiedsrichter",
    dependencies=ADMIN_TIER,
)


@router.get("", summary="List Schiedsrichter")
async def get_schiedsrichter(
    schiedsrichter_collection: SchiedsrichterReadCollection,
    teams_collection: TeamsReadCollection,
    today: GermanDay,
) -> FLSchiedsrichterListResponse:
    """Every referee in name order, retired ones included, each with where their entry stands today, and the clubs the create dialog offers.

    The list is the one way into a retired referee's page, and a played match still names them.
    """

    schiedsrichter_raw, teams = await concurrently(
        aggregate_many_from_db(
            collection=schiedsrichter_collection,
            pipeline=[ADMIN_NAME_STAGE, {"$project": dict(ADMIN_ROW_FIELDS)}, ADMIN_NAME_ORDER],
            collation=GERMAN_COLLATION,
        ),
        pull_team_offer(teams_collection=teams_collection, own_team_id=None),
    )

    return FLSchiedsrichterListResponse(
        schiedsrichter=[FLSchiedsrichterAdminRow.model_validate(compose_admin(row, today=today)) for row in schiedsrichter_raw],
        teams=teams,
    )


@router.get(
    by_id("schiedsrichter_id"),
    summary="One Schiedsrichter",
)
async def get_schiedsrichter_by_id(
    schiedsrichter_id: CustomObjectId,
    schiedsrichter_collection: SchiedsrichterReadCollection,
    outbox_collection: OutboxReadCollection,
    spiele_collection: SpieleReadCollection,
    teams_collection: TeamsReadCollection,
    today: GermanDay,
) -> FLSchiedsrichterSingleResponse:
    """One referee, a retired one included, with where their entry stands today and the fixtures still to come that book them.

    Beside them, what became of their last confirmation mail, and the clubs the editor offers. An erased referee's id
    answers 404.
    """

    found = await aggregate_many_from_db(
        collection=schiedsrichter_collection, pipeline=[{"$match": {"_id": schiedsrichter_id}}, ADMIN_NAME_STAGE], limit=1
    )
    if not found:
        raise DocumentNotFoundError()
    [schiedsrichter_raw] = found
    delivery, bookings, teams = await concurrently(
        delivery_of(
            outbox_collection=outbox_collection,
            reference=FLOutboxReference(collection=Collection.SCHIEDSRICHTER, id=schiedsrichter_raw["_id"], seat=None),
        ),
        # The retirement's own filter, so the page locks „Stilllegen“ exactly where the press would be refused.
        aggregate_many_from_db(
            collection=spiele_collection,
            pipeline=build_spiele_pipeline(build_unplayed_assignment_filter(schiedsrichter_id), sort_by=[("saison_id", 1), ("spiel_nr", 1)]),
        ),
        pull_team_offer(teams_collection=teams_collection, own_team_id=schiedsrichter_raw.get("team_id")),
    )

    return FLSchiedsrichterSingleResponse(
        schiedsrichter=FLSchiedsrichterAdmin.model_validate(compose_admin(schiedsrichter_raw, today=today)),
        delivery=delivery,
        bookings=[FLSpielJoinedAdmin.model_validate(row) for row in bookings],
        teams=teams,
    )


@router.post(
    "",
    status_code=201,
    summary="Create a Schiedsrichter",
    response_model=FLPostSchiedsrichterResponse,
    openapi_extra=SAFE_WHEN,
    responses=DRY_RUN_PASSED,
)
async def post_schiedsrichter(
    schiedsrichter_data: FLPostSchiedsrichterPayload,
    schiedsrichter_collection: SchiedsrichterCollection,
    teams_collection: TeamsCollection,
    outbox_collection: OutboxCollection,
    db: DBClient,
    session: SnapshotSession,
    today: GermanDay,
    germany_now: GermanyNow,
    dry_run: DryRun = False,
) -> FLPostSchiedsrichterResponse | Response:
    """Create a referee by their address and owe them their confirmation link, answering the address it goes to.

    Entering a referee is the invitation itself, so no referee stands unasked, and the referee gives their name and
    telephone number by answering it; an address a live referee holds is refused, and a `team_id` naming no club answers
    404. A `dry_run` is refused as the create would be, and answers 204 and writes nothing where it would land.
    """

    email = schiedsrichter_data.email

    async def judge(session: AsyncClientSession) -> None:
        # Every refusal of the create, in its transaction or the dry run's snapshot alike.
        held = await schiedsrichter_collection.count_documents(build_held_address_filter(email), limit=1, session=session)
        refuse_faults(find_held_address_refusal(held=held > 0, path=("email",)))
        await judge_the_club(teams_collection=teams_collection, team_id=schiedsrichter_data.team_id, session=session)

    if dry_run:
        await judge(session)
        return dry_run_passed()

    async def judge_and_create(session: AsyncClientSession) -> None:
        # Two creates of one address meet at `uniq_schiedsrichter_live_email` as a write conflict, and the retried one is
        # refused here.
        await judge(session)

        created = await insert_live(
            collection=schiedsrichter_collection,
            document={
                **schiedsrichter_data.model_dump(context={"keep_oid": True}, include={"team_id", "default_payment"}),
                # The league's own entry, whatever club the referee belongs to.
                "entered_by_team_id": None,
                **compose_entry(email=email, today=today),
            },
            session=session,
        )
        await record_act(collection=schiedsrichter_collection, action="schiedsrichter.created", record_id=created.inserted_id, session=session)
        await owe_the_confirmation(
            outbox_collection=outbox_collection,
            schiedsrichter_id=created.inserted_id,
            email=email,
            deadline=confirmation_deadline_from(today=today),
            version=0,
            now=germany_now,
            session=session,
        )

    # One transaction over the judgement, the insert and the mail: a row written outside it would stand with a link
    # owed that an administrator was then told had been refused.
    await transact(db, judge_and_create)

    return FLPostSchiedsrichterResponse(confirmation=FLSchiedsrichterMint(email=email))


@router.patch(
    by_id("schiedsrichter_id"),
    summary="Update a Schiedsrichter",
    response_model=FLPatchSchiedsrichterResponse,
    openapi_extra=SAFE_WHEN,
    responses=DRY_RUN_PASSED,
)
async def patch_schiedsrichter(
    schiedsrichter_id: CustomObjectId,
    schiedsrichter_data: FLPatchSchiedsrichterPayload,
    schiedsrichter_collection: SchiedsrichterCollection,
    teams_collection: TeamsCollection,
    outbox_collection: OutboxCollection,
    db: DBClient,
    session: SnapshotSession,
    today: GermanDay,
    germany_now: GermanyNow,
    operator: ActorEmail,
    dry_run: DryRun = False,
) -> FLPatchSchiedsrichterResponse | Response:
    """Update a referee on the `version` the editor was served, answering the version stored.

    A corrected address on an unconfirmed referee retires their link and owes a fresh one, named in `confirmation`, and a
    confirmed referee's address moves only through an address change, and an address another live referee holds is
    refused; the names are the referee's own, so a save holds
    none before their confirmation and both after it. A save moving the licence's day records who looked and when, and a
    `team_id` naming no club answers 404. A `dry_run` is refused as the update would be, and answers 204 and writes
    nothing where it would land.
    """

    payload = schiedsrichter_data.model_dump(context={"keep_oid": True}, exclude={"version"})
    email = schiedsrichter_data.kontakt.email

    async def judge(session: AsyncClientSession) -> Mapping[str, Any]:
        # Every refusal of the update, in its transaction or the dry run's snapshot alike.
        stored = await pull_one_from_db(
            collection=schiedsrichter_collection,
            db_filter={"_id": schiedsrichter_id},
            projection={"kontakt.email": 1, EINWILLIGUNG_FIELD: 1, "inactive_since": 1, "schein_expires_on": 1, VERSION_FIELD: 1},
            session=session,
        )
        # Read as well as filtered on: a dry run patches nothing for the version to refuse, and the patch's filter still
        # refuses a write racing past this read.
        refuse(find_stale_save_refusal(stored, version=schiedsrichter_data.version))
        refuse(find_confirmed_address_refusal(stored=stored, payload_email=email))
        # A live row alone: a retired one holds no place, and its reactivation is judged again.
        if stored.get("inactive_since") is None:
            held = await schiedsrichter_collection.count_documents(
                build_held_address_filter(email, excluding_id=schiedsrichter_id), limit=1, session=session
            )
            refuse_faults(find_held_address_refusal(held=held > 0, path=("kontakt", "email")))
        refuse_faults(find_name_refusals(stored=stored, first_name=schiedsrichter_data.first_name, last_name=schiedsrichter_data.last_name))
        await judge_the_club(teams_collection=teams_collection, team_id=schiedsrichter_data.team_id, session=session)
        return stored

    if dry_run:
        await judge(session)
        return dry_run_passed()

    async def correct_and_ask(session: AsyncClientSession) -> tuple[FLPatchSchiedsrichterResponse, bool]:
        # A fixture names the referee by id and reads the name at its own read, so nothing else is written; each
        # fixture keeps the `payment` agreed for it.
        stored = await judge(session)
        looked = compose_look_update(stored=stored, schein_expires_on=schiedsrichter_data.schein_expires_on, by=operator, now=germany_now)
        update, minted = compose_correction_update(stored=stored, payload={**payload, **looked}, payload_email=email, today=today)

        updated_document_raw = await patch_one_in_db(
            collection=schiedsrichter_collection,
            db_filter={"_id": schiedsrichter_id},
            update=update,
            expected_version=schiedsrichter_data.version,
            session=session,
            return_document=ReturnDocument.AFTER,
        )
        version = updated_document_raw[VERSION_FIELD]
        await record_act(collection=schiedsrichter_collection, action="schiedsrichter.changed", record_id=schiedsrichter_id, session=session)
        if minted:
            # The corrected address this transaction wrote, never the stored one it replaced: mailing the link to the
            # address the save moved away from is the defect the fresh link exists to end.
            await owe_the_confirmation(
                outbox_collection=outbox_collection,
                schiedsrichter_id=schiedsrichter_id,
                email=email,
                deadline=confirmation_deadline_from(today=today),
                version=version,
                now=germany_now,
                session=session,
            )

        return FLPatchSchiedsrichterResponse(version=version), minted

    # One transaction: a save storing a corrected address without the link it owes, or owing one the save rolled
    # back, mails the wrong mailbox.
    answer, re_minted = await transact(db, correct_and_ask)

    if re_minted:
        answer.confirmation = FLSchiedsrichterMint(email=email)

    return answer


@router.delete(
    by_id("schiedsrichter_id"),
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Deactivate a Schiedsrichter (soft delete)",
)
async def delete_schiedsrichter(
    schiedsrichter_id: CustomObjectId,
    schiedsrichter_collection: SchiedsrichterCollection,
    spiele_collection: SpieleCollection,
    db: DBClient,
    today: GermanDay,
) -> None:
    """Deactivate a referee, who stays on record because a played match names them by id.

    Refused while a fixture still to be played books them.
    """

    async def retire_the_schiedsrichter(session: AsyncClientSession) -> None:
        # The row first: judging the fixtures of an id no row holds would answer 409 for a row the API says is not
        # there.
        await pull_one_from_db(
            collection=schiedsrichter_collection,
            db_filter={"_id": schiedsrichter_id},
            projection={"_id": 1},
            session=session,
        )

        assigned = await pull_whole_from_db(
            collection=spiele_collection,
            db_filter=build_unplayed_assignment_filter(schiedsrichter_id),
            projection={"spiel_nr": 1},
            session=session,
        )
        refuse(find_schiedsrichter_retire_refusal(upcoming_spiel_nrs=sorted(int(row["spiel_nr"]) for row in assigned)))

        retired = await set_inactive_since(
            collection=schiedsrichter_collection,
            db_filter={"_id": schiedsrichter_id},
            # An earlier press's day stands: it is the day a fee is reconciled against.
            when=today,
            session=session,
        )
        if retired is not None:
            await record_act(
                collection=schiedsrichter_collection, action="schiedsrichter.retired", record_id=schiedsrichter_id, session=session
            )

    # The stamp inside the judgement's transaction, so a booking committing after the read of the
    # fixtures conflicts on the referee it anchors rather than landing unseen.
    await transact(db, retire_the_schiedsrichter)


@router.post(
    f"{by_id('schiedsrichter_id')}/reactivate",
    summary="Bring a deactivated Schiedsrichter back",
)
async def reactivate_schiedsrichter(
    schiedsrichter_id: CustomObjectId,
    schiedsrichter_collection: SchiedsrichterCollection,
    outbox_collection: OutboxCollection,
    db: DBClient,
    today: GermanDay,
    germany_now: GermanyNow,
) -> FLSchiedsrichterReactivateResponse:
    """Bring a retired referee back into the picker and every default read, answering where a fresh link goes.

    One who has not answered is owed a fresh link, named in `confirmation`, since a retired referee's save mails nothing;
    one who has answered, holds no address a link can go to, or is back already, is owed none. An address a live referee
    holds since is refused.
    """

    async def reactivate_and_ask(session: AsyncClientSession) -> str | None:
        stored = await pull_one_from_db(
            collection=schiedsrichter_collection,
            db_filter={"_id": schiedsrichter_id},
            projection=dict(INVITE_FIELDS),
            session=session,
        )
        # A second press finds the referee back: nothing moves, so nothing is recorded.
        if stored.get("inactive_since") is None:
            return None

        # The person entered again since the retirement: bringing this row back would store them twice.
        held = await schiedsrichter_collection.count_documents(
            build_held_address_filter(stored["kontakt"]["email"], excluding_id=schiedsrichter_id), limit=1, session=session
        )
        refuse_faults(find_held_address_refusal(held=held > 0, path=("kontakt", "email")))

        email = stored["kontakt"]["email"] if owes_reactivation_mint(stored=stored) else None

        # One write, the mint riding the revival's `$set`: the press is one action.
        minted = compose_mint_update(today=today) if email is not None else {}
        updated = await patch_one_in_db(
            collection=schiedsrichter_collection,
            db_filter={"_id": schiedsrichter_id},
            update={"$set": {"inactive_since": None, **minted}},
            session=session,
            expected_version=None,
            return_document=ReturnDocument.AFTER,
        )
        await record_act(
            collection=schiedsrichter_collection, action="schiedsrichter.reactivated", record_id=schiedsrichter_id, session=session
        )
        if email is not None:
            await owe_the_confirmation(
                outbox_collection=outbox_collection,
                schiedsrichter_id=updated["_id"],
                email=email,
                deadline=confirmation_deadline_from(today=today),
                version=updated[VERSION_FIELD],
                now=germany_now,
                session=session,
            )

        return email

    # One transaction, so a row never comes back without the link it was owed, answering the address read in-session above
    # and never the page's, which a save in between would leave naming the previous mailbox.
    minted_for = await transact(db, reactivate_and_ask)

    return FLSchiedsrichterReactivateResponse(confirmation=None if minted_for is None else FLSchiedsrichterMint(email=minted_for))


@router.post(
    f"{by_id('schiedsrichter_id')}/confirmation/resend",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Send a Schiedsrichter a fresh confirmation link",
)
async def resend_confirmation(
    schiedsrichter_id: CustomObjectId,
    schiedsrichter_collection: SchiedsrichterCollection,
    outbox_collection: OutboxCollection,
    db: DBClient,
    today: GermanDay,
    germany_now: GermanyNow,
) -> None:
    """Owe this referee a fresh confirmation link, which the Postausgang mints and mails, to the address they hold.

    The previous link stops working at once and the deadline restarts from today; a referee who has already answered is
    refused, since the new link could never be spent.
    """

    async def judge_and_mint(session: AsyncClientSession) -> None:
        stored = await pull_one_from_db(
            collection=schiedsrichter_collection,
            db_filter={"_id": schiedsrichter_id},
            projection=dict(INVITE_FIELDS),
            session=session,
        )

        refuse(find_retired_refusal(inactive_since=stored.get("inactive_since")))
        refuse(find_already_answered_refusal(einwilligung=stored.get(EINWILLIGUNG_FIELD)))

        email = stored["kontakt"]["email"]
        refuse(find_missing_address_refusal(email=email))

        updated = await patch_one_in_db(
            collection=schiedsrichter_collection,
            db_filter={"_id": schiedsrichter_id},
            update={"$set": compose_mint_update(today=today)},
            session=session,
            expected_version=None,
            return_document=ReturnDocument.AFTER,
        )
        # The address read in-session above, never one the caller read before this request: a save moving it in between
        # would otherwise send the link to the previous mailbox.
        await owe_the_confirmation(
            outbox_collection=outbox_collection,
            schiedsrichter_id=updated["_id"],
            email=str(email),
            deadline=confirmation_deadline_from(today=today),
            version=updated[VERSION_FIELD],
            now=germany_now,
            session=session,
        )

    await transact(db, judge_and_mint)
