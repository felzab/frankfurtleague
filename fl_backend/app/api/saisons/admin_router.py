from collections import Counter
from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import Any, Literal, NamedTuple

from fastapi import APIRouter, status
from pymongo import AsyncMongoClient, ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection
from pymongo.errors import PyMongoError

from app.api.aufstellungen.crud import remove_the_saisons_aufstellungen
from app.api.bewerbungen.services import build_bewerbungen_sort, find_unconfirmed_kontakte_refusal, schule_name
from app.api.grants.guard import ADMIN_TIER
from app.api.invitations.schemas import (
    FLInvitation,
    FLInvitationLinkRow,
    FLInvitationsMailResponse,
)
from app.api.invitations.services import (
    LIVE_INVITATION,
    WITHOUT_TOKEN_HASH,
    InvitationMailPlan,
    build_live_team_filter,
    build_replaced_mailed_filter,
    compose_invitation,
    compose_sent_update,
    owed_invitation_mails,
    plan_invitation_mail,
)
from app.api.outbox.services import enqueue_mails
from app.api.registrierungen.services import saison_takes_registrierungen
from app.api.saisons.crud import (
    count_spiele_by_saison,
    count_teams_by_saison,
    listed_create_state,
    pull_create_state,
    pull_finale_by_saison,
)
from app.api.saisons.overview import SPIELE_AS, FLSaisonOverviewResponse, build_overview_pipeline, overview_of
from app.api.saisons.schemas import (
    SAISON_FRAME_ORDER,
    FLGruppenNamesAdapter,
    FLPatchSaisonPayload,
    FLPostSaisonPayload,
    FLSaisonActRefusals,
    FLSaisonAdmin,
    FLSaisonAdminIncomingBewerbung,
    FLSaisonAdminIncomingTeam,
    FLSaisonAdminResponse,
    FLSaisonAdminTeam,
    FLSaisonDrawn,
    FLSaisonRules,
    FLSaisonsAdminListResponse,
    FLSaisonsAdminRefusals,
    FLSaisonSpielplan,
    FLSwapGruppenPayload,
)
from app.api.saisons.services import (
    RECORDED_FACT_FIELDS,
    WORKABLE_SHAPES,
    decided_podium,
    find_activation_refusal,
    find_berichte_refusal,
    find_gruppe_swap_refusal,
    find_invitation_send_refusal,
    find_registrierung_window_refusal,
    find_rules_freeze_refusal,
    find_rules_refusal,
    find_saison_create_refusal,
    find_saison_past_refusal,
    find_saison_span_refusal,
    find_saison_start_austritt_refusal,
    find_saison_start_refusal,
    find_shape_refusal,
    find_spielplan_refusal,
    find_undraw_refusal,
    has_started,
    holds_a_recorded_fact,
    lacks_its_winner,
)
from app.api.saisons.spielplan import EnteredTeam, draw_spielplan
from app.api.spielberichte.crud import count_submitted_berichte
from app.api.spielbestaetigungen.crud import owe_the_told_notices_in_session, pull_told_spiele
from app.api.spielbestaetigungen.services import changes_keyed_by_version
from app.api.spiele.crud import bracket_faults_of
from app.api.spiele.schemas import (
    KNOCKOUT_PHASES,
    TAKEN_PLACE_FIELDS,
    FLSpielJoinedInternalListAdapter,
    FLSpielListAdapter,
    has_taken_place,
    unplayed_filter,
)
from app.api.spieler.services import CAPPED_KADER_ROW
from app.api.teams.crud import pull_held_clubs, pull_team_names_and_codes
from app.core.codes import Code
from app.core.concurrency import concurrently
from app.core.crud import (
    GERMAN_COLLATION,
    VERSION_FIELD,
    aggregate_many_from_db,
    anchor_in_db,
    delete_many_from_db,
    patch_many_in_db,
    patch_one_in_db,
    post_many_to_db,
    post_one_to_db,
    pull_and_anchor_one_in_db,
    pull_many_from_db,
    pull_one_from_db,
    pull_whole_from_db,
    refuse,
    refuse_faults,
)
from app.core.dependencies import (
    AufstellungenCollection,
    BanListCollection,
    BewerbungenReadCollection,
    DBClient,
    GermanDay,
    GermanyNow,
    InvitationsCollection,
    InvitationsReadCollection,
    OutboxCollection,
    PicturesCollection,
    SaisonsCollection,
    SaisonSpielerCollection,
    SaisonsReadCollection,
    SaisonTeamsCollection,
    SaisonTeamsReadCollection,
    SchiedsrichterCollection,
    SchiedsrichterReadCollection,
    SpielberichteCollection,
    SpielberichteReadCollection,
    SpielbestaetigungenCollection,
    SpielbestaetigungenReadCollection,
    SpieleCollection,
    SpieleReadCollection,
    SpielorteReadCollection,
    SpieltageCollection,
    SpieltageReadCollection,
    TeamsReadCollection,
)
from app.core.exceptions import APIError, DocumentNotFoundError, as_judged_on_stored_state
from app.core.logging import fl_logger
from app.core.readonly import ReadCollection
from app.core.recording import ACT_BY_SYSTEM, record_act
from app.core.transactions import transact
from app.shared.schemas.literals import SIDES
from app.shared.schemas.responses import FLVersionResponse

router = APIRouter(
    prefix="/saisons",
    dependencies=ADMIN_TIER,
)


async def _rewrite_gruppenphase_sides(
    *,
    spiele: Sequence[Mapping[str, Any]],
    team_ids: Sequence[Any],
    spiele_collection: AsyncCollection,
    session: AsyncClientSession,
) -> None:
    """Rewrite each club's side of these fixtures to the other, naming them by `_id` so a pass never swaps back what the last wrote."""

    # Neither a name nor `tore` moves: every read joins a side's name from its season row, and a swap runs only before
    # the season's start, when the save refuses a result.
    other_of = {team_ids[0]: team_ids[1], team_ids[1]: team_ids[0]}

    # One `update_many` writes one path with one value, so the passes split by `(slot, occupant)`.
    by_pass: dict[tuple[str, Any], list[Any]] = {}
    for spiel in spiele:
        for slot in SIDES:
            occupant = (spiel.get(slot) or {}).get("team_id")
            if occupant in other_of:
                by_pass.setdefault((slot, occupant), []).append(spiel["_id"])

    for (slot, occupant), spiel_ids in by_pass.items():
        await patch_many_in_db(
            collection=spiele_collection,
            db_filter={"_id": {"$in": spiel_ids}},
            update={"$set": {f"{slot}.team_id": other_of[occupant]}},
            session=session,
        )


