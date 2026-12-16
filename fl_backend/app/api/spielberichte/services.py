from collections.abc import Iterable, Mapping, Sequence
from datetime import datetime
from http import HTTPStatus
from typing import Any, Final, Literal, NamedTuple, TypeIs, get_args

from bson import ObjectId

from app.api.spielberichte.schemas import (
    FLSpielberichtBericht,
    FLSpielberichtBerichtPayload,
    FLSpielberichtPublic,
    FLSpielberichtSpieler,
    FLSpielberichtState,
    FLSpielberichtVorschlag,
)
from app.api.spielbestaetigungen.services import austritt_ends_the_booking
from app.api.spiele.schemas import (
    SONDEREREIGNIS_NO_SHOW,
    SONDEREREIGNIS_SPIELVERLUST,
    SONDEREREIGNIS_WITHOUT_AN_ERGEBNIS,
    FLSpielElfmeterschiessen,
    is_played,
    team_id_of,
)
from app.api.spieler.services import PUBLIC_PERSON
from app.core import clock
from app.core.codes import Code
from app.core.collections import Collection
from app.core.crud import VERSION_FIELD, refuse, refuse_faults
from app.core.exceptions import APIError, FieldFault
from app.shared.schemas.bounds import BERICHT_REMINDER_DAYS, BERICHT_REMINDER_END_DAYS
from app.shared.schemas.literals import SIDES, FLSpielSide

# What the report's judges and its form read off the fixture, each side with its name joined; no money, no notice.
SPIEL_FIELDS: Final[Mapping[str, int]] = {
    "_id": 1,
    "saison_id": 1,
    "saison_phase": 1,
    "spiel_nr": 1,
    "date": 1,
    "time": 1,
    "team1": 1,
    "team2": 1,
    "schiedsrichter.schiedsrichter_id": 1,
    "sonderereignis": 1,
    "ergebnis": 1,
    "elfmeterschiessen": 1,
    # The ground the form's lead names, never its rent.
    **dict.fromkeys(("spielort.spielort_id", "spielort.name", "spielort.maps_query"), 1),
}


class BerichtContext(NamedTuple):
    """What one report is judged against: the fixture, both clubs' squad rows of the season, and what it reads of the season."""

    spiel: Mapping[str, Any]
    # Every squad row of the two clubs in the season, ausgetragen ones too, each joined to its pupil's names.
    kader: Sequence[Mapping[str, Any]]
    saison_status: str
    elfmeterschiessen_in_gruppenphase: bool


def build_bericht_kader_pipeline(*, saison_id: str, team_ids: Sequence[ObjectId]) -> list[Mapping[str, Any]]:
    """Every squad row of the clubs in the season, live and ausgetragen alike, joined to its pupil's two names and nothing else."""

    return [
        {"$match": {"saison_id": saison_id, "team_id": {"$in": list(team_ids)}}},
        {
            "$lookup": {
                "from": Collection.SPIELER,
                "localField": "spieler_id",
                "foreignField": "_id",
                # An allow-list inside the join: the person row holds an address.
                "pipeline": [{"$project": {"_id": 0, "first_name": 1, "last_name": 1}}],
                "as": "person",
            }
        },
        # Strict, as the squad's own read is: the erasure removes a person's squad rows before the person.
        {"$unwind": "$person"},
        {
            "$project": {
                "_id": 0,
                "spieler_id": 1,
                "team_id": 1,
                # Each a key every row is written with, null where unset, which the read model requires.
                "first_name": "$person.first_name",
                "last_name": "$person.last_name",
                "nummer": 1,
                "inactive_since": 1,
            }
        },
        {"$sort": {"last_name": 1, "first_name": 1, "spieler_id": 1}},
    ]


