"""The Übersicht: one season's open work, each kind on its card, read in one aggregation."""

from collections.abc import Iterable, Mapping, Sequence
from datetime import datetime
from typing import Annotated, Any, Final, Literal, assert_never, get_args

from pydantic import BaseModel, Field

from app.api.aufstellungen.services import aufstellung_marks, aufstellung_stands
from app.api.bewerbungen.services import (
    build_bewerbungen_sort,
    pending_seats,
    seat_counts_of,
)
from app.api.saisons.services import entry_is_a_nominee, lacks_its_winner
from app.api.schiedsrichter.services import LISTED_NAME
from app.api.spielberichte.schemas import FLSpielberichtBericht
from app.api.spielberichte.services import FLSpielberichtOpenState, bericht_state_of, build_state_pipeline, is_open
from app.api.spielbestaetigungen.schemas import FLSpielbestaetigungAppointment
from app.api.spielbestaetigungen.services import (
    build_triage_rows_filter,
    due_by_of,
    joined_decision_of,
    lapsed_on,
    reason_to_close,
)
from app.api.spiele.schemas import (
    SONDEREREIGNIS_OWING_NOTHING,
    FLBookingResource,
    FLBracketFault,
    FLBracketFaultBooking,
    FLBracketFaultClash,
    FLBracketFaultGruppe,
    FLBracketFaultOccupant,
    FLBracketFaultSpiel,
    FLBracketFaultSpieltag,
    FLBracketFaultWiring,
    FLSpielbestaetigungParty,
    FLSpielJoinedAdmin,
    FLSpielJoinedInternal,
    team_id_of,
)
from app.api.spiele.services import build_spiele_pipeline
from app.api.teams.services import offered_gruppen
from app.core import clock
from app.core.collections import Collection
from app.shared.schemas.custom import CustomDateString, CustomNonEmptyString, CustomObjectId, CustomOptionalDateString
from app.shared.schemas.literals import KONTAKT_SEATS, SIDES, SIGNATORY_SEATS, FLAustrittType, FLGruppenNames
from app.shared.schemas.responses import BaseReadModel

# The cards, in the urgency order the page shows them: what is due by a deadline, the results, the clubs, the fixtures'
# slots and casts, then the applications.
type FLOverviewCardName = Literal["due", "ergebnisse", "teams", "dates", "bewerbungen"]

# A missing referee is one kind, since nobody booked and a decline ask the same act.
type FLOverviewGapKind = Literal[
    "aufstellung_missing", "ergebnis_missing", "appointment_missing", "spielort_missing", "schiedsrichter_missing", "team_missing", "called_off"
]

type FLOverviewAnswerKind = Literal["spielbestaetigung_overdue", "spielbestaetigung_due"]

type FLOverviewKind = (
    FLOverviewGapKind
    | FLOverviewAnswerKind
    | Literal[
        "spielbericht_open",
        "vorschlag_open",
        "bracket_fault",
        "gruppe_short",
        "spielplan_missing",
        "kontakt_missing",
        "kader_waiting",
        "bewerbungsfenster_missing",
        "bewerbung",
    ]
)

# Which card each kind of open work stands on, in the order of the rows within a card, save that the fixtures of `dates`
# stand by day first; a fixture standing for several kinds on one card stands once, for the first of them.
CARD_OF: Final[Mapping[FLOverviewKind, FLOverviewCardName]] = {
    "spielbestaetigung_overdue": "due",
    "spielbestaetigung_due": "due",
    # After an answer owed, which says whether the match is played at all.
    "aufstellung_missing": "due",
    # A report to adopt before a result missing: on a fixture played without one, the report is how the result comes.
    "spielbericht_open": "ergebnisse",
    "ergebnis_missing": "ergebnisse",
    # The clubs before the fixtures: a group short of clubs holds up the draw, nobody of a club without a confirmed seat
    # may agree to a match or admit a pupil, and no line-up may name a pupil the league has not released.
    "gruppe_short": "teams",
    "kontakt_missing": "teams",
    "kader_waiting": "teams",
    "spielplan_missing": "dates",
    "vorschlag_open": "dates",
    # A fault before a booking missing: its repair can move the fixture or change its clubs, so a booking made first may go again.
    "bracket_fault": "dates",
    "appointment_missing": "dates",
    "spielort_missing": "dates",
    "schiedsrichter_missing": "dates",
    "team_missing": "dates",
    "called_off": "dates",
    "bewerbungsfenster_missing": "bewerbungen",
    "bewerbung": "bewerbungen",
}