def _code_of(refusal: APIError | None) -> Code | None:
    return None if refusal is None else refusal.error_code


@router.get("", summary="Every Saison for the admin surfaces")
async def get_saisons_admin(
    saisons_collection: SaisonsReadCollection,
    spiele_collection: SpieleReadCollection,
    saison_teams_collection: SaisonTeamsReadCollection,
    today: GermanDay,
) -> FLSaisonsAdminListResponse:
    """Every season, the newest first and the `future` ones included, each with its start, play and decision states and its counts.

    `next_saison_id` is the id the next create mints, and `refusals.create` the code that create would be refused with
    now, or null.
    """

    # Newest first, as every season list orders them: a season's id is its starting year.
    saisons_raw = await pull_whole_from_db(collection=saisons_collection, db_filter={}, sort_by=list(SAISON_FRAME_ORDER.items()))

    saison_ids = [str(raw["_id"]) for raw in saisons_raw]
    finale_by_saison, teams_by_saison, spiele_by_saison = await concurrently(
        pull_finale_by_saison(spiele_collection=spiele_collection, saison_ids=saison_ids),
        count_teams_by_saison(saison_teams_collection=saison_teams_collection, saison_ids=saison_ids),
        count_spiele_by_saison(spiele_collection=spiele_collection, saison_ids=saison_ids),
    )
    next_saison_id, future_stands = listed_create_state(saisons_raw)
    create_refusal = find_saison_create_refusal(future_stands=future_stands)
    saisons = [
        {
            **raw,
            "begun": has_started(start_date=str(raw["start_date"]), today=today),
            "decided": decided_podium(finale_by_saison.get(str(raw["_id"]), [])) is not None,
            "count_teams": teams_by_saison.get(str(raw["_id"]), 0),
            "count_spiele": spiele_by_saison.get(str(raw["_id"]), 0),
        }
        for raw in saisons_raw
    ]

    return FLSaisonsAdminListResponse.model_validate(
        {
            "saisons": saisons,
            "next_saison_id": next_saison_id,
            "refusals": FLSaisonsAdminRefusals(create=_code_of(create_refusal)),
        }
    )


async def _pull_incoming_bewerbungen(
    *,
    saison_id: str,
    entered: set[Any],
    # The league's clubs not retired: a retired club picked is refused, and one a new school's name matches is revived.
    active: set[Any],
    bewerbungen_collection: ReadCollection,
    teams_collection: ReadCollection,
) -> tuple[list[FLSaisonAdminIncomingBewerbung], set[Any]]:
    """The season's applications a replacement may accept, oldest first, and every club an open one names."""

    rows = await pull_whole_from_db(
        collection=bewerbungen_collection,
        db_filter={"saison_id": saison_id, "status": "submitted"},
        sort_by=build_bewerbungen_sort(order="asc"),
        projection=["version", "team_id", "schule.team_name", "kontakte", "trikot.wunschfarbe"],
    )
    complete = [row for row in rows if find_unconfirmed_kontakte_refusal(kontakte=row.get("kontakte")) is None]
    (names, codes), held = await concurrently(
        pull_team_names_and_codes(teams_collection=teams_collection, team_ids=[row.get("team_id") for row in complete]),
        pull_held_clubs(rows, teams_collection=teams_collection),
    )
    # The club the write would seat, as it finds it: a new school's by the name it bears, a picked club as picked.
    club_of = {row["_id"]: held[row["_id"]]["_id"] if row["_id"] in held else row.get("team_id") for row in rows}
    offered = [
        row for row in complete if club_of[row["_id"]] not in entered and (row.get("schule") is not None or row.get("team_id") in active)
    ]

    return [
        FLSaisonAdminIncomingBewerbung(
            id=row["_id"],
            version=row["version"],
            name=schule_name(bewerbung_raw=row, team_names=names),
            shorthand=codes.get(row.get("team_id"), str(held[row["_id"]]["shorthand"]) if row["_id"] in held else None),
            wunschfarbe=row["trikot"]["wunschfarbe"],
        )
        for row in offered
    ], {club for club in club_of.values() if club is not None}


