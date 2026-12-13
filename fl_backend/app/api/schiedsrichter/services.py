from collections.abc import Mapping, Sequence
from datetime import datetime
from http import HTTPStatus
from typing import Any, Final

from app.api.saisons.schemas import SAISON_FRAME_FIELDS, SAISON_FRAME_ORDER
from app.api.saisons.services import SAISON_AS, SAISON_LOOKUP, SPIELTAG_POSITION_LOOKUP, spieltag_of
from app.api.schiedsrichter.schemas import (
    FLSchiedsrichterConfirmationViewConfirmed,
    FLSchiedsrichterConfirmationViewValid,
    FLSchiedsrichterSpiel,
    schein_state_of,
)
from app.api.spielberichte.services import takes_a_bericht
from app.api.spielbestaetigungen.crud import JUDGED_JUNCTION_FIELDS, OWN_ROW_FIELDS
from app.api.spielbestaetigungen.services import AnsetzungState, austritt_ends_the_booking, schiedsrichter_state_of
from app.api.spiele.schemas import SONDEREREIGNIS_KEEPING_ITS_SLOT, is_played, unplayed_filter
from app.api.spiele.services import SCHIEDSRICHTER_NAME, build_spiele_pipeline
from app.core import clock
from app.core.codes import Code
from app.core.collections import Collection
from app.core.exceptions import APIError, FieldFault, FieldPath, Subject
from app.shared.einwilligung import is_confirmed
from app.shared.einwilligung_evidence import TextVersions, compose_initial
from app.shared.folding import league_address, sign_in_identifier
from app.shared.links import confirmation_deadline_from, deadline_passed
from app.shared.mailbox import mailbox_pattern
from app.shared.schemas.bounds import BIRTH_DATE_MAX_AGE_YEARS, SCHIEDSRICHTER_MIN_AGE_YEARS
from app.shared.schemas.confirmation import FLConfirmationViewExpired
from app.shared.schemas.literals import FLConfirmationState


def build_assignment_filter(schiedsrichter_id: Any) -> Mapping[str, Any]:
    """Every fixture naming this referee, played or not."""

    return {"schiedsrichter.schiedsrichter_id": schiedsrichter_id}


def build_unplayed_assignment_filter(schiedsrichter_id: Any) -> Mapping[str, Any]:
    """Every fixture this referee holds that is still to be played."""

    return {**build_assignment_filter(schiedsrichter_id), **unplayed_filter()}


def build_held_address_filter(email: str, *, excluding_id: Any = None) -> Mapping[str, Any]:
    """Every live referee row at this address but the one named, which a write giving a live row the address is refused for."""

    # The fold every row stores, so one string is one mailbox; a retired row holds no place, as `uniq_schiedsrichter_live_email`
    # holds none for it, and its person returns by its reactivation.
    return {ADDRESS_PATH: email, "inactive_since": None, **({} if excluding_id is None else {"_id": {"$ne": excluding_id}})}


def find_held_address_refusal(*, held: bool, path: FieldPath) -> FieldFault | None:
    """`kontakt_email_taken` on the address's box: a live referee row holds it already, ahead of the index, which answers only a race."""

    if not held:
        return None

    return FieldFault(path=path, code=Code.KONTAKT_EMAIL_TAKEN, status=HTTPStatus.CONFLICT)


def takes_the_clubs_resend(held: Mapping[str, Any], *, team_id: Any) -> bool:
    """Whether a club's entry of a held address sends that row's link again: the club's own referee, still unanswered."""

    # Whoever entered the row: a referee the league tied to the club is the club's to remind as well.
    return held["team_id"] == team_id and not is_confirmed(einwilligung=held.get(EINWILLIGUNG_FIELD))


def build_open_link_filter(*, address: str, excluding_id: Any) -> Mapping[str, Any]:
    """Every referee row holding an unanswered link at this address's mailbox, the plus-tagged forms among them, but the one named."""

    return {
        ADDRESS_PATH: {"$regex": mailbox_pattern(address)},
        f"{EINWILLIGUNG_FIELD}.confirmed_at": None,
        **({} if excluding_id is None else {"_id": {"$ne": excluding_id}}),
    }


