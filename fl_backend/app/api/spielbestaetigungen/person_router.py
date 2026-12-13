from collections.abc import Iterable, Mapping
from typing import Any

from fastapi import APIRouter, status
from pymongo import ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.account.services import find_own_entry_refusal
from app.api.identity.crud import roles_of
from app.api.identity.lookup import SubjectLookup
from app.api.identity.schemas import FLSubjectSeat
from app.api.identity.services import seats_on
from app.api.spielbestaetigungen.crud import (
    JUDGED_JUNCTION_FIELDS,
    JUNCTION_FIELDS,
    OWN_ROW_FIELDS,
    anchor_the_spiele_acted_on,
    pull_ansetzung_state,
)
from app.api.spielbestaetigungen.schemas import (
    FLSpielbestaetigungAppointment,
    FLSpielbestaetigungSchiedsrichterAnswerPayload,
    FLSpielbestaetigungTeamAnswerPayload,
)
from app.api.spielbestaetigungen.services import (
    as_judged_on_the_stored_vorschlag,
    compose_answer_update,
    compose_schiedsrichter_answer_update,
    find_foreign_row_refusal,
    find_unanswerable_refusal,
    find_vorschlag_past_refusal,
    find_vorschlag_unchanged_refusal,
    foreign_row_refusal,
    vorschlag_payload,
)
from app.api.spiele.crud import (
    owe_the_kostenbeitrag_in_session,
    pull_booked_slots,
    pull_saison_membership,
    pull_settled_share,
    pull_spieltag_span,
)
from app.api.spiele.schemas import FLSpiel
from app.api.spiele.services import find_claims_made, find_clash_refusal, find_eligibility_refusal, find_spiel_date_refusal
from app.core.crud import anchor_in_db, patch_one_in_db, pull_many_from_db, refuse, refuse_faults
from app.core.dependencies import (
    DBClient,
    GermanDay,
    GermanyNow,
    OutboxCollection,
    SaisonsCollection,
    SaisonTeamsCollection,
    SaisonTeamsReadCollection,
    SpielbestaetigungenCollection,
    SpieleCollection,
    SpieltageReadCollection,
)
from app.core.recording import ACT_BY_KONTAKT, ACT_BY_SCHIEDSRICHTER, record_act
from app.core.routing import by_id
from app.core.security import PERSON_TIER, PersonIdentifier
from app.core.transactions import transact
from app.shared.schemas.bounds import LIST_LIMIT_DEFAULT
from app.shared.schemas.custom import CustomObjectId
from app.shared.schemas.literals import FLKontaktSeat

router = APIRouter(
    prefix="/spielbestaetigungen",
    dependencies=PERSON_TIER,
)


def _answering_seat(*, spielbestaetigung_raw: Mapping[str, Any] | None, seats: Iterable[FLSubjectSeat]) -> FLKontaktSeat | None:
    """The seat a signed-in person answers a team row from, their first in `KONTAKT_SEATS` order; `None` where they hold none on it."""

    if spielbestaetigung_raw is None or spielbestaetigung_raw["party"]["kind"] != "team":
        return None

    held = seats_on(seats, team_id=spielbestaetigung_raw["party"]["team_id"], saison_id=spielbestaetigung_raw["saison_id"])

    return held[0] if held else None


