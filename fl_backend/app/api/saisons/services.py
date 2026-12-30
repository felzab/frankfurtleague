from collections.abc import Mapping, Sequence
from datetime import date
from http import HTTPStatus
from typing import Any

from app.api.bewerbungen.services import form_window_state
from app.api.saisons.schedule import knockout_phases_for, qualifier_count, schedule_for
from app.api.saisons.schemas import (
    MAX_TEAMS_PER_GRUPPE,
    MIN_TEAMS_PER_GRUPPE,
    FLLandingOpeningSpiel,
    FLLandingSide,
    FLPodium,
    FLSaisonRecord,
    FLSaisonRegistrierung,
    FLSaisonRules,
    FLSaisonStagesResponse,
    FLSpielplanShape,
    FLStageNow,
    FLStagesBewerbung,
    FLStagesSpieltag,
    saison_start,
)
from app.api.spiele.schemas import KNOCKOUT_PHASES, FLSpielCommon, FLSpielJoinedInternal, FLSpielTeamFieldJoinedInternal, is_unplayed
from app.api.spiele.services import podium_of, winner_and_loser
from app.api.spieltage.schemas import FLSpieltag
from app.api.spieltage.services import find_next_spieltag, order_spieltage
from app.api.teams.schemas import (
    MAX_NUMBER_OF_GRUPPEN,
    POINTS_MIN,
    FLSaisonPoints,
    FLSaisonPointsElfmeterschiessen,
    FLSaisonPointsUnentschieden,
)
from app.api.teams.services import offered_gruppen
from app.core.clock import days_after
from app.core.codes import Code
from app.core.collections import Collection
from app.core.exceptions import APIError, Bound, FieldFault, faults_of
from app.shared.schemas.custom import CustomObjectId
from app.shared.schemas.literals import FLGruppenNames, FLSaisonPhase


def base_tier_status_term() -> dict[str, Any]:
    """The `status` term a base-tier read of a season's contents filters on, so a `future` season misses as an unknown id does."""

    return {"status": {"$ne": "future"}}


SAISON_AS = "saison"

# A row's own `saisons` row beside it as `saison`, its status and its span alone, keyed by the row's `saison_id`.
SAISON_LOOKUP: Mapping[str, Any] = {
    "$lookup": {
        "from": Collection.SAISONS,
        "localField": "saison_id",
        "foreignField": "_id",
        "pipeline": [{"$project": {"status": 1, "start_date": 1, "end_date": 1}}],
        "as": SAISON_AS,
    }
}

SPIELTAG_ROWS_AS = "spieltag_rows"

# The matchday's days and `position` beside the match and how many matchdays its phase holds, so a knockout round
# spread over several matchdays tells each apart by its position.
SPIELTAG_POSITION_LOOKUP: Mapping[str, Any] = {
    "$lookup": {
        "from": Collection.SPIELTAGE,
        "localField": "spieltag_id",
        "foreignField": "_id",
        "pipeline": [
            {
                "$lookup": {
                    "from": Collection.SPIELTAGE,
                    "let": {"saison_id": "$saison_id", "saison_phase": "$saison_phase"},
                    # Both equalities, so `uniq_saison_id_saison_phase_position`'s prefix serves the count.
                    "pipeline": [
                        {"$match": {"$expr": {"$and": [{"$eq": ["$saison_id", "$$saison_id"]}, {"$eq": ["$saison_phase", "$$saison_phase"]}]}}},
                        {"$count": "spieltage"},
                    ],
                    "as": "in_phase",
                }
            },
            {"$project": {"_id": 0, "start": 1, "end": 1, "position": 1, "count_in_phase": {"$first": "$in_phase.spieltage"}}},
        ],
        "as": SPIELTAG_ROWS_AS,
    }
}


def spieltag_of(spiel_raw: Mapping[str, Any]) -> dict[str, int]:
    """A match's matchday as `SPIELTAG_POSITION_LOOKUP` joined it: its `position` and its phase's count of matchdays."""

    joined = spiel_raw[SPIELTAG_ROWS_AS][0]

    return {"spieltag_position": joined["position"], "count_spieltage_in_phase": joined["count_in_phase"]}


