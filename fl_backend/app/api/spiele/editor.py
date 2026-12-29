"""The match editor's one view read: the fixture, and everything its sections offer beside it or show of it."""

from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import Annotated, Any, Final, Literal

from pydantic import Field

from app.api.aufstellungen.schemas import FLAufstellungMarks, FLAufstellungSummary
from app.api.aufstellungen.services import aufstellung_marks, aufstellung_stands
from app.api.saisons.services import has_started
from app.api.schiedsrichter.services import ADDRESS_PATH, LISTED_NAME, LISTED_NAME_ORDER, LISTED_NAME_STAGE
from app.api.spielberichte.schemas import (
    FLSpielberichtBericht,
    FLSpielberichtCard,
    FLSpielberichtScorer,
    FLSpielberichtState,
    FLSpielberichtVorschlag,
)
from app.api.spielberichte.services import bericht_state_of, sides_changed
from app.api.spielbestaetigungen.crud import JUDGED_JUNCTION_FIELDS, pull_admin_rows
from app.api.spielbestaetigungen.schemas import FLSpielbestaetigungAnswer, FLSpielbestaetigungAppointment, FLSpielbestaetigungState
from app.api.spielbestaetigungen.services import (
    REQUEST_DAYS_AHEAD,
    AnsetzungState,
    austritte_of,
    due_by_of,
    find_enter_refusal,
    holds_an_open_vorschlag,
    joined_decision_of,
    lapsed_on,
    parties_due,
    reason_of,
    state_of,
)
from app.api.spiele.crud import BOOKED_SCHIEDSRICHTER_FIELDS, MEMBERSHIP_FIELDS, booked_schiedsrichter_of, membership_of
from app.api.spiele.schemas import (
    FLPatchSpielDataPayload,
    FLSpiel,
    FLSpielbestaetigungParty,
    FLSpielJoinedAdmin,
    FLSpielListAdapter,
    FLSpielTeamFieldPayload,
)
from app.api.spiele.services import (
    build_spiele_pipeline,
    find_eligibility_refusal,
    judge_schiedsrichter_booking,
    judge_spieltag_occupancy,
    stored_in_slice,
)
from app.core import clock
from app.core.collections import Collection
from app.core.concurrency import concurrently
from app.core.crud import GERMAN_COLLATION, VERSION_FIELD, aggregate_many_from_db, pull_many_from_db, pull_one_from_db, pull_whole_from_db
from app.core.exceptions import DocumentNotFoundError
from app.core.readonly import ReadCollection
from app.shared.einwilligung import seat_is_confirmed
from app.shared.einwilligung_evidence import is_given
from app.shared.folding import name_of
from app.shared.schemas.bounds import LIST_LIMIT_DEFAULT
from app.shared.schemas.custom import CustomDateString, CustomNonEmptyString, CustomObjectId, CustomOptionalDateString
from app.shared.schemas.literals import KONTAKT_SEATS, SIDES, FLSaisonStatus, FLSpielSide
from app.shared.schemas.responses import BaseReadModel


class FLSpielEditorSpielort(BaseReadModel):
    """A venue the editor offers: its name, the rent it defaults to, and the day it retired, null while it serves."""

    id: CustomObjectId = Field(validation_alias="_id", serialization_alias="id")
    name: CustomNonEmptyString
    default_mietpreis: int = Field(ge=0)
    inactive_since: CustomOptionalDateString


class FLSpielEditorBookingRefused(BaseReadModel):
    """Why the save refuses to book a referee onto the fixture as it stands."""

    reason: Literal["retired", "unconfirmed", "without_schein", "own_team"]


class FLSpielEditorBookingScheinExpires(BaseReadModel):
    """A referee whose licence ends before the fixture's day, which the save refuses to book onto it."""

    reason: Literal["schein_expires"]
    # The licence's last day, which the picker's note names.
    schein_expires_on: CustomDateString


class FLSpielEditorSchiedsrichter(BaseReadModel):
    """A referee the editor offers: their whole name, the fee they default to, and why the save refuses to book them here."""

    id: CustomObjectId = Field(validation_alias="_id", serialization_alias="id")
    # The address where the entry holds no name yet, as the administration's list names it.
    name: CustomNonEmptyString
    # Null while the league has set no fee, which leaves the editor's fee box for the booking's own payment.
    default_payment: Annotated[int, Field(ge=0)] | None
    # Why the save would refuse to book them on the fixture as it stands, null where it books them.
    refusal: Annotated[FLSpielEditorBookingRefused | FLSpielEditorBookingScheinExpires, Field(discriminator="reason")] | None


