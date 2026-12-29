from collections.abc import Mapping
from functools import partial
from typing import Any

from bson import ObjectId
from fastapi import APIRouter, status
from pymongo import ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.api.account.services import (
    club_named_with,
    end_the_photo_in_session,
    ended_by_a_holder,
    press_own_einwilligung,
    tell_the_holders_of_the_withdrawal_in_session,
    withdrawal_line,
)
from app.api.identity.crud import refuse_without_a_seat, refuse_without_a_signatory_seat
from app.api.identity.lookup import RecordCollections, SubjectLookup
from app.api.identity.services import is_own_registrierung
from app.api.invitations.services import build_live_team_filter
from app.api.outbox.schemas import FLKaderNoticeData, FLRegistrierungAbsageData
from app.api.outbox.services import OwedMail, enqueue_mails, final_update, reference_filter
from app.api.registrierungen.crud import (
    kader_rows_of,
    live_kader_rows,
    persons_at,
    pull_open_registrierungen,
    pull_registrierung,
)
from app.api.registrierungen.schemas import (
    FLOpenRegistrierung,
    FLOpenRegistrierungenResponse,
    FLRegistrierungAdmitPayload,
    FLRegistrierungDeclinePayload,
)
from app.api.registrierungen.services import (
    SUBMITTED,
    admits_a_nominee,
    build_admission_erasure_filter,
    compose_decline_update,
    compose_kader_fields,
    compose_person,
    compose_person_update,
    find_already_in_kader_refusal,
    find_person_refusal,
    find_stufe_refusal,
    find_unconfirmed_refusal,
    names_in_kader,
    nummern_in_kader,
    person_deviates,
    person_name,
    registrierung_reference,
    saison_takes_registrierungen,
)
from app.api.saisons.schemas import FLSaisonRules
from app.api.spieler.crud import owe_the_kader_notice, pull_kader_room, refuse_a_full_kader
from app.api.spieler.services import find_full_kader_refusal
from app.core.collections import Collection
from app.core.crud import (
    delete_many_from_db,
    patch_many_in_db,
    patch_one_in_db,
    post_one_to_db,
    pull_one_from_db,
    refuse,
)
from app.core.dependencies import (
    DBClient,
    GermanDay,
    GermanyNow,
    InvitationsReadCollection,
    OutboxCollection,
    RegistrierungenCollection,
    RegistrierungenReadCollection,
    SaisonsCollection,
    SaisonSpielerCollection,
    SaisonSpielerReadCollection,
    SaisonsReadCollection,
    SaisonTeamsCollection,
    SnapshotSession,
    SpielerCollection,
    SpielerReadCollection,
)
from app.core.exceptions import DocumentNotFoundError
from app.core.recording import ACT_BY_KONTAKT, record_act, seat_team_name
from app.core.routing import by_id
from app.core.security import PERSON_TIER, PersonIdentifier
from app.core.transactions import transact
from app.shared.einwilligung import is_confirmed
from app.shared.einwilligung_evidence import CHOICES, FLEinwilligungChoice
from app.shared.folding import name_of
from app.shared.schemas.custom import CustomObjectId
from app.shared.schemas.einwilligung import FLSpielerEinwilligungPayload

# A person's route in place of `bind_actor`: a seat holder signs in by code and holds no grant, so the
# administrator's actor check would refuse every one of them.
router = APIRouter(prefix="/registrierungen", dependencies=PERSON_TIER)


