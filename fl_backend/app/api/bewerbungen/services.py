from collections.abc import Container, Mapping, Sequence
from http import HTTPStatus
from typing import Annotated, Any, Final, Literal, TypeIs, get_args

from fastapi import Depends
from pydantic import ValidationError
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.bewerbungen.schemas import (
    FLBewerbungEinwilligungState,
    FLBewerbungEinwilligungViewAnswered,
    FLBewerbungEinwilligungViewValid,
    FLBewerbungSeatState,
    FLBewerbungWindowState,
    FLEinwilligungRecordKind,
)
from app.api.kontakte.services import rows_seating
from app.api.outbox.schemas import (
    FLBewerbungLinkData,
    FLDeletionNoticeData,
    FLOutboxLink,
    FLOutboxReference,
    FLOutboxStatus,
)
from app.api.outbox.services import OwedMail
from app.api.teams.schemas import FLPostTeamPayload
from app.core.clock import days_after, end_of_day
from app.core.codes import Code
from app.core.collections import Collection
from app.core.crud import pull_whole_from_db
from app.core.exceptions import APIError, DocumentNotFoundError, FieldFault, FieldPath, link_invalid
from app.core.readonly import ReadCollection
from app.shared.einwilligung import seat_is_confirmed
from app.shared.einwilligung_evidence import TextVersions, compose_choices
from app.shared.folding import name_of, normalise_phone, sign_in_identifier
from app.shared.links import confirmation_deadline_from, deadline_passed
from app.shared.mailbox import OPEN_LINKS_PER_MAILBOX, mailbox_of, mailbox_pattern
from app.shared.schemas.bounds import (
    BEWERBUNG_KONTAKT_MIN_AGE_YEARS,
    BIRTH_DATE_MAX_AGE_YEARS,
)
from app.shared.schemas.confirmation import FLConfirmationViewExpired
from app.shared.schemas.literals import KONTAKT_SEATS, SIGNATORY_SEATS, FLKontaktKenntnisnahmeScope, FLKontaktSeat, FLTrikotFarbe


def find_triage_refusal(*, status: str) -> APIError | None:
    """Why this application may no longer be decided, or `None`; without it a second press re-enters the club and fails on a duplicate key."""

    if status != "submitted":
        return APIError(HTTPStatus.CONFLICT, Code.BEWERBUNG_ALREADY_DECIDED)

    return None


# The school's field names in the club's; `description` and `shorthand` are the club's alone.
_TEAM_FIELDS_FROM_SCHULE = {
    "team_name": "name",
    "full_name": "full_name",
    "schulform": "schulform",
    "address": "address",
    "website_url": "website_url",
}


def find_acceptance_code_refusal(*, new_school: bool, shorthand: str | None) -> FieldFault | None:
    """Why this acceptance's code is refused, or `None`: a new school takes one, a club picked or bearing its name keeps its own."""

    if new_school == (shorthand is None):
        return FieldFault(path=("shorthand",), code=Code.PAYLOAD_REFUSED, status=HTTPStatus.UNPROCESSABLE_CONTENT)

    return None


def compose_new_team(*, schule: Mapping[str, Any], shorthand: str | None) -> dict[str, Any]:
    """The club document acceptance would create, left raw for `parse_new_team` to judge: a `str()` here names a club `'None'` for good."""

    return {
        # Empty, since `description` is the club's own public blurb and a sentence the league wrote would stand on the
        # team page as the school's.
        "description": "",
        "shorthand": shorthand,
        # A key the block has not got is left out rather than defaulted, so the guard names it
        # "Field required" rather than judging a null nobody submitted.
        **{team_field: schule[schule_field] for schule_field, team_field in _TEAM_FIELDS_FROM_SCHULE.items() if schule_field in schule},
    }


def parse_new_team(*, composed_team: Mapping[str, Any]) -> dict[str, Any]:
    """The club document as stored, parsed through the club's own payload, which nothing else judges, or a 409 where it makes no club."""

    try:
        team = FLPostTeamPayload.model_validate(composed_team)
    # Narrow on purpose: anything else raised here is a fault in this code, and a 409 blaming the
    # school for one is a refusal nobody can act on.
    except ValidationError:
        raise APIError(HTTPStatus.CONFLICT, Code.BEWERBUNG_SCHULE_UNUSABLE) from None

    return team.model_dump(mode="json")


def saison_takes_bewerbungen(*, saison_status: Any, bewerbung: Any, today: str) -> bool:
    """Whether this season takes an application on `today`: not begun whatever its dates, its window open and spanning `today`."""

    # An active season takes a new club only into a departed club's place, so an application taken then would wait on a departure.
    if bewerbung is None or not bewerbung["open"] or saison_status != "future":
        return False

    return str(bewerbung["start"]) <= today <= str(bewerbung["end"])


def form_window_state(*, saison_status: Any, bewerbung: Mapping[str, Any], today: str) -> FLBewerbungWindowState:
    """Where this stored window stands today, as the form's page says it: a pause opens on no day, so its `start` is never its promise."""

    if saison_status == "past":
        return "ended"

    if saison_takes_bewerbungen(saison_status=saison_status, bewerbung=bewerbung, today=today):
        return "running"

    return "upcoming" if saison_status == "future" and bewerbung["open"] and today < str(bewerbung["start"]) else "closed"


def find_window_refusal(*, saison_status: Any, bewerbung: Any, today: str) -> APIError | None:
    """Why this season takes no application today, or `None`, under one code: naming which would tell an anonymous visitor its state."""

    if saison_takes_bewerbungen(saison_status=saison_status, bewerbung=bewerbung, today=today):
        return None

    return APIError(HTTPStatus.CONFLICT, Code.BEWERBUNG_WINDOW_CLOSED)


def find_submission_subject_refusal(*, team_id: Any | None, schule: Any | None) -> tuple[FieldFault, ...]:
    """Why this submission resolves to no single school: a fault on both boxes, or none, asked of the body alone."""

    if (team_id is None) != (schule is None):
        return ()

    return tuple(
        FieldFault(path=(box,), code=Code.BEWERBUNG_SUBMISSION_SUBJECT_UNRESOLVED, status=HTTPStatus.UNPROCESSABLE_CONTENT)
        for box in ("team_id", "schule")
    )


def find_picked_team_refusal(*, team_raw: Mapping[str, Any] | None) -> APIError | None:
    """Why the club the applicant picked is not one to apply as, or `None`: missing or left, as the picker offers neither."""

    if team_raw is None or team_raw.get("inactive_since") is not None:
        return APIError(HTTPStatus.CONFLICT, Code.BEWERBUNG_PICKED_TEAM_UNUSABLE)

    return None


def find_already_entered_refusal(*, entered: bool) -> APIError | None:
    """Why this club may not apply for this season or be entered into it, or `None`: it already holds the season's row."""

    if entered:
        return APIError(HTTPStatus.CONFLICT, Code.BEWERBUNG_PICKED_TEAM_ALREADY_ENTERED)

    return None


def compose_einwilligung(*, today: str) -> dict[str, Any]:
    """The contact seat's record as the server writes it at the seating, so no client can dress a transcription as a signature."""

    # `media` written false rather than left off: nobody filling a seat for another person may give
    # that person's media consent.
    return {
        "scope": "kontakt_data",
        "date": today,
        "confirmed_at": None,
        "media": False,
    }


