import secrets
from collections.abc import Mapping
from datetime import datetime
from http import HTTPStatus
from typing import Any, Final, Literal

from fastapi import APIRouter, status
from pymongo import ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.api.grants.guard import ADMIN_TIER
from app.api.outbox.schemas import FLKaderNoticeData
from app.api.saisons.schemas import FLSaisonRules
from app.api.saisons.services import find_saison_past_refusal
from app.api.spieler.crud import (
    find_a_taken_rolle,
    kader_row_notice_key,
    owe_the_kader_notice,
    refuse_a_closed_kader,
    refuse_a_full_kader,
    release_the_kader,
)
from app.api.spieler.schemas import (
    FLPatchSpielerSaisonPayload,
    FLSpielerAdminListResponse,
    FLSpielerAdminRow,
    FLSpielerSaisonAdminResponse,
    FLSpielerSaisonKader,
    FLSpielerSaisonPerson,
)
from app.api.spieler.services import (
    build_kader_pipeline,
    find_kader_nummer_refusal,
    find_kader_stufe_refusal,
    mark_shared_nummern,
    shared_nummern,
)
from app.api.teams.crud import pull_saison_team_names
from app.core.codes import Code
from app.core.concurrency import concurrently
from app.core.crud import (
    GERMAN_COLLATION,
    VERSION_FIELD,
    aggregate_many_from_db,
    composite_version,
    find_stale_save_refusal,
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
    PicturesReadCollection,
    SaisonsCollection,
    SaisonSpielerCollection,
    SaisonSpielerReadCollection,
    SaisonsReadCollection,
    SaisonTeamsCollection,
    SaisonTeamsReadCollection,
    SpielerCollection,
    SpielerReadCollection,
)
from app.core.exceptions import APIError
from app.core.recording import record_act, seat_team_name
from app.core.routing import by_id
from app.core.transactions import transact
from app.shared.schemas.custom import CustomObjectId
from app.shared.schemas.responses import FLVersionResponse

router = APIRouter(
    prefix="/spieler",
    dependencies=ADMIN_TIER,
)


# What the editor's one save replaces on each of its two documents.
PERSON_SAVE_FIELDS: Final = ("first_name", "last_name", "birth_date")
ROW_SAVE_FIELDS: Final = ("nummer", "position", "stufe", "rolle")


async def _owe_the_pupil(
    *,
    row: Mapping[str, Any],
    kind: Literal["kader_admitted", "kader_retired"],
    saison_teams_collection: AsyncCollection,
    spieler_collection: AsyncCollection,
    outbox_collection: AsyncCollection,
    now: datetime,
    session: AsyncClientSession,
) -> None:
    """The pupil's mail of a squad row's retirement or return, `row` as the write left it, naming its club's season row."""

    # A live row's club holds its season row: a replacement retires the squad before it takes that row.
    notice = FLKaderNoticeData(
        kind=kind,
        team=await seat_team_name(saison_teams_collection, team_id=row["team_id"], saison_id=row["saison_id"], session=session),
        saison_id=row["saison_id"],
        released=row.get("released_on") is not None,
    )
    await owe_the_kader_notice(
        spieler_collection=spieler_collection,
        outbox_collection=outbox_collection,
        spieler_id=row["spieler_id"],
        data=notice,
        key=kader_row_notice_key(row=row, data=notice),
        now=now,
        session=session,
    )


@router.get("", summary="One Saison's squad rows for its list")
async def get_spieler_admin(
    saison_id: str,
    saison_spieler_collection: SaisonSpielerReadCollection,
    saison_teams_collection: SaisonTeamsReadCollection,
    saisons_collection: SaisonsReadCollection,
) -> FLSpielerAdminListResponse:
    """Every squad row of the season, live and ausgetragen alike, each named and with its club.

    `nummer_double` marks a live row whose number another live row of its own squad wears, compared as stored.
    """

    # Read whole, the page narrowing what it holds.
    await pull_one_from_db(collection=saisons_collection, db_filter={"_id": saison_id}, projection=["_id"])
    rows, team_names = await concurrently(
        aggregate_many_from_db(
            collection=saison_spieler_collection,
            pipeline=build_kader_pipeline(saison_id=saison_id, team_id=None, for_the_administration=True),
            collation=GERMAN_COLLATION,
        ),
        pull_saison_team_names(saison_teams_collection=saison_teams_collection, saison_id=saison_id),
    )

    return FLSpielerAdminListResponse(
        spieler=[FLSpielerAdminRow.model_validate({**row, "team_name": team_names.get(row["team_id"])}) for row in mark_shared_nummern(rows)]
    )