def build_submitted_pipeline(*, saison_id: str, spiel_fields: Mapping[str, int]) -> list[Mapping[str, Any]]:
    """A season's reports, each joined to `spiel_fields` of its fixture."""

    return [
        {"$match": {"saison_id": saison_id}},
        {
            "$lookup": {
                "from": Collection.SPIELE,
                "localField": "spiel_id",
                "foreignField": "_id",
                "pipeline": [{"$project": {"_id": 0, **spiel_fields}}],
                "as": "spiel",
            }
        },
        {"$unwind": "$spiel"},
    ]


# The fixture's fields `bericht_state_of` reads.
STATE_SPIEL_FIELDS: Final[Mapping[str, int]] = {
    "team1.team_id": 1,
    "team1.tore": 1,
    "team2.team_id": 1,
    "team2.tore": 1,
    "ergebnis": 1,
    "sonderereignis": 1,
    "elfmeterschiessen": 1,
}


def build_state_pipeline(*, saison_id: str) -> list[Mapping[str, Any]]:
    """A season's reports, each beside its fixture's result fields."""

    return [
        *build_submitted_pipeline(saison_id=saison_id, spiel_fields=STATE_SPIEL_FIELDS),
        {"$project": {"_id": 0, "spiel_id": 1, "bericht": 1, "spiel": 1}},
    ]


def sides_of(spiel_raw: Mapping[str, Any]) -> dict[FLSpielSide, ObjectId | None]:
    """The clubs the fixture fields now, as a report's `sides` stores them."""

    return {side: team_id_of(spiel_raw, side) for side in SIDES}


def sides_changed(saved: Mapping[str, Any], spiel_raw: Mapping[str, Any]) -> frozenset[FLSpielSide]:
    """The sides on which the fixture fields another club than the report's last write found there."""

    current = sides_of(spiel_raw)

    return frozenset(side for side in SIDES if saved[side] != current[side])


def live_kader(context: BerichtContext, side: FLSpielSide) -> list[Mapping[str, Any]]:
    """That side's live squad: an open knockout slot fields nobody."""

    team_id = team_id_of(context.spiel, side)

    return [row for row in context.kader if team_id is not None and row["team_id"] == team_id and row["inactive_since"] is None]


def named_ids_of(bericht: Mapping[str, Any] | FLSpielberichtBerichtPayload | None) -> dict[FLSpielSide, set[ObjectId]]:
    """Every pupil a block names, per side; an entry naming nobody is no id."""

    named: dict[FLSpielSide, set[ObjectId]] = {side: set() for side in SIDES}
    if bericht is None:
        return named

    raw = (
        bericht.model_dump(context={"keep_oid": True}, include={"scorers", "cards"})
        if isinstance(bericht, FLSpielberichtBerichtPayload)
        else bericht
    )
    for entry in [*raw["scorers"], *raw["cards"]]:
        if entry["spieler_id"] is not None:
            named[entry["side"]].add(entry["spieler_id"])

    return named


def newly_named(
    payload: FLSpielberichtBerichtPayload, saved: Mapping[str, Any] | None, spiel_raw: Mapping[str, Any]
) -> dict[FLSpielSide, set[ObjectId]]:
    """The pupils this write names that the stored block did not name on that side, the only ones judged against the squad."""

    stored = named_ids_of(saved)
    # A side fielding another club since keeps none: its stored pupils played for the club that left it.
    for side in set() if saved is None else sides_changed(saved["sides"], spiel_raw):
        stored[side] = set()

    # Only the newly named, so a correction keeps a scorer ausgetragen or erased since the match.
    return {side: ids - stored[side] for side, ids in named_ids_of(payload).items()}


def find_not_refereed_refusal(*, spiel_raw: Mapping[str, Any], schiedsrichter_ids: Iterable[ObjectId]) -> APIError | None:
    """`bericht_not_officiated` unless the writer is the fixture's booked referee and no club's exit has ended the booking."""

    booked = (spiel_raw.get("schiedsrichter") or {}).get("schiedsrichter_id")
    if booked is not None and booked in set(schiedsrichter_ids) and not austritt_ends_the_booking(spiel_raw):
        return None

    return APIError(HTTPStatus.FORBIDDEN, Code.BERICHT_NOT_OFFICIATED)