def compose_kontakte(*, kontakte: Mapping[str, Any], today: str) -> dict[str, Any]:
    """The three people as `saison_teams` stores them, each seat's record recomposed here."""

    composed: dict[str, Any] = {
        seat: {
            **kontakte[seat],
            # Written null rather than left off: the key marks a date not yet entered, and the confirmation fills it.
            "birth_date": None,
            "einwilligung": compose_einwilligung(today=today),
        }
        for seat in KONTAKT_SEATS
    }
    composed["trainer_is_also"] = kontakte["trainer_is_also"]

    return composed


def compose_confirmation(*, today: str) -> dict[str, Any]:
    """One seat's bookkeeping as the create and the re-send write it, holding no link, so a link replaced here opens nothing."""

    return {
        "token_hashes": [],
        "sent_at": today,
        "deadline": confirmation_deadline_from(today=today),
        "reminded_at": None,
        "confirmed_on": None,
        "declined_at": None,
    }


def compose_confirmations(*, today: str, unmailed: Container[str] = ()) -> dict[str, Any]:
    """Every seat's bookkeeping at the submission, an `unmailed` seat's `sent_at` null, which no reminder reaches."""

    return {seat: {**compose_confirmation(today=today), **({"sent_at": None} if seat in unmailed else {})} for seat in KONTAKT_SEATS}


# The admin reads' projection, an exclusion: an inclusion list would have to restate every field an
# application holds.
WITHOUT_TOKEN_HASHES: Mapping[str, int] = {f"confirmations.{seat}.token_hashes": 0 for seat in KONTAKT_SEATS}


def _per_seat(block: str, *fields: str) -> dict[str, int]:
    """Each seat's copy of these paths, included, so a fourth seat cannot fall out of a read."""

    return {f"{block}.{seat}.{field}": 1 for seat in KONTAKT_SEATS for field in fields}


# What an answer moves on each seat, read before it: a withdrawal keeps the grant it ended.
KONTAKT_CHOICE_FIELDS: Final = ("einwilligung.scope", "einwilligung.media", "einwilligung.evidence")


# An inclusion, and never the exclusion above inverted: these two answer a closed handful, so the
# rest of the document is what a base-tier read must not hold.
EINWILLIGUNG_VIEW_FIELDS: Mapping[str, int] = {
    **_per_seat("confirmations", "token_hashes", "declined_at", "deadline", "confirmed_on"),
    **_per_seat("kontakte", "einwilligung.confirmed_at", "first_name", "last_name"),
    # A declaration naming a seat, holding nobody's details; the view serves only the pair it resolves for this link's
    # own seat.
    "kontakte.trainer_is_also": 1,
    "saison_id": 1,
    "status": 1,
    "schule.team_name": 1,
    "team_id": 1,
    # Suppressed here alone: an inclusion projection answers `_id` unasked, and only the answer's
    # read below has a patch filter to key on it.
    "_id": 0,
}

# Narrower than the view's, the answer naming no school; the address and `sent_at` say whether a decline's notice has
# anybody to tell, and the kept confirmation day refuses a second answer on an accepted application's seat.
EINWILLIGUNG_ANSWER_FIELDS: Mapping[str, int] = {
    **_per_seat("confirmations", "token_hashes", "declined_at", "deadline", "sent_at", "confirmed_on"),
    # The choices and their evidence, so a withdrawal names the grant it ends.
    **_per_seat("kontakte", "first_name", "email", "einwilligung.confirmed_at", *KONTAKT_CHOICE_FIELDS),
    "kontakte.trainer_is_also": 1,
    "saison_id": 1,
    "status": 1,
}


def build_token_filter(*, token_hash: str) -> Mapping[str, Any]:
    """Every seat path, so the hash alone finds the seat on either record, with no status term: a reopened link shows its state."""

    return {"$or": [{f"confirmations.{seat}.token_hashes": token_hash} for seat in KONTAKT_SEATS]}


def is_seat(value: object) -> TypeIs[FLKontaktSeat]:
    """Whether this value names a seat: a path segment and a stored key are both only as trustworthy as whatever wrote them."""

    return value in KONTAKT_SEATS


def seat_named(value: Any) -> FLKontaktSeat | None:
    """The seat this value names, or `None`."""

    return value if is_seat(value) else None


def pressed_seat(seat: str) -> FLKontaktSeat:
    """The seat a route's `{seat}` segment names; one naming no seat is a miss, a 404 as a malformed path id answers."""

    pressed = seat_named(seat)
    if pressed is None:
        raise DocumentNotFoundError()

    return pressed


# The segment stays a plain string in the published path: typed as the seat, a miss would meet the request's validation
# rather than this 404.
PressedSeat = Annotated[FLKontaktSeat, Depends(pressed_seat)]


# The null levels below a seat's record, each read here alone: a block a clock cleared, a person a Widerspruch emptied,
# an entry an erasure emptied, and what a projection left out.
def person_of(kontakte: Mapping[str, Any] | None, seat: str) -> Mapping[str, Any] | None:
    return None if kontakte is None else kontakte.get(seat)


def _entry_of(confirmations: Mapping[str, Any] | None, seat: str) -> Mapping[str, Any] | None:
    return None if confirmations is None else confirmations.get(seat)


def seat_holding(*, bewerbung_raw: Mapping[str, Any], token_hash: str) -> FLKontaktSeat | None:
    """Which seat's hash this is, read off the document the filter found rather than off a second query."""

    for seat in KONTAKT_SEATS:
        entry = _entry_of(bewerbung_raw.get("confirmations"), seat)
        if entry is not None and token_hash in (entry.get("token_hashes") or ()):
            return seat

    return None


def find_unknown_token_refusal(*, seat: FLKontaktSeat | None) -> APIError | None:
    """Why this token opens nothing, or `None`: no seat holds it, whether never minted, voided by a re-send or deleted with the application."""

    return link_invalid() if seat is None else None


def seat_opens_nobody(*, person: Mapping[str, Any] | None, state: FLBewerbungEinwilligungState) -> bool:
    """Whether an open link's seat holds nobody, which the view answers as an unknown token rather than tell who once sat there."""

    return state in ("valid", "saison_past") and person is None


def _is_decided(status: Any) -> bool:
    return status != "submitted"


def seat_deadline_of(*, confirmations: Mapping[str, Any] | None, seat: str) -> Any:
    """The deadline the seat's own link carries; an erased seat's none reads as not passed, which two clocks rely on."""

    entry = _entry_of(confirmations, seat)

    return None if entry is None else entry.get("deadline")


def link_is_over(*, deadline: Any, status: Any, today: str) -> bool:
    """Whether the link is over: its seat's deadline has passed, or the application was decided while the seat stood open."""

    return _is_decided(status) or deadline_passed(deadline=deadline, today=today)


def _confirmed_on(kontakte: Mapping[str, Any] | None, seat: str) -> Any:
    person = person_of(kontakte, seat)
    einwilligung = None if person is None else person.get("einwilligung")

    return None if einwilligung is None else einwilligung.get("confirmed_at")


def _kept_confirmation(confirmations: Mapping[str, Any] | None, seat: str) -> Any:
    """The day an accepted application's seat was confirmed, which its acceptance kept beside the link as it emptied the seat."""

    entry = _entry_of(confirmations, seat)

    return None if entry is None else entry.get("confirmed_on")