@router.get(
    f"/teams{by_id('team_id')}/saisons/{{saison_id}}",
    summary="A team's pending registrations for one season",
)
async def get_open_registrierungen(
    team_id: CustomObjectId,
    saison_id: str,
    identifier: PersonIdentifier,
    registrierungen_collection: RegistrierungenReadCollection,
    saison_spieler_collection: SaisonSpielerReadCollection,
    saisons_collection: SaisonsReadCollection,
    spieler_collection: SpielerReadCollection,
    invitations_collection: InvitationsReadCollection,
    records: SubjectLookup,
    session: SnapshotSession,
) -> FLOpenRegistrierungenResponse:
    """Every pending registration of this team's season, newest first, each marked by whether its pupil confirmed it.

    A confirmed row names the stored person its address resolves to, flagged where their name or birthdate differs,
    `kader_full` marks a row whose admission would meet the squad's cap, `is_nachnominiert` one it would enter as a
    Nachnominierung, `in_kader` one naming a pupil the squad holds, and no address, telephone number, birthdate or consent
    record is served for anybody.
    """

    # A snapshot rather than a transaction: this writes nothing, and one point in time keeps the
    # seat, the rows and the persons they resolve to from straddling a commit.
    await refuse_without_a_seat(identifier, records, team_id=team_id, saison_id=saison_id, session=session)

    served = await pull_open_registrierungen(
        registrierungen_collection=registrierungen_collection, saison_id=saison_id, team_id=team_id, session=session
    )
    confirmed = [row for row in served if is_confirmed(row.get("einwilligung"))]

    persons = await persons_at(
        spieler_collection=spieler_collection,
        addresses=[str(row["email"]) for row in confirmed],
        session=session,
    )
    by_address = {person["email"]: person for person in persons}

    live = await live_kader_rows(saison_spieler_collection=saison_spieler_collection, saison_id=saison_id, team_id=team_id, session=session)
    worn = nummern_in_kader(live)
    namesakes = names_in_kader(live)

    # What the admission judges the cap by, read as it reads them: the season's rules and window, the squad's count,
    # and each resolved person's row of the season for a stored Nachnominierung mark.
    saison_raw = await pull_one_from_db(
        collection=saisons_collection, db_filter={"_id": saison_id}, projection=["rules", "registrierung", "status"], session=session
    )
    running = saison_takes_registrierungen(saison_status=saison_raw["status"], registrierung=saison_raw["registrierung"])
    link = build_live_team_filter(saison_id=saison_id, team_id=team_id)
    invitation_raw = await invitations_collection.find_one(link, session=session) if running else None
    # Nobody excluded: the one a row resolves to has no capped row here, or the admission refuses them as already in
    # a squad before it reaches the cap.
    room = await pull_kader_room(
        saison_spieler_collection=saison_spieler_collection,
        saison_id=saison_id,
        team_id=team_id,
        rules=FLSaisonRules.model_validate(saison_raw["rules"]),
        excluding_spieler_id=None,
        session=session,
    )
    kader_by_person = {
        kader["spieler_id"]: kader
        for kader in await kader_rows_of(
            saison_spieler_collection=saison_spieler_collection,
            saison_id=saison_id,
            spieler_ids=[person["_id"] for person in persons],
            session=session,
        )
    }

    def as_served(row: Mapping[str, Any]) -> FLOpenRegistrierung:
        admissible = is_confirmed(row.get("einwilligung"))
        person = by_address.get(str(row["email"])) if admissible else None
        nominee = admits_a_nominee(
            kader_raw=None if person is None else kader_by_person.get(person["_id"]),
            registrierung=saison_raw.get("registrierung"),
            submitted_at=row["submitted_at"],
        )

        return FLOpenRegistrierung.model_validate(
            {
                "registrierung_id": row["_id"],
                "submitted_at": row["submitted_at"],
                "first_name": row["first_name"],
                "last_name": row["last_name"],
                "nummer": row.get("nummer"),
                "position": row.get("position"),
                "stufe": row.get("stufe"),
                "admissible": admissible,
                "kader_full": find_full_kader_refusal(room=room, nominee=nominee) is not None,
                "is_nachnominiert": nominee,
                "nummer_double": row.get("nummer") in worn,
                # By name alone: the person an address resolves to may be another, whom the page asks about.
                "in_kader": person_name(row) in namesakes,
                "person": None
                if person is None
                else {
                    "spieler_id": person["_id"],
                    "first_name": person["first_name"],
                    "last_name": person.get("last_name"),
                    "deviates_from": person_deviates(registrierung_raw=row, spieler_raw=person),
                },
            }
        )

    return FLOpenRegistrierungenResponse(
        team_id=team_id,
        saison_id=saison_id,
        kader_room=room,
        invitation_token=None if invitation_raw is None else invitation_raw["token"],
        registrierungen=[as_served(row) for row in served],
    )