def is_cancelled(*, sonderereignis: str | None) -> bool:
    return sonderereignis in SONDEREREIGNIS_WITHOUT_AN_ERGEBNIS


def find_not_played_refusal(*, date: str | None, time: str | None, now: datetime) -> APIError | None:
    """`bericht_not_played`: a report follows the kick-off; the kick-off passing, or a date or time corrected, lifts it."""

    if is_played(date=date, time=time, now=now):
        return None

    return APIError(HTTPStatus.CONFLICT, Code.BERICHT_NOT_PLAYED)


def find_cancelled_refusal(*, sonderereignis: str | None) -> APIError | None:
    """`bericht_cancelled`: a fixture called off or struck out took no place to report on."""

    if not is_cancelled(sonderereignis=sonderereignis):
        return None

    return APIError(HTTPStatus.CONFLICT, Code.BERICHT_CANCELLED)


def find_elfmeter_in_gruppe_refusal(*, context: BerichtContext, payload: FLSpielberichtBerichtPayload) -> APIError | None:
    """`bericht_elfmeter_in_the_gruppe`: where a group draw stands the fixture keeps no shoot-out, so a proposal could never read adopted."""

    if context.spiel["saison_phase"] != "gruppenphase" or context.elfmeterschiessen_in_gruppenphase:
        return None
    if payload.ergebnis_vorschlag.elfmeterschiessen is None:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.BERICHT_ELFMETER_IN_THE_GRUPPE)


def find_missing_elfmeterschiessen_refusal(*, context: BerichtContext, payload: FLSpielberichtBerichtPayload) -> tuple[FieldFault, ...]:
    """A fault on each shoot-out box where a level group result stating no event proposes no shoot-out, or none.

    An abandonment's result is the committee's to decide, and a no-show's goals are the league's to compose.
    """

    if context.spiel["saison_phase"] != "gruppenphase" or not context.elfmeterschiessen_in_gruppenphase:
        return ()

    proposed = payload.proposed()
    if proposed.sonderereignis is not None or proposed.elfmeterschiessen is not None or proposed.team1_tore != proposed.team2_tore:
        return ()

    return tuple(
        FieldFault(
            path=("bericht", "ergebnis_vorschlag", "elfmeterschiessen", side),
            code=Code.PAYLOAD_REFUSED,
            status=HTTPStatus.UNPROCESSABLE_CONTENT,
        )
        for side in SIDES
    )


def takes_a_bericht(spiel_raw: Mapping[str, Any], *, now: datetime) -> bool:
    """Whether the fixture takes a report at `now`, as `bericht_not_played` and `bericht_cancelled` judge a write, refusing nothing."""

    return is_played(date=spiel_raw.get("date"), time=spiel_raw.get("time"), now=now) and not is_cancelled(
        sonderereignis=spiel_raw.get("sonderereignis")
    )


def bericht_reminder_until(*, date: str, time: str, now: datetime) -> datetime | None:
    """The end of the window a missing report's one reminder is owed in, `None` while `now` lies outside it."""

    opens_at, ends_at = (
        clock.german_instant(clock.days_after(day=date, days=days), time) for days in (BERICHT_REMINDER_DAYS, BERICHT_REMINDER_END_DAYS)
    )

    return ends_at if opens_at <= now < ends_at else None


def build_bericht_reminder_filter(*, saison_id: str, today: str) -> dict[str, Any]:
    """The season's booked fixtures the report reminder's window can hold, a narrowing `bericht_reminder_until` decides within."""

    return {
        "saison_id": saison_id,
        "date": {
            "$gte": clock.days_after(day=today, days=-BERICHT_REMINDER_END_DAYS),
            "$lte": clock.days_after(day=today, days=-BERICHT_REMINDER_DAYS),
        },
        "time": {"$ne": None},
        "team1": {"$ne": None},
        "team2": {"$ne": None},
        "schiedsrichter.schiedsrichter_id": {"$ne": None},
    }


