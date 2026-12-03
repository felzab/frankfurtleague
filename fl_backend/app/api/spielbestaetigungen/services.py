from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from http import HTTPStatus
from typing import Any, Final, NamedTuple

from app.api.invitations.services import confirmed_recipients
from app.api.outbox.schemas import (
    FLAustrittNoticeData,
    FLOutboxData,
    FLOutboxReference,
    FLOutboxTeam,
    FLSpielEinteilungLiftedData,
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
from app.core.exceptions import APIError, FieldCheck, FieldFault, Subject, faults_of
from app.shared.schemas.bounds import (
    SPIEL_CONFIRMATION_DEADLINE_DAYS,
    SPIEL_REMINDER_DAYS,
    SPIEL_REQUEST_LEAD_TIME_DAYS,
)
from app.shared.schemas.literals import SIDES, FLKontaktSeat, FLSpielSide

# Each stored `ansetzung` key and its fixture path: the one list the snapshot, the pass's comparison, the unique index
# and the public verdict's `$lookup` read, a key one lacks giving two answers to which Ansetzung a row is about. The
# ground on purpose: a confirmation binds it too.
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
    """A row the sweep's close reaches: not yet closed, answered or not.

    Never `build_answerable_filter`: an agreement a move overtook would keep no stamp saying why it
    stopped applying.
    """

    return {"closed": None}


# --- A party's answer and what its pages show of a row.


# A row closed, or due to close, for one of these is about an Ansetzung the fixture has left, which the
# page tells apart from a deadline that ran out.
REASONS_INVALID: Final = frozenset({"ansetzung_changed", "schiedsrichter_switched"})


def decision_of(*, spiel: Mapping[str, Any], austritte: Iterable[str], tag: Any) -> FLSpielbestaetigungClosedReason | None:
    """Why a fixture takes no confirmation whatever its Ansetzung: decided, called off, or a club out by `tag`.

    One rule for the answer's refusal and the pass's close, so no answer is taken on what the next pass shuts.
    """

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


def exit_ends_the_booking(spiel: Mapping[str, Any]) -> bool:
    """Whether a club out by the fixture's day ends its referee's booking, for a fixture read through the name join.

    The exit judged on its own, never through `joined_decision_of`, which answers a result or an event first: the
    walkover a fixture against a departed club is reported with would hand back a booking the pass told the referee
    is off. Only a record of the match played keeps it, a result or a count no no-show awarded, or an abandonment: an
    exit dated back over a match already played, whose referee officiated and was told nothing, its kick-off gone by.
    """

    tag = spiel.get("date")
    exited = tag is not None and any(day <= tag for day in _joined_austritte(spiel))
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
    """Why the pass's next close would shut this row, read off its own judge: a page never shows or refuses otherwise than it records."""

    return reason_to_close(row=spielbestaetigung_raw, spiel=ansetzung_state.spiel, austritte=austritte_of(ansetzung_state.junctions), now=now)


def austritte_of(rows: Iterable[Mapping[str, Any]]) -> dict[Any, str]:
    return {row.get("team_id"): str(date) for row in rows if (date := (row.get("austritt") or {}).get("date")) is not None}


def _past_deadline(*, spielbestaetigung_raw: Mapping[str, Any], now: datetime) -> bool:
    # Never a referee's row: the Einteilung names no deadline, so a referee answers until the kick-off, which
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
    """The day a party's answer is due by: a club's deadline, and a referee's slot, the Einteilung naming no deadline."""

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
    """When the row stopped taking an answer, `now` at the latest: the first of its kick-off, an exit and a decision.

    Read off the facts rather than off the reason a close stored, so the order the pass and the administrator acted in
    dates nothing differently. `austritte` maps clubs to exit days.
    """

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
    """The day an unanswered row's answer lapsed, its `due_by_of`, or `None`; `reason` is `reason_of`'s.

    A row lapsed where its answer was due before it ended (`_ended_at`), whichever of its kick-off, a decision and an
    exit ended it: an exit or a decision before the due day leaves nothing lapsed, and one after it ends a lapse.
    """

    if spielbestaetigung_raw.get("answer") is not None:
        return None

    if reason is not None and reason not in REASONS_A_LAPSE_PRECEDES:
        return None

    ended = _ended_at(spielbestaetigung_raw=spielbestaetigung_raw, spiel=spiel, austritte=austritte, now=now)

    return due_by_of(spielbestaetigung_raw) if _due_before(spielbestaetigung_raw, moment=ended) else None


# The ends the match itself brings about: a kick-off time corrected once it was played, as a result is entered, moves
# no answer given to it.
REASONS_JUDGED_AT_THE_KICK_OFF: Final = frozenset({"spiel_past", "spiel_decided"})


def answers_at_its_end(
    *, spielbestaetigung_raw: Mapping[str, Any], spiel: Mapping[str, Any], reason: FLSpielbestaetigungClosedReason | None
) -> bool:
    """Whether a row ending for `reason` answers `spiel`: what the pass's close stores as `closed.matched`.

    A row the match ended is judged with the fixture's time read as its own, a discard as an agreement.
    """

    if reason in REASONS_JUDGED_AT_THE_KICK_OFF:
        spiel = {**spiel, "time": spielbestaetigung_raw["ansetzung"]["time"]}

    return ansetzung_values_of(spielbestaetigung_raw["ansetzung"]) == ansetzung_values_of(compose_ansetzung(spiel))


def _answers_the_fixture(
    spielbestaetigung_raw: Mapping[str, Any], *, ansetzung_state: AnsetzungState, reason: FLSpielbestaetigungClosedReason | None
) -> bool:
    """By the judgement the pass's close stored, so nothing the fixture does after a row ended re-judges it.

    A row no such close wrote, open, held or closed without the key, is judged by that close's rule against the fixture as it stands.
    """

    closed = spielbestaetigung_raw.get("closed")
    matched = closed.get("matched") if closed is not None else None
    if matched is not None:
        return matched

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
        return "agreed" if _answers_the_fixture(spielbestaetigung_raw, ansetzung_state=ansetzung_state, reason=reason) else "invalid"

    if answer is not None and answer["kind"] == "declined":
        return "declined"

    # An agreement binds the Ansetzung it answered, as the fixture's confirmation reads it: a row closed before the
    # fixture moved agrees to a day nobody asked about, until the pass asks about the new one.
    if answer is not None:
        return "agreed" if _answers_the_fixture(spielbestaetigung_raw, ansetzung_state=ansetzung_state, reason=reason) else "invalid"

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
    """What a team's own pages show of its unclosed row about the fixture as it stands: `state_of`'s state, or `None`.

    `None` where the row asks the team nothing: about an Ansetzung left, or a fixture called off, decided or fielding a
    club out by its day.
    """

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
    """`unanswerable_refusal` unless the row is neither answered nor closed, nor due to be shut by the pass's next close, nor past its deadline.

    One code whatever ended the question: the row as it stands, which the page shows once reloaded, says which.
    """

    if (
        spielbestaetigung_raw.get("answer") is None
        and spielbestaetigung_raw.get("closed") is None
        and _reason_now(spielbestaetigung_raw=spielbestaetigung_raw, ansetzung_state=ansetzung_state, now=now) is None
        and not _past_deadline(spielbestaetigung_raw=spielbestaetigung_raw, now=now)
    ):
        return None

    return unanswerable_refusal()


def find_vorschlag_past_refusal(*, vorschlag: FLSpielbestaetigungAppointment, today: str) -> FieldFault | None:
    """`ansetzung_vorschlag_past`: the proposed day has gone by; `earliest` is today, the first day a proposal may name."""

    if vorschlag.date >= today:
        return None

    return FieldFault(
        path=("vorschlag", "date"), code=Code.ANSETZUNG_VORSCHLAG_PAST, status=HTTPStatus.UNPROCESSABLE_CONTENT, bounds={"earliest": today}
    )


def find_vorschlag_unchanged_refusal(*, vorschlag: FLSpielbestaetigungAppointment, spiel: FLSpiel) -> tuple[FieldFault, ...]:
    """`ansetzung_vorschlag_unchanged`: a proposal names the day and hour the fixture already holds.

    Adopted, it would save the slot unchanged, leaving the row about it open and the proposal pressable for ever.
    """

    if (vorschlag.date, vorschlag.time) != (spiel.date, spiel.time):
        return ()

    return tuple(
        FieldFault(path=("vorschlag", box), code=Code.ANSETZUNG_VORSCHLAG_UNCHANGED, status=HTTPStatus.UNPROCESSABLE_CONTENT)
        for box in ("date", "time")
    )


def as_judged_on_the_stored_proposal(refusal: APIError | FieldCheck) -> APIError | None:
    """`refusal` as the adoption and a club's proposal answer it, a gate keeping its first fault's code, path and bounds as its subject.

    The catalogue words it by them, the path picking the sentence as the save's own page would, or a box where the screen
    shows one by that path's name, as a club's day box is `date`; a screen shows one sentence, the first. A 409 where the
    judge answered 422: the adoption carries no body, and what was refused is the stored proposal or the stored fixture,
    which moved since the page offering the press was read.
    """

    if refusal is None:
        return None

    faults = refusal.faults if isinstance(refusal, APIError) else faults_of((refusal,))
    if faults:
        first = faults[0]
        subject = Subject(path=first.path, location="body", bounds=first.bounds)
        return APIError(_on_the_stored_proposal(first.status), first.code, subject=subject)

    if not isinstance(refusal, APIError):
        return None

    return APIError(_on_the_stored_proposal(HTTPStatus(refusal.status_code)), refusal.error_code, subject=refusal.subject)


def _on_the_stored_proposal(status: HTTPStatus) -> HTTPStatus:
    return HTTPStatus.CONFLICT if status == HTTPStatus.UNPROCESSABLE_CONTENT else status


def proposal_payload(stored: FLSpiel, vorschlag: FLSpielbestaetigungAppointment) -> FLPatchSpielDataPayload:
    """The stored fixture as the administrator's wholesale save would carry it on the proposed date and hour, everything else kept.

    So a proposal meets the very judges that save meets, references and event as they stand, and its adoption saves the
    fixture with nothing but the slot moved: the save writes every field of it, the note included.
    """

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
        note=stored.note,
        version=stored.version,
    )