def find_name_refusals(*, stored: Mapping[str, Any], first_name: str | None, last_name: str | None) -> tuple[FieldFault, ...]:
    """`payload_refused` on each name the save holds against the referee's own: one before they confirmed, none after."""

    confirmed = is_confirmed(einwilligung=stored.get(EINWILLIGUNG_FIELD))

    return tuple(
        FieldFault(path=(path,), code=Code.PAYLOAD_REFUSED, status=HTTPStatus.UNPROCESSABLE_CONTENT)
        for path, value in (("first_name", first_name), ("last_name", last_name))
        if confirmed == (value is None)
    )


def compose_look_update(*, stored: Mapping[str, Any], schein_expires_on: str | None, by: str, now: datetime) -> dict[str, Any]:
    """Who looked at the licence and when, on a save moving its day; nothing on a save leaving it, and both cleared with it."""

    if schein_expires_on == stored.get("schein_expires_on"):
        return {}

    # A cleared day stands on no look, so it names nobody who saw one.
    looked = schein_expires_on is not None
    return {"schein_seen_by": by if looked else None, "schein_seen_at": now if looked else None}


def find_schiedsrichter_retire_refusal(*, upcoming_spiel_nrs: Sequence[int]) -> APIError | None:
    """Why retiring this referee must be refused, or `None`: the fixtures still to be played that book them, named with their count."""

    if not upcoming_spiel_nrs:
        return None

    return APIError(
        HTTPStatus.CONFLICT,
        Code.SCHIEDSRICHTER_STILL_ASSIGNED,
        subject=Subject(
            path=("schiedsrichter_id",), location="path", bounds={"spiel_nrs": list(upcoming_spiel_nrs), "count": len(upcoming_spiel_nrs)}
        ),
    )


CONFIRMATION_FIELD: Final = "confirmation"

# Where the hand-out stores the hashes of the links it mints, and the address it mints them for.
TOKEN_HASHES_PATH: Final = f"{CONFIRMATION_FIELD}.token_hashes"
ADDRESS_PATH: Final = "kontakt.email"

EINWILLIGUNG_FIELD: Final = "einwilligung"


def build_erasure_due_filter(*, now: datetime) -> Mapping[str, Any]:
    """Every entry nobody confirmed whose link's deadline is behind it, the deadline's own day still answering."""

    # The hourly pass erases it, its bookings and confirmation rows with it, which a TTL index deleting the row could not do.
    return {f"{CONFIRMATION_FIELD}.deadline": {"$lt": clock.german_day(now)}, f"{EINWILLIGUNG_FIELD}.confirmed_at": None}


def build_lapsed_look_filter(*, today: str) -> Mapping[str, Any]:
    """Every row still naming who looked at a licence whose last day is behind `today`: the look vouches for nothing now."""

    # A null day is no licence, and `$lt` on a string matches no null.
    return {"schein_expires_on": {"$lt": today}, "schein_seen_by": {"$ne": None}}


def compose_confirmation(*, today: str) -> dict[str, Any]:
    """The bookkeeping every owed link writes: no hash until the hand-out mints one, owed today."""

    return {"token_hashes": [], "sent_at": today, "deadline": confirmation_deadline_from(today=today)}


def compose_entry(*, email: str, today: str) -> dict[str, Any]:
    """What every entry stores beside who made it, its club and fee: the address, the nulls an answer and a look fill, and the first link."""

    return {
        "kontakt": {"phone": None, "email": email},
        "first_name": None,
        "last_name": None,
        "schein_expires_on": None,
        "schein_seen_by": None,
        "schein_seen_at": None,
        EINWILLIGUNG_FIELD: None,
        "birth_date": None,
        **compose_mint_update(today=today),
    }


def compose_mint_update(*, today: str) -> dict[str, Any]:
    """The whole block, so every link the referee was sent before stops working at this write, and its deadline restarts."""

    return {CONFIRMATION_FIELD: compose_confirmation(today=today)}


def compose_resend_update(*, today: str) -> dict[str, Any]:
    """A club's re-send: every earlier link stops working and the deadline stands, so no press keeps an unanswered address longer."""

    return {TOKEN_HASHES_PATH: [], f"{CONFIRMATION_FIELD}.sent_at": today}


def compose_einwilligung(*, scope: str, media: bool, today: str) -> dict[str, Any]:
    """The record as the person's own press writes it, given and confirmed in that one press."""

    return {
        "scope": scope,
        "confirmed_at": today,
        "media": media,
    }