def kader_is_open(context: BerichtContext, *, now: datetime) -> bool:
    """Whether the referee's form serves both squads to pick from: while the fixture takes a report and its season runs."""

    return takes_a_bericht(context.spiel, now=now) and context.saison_status != "past"


def find_not_in_kader_refusal(*, context: BerichtContext, new: Mapping[FLSpielSide, set[ObjectId]]) -> APIError | None:
    """`spieler_not_in_kader`, naming no entry, where a pupil newly named on a side is not in that side's live squad of the season."""

    for side in SIDES:
        kader = {row["spieler_id"] for row in live_kader(context, side)}
        if not new[side] <= kader:
            return APIError(HTTPStatus.CONFLICT, Code.SPIELER_NOT_IN_KADER)

    return None


def count_nameless(saved: Mapping[str, Any] | None) -> int:
    """How many of the stored block's goals name nobody."""

    return 0 if saved is None else sum(tor["spieler_id"] is None for tor in saved["scorers"])


def find_nameless_refusal(*, payload: FLSpielberichtBerichtPayload, nameless: int) -> tuple[FieldFault, ...]:
    """`spieler_not_in_kader` on each goal naming nobody past the `nameless` ones the stored block holds."""

    # Kept rather than refused, so a referee can still correct a report whose scorer an erasure took.
    nobody = [index for index, tor in enumerate(payload.scorers) if tor.spieler_id is None]

    return tuple(
        FieldFault(path=("bericht", "scorers", index, "spieler_id"), code=Code.SPIELER_NOT_IN_KADER, status=HTTPStatus.CONFLICT)
        for index in nobody[nameless:]
    )


def judge_bericht(
    *,
    context: BerichtContext,
    payload: FLSpielberichtBerichtPayload,
    new: Mapping[FLSpielSide, set[ObjectId]],
    nameless: int,
    now: datetime,
) -> None:
    """Every refusal the report's write asks inside its transaction, in order."""

    refuse(find_not_played_refusal(date=context.spiel.get("date"), time=context.spiel.get("time"), now=now))
    refuse(find_cancelled_refusal(sonderereignis=context.spiel.get("sonderereignis")))
    refuse(find_elfmeter_in_gruppe_refusal(context=context, payload=payload))
    refuse(find_not_in_kader_refusal(context=context, new=new))
    refuse_faults(
        find_nameless_refusal(payload=payload, nameless=nameless), find_missing_elfmeterschiessen_refusal(context=context, payload=payload)
    )


def vorschlag_matches(vorschlag: FLSpielberichtVorschlag, spiel_raw: Mapping[str, Any]) -> bool:
    """Whether the stored result is what the proposal proposes, a no-show by its event alone, since its goals are the forfeit's."""

    if vorschlag.sonderereignis in SONDEREREIGNIS_NO_SHOW:
        return spiel_raw.get("sonderereignis") == vorschlag.sonderereignis

    tore = tuple((spiel_raw.get(side) or {}).get("tore") for side in SIDES)
    if tore != (vorschlag.team1_tore, vorschlag.team2_tore) or spiel_raw.get("sonderereignis") != vorschlag.sonderereignis:
        return False

    # A level match that went to a shoot-out keeps it, so one saved without the proposed shoot-out is not the proposal.
    saved = spiel_raw.get("elfmeterschiessen")

    return (None if saved is None else FLSpielElfmeterschiessen.model_validate(saved)) == vorschlag.elfmeterschiessen


type FLSpielberichtOpenState = Literal["proposed", "differing", "sides_changed"]

BERICHT_OPEN_STATES: Final[frozenset[FLSpielberichtOpenState]] = frozenset(get_args(FLSpielberichtOpenState.__value__))