# Mounted after the public router, whose `/frame` and `/landing` it would otherwise take as season ids: routes match in
# the order they are mounted, and a season id is a plain four-character string no convertor tells apart.
@router.get("/{saison_id}", summary="One Saison for the admin editor")
async def get_saison_admin(
    saison_id: str,
    saisons_collection: SaisonsReadCollection,
    saison_teams_collection: SaisonTeamsReadCollection,
    spiele_collection: SpieleReadCollection,
    spieltage_collection: SpieltageReadCollection,
    teams_collection: TeamsReadCollection,
    spielberichte_collection: SpielberichteReadCollection,
    invitations_collection: InvitationsReadCollection,
    bewerbungen_collection: BewerbungenReadCollection,
    today: GermanDay,
) -> FLSaisonAdminResponse:
    """What the season editor shows in one read: its season, clubs, shapes and matchdays, its acts' states and its links.

    The season is served a `future` one included, and every flag and every refusal is judged as the write it stands for
    judges it, so an act is offered exactly where its write takes it.
    """

    # Outside a transaction: a write landing between this read and a press is judged by the press. First and alone: a
    # season id naming nothing raises the 404 here, and the activation is judged on the status read.
    saison_raw = await pull_one_from_db(collection=saisons_collection, db_filter={"_id": saison_id})
    saison_status = str(saison_raw["status"])

    rows, count_spieltage, teams, finale_by_saison, activation, recorded_rows, berichte, planned = await concurrently(
        # Whole: a truncated list offers a club the replacement refuses as entered.
        pull_whole_from_db(
            collection=saison_teams_collection,
            db_filter={"saison_id": saison_id},
            projection=["team_id", "name", "shorthand", "gruppe", "austritt", "trikot_farbe"],
            sort_by=[("name", 1)],
            collation=GERMAN_COLLATION,
        ),
        spieltage_collection.count_documents({"saison_id": saison_id}),
        pull_whole_from_db(
            collection=teams_collection,
            db_filter={"inactive_since": None},
            projection=["name", "shorthand"],
            sort_by=[("name", 1)],
            collation=GERMAN_COLLATION,
        ),
        pull_finale_by_saison(spiele_collection=spiele_collection, saison_ids=[saison_id]),
        _judge_the_activation(
            saison_id=saison_id,
            target_status=saison_status,
            saisons_collection=saisons_collection,
            spiele_collection=spiele_collection,
            spieltage_collection=spieltage_collection,
            session=None,
        ),
        _pull_recorded_fact_rows(spiele_collection=spiele_collection, saison_id=saison_id, session=None),
        count_submitted_berichte(spielberichte_collection=spielberichte_collection, saison_id=saison_id, session=None),
        _plan_the_mail(
            saison_id=saison_id,
            saison_teams_collection=saison_teams_collection,
            invitations_collection=invitations_collection,
        ),
    )
    recorded_spiele = sum(1 for spiel in recorded_rows if holds_a_recorded_fact(spiel))
    # Drawn exactly while it holds a fixture, as the draw refuses and the undraw removes, so the editor offers the acts
    # their writes take.
    spielplan = (
        None
        if not recorded_rows
        else FLSaisonDrawn(
            spieltage=count_spieltage,
            spiele=len(recorded_rows),
            generated_at=FLSaisonSpielplan.model_validate(saison_raw["spielplan"]).generated_at,
        )
    )

    entered = {row["team_id"] for row in rows}
    incoming_bewerbungen, applied = await _pull_incoming_bewerbungen(
        saison_id=saison_id,
        entered=entered,
        active={team["_id"] for team in teams},
        bewerbungen_collection=bewerbungen_collection,
        teams_collection=teams_collection,
    )
    saison = FLSaisonAdmin.model_validate(
        {
            **saison_raw,
            "begun": has_started(start_date=str(saison_raw["start_date"]), today=today),
            "taken_place": any(has_taken_place(spiel) for spiel in recorded_rows),
            "decided": decided_podium(finale_by_saison.get(saison_id, [])) is not None,
        }
    )

    # Withdrawn rows included, as the draw counts them: a club that left keeps its place.
    occupancy = Counter(row["gruppe"] for row in rows)

    return FLSaisonAdminResponse(
        saison=saison,
        teams=[FLSaisonAdminTeam.model_validate(row) for row in rows],
        # A club an open application names comes in by that application, which seats its people, and never on its own.
        incoming_teams=[
            FLSaisonAdminIncomingTeam.model_validate(team) for team in teams if team["_id"] not in entered and team["_id"] not in applied
        ],
        incoming_bewerbungen=incoming_bewerbungen,
        shapes=list(WORKABLE_SHAPES),
        spielplan=spielplan,
        refusals=FLSaisonActRefusals(
            activate=_code_of(activation[1]),
            # The draw's own judgement of the stored rules, the ones its press draws, over the clubs entered.
            create=_code_of(
                find_spielplan_refusal(
                    saison_status=saison_status, spiele_drawn=len(recorded_rows), rules=saison.rules, occupancy_by_gruppe=occupancy
                )
            ),
            undraw=_code_of(_find_undraw_refusal_of(saison_status=saison_status, recorded_spiele=recorded_spiele, berichte=berichte)),
        ),
        invitations=[
            FLInvitationLinkRow(
                team_id=team.team["team_id"],
                team_name=team.team["name"],
                skipped=team.plan.skipped,
                has_link=team.live is not None,
                sent_at=None if team.live is None else FLInvitation.model_validate(team.live).sent_at,
            )
            for team in planned
        ],
    )


@router.get("/{saison_id}/overview", summary="One Saison's open work, card by card")
async def get_saison_overview(
    saison_id: str,
    saisons_collection: SaisonsReadCollection,
    spiele_collection: SpieleReadCollection,
    teams_collection: TeamsReadCollection,
    spielorte_collection: SpielorteReadCollection,
    schiedsrichter_collection: SchiedsrichterReadCollection,
    germany_now: GermanyNow,
    today: GermanDay,
) -> FLSaisonOverviewResponse:
    """The administrator's Übersicht for one season: its open work on the cards `due`, `ergebnisse`, `dates` and `bewerbungen`.

    Every card is served, an empty one included, and each row carries what its act needs, the fixture with its `version`
    among it.
    """

    read = await aggregate_many_from_db(collection=saisons_collection, pipeline=build_overview_pipeline(saison_id=saison_id, today=today))
    if not read:
        raise DocumentNotFoundError()

    (saison,) = read
    # The internal fixture, which the fault walk needs; every row serves it in the admin shape.
    spiele = FLSpielJoinedInternalListAdapter.validate_python(saison[SPIELE_AS])
    faults = await bracket_faults_of(
        spiele=spiele,
        rules=FLSaisonRules.model_validate(saison["rules"]),
        saison_id=saison_id,
        spiele_collection=spiele_collection,
        teams_collection=teams_collection,
        spielorte_collection=spielorte_collection,
        schiedsrichter_collection=schiedsrichter_collection,
    )

    return overview_of(read=saison, spiele=spiele, faults=faults, now=germany_now)


@router.post(
    "",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Create a Saison",
)
async def post_saison(
    saison_data: FLPostSaisonPayload,
    saisons_collection: SaisonsCollection,
    db: DBClient,
) -> None:
    """Create the next season, always `future`, from its two days.

    Its id follows the newest stored season's and its rules carry on from it, its two windows start closed, and a league
    holds at most one planned season.
    """

    async def enter_the_saison(session: AsyncClientSession) -> None:
        state = await pull_create_state(saisons_collection=saisons_collection, session=session)
        refuse(find_saison_create_refusal(future_stands=state.future_stands))
        refuse(find_shape_refusal(stored=None, proposed=state.rules))
        rules = find_rules_refusal(stored=None, proposed=state.rules, occupancy_by_gruppe={})
        refuse_faults(
            rules,
            # Behind the rules: the season's length is read off their schedule.
            find_saison_span_refusal(
                start_date=saison_data.start_date,
                end_date=saison_data.end_date,
                rules=None if rules else state.rules,
                spieltag_spans=[],
            ),
        )
        await post_one_to_db(
            collection=saisons_collection,
            document={
                **saison_data.model_dump(mode="json"),
                "rules": state.rules.model_dump(mode="json"),
                "bewerbung": None,
                "registrierung": None,
                "_id": state.saison_id,
                "status": "future",
            },
            session=session,
        )
        await record_act(collection=saisons_collection, action="saison.created", saison_id=state.saison_id, session=session)

    await transact(db, enter_the_saison)


