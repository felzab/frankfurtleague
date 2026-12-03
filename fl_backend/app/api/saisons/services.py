from collections.abc import Mapping, Sequence
from datetime import date
from http import HTTPStatus
from typing import Any

from app.api.saisons.schedule import knockout_phases_for, qualifier_count, schedule_for
from app.api.saisons.schemas import (
    FIRST_SAISON_YEAR,
    MAX_TEAMS_PER_GRUPPE,
    MIN_TEAMS_PER_GRUPPE,
    FLSaisonRegistrierung,
    FLSaisonRules,
    FLSpielplanShape,
)
from app.api.spiele.schemas import FLSpielJoinedInternal, FLSpielTeamFieldJoinedInternal
from app.api.spiele.services import podium_of
from app.api.teams.schemas import MAX_NUMBER_OF_GRUPPEN
from app.api.teams.services import offered_gruppen
from app.core.clock import days_after
from app.core.codes import Code
from app.core.collections import Collection
from app.core.exceptions import APIError, Bound, FieldFault, faults_of
from app.shared.schemas.literals import FLGruppenNames, FLSaisonPhase


def base_tier_status_term() -> dict[str, Any]:
    """The `status` term every base-tier season read runs, withholding a `future` season.

    Narrowed, never fetched then hidden, so a withheld season misses as an unknown id does and no 403 confirms it exists.
    """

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

# The matchday's `position` beside the match and how many matchdays its phase holds, so a knockout round spread over
# several matchdays tells each apart by its position.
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
            {"$project": {"_id": 0, "position": 1, "count_in_phase": {"$first": "$in_phase.spieltage"}}},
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

    The one start every start lock and the landing read, so the countdown reaching 00:00 in Berlin and the locks closing
    are one instant. A date and never a fixture: the season's own field is what an administrator sets, and a start read
    off the earliest match moved whenever a match was re-dated.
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
    """A season's four places once all four are in, else `None`.

    Every season ends in a knockout, so the Finale's matchday places it, a final beside an unplayed match for third place
    still running; a place decided once its club had left is vacant, its side `None`.
    """

    match [side for _, side in podium_of(finale)]:
        case [first_place, second_place, third_place, fourth_place]:
            return (first_place, second_place, third_place, fourth_place)
        case _:
            return None


def next_saison_id(newest_id: str | None) -> str:
    """The id the create mints: the year after the newest stored season's, or the league's first where none is stored.

    A season's id is its year in `SAISON_ID_LENGTH` digits, so the newest is the greatest.
    """

    return str(FIRST_SAISON_YEAR) if newest_id is None else str(int(newest_id) + 1)


def find_saison_create_refusal(*, future_stands: bool) -> APIError | None:
    """`create_saison_future_stands`, with no path: a planned season stands, so the next one is already made.

    Two creates racing mint one id, so the second's insert conflicts and `transact` retries it into this refusal.
    """

    if not future_stands:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.CREATE_SAISON_FUTURE_STANDS)


def find_saison_start_refusal(*, stored_start_date: str, proposed_start_date: str, taken_place: bool) -> FieldFault | None:
    """Why moving this season's start must be refused, or `None`: once a fixture of it has taken place, the start is fixed.

    Editable until then, so a season frozen early is unlocked by moving its start; after a match, a move would reopen what
    every start lock closed on a season somebody already played.
    """

    if stored_start_date == proposed_start_date or not taken_place:
        return None

    bounds: dict[str, Bound] = {"latest": stored_start_date} if proposed_start_date > stored_start_date else {"earliest": stored_start_date}

    return FieldFault(path=("start_date",), code=Code.SAISON_START_TAKEN_PLACE, status=HTTPStatus.CONFLICT, bounds=bounds)


def find_saison_start_austritt_refusal(*, stored_start_date: str, proposed_start_date: str, austritt_stored: bool) -> FieldFault | None:
    """Why moving this season's start later must be refused, or `None`: a club's exit is stored.

    An exit is recorded only from the start date (`austritt_before_saison_start`); a start moved later would make the
    season read as unstarted again and reopen the group swap, which would then field a club that has left. An earlier
    start, or the stored one resubmitted, passes. `latest` is the latest start the save may set: the stored one.
    """

    if not austritt_stored or proposed_start_date <= stored_start_date:
        return None

    return FieldFault(
        path=("start_date",), code=Code.SAISON_START_AUSTRITT_STORED, status=HTTPStatus.CONFLICT, bounds={"latest": stored_start_date}
    )


def find_saison_past_refusal(*, saison_status: str) -> APIError | None:
    """`saison_past` for a write a finished season's record no longer takes: a fixture, a matchday's dates, a club's row, a report.

    A caller's read of `status` holds through its write set: the rollover anchors the fixtures of each season it closes,
    and the club move anchors the season document.
    """

    if saison_status != "past":
        return None

    return APIError(HTTPStatus.CONFLICT, Code.SAISON_PAST)


