from collections.abc import Mapping, Sequence
from typing import Any

from fastapi import APIRouter, status
from pymongo import ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.account.services import find_own_entry_refusal, may_always_give, press_own_einwilligung
from app.api.identity.crud import refuse_without_a_seat
from app.api.identity.lookup import SubjectLookup
from app.api.identity.services import is_own_spieler
from app.api.outbox.schemas import FLKaderNoticeData
from app.api.saisons.schemas import FLOwnSaisonsResponse, FLSaisonRules, FLSpielerSaisonSelfResponse
from app.api.saisons.services import spieltag_of
from app.api.saisons.torschuetzen import count_tore
from app.api.spielberichte.services import build_state_pipeline
from app.api.spieler.crud import find_a_taken_rolle, kader_row_notice_key, owe_the_kader_notice, pull_kader_room
from app.api.spieler.schemas import FLKaderResponse, FLKaderRow, FLPatchKaderRowPayload
from app.api.spieler.services import (
    build_kader_pipeline,
    build_self_pupil_filter,
    build_self_saison_pipeline,
    build_self_saisons_pipeline,
    find_kader_nummer_refusal,
    find_kader_stufe_refusal,
    mark_shared_nummern,
)
from app.core.collections import Collection
from app.core.crud import (
    GERMAN_COLLATION,
    aggregate_many_from_db,
    patch_one_in_db,
    patch_past_the_version_in_db,
    pull_one_from_db,
    refuse,
    refuse_faults,
    set_inactive_since,
)
from app.core.dependencies import (
    DBClient,
    GermanDay,
    GermanyNow,
    OutboxCollection,
    SaisonsCollection,
    SaisonSpielerCollection,
    SaisonSpielerReadCollection,
    SaisonsReadCollection,
    SnapshotSession,
    SpielberichteReadCollection,
    SpielerCollection,
    SpielerReadCollection,
)
from app.core.readonly import ReadCollection
from app.core.recording import ACT_BY_KONTAKT, record_act, seat_team_name
from app.core.routing import by_id
from app.core.security import PERSON_TIER, PersonIdentifier
from app.core.transactions import transact
from app.shared.schemas.custom import CustomObjectId
from app.shared.schemas.einwilligung import FLAccountEinwilligungPayload

# The person lane's identifier in place of `bind_actor` and the grants check, which a seat holder holding
# no grant would fail.
router = APIRouter(
    prefix="/spieler",
    dependencies=PERSON_TIER,
)


KADER_PATH = f"/teams{by_id('team_id')}/saisons/{{saison_id}}"
ROW_PATH = f"{by_id('spieler_id')}{KADER_PATH}"


def _live_row(*, team_id: CustomObjectId, saison_id: str, spieler_id: CustomObjectId) -> Mapping[str, Any]:
    """The team in the filter, so another team's pupil named under this path matches nothing; live, so an ausgetragen row is read-only."""

    return {"spieler_id": spieler_id, "saison_id": saison_id, "team_id": team_id, "inactive_since": None}


async def _read_the_kader(
    *, saison_spieler_collection: ReadCollection, team_id: CustomObjectId, saison_id: str, session: AsyncClientSession
) -> list[FLKaderRow]:
    """The whole squad, each row's shirt marker judged against every other: no single row carries what it is compared with."""

    rows = await aggregate_many_from_db(
        collection=saison_spieler_collection,
        pipeline=build_kader_pipeline(saison_id=saison_id, team_id=team_id),
        collation=GERMAN_COLLATION,
        session=session,
    )

    return [FLKaderRow.model_validate(row) for row in mark_shared_nummern(rows)]


async def _rules(*, saisons_collection: ReadCollection, saison_id: str, session: AsyncClientSession) -> FLSaisonRules:
    # `find_one`, never a 404: every caller's seat check read this season on this session, and no season is ever deleted,
    # so a miss is a broken invariant.
    saison_raw = await saisons_collection.find_one({"_id": saison_id}, projection={"rules": 1}, session=session)
    assert saison_raw is not None

    # Through the model the rules are written under, so a list it refuses fails here rather than reaching the page.
    return FLSaisonRules.model_validate(saison_raw["rules"])


