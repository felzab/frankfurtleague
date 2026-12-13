from fastapi import APIRouter, status
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.schiedsrichter.crud import entering_club_name, erase_schiedsrichter_in_session
from app.api.schiedsrichter.schemas import (
    FLSchiedsrichterConfirmationPayload,
    FLSchiedsrichterConfirmationViewResponse,
)
from app.api.schiedsrichter.services import (
    CONFIRMATION_FIELD,
    CONFIRMATION_FIELDS,
    EINWILLIGUNG_FIELD,
    build_token_filter,
    compose_confirmation_update,
    confirmation_view,
    find_already_answered_refusal,
)
from app.core.clock import utc_stamp
from app.core.collections import Collection
from app.core.crud import patch_one_in_db, pull_by_token, refuse, refuse_faults
from app.core.dependencies import (
    DBClient,
    GermanDay,
    GermanyNow,
    SchiedsrichterCollection,
    SchiedsrichterReadCollection,
    SpielbestaetigungenCollection,
    SpieleCollection,
    TeamsReadCollection,
)
from app.core.journal import Journal
from app.core.recording import ACT_BY_SCHIEDSRICHTER, record_act
from app.core.routing import SAFE
from app.core.security import BASE_TIER
from app.core.transactions import transact
from app.shared.links import deadline_passed, find_age_refusal, find_expired_token_refusal
from app.shared.schemas.bounds import SCHIEDSRICHTER_MIN_AGE_YEARS
from app.shared.schemas.confirmation import FLTokenPayload
from app.shared.schemas.einwilligung import by_choice
from app.shared.tokens import hash_token

# Base-tier: the token is the whole credential.
router = APIRouter(
    prefix="/schiedsrichter/confirmation",
    dependencies=BASE_TIER,
)


@router.post(
    "/view",
    summary="What one Schiedsrichter confirmation link opens",
    openapi_extra=SAFE,
)
async def get_confirmation_view(
    view_data: FLTokenPayload,
    schiedsrichter_collection: SchiedsrichterReadCollection,
    teams_collection: TeamsReadCollection,
    today: GermanDay,
) -> FLSchiedsrichterConfirmationViewResponse:
    """What this token opens: the link's state, a standing link's deadline and age bounds, and a confirmed one's day.

    A standing link also names the club that entered the referee, null for the league's entry. A confirmed or an expired
    link is served in that state rather than refused, so a reopened link shows what became of it; an objection erased the
    entry, so its link opens nothing.
    """

    # A POST that reads, so the token travels in a body and never in a URL.
    token_hash = hash_token(view_data.token)

    raw = await pull_by_token(
        collection=schiedsrichter_collection,
        db_filter=build_token_filter(token_hash=token_hash),
        projection={**CONFIRMATION_FIELDS, "entered_by_team_id": 1},
    )
    # No snapshot: the entering club never changes, and a club is retired rather than deleted, so its name stands.
    team = await entering_club_name(teams_collection=teams_collection, entered_by_team_id=raw.get("entered_by_team_id"), session=None)

    return confirmation_view(einwilligung=raw.get(EINWILLIGUNG_FIELD), confirmation=raw[CONFIRMATION_FIELD], team=team, today=today)


@router.post(
    "",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Confirm one Schiedsrichter's entry and consent",
)
async def post_confirmation(
    answer_data: FLSchiedsrichterConfirmationPayload,
    schiedsrichter_collection: SchiedsrichterCollection,
    db: DBClient,
    today: GermanDay,
    germany_now: GermanyNow,
) -> None:
    """Record a referee's own answer for the entry their link opens: their name, telephone number, date of birth and consent, in one update.

    The caller drops the cached fixture list after a successful answer, or a withheld name goes on being served for as
    long as that entry lives.
    """

    token_hash = hash_token(answer_data.token)

    async def answer_for_the_person(session: AsyncClientSession) -> None:
        """One transaction for a single update, so a second press landing between the read and the write is refused by the stamp."""

        raw = await pull_by_token(
            collection=schiedsrichter_collection,
            db_filter=build_token_filter(token_hash=token_hash),
            projection=CONFIRMATION_FIELDS,
            session=session,
        )

        # The stamp first: a person who answered on the last valid day and presses again is told their answer stands,
        # never that the link expired.
        refuse(find_already_answered_refusal(einwilligung=raw.get(EINWILLIGUNG_FIELD)))
        refuse(find_expired_token_refusal(over=deadline_passed(deadline=raw[CONFIRMATION_FIELD]["deadline"], today=today)))
        refuse_faults(find_age_refusal(birth_date=answer_data.birth_date, today=today, minimum_age=SCHIEDSRICHTER_MIN_AGE_YEARS))

        # Counted: the press writes the names and the telephone number the referee editor saves, so an editor opened
        # before it is refused rather than saving its empty boxes over them; no fixture is written, since the fixture
        # list joins the name and the scope at read time.
        await patch_one_in_db(
            collection=schiedsrichter_collection,
            db_filter={"_id": raw["_id"]},
            expected_version=None,
            return_document=False,
            update=compose_confirmation_update(
                first_name=answer_data.first_name,
                last_name=answer_data.last_name,
                phone=answer_data.phone,
                birth_date=answer_data.birth_date,
                scope=answer_data.scope,
                media=answer_data.media,
                text_versions=by_choice(answer_data.text_versions),
                today=today,
                at=utc_stamp(germany_now),
            ),
            session=session,
        )

    await transact(db, answer_for_the_person)


@router.post(
    "/decline",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Decline one Schiedsrichter's entry",
)
async def post_decline(
    decline_data: FLTokenPayload,
    schiedsrichter_collection: SchiedsrichterCollection,
    spiele_collection: SpieleCollection,
    spielbestaetigungen_collection: SpielbestaetigungenCollection,
    db: DBClient,
    today: GermanDay,
    germany_now: GermanyNow,
) -> None:
    """Erase the entry the referee's link opens, on their objection.

    Its coming bookings are removed, and a played fixture's booking is kept naming nobody.
    """

    token_hash = hash_token(decline_data.token)
    journal = Journal()

    @journal.attempted
    async def object_for_the_person(session: AsyncClientSession) -> None:
        """One transaction, so a consent landing between the read and the erasure conflicts rather than being erased unseen."""

        raw = await pull_by_token(
            collection=schiedsrichter_collection,
            db_filter=build_token_filter(token_hash=token_hash),
            projection=CONFIRMATION_FIELDS,
            session=session,
        )

        refuse(find_already_answered_refusal(einwilligung=raw.get(EINWILLIGUNG_FIELD)))
        refuse(find_expired_token_refusal(over=deadline_passed(deadline=raw[CONFIRMATION_FIELD]["deadline"], today=today)))

        await erase_schiedsrichter_in_session(
            schiedsrichter_collection=schiedsrichter_collection,
            spiele_collection=spiele_collection,
            spielbestaetigungen_collection=spielbestaetigungen_collection,
            schiedsrichter_id=raw["_id"],
            now=germany_now,
            session=session,
        )
        # Nameless, as the pass's erasure is: the entry it would name is gone.
        await record_act(collection=schiedsrichter_collection, action="schiedsrichter.objected", by=ACT_BY_SCHIEDSRICHTER, session=session)
        # The restore's replay reads the erased record's id off this line and erases it again.
        journal.note("objection", [f"{Collection.SCHIEDSRICHTER}/{raw['_id']}"])

    async with journal:
        await transact(db, object_for_the_person)