# What a started season holds fixed, its scoring and its seeding; `allowed_stufen` stays editable, since it bounds what
# a form offers and never what a stored squad row holds.
FROZEN_RULES_FIELDS: tuple[str, ...] = ("win_points", "draw_points", "loss_points", "qualifiers_per_gruppe", "tiebreak_order")

# The three the fixtures were drawn from: changed either way, the rules would imply other matches than the ones drawn.
SHAPE_RULES_FIELDS: tuple[str, ...] = ("number_of_gruppen", "teams_per_gruppe", "qualifiers_per_gruppe")


def _forfeit_unentschieden_in_a_knockout(rules: FLSaisonRules) -> bool:
    """Whether these rules compose a knockout no-show as a level result."""

    return bool(knockout_phases_for(qualifier_count(rules))) and rules.forfeit_ergebnis.sieger_tore == rules.forfeit_ergebnis.verlierer_tore


def find_rules_freeze_refusal(*, saison_status: str, started: bool, stored: FLSaisonRules, proposed: FLSaisonRules) -> APIError | None:
    """Why this edit of a started season's rules must be refused, or `None`.

    Compared by value, so a dates-only edit resubmitting the stored rules passes.
    """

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
    """Why these rules' shape must be refused as a whole, or `None`: a gate, asked before `find_rules_refusal`'s boxes.

    Neither names a box: the editor offers only `WORKABLE_SHAPES` and locks the three numbers once the season is drawn,
    so only a page read before a draw sends one.
    """

    # Early and absolute once drawn, in every status: the shape and its fixtures are one fact, which only an undraw
    # frees, and a bound named on a number that cannot change sends an admin to the wrong repair.
    if stored is not None and drawn:
        redrawn = [field for field in SHAPE_RULES_FIELDS if getattr(stored, field) != getattr(proposed, field)]
        if redrawn:
            return APIError(HTTPStatus.CONFLICT, Code.RULES_SHAPE_AFTER_SPIELPLAN)

    # Only where the numbers agree with each other: the narrower rule names two boxes an admin can compare, where the
    # bracket's answer is a property of their product.
    if _qualifiers_refusal(proposed) is not None or _draw_refusal(proposed) is not None or _loss_refusal(proposed) is not None:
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
    """Every box these rules must be refused on, or none. Asked once `find_shape_refusal` passed them.

    Each box's rule is asked whatever another found, but for a bound read off a box another fault refuses, which names
    a figure the repair moves: the qualifiers' bound is the teams per group, the loss's the draw's points.
    """

    capacity = None if stored is None else _capacity_refusal(stored=stored, proposed=proposed, occupancy_by_gruppe=occupancy_by_gruppe)
    draw = _draw_refusal(proposed)

    return faults_of(
        (
            None if capacity else _qualifiers_refusal(proposed),
            draw,
            None if draw else _loss_refusal(proposed),
            _forfeit_refusal(proposed),
            None if stored is None else _gruppen_in_use_refusal(stored=stored, proposed=proposed, occupancy_by_gruppe=occupancy_by_gruppe),
            capacity,
            None if stored is None else _kader_refusal(stored=stored, proposed=proposed, largest_kader=largest_kader),
        )
    )


