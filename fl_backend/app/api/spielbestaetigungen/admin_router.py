from collections.abc import Mapping
from typing import Final

from bson import ObjectId
from fastapi import APIRouter, status
from pymongo import ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.grants.guard import ADMIN_TIER
from app.api.outbox.services import enqueue_mails
from app.api.saisons.services import find_saison_past_refusal
from app.api.spielbestaetigungen.crud import (
    JUDGED_JUNCTION_FIELDS,
    JUDGED_SPIEL_FIELDS,
    anchor_the_spiele_acted_on,
    pull_ansetzung_state,
    pull_named_spiele,
)
from app.api.spielbestaetigungen.schemas import (
    FLSpielbestaetigungAppointment,
    FLSpielbestaetigungEnterPayload,
)
from app.api.spielbestaetigungen.services import (
    AnsetzungState,
    as_judged_on_the_stored_vorschlag,
    compose_closing_update,
    compose_enter_update,
    compose_stand_in_zusage,
    find_enter_refusal,
    find_stand_in_refusal,
    find_vorschlag_past_refusal,
    find_vorschlag_refusal,
    junction_names_of,
    notice_data_of,
    spiel_mail_appointment_of,
    team_mails,
    vorschlag_payload,
)
from app.api.spiele.crud import SpielSaveHandles, owe_the_kostenbeitrag_in_session, pull_settled_share, save_spiel_in_session
from app.api.spiele.editor import request_day_of
from app.api.spiele.schemas import FLSpiel
from app.core.crud import anchor_in_db, patch_one_in_db, post_one_to_db, pull_one_from_db, pull_whole_from_db, refuse
from app.core.dependencies import (
    DBClient,
    GermanDay,
    GermanyNow,
    OutboxCollection,
    SaisonsReadCollection,
    SaisonTeamsReadCollection,
    SchiedsrichterCollection,
    SpielbestaetigungenCollection,
    SpieleCollection,
)
from app.core.exceptions import APIError, DocumentNotFoundError
from app.core.recording import record_act
from app.core.routing import by_id
from app.core.transactions import transact
from app.shared.schemas.custom import CustomObjectId

router = APIRouter(
    prefix="/spielbestaetigungen",
    dependencies=ADMIN_TIER,
)


@router.post(
    f"{by_id('spielbestaetigung_id')}/enter",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Record a party's Zusage on its behalf",
)
async def enter_spielbestaetigung(
    spielbestaetigung_id: CustomObjectId,
    enter_data: FLSpielbestaetigungEnterPayload,
    spielbestaetigungen_collection: SpielbestaetigungenCollection,
    spiele_collection: SpieleCollection,
    saison_teams_collection: SaisonTeamsReadCollection,
    outbox_collection: OutboxCollection,
    db: DBClient,
    today: GermanDay,
    germany_now: GermanyNow,
) -> None:
    """Record that the party of an open confirmation agreed to its Ansetzung elsewhere than signed in, the reason saying how.

    The answer is the league's record of how a date was agreed and is never rewritten; it names nobody, and its reason
    goes at the season's end. Where it is the second club's agreement while a referee is booked, both clubs are told
    their share.
    """

    async def settle_for_the_party(session: AsyncClientSession) -> None:
        row = await pull_one_from_db(collection=spielbestaetigungen_collection, db_filter={"_id": spielbestaetigung_id}, session=session)
        # The fixture and the clubs' exits, as the pass's close judges them: an agreement it would shut settles nothing.
        state = await pull_ansetzung_state(
            spiele_collection=spiele_collection,
            saison_teams_collection=saison_teams_collection,
            spielbestaetigung_raw=row,
            junction_projection=JUDGED_JUNCTION_FIELDS,
            session=session,
        )
        if state is None:
            raise DocumentNotFoundError()
        refuse(find_enter_refusal(spielbestaetigung_raw=row, ansetzung_state=state, now=germany_now))
        settled = await pull_settled_share(spiele_collection=spiele_collection, spiel_id=row["spiel_id"], session=session)

        # A seat's answer committing under this one conflicts with the write, and the retry's read above refuses.
        await patch_one_in_db(
            collection=spielbestaetigungen_collection,
            db_filter={"_id": spielbestaetigung_id},
            update=compose_enter_update(reason=enter_data.reason, today=today),
            session=session,
            expected_version=None,
            return_document=ReturnDocument.BEFORE,
        )

        await record_act(
            collection=spielbestaetigungen_collection,
            action="spielbestaetigung.entered",
            record_id=spielbestaetigung_id,
            saison_id=str(row["saison_id"]),
            session=session,
        )

        # What the settle judged and does not write, so a save moving the fixture landing under it conflicts with it, and
        # the retry judges what that write left.
        await anchor_the_spiele_acted_on(spiele_collection=spiele_collection, spiel_ids=[row["spiel_id"]], session=session)

        # A club's Zusage entered for it settles the share as its own press does.
        await owe_the_kostenbeitrag_in_session(
            spiel_id=row["spiel_id"],
            before=settled,
            spiele_collection=spiele_collection,
            saison_teams_collection=saison_teams_collection,
            outbox_collection=outbox_collection,
            now=germany_now,
            session=session,
        )

    await transact(db, settle_for_the_party)