KIND_ORDER: Final[Mapping[FLOverviewKind, int]] = {kind: place for place, kind in enumerate(CARD_OF)}

CARDS: Final[tuple[FLOverviewCardName, ...]] = get_args(FLOverviewCardName.__value__)

# What the season's one document carries beside its own `rules`, each the `as` of one `$lookup`.
SPIELE_AS: Final = "spiele"
QUEUE_ROWS_AS: Final = "queue_rows"
SPIELBERICHTE_AS: Final = "spielberichte"
AUFSTELLUNGEN_AS: Final = "aufstellungen"
BEWERBUNGEN_AS: Final = "bewerbungen"
PICKED_TEAM_AS: Final = "picked_team"
GRUPPEN_AS: Final = "gruppen"
SAISON_TEAMS_AS: Final = "saison_teams"
KADER_WAITING_AS: Final = "kader_waiting"
PLANNED_AS: Final = "planned"
BEWERBUNGEN_SAISON_AS: Final = "bewerbungen_saison_id"

# The stored keys of a confirmation row this module reads raw, named once so the stored rename finds them: no model
# of the rows serves the subset a card needs.
ROW_PARTY: Final = "party"
ROW_ANSWER: Final = "answer"


class FLOverviewSpielRow(BaseModel):
    """A fixture lacking what its kind names, or called off and so waiting for another day."""

    kind: FLOverviewGapKind
    spiel: FLSpielJoinedAdmin


class FLOverviewParty(BaseModel):
    """One party's open confirmation row, a club's or the booked referee's: the row „Zusage eintragen“ records its agreement on.

    `name` is the one its own record holds.
    """

    spielbestaetigung_id: CustomObjectId
    party: FLSpielbestaetigungParty
    name: CustomNonEmptyString
    # Null where the request was never mailed, its club holding no confirmed signatory seat, so the league enters its Zusage.
    asked_at: CustomOptionalDateString
    # A club's stored deadline, and a referee's slot, whom no deadline binds.
    due_by: CustomDateString
    # Null while the party may still answer, as a referee may until the kick-off.
    lapsed_on: CustomDateString | None


class FLOverviewSpielbestaetigungRow(BaseModel):
    """A fixture whose parties owe their answer: overdue where one party's answer has lapsed, else still due."""

    kind: FLOverviewAnswerKind
    spiel: FLSpielJoinedAdmin
    # Every party of the fixture still owing its answer, so the act offers each one still open.
    parties: list[FLOverviewParty]


class FLOverviewVorschlagRow(BaseModel):
    """A club's decline proposing another date and hour, neither adopted nor discarded; its row is the one both acts write."""

    kind: Literal["vorschlag_open"]
    spiel: FLSpielJoinedAdmin
    spielbestaetigung_id: CustomObjectId
    team_id: CustomObjectId
    vorschlag: FLSpielbestaetigungAppointment
    # The club's own words on its decline, which the discard question shows.
    reason: CustomNonEmptyString | None


class FLOverviewSpielberichtRow(BaseModel):
    """A report awaiting the administrator: not yet adopted or set aside, changed since, or written for other clubs."""

    kind: Literal["spielbericht_open"]
    spiel: FLSpielJoinedAdmin
    state: FLSpielberichtOpenState


class FLOverviewFaultPlatz(BaseModel):
    """A placing a slot waits on that its group cannot hand it: the group holds too few clubs, or no rule breaks a tie."""

    reason: Literal["gruppe_too_small", "tie_unresolved"]
    gruppe: FLGruppenNames
    platz: int = Field(gt=0)


class FLOverviewFaultWiring(BaseModel):
    """Wiring of the bracket the season cannot hold, whatever its shape, or a result standing where the bracket names another club."""

    reason: Literal["wiring", "result_stands"]


class FLOverviewFaultDeparted(BaseModel):
    """A club fielded on or after the day it left the season, by its name, the way it left and that day."""

    reason: Literal["departed_occupant"]
    team_name: str = Field(min_length=1)
    austritt_type: FLAustrittType
    exited_since: CustomDateString


class FLOverviewFaultFieldedTwice(BaseModel):
    """A club standing on another fixture of the same Spieltag too, by its name."""

    reason: Literal["fielded_twice"]
    team_name: str = Field(min_length=1)