def is_open(state: FLSpielberichtState) -> TypeIs[FLSpielberichtOpenState]:
    """Whether a report in `state` awaits the administrator."""

    return state in BERICHT_OPEN_STATES


def bericht_state_of(bericht: FLSpielberichtBericht, spiel_raw: Mapping[str, Any]) -> FLSpielberichtState:
    """The state a report reads in, from the fixture and the administrator's decision on it."""

    if is_cancelled(sonderereignis=spiel_raw.get("sonderereignis")):
        return "cancelled"

    if spiel_raw.get("sonderereignis") in SONDEREREIGNIS_SPIELVERLUST:
        return "awarded"

    # Ahead of every comparison of the result: a proposal by side is about the clubs its last write found, and read
    # against another club's result it would credit that club.
    if sides_changed(dict(bericht.sides), spiel_raw):
        return "sides_changed"

    if spiel_raw.get("ergebnis") is None:
        return "proposed"

    if not vorschlag_matches(bericht.ergebnis_vorschlag, spiel_raw):
        return "set_aside" if bericht.adopted else "differing"

    # Awaiting only its adoption, which the match editor still offers: read as differing, a proposal the fields already
    # hold could never be adopted, and its cards would never be published.
    return "adopted" if bericht.adopted else "proposed"


def compose_view(
    context: BerichtContext, *, kader_open: bool, named: Sequence[FLSpielberichtSpieler], document: Mapping[str, Any] | None
) -> dict[str, Any]:
    """What the referee's form reads: the fixture, the live squads while `kader_open`, and the stored block."""

    spiel = context.spiel
    bericht = None if document is None else document["bericht"]

    def team(side: FLSpielSide) -> dict[str, Any] | None:
        team_field = spiel.get(side)
        return None if team_field is None else {key: team_field[key] for key in ("team_id", "name", "shorthand")}

    return {
        "spiel": {
            "spiel_id": spiel["_id"],
            "saison_id": spiel["saison_id"],
            "saison_phase": spiel["saison_phase"],
            "date": spiel.get("date"),
            "time": spiel.get("time"),
            "team1": team("team1"),
            "team2": team("team2"),
            # Absent rather than null where the projection met a fixture without a ground.
            "spielort": spiel.get("spielort"),
            "sonderereignis": spiel.get("sonderereignis"),
        },
        "kader": {side: live_kader(context, side) if kader_open else [] for side in SIDES},
        "named": named,
        "bericht": bericht,
        # Served rather than re-derived by the forms, which mark these sides' entries and offer none of their old pupils.
        "sides_changed": [] if bericht is None else sorted(sides_changed(bericht["sides"], spiel)),
        "version": None if document is None else document[VERSION_FIELD],
        "elfmeterschiessen_in_gruppenphase": context.elfmeterschiessen_in_gruppenphase,
    }


def content_of(payload: FLSpielberichtBerichtPayload) -> dict[str, Any]:
    """What a write stores of its payload: the entries and the remarks as sent, the proposal with the two counts they credit."""

    return {
        **payload.model_dump(context={"keep_oid": True}, exclude={"ergebnis_vorschlag"}),
        "ergebnis_vorschlag": payload.proposed().model_dump(),
    }


def bericht_unchanged(payload: FLSpielberichtBerichtPayload, saved: Mapping[str, Any], sides: Mapping[FLSpielSide, ObjectId | None]) -> bool:
    """Whether the stored block already says what the payload says, for the clubs `sides` names, so a save of it writes nothing."""

    return saved.get("sides") == sides and all(saved.get(key) == value for key, value in content_of(payload).items())


def compose_new_bericht(
    payload: FLSpielberichtBerichtPayload, *, sides: Mapping[FLSpielSide, ObjectId | None], now: datetime
) -> dict[str, Any]:
    """The block's first write, which nobody has adopted."""

    return {**content_of(payload), "sides": dict(sides), "submitted_at": now, "adopted": False}


