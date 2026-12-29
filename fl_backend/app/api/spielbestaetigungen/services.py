from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from http import HTTPStatus
from typing import Any, Final, Literal, NamedTuple

from app.api.invitations.services import confirmed_recipients
from app.api.outbox.schemas import (
    FLAustrittDepartedData,
    FLAustrittDepartedWay,
    FLAustrittNoticeData,
    FLOutboxData,
    FLOutboxReference,
    FLOutboxTeam,
    FLSpielEinteilungLiftedData,
    FLSpielKostenbeitragData,
    FLSpielMailAnsetzung,
    FLSpielMailAppointment,
    FLSpielMailEntry,
    FLSpielMovedData,
    FLSpielNoticeData,
    FLSpielNoticeEvent,
    FLSpielReinstatedData,
    FLSpielVorschlagDiscardedData,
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
    SONDEREREIGNIS_KEEPING_ITS_SLOT,
    SONDEREREIGNIS_NO_SHOW,
    SONDEREREIGNIS_WITHOUT_AN_ERGEBNIS,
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
    SPIEL_REMINDER_DAYS,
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

    # Ahead of the pass's close, which takes the row off these pages: a lapsed row would read that the league decides,
    # and an exit ends the question, which never lapsed.
    if _reason_now(spielbestaetigung_raw=spielbestaetigung_raw, ansetzung_state=ansetzung_state, now=now) in {"spiel_decided", "austritt"}:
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


def find_unanswerable_refusal(*, spielbestaetigung_raw: Mapping[str, Any], ansetzung_state: AnsetzungState, now: datetime) -> APIError | None:
    """`unanswerable_refusal` unless the row is unanswered, unclosed, not due to be shut by the pass's next close and not past its deadline."""

    if (
        spielbestaetigung_raw.get("answer") is None
        and spielbestaetigung_raw.get("closed") is None
        and _reason_now(spielbestaetigung_raw=spielbestaetigung_raw, ansetzung_state=ansetzung_state, now=now) is None
        and not _past_deadline(spielbestaetigung_raw=spielbestaetigung_raw, now=now)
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
        team1_quelle=stored.team1_quelle,
        team2_quelle=stored.team2_quelle,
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
        else FLSpielortFieldPublic(spielort_id=spielort["spielort_id"], name=spielort["name"], maps_query=spielort["maps_query"]),
    )


def junction_names_of(*, spielbestaetigung_raw: Mapping[str, Any], ansetzung_state: AnsetzungState) -> tuple[str, str]:
    """The clubs a notice about a row's slot names: each club the row asked about, a club taken off the fixture since included."""

    snapshot = spielbestaetigung_raw["ansetzung"]
    names = {row.get("team_id"): row.get("name") for row in ansetzung_state.junctions}

    def side_name(slot: str, snapshot_key: str) -> str:
        own = names.get(snapshot[snapshot_key])
        if own is not None:
            return str(own)
        # Only a replaced club, whose season row passed to the incoming one, is named by the fixture's side.
        side = ansetzung_state.spiel.get(slot)
        return str(side["name"]) if side is not None else ""

    return side_name("team1", "team1_id"), side_name("team2", "team2_id")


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


def find_stand_in_refusal(
    *, spiel: Mapping[str, Any], rows: Iterable[Mapping[str, Any]], request_on: str | None, saison_status: str
) -> APIError | None:
    """The league enters a Zusage only for a booked referee no row asks and no pass ever will, on a fixture that kept its slot."""

    schiedsrichter_id = _schiedsrichter_id(spiel)
    holds_a_row = any(row["party"]["kind"] == "schiedsrichter" and row["party"].get("schiedsrichter_id") == schiedsrichter_id for row in rows)
    # A pass asks once the season runs and the fixture holds what a request names, so either missing means later, not never.
    asked_later = saison_status != "active" or not _names_a_request(spiel)
    # An abandoned match and one declared lost were refereed before their event, where every other event records a non-event.
    a_non_event = spiel.get("sonderereignis") not in SONDEREREIGNIS_KEEPING_ITS_SLOT

    if schiedsrichter_id is None or holds_a_row or request_on is not None or asked_later or a_non_event:
        return not_actionable_refusal()

    return None


def compose_stand_in_zusage(*, row_id: Any, saison_id: str, spiel: Mapping[str, Any], reason: str, today: str) -> dict[str, Any]:
    """The booked referee's row about the Ansetzung as it stands, answered as the league enters a Zusage: never asked, so mailed nothing."""

    party = {"kind": "schiedsrichter", "schiedsrichter_id": _schiedsrichter_id(spiel)}
    row = compose_spielbestaetigung(row_id=row_id, saison_id=saison_id, spiel=spiel, party=party, today=today, asked=False)

    return {**row, **compose_enter_update(reason=reason, today=today)["$set"]}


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


def kostenbeitrag_data_of(*, spiel: Mapping[str, Any], side: FLSpielSide, today: str) -> FLSpielKostenbeitragData:
    """The changed share `side`'s club is told, of a fixture read through the name join, due as a request asked today would state it."""

    kostenanteil = kostenanteil_of(spiel=spiel, asked_on=today)
    ansetzung = spiel_mail_ansetzung_from_spiel(spiel)
    if ansetzung is None or kostenanteil.payment is None:
        raise ValueError("a share is told to a club asked about the fixture as it stands, which holds its slot, and of a booked referee's fee")

    return FLSpielKostenbeitragData(
        kind="spiel_kostenbeitrag",
        team=spiel[side]["name"],
        spiel_nr=spiel["spiel_nr"],
        ansetzung=ansetzung,
        kostenbeitrag_mietpreis=kostenanteil.mietpreis,
        kostenbeitrag_payment=kostenanteil.payment,
        kostenbeitrag_due_on=kostenanteil.due_on,
    )


REQUEST_DAYS_AHEAD: Final = SPIELBESTAETIGUNG_DEADLINE_DAYS + SPIEL_REQUEST_LEAD_TIME_DAYS


def last_request_day(*, today: str) -> str:
    """The latest fixture day a pass run today asks about: the request goes out once its deadline is the answer window away."""

    return days_after(day=today, days=REQUEST_DAYS_AHEAD)


def build_request_filter(*, saison_id: str, today: str, asked_ids: Sequence[Any]) -> dict[str, Any]:
    """The season's fixtures the mint may ask about, a narrowing `request_is_due` decides within."""

    return {
        "saison_id": saison_id,
        # A fixture among `asked_ids` is read however far out it moved, since a party asked already is asked about a move at once.
        "$or": [{"date": {"$gt": today, "$lte": last_request_day(today=today)}}, {"_id": {"$in": list(asked_ids)}, "date": {"$gt": today}}],
        "time": {"$ne": None},
        "spielort": {"$ne": None},
        "team1": {"$ne": None},
        "team2": {"$ne": None},
        "ergebnis": None,
        "sonderereignis": None,
    }


# A closing that settles the party's one answer about its Ansetzung rather than ending the question: a second answer
# needs a new Ansetzung, which only a move makes. It ends where an agreement ends, a move among them.
REASONS_ANSWERING_THE_ANSETZUNG: Final = frozenset({"discarded"})


def build_holding_filter() -> dict[str, Any]:
    """A row holding its party's question about its Ansetzung: unclosed, or closed as answered."""

    # Every other closing ends the question, so a fixture reinstated or moved back to its old slot is asked afresh.
    return {"$or": [build_closable_filter(), {"closed.reason": {"$in": sorted(REASONS_ANSWERING_THE_ANSETZUNG)}}]}


def build_held_filter(*, saison_id: str, spiel_ids: Sequence[Any]) -> dict[str, Any]:
    return {"saison_id": saison_id, "spiel_id": {"$in": list(spiel_ids)}, **build_holding_filter()}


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
    if not still_a_party(row=row, spiel=spiel):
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


def teams_asked_as_it_stands(
    *, rows: Iterable[Mapping[str, Any]], spiel: Mapping[str, Any], austritte: Mapping[Any, str], now: datetime
) -> set[Any]:
    """The clubs among `rows`, each holding its party's question, that are asked about `spiel` as it stands, whatever each answered."""

    # A row without `asked_at` counts: its club held no confirmed signatory seat then, and this mail may be the first to name the costs.
    return {
        row["party"]["team_id"]
        for row in rows
        if row["party"]["kind"] == "team" and reason_to_close(row=row, spiel=spiel, austritte=austritte, now=now) is None
    }


def _kicked_off(ansetzung: Mapping[str, Any], *, now: datetime) -> bool:
    return is_played(date=ansetzung["date"], time=ansetzung["time"], now=now)


# What `reason_to_close` and `notice_owed` read of a row: the projection every reader of the close's judgement takes.
CLOSE_FIELDS: Final = ["saison_id", "spiel_id", "party", "ansetzung", "asked_at", "closed"]


def request_is_due(*, spiel: Mapping[str, Any], austritte: Mapping[Any, str], now: datetime, asked_before: bool) -> bool:
    """Whether the mint asks about this fixture today: after today, fully set, undecided, in the window unless `asked_before`."""

    today = clock.german_day(now)
    # The floor is a date, as `has_taken_place` reads an unplayed fixture of the past as open, and the day after today, since a
    # request asks ahead of the day, its deadline lying before it.
    asked = (
        _names_a_request(spiel)
        and today < spiel["date"]
        and (asked_before or spiel["date"] <= last_request_day(today=today))
        and spiel.get("ergebnis") is None
        and spiel.get("sonderereignis") is None
    )

    # Never a row the close would shut, which would be minted, closed and minted again every pass; asked as a side's
    # row, a party of the fixture as it stands.
    minted = {"party": {"kind": "team", "team_id": team_id_of(spiel, "team1")}, "ansetzung": compose_ansetzung(spiel)}
    return asked and reason_to_close(row=minted, spiel=spiel, austritte=austritte, now=now) is None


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
    *,
    row_id: Any,
    saison_id: str,
    spiel: Mapping[str, Any],
    party: Mapping[str, Any],
    today: str,
    asked: bool,
) -> dict[str, Any]:
    """A row as the mint writes it, about the fixture's Ansetzung as it stands, stamped `asked` where its own transaction owes a mail."""

    return {
        "_id": row_id,
        "saison_id": saison_id,
        "spiel_id": spiel["_id"],
        "party": dict(party),
        "ansetzung": compose_ansetzung(spiel),
        "deadline": deadline_of(date=spiel["date"], today=today),
        "asked_at": today if asked else None,
        "reminded_at": None,
        "answer": None,
        "closed": None,
    }