class FLOverviewFaultBooking(BaseModel):
    """A venue or a referee the fixture books that has retired, or that another fixture holds at the same hour."""

    reason: Literal["retired_booking", "double_booked"]
    booking: FLBookingResource


# What the Übersicht's line says of a fault, and nothing else of it: the fixture is the row's own.
type FLOverviewFault = Annotated[
    FLOverviewFaultPlatz | FLOverviewFaultWiring | FLOverviewFaultDeparted | FLOverviewFaultFieldedTwice | FLOverviewFaultBooking,
    Field(discriminator="reason"),
]


def fault_line(fault: FLBracketFault) -> FLOverviewFault:
    """One derived fault as its line words it: every shape of wiring the season cannot hold is one line, which no screen repairs."""

    if isinstance(fault, FLBracketFaultGruppe):
        return FLOverviewFaultPlatz(reason=fault.reason, gruppe=fault.gruppe, platz=fault.platz)
    if isinstance(fault, FLBracketFaultWiring | FLBracketFaultSpiel):
        return FLOverviewFaultWiring(reason="result_stands" if fault.reason == "result_stands" else "wiring")
    if isinstance(fault, FLBracketFaultOccupant):
        return FLOverviewFaultDeparted(
            reason=fault.reason, team_name=fault.team_name, austritt_type=fault.austritt_type, exited_since=fault.exited_since
        )
    if isinstance(fault, FLBracketFaultSpieltag):
        return FLOverviewFaultFieldedTwice(reason=fault.reason, team_name=fault.team_name)
    if isinstance(fault, FLBracketFaultBooking | FLBracketFaultClash):
        return FLOverviewFaultBooking(reason=fault.reason, booking=fault.booking)

    assert_never(fault)


class FLOverviewBracketFaultRow(BaseModel):
    """One derived fault of the season's bracket or bookings, on the fixture it names."""

    kind: Literal["bracket_fault"]
    spiel: FLSpielJoinedAdmin
    fault: FLOverviewFault


class FLOverviewSaisonRow(BaseModel):
    """What a season holding no fixture still lacks: its Spielplan, or the planned one the days it takes applications on."""

    kind: Literal["spielplan_missing", "bewerbungsfenster_missing"]


class FLOverviewGruppeRow(BaseModel):
    """A group of a season not yet drawn holding fewer clubs than its rules seat, which holds up the draw."""

    kind: Literal["gruppe_short"]
    gruppe: FLGruppenNames


class FLOverviewKontaktRow(BaseModel):
    """A club still in the season holding no confirmed signatory, so that nobody there can agree to a match or admit a pupil."""

    kind: Literal["kontakt_missing"]
    team_id: CustomObjectId
    name: CustomNonEmptyString


class FLOverviewKaderRow(BaseModel):
    """A club still in the season whose squad holds a live row the league has not released, listed once the registration window has ended."""

    kind: Literal["kader_waiting"]
    team_id: CustomObjectId
    name: CustomNonEmptyString
    # Of the squad's live rows alone, the released ones among them always fewer.
    released: int
    kader_size: int


class FLOverviewBewerbungRow(BaseModel):
    """One undecided application, of the season read or of the planned one, by its school's name and how many of its seats have confirmed."""

    kind: Literal["bewerbung"]
    bewerbung_id: CustomObjectId
    saison_id: str
    # The club the applicant picked, or the new school it proposed.
    name: str
    seats_confirmed: int
    # The seats it waits on or that have confirmed: every seat but an emptied Trainer's.
    seats_asked: int


type FLOverviewRow = Annotated[
    FLOverviewSpielRow
    | FLOverviewSpielbestaetigungRow
    | FLOverviewVorschlagRow
    | FLOverviewSpielberichtRow
    | FLOverviewBracketFaultRow
    | FLOverviewSaisonRow
    | FLOverviewGruppeRow
    | FLOverviewKontaktRow
    | FLOverviewKaderRow
    | FLOverviewBewerbungRow,
    Field(discriminator="kind"),
]


class FLOverviewCard(BaseModel):
    """One card and its rows, a fixture once, ordered by kind, then each fixture's day, undated last, then its number.

    On `dates` the fixtures follow every other row and stand by day before kind.
    """

    card: FLOverviewCardName
    rows: list[FLOverviewRow]


