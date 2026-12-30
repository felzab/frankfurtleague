from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from http import HTTPStatus
from typing import Any, Final, NamedTuple

from app.api.invitations.services import confirmed_recipients
from app.api.outbox.schemas import (
    FLAustrittDepartedData,
    FLAustrittDepartedWay,
    FLAustrittNoticeData,
    FLOutboxData,
    FLOutboxReference,
    FLOutboxTeam,
    FLSpielKostenanteilData,
    FLSpielMailAnsetzung,
    FLSpielMailAppointment,
    FLSpielMailEntry,
)
from app.api.outbox.services import OwedMail
from app.api.spielbestaetigungen.schemas import (
    FLSpielbestaetigungAnswerKind,
    FLSpielbestaetigungAppointment,
    FLSpielbestaetigungClosedReason,
    FLSpielbestaetigungSchiedsrichterState,
    FLSpielbestaetigungState,
    FLSpielbestaetigungTeamState,
    FLSpielbestaetigungViewAnsetzung,
)
from app.api.spiele.schemas import (
    SONDEREREIGNIS_CALLING_OFF_BEFORE_ITS_DAY,
    SONDEREREIGNIS_NO_SHOW,
    FLPatchSpielDataPayload,
    FLSpiel,
    FLSpielElfmeterschiessenPayload,
    FLSpielortFieldPayload,
    FLSpielortFieldPublic,
    FLSpielSchiedsrichterFieldPayload,
    FLSpielTeamFieldPayload,
    has_taken_place,
    is_played,
    team_id_of,
)
from app.core import clock
from app.core.clock import days_after
from app.core.codes import Code
from app.core.collections import Collection
from app.core.crud import VERSION_FIELD
from app.core.exceptions import APIError, FieldCheck, FieldFault, Subject, faults_of
from app.shared.schemas.bounds import (
    SPIEL_REQUEST_LEAD_TIME_DAYS,
    SPIELBESTAETIGUNG_DEADLINE_DAYS,
)
from app.shared.schemas.literals import SIDES, FLKontaktSeat, FLSpielSide

# Each stored `ansetzung` key and its fixture path, so no reader lacks a key and gives a second answer to which Ansetzung
# a row is about; the ground on purpose, as a Spielbestätigung binds it too.
ANSETZUNG_QUELLEN: Final[Mapping[str, str]] = {
    "date": "date",
    "time": "time",
    "spielort_id": "spielort.spielort_id",
    "team1_id": "team1.team_id",
    "team2_id": "team2.team_id",
}


def _read_path(document: Mapping[str, Any], path: str) -> Any:
    value: Any = document
    for key in path.split("."):
        value = value.get(key) if value is not None else None

    return value


def compose_ansetzung(spiel: Mapping[str, Any]) -> dict[str, Any]:
    return {key: _read_path(spiel, path) for key, path in ANSETZUNG_QUELLEN.items()}


def ansetzung_values_of(ansetzung: Mapping[str, Any]) -> tuple[Any, ...]:
    """An Ansetzung as the values that tell it apart, in `ANSETZUNG_QUELLEN`'s order: what a row and its fixture compare by.

    A key missing reads as null, as the unique index reads it, so a row and a fixture differ only where a value does.
    """

    return tuple(ansetzung.get(key) for key in ANSETZUNG_QUELLEN)


def build_answerable_filter() -> dict[str, Any]:
    """A row an answer may still be given on: neither answered nor closed, the reach of `uniq_spielbestaetigung_open`."""

    return {"answer": None, "closed": None}


def build_closable_filter() -> dict[str, Any]:
    """A row the sweep's close reaches: not yet closed, answered or not."""

    # Never `build_answerable_filter`: an agreement a move overtook would keep no stamp saying why it stopped applying.
    return {"closed": None}


# A row closed, or due to close, for one of these is about an Ansetzung the fixture has left, which the
# page tells apart from a deadline that ran out.
REASONS_INVALID: Final = frozenset({"ansetzung_changed", "schiedsrichter_switched"})


def decision_of(*, spiel: Mapping[str, Any], austritte: Iterable[str], tag: Any) -> FLSpielbestaetigungClosedReason | None:
    """Why a fixture takes no Spielbestätigung whatever its Ansetzung: decided, called off, or a club out by `tag`."""

    if has_taken_place(spiel):
        return "spiel_decided"

    # Every other event leaves no record: a called-off fixture is asked afresh once reinstated.
    if spiel.get("sonderereignis") is not None:
        return "cancelled"

    if tag is not None and any(austritt <= tag for austritt in austritte):
        return "austritt"

    return None


def _joined_austritte(spiel: Mapping[str, Any]) -> list[str]:
    return [str(day) for side in SIDES if (day := ((spiel.get(side) or {}).get("austritt") or {}).get("date")) is not None]


def joined_decision_of(spiel: Mapping[str, Any]) -> FLSpielbestaetigungClosedReason | None:
    return decision_of(spiel=spiel, austritte=_joined_austritte(spiel), tag=spiel.get("date"))


def austritt_ends_the_booking(spiel: Mapping[str, Any]) -> bool:
    """Whether a club out by the fixture's day ends its referee's booking, for a fixture read through the name join."""

    tag = spiel.get("date")
    exited = tag is not None and any(day <= tag for day in _joined_austritte(spiel))
    # Never `joined_decision_of`, whose walkover would hand back a booking the referee was told is off: only a match played
    # keeps it, where an exit is dated back over a match its referee already officiated.
    played = has_taken_place(spiel) and spiel.get("sonderereignis") not in SONDEREREIGNIS_NO_SHOW

    return exited and not played


@dataclass(frozen=True)
class AnsetzungState:
    """What an answer is judged against and does not write: the fixture as it stands, and both clubs' season rows."""

    spiel: Mapping[str, Any]
    junctions: Sequence[Mapping[str, Any]]


def _reason_now(
    *, spielbestaetigung_raw: Mapping[str, Any], ansetzung_state: AnsetzungState, now: datetime
) -> FLSpielbestaetigungClosedReason | None:
    """Why the pass's next close would shut this row, read off the close's own judge."""

    return reason_to_close(row=spielbestaetigung_raw, spiel=ansetzung_state.spiel, austritte=austritte_of(ansetzung_state.junctions), now=now)