class FLSpielEditorTeam(BaseReadModel):
    """A club a knockout fixture's Begegnung offers for either side, by the name and shorthand its season row holds."""

    id: CustomObjectId
    name: CustomNonEmptyString
    # The plaque a side picked and not yet saved shows, as a fielded side's joined block carries it.
    shorthand: CustomNonEmptyString
    # A save fielding the club here either moves it off that fixture or is refused for it.
    on_spieltag: bool
    # Judged by the write's own eligibility and occupancy rules, on the side the club already holds.
    fieldable: bool


class FLSpielEditorSpieler(BaseReadModel):
    """A pupil a goal or a card names, by the names their record holds, both null where no record holds the pupil."""

    spieler_id: CustomObjectId
    first_name: str | None
    last_name: str | None


class FLSpielEditorBericht(BaseReadModel):
    """The fixture's report as the editor's Spielbericht section shows it: its goals, cards and remarks, and the result they propose.

    `version` is the report document's, which a save adopting the report or setting it aside sends back.
    """

    state: FLSpielberichtState
    # The sides fielding another club than the report's last write found there, served too where a call-off or a declared
    # loss gives the state.
    sides_changed: list[FLSpielSide]
    version: int
    ergebnis_vorschlag: FLSpielberichtVorschlag
    scorers: list[FLSpielberichtScorer]
    cards: list[FLSpielberichtCard]
    remarks: CustomNonEmptyString | None
    named: list[FLSpielEditorSpieler]


class FLSpielEditorAufstellungen(BaseReadModel):
    """Each side's line-up as the editor's line states it, the club the fixture fields there now; null where it has stored none."""

    team1: FLAufstellungSummary | None
    team2: FLAufstellungSummary | None


class FLSpielEditorAufstellungMarks(BaseReadModel):
    """Each side's line-up marks, whatever the season's status.

    Null for an open side, and on both sides of a fixture that owes no line-up: one with no day or hour, one decided or
    called off, or one fielding a club out by its day.
    """

    team1: FLAufstellungMarks | None
    team2: FLAufstellungMarks | None


class FLSpielbestaetigungEditorRow(BaseReadModel):
    """A Spielbestätigung row as the match editor reads it, the state it stands in, a closed row's included, and the league's acts it takes.

    Never `vorschlag`: an open row reads `valid` while its party may still answer.
    """

    # The row the league's acts on it write by.
    id: CustomObjectId = Field(validation_alias="_id", serialization_alias="id")
    party: FLSpielbestaetigungParty
    # The slot the row asked about, which an answer about a slot the match has left is shown beside.
    ansetzung: FLSpielbestaetigungAppointment
    # Null until the party was owed a mail, so a row nobody could be asked on reads as never asked.
    asked_at: CustomOptionalDateString
    answer: FLSpielbestaetigungAnswer | None
    state: FLSpielbestaetigungState
    # The day the party's answer is due by: a club's `deadline`, and a referee's slot, whom no deadline binds.
    due_by: CustomDateString
    # The day its answer lapsed, `due_by`; null on an answered row, on one a call-off or a move ended, and on one an exit
    # or a decision ended before its answer was due.
    lapsed_on: CustomDateString | None
    # Whether the league may enter the party's Zusage, as the write judges it: a lapsed row may take one and a row the
    # kick-off or a move ended may not, which `state` alone does not tell apart.
    enterable: bool
    # The club's standing proposal, which „Übernehmen“ and „Verwerfen“ act on; null on every other row.
    vorschlag_open: FLSpielbestaetigungAppointment | None


class FLSpielEditorWithoutEinwilligung(BaseReadModel):
    """One of the match's people a picture may not show everywhere, a pupil by what a picture shows: club and shirt."""

    name: str
    # Where a picture may show them all the same; never both.
    website: bool
    instagram: bool
    # The side whose club's squad the pupil is in; null for a contact person and the referee.
    side: FLSpielSide | None = None
    # Null too where the pupil's squad row holds none.
    nummer: str | None = None