@router.get(KADER_PATH, summary="Read a team's squad as its seat holder")
async def get_kader(
    team_id: CustomObjectId,
    saison_id: str,
    identifier: PersonIdentifier,
    saison_spieler_collection: SaisonSpielerReadCollection,
    saisons_collection: SaisonsReadCollection,
    records: SubjectLookup,
    session: SnapshotSession,
) -> FLKaderResponse:
    """The squad of one team in one season for a person holding a contact seat on it, ausgetragen rows included.

    Each surname is whole, no address or telephone number of anybody is served, and `kader_room` counts the rows the
    season's cap judges as the admission counts them.
    """

    # A snapshot, so the squad served is the one the seat was judged against; never a transaction,
    # which a read writing nothing has no conflict to retry and no anchor to take.
    await refuse_without_a_seat(identifier, records, team_id=team_id, saison_id=saison_id, session=session)

    rules = await _rules(saisons_collection=saisons_collection, saison_id=saison_id, session=session)
    room = await pull_kader_room(
        saison_spieler_collection=saison_spieler_collection,
        saison_id=saison_id,
        team_id=team_id,
        rules=rules,
        excluding_spieler_id=None,
        session=session,
    )

    return FLKaderResponse(
        allowed_stufen=rules.allowed_stufen,
        kader_room=room,
        kader=await _read_the_kader(saison_spieler_collection=saison_spieler_collection, team_id=team_id, saison_id=saison_id, session=session),
    )


@router.patch(
    ROW_PATH,
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Update a squad entry as its team's seat holder",
)
async def patch_kader_row(
    team_id: CustomObjectId,
    saison_id: str,
    spieler_id: CustomObjectId,
    row_data: FLPatchKaderRowPayload,
    identifier: PersonIdentifier,
    saison_spieler_collection: SaisonSpielerCollection,
    saisons_collection: SaisonsCollection,
    records: SubjectLookup,
    db: DBClient,
) -> None:
    """Replace a live squad row's `nummer`, `position`, `stufe` and `rolle`, as any contact seat of its team may.

    The team and the Nachnominierung flag stay the stored row's, and a shared `nummer` is permitted.
    """

    row = _live_row(team_id=team_id, saison_id=saison_id, spieler_id=spieler_id)

    async def edit_the_row(session: AsyncClientSession) -> None:
        await refuse_without_a_seat(identifier, records, team_id=team_id, saison_id=saison_id, session=session)

        # The 404 before any rule: a rule judged on a row this team does not hold would tell the
        # caller something about another team's squad.
        stored_raw = await pull_one_from_db(
            collection=saison_spieler_collection, db_filter=row, projection=["nummer", "stufe"], session=session
        )

        refuse(
            find_kader_stufe_refusal(
                stufe=row_data.stufe,
                stored_stufe=stored_raw.get("stufe"),
                allowed_stufen=(await _rules(saisons_collection=saisons_collection, saison_id=saison_id, session=session)).allowed_stufen,
            )
        )
        refuse_faults(
            # The captaincy alone and never the cap: a live row edited inside its own squad leaves the
            # squad's size where it was.
            await find_a_taken_rolle(
                saison_spieler_collection=saison_spieler_collection,
                saisons_collection=saisons_collection,
                saison_id=saison_id,
                team_id=team_id,
                spieler_id=spieler_id,
                rolle=row_data.rolle,
                session=session,
            ),
            find_kader_nummer_refusal(nummer=row_data.nummer, stored_nummer=stored_raw.get("nummer")),
        )

        await patch_one_in_db(
            collection=saison_spieler_collection,
            db_filter=row,
            update={"$set": row_data.model_dump(mode="json", exclude={"version"})},
            expected_version=row_data.version,
            session=session,
            return_document=ReturnDocument.BEFORE,
        )
        await record_act(
            collection=saison_spieler_collection,
            action="spieler.changed",
            by=ACT_BY_KONTAKT,
            team=await seat_team_name(records.saison_teams_collection, team_id=team_id, saison_id=saison_id, session=session),
            record_id=spieler_id,
            saison_id=saison_id,
            session=session,
        )

    await transact(db, edit_the_row)


@router.delete(
    ROW_PATH,
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Take a Spieler out of the squad as its team's seat holder (retire)",
)
async def delete_kader_row(
    team_id: CustomObjectId,
    saison_id: str,
    spieler_id: CustomObjectId,
    identifier: PersonIdentifier,
    saison_spieler_collection: SaisonSpielerCollection,
    spieler_collection: SpielerCollection,
    outbox_collection: OutboxCollection,
    records: SubjectLookup,
    db: DBClient,
    today: GermanDay,
    germany_now: GermanyNow,
) -> None:
    """Take a player out of this team's squad for the season, as any contact seat of the team may, the row staying.

    The person stays in the league and is mailed the change, and only an administrator brings the row back.
    """

    async def take_the_row_out(session: AsyncClientSession) -> None:
        """Judge the seat, then stamp the row: the live-row filter is the write's own, so an ausgetragen row is a 404 here."""

        await refuse_without_a_seat(identifier, records, team_id=team_id, saison_id=saison_id, session=session)

        retired = await set_inactive_since(
            collection=saison_spieler_collection,
            db_filter=_live_row(team_id=team_id, saison_id=saison_id, spieler_id=spieler_id),
            when=today,
            session=session,
        )
        # The live-row filter answers a row it did not move with a 404, so the write moved this one.
        assert retired is not None
        team = await seat_team_name(records.saison_teams_collection, team_id=team_id, saison_id=saison_id, session=session)
        await record_act(
            collection=saison_spieler_collection,
            action="spieler.deregistered",
            by=ACT_BY_KONTAKT,
            team=team,
            record_id=spieler_id,
            saison_id=saison_id,
            session=session,
        )
        notice = FLKaderNoticeData(kind="kader_retired", team=team, saison_id=saison_id)
        await owe_the_kader_notice(
            spieler_collection=spieler_collection,
            outbox_collection=outbox_collection,
            spieler_id=spieler_id,
            data=notice,
            key=kader_row_notice_key(row=retired, data=notice),
            now=germany_now,
            session=session,
        )

    await transact(db, take_the_row_out)