@router.patch(
    "/{saison_id}",
    summary="Update a Saison's dates and rules",
)
async def patch_saison(
    saison_id: str,
    saison_data: FLPatchSaisonPayload,
    saisons_collection: SaisonsCollection,
    saison_teams_collection: SaisonTeamsCollection,
    spiele_collection: SpieleCollection,
    spieltage_collection: SpieltageCollection,
    saison_spieler_collection: SaisonSpielerCollection,
    db: DBClient,
    today: GermanDay,
) -> FLVersionResponse:
    """Save a season's dates and rules on the `version` it was read at, answering the version stored.

    What a started or drawn season has fixed is refused, as is a rule narrowed below what it holds; the start date is
    fixed once a fixture has taken place, and moves later only while no club's exit is stored.
    """

    async def judge_and_write_the_rules(session: AsyncClientSession) -> FLVersionResponse:
        # Through the session, and first: this opens the snapshot the update below is judged
        # against, so a rival writing `saisons` under the judgement conflicts instead of being
        # overwritten. A season id naming nothing raises the 404 here.
        stored_raw = await pull_one_from_db(collection=saisons_collection, db_filter={"_id": saison_id}, session=session)

        # Disqualified rows included: a team never leaves a season. The same read says whether any club's exit is
        # stored, which a start moved later must not leave on a season reading as unstarted.
        entered_rows = await pull_whole_from_db(
            collection=saison_teams_collection, db_filter={"saison_id": saison_id}, projection={"gruppe": 1, "austritt": 1}, session=session
        )
        occupancy = Counter(row["gruppe"] for row in entered_rows)
        austritt_stored = any(row.get("austritt") is not None for row in entered_rows)

        # In the transaction's session: what the shape rule freezes is the draw, and only a draw or an undraw moves
        # whether a fixture stands, and both write `saisons`, so one landing under this save conflicts.
        recorded_rows = await _pull_recorded_fact_rows(spiele_collection=spiele_collection, saison_id=saison_id, session=session)
        drawn = bool(recorded_rows)
        taken_place = any(has_taken_place(spiel) for spiel in recorded_rows)

        largest_kader_rows = await aggregate_many_from_db(
            collection=saison_spieler_collection,
            pipeline=[
                {"$match": {"saison_id": saison_id, **CAPPED_KADER_ROW}},
                {"$group": {"_id": "$team_id", "held": {"$sum": 1}}},
                {"$sort": {"held": -1}},
                {"$limit": 1},
            ],
            session=session,
            # The squad index's, without which the match walks every squad row of every kept season.
            collation=GERMAN_COLLATION,
        )
        largest_kader = int(largest_kader_rows[0]["held"]) if largest_kader_rows else 0

        # Dated rows only, filtered in the query, since an undated matchday's null stringified to "None" sorts above every
        # date and would be reported as falling outside the season.
        spieltag_spans = [
            (str(row["start"]), str(row["end"]))
            for row in await pull_whole_from_db(
                collection=spieltage_collection,
                db_filter={"saison_id": saison_id, "start": {"$ne": None}, "end": {"$ne": None}},
                projection={"start": 1, "end": 1},
                session=session,
            )
        ]

        # Validated, not read raw: a season missing a rules key fails here rather than comparing
        # against a default nobody chose.
        stored_rules = FLSaisonRules.model_validate(stored_raw["rules"])
        stored_start_date = str(stored_raw["start_date"])
        # The stored start, in this transaction's snapshot: the date on the payload is what the edit
        # proposes, and a freeze lifted by the same save that changes the rules would be no freeze. A season started
        # too early is unlocked by one save moving its start and a second changing its rules.
        refuse(
            find_rules_freeze_refusal(
                saison_status=str(stored_raw["status"]),
                started=has_started(start_date=stored_start_date, today=today),
                stored=stored_rules,
                proposed=saison_data.rules,
            )
        )
        refuse(find_shape_refusal(stored=stored_rules, proposed=saison_data.rules, drawn=drawn))
        rules = find_rules_refusal(stored=stored_rules, proposed=saison_data.rules, occupancy_by_gruppe=occupancy, largest_kader=largest_kader)
        refuse_faults(
            # Listed first, so a start that cannot move leads the answer's code.
            find_saison_start_refusal(stored_start_date=stored_start_date, proposed_start_date=saison_data.start_date, taken_place=taken_place),
            find_saison_start_austritt_refusal(
                stored_start_date=stored_start_date, proposed_start_date=saison_data.start_date, austritt_stored=austritt_stored
            ),
            rules,
            # Behind the rules: the season's length is read off their schedule.
            find_saison_span_refusal(
                start_date=saison_data.start_date,
                end_date=saison_data.end_date,
                rules=None if rules else saison_data.rules,
                spieltag_spans=spieltag_spans,
            ),
            find_registrierung_window_refusal(start_date=saison_data.start_date, registrierung=saison_data.registrierung),
        )

        # `AFTER`, read back inside the transaction at no extra round trip: the version answered is the one this commit stores.
        patched = await patch_one_in_db(
            collection=saisons_collection,
            db_filter={"_id": saison_id},
            update={"$set": saison_data.model_dump(mode="json", exclude={"version"})},
            expected_version=saison_data.version,
            session=session,
            return_document=ReturnDocument.AFTER,
        )
        await record_act(collection=saisons_collection, action="saison.changed", saison_id=saison_id, session=session)

        # A result is a write to `spiele` alone, so a moved start writes the fixtures it was judged on:
        # a result landing under the judgement conflicts, and the retry refuses on it. A squad entry
        # and a matchday re-dating anchor `saisons` themselves, so the season write above is theirs.
        if saison_data.start_date != stored_raw["start_date"]:
            await anchor_in_db(collection=spiele_collection, db_filter={"saison_id": saison_id}, session=session)

        return FLVersionResponse(version=patched[VERSION_FIELD])

    # `transact`, not a bare `start_transaction`: a draw and an undraw write `saisons` too,
    # so one landing under a `$set` that changes something conflicts, and the retry judges the
    # season as that rival left it.
    patched = await transact(db, judge_and_write_the_rules)

    return patched