class FLSpieleAdminSingleResponse(BaseReadModel):
    """One fixture for the match editor, money and `version` included, and all its sections offer and show beside it."""

    spiel: FLSpielJoinedAdmin
    # The matchday's own days, both null while it is undated; a save past the end moves the end.
    spieltag_start: CustomOptionalDateString
    spieltag_end: CustomOptionalDateString
    # The day the hourly pass first asks a club, and a booked referee, it has not asked about the fixture as it stands; null
    # where it asks none, the fixture lacking what a request names, decided, past, or of a season the pass does not run for.
    request_on: CustomOptionalDateString
    schiedsrichter_request_on: CustomOptionalDateString
    # On the response rather than on the fixture: the editor alone asks it, to open a finished season's match read-only,
    # which the save refuses, and a fixture carries no season-scoped state.
    saison_status: FLSaisonStatus
    # `has_started` on the season's start, as the save judges it: before it the save takes no result, so the editor
    # locks the result's fields.
    saison_begun: bool
    elfmeterschiessen_in_gruppenphase: bool
    # Every live venue and referee, and the fixture's own where it has retired, so a booking stays named.
    spielorte: list[FLSpielEditorSpielort]
    schiedsrichter: list[FLSpielEditorSchiedsrichter]
    # Null on a group fixture, whose sides the draw sets and no save picks.
    teams: list[FLSpielEditorTeam] | None
    # Null where the fixture holds no report.
    spielbericht: FLSpielEditorBericht | None
    # The fixture's Spielbestätigungen, newest first, as an administrator reads them.
    spielbestaetigungen: list[FLSpielbestaetigungEditorRow]
    aufstellungen: FLSpielEditorAufstellungen
    aufstellung_marks: FLSpielEditorAufstellungMarks
    # In upload order.
    photo_ids: list[CustomObjectId]
    # The match's people without a media consent, each person once: the pupils by name, then the contact people and the referee.
    without_einwilligung: list[FLSpielEditorWithoutEinwilligung]


async def _junctions_of(
    rows: Sequence[Mapping[str, Any]], *, saison_id: str, saison_teams_collection: ReadCollection
) -> list[Mapping[str, Any]]:
    """The season rows of every club the Spielbestätigungen's Ansetzungen name, as `state_of` judges a row against them."""

    team_ids = {team_id for row in rows for team_id in (row["ansetzung"]["team1_id"], row["ansetzung"]["team2_id"])}
    if not team_ids:
        return []

    return await pull_whole_from_db(
        collection=saison_teams_collection,
        db_filter={"saison_id": saison_id, "team_id": {"$in": list(team_ids)}},
        projection=JUDGED_JUNCTION_FIELDS,
    )


async def _none() -> None:
    """The part a group fixture has none of, awaited beside the reads a knockout fixture makes in its place."""

    return None


def _offered(booked: CustomObjectId | None) -> Mapping[str, Any]:
    """Every live row, and the booked one whatever it is, so a fixture booked onto a retired row still names it."""

    return {"$or": [{"inactive_since": None}, *([] if booked is None else [{"_id": booked}])]}


def _fielding(stored: FLSpiel, team_id: CustomObjectId) -> FLPatchSpielDataPayload:
    """The save that fields this club by hand on the side it already holds, else the first, everything else as stored."""

    payload = FLPatchSpielDataPayload.model_validate(stored.model_dump(include=set(FLPatchSpielDataPayload.model_fields)))
    side = "team2" if stored.team2 is not None and stored.team2.team_id == team_id else "team1"
    held = getattr(stored, side)
    tore = held.tore if held is not None and held.team_id == team_id else None
    # The side's source cleared, as a hand-picked side is saved, since the resolution leaves a side without a source as it stands.
    return payload.model_copy(update={side: FLSpielTeamFieldPayload(team_id=team_id, tore=tore), f"{side}_quelle": None})


