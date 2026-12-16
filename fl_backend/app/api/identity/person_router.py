from fastapi import APIRouter, status
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.account.services import club_named_with, tell_the_holders_of_the_withdrawal_in_session
from app.api.address_change.crud import known_to_the_new_mailbox, others_naming
from app.api.grants.crud import read_grants
from app.api.identity.crud import count_spiele_to_come, ended_by_hand, erase_everything, resolve_subject
from app.api.identity.lookup import ErasureHandles, SubjectLookup
from app.api.identity.schemas import FLAccountErasureViewResponse
from app.api.identity.services import (
    build_live_kader_pipeline,
    build_saison_team_pipeline,
    compose_account_erasure_view,
    find_owner_erasure_refusal,
)
from app.core.crud import aggregate_many_from_db, refuse
from app.core.dependencies import (
    AddressChangeReadCollection,
    DBClient,
    GermanyNow,
    GrantsReadCollection,
    SaisonSpielerReadCollection,
    SnapshotSession,
    SpieleReadCollection,
)
from app.core.journal import Journal
from app.core.recording import ACT_BY_PERSON, record_act
from app.core.security import PERSON_TIER, PersonIdentifier
from app.core.transactions import transact

# No Funktion asked: a person erases themselves holding none at all.
router = APIRouter(
    prefix="/identity/self",
    dependencies=PERSON_TIER,
)


@router.post(
    "/erasure",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Erase every record the signed-in address holds",
)
async def post_account_erasure(
    identifier: PersonIdentifier,
    collections: ErasureHandles,
    db: DBClient,
    germany_now: GermanyNow,
) -> None:
    """Erase every record the signed-in address holds, at once and as one write; the owner is refused until a handover.

    A played match keeps its report, its line-ups and its booking, each naming nobody in the person's place, and the
    sign-in account is the caller's to delete once this has answered.
    """

    journal = Journal()

    @journal.attempted
    async def erase_the_address(session: AsyncClientSession) -> None:
        grants = await read_grants(grants_collection=collections.grants_collection, session=session)
        # Before any write, since nobody else could name an owner. A handover finishing meanwhile writes the row this
        # erasure deletes, so the two conflict and the retry reads the new owner.
        refuse(find_owner_erasure_refusal(identifier=identifier, grants=grants))

        subject = await resolve_subject(
            identifier,
            records=collections.records,
            address_changes_collection=collections.address_changes_collection,
            grants_collection=collections.grants_collection,
            session=session,
        )
        # Before the erasure, which takes the squad rows naming a pupil's club.
        ended = ended_by_hand(subject)
        seat = (
            None
            if ended is None
            else await club_named_with(ended.collection, ended.row, database=collections.outbox_collection.database, session=session)
        )
        erasure = await erase_everything(subject, collections=collections, now=germany_now, session=session)
        await record_act(collection=collections.action_log_collection, action="erasure.own", by=ACT_BY_PERSON, session=session)
        journal.note("erasure", erasure.records, seats=erasure.seats, rows=erasure.rows)
        # An erasure on „Löschungen“ owes none: its administrator acts on it.
        if ended is not None:
            await tell_the_holders_of_the_withdrawal_in_session(
                collection=collections.outbox_collection,
                about=f"{ended.collection}/{ended.row['_id']}",
                name=ended.name,
                seat=seat,
                phone=ended.phone,
                withdrawn=ended.withdrawn,
                erased=True,
                now=germany_now,
                session=session,
            )

    async with journal:
        await transact(db, erase_the_address)


@router.get(
    "/erasure/view",
    summary="Show what an erasure of the signed-in address would remove",
)
async def get_account_erasure_view(
    identifier: PersonIdentifier,
    records: SubjectLookup,
    address_changes_collection: AddressChangeReadCollection,
    grants_collection: GrantsReadCollection,
    saison_spieler_collection: SaisonSpielerReadCollection,
    spiele_collection: SpieleReadCollection,
    session: SnapshotSession,
    germany_now: GermanyNow,
) -> FLAccountErasureViewResponse:
    """What `POST /identity/self/erasure` would remove or empty for the signed-in address, by kind and by name, and nothing else.

    Another address's pending change naming this one is counted and not named once its link has reached this mailbox,
    since its records are not this address's until it takes effect.
    """

    subject = await resolve_subject(
        identifier,
        records=records,
        address_changes_collection=address_changes_collection,
        grants_collection=grants_collection,
        session=session,
    )
    # A registration holds its team's id alone, and the season row is what names the club that season.
    registrierung_junctions = (
        await aggregate_many_from_db(
            collection=records.saison_teams_collection, pipeline=build_saison_team_pipeline(subject.registrierungen), session=session
        )
        if subject.registrierungen
        else []
    )
    kader_rows = (
        await aggregate_many_from_db(
            collection=saison_spieler_collection, pipeline=build_live_kader_pipeline(subject.spieler["_id"]), session=session
        )
        if subject.spieler is not None
        else []
    )
    view = compose_account_erasure_view(
        identifier,
        saison_team_rows=subject.saison_teams,
        bewerbung_rows=subject.bewerbungen,
        schiedsrichter_rows=subject.schiedsrichter,
        pupil_row=subject.spieler,
        kader_rows=kader_rows,
        registrierung_rows=subject.registrierungen,
        # The person's own preview counts only what reached their mailbox, which an administrator's request has not yet.
        address_change_rows=known_to_the_new_mailbox(others_naming(subject.address_change, identifier)),
        registrierung_junctions=registrierung_junctions,
        spiele=await count_spiele_to_come(subject, spiele_collection=spiele_collection, now=germany_now, session=session),
    )

    # `uniq_grant_address` holds one grant per address, which the subject's selection matches by equality.
    own = next(iter(subject.grants), None)

    return FLAccountErasureViewResponse(**view.model_dump(), admin_tier=None if own is None else own["admin_tier"])