def austritte_of(rows: Iterable[Mapping[str, Any]]) -> dict[Any, str]:
    return {row.get("team_id"): str(date) for row in rows if (date := (row.get("austritt") or {}).get("date")) is not None}


def _past_deadline(*, spielbestaetigung_raw: Mapping[str, Any], now: datetime) -> bool:
    # Never a referee's row: the Einteilung names no deadline day, so a referee answers until the kick-off, which
    # `reason_to_close` judges.
    if spielbestaetigung_raw["party"]["kind"] == "schiedsrichter":
        return False

    # An answer is taken on its deadline's own day.
    return clock.german_day(now) > str(spielbestaetigung_raw["deadline"])


def reason_of(
    *, spielbestaetigung_raw: Mapping[str, Any], ansetzung_state: AnsetzungState, now: datetime
) -> FLSpielbestaetigungClosedReason | None:
    """Why a row stopped applying: closed, by the reason stored; open, by the one the pass's next close would store."""

    closed = spielbestaetigung_raw.get("closed")

    return (
        closed["reason"]
        if closed is not None
        else _reason_now(spielbestaetigung_raw=spielbestaetigung_raw, ansetzung_state=ansetzung_state, now=now)
    )


def due_by_of(spielbestaetigung_raw: Mapping[str, Any]) -> str:
    """The day a party's answer is due by: a club's deadline, and a referee's slot, the Einteilung naming no deadline day."""

    if spielbestaetigung_raw["party"]["kind"] == "schiedsrichter":
        return str(spielbestaetigung_raw["ansetzung"]["date"])

    return str(spielbestaetigung_raw["deadline"])


# The reasons a row can end for that a lapse may come before: its own kick-off, a decision and an exit, each with a
# moment `_ended_at` reads. A move, a call-off or a referee's change reads as such on every page, dating nothing.
REASONS_A_LAPSE_PRECEDES: Final = frozenset({"spiel_past", "spiel_decided", "austritt"})


def _due_before(spielbestaetigung_raw: Mapping[str, Any], *, moment: datetime) -> bool:
    """Whether the row's answer was due before `moment`: a club's deadline day gone by, a referee's slot kicked off."""

    if spielbestaetigung_raw["party"]["kind"] == "schiedsrichter":
        ansetzung = spielbestaetigung_raw["ansetzung"]
        return is_played(date=ansetzung["date"], time=ansetzung["time"], now=moment)

    return clock.german_day(moment) > str(spielbestaetigung_raw["deadline"])


def _ended_at(*, spielbestaetigung_raw: Mapping[str, Any], spiel: Mapping[str, Any], austritte: Mapping[Any, str], now: datetime) -> datetime:
    """When the row stopped taking an answer, `now` at the latest: the first of its kick-off, an exit and a decision."""

    # Read off the facts rather than the reason a close stored, so the order the pass and the administrator acted in
    # dates nothing differently.
    ansetzung = spielbestaetigung_raw["ansetzung"]
    # The fixture's day as `reason_to_close` reads it, or the row's where the fixture lost its date.
    tag = spiel.get("date") or ansetzung["date"]
    moments = [now, clock.german_instant(ansetzung["date"], ansetzung["time"])]
    # An exit ends a club's fixtures from its own day on, as `decision_of` counts it.
    moments += [
        clock.german_instant(day, "00:00:00")
        for team_id in (ansetzung["team1_id"], ansetzung["team2_id"])
        if (day := austritte.get(team_id)) is not None and day <= tag
    ]
    # No record stores the day a result was entered: the match's own kick-off stands for it, as the record says it was played.
    if has_taken_place(spiel):
        moments.append(clock.german_instant(tag, spiel.get("time") or "00:00:00"))

    return min(moments)


def lapsed_on(
    *,
    spielbestaetigung_raw: Mapping[str, Any],
    reason: FLSpielbestaetigungClosedReason | None,
    spiel: Mapping[str, Any],
    austritte: Mapping[Any, str],
    now: datetime,
) -> str | None:
    """An unanswered row's `due_by_of` where its answer was due before the kick-off, decision or exit that ended it, else `None`."""

    if spielbestaetigung_raw.get("answer") is not None:
        return None

    if reason is not None and reason not in REASONS_A_LAPSE_PRECEDES:
        return None

    ended = _ended_at(spielbestaetigung_raw=spielbestaetigung_raw, spiel=spiel, austritte=austritte, now=now)

    return due_by_of(spielbestaetigung_raw) if _due_before(spielbestaetigung_raw, moment=ended) else None


# The ends the match itself brings about: a kick-off time corrected once it was played, as a result is entered, moves
# no answer given to it.
REASONS_JUDGED_AT_THE_ANPFIFF: Final = frozenset({"spiel_past", "spiel_decided"})


def answers_at_its_end(
    *, spielbestaetigung_raw: Mapping[str, Any], spiel: Mapping[str, Any], reason: FLSpielbestaetigungClosedReason | None
) -> bool:
    """Whether a row ending for `reason` answers `spiel`: what the pass's close stores as `closed.matched`."""

    # A row the match ended reads the fixture's time as its own, and a discard is judged as an agreement is.
    if reason in REASONS_JUDGED_AT_THE_ANPFIFF:
        spiel = {**spiel, "time": spielbestaetigung_raw["ansetzung"]["time"]}

    return ansetzung_values_of(spielbestaetigung_raw["ansetzung"]) == ansetzung_values_of(compose_ansetzung(spiel))


def _answers_the_spiel(
    spielbestaetigung_raw: Mapping[str, Any], *, ansetzung_state: AnsetzungState, reason: FLSpielbestaetigungClosedReason | None
) -> bool:
    """By the judgement the pass's close stored, so nothing the fixture does after a row ended re-judges it."""

    closed = spielbestaetigung_raw.get("closed")
    matched = closed.get("matched") if closed is not None else None
    if matched is not None:
        return matched

    # A row no close judged (open, held, or closed without the key) is judged by the close's rule against the fixture as it stands.
    return answers_at_its_end(spielbestaetigung_raw=spielbestaetigung_raw, spiel=ansetzung_state.spiel, reason=reason)