def has_started(*, start_date: str, today: str) -> bool:
    """Whether a season has started: from its `start_date`, the German day `today` is, onwards.

    The one start every start lock reads, and the landing where the opening match holds no kick-off. A date and never a
    fixture: the season's own field is what an administrator sets, and a lock read off the earliest match moved whenever
    a match was re-dated.
    """

    return start_date <= today


def entry_is_a_nominee(*, registrierung: Mapping[str, Any] | None, day: str) -> bool:
    """Whether a squad entry dated `day` is a Nachnominierung: one past the end of the season's registration window.

    The one verdict the marker, the cap and the link's page read. A season storing no window has no end to pass, so
    nobody in it is a nominee. The window is null or the whole object the season form writes, `end` included.
    """

    return registrierung is not None and str(registrierung["end"]) < day


type DecidedPodium = tuple[
    FLSpielTeamFieldJoinedInternal | None,
    FLSpielTeamFieldJoinedInternal | None,
    FLSpielTeamFieldJoinedInternal | None,
    FLSpielTeamFieldJoinedInternal | None,
]


def decided_podium(finale: Sequence[FLSpielJoinedInternal]) -> DecidedPodium | None:
    """A season's four places once the final has its winner and nothing of the Finale is left to play, a vacant place holding `None`."""

    places = dict(podium_of(finale))
    # The final alone names the champion, so a match for third place called off or left level leaves its two places vacant.
    if 1 not in places or any(is_unplayed(ergebnis=spiel.ergebnis, sonderereignis=spiel.sonderereignis) for spiel in finale):
        return None

    return (places[1], places[2], places.get(3), places.get(4))


def public_podium(finale: Sequence[FLSpielJoinedInternal]) -> FLPodium | None:
    """`decided_podium` as the public reads it, each side its name and shorthand."""

    podium = decided_podium(finale)
    if podium is None:
        return None

    first, second, third, fourth = (None if side is None else FLLandingSide(name=side.name, shorthand=side.shorthand) for side in podium)

    return (first, second, third, fourth)


def find_stage_now(
    *,
    saison: FLSaisonRecord,
    # Finished, or its four places in.
    over: bool,
    bewerbung: FLStagesBewerbung | None,
    drawn: bool,
    # `None` where no match is left to play.
    next_spieltag: FLSpieltag | None,
    today: str,
) -> FLStageNow | None:
    """The stage the season stands at on `today`: on a day inside no stage's dates the next one, not running."""

    if over:
        return None

    if saison.status == "future":
        if bewerbung is None or today <= bewerbung.end:
            return FLStageNow(stage="bewerbung", running=bewerbung is not None and bewerbung.state == "running")
        # Until the activation, drawn or not: a later stage would tell a visitor of the draw.
        return FLStageNow(stage="teams", running=False)

    registrierung = saison.registrierung
    if registrierung is not None and today <= registrierung.end:
        return FLStageNow(stage="registrierung", running=registrierung.open)

    # A registration never opened is still ahead until the start, where the first matchday would read as it being over.
    if registrierung is None and not has_started(start_date=saison.start_date, today=today):
        return FLStageNow(stage="registrierung", running=False)

    if not drawn:
        # A draw taken back is still ahead, and no answer would read as a season played to its end.
        return FLStageNow(stage="spieltag", running=False)

    if next_spieltag is None:
        return None

    start, end = next_spieltag.start, next_spieltag.end

    return FLStageNow(stage="spieltag", running=start is not None and end is not None and start <= today <= end)