def side_of(spielbestaetigung_raw: Mapping[str, Any]) -> FLSpielSide:
    """Off the stored snapshot, so a side the fixture has since lost still names the reader's club."""

    team_id = (spielbestaetigung_raw.get("party") or {}).get("team_id")

    return "team1" if team_id == spielbestaetigung_raw["ansetzung"]["team1_id"] else "team2"


def view_ansetzung_of(spiel: Mapping[str, Any]) -> FLSpielbestaetigungViewAnsetzung:
    """The fixture's Ansetzung as it stands, as a page or a mail states it.

    Its names are the join's: the stored fixture holds none.
    """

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
    """The clubs a notice about the slot a row asked about names: each club the row asked about by its season row.

    `ansetzung_state.junctions` holds the season rows of the row's own clubs. A club taken off the fixture since is still
    the one asked about; only a replaced club, whose season row passed to the incoming one, is named by the fixture's side.
    """

    snapshot = spielbestaetigung_raw["ansetzung"]
    names = {row.get("team_id"): row.get("name") for row in ansetzung_state.junctions}

    def side_name(slot: str, snapshot_key: str) -> str:
        own = names.get(snapshot[snapshot_key])
        if own is not None:
            return str(own)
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


# --- The administrator's settle and discard. Each check judges the row read in-session and its write's filter
# says the same again; a party's answer committing between the two conflicts with the write, whose retry refuses.