async def _judge_the_activation(
    *,
    saison_id: str,
    target_status: str,
    saisons_collection: ReadCollection,
    spiele_collection: ReadCollection,
    spieltage_collection: ReadCollection,
    session: AsyncClientSession | None,
) -> tuple[list[Any], APIError | None]:
    """The seasons activating this one would close, and why it must be refused, or `None`, judged alike by the write and the editor."""

    # `$ne` on the target, so re-activating the current season is not blocked by its own fixtures.
    outgoing = await pull_whole_from_db(
        collection=saisons_collection,
        db_filter={"status": "active", "_id": {"$ne": saison_id}},
        projection={"_id": 1},
        session=session,
    )
    outgoing_ids = [row["_id"] for row in outgoing]

    # None where nothing but the target holds `active` -- a fresh league, or a re-activation. One match owing a result is
    # the whole question, so the lookup stops at the first, and the knockout matches are read only where none does.
    outgoing_unplayed = bool(outgoing_ids) and (
        await spiele_collection.find_one({"saison_id": {"$in": outgoing_ids}, **unplayed_filter()}, projection={"_id": 1}, session=session)
        is not None
        or any(
            lacks_its_winner(spiel)
            for spiel in FLSpielListAdapter.validate_python(
                await pull_whole_from_db(
                    collection=spiele_collection,
                    db_filter={"saison_id": {"$in": outgoing_ids}, "saison_phase": {"$in": list(KNOCKOUT_PHASES)}},
                    session=session,
                )
            )
        )
    )

    # One call, so which of the two refusals an admin is shown stays the service's decision.
    # The target's own fixtures, not the outgoing season's: a league going live with nothing drawn
    # has no repair, activation writing `status` one way only.
    target_drawn = await spiele_collection.find_one({"saison_id": saison_id}, {"_id": 1}, session=session) is not None

    # `start` alone: `end` is dated with it, and a matchday half-dated is a shape no write here produces.
    spieltage_undated = await spieltage_collection.find_one({"saison_id": saison_id, "start": None}, {"_id": 1}, session=session) is not None

    return outgoing_ids, find_activation_refusal(
        target_status=target_status,
        target_drawn=target_drawn,
        spieltage_undated=spieltage_undated,
        outgoing_unplayed=outgoing_unplayed,
    )


async def _pull_recorded_fact_rows(
    *, spiele_collection: ReadCollection, saison_id: str, session: AsyncClientSession | None
) -> list[Mapping[str, Any]]:
    """The season's fixtures on the recorded-fact and taken-place predicates' own fields, so the projection never falls behind them."""

    return await pull_whole_from_db(
        collection=spiele_collection,
        db_filter={"saison_id": saison_id},
        projection=[*RECORDED_FACT_FIELDS, *TAKEN_PLACE_FIELDS],
        session=session,
    )


def _find_undraw_refusal_of(*, saison_status: str, recorded_spiele: int, berichte: int) -> APIError | None:
    """The undraw's whole judgement, in its order: its window, then the reports it would delete."""

    return find_undraw_refusal(saison_status=saison_status, recorded_spiele=recorded_spiele) or find_berichte_refusal(berichte=berichte)


@router.post(
    "/{saison_id}/activate",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Make this the active Saison",
)
async def activate_saison(
    saison_id: str,
    saisons_collection: SaisonsCollection,
    spiele_collection: SpieleCollection,
    spieltage_collection: SpieltageCollection,
    ban_list_collection: BanListCollection,
    db: DBClient,
) -> None:
    """Make this the active season, moving whichever holds `active` to `past`.

    The outgoing season must be finished, and every matchday of the target dated.
    """

    async def judge_and_roll_the_league_over(session: AsyncClientSession) -> None:
        # A season id naming nothing raises the 404 here, before any demotion.
        target_raw = await pull_one_from_db(
            collection=saisons_collection, db_filter={"_id": saison_id}, projection={"status": 1}, session=session
        )
        outgoing_ids, refusal = await _judge_the_activation(
            saison_id=saison_id,
            target_status=str(target_raw["status"]),
            saisons_collection=saisons_collection,
            spiele_collection=spiele_collection,
            spieltage_collection=spieltage_collection,
            session=session,
        )
        refuse(refusal)

        # Before the promotion: `uniq_saison_active` is checked at each write rather than at the
        # commit, so promoting first meets the incumbent and aborts the rollover.
        await patch_many_in_db(
            collection=saisons_collection,
            db_filter={"status": "active", "_id": {"$ne": saison_id}},
            update={"$set": {"status": "past"}},
            session=session,
        )

        # Raises the target's version even where it is already `active`, so a rival demoting it under
        # this rollover conflicts with the write and the retry judges it `past`.
        await patch_one_in_db(
            collection=saisons_collection,
            db_filter={"_id": saison_id},
            update={"$set": {"status": "active"}},
            session=session,
            expected_version=None,
            return_document=ReturnDocument.BEFORE,
        )

        # A fixture's save judges `saison_past` on a status it only reads, so the rollover writes what it writes:
        # one judged before this commit then conflicts, and its retry reads `past`. The club rows stay unanchored,
        # so a consent press committing across the rollover is not retried: the club move, the one row write
        # judging `saison_past`, and the club rename, which rewrites the rows of every season it reads as open, anchor
        # the season documents this demotion writes.
        if outgoing_ids:
            await anchor_in_db(collection=spiele_collection, db_filter={"saison_id": {"$in": outgoing_ids}}, session=session)

        await record_act(collection=saisons_collection, action="saison.activated", saison_id=saison_id, session=session)

        # `$lt` and not `$lte`: the season named on a row is the last one the ban covers, so the row
        # lapses on the activation of the season after it.
        lapsed = await delete_many_from_db(
            collection=ban_list_collection,
            db_filter={"barred_until_saison_id": {"$lt": saison_id}},
            session=session,
        )
        if lapsed.deleted_count:
            await record_act(
                collection=ban_list_collection,
                action="retention.bans",
                by=ACT_BY_SYSTEM,
                saison_id=saison_id,
                count=lapsed.deleted_count,
                session=session,
            )

    # `transact`, not a bare `start_transaction`: a draw filling the outgoing season or an
    # undraw emptying the target writes a season this one writes too, so it conflicts and the
    # retry judges the league again rather than closing it blind.
    await transact(db, judge_and_roll_the_league_over)