def build_reminder_filter(*, saison_id: str, today: str) -> dict[str, Any]:
    """The season's open team rows whose one reminder is due today: never reminded, their request owed on an earlier day."""

    return {
        "saison_id": saison_id,
        **build_answerable_filter(),
        "party.kind": "team",
        "deadline": days_after(day=today, days=SPIEL_REMINDER_DAYS),
        "reminded_at": None,
        # Never a row this pass's mint asked, whose request is the club's message of the day.
        "asked_at": {"$nin": [None, today]},
    }


def compose_reminder_update(*, today: str) -> dict[str, Any]:
    return {"$set": {"reminded_at": today}}


def build_unasked_filter() -> dict[str, Any]:
    """An open row whose request was never owed: minted while its club held no confirmed signatory seat, asked once it does."""

    return {**build_answerable_filter(), "asked_at": None}


def compose_asked_update(*, today: str) -> dict[str, Any]:
    return {"$set": {"asked_at": today}}


def compose_closing_update(*, reason: FLSpielbestaetigungClosedReason, discarded: bool = False, matched: bool | None = None) -> dict[str, Any]:
    """`discarded` where the closed row is a held discard, which `was_discarded` reads on, and `matched` as `answers_at_its_end` judged it."""

    closed: dict[str, Any] = {"reason": reason}
    if discarded:
        closed["discarded"] = True
    # Stored on every row the pass's close ends, so a later correction of the fixture re-judges none of them.
    if matched is not None:
        closed["matched"] = matched

    return {"$set": {"closed": closed}}