def compose_bericht_update(payload: FLSpielberichtBerichtPayload, *, sides: Mapping[FLSpielSide, ObjectId | None]) -> dict[str, Any]:
    """A later write of the block: the content replaced, when it was first sent kept, and the adoption cleared with it."""

    return {
        "$set": {f"bericht.{key}": value for key, value in content_of(payload).items()}
        | {"bericht.sides": dict(sides), "bericht.adopted": False}
    }


def build_saison_spielbericht_texts_filter(saison_id: str) -> Mapping[str, Any]:
    """This season's reports still holding remarks, the one text the strip takes, so a season stripped already is written nothing."""

    return {"saison_id": saison_id, "bericht.remarks": {"$type": "string"}}


_NAMED_IDS_AS = "named_ids"
PUBLIC_PERSONS_AS = "persons"


def build_public_bericht_pipeline(spiel_id: ObjectId) -> list[Mapping[str, Any]]:
    """One match's report with every pupil it names, masked as the base tier serves them."""

    named = ["$bericht.scorers.spieler_id", "$bericht.cards.spieler_id"]

    return [
        {"$match": {"spiel_id": spiel_id}},
        # The whole block, which the adoption is judged on; `FLSpielberichtPublic` is the allow-list, and serves no
        # remarks.
        {"$project": {"bericht": 1, _NAMED_IDS_AS: {"$setUnion": named}}},
        {
            "$lookup": {
                "from": Collection.SPIELER,
                "localField": _NAMED_IDS_AS,
                "foreignField": "_id",
                # Masked at the join, so no consent record and no withheld name leaves the database.
                "pipeline": [{"$project": {"_id": 1, **PUBLIC_PERSON}}],
                "as": PUBLIC_PERSONS_AS,
            }
        },
    ]


def _minute_order(minute: str) -> tuple[int, int]:
    """A report's minute as the DFB writes it, `45+2` after `45` and before `46`."""

    played, _, stoppage = minute.partition("+")

    return int(played), int(stoppage or 0)


def compose_public_bericht(document: Mapping[str, Any], spiel_raw: Mapping[str, Any]) -> FLSpielberichtPublic:
    """What the public reads of one report, from `build_public_bericht_pipeline`'s document and the fixture.

    The scorers and the cards only while the report reads `adopted` (`bericht_state_of`): before the
    administrator adopts it, and after a correction made since, it is content nobody approved.
    """

    persons = {person["_id"]: person for person in document.get(PUBLIC_PERSONS_AS, [])}

    def spieler(spieler_id: ObjectId | None) -> dict[str, Any]:
        # A null forename is the mask's answer for a withheld name, and an entry naming nobody joins no person.
        person = persons.get(spieler_id, {})
        named = person.get("first_name") is not None

        return {"first_name": person["first_name"] if named else None, "last_name": person.get("last_name") if named else None}

    bericht_raw = document["bericht"]
    adopted = bericht_state_of(FLSpielberichtBericht.model_validate(bericht_raw), spiel_raw) == "adopted"
    gated = bericht_raw if adopted else None

    return FLSpielberichtPublic.model_validate(
        {
            "scorers": None
            if gated is None
            else [
                {
                    "side": tor["side"],
                    "minute": tor["minute"],
                    "eigentor": tor["eigentor"],
                    "spieler": spieler(tor["spieler_id"]),
                }
                for tor in sorted(gated["scorers"], key=lambda tor: _minute_order(tor["minute"]))
            ],
            "cards": None
            if gated is None
            else [
                {
                    "side": card["side"],
                    "minute": card["minute"],
                    "colour": card["colour"],
                    "spieler": spieler(card["spieler_id"]),
                }
                for card in sorted(gated["cards"], key=lambda card: _minute_order(card["minute"]))
            ],
        }
    )