def compose_confirmation_update(
    *,
    first_name: str,
    last_name: str,
    phone: str,
    birth_date: str,
    scope: str,
    media: bool,
    text_versions: TextVersions,
    today: str,
    at: str,
) -> Mapping[str, Any]:
    """The one `$set` a confirmation is, so no row holds a name or a birthdate nobody consented to the league keeping."""

    # Born whole rather than moved: the stamp refusal admits only a row whose stored block no answer
    # of this referee's stands on, and a dotted `$set` under a null block aborts the transaction.
    record = compose_initial(block=compose_einwilligung(scope=scope, media=media, today=today), at=at, text_versions=text_versions)

    # The answer stops the clock: a confirmed entry stays until its person or the league ends it.
    return {
        "$set": {
            "first_name": first_name,
            "last_name": last_name,
            "kontakt.phone": phone,
            "birth_date": birth_date,
            EINWILLIGUNG_FIELD: record,
        }
    }


def build_token_filter(*, token_hash: str) -> Mapping[str, Any]:
    """The hash alone finds the referee, with no `inactive_since` term, as a person retired after the mint still owns the answer they give."""

    return {TOKEN_HASHES_PATH: token_hash}


def state_of(*, einwilligung: Any, confirmation: Mapping[str, Any], today: str) -> FLConfirmationState:
    """What a reopened link shows, an answer over the deadline, so a person who answered on the last valid day is shown that they did."""

    if is_confirmed(einwilligung=einwilligung):
        return "confirmed"

    return "expired" if deadline_passed(deadline=confirmation["deadline"], today=today) else "valid"


# A referee as the administration names them: the two names joined, else the address, which is all an entry holds
# before its confirmation, so a nameless entry stands in its list by its own letters.
ADMIN_NAME: Final[Mapping[str, Any]] = {"$ifNull": [SCHIEDSRICHTER_NAME, f"${ADDRESS_PATH}"]}

# Set on every administration read before its sort, which the German collation orders as it orders a name.
ADMIN_NAME_STAGE: Final[Mapping[str, Any]] = {"$set": {"name": ADMIN_NAME}}

# Ties broken by the row, since names may repeat and a page should not reorder between two reads.
ADMIN_NAME_ORDER: Final[Mapping[str, Any]] = {"$sort": {"name": 1, "_id": 1}}

# What the administration's list reads of each referee: its row's fields, and what `state_of` and `schein_state_of` judge.
ADMIN_ROW_FIELDS: Mapping[str, int] = {
    "name": 1,
    "kontakt": 1,
    "inactive_since": 1,
    f"{EINWILLIGUNG_FIELD}.confirmed_at": 1,
    f"{CONFIRMATION_FIELD}.deadline": 1,
    "schein_expires_on": 1,
}


def compose_admin(schiedsrichter_raw: Mapping[str, Any], *, today: str) -> dict[str, Any]:
    """A referee's row, `ADMIN_NAME_STAGE` set on it, with where the entry and the licence stand."""

    state = state_of(einwilligung=schiedsrichter_raw.get(EINWILLIGUNG_FIELD), confirmation=schiedsrichter_raw[CONFIRMATION_FIELD], today=today)

    return {
        **schiedsrichter_raw,
        "state": state,
        "schein_state": schein_state_of(expires_on=schiedsrichter_raw.get("schein_expires_on"), today=today),
    }


def confirmation_view(
    *, einwilligung: Any, confirmation: Mapping[str, Any], team: str | None, today: str
) -> FLSchiedsrichterConfirmationViewValid | FLSchiedsrichterConfirmationViewConfirmed | FLConfirmationViewExpired:
    """What a reopened link shows, `state_of`'s state with the fields its page reads in that state, `team` the entering club's name."""

    state = state_of(einwilligung=einwilligung, confirmation=confirmation, today=today)

    if state == "confirmed":
        return FLSchiedsrichterConfirmationViewConfirmed(state=state, answered_at=str(einwilligung["confirmed_at"]))

    if state == "expired":
        return FLConfirmationViewExpired(state=state)

    # Served rather than retyped on the page: the floor the write is judged by is the one the paragraph a person reads
    # before consenting has to state.
    return FLSchiedsrichterConfirmationViewValid(
        state=state,
        minimum_age=SCHIEDSRICHTER_MIN_AGE_YEARS,
        maximum_age=BIRTH_DATE_MAX_AGE_YEARS,
        deadline=confirmation["deadline"],
        team=team,
    )