REASONS_OWING_A_NOTICE: Final = frozenset({"ansetzung_changed", "schiedsrichter_switched", "cancelled"})

# A referee alone: the exit's own write tells each opponent and the departed club (`departed_notices_of`).
REASONS_OWING_A_SCHIEDSRICHTER: Final = frozenset({"austritt"})


def _notice_to_come(*, row: Mapping[str, Any], reason: Any, spiel: Mapping[str, Any], now: datetime) -> bool:
    """Whether a notice is about a slot still to come, by the kick-off that closes the row."""

    # A move's is about the slot left and the fixture's new one, either keeping it; judged by the day instead, a change
    # entered between a kick-off and the next pass would be told or not by when that pass ran.
    slots = [row["ansetzung"]]
    if reason == "ansetzung_changed" and spiel.get("date") is not None:
        slots.append(spiel)

    return any(_to_come(slot, now=now) for slot in slots)


def _to_come(slot: Mapping[str, Any], *, now: datetime) -> bool:
    """Whether a slot is still to come at `now`, by its kick-off: what an act tells a referee and an opponent about alike."""

    return not is_played(date=slot.get("date"), time=slot.get("time"), now=now)


def notice_owed(*, row: Mapping[str, Any], reason: FLSpielbestaetigungClosedReason, spiel: Mapping[str, Any], now: datetime) -> bool:
    """Whether closing this row for `reason` owes its party a notice: only once its request was owed, and about a slot to come."""

    owing = reason in REASONS_OWING_A_NOTICE or (reason in REASONS_OWING_A_SCHIEDSRICHTER and row["party"]["kind"] == "schiedsrichter")

    return row.get("asked_at") is not None and owing and _notice_to_come(row=row, reason=reason, spiel=spiel, now=now)