class FLSaisonOverviewResponse(BaseReadModel):
    # Every card in `CARDS`' order, an empty one included, so the page keeps one shape every day.
    cards: list[FLOverviewCard]
    # The season whose list the applications card's title leads to: the planned one wherever one stands, else this one.
    bewerbungen_saison_id: str


PARTY_NAME_FIELD: Final = "party_name"


def build_party_name_stages(*, saison_id: str) -> list[Mapping[str, Any]]:
    """Stages setting on each confirmation row the name its party's own record holds: a club's season row, a referee's."""

    return [
        {
            "$lookup": {
                "from": Collection.SAISON_TEAMS,
                "localField": "party.team_id",
                "foreignField": "team_id",
                "pipeline": [{"$match": {"saison_id": saison_id}}, {"$project": {"_id": 0, "name": 1}}],
                "as": "team",
            }
        },
        {
            "$lookup": {
                "from": Collection.SCHIEDSRICHTER,
                "localField": "party.schiedsrichter_id",
                "foreignField": "_id",
                # As the administration names a referee everywhere, an entry without its names by its address.
                "pipeline": [{"$project": {"_id": 0, "name": LISTED_NAME}}],
                "as": "referee",
            }
        },
        {"$set": {PARTY_NAME_FIELD: {"$first": {"$concatArrays": ["$team.name", "$referee.name"]}}}},
        {"$unset": ["team", "referee"]},
    ]


def build_overview_pipeline(*, saison_id: str, today: str) -> list[Mapping[str, Any]]:
    """The season's document with everything its cards judge, one uncorrelated `$lookup` per source, the season only the anchor."""

    # One document under MongoDB's 16 MiB cap, which holds since a season's rules bound its fixtures, rows, reports and line-ups.
    return [
        {"$match": {"_id": saison_id}},
        {"$project": {"rules": 1, "status": 1, "registrierung": 1}},
        {"$lookup": {"from": Collection.SPIELE, "pipeline": build_spiele_pipeline(db_filter={"saison_id": saison_id}), "as": SPIELE_AS}},
        # The rows in the administrator's queue: a standing proposal, a deadline passed, or due today. Each one still has
        # to speak for its fixture as it stands, which `reason_to_close` judges below.
        {
            "$lookup": {
                "from": Collection.SPIELBESTAETIGUNGEN,
                "pipeline": [
                    {"$match": build_triage_rows_filter(saison_id=saison_id, today=today)},
                    # An inclusion of what the close's judgement and the cards read, so nothing else a row stores reaches
                    # this handler.
                    {"$project": dict.fromkeys(["spiel_id", "party", "ansetzung", "asked_at", "closed", "deadline", ROW_ANSWER], 1)},
                    *build_party_name_stages(saison_id=saison_id),
                ],
                "as": QUEUE_ROWS_AS,
            }
        },
        {"$lookup": {"from": Collection.SPIELBERICHTE, "pipeline": build_state_pipeline(saison_id=saison_id), "as": SPIELBERICHTE_AS}},
        {
            "$lookup": {
                "from": Collection.AUFSTELLUNGEN,
                # Whether each one holds an entry, and no pupil.
                "pipeline": [{"$match": {"saison_id": saison_id}}, {"$project": {"_id": 0, "spiel_id": 1, "team_id": 1, "spieler.starts": 1}}],
                "as": AUFSTELLUNGEN_AS,
            }
        },
        # Each group's clubs, an exited one included, as the draw counts a group's seats.
        {
            "$lookup": {
                "from": Collection.SAISON_TEAMS,
                "pipeline": [{"$match": {"saison_id": saison_id}}, {"$group": {"_id": "$gruppe", "teams": {"$sum": 1}}}],
                "as": GRUPPEN_AS,
            }
        },
        # Each club still in the season, its seats for their confirmation alone.
        {
            "$lookup": {
                "from": Collection.SAISON_TEAMS,
                "pipeline": [
                    {"$match": {"saison_id": saison_id, "austritt": None}},
                    {
                        "$project": {
                            "_id": 0,
                            "team_id": 1,
                            "name": 1,
                            **{f"kontakte.{seat}.einwilligung.confirmed_at": 1 for seat in KONTAKT_SEATS},
                        }
                    },
                ],
                "as": SAISON_TEAMS_AS,
            }
        },
        # Each club whose squad holds a live row the league has not released: a retired one waits for nothing, since its
        # re-admission writes it afresh.
        {
            "$lookup": {
                "from": Collection.SAISON_SPIELER,
                "pipeline": [
                    {"$match": {"saison_id": saison_id, "inactive_since": None}},
                    {
                        "$group": {
                            "_id": "$team_id",
                            "released": {"$sum": {"$cond": ["$released_on", 1, 0]}},
                            "kader_size": {"$sum": 1},
                        }
                    },
                    {"$match": {"$expr": {"$lt": ["$released", "$kader_size"]}}},
                ],
                "as": KADER_WAITING_AS,
            }
        },
        # At most one season is planned, and the applications it takes are open ones whichever season is read; one activated
        # before its first day still holds open ones of its own.
        {
            "$lookup": {
                "from": Collection.SAISONS,
                "pipeline": [
                    {"$match": {"status": "future"}},
                    {
                        "$lookup": {
                            "from": Collection.SPIELE,
                            "localField": "_id",
                            "foreignField": "saison_id",
                            "pipeline": [{"$limit": 1}, {"$project": {"_id": 1}}],
                            "as": SPIELE_AS,
                        }
                    },
                    {"$project": {"bewerbung": 1, SPIELE_AS: 1}},
                ],
                "as": PLANNED_AS,
            }
        },
        {"$set": {BEWERBUNGEN_SAISON_AS: {"$ifNull": [{"$first": f"${PLANNED_AS}._id"}, "$_id"]}}},
        {
            "$lookup": {
                "from": Collection.BEWERBUNGEN,
                "let": {"saison_ids": ["$_id", f"${BEWERBUNGEN_SAISON_AS}"]},
                "pipeline": [
                    {
                        "$match": {
                            "$expr": {"$in": ["$saison_id", "$$saison_ids"]},
                            "status": "submitted",
                        }
                    },
                    {"$sort": dict(build_bewerbungen_sort(order="asc"))},
                    {
                        "$lookup": {
                            "from": Collection.TEAMS,
                            "localField": "team_id",
                            "foreignField": "_id",
                            "pipeline": [{"$project": {"_id": 0, "name": 1}}],
                            "as": PICKED_TEAM_AS,
                        }
                    },
                    # The seats for their confirmation alone; nothing of a person is served.
                    {"$project": {"saison_id": 1, "schule.team_name": 1, "kontakte": 1, PICKED_TEAM_AS: 1}},
                ],
                "as": BEWERBUNGEN_AS,
            }
        },
    ]