def _forfeit_refusal(proposed: FLSaisonRules) -> FieldFault | None:
    """A level forfeit award in a season with a bracket.

    No shoot-out can break it: a composed forfeit discards one, so a level award leaves `_ausgang_of` advancing nobody.
    """

    if not _forfeit_unentschieden_in_a_knockout(proposed):
        return None

    return FieldFault(
        path=("rules", "forfeit_ergebnis", "sieger_tore"),
        code=Code.RULES_FORFEIT_UNENTSCHIEDEN_IN_A_KNOCKOUT,
        status=HTTPStatus.UNPROCESSABLE_CONTENT,
        bounds={"min": proposed.forfeit_ergebnis.verlierer_tore + 1},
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
    """A squad cap under the largest squad, refused only where the patch lowers it.

    A cap left where it stands is not this edit's doing, and refusing it would bar the very edit that repairs the season.
    """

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


def _draw_refusal(proposed: FLSaisonRules) -> FieldFault | None:
    if proposed.draw_points <= proposed.win_points:
        return None

    return FieldFault(
        path=("rules", "draw_points"),
        code=Code.RULES_UNENTSCHIEDEN_OUTVALUES_WIN,
        status=HTTPStatus.UNPROCESSABLE_CONTENT,
        bounds={"max": proposed.win_points},
    )


def _loss_refusal(proposed: FLSaisonRules) -> FieldFault | None:
    """The same order one rung down: a loss is never the better result."""

    if proposed.loss_points <= proposed.draw_points:
        return None

    return FieldFault(
        path=("rules", "loss_points"),
        code=Code.RULES_NIEDERLAGE_OUTVALUES_UNENTSCHIEDEN,
        status=HTTPStatus.UNPROCESSABLE_CONTENT,
        bounds={"max": proposed.draw_points},
    )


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
    spieltag_spans: Sequence[tuple[str, str]],
) -> tuple[FieldFault, ...]:
    """Why this season's span must be refused: a fault on each date that falls short, or none.

    `spieltag_spans` holds every dated matchday as `(start, end)`, an undated one constraining nothing; the rules' length
    and the matchdays are judged apart, the length's fault first where both fall on the end.
    """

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
    """Why the registration window must be refused on its end, or `None`: it reaches the season's first day.

    A pupil joining once play has begun is a Nachnominierung, not a registration; `latest` is the day before the start.
    """

    if registrierung is None or registrierung.end < start_date:
        return None

    return FieldFault(
        path=("registrierung", "end"),
        code=Code.REGISTRIERUNG_WINDOW_REACHES_SAISON_START,
        status=HTTPStatus.UNPROCESSABLE_CONTENT,
        bounds={"latest": days_after(day=start_date, days=-1)},
    )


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
    "spielort.spielort_id",
    "schiedsrichter.schiedsrichter_id",
    "note",
)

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
    """Whether anything has been entered against this fixture since the draw wrote it.

    Wider than `has_taken_place`: the window is nothing recorded, so a called-off fixture, a booked
    one, a noted one and one whose sides moved all close it. A date does not.
    """

    if spiel.get("ergebnis") is not None or spiel.get("sonderereignis") is not None:
        return True

    # Both slots spelled out, since a key reached through a variable names a path the projection's sweep cannot check.
    if (spiel.get("team1") or {}).get("tore") is not None or (spiel.get("team2") or {}).get("tore") is not None:
        return True

    if _a_side_is_off_the_spielplan(spiel):
        return True

    # Null where nothing is noted: the draw writes null, clearing a note stores null, and the fixture's save keeps "" off
    # its route.
    if spiel.get("note") is not None:
        return True

    # A referee's booking by its block, never its id: one naming nobody keeps a played match's fee once its referee was
    # erased, and is a record all the same.
    return (spiel.get("spielort") or {}).get("spielort_id") is not None or spiel.get("schiedsrichter") is not None


def find_activation_refusal(*, target_status: str, target_drawn: bool, spieltage_undated: bool, outgoing_unplayed: bool) -> APIError | None:
    """Why this rollover must be refused, or `None`.

    `spieltage_undated` is whether a matchday of the target season holds no `start`; `outgoing_unplayed` is whether the
    incumbent still owes a match by `is_unplayed`, false where there is none, and never asks the target's own fixtures.
    An open bracket slot owes one as an unscored match does, since neither holds a result.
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
    """Why drawing this season's Spielplan must be refused, or `None`.

    Each refuses on its own, so the order decides only which one an admin reads: what no group
    filling repairs first, because `spielplan_gruppen_off_rules` alone names work an admin can go and do.
    """

    # A drawn season is drawn again only after an undraw, which its window bounds.
    if spiele_drawn > 0:
        return APIError(HTTPStatus.CONFLICT, Code.SPIELPLAN_ALREADY_DRAWN)

    # `past` alone, never `future`-only: activation is one-way, so a season activated before its draw
    # would otherwise be unschedulable for good, and `activate_target_undrawn` keeps the state rare.
    if saison_status == "past":
        return APIError(HTTPStatus.CONFLICT, Code.SAISON_PAST)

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


def find_undraw_refusal(*, saison_status: str, recorded_spiele: int) -> APIError | None:
    """Why removing this season's Spielplan must be refused, or `None`: the season is not `future`, or something is recorded against it.

    `future` is the one status nothing returns a season to, and a season already undrawn removes nothing rather than refusing.
    """

    if saison_status == "future" and recorded_spiele == 0:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.SPIELPLAN_UNDRAW_OUTSIDE_ITS_WINDOW)


def find_gruppe_swap_refusal(
    *,
    team1_gruppe: str | None,
    team2_gruppe: str | None,
    saison_status: str,
    # `has_started`: a swap rewrites fixtures, and once the season is under
    # way a fixture is a record of who played it. Before the start the save refuses a result
    # (`ergebnis_before_saison_start`), which keeps records out of what the rewrite moves.
    started: bool,
) -> APIError | None:
    """Why exchanging these two clubs' groups must be refused, or `None`.

    **The order is the argument**: it narrows from "not a swap" through the season. The season's start is the one lock,
    an exit is recorded only from it (`austritt_before_saison_start`) and the start never moves later past a stored one
    (`saison_start_austritt_stored`), so the fixtures an exchange rewrites never field a club that has left.
    """

    # A side in no group is no swap, and nor is one club named on both sides, which reads its one group twice.
    if team1_gruppe is None or team2_gruppe is None or team1_gruppe == team2_gruppe:
        return APIError(HTTPStatus.UNPROCESSABLE_CONTENT, Code.SWAP_NOT_A_SWAP)

    if saison_status == "past":
        return APIError(HTTPStatus.CONFLICT, Code.SAISON_PAST)

    if started:
        return APIError(HTTPStatus.CONFLICT, Code.SWAP_SAISON_STARTED)

    return None