def closings_told_of_the_change(
    *,
    rows: Iterable[Mapping[str, Any]],
    stored: Mapping[str, Any],
    changed: Mapping[str, Any],
    stored_austritte: Mapping[Any, str],
    changed_austritte: Mapping[Any, str],
    now: datetime,
) -> list[tuple[Mapping[str, Any], FLSpielbestaetigungClosedReason]]:
    """Each of a fixture's `rows` holding its question that the close shuts owing a notice once `stored` is `changed`, with its reason."""

    told: list[tuple[Mapping[str, Any], FLSpielbestaetigungClosedReason]] = []
    for row in rows:
        reason = reason_to_close(row=row, spiel=changed, austritte=changed_austritte, now=now)
        # The close's own rules, so a write's notice and the pass's mail cannot disagree; a row the close ends as the
        # fixture stands is no mail of the change.
        if reason is None or reason == reason_to_close(row=row, spiel=stored, austritte=stored_austritte, now=now):
            continue
        if notice_owed(row=row, reason=reason, spiel=changed, now=now):
            told.append((row, reason))

    return told


def spiel_mail_appointment_of(*, spielbestaetigung_raw: Mapping[str, Any], names: tuple[str, str]) -> FLSpielMailAppointment:
    """The slot a row was about, as a notice about it states it."""

    ansetzung = spielbestaetigung_raw["ansetzung"]

    return FLSpielMailAppointment(team1=names[0], team2=names[1], date=ansetzung["date"], time=ansetzung["time"])


def spiel_mail_ansetzung_of(view: FLSpielbestaetigungViewAnsetzung) -> FLSpielMailAnsetzung:
    return FLSpielMailAnsetzung(
        team1=view.team1_name,
        team2=view.team2_name,
        date=view.date,
        time=view.time,
        spielort=None if view.spielort is None else view.spielort.name,
    )


def notice_data_of(*, reason: FLSpielbestaetigungClosedReason, party_kind: str, appointment: FLSpielMailAppointment) -> FLOutboxData:
    """The notice a closing for `reason`, or a discard, owes a party of `party_kind`."""

    # A move's notice is `moved_notice_of`'s, which names the slot moved to as well, and a call-off's is
    # `cancelled_notice_of`'s, which names the event.
    if reason == "schiedsrichter_switched" or (reason in REASONS_OWING_A_SCHIEDSRICHTER and party_kind == "schiedsrichter"):
        return FLSpielEinteilungLiftedData(kind="spiel_einteilung_lifted", appointment=appointment)
    if reason == "discarded":
        return FLSpielVorschlagDiscardedData(kind="spiel_vorschlag_discarded", appointment=appointment)

    raise ValueError(f"a closing for {reason} owes no notice")


def cancelled_notice_of(*, appointment: FLSpielMailAppointment, sonderereignis: FLSpielNoticeEvent) -> FLSpielNoticeData:
    """The notice a closing for `cancelled` owes a party: the slot it was asked about, and what befell it."""

    return FLSpielNoticeData(kind="spiel_cancelled", appointment=appointment, sonderereignis=sonderereignis)