def _lacks_aufstellung(spiel_raw: Mapping[str, Any], *, aufstellungen: Iterable[Mapping[str, Any]], now: datetime) -> bool:
    """Whether a club the fixture fields has no line-up standing past its due mark."""

    if joined_decision_of(spiel_raw) is not None:
        return False

    # By club, since one a knockout correction replaced keeps a line-up no side then names.
    standing = {row["team_id"] for row in aufstellungen if row["spiel_id"] == spiel_raw["_id"] and aufstellung_stands(row)}
    fielded = {team_id for side in SIDES if (team_id := team_id_of(spiel_raw, side)) is not None}
    marks = aufstellung_marks(date=spiel_raw.get("date"), time=spiel_raw.get("time"), stored=fielded <= standing, now=now)

    return marks is not None and not marks.stored and marks.phase != "open"


def _gaps(spiel: FLSpielJoinedInternal, *, today: str) -> list[FLOverviewGapKind]:
    """What a fixture itself still lacks, each kind once; one called off only its new day, one struck out or decided by a no-show nothing."""

    if spiel.sonderereignis in SONDEREREIGNIS_OWING_NOTHING:
        return []
    if spiel.sonderereignis == "ausgefallen":
        return ["called_off"]

    open_side = spiel.saison_phase != "gruppenphase" and any(
        team is None and quelle is None for team, quelle in ((spiel.team1, spiel.team1_quelle), (spiel.team2, spiel.team2_quelle))
    )
    checks: tuple[tuple[FLOverviewGapKind, bool], ...] = (
        # From the day after the match, not from its kick-off as the report counts it: no result can stand while the match
        # is being played, and its evening is the referee's to send the report the result comes from.
        ("ergebnis_missing", spiel.date is not None and spiel.date < today and (spiel.ergebnis is None or lacks_its_winner(spiel))),
        ("appointment_missing", spiel.date is None or spiel.time is None),
        ("spielort_missing", spiel.spielort is None),
        # A result entered or a day gone by says the match was played, whoever refereed it, so no booking is owed for it
        # any more.
        (
            "schiedsrichter_missing",
            spiel.schiedsrichter is None and spiel.ergebnis is None and (spiel.date is None or spiel.date >= today),
        ),
        # A knockout side with neither a club nor a source; the group phase carries no source.
        ("team_missing", open_side),
    )

    return [kind for kind, lacks in checks if lacks]