def _was_confirmed(kontakte: Mapping[str, Any] | None, confirmations: Mapping[str, Any] | None, seat: str) -> bool:
    """Whether the seat's person confirmed it: the seat's stamp, or on an accepted application the one kept beside its link."""

    return seat_is_confirmed(person_of(kontakte, seat)) or _kept_confirmation(confirmations, seat) is not None


def _declined_on(confirmations: Mapping[str, Any] | None, seat: str) -> Any:
    entry = _entry_of(confirmations, seat)

    return None if entry is None else entry.get("declined_at")


def find_already_answered_refusal(*, kontakte: Mapping[str, Any] | None, confirmations: Mapping[str, Any] | None, seat: str) -> APIError | None:
    """Why this seat takes no second answer, or `None`: a stamp spends a link, and a seat erased at its person's request is erased."""

    if _entry_of(confirmations, seat) is None:
        return APIError(HTTPStatus.CONFLICT, Code.BEWERBUNG_SEAT_ERASED)

    if _was_confirmed(kontakte, confirmations, seat) or _declined_on(confirmations, seat) is not None:
        return APIError(HTTPStatus.CONFLICT, Code.BEWERBUNG_SEAT_ALREADY_ANSWERED)

    return None


def _seat_state_of(
    *, kontakte: Mapping[str, Any] | None, confirmations: Mapping[str, Any] | None, seat: str, over: bool
) -> FLBewerbungSeatState:
    """The one ranking both records' links are shown in: a stamp, then the deadline."""

    if _was_confirmed(kontakte, confirmations, seat):
        return "confirmed"

    if _declined_on(confirmations, seat) is not None:
        return "declined"

    return "expired" if over else "valid"


def state_of(*, bewerbung_raw: Mapping[str, Any], seat: str, today: str) -> FLBewerbungSeatState:
    """What a reopened link shows, a seat of an accepted application reading as confirmed on the day its stamp kept."""

    confirmations = bewerbung_raw.get("confirmations")
    over = link_is_over(deadline=seat_deadline_of(confirmations=confirmations, seat=seat), status=bewerbung_raw.get("status"), today=today)

    return _seat_state_of(kontakte=bewerbung_raw.get("kontakte"), confirmations=confirmations, seat=seat, over=over)


# An inclusion: the rest of the row is what a base-tier read must not hold. The club's season name is the page's `schule`.
SAISON_EINWILLIGUNG_FIELDS: Mapping[str, int] = {
    **_per_seat("confirmations", "token_hashes", "declined_at", "deadline"),
    **_per_seat("kontakte", "einwilligung.confirmed_at", "first_name", "last_name"),
    "kontakte.trainer_is_also": 1,
    "saison_id": 1,
    "name": 1,
    # A team that left the season holds no seat a consent could be given for.
    "austritt": 1,
    # Suppressed: an inclusion answers `_id` unasked, and only the answer's read below keys a patch on it.
    "_id": 0,
}

# The answer's read writes on the row, so it keys the patch on `_id` and reads each seat's choices and their evidence.
SAISON_EINWILLIGUNG_ANSWER_FIELDS: Mapping[str, int] = {
    **SAISON_EINWILLIGUNG_FIELDS,
    **_per_seat("kontakte", *KONTAKT_CHOICE_FIELDS),
    "_id": 1,
}


def row_takes_confirmations(*, saison_status: Any, austritt: Any) -> bool:
    """Whether a season row's seat still asks for a confirmation: not once its season ended or its team left, when it grants no panel."""

    return saison_status != "past" and austritt is None


def saison_state_of(*, row: Mapping[str, Any], seat: str, today: str, saison_status: Any) -> FLBewerbungEinwilligungState:
    """What a reopened season-row link shows, its own deadline ending it, a closed row stopping its consent."""

    confirmations = row.get("confirmations")
    over = deadline_passed(deadline=seat_deadline_of(confirmations=confirmations, seat=seat), today=today)
    state = _seat_state_of(kontakte=row.get("kontakte"), confirmations=confirmations, seat=seat, over=over)

    # Below the deadline, as the press refuses: past it the link takes no Widerspruch either, while a closed row's link
    # still takes one.
    if state == "valid" and not row_takes_confirmations(saison_status=saison_status, austritt=row.get("austritt")):
        return "saison_past"

    return state


def find_saison_past_einwilligung_refusal(*, saison_status: Any, austritt: Any) -> APIError | None:
    """Why a season row's link takes no consent once its season has ended or its team left it, or `None`; a Widerspruch is still taken."""

    if row_takes_confirmations(saison_status=saison_status, austritt=austritt):
        return None

    return APIError(HTTPStatus.GONE, Code.KONTAKT_SAISON_PAST)


def saison_link_pair(
    *, kontakte: Mapping[str, Any] | None, confirmations: Mapping[str, Any] | None, seat: str, token_hash: str
) -> FLKontaktSeat | None:
    """The other seat this season-row link was minted for, still unconfirmed, or `None`; `paired_seat`'s would overwrite older stamps."""

    other = claimed_pair_seat(kontakte=kontakte, seat=seat)
    if other is None or not seat_stands(kontakte=kontakte, confirmations=confirmations, seat=other):
        return None

    entry = _entry_of(confirmations, other)
    if entry is None or token_hash not in (entry.get("token_hashes") or ()) or seat_is_confirmed(person_of(kontakte, other)):
        return None

    return other


def pending_seats(*, kontakte: Mapping[str, Any] | None) -> list[FLKontaktSeat]:
    """Every seat the application waits on, in declaration order: an emptied signatory's too, an emptied Trainer's not, being optional."""

    return [
        seat
        for seat in KONTAKT_SEATS
        if not seat_is_confirmed(person_of(kontakte, seat)) and (seat in SIGNATORY_SEATS or person_of(kontakte, seat) is not None)
    ]


def find_unconfirmed_kontakte_refusal(*, kontakte: Mapping[str, Any] | None) -> APIError | None:
    """Why this application is not yet one the league may accept, or `None`."""

    outstanding = pending_seats(kontakte=kontakte)
    if outstanding:
        return APIError(HTTPStatus.CONFLICT, Code.BEWERBUNG_KONTAKTE_UNCONFIRMED)

    return None


def seat_stands(*, kontakte: Mapping[str, Any] | None, confirmations: Mapping[str, Any] | None, seat: str) -> bool:
    """Whether both halves of a seat are there for a dotted `$set` to reach: its person, and the bookkeeping entry beside it."""

    return person_of(kontakte, seat) is not None and _entry_of(confirmations, seat) is not None


def paired_seat(*, kontakte: Mapping[str, Any] | None, confirmations: Mapping[str, Any] | None, seat: str) -> FLKontaktSeat | None:
    """The other seat the same person still holds, or `None`: one click answers for the person, not for one of their two seats."""

    other = claimed_pair_seat(kontakte=kontakte, seat=seat)

    # An emptied seat is nobody's: a dotted `$set` under its null person or its null entry is
    # `PathNotViable`, and the abort takes the answer for the seat that is this person's with it.
    return other if other is not None and seat_stands(kontakte=kontakte, confirmations=confirmations, seat=other) else None