# What the stand-in's Zusage reads of its fixture through the name join: the judged fields, the season and both sides' exits,
# which the day the pass first asks reads.
STAND_IN_SPIEL_FIELDS: Final[Mapping[str, int]] = {**JUDGED_SPIEL_FIELDS, "saison_id": 1, "team1.austritt": 1, "team2.austritt": 1}


@router.post(
    f"/spiele{by_id('spiel_id')}/enter",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Record the booked referee's Zusage where no request asks them",
)
async def enter_stand_in_zusage(
    spiel_id: CustomObjectId,
    enter_data: FLSpielbestaetigungEnterPayload,
    spielbestaetigungen_collection: SpielbestaetigungenCollection,
    spiele_collection: SpieleCollection,
    saisons_collection: SaisonsReadCollection,
    schiedsrichter_collection: SchiedsrichterCollection,
    db: DBClient,
    today: GermanDay,
    germany_now: GermanyNow,
) -> None:
    """Record that the referee booked on a fixture no pass will ask them about, a match-day stand-in, agreed elsewhere.

    The row about the Ansetzung as it stands is minted answered, the reason saying how it was given, and nobody is mailed:
    the referee agreed already. Their booking met the save's rules as any booking does, the licence among them.
    """

    async def enter_for_the_stand_in(session: AsyncClientSession) -> None:
        found = await pull_named_spiele(
            spiele_collection=spiele_collection, db_filter={"_id": spiel_id}, projection=STAND_IN_SPIEL_FIELDS, session=session
        )
        if not found:
            raise DocumentNotFoundError()
        spiel = found[0]
        saison_id = str(spiel["saison_id"])

        saison = await pull_one_from_db(collection=saisons_collection, db_filter={"_id": saison_id}, projection=["status"], session=session)
        refuse(find_saison_past_refusal(saison_status=str(saison["status"])))
        # Every row of the fixture, as the match editor reads them for the day it serves.
        rows = await pull_whole_from_db(
            collection=spielbestaetigungen_collection,
            db_filter={"saison_id": saison_id, "spiel_id": spiel_id},
            projection=["party", "closed"],
            session=session,
        )
        request_on = request_day_of(spiel_raw=spiel, rows=rows, saison_status=saison["status"], now=germany_now)
        refuse(find_stand_in_refusal(spiel=spiel, rows=rows, request_on=request_on, saison_status=str(saison["status"])))

        row = compose_stand_in_zusage(row_id=ObjectId(), saison_id=saison_id, spiel=spiel, reason=enter_data.reason, today=today)
        # Ahead of the insert: a save moving the fixture or booking another referee, a pass minting the referee's row, and
        # their erasure, which deletes the rows its snapshot holds, each conflict with it rather than miss the row.
        await anchor_the_spiele_acted_on(spiele_collection=spiele_collection, spiel_ids=[spiel_id], session=session)
        await anchor_in_db(collection=schiedsrichter_collection, db_filter={"_id": row["party"]["schiedsrichter_id"]}, session=session)
        await post_one_to_db(collection=spielbestaetigungen_collection, document=row, session=session)

        await record_act(
            collection=spielbestaetigungen_collection,
            action="spielbestaetigung.entered",
            record_id=row["_id"],
            saison_id=saison_id,
            session=session,
        )

    await transact(db, enter_for_the_stand_in)