@router.post(
    f"{by_id('spielbestaetigung_id')}/answer",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Accept or decline one of the signed-in referee's own fixture assignments",
)
async def post_schiedsrichter_answer(
    spielbestaetigung_id: CustomObjectId,
    answer_data: FLSpielbestaetigungSchiedsrichterAnswerPayload,
    identifier: PersonIdentifier,
    spielbestaetigungen_collection: SpielbestaetigungenCollection,
    spiele_collection: SpieleCollection,
    saison_teams_collection: SaisonTeamsReadCollection,
    saisons_collection: SaisonsCollection,
    records: SubjectLookup,
    db: DBClient,
    germany_now: GermanyNow,
    today: GermanDay,
) -> None:
    """Record the signed-in referee's first answer about a fixture they are booked on, until its kick-off: accept, or decline giving a reason.

    A decline takes them off the fixture, and the caller drops the cached fixture list after a successful answer, since
    either answer can move the referee's name on the public fixture.
    """

    async def answer(session: AsyncClientSession) -> None:
        subject = await roles_of(identifier, records, session=session)
        refuse(find_own_entry_refusal(held=bool(subject.schiedsrichter)))

        # The active seasons alone: a row of a season ended since is no booking left to answer, its slot the archive's.
        saisons = await pull_many_from_db(
            collection=saisons_collection, db_filter={"status": "active"}, projection=["_id"], limit=LIST_LIMIT_DEFAULT, session=session
        )
        # `find_one` rather than `pull_one_from_db`, whose 404 would tell the caller which ids exist.
        row = await spielbestaetigungen_collection.find_one(
            {"_id": spielbestaetigung_id, "saison_id": {"$in": [str(saison["_id"]) for saison in saisons]}},
            projection=OWN_ROW_FIELDS,
            session=session,
        )
        refuse(
            find_foreign_row_refusal(
                spielbestaetigung_raw=row, schiedsrichter_ids=[entry.schiedsrichter_id for entry in subject.schiedsrichter]
            )
        )
        assert row is not None

        ansetzung_state = await pull_ansetzung_state(
            spiele_collection=spiele_collection,
            saison_teams_collection=saison_teams_collection,
            spielbestaetigung_raw=row,
            junction_projection=JUDGED_JUNCTION_FIELDS,
            session=session,
        )
        # One snapshot with the row, and the fixture is removed with its rows in one transaction.
        assert ansetzung_state is not None
        refuse(find_unanswerable_refusal(spielbestaetigung_raw=row, ansetzung_state=ansetzung_state, now=germany_now))

        await patch_one_in_db(
            collection=spielbestaetigungen_collection,
            db_filter={"_id": spielbestaetigung_id},
            update=compose_schiedsrichter_answer_update(answer=answer_data.answer, reason=answer_data.reason, today=today),
            session=session,
            expected_version=None,
            return_document=ReturnDocument.BEFORE,
        )

        await record_act(
            collection=spielbestaetigungen_collection,
            action="spielbestaetigung.answered",
            by=ACT_BY_SCHIEDSRICHTER,
            record_id=spielbestaetigung_id,
            saison_id=str(row["saison_id"]),
            session=session,
        )

        if answer_data.answer == "declined":
            # This one block, never the fixture's save, which re-resolves the season's bracket; a rival save of the fixture
            # writes this document too, so the two conflict and one retries.
            await patch_one_in_db(
                collection=spiele_collection,
                db_filter={"_id": row["spiel_id"], "schiedsrichter.schiedsrichter_id": row["party"]["schiedsrichter_id"]},
                update={"$set": {"schiedsrichter": None}},
                session=session,
                expected_version=None,
                return_document=ReturnDocument.BEFORE,
            )
        else:
            # What the acceptance judged and does not write, so a move or a reassignment landing under it conflicts with
            # it, and the retry judges what that write left.
            await anchor_the_spiele_acted_on(spiele_collection=spiele_collection, spiel_ids=[row["spiel_id"]], session=session)

    await transact(db, answer)