async def _pull_the_teams_open_row(
    *,
    registrierungen_collection: AsyncCollection,
    registrierung_id: Any,
    identifier: str,
    records: RecordCollections,
    session: AsyncClientSession,
) -> Mapping[str, Any]:
    """The pending registration a signatory's press names, `role_not_held` alike for an unknown id and another team's row."""

    registrierung_raw = await pull_registrierung(
        registrierungen_collection=registrierungen_collection, registrierung_id=registrierung_id, session=session
    )
    await refuse_without_a_signatory_seat(
        identifier, records, team_id=registrierung_raw["team_id"], saison_id=str(registrierung_raw["saison_id"]), session=session
    )
    # After the seat, so only the row's own team learns that it decided the row.
    if registrierung_raw["status"] != SUBMITTED:
        raise DocumentNotFoundError

    return registrierung_raw


@router.post(
    f"{by_id('registrierung_id')}/admit",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Admit a registration into the team's squad",
)
async def admit(
    registrierung_id: CustomObjectId,
    admit_data: FLRegistrierungAdmitPayload,
    identifier: PersonIdentifier,
    registrierungen_collection: RegistrierungenCollection,
    saison_spieler_collection: SaisonSpielerCollection,
    saison_teams_collection: SaisonTeamsCollection,
    saisons_collection: SaisonsCollection,
    spieler_collection: SpielerCollection,
    outbox_collection: OutboxCollection,
    records: SubjectLookup,
    db: DBClient,
    germany_now: GermanyNow,
) -> None:
    """Admit one confirmed registration: the person holding its address, or a new one, joins the team's squad.

    `spieler_id` names that person where their name or birthdate differs and is null where nobody holds the address;
    the registration and every other pending one of its address this season are erased. The pupil is mailed the
    admission, and the administrators where its answers end a consent given before.
    """

    async def admit_the_pupil(session: AsyncClientSession) -> None:
        registrierung_raw = await _pull_the_teams_open_row(
            registrierungen_collection=registrierungen_collection,
            registrierung_id=registrierung_id,
            identifier=identifier,
            records=records,
            session=session,
        )
        saison_id = str(registrierung_raw["saison_id"])
        team_id = registrierung_raw["team_id"]

        refuse(find_unconfirmed_refusal(einwilligung=registrierung_raw.get("einwilligung")))

        # The one read of the season: its rules for the level and the cap, its window for the Nachnominierung marker.
        saison_raw = await pull_one_from_db(
            collection=saisons_collection, db_filter={"_id": saison_id}, projection=["rules", "registrierung"], session=session
        )
        rules = FLSaisonRules.model_validate(saison_raw["rules"])
        refuse(find_stufe_refusal(stufe=registrierung_raw.get("stufe"), allowed_stufen=rules.allowed_stufen))

        address = str(registrierung_raw["email"])
        resolved = await persons_at(spieler_collection=spieler_collection, addresses=[address], session=session)
        address_raw = resolved[0] if resolved else None
        refuse(find_person_refusal(registrierung_raw=registrierung_raw, address_raw=address_raw, spieler_id=admit_data.spieler_id))
        person_raw = address_raw
        spieler_id = person_raw["_id"] if person_raw is not None else ObjectId()

        kader_raw = (
            await saison_spieler_collection.find_one({"spieler_id": spieler_id, "saison_id": saison_id}, session=session)
            if person_raw is not None
            else None
        )
        refuse(find_already_in_kader_refusal(kader_raw=kader_raw))

        # Judged on the day the registration was submitted, never today's, and never lifted from a retired row.
        nominee = admits_a_nominee(
            kader_raw=kader_raw, registrierung=saison_raw.get("registrierung"), submitted_at=registrierung_raw["submitted_at"]
        )

        await refuse_a_full_kader(
            saison_spieler_collection=saison_spieler_collection,
            saisons_collection=saisons_collection,
            saison_id=saison_id,
            rules=rules,
            team_id=team_id,
            spieler_id=spieler_id,
            nominee=nominee,
            session=session,
        )

        if person_raw is None:
            await post_one_to_db(
                collection=spieler_collection,
                document=compose_person(spieler_id=spieler_id, registrierung_raw=registrierung_raw, address=address),
                session=session,
            )
        else:
            # Read here, never by the address lookup, so a consent choice the person moved after confirming stands, as does a
            # pending address change of theirs, asked over the address this admission proves again.
            saved = await pull_one_from_db(
                collection=spieler_collection, db_filter={"_id": spieler_id}, projection=["einwilligung"], session=session
            )
            update = compose_person_update(registrierung_raw=registrierung_raw, saved=saved["einwilligung"], address=address)
            await patch_one_in_db(
                collection=spieler_collection,
                db_filter={"_id": spieler_id},
                update=update,
                session=session,
                expected_version=None,
                return_document=ReturnDocument.BEFORE,
            )
            renewed: dict[FLEinwilligungChoice, bool] = {
                choice: update["$set"][f"einwilligung.{choice}"] for choice in CHOICES if f"einwilligung.{choice}" in update["$set"]
            }
            if ended := withdrawal_line(blocks=[saved["einwilligung"]], chosen=renewed):
                await end_the_photo_in_session(ended=ended, collection=spieler_collection, spieler_id=spieler_id, session=session)
                await tell_the_holders_of_the_withdrawal_in_session(
                    collection=spieler_collection,
                    about=f"{Collection.SPIELER}/{spieler_id}",
                    name=name_of(registrierung_raw),
                    # Ahead of this season's squad row below: the name and the pictures stand with the squad they were shown in.
                    seat=await club_named_with(Collection.SPIELER, {"_id": spieler_id}, database=spieler_collection.database, session=session),
                    withdrawn=ended_by_a_holder(ended),
                    erased=False,
                    now=germany_now,
                    session=session,
                )

        kader_fields = compose_kader_fields(
            registrierung_raw=registrierung_raw,
            team_id=team_id,
            is_nachnominiert=nominee,
        )
        if kader_raw is None:
            await post_one_to_db(
                collection=saison_spieler_collection,
                document={"spieler_id": spieler_id, "saison_id": saison_id, **kader_fields},
                session=session,
            )
        else:
            # The retired row and never a second one: `uniq_spieler_id_saison_id` keeps one row per
            # player per season, a retired one included.
            await patch_one_in_db(
                collection=saison_spieler_collection,
                db_filter={"_id": kader_raw["_id"]},
                update={"$set": kader_fields},
                session=session,
                expected_version=None,
                return_document=ReturnDocument.BEFORE,
            )

        # Every other pending row of the address this season goes too, whichever team it was for: each would be refused
        # as already in a squad.
        erased = await delete_many_from_db(
            collection=registrierungen_collection,
            db_filter=build_admission_erasure_filter(registrierung_id=registrierung_id, saison_id=saison_id, address=address),
            session=session,
        )
        team = await seat_team_name(saison_teams_collection, team_id=team_id, saison_id=saison_id, session=session)
        await record_act(
            collection=registrierungen_collection,
            action="registrierung.admitted",
            by=ACT_BY_KONTAKT,
            team=team,
            record_id=registrierung_id,
            # The address's other pending rows the admission erased, another team's among them, which leave no act of
            # their own: every row deleted but the admitted one.
            count=erased.deleted_count - 1,
            session=session,
        )
        await owe_the_kader_notice(
            spieler_collection=spieler_collection,
            outbox_collection=outbox_collection,
            spieler_id=spieler_id,
            data=FLKaderNoticeData(kind="kader_admitted", team=team, saison_id=saison_id),
            # A registration is admitted once: this transaction erases the row it read.
            key=f"{Collection.REGISTRIERUNGEN}/{registrierung_id}/admitted",
            now=germany_now,
            session=session,
        )

    # The squad cap's own write moved the season.
    await transact(db, admit_the_pupil)