def compose_stages(
    *,
    saison: FLSaisonRecord,
    spieltage: Sequence[FLSpieltag],
    unplayed: Sequence[tuple[CustomObjectId, str | None]],
    opening_spiel: FLLandingOpeningSpiel | None,
    podium: FLPodium | None,
    today: str,
) -> FLSaisonStagesResponse:
    """A season's stages, with nothing of its draw while it is `future`: an administrator rearranges the draw until the activation."""

    withheld = saison.status == "future"
    shown = [] if withheld else order_spieltage(list(spieltage))
    reached = None if withheld else podium
    window = saison.bewerbung
    bewerbung = (
        None
        if window is None
        else FLStagesBewerbung(
            start=window.start,
            end=window.end,
            state=form_window_state(saison_status=saison.status, bewerbung=window.model_dump(), today=today),
        )
    )
    over = saison.status == "past" or reached is not None
    open_ids = set() if over else {spieltag_id for spieltag_id, day in unplayed if day is None or today <= day}
    next_spieltag = find_next_spieltag(shown, unplayed=unplayed, today=today)
    now = find_stage_now(saison=saison, over=over, bewerbung=bewerbung, drawn=bool(shown), next_spieltag=next_spieltag, today=today)
    now_id = next_spieltag.id if next_spieltag is not None and now is not None and now.stage == "spieltag" else None

    return FLSaisonStagesResponse(
        bewerbung=bewerbung,
        drawn_on=None if withheld or saison.spielplan is None else saison.spielplan.generated_at,
        registrierung_ends_on=None if saison.registrierung is None else saison.registrierung.end,
        starts_at=saison_start(saison.start_date),
        opening_spiel=None if withheld else opening_spiel,
        spieltage=[
            FLStagesSpieltag(
                id=spieltag.id,
                saison_phase=spieltag.saison_phase,
                position=spieltag.position,
                start=spieltag.start,
                end=spieltag.end,
                state="now" if spieltag.id == now_id else "coming" if spieltag.id in open_ids else "done",
            )
            for spieltag in shown
        ],
        now=now,
        podium=reached,
    )


def find_saison_create_refusal(*, future_stands: bool) -> APIError | None:
    """`create_saison_future_stands`, with no path: a planned season stands, so the next one is already made."""

    if not future_stands:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.CREATE_SAISON_FUTURE_STANDS)


def find_saison_year_refusal(
    *, start_date: str, end_date: str, first_year: int, last_year: int, kept: Sequence[str] = ()
) -> tuple[FieldFault, ...]:
    """`saison_outside_year` on each day outside these years, save on a box of `kept`, whose stored day the save leaves.

    A season's id is the year it is played in, and what belongs to it is deleted by that year, so its two days stand in it.
    """

    def fault(box: str, bounds: dict[str, Bound]) -> FieldFault:
        return FieldFault(path=(box,), code=Code.SAISON_OUTSIDE_YEAR, status=HTTPStatus.UNPROCESSABLE_CONTENT, bounds=bounds)

    earliest, latest = f"{first_year}-01-01", f"{last_year}-12-31"

    return faults_of(
        (
            fault("start_date", {"earliest": earliest}) if start_date < earliest and "start_date" not in kept else None,
            fault("start_date", {"latest": latest}) if start_date > latest and "start_date" not in kept else None,
            fault("end_date", {"latest": latest}) if end_date > latest and "end_date" not in kept else None,
        )
    )


def find_saison_start_refusal(*, stored_start_date: str, proposed_start_date: str, taken_place: bool) -> FieldFault | None:
    """Why moving this season's start must be refused, or `None`: once a fixture of it has taken place, the start is fixed."""

    if stored_start_date == proposed_start_date or not taken_place:
        return None

    bounds: dict[str, Bound] = {"latest": stored_start_date} if proposed_start_date > stored_start_date else {"earliest": stored_start_date}

    return FieldFault(path=("start_date",), code=Code.SAISON_START_TAKEN_PLACE, status=HTTPStatus.CONFLICT, bounds=bounds)


def find_saison_past_refusal(*, saison_status: str) -> APIError | None:
    """`saison_past` for a write a finished season's record no longer takes: a fixture, a matchday's dates, a club's row, a report."""

    # A caller's read of `status` holds through its write set: the rollover anchors the fixtures of each season it closes,
    # and the club move anchors the season document.
    if saison_status != "past":
        return None

    return APIError(HTTPStatus.CONFLICT, Code.SAISON_PAST)