def was_discarded(spielbestaetigung_raw: Mapping[str, Any]) -> bool:
    """Whether the row is a decline whose proposal the league discarded: held as `discarded`, or ended since with the mark kept."""

    closed = spielbestaetigung_raw.get("closed")

    return closed is not None and (closed["reason"] in REASONS_ANSWERING_THE_ANSETZUNG or closed.get("discarded") is True)


def state_of(
    *,
    spielbestaetigung_raw: Mapping[str, Any],
    ansetzung_state: AnsetzungState,
    now: datetime,
    vorschlag_open: FLSpielbestaetigungAppointment | None,
) -> FLSpielbestaetigungState:
    """What a page shows of a row, the first state matching winning: an answered row never reads as lapsed.

    A closed row reads by the reason it was closed for, as the public fixture counts it: a discarded decline as the
    agreement to the date the league kept, before and after the pass ends it where an agreement ends, and any answer
    only while the Ansetzung it answered still stands, or stood when the pass ended its row.
    """

    answer = spielbestaetigung_raw.get("answer")
    reason = reason_of(spielbestaetigung_raw=spielbestaetigung_raw, ansetzung_state=ansetzung_state, now=now)

    # Ahead of the answer: an answer about an Ansetzung the fixture has left settles nothing, and the move's notice
    # told every seat the date is off, so no page may tell a seat nothing is owed.
    if reason in REASONS_INVALID:
        return "invalid"

    # Ahead of the answer too: an agreement to a fixture called off since would send its party to the ground.
    if reason == "cancelled":
        return "cancelled"

    # Ahead of the decline it closed: the public fixture counts a discarded proposal as its club's agreement while the
    # slot stands, so read as the decline, one page would call the date confirmed and refused at once.
    if was_discarded(spielbestaetigung_raw):
        return "agreed" if _answers_the_spiel(spielbestaetigung_raw, ansetzung_state=ansetzung_state, reason=reason) else "invalid"

    if answer is not None and answer["kind"] == "declined":
        return "declined"

    # An agreement binds the Ansetzung it answered, as the fixture's Spielbestätigung reads it: a row closed before the
    # fixture moved agrees to a day nobody asked about, until the pass asks about the new one.
    if answer is not None:
        return "agreed" if _answers_the_spiel(spielbestaetigung_raw, ansetzung_state=ansetzung_state, reason=reason) else "invalid"

    if reason is not None or _past_deadline(spielbestaetigung_raw=spielbestaetigung_raw, now=now):
        return "expired"

    return "valid" if vorschlag_open is None else "vorschlag"


def unanswerable_refusal() -> APIError:
    return APIError(HTTPStatus.GONE, Code.ANSETZUNG_UNANSWERABLE)


def team_state_of(
    *,
    spielbestaetigung_raw: Mapping[str, Any],
    ansetzung_state: AnsetzungState,
    now: datetime,
    vorschlag_open: FLSpielbestaetigungAppointment | None,
) -> FLSpielbestaetigungTeamState | None:
    """What a team's own pages show of its unclosed row: `state_of`'s state, or `None` where the row asks the team nothing."""

    # Ahead of the pass's close, which takes the row off these pages: a lapsed row would offer a yes that the
    # kick-off or the result refuses, and an exit ends the question, which never lapsed.
    if _reason_now(spielbestaetigung_raw=spielbestaetigung_raw, ansetzung_state=ansetzung_state, now=now) in REASONS_A_LAPSE_PRECEDES:
        return None

    match state_of(spielbestaetigung_raw=spielbestaetigung_raw, ansetzung_state=ansetzung_state, now=now, vorschlag_open=vorschlag_open):
        case "valid" | "vorschlag" | "expired" | "agreed" | "declined" as state:
            return state
        case _:
            return None


def schiedsrichter_state_of(
    *, spielbestaetigung_raw: Mapping[str, Any], ansetzung_state: AnsetzungState, now: datetime
) -> FLSpielbestaetigungSchiedsrichterState:
    """What a referee's own list shows of their row about the fixture as it stands: `state_of`'s state, which no proposal reaches."""

    state = state_of(spielbestaetigung_raw=spielbestaetigung_raw, ansetzung_state=ansetzung_state, now=now, vorschlag_open=None)
    assert state != "vorschlag"

    return state


def find_unanswerable_refusal(
    *, spielbestaetigung_raw: Mapping[str, Any], ansetzung_state: AnsetzungState, declines: bool, now: datetime
) -> APIError | None:
    """`unanswerable_refusal` unless the row is unanswered, unclosed and not due to be shut by the pass's next close.

    Its deadline ends a club's decline alone: the league plans on what nobody declined, and an agreement is welcome
    until the kick-off.
    """

    if (
        spielbestaetigung_raw.get("answer") is None
        and spielbestaetigung_raw.get("closed") is None
        and _reason_now(spielbestaetigung_raw=spielbestaetigung_raw, ansetzung_state=ansetzung_state, now=now) is None
        and not (declines and _past_deadline(spielbestaetigung_raw=spielbestaetigung_raw, now=now))
    ):
        return None

    # One code whatever ended the question: the row as it stands, which the page shows once reloaded, says which.
    return unanswerable_refusal()


def find_vorschlag_past_refusal(*, vorschlag: FLSpielbestaetigungAppointment, today: str) -> FieldFault | None:
    """`ansetzung_vorschlag_past`: the proposed day has gone by; `earliest` is today, the first day a proposal may name."""

    if vorschlag.date >= today:
        return None

    return FieldFault(
        path=("vorschlag", "date"), code=Code.ANSETZUNG_VORSCHLAG_PAST, status=HTTPStatus.UNPROCESSABLE_CONTENT, bounds={"earliest": today}
    )


def find_vorschlag_unchanged_refusal(*, vorschlag: FLSpielbestaetigungAppointment, spiel: FLSpiel) -> tuple[FieldFault, ...]:
    """`ansetzung_vorschlag_unchanged`: a proposal names the day and hour the fixture already holds."""

    if (vorschlag.date, vorschlag.time) != (spiel.date, spiel.time):
        return ()

    # Adopted, it would save the slot unchanged, leaving the row about it open and the proposal pressable for ever.
    return tuple(
        FieldFault(path=("vorschlag", box), code=Code.ANSETZUNG_VORSCHLAG_UNCHANGED, status=HTTPStatus.UNPROCESSABLE_CONTENT)
        for box in ("date", "time")
    )