@router.post(
    f"{by_id('spielbestaetigung_id')}/answer/team",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Confirm a fixture's Ansetzung as the team's seat holder, or decline it proposing another date",
)
async def post_team_answer(
    spielbestaetigung_id: CustomObjectId,
    answer_data: FLSpielbestaetigungTeamAnswerPayload,
    identifier: PersonIdentifier,
    spielbestaetigungen_collection: SpielbestaetigungenCollection,
    spiele_collection: SpieleCollection,
    saison_teams_collection: SaisonTeamsCollection,
    spieltage_collection: SpieltageReadCollection,
    outbox_collection: OutboxCollection,
    records: SubjectLookup,
    db: DBClient,
    germany_now: GermanyNow,
    today: GermanDay,
) -> None:
    """Record one club's answer about one Ansetzung, from whichever of its confirmed seats presses first, and the seat it came from.

    It writes no fixture: a decline's proposal is the administrator's to act on, and is refused wherever the
    administrator's own save of that date would be. The second club's agreement while a referee is booked mails both
    clubs their share.
    """

    vorschlag = (
        None
        if answer_data.vorschlag is None
        else FLSpielbestaetigungAppointment(date=answer_data.vorschlag.date, time=answer_data.vorschlag.time)
    )

    async def answer(session: AsyncClientSession) -> None:
        subject = await roles_of(identifier, records, session=session)
        # `find_one` rather than `pull_one_from_db`, whose 404 would tell the caller which ids exist.
        row = await spielbestaetigungen_collection.find_one({"_id": spielbestaetigung_id}, session=session)
        seat = _answering_seat(spielbestaetigung_raw=row, seats=subject.seats)
        refuse(None if seat is not None else foreign_row_refusal())
        assert row is not None and seat is not None

        ansetzung_state = await pull_ansetzung_state(
            spiele_collection=spiele_collection,
            saison_teams_collection=saison_teams_collection,
            spielbestaetigung_raw=row,
            junction_projection=JUNCTION_FIELDS,
            session=session,
        )
        # One snapshot with the row, and the fixture is removed with its rows in one transaction.
        assert ansetzung_state is not None

        refuse(find_unanswerable_refusal(spielbestaetigung_raw=row, ansetzung_state=ansetzung_state, now=germany_now))

        if vorschlag is not None:
            stored = FLSpiel.model_validate(ansetzung_state.spiel)
            refuse_faults(
                find_vorschlag_past_refusal(vorschlag=vorschlag, today=today),
                find_vorschlag_unchanged_refusal(vorschlag=vorschlag, spiel=stored),
            )
            proposed = vorschlag_payload(stored, vorschlag)

            # The fixture save's judges in its order, each keeping its first fault's path, which picks the sentence naming the
            # booked resource or the departed side and stands a matchday's bound on the day box, named `date` as the save does.
            membership = await pull_saison_membership(
                saison_teams_collection=saison_teams_collection, saison_id=stored.saison_id, session=session
            )
            refuse(as_judged_on_the_stored_vorschlag(find_eligibility_refusal(stored.id, proposed, [stored], membership)))

            span = await pull_spieltag_span(spieltage_collection=spieltage_collection, spieltag_id=stored.spieltag_id, session=session)
            if span is not None:
                refuse(
                    as_judged_on_the_stored_vorschlag(
                        find_spiel_date_refusal(date=proposed.date, spieltag_start=span.start, spieltag_end=span.end)
                    )
                )

            # Last, as in the save, since it validates the season's fixtures and a hand-edited one would answer 500 for a
            # proposal an earlier rule refuses; only the claims the stored fixture did not make.
            booked = await pull_booked_slots(
                spiele_collection=spiele_collection, spiel_id=stored.id, claims=find_claims_made(stored, proposed), session=session
            )
            refuse(as_judged_on_the_stored_vorschlag(find_clash_refusal(date=proposed.date, time=proposed.time, booked=booked)))

        settled = await pull_settled_share(spiele_collection=spiele_collection, spiel_id=row["spiel_id"], session=session)

        # A seat answering under this press conflicts with the write, and the retry's judgement above refuses it.
        await patch_one_in_db(
            collection=spielbestaetigungen_collection,
            db_filter={"_id": spielbestaetigung_id},
            update=compose_answer_update(answer=answer_data.answer, seat=seat, vorschlag=vorschlag, reason=answer_data.reason, today=today),
            session=session,
            expected_version=None,
            return_document=ReturnDocument.BEFORE,
        )

        # Both clubs' season rows and the fixture, the seat, the exits and the slot judged off them, so an emptied seat, an
        # exit or a move conflicts, and no reason typed from a seat its holder has left outlives the step taking theirs.
        await anchor_in_db(
            collection=saison_teams_collection,
            db_filter={"saison_id": row["saison_id"], "team_id": {"$in": [junction["team_id"] for junction in ansetzung_state.junctions]}},
            session=session,
        )
        await anchor_the_spiele_acted_on(spiele_collection=spiele_collection, spiel_ids=[row["spiel_id"]], session=session)

        await record_act(
            collection=spielbestaetigungen_collection,
            action="spielbestaetigung.answered",
            by=ACT_BY_KONTAKT,
            team=next(
                (str(junction["name"]) for junction in ansetzung_state.junctions if junction["team_id"] == row["party"]["team_id"]), None
            ),
            record_id=spielbestaetigung_id,
            saison_id=str(row["saison_id"]),
            session=session,
        )

        # The second club's agreement while a referee is booked settles both clubs' share.
        await owe_the_kostenbeitrag_in_session(
            spiel_id=row["spiel_id"],
            before=settled,
            spiele_collection=spiele_collection,
            saison_teams_collection=saison_teams_collection,
            outbox_collection=outbox_collection,
            now=germany_now,
            session=session,
        )

    await transact(db, answer)