def closing_notice_of(
    *, row: Mapping[str, Any], reason: FLSpielbestaetigungClosedReason, spiel: Mapping[str, Any], names: tuple[str, str]
) -> FLOutboxData:
    """The notice closing `row` for `reason` owes its party, of `spiel` as it stands named through the join, `names` the row's clubs."""

    appointment = spiel_mail_appointment_of(spielbestaetigung_raw=row, names=names)
    if reason == "ansetzung_changed":
        stays = still_a_party(row=row, spiel=spiel)
        return moved_notice_of(appointment=appointment, moved_to=spiel_mail_ansetzung_from_spiel(spiel) if stays else None, stays=stays)
    if reason == "cancelled":
        return cancelled_notice_of(appointment=appointment, sonderereignis=spiel["sonderereignis"])

    return notice_data_of(reason=reason, party_kind=row["party"]["kind"], appointment=appointment)


def _a_whole_slot(spiel: Mapping[str, Any]) -> bool:
    """Whether a fixture holds its day, its hour and both sides: a slot a notice can name."""

    return spiel.get("date") is not None and spiel.get("time") is not None and all(team_id_of(spiel, side) is not None for side in SIDES)


def _names_a_request(spiel: Mapping[str, Any]) -> bool:
    """Whether a fixture holds all a request states: a whole slot and its ground."""

    return _a_whole_slot(spiel) and spiel.get("spielort") is not None


def lifts_a_call_off(*, stored: Mapping[str, Any], changed: Mapping[str, Any], now: datetime) -> bool:
    """Whether a write leaving the fixture `stored` as `changed` lifts a call-off: the event gone, and a whole slot to come."""

    # A slot lacking its day, its hour or a side, or already kicked off, would tell nobody when to come.
    return (
        stored.get("sonderereignis") is not None
        and changed.get("sonderereignis") is None
        and _a_whole_slot(changed)
        and _to_come(changed, now=now)
    )


def rows_told_and_not_asked_since(
    rows: Iterable[Mapping[str, Any]], *, spiel: Mapping[str, Any], day: str | None, now: datetime
) -> list[Mapping[str, Any]]:
    """Of a fixture's `rows`, each party's latest closed with its notice, of a party `spiel` fields: by a call-off, or a move by `day`."""

    # A move's alone once the fixture's `day` as stored has come, since no pass asks about a fixture from its day on.
    told_by = {"cancelled"} if day is None or clock.german_day(now) < day else {"cancelled", "ansetzung_changed"}
    # Off the rows, since an address change deletes the close's sent mails, and by no kick-off, which would find a replay's
    # old slot past.
    latest: dict[tuple[str, Any], Mapping[str, Any]] = {}
    for row in sorted(rows, key=lambda row: row["_id"]):
        latest[party_key(row["party"])] = row
    fielded = {party_key(party) for party in parties_of(spiel)}

    return [
        row
        for key, row in latest.items()
        if key in fielded and (row.get("closed") or {}).get("reason") in told_by and row.get("asked_at") is not None
    ]


# Why a write tells a party told and not asked since: a call-off lifted, or a closing the close would tell of.
type ToldReason = Literal["reinstated"] | FLSpielbestaetigungClosedReason


@dataclass(frozen=True)
class Told:
    """A row a write tells its party about, and why."""

    row: Mapping[str, Any]
    reason: ToldReason


class SpielChange(NamedTuple):
    """One fixture a write changes, before and after it, each beside the clubs' exits it is judged by, and what keys the write's notices."""

    spiel_id: Any
    stored: Mapping[str, Any]
    changed: Mapping[str, Any]
    stored_austritte: Mapping[Any, str]
    changed_austritte: Mapping[Any, str]
    # The fixture's `version` the write was made on, or, for a write raising none, a part naming that write as surely.
    write: str