# What a started season holds fixed, its scoring, its forfeit award and its seeding: a forfeit's goals are composed into
# its fixture at its save, so an award changed mid-season would score two forfeits of one season apart. `allowed_stufen`
# stays editable, since it bounds what a form offers and never what a stored squad row holds.
FROZEN_RULES_FIELDS: tuple[str, ...] = ("points", "forfeit_ergebnis", "qualifiers_per_gruppe", "tiebreak_order")

# The three the fixtures were drawn from: changed either way, the rules would imply other matches than the ones drawn.
SHAPE_RULES_FIELDS: tuple[str, ...] = ("number_of_gruppen", "teams_per_gruppe", "qualifiers_per_gruppe")


def find_rules_freeze_refusal(*, saison_status: str, started: bool, stored: FLSaisonRules, proposed: FLSaisonRules) -> APIError | None:
    """Why this edit of a started season's rules must be refused, or `None`, compared by value so resubmitted stored rules pass."""

    # `past` beside the start, so a finished season stays frozen even where its stored `start_date` was
    # moved past today.
    if not (started or saison_status == "past"):
        return None

    if all(getattr(stored, field) == getattr(proposed, field) for field in FROZEN_RULES_FIELDS):
        return None

    return APIError(HTTPStatus.CONFLICT, Code.RULES_SAISON_STARTED)


def find_shape_refusal(
    *,
    # `None` on a create, whose whole rules object is the step.
    stored: FLSaisonRules | None,
    proposed: FLSaisonRules,
    drawn: bool = False,
) -> APIError | None:
    """Why these rules' shape must be refused as a whole, or `None`: a gate, asked before `find_rules_refusal`'s boxes."""

    # Early and absolute once drawn, in every status: the shape and its fixtures are one fact, which only an undraw
    # frees, and a bound named on a number that cannot change sends an admin to the wrong repair.
    if stored is not None and drawn:
        redrawn = [field for field in SHAPE_RULES_FIELDS if getattr(stored, field) != getattr(proposed, field)]
        if redrawn:
            return APIError(HTTPStatus.CONFLICT, Code.RULES_SHAPE_AFTER_SPIELPLAN)

    # Only where the numbers agree with each other: the narrower rule names two boxes an admin can compare, where the
    # bracket's answer is a property of their product.
    if any(judge(proposed) is not None for judge in (_qualifiers_refusal, _points_refusal)):
        return None

    if not knockout_phases_for(qualifier_count(proposed)):
        return APIError(HTTPStatus.UNPROCESSABLE_CONTENT, Code.RULES_BRACKET_IMPOSSIBLE)

    return None


def find_rules_refusal(
    *,
    # `None` on a create, whose whole rules object is the step.
    stored: FLSaisonRules | None,
    proposed: FLSaisonRules,
    occupancy_by_gruppe: dict[FLGruppenNames, int],
    largest_kader: int = 0,
) -> tuple[FieldFault, ...]:
    """Every box these rules must be refused on, or none, asked once `find_shape_refusal` has passed them."""

    # A bound read off a box another fault refuses would name a figure the repair moves, so the qualifiers wait on the
    # capacity.
    capacity = None if stored is None else _capacity_refusal(stored=stored, proposed=proposed, occupancy_by_gruppe=occupancy_by_gruppe)

    return faults_of(
        (
            None if capacity else _qualifiers_refusal(proposed),
            _points_refusal(proposed),
            _forfeit_refusal(proposed),
            None if stored is None else _gruppen_in_use_refusal(stored=stored, proposed=proposed, occupancy_by_gruppe=occupancy_by_gruppe),
            capacity,
            None if stored is None else _kader_refusal(stored=stored, proposed=proposed, largest_kader=largest_kader),
        )
    )