async def _teams_of(
    *,
    spiel: FLSpielJoinedAdmin,
    spiele_collection: ReadCollection,
    saison_teams_collection: ReadCollection,
) -> list[FLSpielEditorTeam]:
    """Every club holding a row for the fixture's season, in the German order of their names, each judged by the write's own rules."""

    # Whole, as the save reads its season and its clubs.
    spiele_raw, rows = await concurrently(
        pull_whole_from_db(collection=spiele_collection, db_filter={"saison_id": spiel.saison_id}),
        pull_whole_from_db(
            collection=saison_teams_collection,
            db_filter={"saison_id": spiel.saison_id},
            sort_by=[("name", 1)],
            projection=[*MEMBERSHIP_FIELDS, "shorthand"],
            collation=GERMAN_COLLATION,
        ),
    )
    saison = FLSpielListAdapter.validate_python(spiele_raw)
    stored = stored_in_slice(spiel.id, saison)
    membership = {row["team_id"]: membership_of(row) for row in rows}

    def judged(row: Mapping[str, Any]) -> FLSpielEditorTeam:
        team_id = row["team_id"]
        payload = _fielding(stored, team_id)
        verdict = judge_spieltag_occupancy(spiel.id, payload, saison)
        return FLSpielEditorTeam(
            id=team_id,
            name=membership[team_id].name,
            shorthand=row["shorthand"],
            on_spieltag=verdict.refusal is not None or len(verdict.releases) > 0,
            fieldable=verdict.refusal is None and not find_eligibility_refusal(spiel.id, payload, saison, membership),
        )

    return [judged(row) for row in rows]


async def _spielbericht_of(
    *,
    spiel_raw: Mapping[str, Any],
    spieler_collection: ReadCollection,
    spielberichte_collection: ReadCollection,
) -> FLSpielEditorBericht | None:
    """The report as the administrator's panel composes it: its goals, its cards and its remarks."""

    document = await spielberichte_collection.find_one({"spiel_id": spiel_raw["_id"]}, {"bericht": 1, VERSION_FIELD: 1})
    if document is None:
        return None

    bericht = FLSpielberichtBericht.model_validate(document["bericht"])
    named = sorted({entry.spieler_id for entry in [*bericht.scorers, *bericht.cards] if entry.spieler_id is not None})
    # The pupils the goals and cards name, off their own records: the page names nobody else the report names.
    people = (
        []
        if not named
        else await pull_whole_from_db(
            collection=spieler_collection,
            db_filter={"_id": {"$in": named}},
            projection=["first_name", "last_name"],
        )
    )
    found = {person["_id"]: person for person in people}

    return FLSpielEditorBericht(
        # Against the editor's own read of the fixture, which holds every stored field the report's state reads.
        state=bericht_state_of(bericht, spiel_raw),
        sides_changed=sorted(sides_changed(dict(bericht.sides), spiel_raw)),
        version=document[VERSION_FIELD],
        ergebnis_vorschlag=bericht.ergebnis_vorschlag,
        scorers=bericht.scorers,
        cards=bericht.cards,
        remarks=bericht.remarks,
        # A pupil erased since keeps the goal or the card and names nobody, as the report's own read serves them.
        named=[
            FLSpielEditorSpieler(
                spieler_id=spieler_id,
                first_name=found.get(spieler_id, {}).get("first_name"),
                last_name=found.get(spieler_id, {}).get("last_name"),
            )
            for spieler_id in named
        ],
    )


async def _aufstellungen_of(
    *, spiel: FLSpielJoinedAdmin, spiel_raw: Mapping[str, Any], aufstellungen_collection: ReadCollection, now: datetime
) -> tuple[FLSpielEditorAufstellungen, FLSpielEditorAufstellungMarks]:
    """Each side's stored line-up, counted, and its marks at `now`: picked by the club the fixture fields there now, never by a side."""

    # A club a knockout correction replaced keeps its line-up, which no side then names.
    fielded = {side: field.team_id for side in SIDES if (field := getattr(spiel, side)) is not None}
    stored_raw = await pull_whole_from_db(
        collection=aufstellungen_collection,
        db_filter={"spiel_id": spiel.id, "team_id": {"$in": list(fielded.values())}},
        projection=["team_id", "spieler.starts"],
    )
    stored_by_team: dict[Any, Mapping[str, Any]] = {row["team_id"]: row for row in stored_raw}
    owes_none = joined_decision_of(spiel_raw) is not None

    def summary_of(side: FLSpielSide) -> FLAufstellungSummary | None:
        saved = None if side not in fielded else stored_by_team.get(fielded[side])
        if saved is None:
            return None
        entries = saved["spieler"]
        return FLAufstellungSummary(count=len(entries), starters=sum(entry["starts"] for entry in entries))

    def marks_of(side: FLSpielSide) -> FLAufstellungMarks | None:
        if owes_none or side not in fielded:
            return None
        stored = aufstellung_stands(stored_by_team.get(fielded[side]))
        return aufstellung_marks(date=spiel.date, time=spiel.time, stored=stored, now=now)

    return (
        FLSpielEditorAufstellungen(team1=summary_of("team1"), team2=summary_of("team2")),
        FLSpielEditorAufstellungMarks(team1=marks_of("team1"), team2=marks_of("team2")),
    )