def not_actionable_refusal() -> APIError:
    return APIError(HTTPStatus.CONFLICT, Code.ANSETZUNG_NOT_ACTIONABLE)


def find_enter_refusal(*, spielbestaetigung_raw: Mapping[str, Any], ansetzung_state: AnsetzungState, now: datetime) -> APIError | None:
    """The administrator answers only a row neither answered nor closed, nor due to be shut by the pass's next close.

    A deadline gone by refuses nothing: the triage queue lists such a row for the administrator to settle.
    """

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
    """An open team decline carrying a proposal: the one row a discard closes, and the triage's `vorschlag_open`.

    Any other row closed `discarded` would silence its party for the Ansetzung.
    """

    return {"party.kind": "team", "answer.kind": "declined", "answer.vorschlag": {"$ne": None}, **build_closable_filter()}


def build_triage_rows_filter(*, saison_id: str, today: str) -> dict[str, Any]:
    """This season's rows putting their fixture in the administrator's queue, a club's or its referee's.

    A club's standing proposal, or any party's deadline passed unanswered, or due today and asked today or never:
    `asked_at` stands in for the mint day no row stores.
    """

    open = build_answerable_filter()

    return {
        "saison_id": saison_id,
        "$or": [
            build_discardable_filter(),
            {**open, "deadline": {"$lt": today}},
            {**open, "deadline": today, "asked_at": {"$in": [None, today]}},
        ],
    }


def holds_an_open_proposal(*, spielbestaetigung_raw: Mapping[str, Any], ansetzung_state: AnsetzungState, now: datetime) -> bool:
    """`build_discardable_filter` asked of the row read, on a row the pass's next close leaves open: what a discard and an adoption act on.

    The close's own judgement, so neither acts on a row a save has overtaken before the hourly pass shuts it: about an
    Ansetzung the fixture left, or on a fixture decided, called off, kicked off or fielding a club gone by its day.
    """

    party, answer = spielbestaetigung_raw.get("party") or {}, spielbestaetigung_raw.get("answer") or {}

    return (
        party.get("kind") == "team"
        and answer.get("kind") == "declined"
        and answer.get("vorschlag") is not None
        and spielbestaetigung_raw.get("closed") is None
        and _reason_now(spielbestaetigung_raw=spielbestaetigung_raw, ansetzung_state=ansetzung_state, now=now) is None
    )


def find_proposal_refusal(*, spielbestaetigung_raw: Mapping[str, Any], ansetzung_state: AnsetzungState, now: datetime) -> APIError | None:
    if holds_an_open_proposal(spielbestaetigung_raw=spielbestaetigung_raw, ansetzung_state=ansetzung_state, now=now):
        return None

    return not_actionable_refusal()


# --- A party's own answer, a referee's or a club's seat holder's, signed in rather than by a link.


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


# --- The pass: what its mint and its reminder write.


def deadline_of(*, date: str, today: str) -> str:
    """The deadline a row minted today is given: a fixture already inside the notice period is due today."""

    return max(today, days_after(day=date, days=-SPIEL_CONFIRMATION_DEADLINE_DAYS))


def last_request_day(*, today: str) -> str:
    """The latest fixture day a pass run today asks about: the request goes out once its deadline is the answer window away."""

    return days_after(day=today, days=SPIEL_CONFIRMATION_DEADLINE_DAYS + SPIEL_REQUEST_LEAD_TIME_DAYS)