def _forfeit_refusal(proposed: FLSaisonRules) -> FieldFault | None:
    """An award naming no winner, or the wrong one: no shoot-out breaks a composed forfeit, so a knockout would advance nobody.

    A level award would also score the club that stayed away like the one that turned up, and a reversed one hand it the win.
    """

    awarded = proposed.forfeit_ergebnis
    if awarded.sieger_tore > awarded.verlierer_tore:
        return None

    return FieldFault(
        path=("rules", "forfeit_ergebnis", "sieger_tore"),
        code=Code.RULES_FORFEIT_SIEGER_NOT_AHEAD,
        status=HTTPStatus.UNPROCESSABLE_CONTENT,
        bounds={"min": awarded.verlierer_tore + 1},
    )


def _gruppen_in_use_refusal(
    *, stored: FLSaisonRules, proposed: FLSaisonRules, occupancy_by_gruppe: dict[FLGruppenNames, int]
) -> FieldFault | None:
    """Fewer groups than the season's clubs stand in, refused on the step that lowers them."""

    if proposed.number_of_gruppen >= stored.number_of_gruppen:
        return None

    offered = offered_gruppen(proposed.number_of_gruppen)
    stranded = sorted(gruppe for gruppe, held in occupancy_by_gruppe.items() if held > 0 and gruppe not in offered)
    if not stranded:
        return None

    # The groups are a prefix of the closed set, so the fewest that still offer every occupied one run to the last.
    in_use = max(offered_gruppen(MAX_NUMBER_OF_GRUPPEN).index(gruppe) for gruppe in stranded) + 1

    return FieldFault(path=("rules", "number_of_gruppen"), code=Code.RULES_GRUPPEN_IN_USE, status=HTTPStatus.CONFLICT, bounds={"min": in_use})


def _capacity_refusal(*, stored: FLSaisonRules, proposed: FLSaisonRules, occupancy_by_gruppe: dict[FLGruppenNames, int]) -> FieldFault | None:
    """Fewer teams per group than the fullest group holds, refused on the step that lowers them."""

    fullest = max(occupancy_by_gruppe.values(), default=0)
    if proposed.teams_per_gruppe >= stored.teams_per_gruppe or fullest <= proposed.teams_per_gruppe:
        return None

    return FieldFault(
        path=("rules", "teams_per_gruppe"), code=Code.RULES_CAPACITY_BELOW_USE, status=HTTPStatus.CONFLICT, bounds={"min": fullest}
    )


def _kader_refusal(*, stored: FLSaisonRules, proposed: FLSaisonRules, largest_kader: int) -> FieldFault | None:
    """A squad cap under the largest squad, refused only where the patch lowers it."""

    if proposed.max_kader_size >= stored.max_kader_size or largest_kader <= proposed.max_kader_size:
        return None

    return FieldFault(
        path=("rules", "max_kader_size"), code=Code.RULES_KADER_BELOW_USE, status=HTTPStatus.CONFLICT, bounds={"min": largest_kader}
    )


def _qualifiers_refusal(proposed: FLSaisonRules) -> FieldFault | None:
    if proposed.qualifiers_per_gruppe <= proposed.teams_per_gruppe:
        return None

    return FieldFault(
        path=("rules", "qualifiers_per_gruppe"),
        code=Code.RULES_QUALIFIERS_ABOVE_GRUPPE,
        status=HTTPStatus.UNPROCESSABLE_CONTENT,
        bounds={"max": proposed.teams_per_gruppe},
    )


def _ladder(points: FLSaisonPoints) -> tuple[tuple[str, int], ...]:
    """A season's worths by field, from the win down to the loss, each at most the one before it."""

    match points:
        case FLSaisonPointsUnentschieden():
            middle = (("draw_points", points.draw_points),)
        case FLSaisonPointsElfmeterschiessen():
            middle = (
                ("elfmeterschiessen_win_points", points.elfmeterschiessen_win_points),
                ("elfmeterschiessen_loss_points", points.elfmeterschiessen_loss_points),
            )

    return (("win_points", points.win_points), *middle, ("loss_points", points.loss_points))