def _austritte(spiele: Iterable[FLSpielJoinedInternal]) -> dict[Any, str]:
    """Each club's exit day, as the fixtures' joined sides carry it."""

    return {
        side.team_id: side.austritt.date
        for spiel in spiele
        for side in (spiel.team1, spiel.team2)
        if side is not None and side.austritt is not None
    }


def _undrawn(*, rules: Mapping[str, Any], gruppen: Iterable[Mapping[str, Any]]) -> list[FLOverviewRow]:
    """A season holding no fixture: each group short of its clubs, by name, then the Spielplan the draw would make."""

    held = {row["_id"]: row["teams"] for row in gruppen}
    rows: list[FLOverviewRow] = [
        FLOverviewGruppeRow(kind="gruppe_short", gruppe=gruppe)
        for gruppe in offered_gruppen(rules["number_of_gruppen"])
        if held.get(gruppe, 0) < rules["teams_per_gruppe"]
    ]

    return [*rows, FLOverviewSaisonRow(kind="spielplan_missing")]


def _order(row: FLOverviewRow) -> tuple[int, bool, str, int, int]:
    """By kind, then day, undated last, then number, a fixture of `dates` by day before kind; groups and clubs by name, applications as read."""

    kind = KIND_ORDER[row.kind]
    if isinstance(row, FLOverviewGruppeRow):
        return kind, False, row.gruppe, kind, 0
    if isinstance(row, FLOverviewKontaktRow | FLOverviewKaderRow):
        return kind, False, row.name, kind, 0
    if isinstance(row, FLOverviewSaisonRow | FLOverviewBewerbungRow):
        return kind, False, "", kind, 0

    # The page shows a card's first few rows, so a fixture of next week stands above a later one, whatever either lacks.
    place = len(KIND_ORDER) if CARD_OF[row.kind] == "dates" else kind

    return place, row.spiel.date is None, row.spiel.date or "", kind, row.spiel.spiel_nr