def seat_view(
    *,
    state: FLBewerbungSeatState,
    record: FLEinwilligungRecordKind,
    kontakte: Mapping[str, Any] | None,
    confirmations: Mapping[str, Any] | None,
    seat: FLKontaktSeat,
    also: FLKontaktSeat | None,
    saison_id: str,
    schule: str,
) -> FLBewerbungEinwilligungViewValid | FLBewerbungEinwilligungViewAnswered | FLConfirmationViewExpired:
    """What a link shows in a state both records serve, with the fields its page reads in that state and no others."""

    if state == "valid":
        person = person_of(kontakte, seat)
        # The view refuses an open link on an emptied seat as an unknown token before it is composed.
        assert person is not None
        return FLBewerbungEinwilligungViewValid(
            state=state,
            record=record,
            saison_id=saison_id,
            schule=schule,
            name=name_of(person),
            seat=seat,
            also_seat=also,
            minimum_age=BEWERBUNG_KONTAKT_MIN_AGE_YEARS,
            maximum_age=BIRTH_DATE_MAX_AGE_YEARS,
            # A signatory's application goes whole with either signatory's seat, a season row's seat alone on its own day.
            deadline=link_day(kontakte=kontakte, confirmations=confirmations, seats=[seat] if also is None else [seat, also])
            if record == "bewerbung"
            else seat_deadline_of(confirmations=confirmations, seat=seat),
        )

    if state == "expired":
        return FLConfirmationViewExpired(state=state)

    # The decline beside the seat, or the stamp on it or kept beside it, whichever the state was read off.
    if state == "declined":
        answered_at = _declined_on(confirmations, seat)
    else:
        answered_at = _confirmed_on(kontakte, seat) if seat_is_confirmed(person_of(kontakte, seat)) else _kept_confirmation(confirmations, seat)

    return FLBewerbungEinwilligungViewAnswered(state=state, answered_at=answered_at)


def _was_mailed(confirmations: Mapping[str, Any] | None, seat: str) -> bool:
    return (_entry_of(confirmations, seat) or {}).get("sent_at") is not None


def mailed_seats(*, confirmations: Mapping[str, Any] | None) -> list[FLKontaktSeat]:
    """The seats a mail has reached; a seat past its mailbox's bound is none of them, its person having heard of no application."""

    return [seat for seat in KONTAKT_SEATS if _was_mailed(confirmations, seat)]


def ansprechperson_mailbox(
    *, kontakte: Mapping[str, Any] | None, confirmations: Mapping[str, Any] | None
) -> tuple[str | None, list[FLKontaktSeat]]:
    """The Ansprechperson's address and every seat that inbox holds, `None` where the seat is empty or was never mailed."""

    if not _was_mailed(confirmations, "ansprechperson"):
        return None, []

    addresses: dict[str, str] = {}

    for seat in KONTAKT_SEATS:
        person = person_of(kontakte, seat)
        email = "" if person is None else str(person.get("email") or "").strip()
        if email:
            addresses[seat] = email

    anchor = addresses.get("ansprechperson")
    if anchor is None:
        return None, []

    # One inbox is one stored address, each the fold every payload stores.
    held: list[FLKontaktSeat] = [seat for seat in KONTAKT_SEATS if addresses.get(seat) == anchor]

    return anchor, held


def compose_confirmation_update(
    *,
    kontakte: Mapping[str, Any],
    seats: Sequence[str],
    birth_date: str,
    today: str,
    text_versions: TextVersions,
    whatsapp: bool,
    media: bool,
    at: str,
) -> Mapping[str, Any]:
    """The one update a confirmation is, on every seat the person holds, so the date and the stamp land together."""

    scope: FLKontaktKenntnisnahmeScope = "kontakt_data_whatsapp" if whatsapp else "kontakt_data"
    written: dict[str, Any] = {}
    for seat in seats:
        path = f"kontakte.{seat}.einwilligung"
        written[f"kontakte.{seat}.birth_date"] = birth_date
        # Field by field, never the block whole: `date` is the seating's, and what it tells stands
        # after the answer.
        written[f"{path}.confirmed_at"] = today
        written.update(
            compose_choices(
                path=path,
                saved=kontakte[seat]["einwilligung"],
                set_fields={"scope": scope, "media": media},
                at=at,
                text_versions=text_versions,
            )
        )

    return {"$set": written}


def saison_schule(row: Mapping[str, Any]) -> str:
    """What the season row's confirmation page fills `{schule}` with: the name the club carries that season."""

    return str(row.get("name") or "")


def build_own_bewerbung_filter(*identifiers: str) -> Mapping[str, Any]:
    """Every pending application seating one of these addresses: an accepted one's seats are its season row's."""

    return {"status": "submitted", **rows_seating(*identifiers)}


# The fields a row's open links are judged by.
OPEN_LINK_FIELDS: Mapping[str, int] = {**_per_seat("kontakte", "email", "einwilligung.confirmed_at"), **_per_seat("confirmations", "sent_at")}


def build_open_links_filter(*, saison_id: str, address: str) -> Mapping[str, Any]:
    """The season's open applications with a mailed, unconfirmed seat at this mailbox, a seat's terms together so unmailed rows stay out."""

    pattern = {"$regex": mailbox_pattern(address)}

    return {
        "saison_id": saison_id,
        "status": "submitted",
        "$or": [
            {
                f"kontakte.{seat}.email": pattern,
                f"kontakte.{seat}.einwilligung.confirmed_at": None,
                f"confirmations.{seat}.sent_at": {"$ne": None},
            }
            for seat in KONTAKT_SEATS
        ],
    }


def open_links_on(*, row: Mapping[str, Any], mailbox: str) -> int:
    """The unanswered links this application's mails left in this mailbox: one a person, and one application can name its plus-tagged forms."""

    kontakte, confirmations = row.get("kontakte"), row.get("confirmations")
    waiting: list[FLKontaktSeat] = [
        seat for seat in KONTAKT_SEATS if _was_mailed(confirmations, seat) and not seat_is_confirmed(person_of(kontakte, seat))
    ]

    return sum(mailbox_of(address) == mailbox for address, _ in people_with_address(kontakte=kontakte, seats=waiting))


def seats_past_the_bound(*, kontakte: Mapping[str, Any] | None, open_links: Mapping[str, int]) -> list[FLKontaktSeat]:
    """The seats this submission owes no mail, each person after the first taking a link of the mailbox's count, in the mails' order."""

    held = dict(open_links)
    past: list[FLKontaktSeat] = []
    for address, seats in people_with_address(kontakte=kontakte):
        mailbox = mailbox_of(address)
        if held[mailbox] >= OPEN_LINKS_PER_MAILBOX:
            past += seats
        else:
            held[mailbox] += 1

    return past


def compose_decline_update(*, seats: Sequence[str], today: str) -> Mapping[str, Any]:
    """A decline empties the person's seat and records the day beside it, where the emptying cannot reach."""

    written: dict[str, Any] = {}
    for seat in seats:
        written[f"kontakte.{seat}"] = None
        written[f"confirmations.{seat}.declined_at"] = today

    return {"$set": written}


def _fresh_links(*, seats: Sequence[str], today: str) -> dict[str, Any]:
    # The whole entry, its links with it: the old link opens nothing from here, and the mail this write owes mints the fresh one.
    return {f"confirmations.{seat}": compose_confirmation(today=today) for seat in seats}


