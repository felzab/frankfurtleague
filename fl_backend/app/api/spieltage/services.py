from collections.abc import Iterable, Mapping, Sequence
from http import HTTPStatus
from typing import Any

from app.api.spiele.schemas import PHASE_RANK, is_unplayed
from app.api.spieltage.schemas import (
    FLSpielplanSpieltag,
    FLSpielplanSpieltagAdmin,
    FLSpielplanSpieltagAdminListAdapter,
    FLSpielplanSpieltagListAdapter,
    FLSpieltag,
)
from app.core.codes import Code
from app.core.exceptions import FieldFault, faults_of
from app.shared.schemas.custom import CustomObjectId
from app.shared.schemas.literals import SIDES, FLSaisonStatus


def order_spieltage[Spieltag: FLSpieltag](spieltage: list[Spieltag]) -> list[Spieltag]:
    """A season's matchdays in the order they are played: phase, then the stored `position`.

    The id tie-breaks a list spanning two seasons, whose positions repeat;
    `uniq_saison_id_saison_phase_position` makes that unreachable within one.
    """

    return sorted(spieltage, key=lambda spieltag: (PHASE_RANK[spieltag.saison_phase], spieltag.position, str(spieltag.id)))


def _byes_of(
    spieltag_raw: Mapping[str, Any], spiele_raw: Sequence[Mapping[str, Any]], gruppen: Mapping[str, Mapping[Any, Mapping[str, Any]]]
) -> list[dict[str, Any]]:
    """Each club of a group still in it and on none of a group matchday's joined fixtures, by group, then name; none on a knockout matchday."""

    if spieltag_raw["saison_phase"] != "gruppenphase":
        return []

    fielded = {side["team_id"] for spiel_raw in spiele_raw for slot in SIDES if (side := spiel_raw.get(slot)) is not None}
    # Judged as a side's `exited` is, against the matchday's first fixture, an undated matchday reading as after any exit.
    first = min((spiel_raw["date"] for spiel_raw in spiele_raw if spiel_raw.get("date") is not None), default=None)

    return [
        {"team_id": team_id, "name": side["name"], "gruppe": gruppe}
        for gruppe in sorted(gruppen)
        for team_id, side in sorted(gruppen[gruppe].items(), key=lambda club: club[1]["name"])
        if team_id not in fielded and ((austritt := side["austritt"]) is None or (first is not None and first < austritt["date"]))
    ]


def _with_their_spiele(spieltage_raw: Iterable[Mapping[str, Any]], spiele_raw: Iterable[Mapping[str, Any]]) -> list[dict[str, Any]]:
    spiele_by_spieltag: dict[Any, list[Mapping[str, Any]]] = {}
    # Each group's clubs by their joined sides across the group phase, where the draw has every club of a group meet
    # every other, so the read needs no second one of the season's rows.
    gruppen: dict[str, dict[Any, Mapping[str, Any]]] = {}
    for spiel_raw in sorted(spiele_raw, key=lambda spiel_raw: spiel_raw["spiel_nr"]):
        spiele_by_spieltag.setdefault(spiel_raw["spieltag_id"], []).append(spiel_raw)
        if spiel_raw["saison_phase"] == "gruppenphase":
            for slot in SIDES:
                if (side := spiel_raw.get(slot)) is not None:
                    gruppen.setdefault(side["gruppe"], {})[side["team_id"]] = side

    return [
        {**raw, "spiele": (spiele := spiele_by_spieltag.get(raw["_id"], [])), "byes": _byes_of(raw, spiele, gruppen)} for raw in spieltage_raw
    ]


def build_spielplan(spieltage_raw: Iterable[Mapping[str, Any]], spiele_raw: Iterable[Mapping[str, Any]]) -> list[FLSpielplanSpieltag]:
    """A season's matchdays in the order they are played, each holding its matches by `spiel_nr` and its byes."""

    return order_spieltage(FLSpielplanSpieltagListAdapter.validate_python(_with_their_spiele(spieltage_raw, spiele_raw)))


def build_admin_spielplan(
    spieltage_raw: Iterable[Mapping[str, Any]], spiele_raw: Iterable[Mapping[str, Any]]
) -> list[FLSpielplanSpieltagAdmin]:
    """A season's matchdays with their matches in the admin shape: money, the referee's whole name and `version`."""

    return order_spieltage(FLSpielplanSpieltagAdminListAdapter.validate_python(_with_their_spiele(spieltage_raw, spiele_raw)))


def _day_ahead(spieltag: FLSpieltag, spiel_date: str | None, *, today: str) -> str | None:
    """The day, today or later, an unplayed match counts on, or `None` where it has none ahead."""

    day = spiel_date
    if day is None:
        # Once its matchday has begun, the last day, since a postponed match's new day stretches it over the later ones.
        day = spieltag.start if spieltag.start is not None and today < spieltag.start else spieltag.end

    return day if day is not None and today <= day else None