def as_judged_on_the_stored_vorschlag(refusal: APIError | FieldCheck) -> APIError | None:
    """`refusal` as the adoption and a club's proposal answer it, a gate keeping its first fault's code, path and bounds as its subject."""

    if refusal is None:
        return None

    faults = refusal.faults if isinstance(refusal, APIError) else faults_of((refusal,))
    if faults:
        first = faults[0]
        # Its path marks a box where the screen shows one by that name, as a club's day box is `date`.
        subject = Subject(path=first.path, location="body", bounds=first.bounds)
        return APIError(_on_the_stored_vorschlag(first.status), first.code, subject=subject)

    if not isinstance(refusal, APIError):
        return None

    return APIError(_on_the_stored_vorschlag(HTTPStatus(refusal.status_code)), refusal.error_code, subject=refusal.subject)


def _on_the_stored_vorschlag(status: HTTPStatus) -> HTTPStatus:
    # A 409 where the judge answered 422: what was refused is the stored proposal or fixture, which moved since the page was read.
    return HTTPStatus.CONFLICT if status == HTTPStatus.UNPROCESSABLE_CONTENT else status


def vorschlag_payload(stored: FLSpiel, vorschlag: FLSpielbestaetigungAppointment) -> FLPatchSpielDataPayload:
    """The stored fixture on the proposed date and hour as the wholesale save carries it, so a proposal meets that save's judges."""

    # Everything else kept, so the adoption, which writes every field, moves nothing but the slot.
    return FLPatchSpielDataPayload(
        sonderereignis=stored.sonderereignis,
        team1=None if stored.team1 is None else FLSpielTeamFieldPayload(team_id=stored.team1.team_id, tore=stored.team1.tore),
        team2=None if stored.team2 is None else FLSpielTeamFieldPayload(team_id=stored.team2.team_id, tore=stored.team2.tore),
        elfmeterschiessen=None
        if stored.elfmeterschiessen is None
        else FLSpielElfmeterschiessenPayload(team1=stored.elfmeterschiessen.team1, team2=stored.elfmeterschiessen.team2),
        date=vorschlag.date,
        time=vorschlag.time,
        spielort=None
        if stored.spielort is None
        else FLSpielortFieldPayload(spielort_id=stored.spielort.spielort_id, mietpreis=stored.spielort.mietpreis),
        schiedsrichter=(
            None
            if stored.schiedsrichter is None
            else FLSpielSchiedsrichterFieldPayload(
                schiedsrichter_id=stored.schiedsrichter.schiedsrichter_id, payment=stored.schiedsrichter.payment
            )
        ),
        version=stored.version,
    )


def side_of(spielbestaetigung_raw: Mapping[str, Any]) -> FLSpielSide:
    """Off the stored snapshot, so a side the fixture has since lost still names the reader's club."""

    team_id = (spielbestaetigung_raw.get("party") or {}).get("team_id")

    return "team1" if team_id == spielbestaetigung_raw["ansetzung"]["team1_id"] else "team2"


def view_ansetzung_of(spiel: Mapping[str, Any]) -> FLSpielbestaetigungViewAnsetzung:
    """The fixture's Ansetzung as it stands, as a page or a mail states it, its names the join's, since the stored fixture holds none."""

    # Absent rather than null where a projection met a fixture without a ground.
    spielort = spiel.get("spielort")

    return FLSpielbestaetigungViewAnsetzung(
        team1_name=spiel["team1"]["name"],
        team2_name=spiel["team2"]["name"],
        date=spiel["date"],
        time=spiel["time"],
        spielort=None
        if spielort is None
        else FLSpielortFieldPublic(
            spielort_id=spielort["spielort_id"], name=spielort["name"], maps_query=spielort["maps_query"], note=spielort["note"]
        ),
    )


def compose_answer_update(
    *,
    answer: FLSpielbestaetigungAnswerKind,
    seat: FLKontaktSeat,
    vorschlag: FLSpielbestaetigungAppointment | None,
    reason: str | None,
    today: str,
) -> dict[str, Any]:
    return {
        "$set": {
            "answer": {
                "kind": answer,
                "at": today,
                # The seat and never its holder: the erasure of whoever holds the seat clears the reason typed from it.
                "by": {"kind": "kontakt", "seat": seat},
                "vorschlag": None if vorschlag is None else {"date": vorschlag.date, "time": vorschlag.time},
                "reason": reason,
            }
        }
    }


# The administrator's checks judge the row read in-session and the write's filter says the same again, so a party's
# answer committing between the two conflicts with the write, whose retry refuses.
def not_actionable_refusal() -> APIError:
    return APIError(HTTPStatus.CONFLICT, Code.ANSETZUNG_NOT_ACTIONABLE)


def find_enter_refusal(*, spielbestaetigung_raw: Mapping[str, Any], ansetzung_state: AnsetzungState, now: datetime) -> APIError | None:
    """The administrator answers only a row neither answered nor closed, nor due to be shut by the pass's next close."""

    # A deadline gone by refuses nothing, since such a row is the administrator's to settle.
    if (
        spielbestaetigung_raw.get("answer") is None
        and spielbestaetigung_raw.get("closed") is None
        and _reason_now(spielbestaetigung_raw=spielbestaetigung_raw, ansetzung_state=ansetzung_state, now=now) is None
    ):
        return None

    return not_actionable_refusal()


def compose_enter_update(*, reason: str, today: str) -> dict[str, Any]:
    """A Zusage recorded for the party, naming nobody: no seat, so no seat holder's erasure ever reaches its reason."""

    return {"$set": {"answer": {"kind": "agreed", "at": today, "by": {"kind": "admin"}, "vorschlag": None, "reason": reason}}}


def build_discardable_filter() -> dict[str, Any]:
    """An open team decline carrying a proposal: the one row a discard closes."""

    # Any other row closed `discarded` would silence its party for the Ansetzung.
    return {"party.kind": "team", "answer.kind": "declined", "answer.vorschlag": {"$ne": None}, **build_closable_filter()}