def compose_resend_update(*, seats: Sequence[str], today: str) -> Mapping[str, Any]:
    """A re-send: a fresh entry on every seat this person holds, since one left standing keeps the replaced address's link alive."""

    return {"$set": _fresh_links(seats=seats, today=today)}


def find_repeated_kontakt_refusal(*, kontakte: Mapping[str, Any]) -> tuple[FieldFault, ...]:
    """Why this submission holds two people reachable alike: a fault on each later box repeating an earlier person's address or number."""

    addresses: set[str] = set()
    numbers: set[str] = set()
    boxes: list[FieldPath] = []

    for seat in KONTAKT_SEATS:
        if seat == kontakte["trainer_is_also"]:
            continue
        # On the sign-in fold: two seats one sign-in reaches are one identity.
        address, number = sign_in_identifier(kontakte[seat]["email"]), normalise_phone(kontakte[seat]["phone"])
        boxes += [("kontakte", seat, field) for field, seen in (("email", address in addresses), ("phone", number in numbers)) if seen]
        addresses.add(address)
        numbers.add(number)

    return tuple(FieldFault(path=box, code=Code.BEWERBUNG_KONTAKT_REPEATED, status=HTTPStatus.UNPROCESSABLE_CONTENT) for box in boxes)


def find_seat_kontakt_refusal(*, kontakte: Mapping[str, Any] | None, seats: Sequence[str], email: str, phone: str) -> tuple[FieldFault, ...]:
    """Why this address and this number cannot be the seat's: a fault on each one another seat's person holds."""

    # The seats this write reaches are left out: they are one person, and their blocks are equal
    # by the submission's own rule.
    others = [held for seat in KONTAKT_SEATS if seat not in seats and (held := person_of(kontakte, seat)) is not None]

    # The submission's fold: a third spelling of "one mailbox" here would refuse where the form accepted, or the reverse.
    faults: list[FieldFault] = []
    if sign_in_identifier(email) in {sign_in_identifier(str(other.get("email") or "")) for other in others}:
        faults.append(FieldFault(path=("email",), code=Code.KONTAKT_EMAIL_TAKEN, status=HTTPStatus.CONFLICT))
    if normalise_phone(phone) in {normalise_phone(str(other.get("phone") or "")) for other in others}:
        faults.append(FieldFault(path=("phone",), code=Code.KONTAKT_PHONE_TAKEN, status=HTTPStatus.CONFLICT))

    return tuple(faults)


def find_seat_write_refusal(*, confirmations: Mapping[str, Any] | None, seats: Sequence[str]) -> APIError | None:
    """Why no person may be written into these seats, or `None`: one was erased at its person's request, which the league cannot reopen."""

    for seat in seats:
        if _entry_of(confirmations, seat) is None:
            return APIError(HTTPStatus.CONFLICT, Code.BEWERBUNG_SEAT_ERASED)

    return None


def claimed_pair_seat(*, kontakte: Mapping[str, Any] | None, seat: str) -> FLKontaktSeat | None:
    """The other seat `trainer_is_also` claims for this person, standing or emptied, the emptied ones being those a seat write fills."""

    also = None if kontakte is None else kontakte.get("trainer_is_also")
    if also is None:
        return None

    return seat_named(also) if seat == "trainer" else ("trainer" if seat == also else None)


def compose_kontakt_seat_update(*, seats: Sequence[str], person: Mapping[str, Any], today: str) -> Mapping[str, Any]:
    """The person and their fresh link in one `$set`, since two writes would seat them behind the link the seat's last holder still holds."""

    # Born afresh: nothing of the seat's last holder, a confirmed one's answer included, travels to the one seated.
    einwilligung = compose_einwilligung(today=today)
    # Null rather than left off: the key marks a date not yet entered, and the confirmation fills it.
    seated = {**person, "birth_date": None, "einwilligung": einwilligung}

    # The whole person per seat, never a dotted path under it: a decline nulled the person, and a dotted
    # `$set` under a null is `PathNotViable`, which aborts the transaction.
    return {"$set": {**{f"kontakte.{seat}": dict(seated) for seat in seats}, **_fresh_links(seats=seats, today=today)}}


# The retention clocks judge dates, never instants: an instant would move the boundary with the hour a pass runs.


def build_ended_after_filter(saison_id: str) -> Mapping[str, Any]:
    """Every season later than this one that has ended, any rather than the next year's, as a squad row's pupil goes."""

    # An id is four ASCII digits, so its string order is its year order.
    return {"_id": {"$gt": saison_id}, "status": "past"}


# The age at which one seat's link is due its single reminder, counted from the mint and set more
# than a week inside the confirmation deadline, so a person reminded still has time to answer.
BEWERBUNG_REMINDER_DAYS: Final = 3


def seat_reminder_is_due(
    *, kontakte: Mapping[str, Any] | None, confirmations: Mapping[str, Any] | None, seat: str, today: str, unreachable: bool
) -> bool:
    """Whether this seat's one reminder is owed today: open, unanswered, unreminded, mailed long enough ago, link live, mail arrived."""

    entry = _entry_of(confirmations, seat)
    if entry is None or seat_is_confirmed(person_of(kontakte, seat)) or entry.get("declined_at") is not None:
        return False

    if entry.get("reminded_at") is not None or not isinstance(entry.get("sent_at"), str):
        return False

    if deadline_passed(deadline=entry.get("deadline"), today=today):
        return False

    # A seat's one reminder is never spent on an address the provider refused or whose person reported spam, judged from
    # the seat's last mail on every pass, so a seat whose later mail arrives is due again.
    if unreachable:
        return False

    return days_after(day=entry["sent_at"], days=BEWERBUNG_REMINDER_DAYS) <= today


def reminder_seats(*, bewerbung_raw: Mapping[str, Any], today: str, unreachable: Container[str]) -> list[FLKontaktSeat]:
    """Every seat of this undecided application owed a reminder today, in declaration order, an `unreachable` seat left out."""

    if _is_decided(bewerbung_raw.get("status")):
        return []

    kontakte, confirmations = bewerbung_raw.get("kontakte"), bewerbung_raw.get("confirmations")

    return [
        seat
        for seat in KONTAKT_SEATS
        if seat_reminder_is_due(kontakte=kontakte, confirmations=confirmations, seat=seat, today=today, unreachable=seat in unreachable)
    ]


def compose_reminder_update(*, seats: Sequence[str], today: str) -> Mapping[str, Any]:
    """The reminder's stamp per seat, `sent_at` and the deadline staying, since a reminder is not a re-send."""

    return {"$set": {f"confirmations.{seat}.reminded_at": today for seat in seats}}


def deletion_day(*, kontakte: Mapping[str, Any] | None, confirmations: Mapping[str, Any] | None) -> str | None:
    """The last day its signatories' seats leave this application standing, `None` with none waiting; its season's start may end it sooner."""

    days = [seat_deadline_of(confirmations=confirmations, seat=seat) for seat in pending_seats(kontakte=kontakte) if seat in SIGNATORY_SEATS]

    return min((day for day in days if isinstance(day, str)), default=None)


def link_day(*, kontakte: Mapping[str, Any] | None, confirmations: Mapping[str, Any] | None, seats: Sequence[FLKontaktSeat]) -> str:
    """The day a person's mail and page name: the application's for a signatory, the seat's own for a Trainer, whose entry goes alone."""

    if any(seat in SIGNATORY_SEATS for seat in seats):
        return str(deletion_day(kontakte=kontakte, confirmations=confirmations))

    return str(seat_deadline_of(confirmations=confirmations, seat=seats[0]))