def find_already_answered_refusal(*, einwilligung: Any) -> APIError | None:
    """Why this entry takes no second answer, or `None`: the consent's stamp spends the link, and an objection erases it."""

    # The answer and never a nulled hash: the hash stays live so a second press is told why.
    if not is_confirmed(einwilligung=einwilligung):
        return None

    return APIError(HTTPStatus.CONFLICT, Code.CONFIRMATION_EXISTS)


def find_retired_refusal(*, inactive_since: Any) -> APIError | None:
    """Why a retired referee takes no fresh link, or `None`: they would be asked to consent to a role nobody can give them."""

    if inactive_since is None:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.SCHIEDSRICHTER_RETIRED)


def find_missing_address_refusal(*, email: str) -> APIError | None:
    """Why there is nobody to send to, or `None`: a stored address the fold no longer canonicalises, stored before the rule moved."""

    # Refused here and not at the calling surface alone: a mint that wrote `sent_at` for a row
    # with no address would record a message that was never composed.
    try:
        league_address(email)
    except ValueError:
        return APIError(HTTPStatus.CONFLICT, Code.SCHIEDSRICHTER_NO_ADDRESS)

    return None


def _address_moves(*, stored: Mapping[str, Any], payload_email: str) -> bool:
    # Both the fold every payload stores, so one string is one mailbox.
    return payload_email != stored["kontakt"]["email"]


def save_moves_the_link(*, stored: Mapping[str, Any], payload_email: str) -> bool:
    """Whether a save retires the referee's link or mints a fresh one: an unanswered referee's address moving to another mailbox."""

    # A confirmed referee's address is never the save's to move.
    if is_confirmed(einwilligung=stored.get(EINWILLIGUNG_FIELD)):
        return False

    return _address_moves(stored=stored, payload_email=payload_email)


def find_confirmed_address_refusal(*, stored: Mapping[str, Any], payload_email: str) -> APIError | None:
    """`schiedsrichter_address_only_per_change`: a save moving a confirmed referee's address, which keys their sign-in."""

    if not is_confirmed(einwilligung=stored.get(EINWILLIGUNG_FIELD)) or not _address_moves(stored=stored, payload_email=payload_email):
        return None

    # Refused whole: landing the rest, an editor stale on the address would lose its other fields unseen.
    return APIError(HTTPStatus.CONFLICT, Code.SCHIEDSRICHTER_ADDRESS_ONLY_PER_CHANGE)


def compose_correction_update(
    *, stored: Mapping[str, Any], payload: Mapping[str, Any], payload_email: str, today: str
) -> tuple[dict[str, Any], bool]:
    """The save's update, and whether it owes a fresh consent link."""

    if not save_moves_the_link(stored=stored, payload_email=payload_email):
        return {"$set": dict(payload)}, False

    # The address is the league's typing now, so no club's card shows it before its referee answers.
    moved = {**payload, "entered_by_team_id": None}

    # A retired unconfirmed referee's new address is stored and mailed nothing, and their old link
    # goes, its mailbox replaced; the reactivation is what asks them.
    if stored.get("inactive_since") is not None:
        return {"$set": {**moved, TOKEN_HASHES_PATH: []}}, False

    # An unconfirmed referee's old link went to a mailbox nobody reads, and leaving it live is a
    # credential in the wrong inbox.
    return {"$set": {**moved, **compose_mint_update(today=today)}}, True


def owes_reactivation_mint(*, stored: Mapping[str, Any]) -> bool:
    """Whether bringing this referee back mints them a link: retired, unconfirmed, and holding an address a link can go to."""

    return (
        stored.get("inactive_since") is not None
        and not is_confirmed(einwilligung=stored.get(EINWILLIGUNG_FIELD))
        and find_missing_address_refusal(email=stored["kontakt"]["email"]) is None
    )