async def _photo_ids_of(*, spiel_id: CustomObjectId, pictures_collection: ReadCollection) -> list[CustomObjectId]:
    rows = await pull_whole_from_db(collection=pictures_collection, db_filter={"owner_id": spiel_id}, projection=["_id"])

    # Sorted here, so the database sorts no picture's bytes.
    return sorted(row["_id"] for row in rows)


async def _without_einwilligung(
    *,
    spiel: FLSpielJoinedAdmin,
    saison_spieler_collection: ReadCollection,
    saison_teams_collection: ReadCollection,
    schiedsrichter_collection: ReadCollection,
) -> list[FLSpielEditorWithoutEinwilligung]:
    """Both squads with the players taken out, both clubs' confirmed seats and the referee, each listed where a media consent is missing."""

    side_of: dict[Any, FLSpielSide] = {field.team_id: side for side in SIDES if (field := getattr(spiel, side)) is not None}
    of_the_teams = {"saison_id": spiel.saison_id, "team_id": {"$in": list(side_of)}}
    # Anything but a stored yes withholds, a record its person never confirmed included.
    withheld = {"$or": [{f"einwilligung.{choice}": {"$ne": True}} for choice in ("website_media", "instagram_media")]}
    consents = {"einwilligung.website_media": 1, "einwilligung.instagram_media": 1}
    kader, junctions, schiedsrichter = await concurrently(
        aggregate_many_from_db(
            collection=saison_spieler_collection,
            pipeline=[
                {"$match": of_the_teams},
                {
                    "$lookup": {
                        "from": Collection.SPIELER,
                        "localField": "spieler_id",
                        "foreignField": "_id",
                        "pipeline": [{"$match": withheld}, {"$project": {"_id": 0, "first_name": 1, "last_name": 1, "email": 1, **consents}}],
                        "as": "person",
                    }
                },
                # A pupil whose consent stands joined none, and goes here.
                {"$unwind": "$person"},
                {"$sort": {"person.last_name": 1, "person.first_name": 1, "spieler_id": 1}},
                {"$project": {"_id": 0, "team_id": 1, "nummer": 1, "person": 1}},
            ],
            collation=GERMAN_COLLATION,
        ),
        pull_whole_from_db(collection=saison_teams_collection, db_filter=of_the_teams, projection=["kontakte"]),
        pull_whole_from_db(
            collection=schiedsrichter_collection,
            db_filter={"_id": None if spiel.schiedsrichter is None else spiel.schiedsrichter.schiedsrichter_id, **withheld},
            projection={"name": LISTED_NAME, ADDRESS_PATH: 1, **consents},
        ),
    )
    seated = [(junction["kontakte"] or {}).get(seat) for junction in junctions for seat in KONTAKT_SEATS]
    kontakte = [person for person in seated if seat_is_confirmed(person)]

    # Once each by address, since one person may hold two seats or play and hold one, while two may share a name; the first
    # record names them, and a channel any of their records withholds is withheld.
    listed: dict[str, FLSpielEditorWithoutEinwilligung] = {}

    def add(address: str, block: Mapping[str, Any] | None, **shown: Any) -> None:
        held = listed.get(address)
        website = is_given(block, "website_media") and (held is None or held.website)
        instagram = is_given(block, "instagram_media") and (held is None or held.instagram)
        if held is not None:
            listed[address] = held.model_copy(update={"website": website, "instagram": instagram})
        elif not (website and instagram):
            listed[address] = FLSpielEditorWithoutEinwilligung(website=website, instagram=instagram, **shown)

    for row in kader:
        person = row["person"]
        add(person["email"], person.get("einwilligung"), name=name_of(person), side=side_of[row["team_id"]], nummer=row["nummer"])
    for person in kontakte:
        add(person["email"], person["einwilligung"], name=name_of(person))
    for person in schiedsrichter:
        add(person["kontakt"]["email"], person.get("einwilligung"), name=person["name"])

    return list(listed.values())


SPIELTAG_SPAN_AS: Final = "spieltag_span"