def build_request_filter(*, saison_id: str, today: str, asked_ids: Sequence[Any]) -> dict[str, Any]:
    """The season's fixtures the mint may ask about; `request_is_due` decides, this narrows the read.

    Inside the answer window, or still to come and among `asked_ids`, the fixtures a row holds its party's question for:
    a party asked already is asked about a move at once, however far out it went.
    """

    return {
        "saison_id": saison_id,
        "$or": [{"date": {"$gt": today, "$lte": last_request_day(today=today)}}, {"_id": {"$in": list(asked_ids)}, "date": {"$gt": today}}],
        "time": {"$ne": None},
        "spielort": {"$ne": None},
        "team1": {"$ne": None},
        "team2": {"$ne": None},
        "ergebnis": None,
        "sonderereignis": None,
    }


# A closing that settles the party's one answer about its Ansetzung rather than ending the question: a second answer
# needs a new Ansetzung, which only a move makes. It ends where an agreement ends, a move among them (`reason_to_close`).
REASONS_ANSWERING_THE_ANSETZUNG: Final = frozenset({"discarded"})


def build_holding_filter() -> dict[str, Any]:
    """A row holding its party's question about its Ansetzung: unclosed, or closed as answered.

    Every other closing ends the question, so a fixture reinstated or moved back to its old slot is asked afresh.
    """

    return {"$or": [build_closable_filter(), {"closed.reason": {"$in": sorted(REASONS_ANSWERING_THE_ANSETZUNG)}}]}


def build_held_filter(*, saison_id: str, spiel_ids: Sequence[Any]) -> dict[str, Any]:
    return {"saison_id": saison_id, "spiel_id": {"$in": list(spiel_ids)}, **build_holding_filter()}


def _referee_id(spiel: Mapping[str, Any]) -> Any:
    block = spiel.get("schiedsrichter")

    return block.get("schiedsrichter_id") if isinstance(block, Mapping) else None


def reason_to_close(
    *, row: Mapping[str, Any], spiel: Mapping[str, Any], austritte: Mapping[Any, str], now: datetime
) -> FLSpielbestaetigungClosedReason | None:
    """Why this row holding its party's question stops applying to its fixture as it stands, or `None`; `austritte` maps clubs to exit days.

    A discard ends for what an agreement ends for. The mint asks it of every row it would write, so the close shuts
    nothing the mint asked.
    """

    ansetzung = row["ansetzung"]
    team_ids = (ansetzung["team1_id"], ansetzung["team2_id"])
    # First: a party taken off the fixture is told so, never that the match it no longer plays or officiates was called
    # off, decided or moved. A club taken off is the move's to tell, which words it as taken off.
    if not still_a_party(row=row, spiel=spiel):
        return "schiedsrichter_switched" if row["party"]["kind"] == "schiedsrichter" else "ansetzung_changed"

    # Ahead of a move, neither leaving a new Ansetzung to announce; on the fixture's day as it stands, or the row's where
    # the fixture lost its date.
    tag = spiel.get("date") or ansetzung["date"]
    exits = [austritte[team_id] for team_id in team_ids if team_id in austritte]
    # Ahead of the decision a no-show records: entered before the day, nobody is due at the ground, so its
    # parties are told and shown a call-off. An exit by the day first: its own write told each opponent, which one
    # act tells once, and the referee is told the booking is off.
    if clock.german_day(now) < tag and spiel.get("sonderereignis") in SONDEREREIGNIS_CALLING_OFF_BEFORE_ITS_DAY:
        return "austritt" if any(day <= tag for day in exits) else "cancelled"

    decided = decision_of(spiel=spiel, austritte=exits, tag=tag)
    if decided is not None:
        return decided

    if ansetzung_values_of(compose_ansetzung(spiel)) != ansetzung_values_of(ansetzung):
        return "ansetzung_changed"

    # Last, so a move to or from a slot gone by is still announced. From the kick-off nobody answers: the match has
    # started, by the rule the report and the referee's list read, and a row kept open past it would ask about a past
    # slot for good, heading the close's oldest-first page.
    if _kicked_off(ansetzung, now=now):
        return "spiel_past"

    return None


def _kicked_off(ansetzung: Mapping[str, Any], *, now: datetime) -> bool:
    return is_played(date=ansetzung["date"], time=ansetzung["time"], now=now)


# What `reason_to_close` and `notice_owed` read of a row: the projection every reader of the close's judgement takes.
CLOSE_FIELDS: Final = ["saison_id", "spiel_id", "party", "ansetzung", "asked_at", "closed"]