# What the link's view and its two answers read: an inclusion, since a base-tier caller holds the whole credential and
# the rest of the row must not reach them.
CONFIRMATION_FIELDS: Mapping[str, int] = {
    f"{EINWILLIGUNG_FIELD}.confirmed_at": 1,
    f"{CONFIRMATION_FIELD}.deadline": 1,
}

# What a fresh link is judged on, and the address it is mailed to.
INVITE_FIELDS: Mapping[str, int] = {
    "inactive_since": 1,
    "kontakt.email": 1,
    f"{EINWILLIGUNG_FIELD}.confirmed_at": 1,
}

# What a club's entry judges a row holding its address on.
HELD_ROW_FIELDS: Mapping[str, int] = {
    "team_id": 1,
    f"{EINWILLIGUNG_FIELD}.confirmed_at": 1,
    f"{CONFIRMATION_FIELD}.sent_at": 1,
    f"{CONFIRMATION_FIELD}.deadline": 1,
}


def build_club_schiedsrichter_filter(team_id: Any) -> Mapping[str, Any]:
    """The live referees tied to this club whom its card lists: each confirmed one, and each it entered itself before then."""

    # A row the league tied to the club before its referee answered holds only an address the club was never given, so
    # it waits for the answer.
    return {
        "team_id": team_id,
        "inactive_since": None,
        "$or": [{f"{EINWILLIGUNG_FIELD}.confirmed_at": {"$ne": None}}, {"entered_by_team_id": team_id}],
    }


def build_club_schiedsrichter_pipeline(team_id: Any) -> list[Mapping[str, Any]]:
    """Run on `schiedsrichter`: the club's card's referees in the administration's name order, each with what its row shows."""

    return [
        {"$match": build_club_schiedsrichter_filter(team_id)},
        # The address stands in for the name only on a row the filter admits unanswered, which the club entered itself.
        ADMIN_NAME_STAGE,
        {"$project": {"name": 1, f"{EINWILLIGUNG_FIELD}.confirmed_at": 1, f"{CONFIRMATION_FIELD}.deadline": 1, "schein_expires_on": 1}},
        ADMIN_NAME_ORDER,
    ]


def build_self_schiedsrichter_filter(*identifiers: str, schiedsrichter_id: Any = None) -> Mapping[str, Any]:
    """The referee rows of these addresses, retired ones included: a withdrawal reaches them too."""

    return {
        # Folded here, the form every referee record stores.
        "kontakt.email": {"$in": sorted({sign_in_identifier(identifier) for identifier in identifiers})},
        **({} if schiedsrichter_id is None else {"_id": schiedsrichter_id}),
    }


# The order the account read ranks a person's referee rows in.
SELF_SCHIEDSRICHTER_ORDER: Final[Mapping[str, int]] = {"_id": 1}


def build_self_saisons_pipeline(schiedsrichter_ids: Sequence[Any]) -> list[Mapping[str, Any]]:
    """Run on `spiele`: the seasons of every fixture booked to one of these referees, as a season button lists them, the newest first."""

    return [
        {"$match": {"schiedsrichter.schiedsrichter_id": {"$in": list(schiedsrichter_ids)}}},
        {"$group": {"_id": "$saison_id"}},
        {
            "$lookup": {
                "from": Collection.SAISONS,
                "localField": "_id",
                "foreignField": "_id",
                "pipeline": [{"$project": dict.fromkeys(SAISON_FRAME_FIELDS, 1)}],
                "as": "saison",
            }
        },
        {"$unwind": "$saison"},
        {"$replaceWith": "$saison"},
        {"$sort": dict(SAISON_FRAME_ORDER)},
    ]


# Where `build_self_spiele_pipeline` puts what it joins onto each fixture.
OWN_ROW_AS: Final = "spielbestaetigung"
OWN_ROW_JUNCTIONS_AS: Final = "junctions"
BERICHT_AS: Final = "spielbericht"