# The terms `seat_reminder_is_due` asks of one seat, as a query, so a reminded seat leaves the read. Not its last mail's
# state, which the Postausgang holds: a seat whose mail did not arrive stays in the read until its deadline.
def _seat_reminder_term(*, seat: str, today: str) -> Mapping[str, Any]:
    return {
        f"confirmations.{seat}.sent_at": {"$lte": days_after(day=today, days=-BEWERBUNG_REMINDER_DAYS)},
        # `$not` rather than `$gte`: a seat carrying no readable deadline has a link that is not over.
        f"confirmations.{seat}.deadline": {"$not": {"$lt": today}},
        f"confirmations.{seat}.reminded_at": None,
        f"confirmations.{seat}.declined_at": None,
        f"kontakte.{seat}.einwilligung.confirmed_at": None,
    }


def build_reminder_filter(*, saison_id: str, today: str) -> Mapping[str, Any]:
    """Every application with a seat owed its reminder, in the query, as a read keeping stamped rows serves the next pass the same page."""

    return {
        "saison_id": saison_id,
        "status": "submitted",
        "$or": [_seat_reminder_term(seat=seat, today=today) for seat in KONTAKT_SEATS],
    }


# A seat past its own day with no stamp, as a query: the null term reaches a seat a Widerspruch emptied as well.
def _lapsed_seat_term(*, seat: str, today: str) -> Mapping[str, Any]:
    return {f"confirmations.{seat}.deadline": {"$lt": today}, f"kontakte.{seat}.einwilligung.confirmed_at": None}


def build_deletion_filter(*, saison_id: str, today: str) -> Mapping[str, Any]:
    """Every application the confirmation deadline's clock takes, in the query, so a confirmed one never fills the read ahead of a due one."""

    # `lapses_on` words this rule as the day the application page shows, so a change here changes it there too.
    # Each seat's own day, strictly past, however long another seat's fresh link runs: a re-send of one seat would
    # otherwise keep the others' details past their own.
    passed = [_lapsed_seat_term(seat=seat, today=today) for seat in SIGNATORY_SEATS]
    # An erased seat holds no deadline, so its application goes once the other signatory's link no longer runs.
    erased = [
        {
            f"confirmations.{seat}": None,
            **{f"confirmations.{other}.deadline": {"$not": {"$gte": today}} for other in SIGNATORY_SEATS if other != seat},
        }
        for seat in SIGNATORY_SEATS
    ]

    return {"saison_id": saison_id, "status": "submitted", "$or": [*passed, *erased]}


def build_lapsed_trainer_filter(*, saison_id: str, today: str) -> Mapping[str, Any]:
    """Every open application whose Trainer let their own day pass; one also a signatory's goes with the application instead."""

    return {
        "saison_id": saison_id,
        "status": "submitted",
        "kontakte.trainer_is_also": None,
        **_lapsed_seat_term(seat="trainer", today=today),
    }


def lapses_on(*, status: Any, kontakte: Mapping[str, Any] | None, confirmations: Mapping[str, Any] | None) -> str | None:
    """The last day `build_deletion_filter` leaves an undecided application standing, or `None` where it waits on no seat."""

    if _is_decided(status):
        return None

    if (day := deletion_day(kontakte=kontakte, confirmations=confirmations)) is not None:
        return day

    # An erased seat holds no day of its own, and its application goes once the other signatory's day is over.
    days = [day for seat in SIGNATORY_SEATS if isinstance(day := seat_deadline_of(confirmations=confirmations, seat=seat), str)]

    return max(days) if days and any(_entry_of(confirmations, seat) is None for seat in SIGNATORY_SEATS) else None


def lapsed_seats(*, kontakte: Mapping[str, Any] | None, confirmations: Mapping[str, Any] | None, today: str) -> list[FLKontaktSeat]:
    """A season row's seats whose link's day is strictly past with no confirmation, a seat a Widerspruch emptied among them."""

    return [
        seat
        for seat in KONTAKT_SEATS
        if deadline_passed(deadline=seat_deadline_of(confirmations=confirmations, seat=seat), today=today)
        and not seat_is_confirmed(person_of(kontakte, seat))
    ]


def build_lapsed_seats_filter(*, saison_id: str, today: str) -> Mapping[str, Any]:
    """Every season row of this season with a lapsed seat, as `lapsed_seats` judges it: an emptied seat leaves the read."""

    return {"saison_id": saison_id, "$or": [_lapsed_seat_term(seat=seat, today=today) for seat in KONTAKT_SEATS]}


def compose_lapsed_seats_update(*, kontakte: Mapping[str, Any] | None, seats: Sequence[str]) -> Mapping[str, Any]:
    """Null each seat and its link, the people only where the block stands, since a `$set` under a null is `PathNotViable`."""

    people = {} if kontakte is None else {f"kontakte.{seat}": None for seat in seats}

    return {"$set": {**people, **{f"confirmations.{seat}": None for seat in seats}}}


def schule_name(*, bewerbung_raw: Mapping[str, Any], team_names: Mapping[Any, str]) -> str:
    """The school's name as submitted, or the picked club's own, empty where neither resolves, since a page naming no school still works."""

    schule = bewerbung_raw.get("schule")
    if schule is not None:
        return str(schule.get("team_name") or "")

    return team_names.get(bewerbung_raw.get("team_id"), "")


async def pull_schule_name(
    *, bewerbung_raw: Mapping[str, Any], teams_collection: ReadCollection, session: AsyncClientSession | None = None
) -> str:
    """`schule_name` of one application, reading the picked club's name inside the transaction `session` names."""

    team = (
        None
        if bewerbung_raw.get("schule") is not None
        else await teams_collection.find_one({"_id": bewerbung_raw.get("team_id")}, {"name": 1}, session=session)
    )

    return schule_name(bewerbung_raw=bewerbung_raw, team_names={} if team is None else {team["_id"]: str(team.get("name") or "")})


def outbox_key(bewerbung_id: Any, *parts: str) -> str:
    """The key a mail about this application is owed under, one spelling for every kind, so no deploy owes a stored mail twice."""

    return "/".join([str(Collection.BEWERBUNGEN), str(bewerbung_id), *parts])


def bewerbung_link(seats: Sequence[str], *, replaced: bool) -> FLOutboxLink:
    """Where one person's link lives, on every seat they hold; all but a reminder's supersede the seat's links at their hand-out."""

    return FLOutboxLink(
        paths=[f"confirmations.{seat}.token_hashes" for seat in seats],
        addresses=[f"kontakte.{seat}.email" for seat in seats],
        replaced=replaced,
    )


def bewerbung_reference(bewerbung_id: Any, seats: Sequence[FLKontaktSeat]) -> FLOutboxReference:
    """The application and the person's seat a delivery is read by: the one the Trainer mirrors, where they hold two."""

    return FLOutboxReference(collection=Collection.BEWERBUNGEN, id=bewerbung_id, seat=min(seats, key=lambda seat: seat == "trainer"))


def state_undeliverable(state: FLOutboxStatus | None) -> bool:
    """Whether the last mail owed one seat did not arrive, `False` where none was owed."""

    return state is not None and state.undeliverable