def changes_keyed_by_version(
    *, stored: Mapping[Any, Mapping[str, Any]], changed: Mapping[Any, Mapping[str, Any]], austritte: Mapping[Any, str]
) -> list[SpielChange]:
    """Each fixture of `stored` a write moving no club's exit rewrote, as `changed` holds it after, keyed by the `version` it was made on."""

    return [
        SpielChange(
            spiel_id=spiel_id,
            stored=spiel,
            changed=changed[spiel_id],
            stored_austritte=austritte,
            changed_austritte=austritte,
            write=str(spiel[VERSION_FIELD]),
        )
        for spiel_id, spiel in sorted(stored.items(), key=lambda item: str(item[0]))
    ]


def told_of_the_change(*, rows: Iterable[Mapping[str, Any]], change: SpielChange, now: datetime) -> list[Told]:
    """Each party a write making `change` tells, of the fixture's `rows`, as the row it tells about and why."""

    stored, changed, day = change.stored, change.changed, change.stored.get("date")
    if lifts_a_call_off(stored=stored, changed=changed, now=now):
        # No mail goes for any other event from the fixture's day on, so a party a move alone told never heard it was off.
        called_off_on = day if stored["sonderereignis"] in SONDEREREIGNIS_WITHOUT_AN_ERGEBNIS else None
        told = rows_told_and_not_asked_since(rows, spiel=changed, day=called_off_on, now=now)
        return [Told(row=row, reason="reinstated") for row in told]
    # No close tells a party holding no open row of a later change, so each is judged as a row asking about the slot the
    # fixture stood at, unless nobody was told that slot or the write leaving it decided, called off or a club out ended it.
    austritt_days = [change.stored_austritte[team_id] for side in SIDES if (team_id := team_id_of(stored, side)) in change.stored_austritte]
    if not _a_whole_slot(stored) or decision_of(spiel=stored, austritte=austritt_days, tag=stored.get("date")) is not None:
        return []

    asking = [{**row, "ansetzung": compose_ansetzung(stored)} for row in rows_told_and_not_asked_since(rows, spiel=stored, day=day, now=now)]
    closings = closings_told_of_the_change(
        rows=asking,
        stored=stored,
        changed=changed,
        stored_austritte=change.stored_austritte,
        changed_austritte=change.changed_austritte,
        now=now,
    )

    return [Told(row=row, reason=reason) for row, reason in closings]


@dataclass(frozen=True)
class ToldNotice:
    """One mailbox a write tells of a fixture, the row it tells about and why, and the fixture as the write leaves it."""

    mailbox: RowMailbox
    told: Told
    spiel: Mapping[str, Any]

    @property
    def party(self) -> Mapping[str, Any]:
        return self.told.row["party"]


def told_notices_of(
    *, change: SpielChange, told: Iterable[Told], kontakte: Mapping[Any, Any], schiedsrichter_addresses: Mapping[Any, str]
) -> list[ToldNotice]:
    """A notice per mailbox of each row in `told`, at its address as it stands, keyed by the row, its reason, the write and the seat."""

    notices: list[ToldNotice] = []
    for each in told:
        row, party = each.row, each.row["party"]
        # The write's own part, which no other write's is: a replay of the write owes nothing again, and every later write
        # tells afresh. Mailboxes rather than mails, as the write names the clubs off their season rows read after.
        keyed = f"{each.reason}/{change.write}"
        if party["kind"] == "team":
            mailboxes = team_mailboxes(spielbestaetigung_raw=row, kontakte=kontakte.get(party["team_id"]), occasion=keyed)
            notices += [ToldNotice(mailbox=mailbox, told=each, spiel=change.changed) for mailbox in mailboxes]
        elif (address := schiedsrichter_addresses.get(party["schiedsrichter_id"])) is not None:
            reference = reference_of(spielbestaetigung_id=row["_id"], seat=None)
            mailbox = RowMailbox(key=f"spielbestaetigung/{row['_id']}/{keyed}", to=address, reference=reference)
            notices.append(ToldNotice(mailbox=mailbox, told=each, spiel=change.changed))

    return notices


def told_notice_data_of(*, told: Told, spiel: Mapping[str, Any], names: tuple[str, str]) -> FLOutboxData:
    """The notice a write owes for `told`, of the fixture as it leaves it, named through the join, `names` the clubs of the row told of."""

    if told.reason != "reinstated":
        return closing_notice_of(row=told.row, reason=told.reason, spiel=spiel, names=names)

    ansetzung = spiel_mail_ansetzung_from_spiel(spiel)
    if ansetzung is None:
        raise ValueError("a lifted call-off's fixture holds its day, its hour and both sides")

    appointment = FLSpielMailAppointment(team1=ansetzung.team1, team2=ansetzung.team2, date=ansetzung.date, time=ansetzung.time)
    return FLSpielReinstatedData(kind="spiel_reinstated", appointment=appointment)