def request_day_of(
    *,
    spiel_raw: Mapping[str, Any],
    rows: Sequence[Mapping[str, Any]],
    saison_status: FLSaisonStatus,
    now: datetime,
    kind: Literal["team", "schiedsrichter"],
) -> str | None:
    """The first day the pass asks a party of this `kind` about the fixture as it stands, or `None`."""

    date = spiel_raw.get("date")
    if saison_status != "active" or date is None:
        return None

    today = clock.german_day(now)
    # A fixture asked about before is asked about a change at once, however far out it went.
    day = today if rows else max(today, clock.days_after(day=date, days=-REQUEST_DAYS_AHEAD))
    austritte = {
        side["team_id"]: side["austritt"]["date"] for side in (spiel_raw.get("team1"), spiel_raw.get("team2")) if side and side["austritt"]
    }
    at = now if day == today else clock.german_instant(day, "00:00:00")

    # The window already judged by the day picked, so the rest of the pass's judgement decides.
    due = parties_due(spiel=spiel_raw, austritte=austritte, now=at, asked_before=True)
    return day if any(party["kind"] == kind for party in due) else None


async def read_spiel_editor(
    *,
    spiel_id: CustomObjectId,
    spiele_collection: ReadCollection,
    saisons_collection: ReadCollection,
    spielorte_collection: ReadCollection,
    schiedsrichter_collection: ReadCollection,
    spieler_collection: ReadCollection,
    spielberichte_collection: ReadCollection,
    spielbestaetigungen_collection: ReadCollection,
    saison_teams_collection: ReadCollection,
    aufstellungen_collection: ReadCollection,
    saison_spieler_collection: ReadCollection,
    pictures_collection: ReadCollection,
    now: datetime,
) -> FLSpieleAdminSingleResponse:
    """Everything the match editor shows, the fixture first: `document_not_found` for an id no fixture holds."""

    spiele_raw = await aggregate_many_from_db(
        collection=spiele_collection,
        pipeline=[
            *build_spiele_pipeline(db_filter={"_id": spiel_id}),
            {
                "$lookup": {
                    "from": Collection.SPIELTAGE,
                    "localField": "spieltag_id",
                    "foreignField": "_id",
                    "pipeline": [{"$project": {"_id": 0, "start": 1, "end": 1}}],
                    "as": SPIELTAG_SPAN_AS,
                }
            },
        ],
        limit=1,
    )
    if not spiele_raw:
        raise DocumentNotFoundError()
    spiel = FLSpielJoinedAdmin.model_validate(spiele_raw[0])
    # A fixture whose matchday the read finds none of is bounded by no span, as the save judges it.
    span = next(iter(spiele_raw[0][SPIELTAG_SPAN_AS]), {"start": None, "end": None})

    booked_spielort = None if spiel.spielort is None else spiel.spielort.spielort_id
    booked_schiedsrichter = None if spiel.schiedsrichter is None else spiel.schiedsrichter.schiedsrichter_id

    # The rest named by the fixture alone, so read beside one another.
    (
        saison_raw,
        spielorte_raw,
        schiedsrichter_raw,
        teams,
        spielbericht,
        spielbestaetigungen_raw,
        (aufstellungen, marks),
        (photo_ids, without_einwilligung),
    ) = await concurrently(
        # Read as the save's judgement reads it, so the editor opens read-only on exactly the season the write refuses.
        pull_one_from_db(
            collection=saisons_collection,
            db_filter={"_id": spiel.saison_id},
            projection=["status", "start_date", "rules.points.kind"],
        ),
        pull_many_from_db(
            collection=spielorte_collection,
            db_filter=_offered(booked_spielort),
            limit=LIST_LIMIT_DEFAULT,
            sort_by=[("name", 1)],
            projection=["name", "default_mietpreis", "inactive_since"],
            collation=GERMAN_COLLATION,
        ),
        # Named and ordered as the administration's list is, an entry without its names by its address.
        aggregate_many_from_db(
            collection=schiedsrichter_collection,
            pipeline=[
                {"$match": _offered(booked_schiedsrichter)},
                LISTED_NAME_STAGE,
                LISTED_NAME_ORDER,
                {"$limit": LIST_LIMIT_DEFAULT},
                {"$project": {"name": 1, "default_payment": 1, **dict.fromkeys(BOOKED_SCHIEDSRICHTER_FIELDS, 1)}},
            ],
            collation=GERMAN_COLLATION,
        ),
        _none()
        if spiel.saison_phase == "gruppenphase"
        else _teams_of(spiel=spiel, spiele_collection=spiele_collection, saison_teams_collection=saison_teams_collection),
        _spielbericht_of(spiel_raw=spiele_raw[0], spieler_collection=spieler_collection, spielberichte_collection=spielberichte_collection),
        # The administrator's read of Spielbestätigungen, so no seat's address reaches the editor.
        pull_admin_rows(
            spielbestaetigungen_collection=spielbestaetigungen_collection,
            db_filter={"saison_id": spiel.saison_id, "spiel_id": spiel_id},
        ),
        _aufstellungen_of(spiel=spiel, spiel_raw=spiele_raw[0], aufstellungen_collection=aufstellungen_collection, now=now),
        concurrently(
            _photo_ids_of(spiel_id=spiel_id, pictures_collection=pictures_collection),
            _without_einwilligung(
                spiel=spiel,
                saison_spieler_collection=saison_spieler_collection,
                saison_teams_collection=saison_teams_collection,
                schiedsrichter_collection=schiedsrichter_collection,
            ),
        ),
    )
    junctions = await _junctions_of(spielbestaetigungen_raw, saison_id=spiel.saison_id, saison_teams_collection=saison_teams_collection)
    ansetzung_state = AnsetzungState(spiel=spiele_raw[0], junctions=junctions)
    austritte = austritte_of(ansetzung_state.junctions)

    def editor_row(row: Mapping[str, Any]) -> FLSpielbestaetigungEditorRow:
        reason = reason_of(spielbestaetigung_raw=row, ansetzung_state=ansetzung_state, now=now)
        # A proposal stands as the acts on it judge it.
        proposing = holds_an_open_vorschlag(spielbestaetigung_raw=row, ansetzung_state=ansetzung_state, now=now)
        return FLSpielbestaetigungEditorRow.model_validate(
            {
                **row,
                "state": state_of(spielbestaetigung_raw=row, ansetzung_state=ansetzung_state, now=now, vorschlag_open=None),
                "due_by": due_by_of(row),
                "lapsed_on": lapsed_on(spielbestaetigung_raw=row, reason=reason, spiel=ansetzung_state.spiel, austritte=austritte, now=now),
                "enterable": find_enter_refusal(spielbestaetigung_raw=row, ansetzung_state=ansetzung_state, now=now) is None,
                "vorschlag_open": row["answer"]["vorschlag"] if proposing else None,
            }
        )

    sides = [side.team_id for side in (spiel.team1, spiel.team2) if side is not None]
    today = clock.german_day(now)

    def refusal_of(row: Mapping[str, Any]) -> Mapping[str, Any] | None:
        refusal = judge_schiedsrichter_booking(booked_schiedsrichter_of(row), date=spiel.date, team_ids=sides, today=today)
        if refusal is None:
            return None
        return {"reason": refusal.reason, **({} if refusal.schein_expires_on is None else {"schein_expires_on": refusal.schein_expires_on})}

    def request_on(kind: Literal["team", "schiedsrichter"]) -> str | None:
        return request_day_of(spiel_raw=spiele_raw[0], rows=spielbestaetigungen_raw, saison_status=saison_raw["status"], now=now, kind=kind)

    return FLSpieleAdminSingleResponse(
        spiel=spiel,
        spieltag_start=span["start"],
        spieltag_end=span["end"],
        request_on=request_on("team"),
        schiedsrichter_request_on=request_on("schiedsrichter"),
        saison_status=saison_raw["status"],
        saison_begun=has_started(start_date=str(saison_raw["start_date"]), today=clock.german_day(now)),
        elfmeterschiessen_in_gruppenphase=saison_raw["rules"]["points"]["kind"] == "elfmeterschiessen",
        spielorte=[FLSpielEditorSpielort.model_validate(row) for row in spielorte_raw],
        schiedsrichter=[FLSpielEditorSchiedsrichter.model_validate({**row, "refusal": refusal_of(row)}) for row in schiedsrichter_raw],
        teams=teams,
        spielbericht=spielbericht,
        spielbestaetigungen=[editor_row(row) for row in spielbestaetigungen_raw],
        aufstellungen=aufstellungen,
        aufstellung_marks=marks,
        photo_ids=photo_ids,
        without_einwilligung=without_einwilligung,
    )