def people_with_address(
    *, kontakte: Mapping[str, Any] | None, seats: Sequence[FLKontaktSeat] = KONTAKT_SEATS
) -> list[tuple[str, list[FLKontaktSeat]]]:
    """Each person these seats name who holds an address, with their seats, the Trainer last, so a delivery is read by the mirrored seat."""

    grouped: dict[str, list[FLKontaktSeat]] = {}
    for seat in KONTAKT_SEATS:
        person = person_of(kontakte, seat)
        email = "" if person is None else str(person.get("email") or "").strip()
        if seat in seats and email:
            grouped.setdefault(email, []).append(seat)

    return [(email, sorted(held, key=lambda seat: seat == "trainer")) for email, held in grouped.items()]


def owed_link(
    *,
    bewerbung_id: Any,
    # The two blocks the write left, every seat this mail names standing in them.
    kontakte: Mapping[str, Any],
    confirmations: Mapping[str, Any],
    seats: Sequence[FLKontaktSeat],
    saison_id: str,
    key: str,
    kind: Literal["bewerbung_confirmation", "bewerbung_reminder"] = "bewerbung_confirmation",
) -> OwedMail:
    """One person's confirmation link, or its one reminder, the address read off the seat the write left."""

    deadline = link_day(kontakte=kontakte, confirmations=confirmations, seats=seats)

    return OwedMail(
        key=key,
        to=str(kontakte[seats[0]]["email"]),
        data=FLBewerbungLinkData(kind=kind, saison_id=saison_id, name=name_of(kontakte[seats[0]]), seats=list(seats), deadline=deadline),
        reference=bewerbung_reference(bewerbung_id, seats),
        link=bewerbung_link(seats, replaced=kind != "bewerbung_reminder"),
        valid_until=end_of_day(deadline),
    )


def owed_at_submission(
    *, bewerbung_id: Any, kontakte: Mapping[str, Any], confirmations: Mapping[str, Any], saison_id: str, unmailed: Container[str]
) -> list[OwedMail]:
    """Every person's first mail but an `unmailed` seat's, keyed by the application and the first seat, so a retry owes nothing twice."""

    return [
        owed_link(
            bewerbung_id=bewerbung_id,
            kontakte=kontakte,
            confirmations=confirmations,
            seats=seats,
            saison_id=saison_id,
            key=outbox_key(bewerbung_id, "confirmation", seats[0]),
        )
        for _, seats in people_with_address(kontakte=kontakte, seats=[seat for seat in KONTAKT_SEATS if seat not in unmailed])
    ]


def owed_deletion_notices(*, bewerbung_raw: Mapping[str, Any], saison_id: str) -> list[OwedMail]:
    """One notice per person who confirmed a seat of an application that never served, since a seat never confirmed may name a stranger."""

    kontakte = bewerbung_raw.get("kontakte")

    return [
        OwedMail(
            key=outbox_key(bewerbung_raw["_id"], "deletion", seats[0]),
            to=email,
            data=FLDeletionNoticeData(kind="deletion_notice", saison_id=saison_id),
        )
        for email, seats in people_with_address(
            kontakte=kontakte, seats=[seat for seat in KONTAKT_SEATS if seat_is_confirmed(person_of(kontakte, seat))]
        )
    ]


async def pull_people_still_in(
    *,
    bewerbung_raw: Mapping[str, Any],
    emails: Sequence[str],
    bewerbungen_collection: ReadCollection,
    saison_teams_collection: ReadCollection,
    session: AsyncClientSession,
) -> set[str]:
    """Who, among these people's rows, holds a confirmed seat in another open application of the season, or a seat of a club in it."""

    saison_id = bewerbung_raw["saison_id"]
    others = await pull_whole_from_db(
        collection=bewerbungen_collection,
        db_filter={"_id": {"$ne": bewerbung_raw["_id"]}, "saison_id": saison_id, **build_own_bewerbung_filter(*emails)},
        projection=["kontakte"],
        session=session,
    )
    clubs = await pull_whole_from_db(
        collection=saison_teams_collection,
        db_filter={"saison_id": saison_id, **rows_seating(*emails)},
        projection=["kontakte"],
        session=session,
    )

    # Confirmed alone in an application, where anybody may name a stranger's address.
    return {
        str(person["email"])
        for rows, takes_all in ((clubs, True), (others, False))
        for row in rows
        for seat in KONTAKT_SEATS
        if (person := person_of(row.get("kontakte"), seat)) is not None and (takes_all or seat_is_confirmed(person))
    }


def assigned_trikot_farben(*, stored: Sequence[Any]) -> list[FLTrikotFarbe]:
    """The season's assigned colours, filtered through the palette's own order, which never holds the null a row assigned nothing yields."""

    # `set(stored)` is the shorthand this refuses: an unhashable BSON value would raise there, where this drops it.
    held = {value for value in stored if isinstance(value, str)}

    return [trikot_farbe for trikot_farbe in get_args(FLTrikotFarbe.__value__) if trikot_farbe in held]


# What a season read takes on this tier, a `future` one's included: the window, and the status served only as whether
# it ended.
FORM_WINDOW_FIELDS: Mapping[str, int] = {"bewerbung": 1, "status": 1}


def build_form_pipeline(*, saison_id: str) -> list[Mapping[str, Any]]:
    """What the form's page needs from the season's row: no retired club, and the colour of a row a club left the season on."""

    return [
        {"$match": {"_id": saison_id}},
        {"$project": FORM_WINDOW_FIELDS},
        {
            "$lookup": {
                "from": Collection.SAISON_TEAMS,
                "pipeline": [{"$match": {"saison_id": saison_id}}, {"$group": {"_id": "$trikot_farbe"}}],
                "as": "colours",
            }
        },
        {
            "$lookup": {
                "from": Collection.TEAMS,
                "pipeline": [{"$match": {"inactive_since": None}}, {"$sort": {"name": 1}}, {"$project": {"name": 1}}],
                "as": "schulen",
            }
        },
    ]


def build_entry_offer_pipeline(*, saison_id: str) -> list[Mapping[str, Any]]:
    """The season's rules and status beside its rows, every row taking a place, a club that left included."""

    return [
        {"$match": {"_id": saison_id}},
        {"$project": {"status": 1, "rules": 1}},
        {
            "$lookup": {
                "from": Collection.SAISON_TEAMS,
                "pipeline": [{"$match": {"saison_id": saison_id}}, {"$project": {"gruppe": 1, "trikot_farbe": 1}}],
                "as": "rows",
            }
        },
    ]


# What the season's list shows of an application: an inclusion, so nobody's details cross the wire for a page that
# shows none.
BEWERBUNG_LIST_FIELDS: Mapping[str, int] = {
    **_per_seat("kontakte", "einwilligung.confirmed_at"),
    **_per_seat("confirmations", "sent_at", "confirmed_on", "declined_at"),
    "version": 1,
    "saison_id": 1,
    "status": 1,
    "submitted_at": 1,
    "team_id": 1,
    "schule.team_name": 1,
    "kontakte.trainer_is_also": 1,
    "trikot.wunschfarbe": 1,
    "stufengroesse": 1,
    "kader.expected_size": 1,
    "wunschgegner": 1,
}