@router.get(
    f"{by_id('spieler_id')}/saisons/{{saison_id}}",
    summary="What the Spieler editor shows, in one read",
)
async def get_spieler_saison(
    spieler_id: CustomObjectId,
    saison_id: str,
    spieler_collection: SpielerReadCollection,
    saison_spieler_collection: SaisonSpielerReadCollection,
    saison_teams_collection: SaisonTeamsReadCollection,
    saisons_collection: SaisonsReadCollection,
    pictures_collection: PicturesReadCollection,
) -> FLSpielerSaisonAdminResponse:
    """What the Spieler editor shows: the person, their photo, their squad row of the season, and what its boxes may offer.

    `version` is what the one save sends, and `taken_rollen` each role another live row of the squad holds.
    """

    # Outside a transaction: a write landing under this read is judged by its own write. A person out of the season's
    # squad is no row of that season's list, so the missing row is a 404.
    person_raw, row_raw, saison_raw, picture = await concurrently(
        pull_one_from_db(collection=spieler_collection, db_filter={"_id": spieler_id}),
        pull_one_from_db(collection=saison_spieler_collection, db_filter={"spieler_id": spieler_id, "saison_id": saison_id}),
        pull_one_from_db(collection=saisons_collection, db_filter={"_id": saison_id}, projection=["rules", "status"]),
        pictures_collection.find_one({"owner_id": spieler_id}, ["_id"]),
    )
    team_id = row_raw["team_id"]
    live, team = await concurrently(
        pull_whole_from_db(
            collection=saison_spieler_collection,
            db_filter={"saison_id": saison_id, "team_id": team_id, "inactive_since": None},
            projection=["spieler_id", "nummer", "rolle"],
            # The squad index's, without which the read walks every squad row of every kept season.
            collation=GERMAN_COLLATION,
        ),
        # `find_one`: a club a replacement took out of the season holds no row, and this page still opens.
        saison_teams_collection.find_one({"saison_id": saison_id, "team_id": team_id}, ["name"]),
    )

    return FLSpielerSaisonAdminResponse(
        version=composite_version(person_raw, row_raw),
        person=FLSpielerSaisonPerson.model_validate(person_raw),
        photo_id=None if picture is None else picture["_id"],
        kader=FLSpielerSaisonKader.model_validate(
            {
                **row_raw,
                "team_name": (team or {}).get("name"),
                "nummer_double": row_raw["inactive_since"] is None and row_raw["nummer"] in shared_nummern(live),
            }
        ),
        allowed_stufen=FLSaisonRules.model_validate(saison_raw["rules"]).allowed_stufen,
        taken_rollen=[row["rolle"] for row in live if row["rolle"] is not None and row["spieler_id"] != spieler_id],
        saison_status=saison_raw["status"],
    )