def build_triage_rows_filter(*, saison_id: str, today: str) -> dict[str, Any]:
    """This season's rows putting their fixture in the administrator's queue, a club's or its referee's."""

    open = build_answerable_filter()

    return {
        "saison_id": saison_id,
        "$or": [
            build_discardable_filter(),
            {**open, "deadline": {"$lt": today}},
            # A short-notice row on its due day too: listed only once overdue, a match two days off would first show on its day.
            {**open, "deadline": today, "ansetzung.date": {"$lt": days_after(day=today, days=SPIELBESTAETIGUNG_DEADLINE_DAYS)}},
        ],
    }


def holds_an_open_vorschlag(*, spielbestaetigung_raw: Mapping[str, Any], ansetzung_state: AnsetzungState, now: datetime) -> bool:
    """Whether the row is an open team decline with a proposal the next close leaves open, so no act reaches a row a save overtook."""

    party, answer = spielbestaetigung_raw.get("party") or {}, spielbestaetigung_raw.get("answer") or {}

    return (
        party.get("kind") == "team"
        and answer.get("kind") == "declined"
        and answer.get("vorschlag") is not None
        and spielbestaetigung_raw.get("closed") is None
        and _reason_now(spielbestaetigung_raw=spielbestaetigung_raw, ansetzung_state=ansetzung_state, now=now) is None
    )


def find_vorschlag_refusal(*, spielbestaetigung_raw: Mapping[str, Any], ansetzung_state: AnsetzungState, now: datetime) -> APIError | None:
    if holds_an_open_vorschlag(spielbestaetigung_raw=spielbestaetigung_raw, ansetzung_state=ansetzung_state, now=now):
        return None

    return not_actionable_refusal()


# The close a referee's own decline writes in its transaction: outside `REASONS_INVALID`, so the row reads as
# their decline, and outside `REASONS_ANSWERING_THE_ANSETZUNG`, so a re-booking is asked afresh.
REASON_OWN_DECLINE: Final = "schiedsrichter_declined"


def foreign_row_refusal() -> APIError:
    """`ansetzung_foreign_row`: one answer for an id naming no row and a row naming somebody else, so no id is confirmed to exist."""

    return APIError(HTTPStatus.FORBIDDEN, Code.ANSETZUNG_FOREIGN_ROW)


def find_foreign_row_refusal(*, spielbestaetigung_raw: Mapping[str, Any] | None, schiedsrichter_ids: Iterable[Any]) -> APIError | None:
    party = (spielbestaetigung_raw or {}).get("party") or {}
    if party.get("kind") == "schiedsrichter" and party.get("schiedsrichter_id") in set(schiedsrichter_ids):
        return None

    return foreign_row_refusal()


def compose_schiedsrichter_answer_update(*, answer: FLSpielbestaetigungAnswerKind, reason: str | None, today: str) -> dict[str, Any]:
    """A decline closes its own row in the write emptying the referee's slot: left open, it would hold a re-booking of them unasked."""

    set_fields: dict[str, Any] = {
        # No seat: a referee answers as the person their record names, and their erasure finds the row by its party.
        "answer": {"kind": answer, "at": today, "by": {"kind": "schiedsrichter"}, "vorschlag": None, "reason": reason}
    }
    if answer == "declined":
        set_fields.update(compose_closing_update(reason=REASON_OWN_DECLINE)["$set"])

    return {"$set": set_fields}


def deadline_of(*, date: str, today: str) -> str:
    """The deadline a row minted today is given: inside the notice period the end of tomorrow, or of today where tomorrow is match day."""

    tomorrow = days_after(day=today, days=1)

    return max(tomorrow if tomorrow < date else today, days_after(day=date, days=-SPIELBESTAETIGUNG_DEADLINE_DAYS))


# The league's contract sets both, one day for the Kostenbeitrag and the Kostenanteil; `SPIELBESTAETIGUNG_DEADLINE_DAYS`
# is another clause's.
KOSTENBEITRAG_DUE_DAYS: Final = 7
KOSTENBEITRAG_SHORT_NOTICE_DAYS: Final = 2


class Kostenanteil(NamedTuple):
    """One team's half of what its fixture costs the league, and the day it falls due; `payment` is null while no referee is booked."""

    mietpreis: float
    payment: float | None
    due_on: str


def halves_of(spiel: Mapping[str, Any]) -> tuple[float, float | None]:
    """One team's half of the rent and of the fee, the fee's null while no referee is booked."""

    schiedsrichter = spiel.get("schiedsrichter")

    return spiel["spielort"]["mietpreis"] / 2, None if schiedsrichter is None else schiedsrichter["payment"] / 2


def kostenanteil_of(*, spiel: Mapping[str, Any], asked_on: str) -> Kostenanteil:
    """Off a fixture holding its day and its ground, as every one a team is asked about does."""

    due_on = days_after(day=spiel["date"], days=-KOSTENBEITRAG_DUE_DAYS)
    if due_on <= asked_on:
        due_on = min(days_after(day=asked_on, days=KOSTENBEITRAG_SHORT_NOTICE_DAYS), spiel["date"])
    mietpreis, payment = halves_of(spiel)

    return Kostenanteil(mietpreis=mietpreis, payment=payment, due_on=due_on)


def settled_share_of(spiel: Mapping[str, Any]) -> float | None:
    """A club's share, its half of the rent and of the fee, or `None` while the fixture lacks its ground or its referee."""

    if spiel.get("spielort") is None:
        return None

    mietpreis, payment = halves_of(spiel)
    return None if payment is None else mietpreis + payment


def kostenanteil_data_of(*, spiel: Mapping[str, Any], side: FLSpielSide, today: str) -> FLSpielKostenanteilData:
    """The changed share `side`'s club is told, of a fixture read through the name join, due as a request asked today would state it."""

    kostenanteil = kostenanteil_of(spiel=spiel, asked_on=today)
    ansetzung = spiel_mail_ansetzung_from_spiel(spiel)
    if ansetzung is None or kostenanteil.payment is None:
        raise ValueError("a share is told to a club asked about the fixture as it stands, which holds its slot, and of a booked referee's fee")

    return FLSpielKostenanteilData(
        kind="spiel_kostenanteil",
        team=spiel[side]["name"],
        spiel_nr=spiel["spiel_nr"],
        ansetzung=ansetzung,
        kostenanteil_mietpreis=kostenanteil.mietpreis,
        kostenanteil_payment=kostenanteil.payment,
        kostenanteil_due_on=kostenanteil.due_on,
    )