@router.post(
    f"{by_id('spielbestaetigung_id')}/discard",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Discard a club's proposed date",
)
async def discard_spielbestaetigung(
    spielbestaetigung_id: CustomObjectId,
    spielbestaetigungen_collection: SpielbestaetigungenCollection,
    spiele_collection: SpieleCollection,
    saison_teams_collection: SaisonTeamsReadCollection,
    outbox_collection: OutboxCollection,
    db: DBClient,
    germany_now: GermanyNow,
) -> None:
    """Close a club's open decline proposing another date, which then stands as that club's one answer to this Ansetzung.

    The public fixture counts it as the club's agreement, and the club is told that the date stands; both clubs are told
    their share where that agreement settles it.
    """

    async def discard_the_vorschlag(session: AsyncClientSession) -> None:
        row = await pull_one_from_db(collection=spielbestaetigungen_collection, db_filter={"_id": spielbestaetigung_id}, session=session)
        # The close's own read, through the name join: the notice names the clubs as the fixture fields them.
        found = await pull_named_spiele(
            spiele_collection=spiele_collection, db_filter={"_id": row["spiel_id"]}, projection=JUDGED_SPIEL_FIELDS, session=session
        )
        if not found:
            raise DocumentNotFoundError()
        junctions = await pull_whole_from_db(
            collection=saison_teams_collection,
            db_filter={"saison_id": row["saison_id"], "team_id": {"$in": [row["ansetzung"]["team1_id"], row["ansetzung"]["team2_id"]]}},
            # With what the notice reads too: the seats are the mailboxes told, and the name the one stated.
            projection={**JUDGED_JUNCTION_FIELDS, "_id": 1, "name": 1, "kontakte": 1},
            session=session,
        )
        state = AnsetzungState(spiel=found[0], junctions=junctions)
        refuse(find_vorschlag_refusal(spielbestaetigung_raw=row, ansetzung_state=state, now=germany_now))
        settled = await pull_settled_share(spiele_collection=spiele_collection, spiel_id=row["spiel_id"], session=session)
        # A save moving the match and a club's exit each write the fixture, so either landing beside this write conflicts
        # and the retry judges the fixture it left, rather than the club being told of a slot the match has left.
        await anchor_the_spiele_acted_on(spiele_collection=spiele_collection, spiel_ids=[row["spiel_id"]], session=session)

        await patch_one_in_db(
            collection=spielbestaetigungen_collection,
            db_filter={"_id": spielbestaetigung_id},
            update=compose_closing_update(reason="discarded"),
            session=session,
            expected_version=None,
            return_document=ReturnDocument.BEFORE,
        )

        await record_act(
            collection=spielbestaetigungen_collection,
            action="spielbestaetigung.vorschlag_discarded",
            record_id=spielbestaetigung_id,
            saison_id=str(row["saison_id"]),
            session=session,
        )

        # Owed though no request was ever stamped, the decline being the club's own answer; an open proposal's club stands
        # on the fixture, whose every side holds a season row.
        junction = next(junction for junction in state.junctions if junction["team_id"] == row["party"]["team_id"])
        names = junction_names_of(spielbestaetigung_raw=row, ansetzung_state=state)
        data = notice_data_of(
            reason="discarded", party_kind="team", appointment=spiel_mail_appointment_of(spielbestaetigung_raw=row, names=names)
        )
        mails = team_mails(spielbestaetigung_raw=row, kontakte=junction.get("kontakte"), data=data, occasion="discarded")
        await enqueue_mails(outbox_collection=outbox_collection, session=session, mails=mails, now=germany_now)

        # The discard stands as the club's agreement, so it settles the share as an agreement does.
        await owe_the_kostenbeitrag_in_session(
            spiel_id=row["spiel_id"],
            before=settled,
            spiele_collection=spiele_collection,
            saison_teams_collection=saison_teams_collection,
            outbox_collection=outbox_collection,
            now=germany_now,
            session=session,
        )

    await transact(db, discard_the_vorschlag)


@router.post(
    f"{by_id('spielbestaetigung_id')}/adopt",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Adopt a club's proposed date",
)
async def adopt_spielbestaetigung(
    spielbestaetigung_id: CustomObjectId,
    spielbestaetigungen_collection: SpielbestaetigungenCollection,
    collections: SpielSaveHandles,
    db: DBClient,
    today: GermanDay,
    germany_now: GermanyNow,
) -> None:
    """Move a fixture to the date and hour a club's open decline proposes, through the fixture's own save and refused as it is.

    The next confirmation pass closes every party's row about the slot left, tells each of the move and asks about the
    new slot. As every save does, it tells each party a lifted call-off told of a fixture its bracket resolution
    re-fields what the pass would tell a party still asked.
    """

    async def adopt_the_vorschlag(session: AsyncClientSession) -> None:
        row = await pull_one_from_db(collection=spielbestaetigungen_collection, db_filter={"_id": spielbestaetigung_id}, session=session)
        # The whole fixture, which the save carries every field of but the day and the hour, and the clubs' exits.
        state = await pull_ansetzung_state(
            spiele_collection=collections.spiele_collection,
            saison_teams_collection=collections.saison_teams_collection,
            spielbestaetigung_raw=row,
            junction_projection=JUDGED_JUNCTION_FIELDS,
            session=session,
        )
        if state is None:
            raise DocumentNotFoundError()
        refuse(find_vorschlag_refusal(spielbestaetigung_raw=row, ansetzung_state=state, now=germany_now))
        vorschlag = FLSpielbestaetigungAppointment.model_validate(row["answer"]["vorschlag"])
        refuse(as_judged_on_the_stored_vorschlag(find_vorschlag_past_refusal(vorschlag=vorschlag, today=today)))

        # A discard of the same proposal anchors the fixture this save writes, so the two conflict and the retry refuses
        # the later one: a club is never told both that its date was taken and that the date stands.
        try:
            await save_spiel_in_session(
                spiel_id=row["spiel_id"],
                payload=vorschlag_payload(FLSpiel.model_validate(state.spiel), vorschlag),
                collections=collections,
                adopts_bericht=None,
                now=germany_now,
                act="spielbestaetigung.vorschlag_adopted",
                session=session,
            )
        except APIError as refused:
            # The paths the save names are its body's, which this request does not carry: kept, they pick the status
            # line's sentence and mark no box.
            refuse(as_judged_on_the_stored_vorschlag(refused))

    await transact(db, adopt_the_vorschlag)