@router.post(
    "/{saison_id}/gruppen/swap",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Exchange two teams' groups",
)
async def swap_gruppen(
    saison_id: str,
    swap_data: FLSwapGruppenPayload,
    saisons_collection: SaisonsCollection,
    saison_teams_collection: SaisonTeamsCollection,
    spiele_collection: SpieleCollection,
    spielbestaetigungen_collection: SpielbestaetigungenReadCollection,
    schiedsrichter_collection: SchiedsrichterCollection,
    outbox_collection: OutboxCollection,
    db: DBClient,
    today: GermanDay,
    germany_now: GermanyNow,
) -> None:
    """Exchange the groups of two clubs entered in this season, as one write.

    Every group fixture fielding either club has that side rewritten with it, so each group stays a round robin; neither
    `tore` nor `austritt` moves. Each party a lifted call-off told a fixture is on is told what the exchange means for it.
    """

    async def exchange_the_two_gruppen(session: AsyncClientSession) -> None:
        both_ids = [swap_data.team1_id, swap_data.team2_id]

        rows = await pull_whole_from_db(
            collection=saison_teams_collection,
            db_filter={"saison_id": saison_id, "team_id": {"$in": both_ids}},
            projection=["team_id", "gruppe", "name"],
            session=session,
        )
        # Each stored group judged against the closed set before the first write: one outside it aborts the exchange
        # rather than being written onto the other club.
        gruppe_of = {row["team_id"]: FLGruppenNamesAdapter.validate_python(row["gruppe"]) for row in rows}
        name_of = {row["team_id"]: str(row["name"]) for row in rows}

        # A season id naming nothing, an id of any other width among them, raises the 404 here, ahead of the refusal about
        # clubs holding no row in it and of every write. Anchored, so the start and the status this is judged on belong to
        # its write set: `PATCH /saisons/{saison_id}` moves the one and `activate_saison` the other, each writing this
        # document, so either landing under the judgement conflicts and the retry judges the season it left.
        saison_raw = await pull_and_anchor_one_in_db(
            collection=saisons_collection, db_filter={"_id": saison_id}, projection={"status": 1, "start_date": 1}, session=session
        )

        refuse(
            find_gruppe_swap_refusal(
                team1_gruppe=gruppe_of.get(swap_data.team1_id),
                team2_gruppe=gruppe_of.get(swap_data.team2_id),
                saison_status=str(saison_raw["status"]),
                started=has_started(start_date=str(saison_raw["start_date"]), today=today),
            )
        )

        # Named and with each version, as the notices to the parties told and not asked since read them.
        stored = await pull_told_spiele(
            spiele_collection=spiele_collection,
            db_filter={
                "saison_id": saison_id,
                "saison_phase": "gruppenphase",
                "$or": [{"team1.team_id": {"$in": both_ids}}, {"team2.team_id": {"$in": both_ids}}],
            },
            session=session,
        )

        await _rewrite_gruppenphase_sides(
            spiele=list(stored.values()),
            team_ids=both_ids,
            spiele_collection=spiele_collection,
            session=session,
        )
        # No club holds an exit before the season's start, which a swap runs ahead of.
        changed = await pull_told_spiele(spiele_collection=spiele_collection, db_filter={"_id": {"$in": list(stored)}}, session=session)
        await owe_the_told_notices_in_session(
            changes=changes_keyed_by_version(stored=stored, changed=changed, austritte={}),
            saison_id=saison_id,
            spielbestaetigungen_collection=spielbestaetigungen_collection,
            saison_teams_collection=saison_teams_collection,
            schiedsrichter_collection=schiedsrichter_collection,
            outbox_collection=outbox_collection,
            now=germany_now,
            session=session,
        )

        for team_id, target_gruppe in (
            (swap_data.team1_id, gruppe_of[swap_data.team2_id]),
            (swap_data.team2_id, gruppe_of[swap_data.team1_id]),
        ):
            # A row nothing matches raises, and that aborts the transaction: it takes the first
            # write back rather than leaving one group a club short.
            await patch_one_in_db(
                collection=saison_teams_collection,
                db_filter={"saison_id": saison_id, "team_id": team_id},
                update={"$set": {"gruppe": target_gruppe}},
                session=session,
                expected_version=None,
                return_document=ReturnDocument.BEFORE,
            )
        # Both clubs in the one label, set off as the Protokoll sets off a row's parts, so its search finds the act by either.
        await record_act(
            collection=saisons_collection,
            action="saison.gruppen_swapped",
            saison_id=saison_id,
            label=" · ".join(name_of[team_id] for team_id in both_ids),
            session=session,
        )

    # `transact`, not a bare `start_transaction`: two admins on one season can write-conflict,
    # and a retry judges these rows as the rival left them.
    await transact(db, exchange_the_two_gruppen)