def find_next_spieltag[Spieltag: FLSpieltag](
    # In playing order.
    spieltage: Sequence[Spieltag],
    *,
    # Each match still to be played, as its matchday's id and its own day.
    unplayed: Sequence[tuple[CustomObjectId, str | None]],
    today: str,
) -> Spieltag | None:
    """The matchday of the next match, the later one where two share its day, else the first holding a match still to be played."""

    open_spiele = [(spieltag, spiel_date) for spieltag in spieltage for spieltag_id, spiel_date in unplayed if spieltag_id == spieltag.id]
    # Reversed, since `min` keeps the first of equal days and the later matchday is wanted.
    ahead = [
        (day, spieltag) for spieltag, spiel_date in reversed(open_spiele) if (day := _day_ahead(spieltag, spiel_date, today=today)) is not None
    ]
    if ahead:
        return min(ahead, key=lambda entry: entry[0])[1]

    return open_spiele[0][0] if open_spiele else None


def next_spieltag_id(spieltage: Sequence[FLSpielplanSpieltag], *, saison_status: FLSaisonStatus, today: str) -> CustomObjectId | None:
    """The matchday the Spielplan opens on: the one `find_next_spieltag` names, else the last."""

    unplayed = [
        (spieltag.id, spiel.date)
        for spieltag in spieltage
        for spiel in spieltag.spiele
        if is_unplayed(ergebnis=spiel.ergebnis, sonderereignis=spiel.sonderereignis)
    ]
    following = None if saison_status == "past" else find_next_spieltag(spieltage, unplayed=unplayed, today=today)
    if following is not None:
        return following.id

    return spieltage[-1].id if spieltage else None


def first_open_spieltag_id(spieltage: Sequence[FLSpielplanSpieltag], *, saison_status: FLSaisonStatus) -> CustomObjectId | None:
    """The matchday the administrator's Spiele list opens on: the first holding a match still to be played, else the last."""

    # A finished season has nothing left to play, whatever its fixtures still lack, so it opens on its last.
    if saison_status != "past":
        # Whatever the day: an administrator comes to enter the results a matchday now over still lacks.
        for spieltag in spieltage:
            if any(is_unplayed(ergebnis=spiel.ergebnis, sonderereignis=spiel.sonderereignis) for spiel in spieltag.spiele):
                return spieltag.id

    return spieltage[-1].id if spieltage else None


def find_spieltag_span_refusal(
    *,
    start: str,
    end: str,
    saison_start: str,
    saison_end: str,
    # Every dated fixture of the matchday, since an undated one constrains nothing.
    spiel_dates: Sequence[str],
) -> tuple[FieldFault, ...]:
    """Why this matchday's span must be refused: a fault on each date the season or its fixtures refuse, or none."""

    first, last = min(spiel_dates, default=start), max(spiel_dates, default=end)
    # The season first and the fixtures only inside it, since a day outside the season is wrong whatever the fixtures hold.
    on_the_start = (
        FieldFault(path=("start",), code=Code.SPIELTAG_OUTSIDE_SAISON, status=HTTPStatus.CONFLICT, bounds={"earliest": saison_start})
        if start < saison_start
        else FieldFault(path=("start",), code=Code.SPIELTAG_SPAN_BELOW_SPIELE, status=HTTPStatus.CONFLICT, bounds={"latest": first})
        if first < start
        else None
    )
    on_the_end = (
        FieldFault(path=("end",), code=Code.SPIELTAG_OUTSIDE_SAISON, status=HTTPStatus.CONFLICT, bounds={"latest": saison_end})
        if end > saison_end
        else FieldFault(path=("end",), code=Code.SPIELTAG_SPAN_BELOW_SPIELE, status=HTTPStatus.CONFLICT, bounds={"earliest": last})
        if last > end
        else None
    )

    return faults_of((on_the_start, on_the_end))


def find_spieltag_order_refusal(
    *,
    start: str,
    stored_start: str | None,
    previous_start: str | None,
    following_start: str | None,
) -> FieldFault | None:
    """Why this matchday's `start` must be refused for its place in the phase, its bound the start of the neighbour it passed, or `None`.

    `previous_start` and `following_start` are the starts of the nearest dated matchday below and above this
    `position`, `None` where that side holds none; an undated one states no date to compare, so the caller steps over it.
    """

    # The step, never the state: an `end`-only edit resubmits this
    # `start`. A first dating moves from no pair at all, so it is judged against both neighbours.
    moved_earlier = stored_start is None or start < stored_start
    moved_later = stored_start is None or start > stored_start

    # The predecessor first, and both are reachable at once only for a first dating landing between
    # two neighbours already out of order: the earlier position is the pair a reader checks first.
    if previous_start is not None and moved_earlier and start < previous_start:
        return FieldFault(
            path=("start",), code=Code.SPIELTAG_START_OUT_OF_ORDER, status=HTTPStatus.CONFLICT, bounds={"earliest": previous_start}
        )

    if following_start is not None and moved_later and following_start < start:
        return FieldFault(
            path=("start",), code=Code.SPIELTAG_START_OUT_OF_ORDER, status=HTTPStatus.CONFLICT, bounds={"latest": following_start}
        )

    return None