@router.post(
    f"{by_id('registrierung_id')}/decline",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Decline a registration",
)
async def decline(
    registrierung_id: CustomObjectId,
    decline_data: FLRegistrierungDeclinePayload,
    identifier: PersonIdentifier,
    registrierungen_collection: RegistrierungenCollection,
    saison_teams_collection: SaisonTeamsCollection,
    outbox_collection: OutboxCollection,
    records: SubjectLookup,
    db: DBClient,
    today: GermanDay,
    germany_now: GermanyNow,
) -> None:
    """Decline one pending registration, confirmed or not, for a reason from a closed set or none.

    A pupil who confirmed their address is mailed the decision; an unconfirmed address may be a stranger's, and is
    mailed nothing.
    """

    async def decline_for_the_team(session: AsyncClientSession) -> None:
        registrierung_raw = await _pull_the_teams_open_row(
            registrierungen_collection=registrierungen_collection,
            registrierung_id=registrierung_id,
            identifier=identifier,
            records=records,
            session=session,
        )
        saison_id = str(registrierung_raw["saison_id"])
        team_id = registrierung_raw["team_id"]

        await patch_one_in_db(
            collection=registrierungen_collection,
            # By `_id` alone: a decision landing after the read conflicts with this write, and the retry's
            # read finds nothing pending, so no status term is reached.
            db_filter={"_id": registrierung_id},
            update=compose_decline_update(reason=decline_data.reason, today=today),
            session=session,
            expected_version=None,
            return_document=ReturnDocument.BEFORE,
        )

        team = await seat_team_name(saison_teams_collection, team_id=team_id, saison_id=saison_id, session=session)
        await record_act(
            collection=registrierungen_collection,
            action="registrierung.declined",
            by=ACT_BY_KONTAKT,
            team=team,
            record_id=registrierung_id,
            session=session,
        )

        # A confirmation mail still owed is dropped, its link one the confirmation refuses on a declined row.
        await patch_many_in_db(
            collection=outbox_collection,
            db_filter={**reference_filter(registrierung_reference(registrierung_id)), "kind": "registrierung_confirmation", "state": "open"},
            update=final_update("dropped", now=germany_now),
            session=session,
        )

        if is_confirmed(registrierung_raw.get("einwilligung")):
            await enqueue_mails(
                outbox_collection=outbox_collection,
                session=session,
                mails=[
                    OwedMail(
                        # A decline is taken once: a pending row is what this transaction reads, and it leaves that state.
                        key=f"{Collection.REGISTRIERUNGEN}/{registrierung_id}/absage",
                        to=str(registrierung_raw["email"]),
                        data=FLRegistrierungAbsageData(
                            kind="registrierung_absage",
                            team=team,
                            saison_id=saison_id,
                            reason=decline_data.reason,
                        ),
                        reference=registrierung_reference(registrierung_id),
                    )
                ],
                now=germany_now,
            )

    await transact(db, decline_for_the_team)


@router.patch(
    f"{by_id('registrierung_id')}/einwilligung",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Withdraw a pupil's own consents on their pending registration",
)
async def patch_einwilligung(
    registrierung_id: CustomObjectId,
    einwilligung_data: FLSpielerEinwilligungPayload,
    identifier: PersonIdentifier,
    registrierungen_collection: RegistrierungenCollection,
    db: DBClient,
    germany_now: GermanyNow,
) -> None:
    """Withdraw the consents the signed-in pupil moved on their own pending registration.

    A grant is refused, and a request moving no choice writes nothing.
    """

    await press_own_einwilligung(
        einwilligung_data=einwilligung_data,
        kind=Collection.REGISTRIERUNGEN,
        collection=registrierungen_collection,
        # By the id alone: the predicate judges the status, the fold, the confirmation and the choices.
        own_entry={"_id": registrierung_id},
        projection={"status": 1, "email": 1, "einwilligung": 1},
        owns=lambda row: is_own_registrierung(row, identifier),
        # Withdraw-only: a pending registration grants no panel to answer a grant against.
        may_give=None,
        write=partial(patch_one_in_db, expected_version=None, return_document=ReturnDocument.BEFORE),
        db=db,
        now=germany_now,
    )