def request_is_due(*, spiel: Mapping[str, Any], austritte: Mapping[Any, str], now: datetime, asked_before: bool) -> bool:
    """Whether the mint asks about this fixture today: after today, fully set, undecided, in the window unless `asked_before`.

    A party asked about a slot the fixture left is asked about the new one at once, however far out: its open row is
    what tells it of every later change. The floor is a date because
    `has_taken_place` reads a record, so an unplayed fixture of the past reads as open; the day after today rather than
    the kick-off because a request asks ahead of the day, its deadline (`deadline_of`) lying before it.
    """

    today = clock.german_day(now)
    date = spiel.get("date")
    asked = (
        date is not None
        and today < date
        and (asked_before or date <= last_request_day(today=today))
        and spiel.get("time") is not None
        and spiel.get("spielort") is not None
        and team_id_of(spiel, "team1") is not None
        and team_id_of(spiel, "team2") is not None
        and spiel.get("ergebnis") is None
        and spiel.get("sonderereignis") is None
    )

    # Never a row the close would shut: a club gone by the fixture's day, or a lone goal count or
    # shoot-out, would otherwise be minted, closed and minted again, a fresh request every pass. Asked as a side's row,
    # which is a party of the fixture as it stands.
    minted = {"party": {"kind": "team", "team_id": team_id_of(spiel, "team1")}, "ansetzung": compose_ansetzung(spiel)}
    return asked and reason_to_close(row=minted, spiel=spiel, austritte=austritte, now=now) is None


def parties_of(spiel: Mapping[str, Any]) -> list[dict[str, Any]]:
    parties: list[dict[str, Any]] = [{"kind": "team", "team_id": team_id_of(spiel, side)} for side in SIDES]
    schiedsrichter_id = _referee_id(spiel)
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
    """A row as the mint writes it, about the fixture's Ansetzung as it stands.

    Stamped `asked` where the mint owes the row's party a mail in its own transaction: the stamp records the mail owed.
    """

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
    """The season's open team rows whose one reminder is due today: never reminded, their request owed on an earlier day.

    So never a row this pass's mint asked, whose request is the club's message of the day.
    """

    return {
        "saison_id": saison_id,
        **build_answerable_filter(),
        "party.kind": "team",
        "deadline": days_after(day=today, days=SPIEL_REMINDER_DAYS),
        "reminded_at": None,
        "asked_at": {"$nin": [None, today]},
    }


def compose_reminder_update(*, today: str) -> dict[str, Any]:
    return {"$set": {"reminded_at": today}}


def build_unasked_filter() -> dict[str, Any]:
    """An open row whose request was never owed: minted while its club held no confirmed seat, asked once it does."""

    return {**build_answerable_filter(), "asked_at": None}


def compose_asked_update(*, today: str) -> dict[str, Any]:
    return {"$set": {"asked_at": today}}


def compose_closing_update(*, reason: FLSpielbestaetigungClosedReason, discarded: bool = False, matched: bool | None = None) -> dict[str, Any]:
    """`discarded` where the row closed is a held discard, whose meaning `was_discarded` reads on after its end.

    `matched` is `answers_at_its_end`'s judgement, which the pass's close stores on every row it ends, so a later
    correction of the fixture re-judges none of them. A discard, which leaves its row held, and a close whose row reads
    as its reason whatever it answered store none.
    """

    closed: dict[str, Any] = {"reason": reason}
    if discarded:
        closed["discarded"] = True
    if matched is not None:
        closed["matched"] = matched

    return {"$set": {"closed": closed}}


# --- The notices a closing owes, owed through the Postausgang in the closing's own transaction.


REASONS_OWING_A_NOTICE: Final = frozenset({"ansetzung_changed", "schiedsrichter_switched", "cancelled"})

# A referee alone: the exit's own write tells each opponent (`austritt_notices_of`), and the departed club owes itself nothing.
REASONS_OWING_A_REFEREE: Final = frozenset({"austritt"})


def _notice_to_come(*, row: Mapping[str, Any], reason: Any, spiel: Mapping[str, Any], now: datetime) -> bool:
    """Whether a notice is about a slot still to come, by the kick-off that closes the row.

    A move's is about the slot left, now void, and the fixture's slot, which a fresh request asks: either keeps it. By
    the day instead, a change entered between a kick-off and the next pass would be told or not by when that pass ran.
    """

    slots = [row["ansetzung"]]
    if reason == "ansetzung_changed" and spiel.get("date") is not None:
        slots.append(spiel)

    return any(_to_come(slot, now=now) for slot in slots)


def _to_come(slot: Mapping[str, Any], *, now: datetime) -> bool:
    """Whether a slot is still to come at `now`, by its kick-off: what an act tells a referee and an opponent about alike."""

    return not is_played(date=slot.get("date"), time=slot.get("time"), now=now)


def notice_owed(*, row: Mapping[str, Any], reason: FLSpielbestaetigungClosedReason, spiel: Mapping[str, Any], now: datetime) -> bool:
    """Whether closing this row for `reason` owes its party a notice.

    Only once its request was owed, and about a slot to come.
    """

    owing = reason in REASONS_OWING_A_NOTICE or (reason in REASONS_OWING_A_REFEREE and row["party"]["kind"] == "schiedsrichter")

    return row.get("asked_at") is not None and owing and _notice_to_come(row=row, reason=reason, spiel=spiel, now=now)