def _points_refusal(proposed: FLSaisonRules) -> FieldFault | None:
    """The first worth, from the win down, above the one before it: no result is worth more than a better one.

    Its bounds are the worth before it and the one after it, or the floor where that one is out of order too, since a
    bound read off a box another repair moves would name a figure that repair changes.
    """

    ladder = _ladder(proposed.points)
    for index, (field, worth) in enumerate(ladder[1:], start=1):
        better = ladder[index - 1][1]
        if worth <= better:
            continue

        worse = ladder[index + 1][1] if index + 1 < len(ladder) else POINTS_MIN
        return FieldFault(
            path=("rules", "points", field),
            code=Code.RULES_POINTS_OUT_OF_ORDER,
            status=HTTPStatus.UNPROCESSABLE_CONTENT,
            bounds={"min": worse if worse <= better else POINTS_MIN, "max": better},
        )

    return None


# Every shape the rules admit, the qualifiers within a group and their product a bracket, one list for every season: no
# other rule a stored season holds bears on the three, and the occupancy and the span are judged on the save itself.
WORKABLE_SHAPES: tuple[FLSpielplanShape, ...] = tuple(
    FLSpielplanShape(number_of_gruppen=gruppen, teams_per_gruppe=teams, qualifiers_per_gruppe=qualifiers)
    for gruppen in range(1, MAX_NUMBER_OF_GRUPPEN + 1)
    for teams in range(MIN_TEAMS_PER_GRUPPE, MAX_TEAMS_PER_GRUPPE + 1)
    for qualifiers in range(1, teams + 1)
    if knockout_phases_for(gruppen * qualifiers)
)


def find_saison_span_refusal(
    *,
    start_date: str,
    end_date: str,
    # `None` where a fault refuses the rules: the season's length is read off their schedule, so a length judged on
    # refused rules names an end the repair moves, and only the dated matchdays are judged.
    rules: FLSaisonRules | None,
    # Every dated matchday as `(start, end)`, an undated one constraining nothing.
    spieltag_spans: Sequence[tuple[str, str]],
) -> tuple[FieldFault, ...]:
    """Why this season's span must be refused: a fault on each date that falls short, or none."""

    length: FieldFault | None = None
    # Inclusive: a season running 2026-05-01 to 2026-05-01 offers one day, not zero.
    offered_days = (date.fromisoformat(end_date) - date.fromisoformat(start_date)).days + 1
    required_days = 0 if rules is None else sum(entry.spieltage for entry in schedule_for(rules))
    if offered_days < required_days:
        # On the end, as the span's own rule sits there, its bound the earliest end the schedule fits: the start is the
        # day the locks read, the box a season's length is repaired on is its end.
        length = FieldFault(
            path=("end_date",),
            code=Code.SAISON_SPAN_BELOW_SPIELPLAN,
            status=HTTPStatus.UNPROCESSABLE_CONTENT,
            bounds={"earliest": days_after(day=start_date, days=required_days - 1)},
        )

    # `start` and `end` are the span the dated matchdays need, named on each side the season falls short of.
    first, last = min((span[0] for span in spieltag_spans), default=start_date), max((span[1] for span in spieltag_spans), default=end_date)
    spieltage = tuple(
        FieldFault(path=path, code=Code.SAISON_SPAN_BELOW_SPIELTAGE, status=HTTPStatus.CONFLICT, bounds={"start": first, "end": last})
        for path, falls_short in ((("start_date",), first < start_date), (("end_date",), last > end_date))
        if falls_short
    )

    return faults_of((length, spieltage))


def find_registrierung_window_refusal(*, start_date: str, registrierung: FLSaisonRegistrierung | None) -> FieldFault | None:
    """Why the registration window must be refused on its end, or `None`: it reaches the season's first day."""

    if registrierung is None or registrierung.end < start_date:
        return None

    return FieldFault(
        path=("registrierung", "end"),
        code=Code.REGISTRIERUNG_WINDOW_REACHES_SAISON_START,
        status=HTTPStatus.UNPROCESSABLE_CONTENT,
        bounds={"latest": days_after(day=start_date, days=-1)},
    )


def find_invitation_send_refusal(*, running: bool) -> APIError | None:
    """`version_stale`: the season takes no registration now, so every link would open closed and the page offering the send is old."""

    if running:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.VERSION_STALE)