@router.patch(
    f"{by_id('spieler_id')}/saisons/{{saison_id}}",
    summary="Save the Spieler editor: the person and their squad row of the season, in one transaction",
)
async def patch_spieler_saison(
    spieler_id: CustomObjectId,
    saison_id: str,
    spieler_data: FLPatchSpielerSaisonPayload,
    spieler_collection: SpielerCollection,
    saison_spieler_collection: SaisonSpielerCollection,
    saisons_collection: SaisonsCollection,
    db: DBClient,
) -> FLVersionResponse:
    """Save the person's own facts and their squad row of the season together, the team staying the stored row's.

    A shared `nummer` is permitted.
    """

    person_filter = {"_id": spieler_id}
    row_filter = {"spieler_id": spieler_id, "saison_id": saison_id}
    person_part = spieler_data.model_dump(mode="json", include=set(PERSON_SAVE_FIELDS))
    row_part = spieler_data.model_dump(mode="json", include=set(ROW_SAVE_FIELDS))

    async def save_the_person_and_their_row(session: AsyncClientSession) -> FLVersionResponse:
        person_raw = await pull_one_from_db(
            collection=spieler_collection, db_filter=person_filter, projection=[*PERSON_SAVE_FIELDS, VERSION_FIELD], session=session
        )
        row_raw = await pull_one_from_db(
            collection=saison_spieler_collection,
            db_filter=row_filter,
            projection=["team_id", *ROW_SAVE_FIELDS, VERSION_FIELD],
            session=session,
        )
        refuse(find_stale_save_refusal(person_raw, row_raw, version=spieler_data.version))

        moves_the_row = any(row_raw.get(field) != value for field, value in row_part.items())
        # Judged per part: the person's own facts belong to no season.
        if moves_the_row:
            await refuse_a_closed_kader(saisons_collection=saisons_collection, saison_id=saison_id, session=session)

        saison_raw = await pull_one_from_db(collection=saisons_collection, db_filter={"_id": saison_id}, projection=["rules"], session=session)
        refuse(
            find_kader_stufe_refusal(
                stufe=spieler_data.stufe,
                stored_stufe=row_raw.get("stufe"),
                allowed_stufen=FLSaisonRules.model_validate(saison_raw["rules"]).allowed_stufen,
            )
        )
        refuse_faults(
            await find_a_taken_rolle(
                saison_spieler_collection=saison_spieler_collection,
                saisons_collection=saisons_collection,
                saison_id=saison_id,
                team_id=row_raw["team_id"],
                spieler_id=spieler_id,
                rolle=spieler_data.rolle,
                session=session,
            ),
            find_kader_nummer_refusal(nummer=spieler_data.nummer, stored_nummer=row_raw.get("nummer")),
        )

        # A part left as stored is not written. The sum above judged both, on reads this transaction's writes conflict with.
        if any(person_raw.get(field) != value for field, value in person_part.items()):
            person_raw = await patch_one_in_db(
                collection=spieler_collection,
                db_filter=person_filter,
                update={"$set": person_part},
                expected_version=None,
                session=session,
                return_document=ReturnDocument.AFTER,
            )
        if moves_the_row:
            row_raw = await patch_one_in_db(
                collection=saison_spieler_collection,
                db_filter=row_filter,
                update={"$set": row_part},
                expected_version=None,
                session=session,
                return_document=ReturnDocument.AFTER,
            )
        await record_act(
            collection=saison_spieler_collection, action="spieler.changed", record_id=spieler_id, saison_id=saison_id, session=session
        )

        return FLVersionResponse(version=composite_version(person_raw, row_raw))

    # One transaction, or a refusal of the row's part leaves the person's half saved under an editor reading it as failed.
    return await transact(db, save_the_person_and_their_row)


@router.delete(
    f"{by_id('spieler_id')}/saisons/{{saison_id}}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove a Spieler from a squad",
)
async def delete_saison_spieler(
    spieler_id: CustomObjectId,
    saison_id: str,
    saison_spieler_collection: SaisonSpielerCollection,
    saison_teams_collection: SaisonTeamsCollection,
    saisons_collection: SaisonsCollection,
    spieler_collection: SpielerCollection,
    outbox_collection: OutboxCollection,
    db: DBClient,
    today: GermanDay,
    germany_now: GermanyNow,
) -> None:
    """Take a player out of a season's squad, the row staying, marked by `inactive_since`, and mail them the change.

    The row records that this player wore this number in this squad, which stays true after they leave. A finished
    season's squad is its record and is refused.
    """

    async def take_the_spieler_out(session: AsyncClientSession) -> None:
        # The row first, so an id no squad of the season holds answers 404 rather than a refusal about its season.
        await pull_one_from_db(
            collection=saison_spieler_collection,
            db_filter={"spieler_id": spieler_id, "saison_id": saison_id},
            projection=["_id"],
            session=session,
        )
        await refuse_a_closed_kader(saisons_collection=saisons_collection, saison_id=saison_id, session=session)
        deregistered = await set_inactive_since(
            collection=saison_spieler_collection,
            db_filter={"spieler_id": spieler_id, "saison_id": saison_id},
            when=today,
            session=session,
        )
        if deregistered is not None:
            await record_act(
                collection=saison_spieler_collection, action="spieler.deregistered", record_id=spieler_id, saison_id=saison_id, session=session
            )
            await _owe_the_pupil(
                row=deregistered,
                kind="kader_retired",
                saison_teams_collection=saison_teams_collection,
                spieler_collection=spieler_collection,
                outbox_collection=outbox_collection,
                now=germany_now,
                session=session,
            )

    await transact(db, take_the_spieler_out)


