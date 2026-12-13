from fastapi import APIRouter, status
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.account.services import find_own_entry_refusal, press_own_einwilligung
from app.api.identity.crud import refuse_without_a_seat, roles_of
from app.api.identity.lookup import SubjectLookup
from app.api.identity.services import is_own_schiedsrichter, may_grant_on_schiedsrichter
from app.api.saisons.schemas import FLOwnSaisonsResponse
from app.api.schiedsrichter.crud import owe_the_confirmation
from app.api.schiedsrichter.schemas import (
    FLPostClubSchiedsrichterPayload,
    FLPostSchiedsrichterResponse,
    FLSchiedsrichterMint,
    FLSchiedsrichterSpieleResponse,
)
from app.api.schiedsrichter.services import (
    EINWILLIGUNG_FIELD,
    build_held_address_filter,
    build_self_saisons_pipeline,
    build_self_schiedsrichter_filter,
    build_self_spiele_pipeline,
    compose_entry,
    compose_self_spiel,
    find_held_address_refusal,
)
from app.core.collections import Collection
from app.core.crud import (
    aggregate_many_from_db,
    insert_live,
    patch_past_the_version_in_db,
    refuse,
    refuse_faults,
)
from app.core.dependencies import (
    DBClient,
    GermanDay,
    GermanyNow,
    OutboxCollection,
    SchiedsrichterCollection,
    SnapshotSession,
    SpieleReadCollection,
)
from app.core.recording import ACT_BY_KONTAKT, record_act, seat_team_name
from app.core.routing import by_id
from app.core.security import PERSON_TIER, PersonIdentifier
from app.core.transactions import transact
from app.shared.links import confirmation_deadline_from
from app.shared.schemas.custom import CustomObjectId
from app.shared.schemas.einwilligung import FLSchiedsrichterAccountEinwilligungPayload

router = APIRouter(
    prefix="/schiedsrichter",
    dependencies=PERSON_TIER,
)


@router.patch(
    f"{by_id('schiedsrichter_id')}/einwilligung",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Change a signed-in referee's own publication and media consent",
)
async def patch_einwilligung(
    schiedsrichter_id: CustomObjectId,
    einwilligung_data: FLSchiedsrichterAccountEinwilligungPayload,
    identifier: PersonIdentifier,
    schiedsrichter_collection: SchiedsrichterCollection,
    records: SubjectLookup,
    db: DBClient,
    germany_now: GermanyNow,
) -> None:
    """Set the two choices of one of the signed-in referee's own consent records: the publication scope and the media consent.

    The public fixture list reads the scope off this row, so the caller drops its cached copy after a successful answer.
    """

    async def may_give(session: AsyncClientSession) -> bool:
        return may_grant_on_schiedsrichter(await roles_of(identifier, records, session=session), schiedsrichter_id)

    await press_own_einwilligung(
        einwilligung_data=einwilligung_data,
        kind=Collection.SCHIEDSRICHTER,
        collection=schiedsrichter_collection,
        own_entry=build_self_schiedsrichter_filter(identifier, schiedsrichter_id=schiedsrichter_id),
        projection={"kontakt.email": 1, EINWILLIGUNG_FIELD: 1},
        # The fold decides: the filter's pattern is the wider rule.
        owns=lambda row: is_own_schiedsrichter(row, identifier),
        may_give=may_give,
        # Past the record's `version`: the consent is no field the editor saves, and the press's read, in its
        # transaction, is what a second press is judged on.
        write=patch_past_the_version_in_db,
        db=db,
        now=germany_now,
    )