@router.post(
    "/{saison_id}/spielplan",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Draw this Saison's Spielplan",
)
async def post_spielplan(
    saison_id: str,
    saisons_collection: SaisonsCollection,
    saison_teams_collection: SaisonTeamsCollection,
    spiele_collection: SpieleCollection,
    spieltage_collection: SpieltageCollection,
    db: DBClient,
    today: GermanDay,
) -> None:
    """Draw the whole season at once, every matchday and every fixture undated, from the season's rules.

    A drawn season is drawn again after its undraw.
    """

    async def draw_the_whole_saison(session: AsyncClientSession) -> None:
        # A season id naming nothing raises the 404 here, ahead of any refusal about what it does not hold.
        saison_raw = await pull_one_from_db(collection=saisons_collection, db_filter={"_id": saison_id}, session=session)
        rules = FLSaisonRules.model_validate(saison_raw["rules"])

        # Whole: a truncated entry list draws a season short of teams and weighs a group occupancy no group holds.
        entered_rows = await pull_whole_from_db(
            collection=saison_teams_collection,
            db_filter={"saison_id": saison_id},
            projection=["team_id", "gruppe"],
            session=session,
        )

        occupancy = Counter(row["gruppe"] for row in entered_rows)

        refuse(
            find_spielplan_refusal(
                saison_status=str(saison_raw["status"]),
                spiele_drawn=await spiele_collection.count_documents({"saison_id": saison_id}, session=session),
                rules=rules,
                occupancy_by_gruppe=occupancy,
            )
        )

        # `stored=None`, the create's reading, judges the stored rules' numbers afresh and skips every rule weighing a
        # standing fixture, which a season not yet drawn holds none of, its refusal reaching the status line alone.
        refuse(find_shape_refusal(stored=None, proposed=rules))
        refuse(as_judged_on_stored_state(find_rules_refusal(stored=None, proposed=rules, occupancy_by_gruppe=occupancy)))

        # No fixture's payload judgement is asked: each judges one payload against a stored season and would see a draw
        # half written, so the construction is what is verified instead.
        drawn = draw_spielplan(
            saison_id=saison_id,
            rules=rules,
            entered=[EnteredTeam(row_id=row["_id"], team_id=row["team_id"], gruppe=row["gruppe"]) for row in entered_rows],
        )

        # Matchdays first: every fixture already carries the `spieltag_id` of a row in this list, the
        # draw having generated both ids together rather than reading one back.
        await post_many_to_db(collection=spieltage_collection, documents=drawn.spieltage, session=session)
        await post_many_to_db(collection=spiele_collection, documents=drawn.spiele, session=session)

        watermark = FLSaisonSpielplan(generated_at=today)
        # Raises the season's `version`, though no form saves `spielplan`: the draw fixes what the rules form may still
        # save, so a form read before it is refused rather than saved over a drawn season.
        await patch_one_in_db(
            collection=saisons_collection,
            db_filter={"_id": saison_id},
            update={"$set": {"spielplan": watermark.model_dump(mode="json")}},
            session=session,
            # Nothing here reads the result, and `AFTER` would re-read the whole season inside the
            # transaction to build one.
            expected_version=None,
            return_document=ReturnDocument.BEFORE,
        )
        await record_act(collection=saisons_collection, action="saison.spielplan_created", saison_id=saison_id, session=session)

    # `transact`, not a bare `start_transaction`, and a retry is safe because the draw
    # generates its own ids and wires by `spiel_nr`, never by one.
    await transact(db, draw_the_whole_saison)


@router.delete(
    "/{saison_id}/spielplan",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Undraw this Saison's Spielplan",
)
async def delete_spielplan(
    saison_id: str,
    saisons_collection: SaisonsCollection,
    spiele_collection: SpieleCollection,
    spieltage_collection: SpieltageCollection,
    spielbestaetigungen_collection: SpielbestaetigungenCollection,
    spielberichte_collection: SpielberichteCollection,
    aufstellungen_collection: AufstellungenCollection,
    pictures_collection: PicturesCollection,
    db: DBClient,
) -> None:
    """Return the season to undrawn: its matchdays and fixtures, their confirmations, reports, line-ups and pictures, and the draw's day.

    Undoing the draw reopens the shape rules to an edit and the groups to an entry.
    """

    async def undraw_the_whole_saison(session: AsyncClientSession) -> None:
        # A season id naming nothing raises the 404 here.
        saison_raw = await pull_one_from_db(collection=saisons_collection, db_filter={"_id": saison_id}, projection=["status"], session=session)

        # The stored rows, never the watermark: they are what the window weighs and the undraw removes.
        stored_spiele = await _pull_recorded_fact_rows(spiele_collection=spiele_collection, saison_id=saison_id, session=session)

        # A report written since this snapshot anchors its fixture and the season, which the undraw deletes and writes below,
        # so the two conflict and the retry counts it.
        refuse(
            _find_undraw_refusal_of(
                saison_status=str(saison_raw["status"]),
                recorded_spiele=sum(1 for spiel in stored_spiele if holds_a_recorded_fact(spiel)),
                berichte=await count_submitted_berichte(
                    spielberichte_collection=spielberichte_collection, saison_id=saison_id, session=session
                ),
            )
        )

        # All that names a fixture before the fixtures, and those before their matchdays, the reverse of the draw.
        await delete_many_from_db(collection=spielbestaetigungen_collection, db_filter={"saison_id": saison_id}, session=session)
        await delete_many_from_db(collection=spielberichte_collection, db_filter={"saison_id": saison_id}, session=session)
        await remove_the_saisons_aufstellungen(aufstellungen_collection=aufstellungen_collection, saison_id=saison_id, session=session)
        await delete_many_from_db(collection=pictures_collection, db_filter={"saison_id": saison_id}, session=session)
        await delete_many_from_db(collection=spiele_collection, db_filter={"saison_id": saison_id}, session=session)
        await delete_many_from_db(collection=spieltage_collection, db_filter={"saison_id": saison_id}, session=session)

        # Inside the transaction holding both removals: a season keeping its watermark while its fixtures
        # are gone would date a draw it no longer holds, and `$unset` is the shape a season nobody has drawn carries. It
        # raises the season's `version` as the draw's write does: the undraw reopens what the rules form may save.
        await patch_one_in_db(
            collection=saisons_collection,
            db_filter={"_id": saison_id},
            update={"$unset": {"spielplan": ""}},
            session=session,
            expected_version=None,
            return_document=ReturnDocument.BEFORE,
        )
        await record_act(collection=saisons_collection, action="saison.spielplan_deleted", saison_id=saison_id, session=session)

    # `transact`, not a bare `start_transaction`, and a retry is safe because the undraw
    # removes a set by filter rather than by any id it read.
    await transact(db, undraw_the_whole_saison)


async def _entered_teams(*, saison_teams_collection: ReadCollection, saison_id: str) -> list[Mapping[str, Any]]:
    """Every team this season holds, ordered as its other lists are."""

    return await pull_whole_from_db(
        collection=saison_teams_collection,
        db_filter={"saison_id": saison_id},
        projection=["team_id", "name", "kontakte", "austritt"],
        sort_by=[("name", 1)],
        collation=GERMAN_COLLATION,
    )


class _PlannedTeam(NamedTuple):
    """One team as a press made now would treat it, beside the live link it holds."""

    team: Mapping[str, Any]
    live: Mapping[str, Any] | None
    plan: InvitationMailPlan