REQUEST_DAYS_AHEAD: Final = SPIELBESTAETIGUNG_DEADLINE_DAYS + SPIEL_REQUEST_LEAD_TIME_DAYS


def last_request_day(*, today: str) -> str:
    """The latest fixture day a pass run today asks about: the request goes out once its deadline is the answer window away."""

    return days_after(day=today, days=REQUEST_DAYS_AHEAD)


# A closing that settles the party's one answer about its Ansetzung rather than ending the question: a second answer
# needs a new Ansetzung, which only a move makes. It ends where an agreement ends, a move among them.
REASONS_ANSWERING_THE_ANSETZUNG: Final = frozenset({"discarded"})


def holds_its_question(row: Mapping[str, Any]) -> bool:
    """Whether a row holds its party's question about its Ansetzung: unclosed, or closed as answered."""

    closed = row.get("closed")

    return closed is None or closed["reason"] in REASONS_ANSWERING_THE_ANSETZUNG


def build_holding_filter() -> dict[str, Any]:
    """The rows `holds_its_question` answers for."""

    # Every other closing ends the question, so a fixture reinstated or moved back to its old slot is asked afresh.
    return {"$or": [build_closable_filter(), {"closed.reason": {"$in": sorted(REASONS_ANSWERING_THE_ANSETZUNG)}}]}


def _schiedsrichter_id(spiel: Mapping[str, Any]) -> Any:
    block = spiel.get("schiedsrichter")

    return block.get("schiedsrichter_id") if isinstance(block, Mapping) else None


def reason_to_close(
    *, row: Mapping[str, Any], spiel: Mapping[str, Any], austritte: Mapping[Any, str], now: datetime
) -> FLSpielbestaetigungClosedReason | None:
    """Why this row holding its party's question stops applying to its fixture as it stands, or `None`; `austritte` maps clubs to exit days."""

    ansetzung = row["ansetzung"]
    # First: a party taken off the fixture is told so, never that the match it no longer plays or officiates was called
    # off, decided or moved. A club taken off is the move's to tell, which words it as taken off.
    if not still_a_party(row["party"], spiel=spiel):
        return "schiedsrichter_switched" if row["party"]["kind"] == "schiedsrichter" else "ansetzung_changed"

    # Ahead of a move, neither leaving a new Ansetzung to announce; on the fixture's day as it stands, or the row's where
    # the fixture lost its date.
    tag = spiel.get("date") or ansetzung["date"]
    # The exit of a club the row asked about and the fixture still fields: one replaced since took its exit off the match,
    # and one fielded since leaves a new pairing to announce.
    fielded = {team_id_of(spiel, side) for side in SIDES} & {ansetzung["team1_id"], ansetzung["team2_id"]}
    austritt_days = [austritte[team_id] for team_id in fielded if team_id in austritte]
    # Ahead of the decision a no-show records, since before the day nobody is due at the ground; an exit by the day
    # first, as its own write told each opponent and the referee is told the booking is off.
    if clock.german_day(now) < tag and spiel.get("sonderereignis") in SONDEREREIGNIS_CALLING_OFF_BEFORE_ITS_DAY:
        return "austritt" if any(day <= tag for day in austritt_days) else "cancelled"

    decided = decision_of(spiel=spiel, austritte=austritt_days, tag=tag)
    if decided is not None:
        return decided

    if ansetzung_values_of(compose_ansetzung(spiel)) != ansetzung_values_of(ansetzung):
        return "ansetzung_changed"

    # Last, so a move to or from a slot gone by is still announced; from the kick-off nobody answers, and a row kept open
    # past it would ask about a past slot for good, heading the close's oldest-first page.
    if _kicked_off(ansetzung, now=now):
        return "spiel_past"

    return None


def _kicked_off(ansetzung: Mapping[str, Any], *, now: datetime) -> bool:
    return is_played(date=ansetzung["date"], time=ansetzung["time"], now=now)


def parties_due(*, spiel: Mapping[str, Any], austritte: Mapping[Any, str], now: datetime, asked_before: bool) -> list[dict[str, Any]]:
    """The parties the mint asks about this fixture now: fully set, undecided, not kicked off, in the window unless `asked_before`."""

    today = clock.german_day(now)
    asked = (
        _names_a_request(spiel)
        and today <= spiel["date"]
        and (asked_before or spiel["date"] <= last_request_day(today=today))
        and spiel.get("ergebnis") is None
        and spiel.get("sonderereignis") is None
    )

    # Never a row the close would shut, which would be minted, closed and minted again every pass; asked as a side's
    # row, a party of the fixture as it stands.
    minted = {"party": {"kind": "team", "team_id": team_id_of(spiel, "team1")}, "ansetzung": compose_ansetzung(spiel)}
    if not asked or reason_to_close(row=minted, spiel=spiel, austritte=austritte, now=now) is not None:
        return []

    # A club's deadline lies before the day; a referee answers until the kick-off, so one booked on the day itself is asked.
    return [party for party in parties_of(spiel) if today < spiel["date"] or party["kind"] == "schiedsrichter"]


def parties_of(spiel: Mapping[str, Any]) -> list[dict[str, Any]]:
    parties: list[dict[str, Any]] = [{"kind": "team", "team_id": team_id_of(spiel, side)} for side in SIDES]
    schiedsrichter_id = _schiedsrichter_id(spiel)
    if schiedsrichter_id is not None:
        parties.append({"kind": "schiedsrichter", "schiedsrichter_id": schiedsrichter_id})

    return parties


def party_key(party: Mapping[str, Any]) -> tuple[str, Any]:
    """One party as the unique index tells parties apart."""

    return party["kind"], party.get("team_id") if party["kind"] == "team" else party.get("schiedsrichter_id")