def _own_pupil_row(rows: Sequence[Mapping[str, Any]]) -> Mapping[str, Any]:
    """The address's one pupil row an own read answered, refused `role_not_held` where it holds no confirmed one."""

    row = rows[0] if rows else None
    refuse(find_own_entry_refusal(held=row is not None and is_own_spieler(row)))
    assert row is not None

    return row


@router.patch(
    "/self/einwilligung",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Change a signed-in pupil's own publication and media consent",
)
async def patch_einwilligung(
    einwilligung_data: FLAccountEinwilligungPayload,
    identifier: PersonIdentifier,
    spieler_collection: SpielerCollection,
    db: DBClient,
    germany_now: GermanyNow,
) -> None:
    """Set the two choices of the signed-in address's own pupil consent record: the publication scope and the media consent.

    Each moved choice is written with its evidence, and the caller drops its cached squad lists after a success, since
    the scope decides whether a name is served.
    """

    await press_own_einwilligung(
        einwilligung_data=einwilligung_data,
        kind=Collection.SPIELER,
        collection=spieler_collection,
        own_entry=build_self_pupil_filter(identifier),
        projection={"einwilligung": 1},
        owns=is_own_spieler,
        may_give=may_always_give,
        # Past the count: no form saves the consent, so the Spieler editor's next save stands; the press's read in its
        # transaction is what a second press is judged against.
        write=patch_past_the_version_in_db,
        db=db,
        now=germany_now,
    )


@router.get("/self/saisons", summary="The seasons a signed-in pupil holds a squad row in")
async def get_self_saisons(identifier: PersonIdentifier, spieler_collection: SpielerReadCollection) -> FLOwnSaisonsResponse:
    """Every season the signed-in pupil holds a squad row in, the newest first, each with its span.

    A deregistered row's season and a planned season are served as any other.
    """

    row = _own_pupil_row(await aggregate_many_from_db(collection=spieler_collection, pipeline=build_self_saisons_pipeline(identifier)))

    return FLOwnSaisonsResponse.model_validate({"saisons": row["saisons"]})


@router.get(
    "/self/saisons/{saison_id}",
    summary="A signed-in pupil's own season: their squad row, their goals and their matches",
)
async def get_self_saison(
    saison_id: str,
    identifier: PersonIdentifier,
    spieler_collection: SpielerReadCollection,
    spielberichte_collection: SpielberichteReadCollection,
) -> FLSpielerSaisonSelfResponse:
    """The signed-in pupil's squad row of one season with their goals, null where they hold none, and their matches in the draw's order.

    The matches are the played ones a stored line-up of any club names them in, and their club's still to come, none of
    those for a deregistered row. Each one's `starts` is true where that line-up starts them, false where it benches
    them, and null where it does not name them or none is stored.
    """

    row = _own_pupil_row(
        await aggregate_many_from_db(
            collection=spieler_collection, pipeline=build_self_saison_pipeline(identifier=identifier, saison_id=saison_id)
        )
    )
    if not row["kader"]:
        return FLSpielerSaisonSelfResponse(saison_id=saison_id, kader=None, spiele=[])

    kader = row["kader"][0]
    berichte = await aggregate_many_from_db(
        collection=spielberichte_collection,
        # Only the reports naming them as a scorer, ahead of the season's whole join.
        pipeline=[{"$match": {"bericht.scorers.spieler_id": row["_id"]}}, *build_state_pipeline(saison_id=saison_id)],
    )
    spiele = [{**spiel_raw, **spieltag_of(spiel_raw)} for spiel_raw in kader["spiele"]]

    return FLSpielerSaisonSelfResponse.model_validate(
        {"saison_id": saison_id, "kader": {**kader, "tore": count_tore(berichte)[row["_id"]]}, "spiele": spiele}
    )