# The projection `holds_a_recorded_fact` reads, since a field missing here reads a recorded fixture as untouched;
# `saison_phase` is no record but tells the draw's two shapes apart.
RECORDED_FACT_FIELDS: tuple[str, ...] = (
    "saison_phase",
    "team1.team_id",
    "team2.team_id",
    "team1.tore",
    "team2.tore",
    "team1_quelle",
    "team2_quelle",
    "ergebnis",
    "sonderereignis",
)

# The projection `holds_a_booking` reads.
BOOKING_FIELDS: tuple[str, ...] = ("spielort.spielort_id", "schiedsrichter.schiedsrichter_id")

# The one phase the draw fills the sides of; every other it wires and leaves empty.
DRAWN_HOLDING_ITS_SIDES: FLSaisonPhase = "gruppenphase"


def _a_side_is_off_the_spielplan(spiel: Mapping[str, Any]) -> bool:
    """Whether either side departs from what the draw leaves on this fixture's phase: a hand-picked slot, a cleared quelle, an emptied side."""

    is_bracket = spiel["saison_phase"] != DRAWN_HOLDING_ITS_SIDES

    # Both directions in one comparison against the phase: "holds a side" alone is true of every
    # group fixture the draw wrote, and would shut the window on every drawn season.
    as_drawn = (not is_bracket, is_bracket)

    team1 = ((spiel.get("team1") or {}).get("team_id") is not None, spiel.get("team1_quelle") is not None)
    team2 = ((spiel.get("team2") or {}).get("team_id") is not None, spiel.get("team2_quelle") is not None)

    return team1 != as_drawn or team2 != as_drawn


def holds_a_recorded_fact(spiel: Mapping[str, Any]) -> bool:
    """Whether anything but a date or a booking has been entered against this fixture since the draw wrote it."""

    if spiel.get("ergebnis") is not None or spiel.get("sonderereignis") is not None:
        return True

    # Both slots spelled out, since a key reached through a variable names a path the projection's sweep cannot check.
    if (spiel.get("team1") or {}).get("tore") is not None or (spiel.get("team2") or {}).get("tore") is not None:
        return True

    return _a_side_is_off_the_spielplan(spiel)


def holds_a_booking(spiel: Mapping[str, Any]) -> bool:
    """Whether this fixture books a ground or a referee, which an undraw gives up with it."""

    return (spiel.get("spielort") or {}).get("spielort_id") is not None or (
        (spiel.get("schiedsrichter") or {}).get("schiedsrichter_id") is not None
    )


def lacks_its_winner(spiel: FLSpielCommon) -> bool:
    """Whether a knockout match's result names no winner, level without a shoot-out, by the one rule `winner_and_loser` holds."""

    if spiel.saison_phase not in KNOCKOUT_PHASES or spiel.ergebnis is None:
        return False

    return winner_and_loser(spiel.team1, spiel.team2, spiel.elfmeterschiessen) is None


def find_activation_refusal(*, target_status: str, target_drawn: bool, spieltage_undated: bool, outgoing_unplayed: bool) -> APIError | None:
    """Why this rollover must be refused, or `None`.

    `spieltage_undated` is whether a matchday of the target season holds no `start`; `outgoing_unplayed` is whether the
    incumbent still owes a match by `is_unplayed` or a winner by `lacks_its_winner`, false where there is none, and never
    asks the target's own fixtures. An open bracket slot owes one as an unscored match does, since neither holds a result.
    """

    # The target first: an incumbent an admin can go and finish is beside the point where the season
    # they are promoting may not be promoted at all.
    if target_status == "past":
        return APIError(HTTPStatus.CONFLICT, Code.SAISON_PAST)

    if not target_drawn:
        return APIError(HTTPStatus.CONFLICT, Code.ACTIVATE_TARGET_UNDRAWN)

    # After the undrawn target and before the incumbent: an undrawn season holds no matchday to
    # date, so this refusal would name a repair the admin cannot make there.
    if spieltage_undated:
        return APIError(HTTPStatus.CONFLICT, Code.ACTIVATE_SPIELTAGE_UNDATED)

    if not outgoing_unplayed:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.ACTIVATE_SAISON_UNFINISHED)