@router.post(
    f"{by_id('spieler_id')}/saisons/{{saison_id}}/reactivate",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Put a Spieler back in a squad they left",
)
async def reactivate_saison_spieler(
    spieler_id: CustomObjectId,
    saison_id: str,
    saison_spieler_collection: SaisonSpielerCollection,
    saison_teams_collection: SaisonTeamsCollection,
    saisons_collection: SaisonsCollection,
    spieler_collection: SpielerCollection,
    outbox_collection: OutboxCollection,
    db: DBClient,
    germany_now: GermanyNow,
) -> None:
    """Clear a squad row's `inactive_since`, the row returning with the number, position and role it had, and mail the pupil.

    A finished season's squad is its record and is refused.
    """

    async def bring_the_spieler_back(session: AsyncClientSession) -> None:
        # Read for the squad the row returns to and the role it comes back holding, which the payload carries neither of.
        stored_raw = await pull_one_from_db(
            collection=saison_spieler_collection,
            db_filter={"spieler_id": spieler_id, "saison_id": saison_id},
            projection=["team_id", "rolle", "is_nachnominiert"],
            session=session,
        )
        saison_raw = await pull_one_from_db(
            collection=saisons_collection, db_filter={"_id": saison_id}, projection=["rules", "status"], session=session
        )
        # Judged here rather than by `refuse_a_closed_kader`, whose anchor the cap's below already takes: one anchor
        # puts the status in this write set.
        refuse(find_saison_past_refusal(saison_status=str(saison_raw["status"])))

        # The stored club, no payload naming one: a replacement hands a junction row to another club and
        # retires this one's squad, so the club this row returns to may stand outside that season by now.
        team_in_saison = (
            await saison_teams_collection.find_one(
                {"saison_id": saison_id, "team_id": stored_raw["team_id"]}, projection={"_id": 1}, session=session
            )
        ) is not None
        # Asked before the cap: a full squad is not a fact worth reporting
        # about a club the season does not hold.
        if not team_in_saison:
            raise APIError(HTTPStatus.CONFLICT, Code.KADER_TEAM_NOT_IN_SAISON)

        await refuse_a_full_kader(
            saison_spieler_collection=saison_spieler_collection,
            saisons_collection=saisons_collection,
            saison_id=saison_id,
            rules=FLSaisonRules.model_validate(saison_raw["rules"]),
            team_id=stored_raw["team_id"],
            spieler_id=spieler_id,
            nominee=stored_raw["is_nachnominiert"],
            session=session,
        )

        refuse_faults(
            await find_a_taken_rolle(
                saison_spieler_collection=saison_spieler_collection,
                saisons_collection=saisons_collection,
                saison_id=saison_id,
                team_id=stored_raw["team_id"],
                spieler_id=spieler_id,
                rolle=stored_raw["rolle"],
                session=session,
            )
        )

        revived = await set_inactive_since(
            collection=saison_spieler_collection,
            db_filter={"spieler_id": spieler_id, "saison_id": saison_id},
            when=None,
            session=session,
        )
        if revived is not None:
            await record_act(
                collection=saison_spieler_collection, action="spieler.reactivated", record_id=spieler_id, saison_id=saison_id, session=session
            )
            # The admission's mail: a pupil told they were ausgetragen learns they are back.
            await _owe_the_pupil(
                row=revived,
                kind="kader_admitted",
                saison_teams_collection=saison_teams_collection,
                spieler_collection=spieler_collection,
                outbox_collection=outbox_collection,
                now=germany_now,
                session=session,
            )

    await transact(db, bring_the_spieler_back)


@router.post(
    f"{by_id('spieler_id')}/saisons/{{saison_id}}/release",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Release one waiting Spieler of a squad for play",
)
async def post_spieler_release(
    spieler_id: CustomObjectId,
    saison_id: str,
    saison_spieler_collection: SaisonSpielerCollection,
    saison_teams_collection: SaisonTeamsCollection,
    saisons_collection: SaisonsCollection,
    outbox_collection: OutboxCollection,
    db: DBClient,
    today: GermanDay,
    germany_now: GermanyNow,
) -> None:
    """Release this pupil's squad row of the season as of today, and mail each confirmed seat of the team.

    A row released already or ausgetragen stays as it stands with nobody mailed, and a finished season's squad is refused.
    """

    nonce = secrets.token_hex(8)

    async def release_the_spieler(session: AsyncClientSession) -> None:
        # The row first, so an id no squad of the season holds answers 404 rather than a refusal about its season.
        row_raw = await pull_one_from_db(
            collection=saison_spieler_collection,
            db_filter={"spieler_id": spieler_id, "saison_id": saison_id},
            projection=["team_id"],
            session=session,
        )
        released = await release_the_kader(
            saison_spieler_collection=saison_spieler_collection,
            saison_teams_collection=saison_teams_collection,
            saisons_collection=saisons_collection,
            outbox_collection=outbox_collection,
            saison_id=saison_id,
            team_id=row_raw["team_id"],
            spieler_id=spieler_id,
            today=today,
            nonce=nonce,
            now=germany_now,
            session=session,
        )
        if released.rows > 0:
            await record_act(
                collection=saison_spieler_collection, action="spieler.released", record_id=spieler_id, saison_id=saison_id, session=session
            )

    await transact(db, release_the_spieler)