@router.post(
    f"/teams{by_id('team_id')}/saisons/{{saison_id}}",
    status_code=status.HTTP_201_CREATED,
    summary="Enter a team's own Schiedsrichter as its seat holder",
)
async def post_club_schiedsrichter(
    team_id: CustomObjectId,
    saison_id: str,
    schiedsrichter_data: FLPostClubSchiedsrichterPayload,
    identifier: PersonIdentifier,
    records: SubjectLookup,
    schiedsrichter_collection: SchiedsrichterCollection,
    outbox_collection: OutboxCollection,
    db: DBClient,
    today: GermanDay,
    germany_now: GermanyNow,
) -> FLPostSchiedsrichterResponse:
    """Enter a referee of the team by their address and owe them their confirmation link, answering the address it goes to.

    Any contact seat of the team may; an address a live referee holds is refused, the team's own unanswered one included,
    as the league's entry refuses it.
    """

    email = schiedsrichter_data.email

    async def judge_and_enter(session: AsyncClientSession) -> None:
        await refuse_without_a_seat(identifier, records, team_id=team_id, saison_id=saison_id, session=session)

        # Two entries of one address meet at `uniq_schiedsrichter_live_email` as a write conflict, and the retried one is
        # refused here.
        held = await schiedsrichter_collection.count_documents(build_held_address_filter(email), limit=1, session=session)
        refuse_faults(find_held_address_refusal(held=held > 0, path=("email",)))

        created = await insert_live(
            collection=schiedsrichter_collection,
            document={"team_id": team_id, "entered_by_team_id": team_id, "default_payment": None, **compose_entry(email=email, today=today)},
            session=session,
        )
        await record_act(
            collection=schiedsrichter_collection,
            action="schiedsrichter.created",
            by=ACT_BY_KONTAKT,
            team=await seat_team_name(records.saison_teams_collection, team_id=team_id, saison_id=saison_id, session=session),
            record_id=created.inserted_id,
            session=session,
        )
        await owe_the_confirmation(
            outbox_collection=outbox_collection,
            schiedsrichter_id=created.inserted_id,
            email=email,
            deadline=confirmation_deadline_from(today=today),
            version=0,
            now=germany_now,
            session=session,
        )

    # One transaction over the seat, the judgement, the row and the mail: a seat ended or an address taken between the
    # read and the write conflicts rather than landing.
    await transact(db, judge_and_enter)

    return FLPostSchiedsrichterResponse(confirmation=FLSchiedsrichterMint(email=email))


@router.get(
    "/self/saisons/{saison_id}/spiele",
    summary="A signed-in referee's fixtures of one season, one row a fixture",
)
async def get_self_spiele(
    saison_id: str,
    identifier: PersonIdentifier,
    spiele_collection: SpieleReadCollection,
    records: SubjectLookup,
    session: SnapshotSession,
    germany_now: GermanyNow,
) -> FLSchiedsrichterSpieleResponse:
    """Every fixture of this season booked to the signed-in address's live, confirmed referee records, in the order the draw numbered them.

    Nobody's address is served, and no reason an administrator entered.
    """

    # A snapshot, so each fixture is judged against the records, rows and report of one moment; never a transaction,
    # which a read writing nothing has no conflict to retry.
    subject = await roles_of(identifier, records, session=session)
    refuse(find_own_entry_refusal(held=bool(subject.schiedsrichter)))
    spiele = await aggregate_many_from_db(
        collection=spiele_collection,
        pipeline=build_self_spiele_pipeline(
            saison_id=saison_id, schiedsrichter_ids=[record.schiedsrichter_id for record in subject.schiedsrichter]
        ),
        session=session,
    )

    return FLSchiedsrichterSpieleResponse(saison_id=saison_id, spiele=[compose_self_spiel(spiel, now=germany_now) for spiel in spiele])


@router.get("/self/saisons", summary="The seasons a signed-in referee has fixtures in")
async def get_self_saisons(
    identifier: PersonIdentifier,
    spiele_collection: SpieleReadCollection,
    records: SubjectLookup,
    session: SnapshotSession,
) -> FLOwnSaisonsResponse:
    """Every season in which a fixture is booked to one of the signed-in address's live, confirmed referee records, the newest first."""

    subject = await roles_of(identifier, records, session=session)
    refuse(find_own_entry_refusal(held=bool(subject.schiedsrichter)))
    saisons = await aggregate_many_from_db(
        collection=spiele_collection,
        pipeline=build_self_saisons_pipeline([record.schiedsrichter_id for record in subject.schiedsrichter]),
        session=session,
    )

    return FLOwnSaisonsResponse.model_validate({"saisons": saisons})