def find_spielplan_refusal(
    *,
    saison_status: str,
    spiele_drawn: int,
    rules: FLSaisonRules,
    occupancy_by_gruppe: Mapping[FLGruppenNames, int],
) -> APIError | None:
    """Why drawing this season's Spielplan must be refused, or `None`."""

    # A drawn season is drawn again only after an undraw, which its window bounds.
    if spiele_drawn > 0:
        return APIError(HTTPStatus.CONFLICT, Code.SPIELPLAN_ALREADY_DRAWN)

    # `past` alone, never `future`-only: activation is one-way, so a season activated before its draw
    # would otherwise be unschedulable for good, and `activate_target_undrawn` keeps the state rare.
    if saison_status == "past":
        return APIError(HTTPStatus.CONFLICT, Code.SAISON_PAST)

    # Last, as the one refusal naming work an admin can go and do.
    offered = offered_gruppen(rules.number_of_gruppen)

    # Rows carrying an `austritt` count as occupying: a club that withdrew before the draw keeps its place, and the
    # group is still the size it owes.
    off_size = any(occupancy_by_gruppe.get(gruppe, 0) != rules.teams_per_gruppe for gruppe in offered)

    # A key outside `offered` is clubs the draw would put in no round robin at all.
    off_size = off_size or any(held > 0 and gruppe not in offered for gruppe, held in occupancy_by_gruppe.items())

    if off_size:
        return APIError(HTTPStatus.CONFLICT, Code.SPIELPLAN_GRUPPEN_OFF_RULES)

    return None


def find_berichte_refusal(*, berichte: int) -> APIError | None:
    """Why an undraw must be refused for the referees' reports it would delete with the fixtures, or `None`."""

    if berichte == 0:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.SPIELPLAN_BERICHTE_SUBMITTED)


def find_undraw_refusal(*, saison_status: str, started: bool, recorded_spiele: int) -> APIError | None:
    """Why removing this season's Spielplan must be refused, or `None`: the season is under way or over, or a match of it is recorded.

    A booked ground or referee is no record: it goes with the match, and who was told of the match is told so.
    """

    # A planned season is under way on no day: nothing of it was asked or played before its activation.
    if saison_status == "past" or (saison_status == "active" and started):
        return APIError(HTTPStatus.CONFLICT, Code.SPIELPLAN_UNDRAW_OUTSIDE_ITS_WINDOW)

    if recorded_spiele > 0:
        return APIError(HTTPStatus.CONFLICT, Code.SPIELPLAN_SPIELE_RECORDED)

    # A season already undrawn passes and removes nothing, rather than refusing.
    return None


def find_gruppe_swap_refusal(
    *,
    team1_gruppe: str | None,
    team2_gruppe: str | None,
    saison_status: str,
    # `has_started`: a swap rewrites fixtures, and once the season is under
    # way a fixture is a record of who played it. Before the start the save refuses a result
    # (`ergebnis_before_saison_start`), which keeps records out of what the rewrite moves.
    started: bool,
    departed: bool,
) -> APIError | None:
    """Why exchanging these two clubs' groups must be refused, or `None`.

    **The order is the argument**: it narrows from "not a swap" through the season to its clubs. One that has left keeps
    its group, or the matches the exchange rewrites would field it against clubs its exit never told.
    """

    # A side in no group is no swap, and nor is one club named on both sides, which reads its one group twice.
    if team1_gruppe is None or team2_gruppe is None or team1_gruppe == team2_gruppe:
        return APIError(HTTPStatus.UNPROCESSABLE_CONTENT, Code.SWAP_NOT_A_SWAP)

    if saison_status == "past":
        return APIError(HTTPStatus.CONFLICT, Code.SAISON_PAST)

    if started:
        return APIError(HTTPStatus.CONFLICT, Code.SWAP_SAISON_STARTED)

    if departed:
        return APIError(HTTPStatus.CONFLICT, Code.SWAP_TEAM_DEPARTED)

    return None