def overview_of(
    *,
    read: Mapping[str, Any],
    spiele: Sequence[FLSpielJoinedInternal],
    faults: Sequence[FLBracketFault],
    now: datetime,
) -> FLSaisonOverviewResponse:
    """The cards from the season's one document, its fixtures validated, and their faults."""

    today = clock.german_day(now)

    spiele_raw: dict[Any, Mapping[str, Any]] = {raw["_id"]: raw for raw in read[SPIELE_AS]}
    by_id: dict[Any, FLSpielJoinedInternal] = {spiel.id: spiel for spiel in spiele}
    austritte = _austritte(spiele)

    rows: list[FLOverviewRow] = []

    for spiel in spiele:
        rows.extend(FLOverviewSpielRow(kind=kind, spiel=spiel) for kind in _gaps(spiel, today=today))
        if _lacks_aufstellung(spiele_raw[spiel.id], aufstellungen=read[AUFSTELLUNGEN_AS], now=now):
            rows.append(FLOverviewSpielRow(kind="aufstellung_missing", spiel=spiel))

    parties: dict[Any, list[FLOverviewParty]] = {}
    for row in read[QUEUE_ROWS_AS]:
        spiel_raw = spiele_raw.get(row["spiel_id"])
        # A row about an Ansetzung its fixture has left, or one the next pass ends, asks the administrator nothing.
        if spiel_raw is None or reason_to_close(row=row, spiel=spiel_raw, austritte=austritte, now=now) is not None:
            continue
        spiel = by_id[row["spiel_id"]]
        answer = row[ROW_ANSWER]
        # The queue's filter takes an answered row only for its standing proposal; an unanswered one is overdue or due today.
        if answer is not None:
            rows.append(
                FLOverviewVorschlagRow(
                    kind="vorschlag_open",
                    spiel=spiel,
                    spielbestaetigung_id=row["_id"],
                    team_id=row[ROW_PARTY]["team_id"],
                    vorschlag=FLSpielbestaetigungAppointment.model_validate(answer["vorschlag"]),
                    reason=answer["reason"],
                )
            )
            continue
        parties.setdefault(spiel.id, []).append(
            FLOverviewParty(
                spielbestaetigung_id=row["_id"],
                party=row[ROW_PARTY],
                name=row.get(PARTY_NAME_FIELD),
                asked_at=row["asked_at"],
                due_by=due_by_of(row),
                # No reason: the next close ends none of these rows, as judged above.
                lapsed_on=lapsed_on(spielbestaetigung_raw=row, reason=None, spiel=spiel_raw, austritte=austritte, now=now),
            )
        )
    rows.extend(
        FLOverviewSpielbestaetigungRow(
            kind="spielbestaetigung_overdue" if any(party.lapsed_on is not None for party in owed) else "spielbestaetigung_due",
            spiel=by_id[spiel_id],
            parties=owed,
        )
        for spiel_id, owed in parties.items()
    )

    for row in read[SPIELBERICHTE_AS]:
        state = bericht_state_of(FLSpielberichtBericht.model_validate(row["bericht"]), row["spiel"])
        if is_open(state):
            rows.append(FLOverviewSpielberichtRow(kind="spielbericht_open", spiel=by_id[row["spiel_id"]], state=state))

    rows.extend(FLOverviewBracketFaultRow(kind="bracket_fault", spiel=by_id[fault.spiel_id], fault=fault_line(fault)) for fault in faults)

    if not spiele:
        rows.extend(_undrawn(rules=read["rules"], gruppen=read[GRUPPEN_AS]))

    # One confirmed signatory acts for the club, so an empty seat beside them asks nothing.
    rows.extend(
        FLOverviewKontaktRow(kind="kontakt_missing", team_id=team["team_id"], name=team["name"])
        for team in read[SAISON_TEAMS_AS]
        if set(SIGNATORY_SEATS).issubset(pending_seats(kontakte=team.get("kontakte")))
    )

    # The league releases a squad whole once its registration has ended; a season with no window has no end to wait for.
    registrierung = read.get("registrierung")
    if registrierung is None or entry_is_a_nominee(registrierung=registrierung, day=today):
        waiting = {row["_id"]: row for row in read[KADER_WAITING_AS]}
        rows.extend(
            FLOverviewKaderRow(
                kind="kader_waiting", team_id=team["team_id"], name=team["name"], released=kader["released"], kader_size=kader["kader_size"]
            )
            for team in read[SAISON_TEAMS_AS]
            if (kader := waiting.get(team["team_id"])) is not None
        )

    # Nobody can apply before the window is set; once the Spielplan is drawn, the season's groups are full.
    rows.extend(
        FLOverviewSaisonRow(kind="bewerbungsfenster_missing")
        for planned in read[PLANNED_AS]
        if planned.get("bewerbung") is None and not planned[SPIELE_AS]
    )

    for bewerbung in read[BEWERBUNGEN_AS]:
        picked = bewerbung[PICKED_TEAM_AS]
        rows.append(
            FLOverviewBewerbungRow(
                kind="bewerbung",
                bewerbung_id=bewerbung["_id"],
                saison_id=bewerbung["saison_id"],
                name=picked[0]["name"] if picked else bewerbung["schule"]["team_name"],
                **seat_counts_of(kontakte=bewerbung.get("kontakte"), confirmations=None),
            )
        )

    # A finished season's fixtures take no act any more, so a row about one would stand there for good.
    if read["status"] == "past":
        rows = [row for row in rows if CARD_OF[row.kind] == "bewerbungen"]

    return FLSaisonOverviewResponse(
        cards=[FLOverviewCard(card=card, rows=_once(row for row in rows if CARD_OF[row.kind] == card)) for card in CARDS],
        bewerbungen_saison_id=read[BEWERBUNGEN_SAISON_AS],
    )


def _once(rows: Iterable[FLOverviewRow]) -> list[FLOverviewRow]:
    """One card's rows in `_order`, each fixture once, for its first kind, so its row names one reason."""

    seen: set[Any] = set()
    kept: list[FLOverviewRow] = []
    for row in sorted(rows, key=_order):
        # A row standing for no fixture stands for itself.
        if not isinstance(row, FLOverviewSaisonRow | FLOverviewGruppeRow | FLOverviewKontaktRow | FLOverviewKaderRow | FLOverviewBewerbungRow):
            if row.spiel.id in seen:
                continue
            seen.add(row.spiel.id)
        kept.append(row)
    return kept