def parties_told_of_the_change(
    *,
    rows: Iterable[Mapping[str, Any]],
    stored: Mapping[str, Any],
    changed: Mapping[str, Any],
    stored_austritte: Mapping[Any, str],
    changed_austritte: Mapping[Any, str],
    now: datetime,
) -> list[Mapping[str, Any]]:
    """The party of each of a fixture's `rows` holding its question that the pass closes owing a notice once `stored` is `changed`.

    The clubs' exits as they stand and as the act leaves them, the same mapping twice where the act records none.
    Judged by the close's own rules (`reason_to_close`, `notice_owed`), so the page naming whom an act mails and the
    pass mailing them cannot disagree; a row the close ends as the fixture stands is no mail of the change. Whether a
    club is reached is its seats', which `parties_mailed` judges.
    """

    told: list[Mapping[str, Any]] = []
    for row in rows:
        reason = reason_to_close(row=row, spiel=changed, austritte=changed_austritte, now=now)
        if reason is None or reason == reason_to_close(row=row, spiel=stored, austritte=stored_austritte, now=now):
            continue
        if notice_owed(row=row, reason=reason, spiel=changed, now=now):
            told.append(row["party"])

    return told


def parties_mailed(parties: Iterable[Mapping[str, Any]], *, kontakte: Mapping[Any, Any]) -> list[Mapping[str, Any]]:
    """Those of `parties` a notice reaches, as `team_mails` sends it; `kontakte` maps each club to its seats as they stand.

    A referee always, every record holding an address; a club only through a confirmed seat, so a page naming whom an
    act mails names no club the pass mails nothing. Still a forecast: the pass reads the seats as they stand when it runs.
    """

    return [party for party in parties if party["kind"] != "team" or confirmed_recipients(kontakte=kontakte.get(party["team_id"]))]


def spiel_mail_appointment_of(*, spielbestaetigung_raw: Mapping[str, Any], names: tuple[str, str]) -> FLSpielMailAppointment:
    """The slot a row was about, as a notice about it states it, the clubs named as `junction_names_of` names them."""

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
    if reason == "schiedsrichter_switched" or (reason in REASONS_OWING_A_REFEREE and party_kind == "schiedsrichter"):
        return FLSpielEinteilungLiftedData(kind="spiel_einteilung_lifted", appointment=appointment)
    if reason == "discarded":
        return FLSpielVorschlagDiscardedData(kind="spiel_vorschlag_discarded", appointment=appointment)

    raise ValueError(f"a closing for {reason} owes no notice")


def cancelled_notice_of(*, appointment: FLSpielMailAppointment, sonderereignis: FLSpielNoticeEvent) -> FLSpielNoticeData:
    """The notice a closing for `cancelled` owes a party: the slot it was asked about, and what befell it."""

    return FLSpielNoticeData(kind="spiel_cancelled", appointment=appointment, sonderereignis=sonderereignis)


# --- The notice a save lifting a call-off owes, in the save's own transaction: the call-off's rows are closed, so no
# pass is left to tell it.

# The states of a call-off's mail that told its recipient or still will: handed out, or owed. `held` is a hand-out the
# deployment filed rather than sent, as a stack that mails nobody files every mail.
CALL_OFF_TOLD_STATES: Final = ("open", "sent", "held")


def build_call_off_told_filter(row_ids: Sequence[Any]) -> dict[str, Any]:
    """The call-off notices about these rows that told their recipient or still will: whom a lift tells, and nobody else."""

    return {
        "kind": "spiel_cancelled",
        "reference.collection": str(Collection.SPIELBESTAETIGUNGEN),
        "reference.id": {"$in": list(row_ids)},
        "state": {"$in": list(CALL_OFF_TOLD_STATES)},
    }


def lifts_a_call_off(*, stored: Mapping[str, Any], changed: Mapping[str, Any], now: datetime) -> bool:
    """Whether a save leaving the fixture `stored` as `changed` lifts a call-off: the event gone, and a whole slot to come.

    A notice about a slot lacking its day, its hour or a side, or one already kicked off, would tell nobody when to
    come, as a call-off's own notice is about a slot to come.
    """

    return (
        stored.get("sonderereignis") is not None
        and changed.get("sonderereignis") is None
        and changed.get("date") is not None
        and changed.get("time") is not None
        and all(team_id_of(changed, side) is not None for side in SIDES)
        and _to_come(changed, now=now)
    )


@dataclass(frozen=True)
class LiftNotice:
    """One mailbox a lifted call-off tells, as the call-off's own mail went: its key, address, row and seat, and the row's party."""

    key: str
    to: str
    reference: FLOutboxReference
    team: FLOutboxTeam | None
    party: Mapping[str, Any]

    def owed(self, data: FLSpielReinstatedData) -> OwedMail:
        return OwedMail(key=self.key, to=self.to, data=data, reference=self.reference, team=self.team)