def moved_notice_of(*, appointment: FLSpielMailAppointment, moved_to: FLSpielMailAnsetzung | None, stays: bool) -> FLSpielMovedData:
    """The „Spiel verlegt“ notice a party is owed where no request about the fixture's new slot tells of the move, promising no later mail."""

    # A party still the fixture's is asked about a new slot at once where one can be asked, and one told here is asked only once one can be.
    return FLSpielMovedData(kind="spiel_moved", appointment=appointment, moved_to=moved_to, stays=stays)


def spiel_mail_ansetzung_from_spiel(spiel: Mapping[str, Any]) -> FLSpielMailAnsetzung | None:
    """The Ansetzung a fixture holds now, its ground among the rest, as a move's notice names it; `None` lacking a day, hour or side."""

    if spiel.get("date") is None or spiel.get("time") is None or spiel.get("team1") is None or spiel.get("team2") is None:
        return None

    return spiel_mail_ansetzung_of(view_ansetzung_of(spiel))


def still_a_party(*, row: Mapping[str, Any], spiel: Mapping[str, Any]) -> bool:
    return party_key(row["party"]) in {party_key(party) for party in parties_of(spiel)}


def asked_with_its_move(*, row: Mapping[str, Any], spiel: Mapping[str, Any], austritte: Mapping[Any, str], now: datetime) -> bool:
    """Whether this row about a slot its fixture left is the mint's to close: its party still the fixture's, the new slot asked today."""

    # The mint closes it in the transaction asking about the new slot, so one mail tells of the move;
    # the close step leaves it, and tells of any other move at once.
    return (
        reason_to_close(row=row, spiel=spiel, austritte=austritte, now=now) == "ansetzung_changed"
        and still_a_party(row=row, spiel=spiel)
        and request_is_due(spiel=spiel, austritte=austritte, now=now, asked_before=True)
    )


def reference_of(*, spielbestaetigung_id: Any, seat: FLKontaktSeat | None) -> FLOutboxReference:
    return FLOutboxReference(collection=Collection.SPIELBESTAETIGUNGEN, id=spielbestaetigung_id, seat=seat)


@dataclass(frozen=True)
class RowMailbox:
    """One mailbox a row's mail goes to: its key, address, row and seat, and the club where a club's seat holds it."""

    key: str
    to: str
    reference: FLOutboxReference
    team: FLOutboxTeam | None = None

    def owed(self, data: FLOutboxData) -> OwedMail:
        return OwedMail(key=self.key, to=self.to, data=data, reference=self.reference, team=self.team)


def team_mailboxes(*, spielbestaetigung_raw: Mapping[str, Any], kontakte: Any, occasion: str) -> list[RowMailbox]:
    """A team row's mailboxes, one per confirmed seat of its club as they stand now, keyed by the row, the occasion and the seat."""

    row_id = spielbestaetigung_raw["_id"]

    # An address nobody proved is mailed nothing, as no invitation goes to one.
    return [
        RowMailbox(
            key=f"spielbestaetigung/{row_id}/{occasion}/{recipient.seat}",
            to=recipient.email,
            reference=reference_of(spielbestaetigung_id=row_id, seat=recipient.seat),
            team=FLOutboxTeam(saison_id=spielbestaetigung_raw["saison_id"], team_id=spielbestaetigung_raw["party"]["team_id"]),
        )
        for recipient in confirmed_recipients(kontakte=kontakte)
    ]


def team_mails(*, spielbestaetigung_raw: Mapping[str, Any], kontakte: Any, data: FLOutboxData, occasion: str) -> list[OwedMail]:
    """A team row's mail to each of its `team_mailboxes`."""

    return [mailbox.owed(data) for mailbox in team_mailboxes(spielbestaetigung_raw=spielbestaetigung_raw, kontakte=kontakte, occasion=occasion)]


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
    if opponent is None or team1 is None or team2 is None or not _to_come(spiel, now=now):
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