async def _plan_the_mail(
    *,
    saison_id: str,
    saison_teams_collection: ReadCollection,
    invitations_collection: ReadCollection,
) -> list[_PlannedTeam]:
    """Every team of the season planned as the press decides each, read outside any transaction for the editor."""

    entered = await _entered_teams(saison_teams_collection=saison_teams_collection, saison_id=saison_id)
    team_ids = [team["team_id"] for team in entered]

    # Keyed on the teams just read rather than on the season alone: `uniq_invitation_live` makes that
    # at most one row per team, so this read cannot truncate and report a mailed team as unmailed.
    live = await pull_many_from_db(
        collection=invitations_collection,
        db_filter={"saison_id": saison_id, "team_id": {"$in": team_ids}, **LIVE_INVITATION},
        limit=len(team_ids) or 1,
        projection=dict(WITHOUT_TOKEN_HASH),
    )
    by_team = {row["team_id"]: row for row in live}

    planned: list[_PlannedTeam] = []
    for team in entered:
        invitation_raw = by_team.get(team["team_id"])
        plan = plan_invitation_mail(
            austritt=team.get("austritt"),
            kontakte=team.get("kontakte"),
            invitation_raw=invitation_raw,
        )
        planned.append(_PlannedTeam(team=team, live=invitation_raw, plan=plan))

    return planned


# What one team's share of the press came to, which the press's answer counts.
type _PressOutcome = Literal["mailed", "skipped", "failed"]


async def _mail_one_team(
    *,
    invitations_collection: AsyncCollection,
    outbox_collection: AsyncCollection,
    db: AsyncMongoClient,
    saison_id: str,
    team: Mapping[str, Any],
    records_the_press: bool,
    today: str,
    now: datetime,
) -> _PressOutcome:
    """One team's share of the press in a transaction of its own, so a conflict takes back no other team and no row stands unmailed."""

    async def mail_where_the_team_qualifies(session: AsyncClientSession) -> _PressOutcome:
        """The invite and its mails alone are read in-session; a retry re-decides on the withdrawal and the contacts the loop read."""

        live = await pull_many_from_db(
            collection=invitations_collection,
            db_filter=build_live_team_filter(saison_id=saison_id, team_id=team["team_id"]),
            limit=1,
            projection=dict(WITHOUT_TOKEN_HASH),
            session=session,
        )
        # A link already sent is read off the day stored on it, never off the Postausgang, whose row is erased a retention
        # after it settles: pressing twice mails nobody twice.
        plan = plan_invitation_mail(
            austritt=team.get("austritt"),
            kontakte=team.get("kontakte"),
            invitation_raw=live[0] if live else None,
        )

        if plan.skipped is not None:
            return "skipped"

        # A team whose mailed link an administrator replaced is mailed here, and told the earlier one no longer opens.
        replaced = (
            await invitations_collection.find_one(
                build_replaced_mailed_filter(saison_id=saison_id, team_id=team["team_id"]), projection={"_id": 1}, session=session
            )
            is not None
        )

        if live:
            # Its own row and never a new one, so a link copied off it and passed on by hand keeps opening beside the mailed ones.
            invitation_id = live[0]["_id"]
            await patch_one_in_db(
                collection=invitations_collection,
                db_filter={"_id": invitation_id},
                update=compose_sent_update(today=today),
                expected_version=None,
                session=session,
                return_document=ReturnDocument.BEFORE,
            )
        else:
            post_operation = await post_one_to_db(
                collection=invitations_collection,
                # No link of its own: each mail below mints one at its hand-out.
                document=compose_invitation(saison_id=saison_id, team_id=team["team_id"], token_hashes=[], sent_at=today),
                session=session,
            )
            invitation_id = post_operation.inserted_id
        await enqueue_mails(
            outbox_collection=outbox_collection,
            session=session,
            mails=owed_invitation_mails(
                invitation_id=invitation_id,
                team_id=team["team_id"],
                team_name=team["name"],
                saison_id=saison_id,
                recipients=plan.recipients,
                occasion="dispatch",
                replaces_mailed_link=replaced,
            ),
            now=now,
        )
        if records_the_press:
            await record_act(collection=invitations_collection, action="saison.invitations_dispatched", saison_id=saison_id, session=session)

        return "mailed"

    # Caught outside the session: a failure the session never sees leaves the transaction open on the
    # server.
    try:
        return await transact(db, mail_where_the_team_qualifies)
    except PyMongoError as failure:
        # Per team: every team already done is committed with its mails. A commit sent and never answered may have owed
        # this team's mails too, so its line says unknown rather than failed.
        uncertain = failure.has_error_label("UnknownTransactionCommitResult")
        fl_logger.error(
            "saisons.invitation_unminted",
            extra={
                "error_code": Code.UNKNOWN_OUTCOME if uncertain else Code.DATABASE_FAILED,
                "team_id": str(team["team_id"]),
                "saison_id": saison_id,
                "exception": type(failure).__name__,
            },
        )

        return "failed"


@router.post(
    "/{saison_id}/invitations/mail",
    summary="Mail every admitted team its link",
)
async def post_invitations_mail(
    saison_id: str,
    saison_teams_collection: SaisonTeamsCollection,
    invitations_collection: InvitationsCollection,
    saisons_collection: SaisonsCollection,
    outbox_collection: OutboxCollection,
    db: DBClient,
    today: GermanDay,
    germany_now: GermanyNow,
) -> FLInvitationsMailResponse:
    """Mail every admitted team of this season its registration link, the live one it holds or a new one, to its confirmed seats.

    A team that has left the season, holds no confirmed seat or was already sent its live link is skipped and left as it
    was, so pressing twice mails nobody twice, and a season taking no registration now refuses the press.
    """

    saison_raw = await pull_one_from_db(collection=saisons_collection, db_filter={"_id": saison_id}, projection=["status", "registrierung"])
    refuse(find_saison_past_refusal(saison_status=str(saison_raw["status"])))
    running = saison_takes_registrierungen(saison_status=saison_raw["status"], registrierung=saison_raw["registrierung"])
    refuse(find_invitation_send_refusal(running=running))

    entered = await _entered_teams(saison_teams_collection=saison_teams_collection, saison_id=saison_id)

    # Sequential rather than gathered: each team opens its own session, and sixteen at once would
    # hold sixteen against a pool sized for the whole application.
    outcomes: list[_PressOutcome] = []
    for team in entered:
        outcomes.append(
            await _mail_one_team(
                invitations_collection=invitations_collection,
                outbox_collection=outbox_collection,
                db=db,
                saison_id=saison_id,
                team=team,
                # One press across a transaction per team is one act, its row in the first team's that mails: a write
                # after the loop would meet the deadline the loop spent, and answer 500 over teams already mailed.
                records_the_press="mailed" not in outcomes,
                today=today,
                now=germany_now,
            )
        )

    return FLInvitationsMailResponse(mailed=outcomes.count("mailed"), failed=outcomes.count("failed"))