def compose_spielbestaetigung(
    *, row_id: Any, spiel: Mapping[str, Any], party: Mapping[str, Any], today: str, told: Mapping[str, Any] | None
) -> dict[str, Any]:
    """A row as the pass mints it, about the fixture's Ansetzung as it stands, `told` carried on from the party's row before."""

    return {
        "_id": row_id,
        "saison_id": spiel["saison_id"],
        "spiel_id": spiel["_id"],
        "party": dict(party),
        "ansetzung": compose_ansetzung(spiel),
        "deadline": deadline_of(date=spiel["date"], today=today),
        "asked_at": None,
        "reminded_at": None,
        "answer": None,
        "closed": None,
        "told": told,
    }


def compose_told(*, spiel: Mapping[str, Any], party: Mapping[str, Any]) -> dict[str, Any]:
    """What a mail stating the fixture as it stands leaves its party told."""

    share = settled_share_of(spiel) if party["kind"] == "team" else None

    return {"ansetzung": compose_ansetzung(spiel), "off": None, "share": share}


def compose_closing_update(*, reason: FLSpielbestaetigungClosedReason, discarded: bool = False, matched: bool | None = None) -> dict[str, Any]:
    """`discarded` where the closed row is a held discard, which `was_discarded` reads on, and `matched` as `answers_at_its_end` judged it."""

    closed: dict[str, Any] = {"reason": reason}
    if discarded:
        closed["discarded"] = True
    # Stored on every row the pass's close ends, so a later correction of the fixture re-judges none of them.
    if matched is not None:
        closed["matched"] = matched

    return {"$set": {"closed": closed}}


def to_come(slot: Mapping[str, Any], *, now: datetime) -> bool:
    """Whether a slot is still to come at `now`, by its kick-off: what an act tells a referee and an opponent about alike."""

    return not is_played(date=slot.get("date"), time=slot.get("time"), now=now)


def slot_named(*, ansetzung: Mapping[str, Any], spiel: Mapping[str, Any], junctions: Iterable[Mapping[str, Any]]) -> FLSpielMailAppointment:
    """A slot a party was asked about or told of, as a notice names it: by its own clubs, one taken off the fixture since included."""

    names = {row["team_id"]: row["name"] for row in junctions}

    def club(slot: FLSpielSide, team_id: Any) -> str:
        # Only a replaced club, whose season row passed to the incoming one, is named by the fixture's side.
        return str(names[team_id] if team_id in names else (spiel.get(slot) or {}).get("name", ""))

    return FLSpielMailAppointment(
        team1=club("team1", ansetzung["team1_id"]), team2=club("team2", ansetzung["team2_id"]), date=ansetzung["date"], time=ansetzung["time"]
    )


def spiel_mail_ansetzung_of(view: FLSpielbestaetigungViewAnsetzung) -> FLSpielMailAnsetzung:
    return FLSpielMailAnsetzung(
        team1=view.team1_name,
        team2=view.team2_name,
        date=view.date,
        time=view.time,
        spielort=None if view.spielort is None else view.spielort.name,
        spielort_note=None if view.spielort is None else view.spielort.note,
    )


def a_whole_slot(spiel: Mapping[str, Any]) -> bool:
    """Whether a fixture holds its day, its hour and both sides: a slot a notice can name."""

    return spiel.get("date") is not None and spiel.get("time") is not None and all(team_id_of(spiel, side) is not None for side in SIDES)


def _names_a_request(spiel: Mapping[str, Any]) -> bool:
    """Whether a fixture holds all a request states: a whole slot and its ground."""

    return a_whole_slot(spiel) and spiel.get("spielort") is not None


def spiel_mail_ansetzung_from_spiel(spiel: Mapping[str, Any]) -> FLSpielMailAnsetzung | None:
    """The Ansetzung a fixture holds now, its ground among the rest, as a move's notice names it; `None` lacking a day, hour or side."""

    if spiel.get("date") is None or spiel.get("time") is None or spiel.get("team1") is None or spiel.get("team2") is None:
        return None

    return spiel_mail_ansetzung_of(view_ansetzung_of(spiel))


def still_a_party(party: Mapping[str, Any], *, spiel: Mapping[str, Any]) -> bool:
    return party_key(party) in {party_key(each) for each in parties_of(spiel)}


def reference_of(*, spielbestaetigung_id: Any, seat: FLKontaktSeat | None) -> FLOutboxReference:
    return FLOutboxReference(collection=Collection.SPIELBESTAETIGUNGEN, id=spielbestaetigung_id, seat=seat)


def team_mails(*, spielbestaetigung_raw: Mapping[str, Any], kontakte: Any, data: FLOutboxData, occasion: str) -> list[OwedMail]:
    """A team row's mail to each confirmed seat of its club as they stand now, keyed by the row, the occasion and the seat."""

    row_id = spielbestaetigung_raw["_id"]

    # An address nobody proved is mailed nothing, as no invitation goes to one.
    return [
        OwedMail(
            key=f"spielbestaetigung/{row_id}/{occasion}/{recipient.seat}",
            to=recipient.email,
            data=data,
            reference=reference_of(spielbestaetigung_id=row_id, seat=recipient.seat),
            team=FLOutboxTeam(saison_id=spielbestaetigung_raw["saison_id"], team_id=spielbestaetigung_raw["party"]["team_id"]),
        )
        for recipient in confirmed_recipients(kontakte=kontakte)
    ]


def build_austritt_spiele_filter(*, saison_id: str, team_id: Any, austritt_day: str) -> dict[str, Any]:
    """The club's fixtures its exit reaches, from its day on or undated, a narrowing `austritt_notices_of` decides within."""

    return {
        "saison_id": saison_id,
        "$and": [
            {"$or": [{"team1.team_id": team_id}, {"team2.team_id": team_id}]},
            {"$or": [{"date": None}, {"date": {"$gte": austritt_day}}]},
        ],
    }