def build_self_spiele_pipeline(*, saison_id: str, schiedsrichter_ids: Sequence[Any]) -> list[Mapping[str, Any]]:
    """Run on `spiele`: the season's fixtures booked to one of these referees, in the draw's order, each with what the list shows and judges."""

    return [
        *build_spiele_pipeline(
            {"saison_id": saison_id, "schiedsrichter.schiedsrichter_id": {"$in": list(schiedsrichter_ids)}}, sort_by=[("spiel_nr", 1)]
        ),
        SPIELTAG_POSITION_LOOKUP,
        {
            "$lookup": {
                "from": Collection.SPIELBESTAETIGUNGEN,
                "let": {"saison_id": "$saison_id", "spiel_id": "$_id", "schiedsrichter_id": "$schiedsrichter.schiedsrichter_id"},
                "pipeline": [
                    {
                        "$match": {
                            "$expr": {
                                "$and": [
                                    {"$eq": ["$saison_id", "$$saison_id"]},
                                    {"$eq": ["$spiel_id", "$$spiel_id"]},
                                    {"$eq": ["$party.kind", "schiedsrichter"]},
                                    # The booked record's rows alone: a row of the address's other record asked about
                                    # a booking the fixture no longer holds.
                                    {"$eq": ["$party.schiedsrichter_id", "$$schiedsrichter_id"]},
                                ]
                            }
                        }
                    },
                    # The newest by `_id`, which the pass mints in order.
                    {"$sort": {"_id": -1}},
                    {"$limit": 1},
                    {"$project": dict(OWN_ROW_FIELDS)},
                    {
                        "$lookup": {
                            "from": Collection.SAISON_TEAMS,
                            "let": {"saison_id": "$saison_id", "team_ids": ["$ansetzung.team1_id", "$ansetzung.team2_id"]},
                            "pipeline": [
                                {"$match": {"$expr": {"$and": [{"$eq": ["$saison_id", "$$saison_id"]}, {"$in": ["$team_id", "$$team_ids"]}]}}},
                                {"$project": dict(JUDGED_JUNCTION_FIELDS)},
                            ],
                            "as": OWN_ROW_JUNCTIONS_AS,
                        }
                    },
                ],
                "as": OWN_ROW_AS,
            }
        },
        {
            "$lookup": {
                "from": Collection.SPIELBERICHTE,
                "localField": "_id",
                "foreignField": "spiel_id",
                "pipeline": [{"$project": {"_id": 0, "submitted_at": "$bericht.submitted_at"}}],
                "as": BERICHT_AS,
            }
        },
        SAISON_LOOKUP,
    ]


def compose_self_spiel(spiel: Mapping[str, Any], *, now: datetime) -> FLSchiedsrichterSpiel:
    """One fixture of `build_self_spiele_pipeline`'s as the referee's list shows it: as it stands, never as a row asked about it."""

    row = next(iter(spiel[OWN_ROW_AS]), None)
    bericht = next(iter(spiel[BERICHT_AS]), None)
    # One row: a fixture's season always stands, and the read joins it by its id.
    [saison] = spiel[SAISON_AS]
    # A club out by the fixture's day ends the booking, as the pass's notice told the referee.
    officiates = not austritt_ends_the_booking(spiel)
    # As the report's own read judges its form open.
    reportable = officiates and takes_a_bericht(spiel, now=now) and saison["status"] != "past"
    submitted_at = None if bericht is None else bericht.get("submitted_at")

    # The joined fixture whole, as the club's list validates it, the model serving what the public reads serve of it.
    return FLSchiedsrichterSpiel.model_validate(
        {
            **spiel,
            **spieltag_of(spiel),
            "spielbestaetigung_id": None if row is None else row["_id"],
            "state": None
            if row is None
            else schiedsrichter_state_of(
                spielbestaetigung_raw=row, ansetzung_state=AnsetzungState(spiel=spiel, junctions=row[OWN_ROW_JUNCTIONS_AS]), now=now
            ),
            "officiates": officiates,
            "past": is_played(date=spiel.get("date"), time=spiel.get("time"), now=now),
            "submitted_at": submitted_at,
            "reportable": reportable,
            "bericht_owed": owes_a_bericht(reportable=reportable, submitted_at=submitted_at, sonderereignis=spiel.get("sonderereignis")),
        }
    )


def owes_a_bericht(*, reportable: bool, submitted_at: datetime | None, sonderereignis: str | None) -> bool:
    """Whether the referee owes the fixture's report: one it takes now and none sent, on a fixture that kept its slot."""

    # An abandoned one included, which used the ground and the referee: a no-show used neither, so its report stays open
    # to write and nobody owes it.
    return reportable and submitted_at is None and sonderereignis in SONDEREREIGNIS_KEEPING_ITS_SLOT