def seats_confirmed_of(*, kontakte: Mapping[str, Any] | None, confirmations: Mapping[str, Any] | None) -> int:
    """The seats whose person confirmed them, an accepted application's by the stamps its acceptance kept."""

    return sum(_was_confirmed(kontakte, confirmations, seat) for seat in KONTAKT_SEATS)


def seat_counts_of(*, kontakte: Mapping[str, Any] | None, confirmations: Mapping[str, Any] | None) -> dict[str, int]:
    """How many seats confirmed, and of how many asked: an undecided application is complete where both are the same."""

    confirmed = seats_confirmed_of(kontakte=kontakte, confirmations=confirmations)
    # Not a seat an acceptance emptied, whose confirmation it kept beside the link.
    waiting = [seat for seat in pending_seats(kontakte=kontakte) if not _was_confirmed(kontakte, confirmations, seat)]

    return {"seats_confirmed": confirmed, "seats_asked": confirmed + len(waiting)}


def holds_an_unmailed_seat(*, row: Mapping[str, Any]) -> bool:
    """Whether this open application holds a seat the submission owed no mail, an erased seat, which holds no entry, not among them."""

    confirmations = row.get("confirmations")

    return row["status"] == "submitted" and any(
        _entry_of(confirmations, seat) is not None and not _was_mailed(confirmations, seat) for seat in KONTAKT_SEATS
    )


def holds_an_objection(*, row: Mapping[str, Any]) -> bool:
    """Whether this open application waits on a signatory's seat its person objected to (`Widerspruch`), no later link having reopened it."""

    confirmations = row.get("confirmations")

    return row["status"] == "submitted" and any(_declined_on(confirmations, seat) is not None for seat in SIGNATORY_SEATS)


def holds_an_unreachable_seat(*, row: Mapping[str, Any], states: Mapping[tuple[Any, str | None], FLOutboxStatus]) -> bool:
    """Whether this open application waits on a person their last mail did not reach, a confirmed or an emptied seat not among them."""

    if row["status"] != "submitted":
        return False

    kontakte = row.get("kontakte")
    unreachable = unreachable_seats(row=row, states=states)

    return any(seat in unreachable and person_of(kontakte, seat) is not None for seat in pending_seats(kontakte=kontakte))


def is_duplicate(*, row: Mapping[str, Any], doubled: Container[Any]) -> bool:
    """Whether this stored application is a `Dublette`, `doubled` being the clubs open applications collide on."""

    return row["status"] == "submitted" and row.get("team_id") in doubled


def bewerbung_list_row(
    *,
    row: Mapping[str, Any],
    team_names: Mapping[Any, str],
    team_codes: Mapping[Any, str],
    # By application: the code of the club an open new school's name names, which its acceptance keeps.
    held_codes: Mapping[Any, str],
    doubled: Container[Any],
    states: Mapping[tuple[Any, str | None], FLOutboxStatus],
) -> dict[str, Any]:
    """One stored application as `FLBewerbungListRow` serves it."""

    return {
        "id": row["_id"],
        "version": row["version"],
        "status": row["status"],
        "submitted_at": row["submitted_at"],
        "name": schule_name(bewerbung_raw=row, team_names=team_names),
        "new_school": row.get("schule") is not None,
        "shorthand": team_codes.get(row.get("team_id"), held_codes.get(row["_id"])),
        "wunschfarbe": row["trikot"]["wunschfarbe"],
        "stufengroesse": row["stufengroesse"],
        "expected_kader": row["kader"]["expected_size"],
        "wunschgegner": row.get("wunschgegner"),
        **seat_counts_of(kontakte=row.get("kontakte"), confirmations=row.get("confirmations")),
        "duplicate": is_duplicate(row=row, doubled=doubled),
        "unmailed": holds_an_unmailed_seat(row=row),
        "undeliverable": holds_an_unreachable_seat(row=row, states=states),
        "objected": holds_an_objection(row=row),
    }


def build_bewerbungen_sort(*, order: str) -> list[tuple[str, int]]:
    """The triage queue's order, tie-broken by `_id`."""

    # `_id` breaks the tie in `order`'s own direction, so the pair is the queue index's key or its exact inverse; pinned
    # descending, `order=asc` would match neither and scan the whole archive.
    direction = 1 if order == "asc" else -1

    return [("submitted_at", direction), ("_id", direction)]


def build_confirmed_seat_filter(*, saison_id: str) -> Mapping[str, Any]:
    """Every application of the season with a confirmed seat, past a flood's newest rows, which only a sender holding the mailboxes fills."""

    return {
        "saison_id": saison_id,
        "$or": [{"status": "accepted"}, *({f"kontakte.{seat}.einwilligung.confirmed_at": {"$ne": None}} for seat in KONTAKT_SEATS)],
    }


def compose_acceptance_seats(*, kontakte: Mapping[str, Any], confirmations: Mapping[str, Any] | None) -> dict[str, Any]:
    """The acceptance's `$set` on the application's seats: each emptied for the season row, its confirmation day kept for a reopened link."""

    return {
        **{f"kontakte.{seat}": None for seat in KONTAKT_SEATS},
        # A seat holding no entry takes no stamp: a dotted path cannot traverse a null.
        **{
            f"confirmations.{seat}.confirmed_on": _confirmed_on(kontakte, seat)
            for seat in KONTAKT_SEATS
            if _entry_of(confirmations, seat) is not None
        },
    }


def build_duplicates_pipeline(*, saison_id: str) -> list[Mapping[str, Any]]:
    """Every club more than one open application of the season names; two new schools never collide, naming no club."""

    # No `$limit`: the collision is a fact about the queue, and a pass stopping where the page stops leaves a split pair
    # unseen at both ends.
    return [
        {"$match": {"saison_id": saison_id, "status": "submitted", "team_id": {"$ne": None}}},
        {"$group": {"_id": "$team_id", "count": {"$sum": 1}}},
        {"$match": {"count": {"$gt": 1}}},
    ]


def seat_state(*, row: Mapping[str, Any], states: Mapping[tuple[Any, str | None], FLOutboxStatus], seat: str) -> FLOutboxStatus | None:
    """The last mail owed this seat of a stored application, `None` where none was; a Trainer holding a second seat reads that seat's."""

    kontakte = row.get("kontakte")
    also = None if kontakte is None else kontakte.get("trainer_is_also")
    mirrored = states.get((row["_id"], also)) if seat == "trainer" and also else None

    return mirrored or states.get((row["_id"], seat))


def unreachable_seats(*, row: Mapping[str, Any], states: Mapping[tuple[Any, str | None], FLOutboxStatus]) -> set[str]:
    """The seats of a stored application whose last mail did not arrive."""

    return {seat for seat in KONTAKT_SEATS if state_undeliverable(seat_state(row=row, states=states, seat=seat))}


def with_delivery(row: Mapping[str, Any], states: Mapping[tuple[Any, str | None], FLOutboxStatus], *, today: str) -> dict[str, Any]:
    """A stored application with each seat's last mail and the state a reopened link shows, so the two pages never disagree."""

    return {
        **row,
        "confirmations": {
            seat: {
                **entry,
                "delivery": seat_state(row=row, states=states, seat=seat),
                "state": state_of(bewerbung_raw=row, seat=seat, today=today),
            }
            # An erasure nulls a seat's entry; the block itself is never null.
            if entry is not None
            else entry
            for seat, entry in row["confirmations"].items()
        },
    }