def austritt_notices_of(
    *, saison_id: str, team_id: Any, spiele: Iterable[Mapping[str, Any]], junctions: Mapping[Any, Mapping[str, Any]], now: datetime
) -> dict[Any, list[OwedMail]]:
    """Each opponent's notice, one mail per mailbox of its confirmed seats, keyed by that row; `junctions` maps clubs to their season rows."""

    # Owed at the exit's write, since a fixture not yet asked holds no row for the pass to close.
    open_spiele: dict[Any, list[FLSpielMailEntry]] = {}
    ordered = sorted(spiele, key=lambda spiel: (spiel.get("date") is None, spiel.get("date") or "", spiel.get("time") or ""))
    for spiel in ordered:
        opponent = _open_opponent_of(spiel=spiel, team_id=team_id, junctions=junctions, now=now)
        if opponent is not None:
            team1, team2 = team_id_of(spiel, "team1"), team_id_of(spiel, "team2")
            open_spiele.setdefault(opponent["team_id"], []).append(
                FLSpielMailEntry(team1=junctions[team1]["name"], team2=junctions[team2]["name"], date=spiel.get("date"), time=spiel.get("time"))
            )

    departed = junctions[team_id]
    # Keyed by the two clubs and the seat so nobody is told twice, and about the departed club's row, since on the opponent's
    # seat it would read as its link mail.
    reference = FLOutboxReference(collection=Collection.SAISON_TEAMS, id=departed["_id"], seat=None)
    notices: dict[Any, list[OwedMail]] = {}
    for opponent_id, listed in open_spiele.items():
        opponent = junctions[opponent_id]
        data = FLAustrittNoticeData(kind="austritt_notice", team=departed["name"], saison_id=saison_id, spiele=listed)
        mails = [
            OwedMail(
                key=f"austritt/{saison_id}/{team_id}/{opponent_id}/{recipient.seat}",
                to=recipient.email,
                data=data,
                reference=reference,
                team=FLOutboxTeam(saison_id=saison_id, team_id=opponent_id),
            )
            for recipient in confirmed_recipients(kontakte=opponent.get("kontakte"))
        ]
        if mails:
            notices[opponent["_id"]] = mails

    return notices


def departed_notices_of(
    *,
    saison_id: str,
    team_id: Any,
    # The club's season row as it stood before the write: its `_id`, `name` and `kontakte`, and a replacement's `version`.
    departed: Mapping[str, Any],
    austritt: FLAustrittDepartedWay | None,
    # The `_id` and `email` of each pupil on the club's live squad rows before the write, then of each confirmed registration it ends.
    pupils: Iterable[Mapping[str, Any]],
) -> list[OwedMail]:
    """The departed club's own notice, one mail to each confirmed seat's mailbox and to each pupil's not among them."""

    data = FLAustrittDepartedData(kind="austritt_departed", team=departed["name"], saison_id=saison_id, austritt=austritt)
    # Keyed by the occasion too, since a club replaced and brought back by another replacement may later leave again; an
    # exit is recorded once, and each replacement raises the row's `version`.
    occasion = "austritt" if austritt is not None else f"replaced/{departed['_id']}/{departed[VERSION_FIELD]}"
    key = f"departed/{saison_id}/{team_id}/{occasion}"
    # About the club's row with no seat, since on a seat the team editor would read it as the delivery of that seat's link.
    reference = FLOutboxReference(collection=Collection.SAISON_TEAMS, id=departed["_id"], seat=None)
    # An exit leaves the seats standing, which the hand-out checks the mailbox against; a replacement clears them, so a
    # check there would drop every one of its mails.
    team = FLOutboxTeam(saison_id=saison_id, team_id=team_id) if austritt is not None else None

    seats = confirmed_recipients(kontakte=departed.get("kontakte"))
    mails = [OwedMail(key=f"{key}/{seat.seat}", to=seat.email, data=data, reference=reference, team=team) for seat in seats]
    # One mail a mailbox, whichever of these its person is, every address stored folded.
    told = {seat.email for seat in seats}
    for pupil in pupils:
        if pupil["email"] in told:
            continue
        told.add(pupil["email"])
        mails.append(OwedMail(key=f"{key}/spieler/{pupil['_id']}", to=pupil["email"], data=data, reference=reference))

    return mails


def _open_opponent_of(
    *, spiel: Mapping[str, Any], team_id: Any, junctions: Mapping[Any, Mapping[str, Any]], now: datetime
) -> Mapping[str, Any] | None:
    """The season row of the club's opponent in a fixture still open between them, or `None`."""

    # Open: both sides fielded, still to come as a referee's notice judges it, the fixture neither decided nor called off,
    # nor closed to the opponent by an exit of its own.
    team1, team2 = team_id_of(spiel, "team1"), team_id_of(spiel, "team2")
    opponent = junctions.get(team2 if team1 == team_id else team1)
    if opponent is None or team1 is None or team2 is None or not to_come(spiel, now=now):
        return None

    own_austritt = (opponent.get("austritt") or {}).get("date")
    if decision_of(spiel=spiel, austritte=[] if own_austritt is None else [own_austritt], tag=spiel.get("date")) is not None:
        return None

    return opponent


def build_saison_reasons_filter(saison_id: str) -> dict[str, Any]:
    """This season's rows holding a reason, whoever gave it and whatever the party: the season's end takes every one, the answer's way kept."""

    return {"saison_id": saison_id, "answer.reason": {"$ne": None}}


class HeldSeats(NamedTuple):
    """The seats one person leaves on one season row, keyed as its team's rows name them."""

    saison_id: Any
    team_id: Any
    seats: tuple[str, ...]


def build_seat_reasons_filter(held: Sequence[HeldSeats]) -> dict[str, Any]:
    """Every row of these teams in these seasons answered from one of these seats and still holding a reason, closed since or not."""

    return {
        "party.kind": "team",
        "answer.by.kind": "kontakt",
        "answer.reason": {"$ne": None},
        # Matched on the seat, the one thing an answer records of who gave it: a reason an earlier holder typed from the seat
        # goes too, and one this person typed from a seat they have left stays until the season's end strips it.
        "$or": [{"saison_id": seats.saison_id, "party.team_id": seats.team_id, "answer.by.seat": {"$in": list(seats.seats)}} for seats in held],
    }


def build_schiedsrichter_rows_filter(schiedsrichter_ids: Sequence[Any]) -> Mapping[str, Any]:
    """Every row whose party is one of these referees, open, answered or closed."""

    return {"party.kind": "schiedsrichter", "party.schiedsrichter_id": {"$in": list(schiedsrichter_ids)}}