def lift_notices_of(
    *,
    told: Iterable[Mapping[str, Any]],
    parties: Mapping[Any, Mapping[str, Any]],
    referee_addresses: Mapping[Any, str],
    spiel: Mapping[str, Any],
) -> list[LiftNotice]:
    """One notice for each call-off mail in `told` whose party is still `spiel`'s, keyed as `team_mails` keys one.

    `parties` maps each row the mails are about to its party. A party taken off the fixture since is told nothing, as the
    pass tells such a party first that it was taken off: the match it was told is off stays off for it. A club's notice
    goes to the mailbox the call-off told, about the same seat, so the hand-out drops it where that seat no longer holds
    it. A referee's goes to their address as it stands, as every referee notice does; an erasure takes a referee's rows,
    leaving no notice to follow. The key makes a replayed save owe nothing twice.
    """

    fielded = {party_key(party) for party in parties_of(spiel)}
    notices: list[LiftNotice] = []
    for mail in told:
        reference = FLOutboxReference.model_validate(mail["reference"])
        party = parties[reference.id]
        if party_key(party) not in fielded:
            continue
        if party["kind"] == "team":
            key = f"spielbestaetigung/{reference.id}/reinstated/{reference.seat}"
            team = FLOutboxTeam.model_validate(mail["team"])
            notices.append(LiftNotice(key=key, to=mail["to"], reference=reference, team=team, party=party))
        elif (address := referee_addresses.get(party["schiedsrichter_id"])) is not None:
            key = f"spielbestaetigung/{reference.id}/reinstated"
            notices.append(LiftNotice(key=key, to=address, reference=reference, team=None, party=party))

    return notices


def reinstated_notice_of(spiel: Mapping[str, Any]) -> FLSpielReinstatedData:
    """The notice's facts: the slot of a fixture `lifts_a_call_off` judged lifted, its sides named through the join."""

    ansetzung = spiel_mail_ansetzung_from_spiel(spiel)
    if ansetzung is None:
        raise ValueError("a lifted call-off's fixture holds its day, its hour and both sides")

    appointment = FLSpielMailAppointment(team1=ansetzung.team1, team2=ansetzung.team2, date=ansetzung.date, time=ansetzung.time)
    return FLSpielReinstatedData(kind="spiel_reinstated", appointment=appointment)


def moved_notice_of(*, appointment: FLSpielMailAppointment, moved_to: FLSpielMailAnsetzung | None, stays: bool) -> FLSpielMovedData:
    """The „Spiel verlegt“ notice a party is owed where no request about the fixture's new slot goes now.

    It promises no later mail: a party still the fixture's is asked about a new slot at once where one can be asked
    (`request_is_due`), and one told here is asked again only once a slot can be.
    """

    return FLSpielMovedData(kind="spiel_moved", appointment=appointment, moved_to=moved_to, stays=stays)


def spiel_mail_ansetzung_from_spiel(spiel: Mapping[str, Any]) -> FLSpielMailAnsetzung | None:
    """The Ansetzung a fixture holds now, its ground among the rest, as a move's notice names it; `None` lacking a day, hour or side."""

    if spiel.get("date") is None or spiel.get("time") is None or spiel.get("team1") is None or spiel.get("team2") is None:
        return None

    return spiel_mail_ansetzung_of(view_ansetzung_of(spiel))


def still_a_party(*, row: Mapping[str, Any], spiel: Mapping[str, Any]) -> bool:
    return party_key(row["party"]) in {party_key(party) for party in parties_of(spiel)}


def asked_with_its_move(*, row: Mapping[str, Any], spiel: Mapping[str, Any], austritte: Mapping[Any, str], now: datetime) -> bool:
    """Whether this row about a slot its fixture left is the mint's to close: its party still the fixture's, the new slot asked today.

    The mint closes it in the transaction asking about the new slot, so the request is the one mail telling of the
    move; the close step leaves it, and tells of any other move at once.
    """

    return (
        reason_to_close(row=row, spiel=spiel, austritte=austritte, now=now) == "ansetzung_changed"
        and still_a_party(row=row, spiel=spiel)
        and request_is_due(spiel=spiel, austritte=austritte, now=now, asked_before=True)
    )


def reference_of(*, spielbestaetigung_id: Any, seat: FLKontaktSeat | None) -> FLOutboxReference:
    return FLOutboxReference(collection=Collection.SPIELBESTAETIGUNGEN, id=spielbestaetigung_id, seat=seat)


def team_mails(*, spielbestaetigung_raw: Mapping[str, Any], kontakte: Any, data: FLOutboxData, occasion: str) -> list[OwedMail]:
    """A team row's mail, one per mailbox of its club's confirmed seats as they stand now, keyed by the row, the occasion and the seat.

    An address nobody proved is mailed nothing, as no invitation goes to one.
    """

    row_id = spielbestaetigung_raw["_id"]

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


# --- The notice an Austritt owes each opponent, at the exit's own write: a fixture not yet asked holds no row to close.


def build_austritt_spiele_filter(*, saison_id: str, team_id: Any, exit_day: str) -> dict[str, Any]:
    """The club's fixtures its exit reaches: from the day on, as `decision_of` counts it, or undated; `austritt_notices_of` decides."""

    return {
        "saison_id": saison_id,
        "$and": [
            {"$or": [{"team1.team_id": team_id}, {"team2.team_id": team_id}]},
            {"$or": [{"date": None}, {"date": {"$gte": exit_day}}]},
        ],
    }


def austritt_notices_of(
    *, saison_id: str, team_id: Any, spiele: Iterable[Mapping[str, Any]], junctions: Mapping[Any, Mapping[str, Any]], now: datetime
) -> dict[Any, list[OwedMail]]:
    """Each opponent's notice, one mail per mailbox of its confirmed seats, keyed by that row; `junctions` maps clubs to their season rows.

    One notice however many fixtures, listing every one still open at `now`: to come, neither decided, nor called off,
    nor closed to the opponent by an exit of its own. Keyed by the two clubs and the seat, never the day, so nobody is told twice: an
    exit stands once recorded. Each mail is about the departed club's row: on the opponent's seat it would stand in
    for the seat's link mail, whose delivery the team editor reads.
    """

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


def _open_opponent_of(
    *, spiel: Mapping[str, Any], team_id: Any, junctions: Mapping[Any, Mapping[str, Any]], now: datetime
) -> Mapping[str, Any] | None:
    """The season row of the club's opponent in a fixture still open between them, or `None`.

    Open: both sides fielded, still to come as a referee's notice judges it, the fixture neither decided nor called off,
    nor closed to the opponent by an exit of its own.
    """

    team1, team2 = team_id_of(spiel, "team1"), team_id_of(spiel, "team2")
    opponent = junctions.get(team2 if team1 == team_id else team1)
    if opponent is None or team1 is None or team2 is None or not _to_come(spiel, now=now):
        return None

    own_exit = (opponent.get("austritt") or {}).get("date")
    if decision_of(spiel=spiel, austritte=[] if own_exit is None else [own_exit], tag=spiel.get("date")) is not None:
        return None

    return opponent


def austritt_recipients_of(
    *,
    team_id: Any,
    spiele: Iterable[Mapping[str, Any]],
    junctions: Mapping[Any, Mapping[str, Any]],
    rows: Iterable[Mapping[str, Any]],
    now: datetime,
) -> list[tuple[str | None, Mapping[str, Any]]]:
    """Each party an exit of the club would mail, beside the day an exit reaches it from: as late as that day, it is mailed.

    `spiele` are the club's fixtures from the season's start, `junctions` maps clubs to their season rows and `rows` are
    the fixtures' referee rows holding their question. An opponent is mailed at the exit's write for a fixture still open
    between them (`austritt_notices_of`), through a confirmed seat; undated, a fixture is reached from any day, as the
    exit's own read takes it. A referee is told by the pass's close, judged by its rules for an exit on that day.
    """

    austritte = austritte_of(junctions.values())
    held: dict[Any, list[Mapping[str, Any]]] = {}
    for row in rows:
        held.setdefault(row["spiel_id"], []).append(row)

    reached: list[tuple[str | None, Mapping[str, Any]]] = []
    for spiel in spiele:
        opponent = _open_opponent_of(spiel=spiel, team_id=team_id, junctions=junctions, now=now)
        if opponent is not None and confirmed_recipients(kontakte=opponent.get("kontakte")):
            reached.append((spiel.get("date"), {"kind": "team", "team_id": opponent["team_id"]}))

        for row in held.get(spiel["_id"], []):
            # The day `reason_to_close` judges an exit by: the fixture's, or the row's where the fixture lost its date.
            tag = spiel.get("date") or row["ansetzung"]["date"]
            told = parties_told_of_the_change(
                rows=[row],
                stored=spiel,
                changed=spiel,
                stored_austritte=austritte,
                changed_austritte={**austritte, team_id: tag},
                now=now,
            )
            reached += [(tag, party) for party in told]

    return reached


# --- The season's end: what it strips off the season's rows.


def build_season_reasons_filter(saison_id: str) -> dict[str, Any]:
    """This season's rows holding a reason, whoever gave it and whatever the party: the season's end takes every one, the answer's way kept."""

    return {"saison_id": saison_id, "answer.reason": {"$ne": None}}


# --- A seat holder's erasure or Widerspruch: the reasons typed from the seats they hold, matched by team, season and seat.


class HeldSeats(NamedTuple):
    """The seats one person leaves on one season row, keyed as its team's rows name them."""

    saison_id: Any
    team_id: Any
    seats: tuple[str, ...]


def build_seat_reasons_filter(held: Sequence[HeldSeats]) -> dict[str, Any]:
    """Every row of these teams in these seasons answered from one of these seats and still holding a reason, closed since or not.

    Matched on the seat, the one thing an answer records of who gave it: a reason an earlier holder typed from the seat
    goes too, and one this person typed from a seat they have left stays until the season's end strips it.
    """

    return {
        "party.kind": "team",
        "answer.by.kind": "kontakt",
        "answer.reason": {"$ne": None},
        "$or": [{"saison_id": seats.saison_id, "party.team_id": seats.team_id, "answer.by.seat": {"$in": list(seats.seats)}} for seats in held],
    }


# --- The referee's erasure: which rows name the person.


def build_referee_rows_filter(schiedsrichter_ids: Sequence[Any]) -> Mapping[str, Any]:
    """Every row whose party is one of these referees, open, answered or closed."""

    return {"party.kind": "schiedsrichter", "party.schiedsrichter_id": {"$in": list(schiedsrichter_ids)}}
