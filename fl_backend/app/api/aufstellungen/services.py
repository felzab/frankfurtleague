"""A line-up's marks, the judgements of its save, the squad it picks from and its public read."""

from collections.abc import Mapping, Sequence
from datetime import datetime, timedelta
from http import HTTPStatus
from typing import Any, Final

from bson import ObjectId

from app.api.aufstellungen.schemas import (
    FLAufstellungenPublic,
    FLAufstellungEntry,
    FLAufstellungLast,
    FLAufstellungLastEntry,
    FLAufstellungMarks,
    FLAufstellungPhase,
)
from app.api.spiele.schemas import team_id_of
from app.api.spieler.services import PUBLIC_PICTURED_PERSON
from app.core import clock
from app.core.codes import Code
from app.core.collections import Collection
from app.core.crud import refuse, refuse_faults
from app.core.exceptions import APIError, FieldFault
from app.shared.schemas.bounds import AUFSTELLUNG_DUE_DAYS, AUFSTELLUNG_LOCK_HOURS, AUFSTELLUNG_REMINDER_DAYS, AUFSTELLUNG_STARTERS_MAX
from app.shared.schemas.literals import SIDES, FLSpielSide

_LOCK_BEFORE: Final = timedelta(hours=AUFSTELLUNG_LOCK_HOURS)


def _at_anpfiff_time(date: str, time: str, *, days_back: int) -> datetime:
    """The UTC instant `days_back` days before the fixture's day, at its kick-off's clock time in Berlin."""

    # Counted back on the naive wall time and converted once, so a mark across a clock change keeps the kick-off's hour:
    # the day before a Sunday 16:00 kick-off is Saturday 16:00, on the night summer time ends too.
    wall_day = clock.days_after(day=date, days=-days_back)

    return clock.german_instant(wall_day, time)


def aufstellung_marks(*, date: str | None, time: str | None, stored: bool, now: datetime) -> FLAufstellungMarks | None:
    """Whether a line-up is stored, the phase the clock puts it in at `now`, and the instants it is due and locks at.

    None for a fixture holding no day or no hour, which owes no line-up and takes none. `open` runs up to the due mark,
    `overdue` from it up to the lock, `locked` from the lock on: each mark belongs to the phase it opens.
    """

    if date is None or time is None:
        return None

    due_at = _at_anpfiff_time(date, time, days_back=AUFSTELLUNG_DUE_DAYS)
    # The lock in real hours, counted on the UTC instant, where subtraction is never wall time.
    locks_at = _at_anpfiff_time(date, time, days_back=0) - _LOCK_BEFORE
    phase: FLAufstellungPhase = "open" if now < due_at else "overdue" if now < locks_at else "locked"

    return FLAufstellungMarks(stored=stored, phase=phase, due_at=due_at, locks_at=locks_at)


def aufstellung_reminder_owed(*, date: str | None, time: str | None, now: datetime) -> bool:
    """Whether `now` lies in the window a team holding no line-up is owed its one reminder: from its mark up to the due mark."""

    if date is None or time is None:
        return False

    return (
        _at_anpfiff_time(date, time, days_back=AUFSTELLUNG_REMINDER_DAYS) <= now < _at_anpfiff_time(date, time, days_back=AUFSTELLUNG_DUE_DAYS)
    )


def build_aufstellung_reminder_filter(*, saison_id: str, today: str) -> dict[str, Any]:
    """The season's fixtures whose kick-off the line-up reminder's window can hold, a narrowing `aufstellung_reminder_owed` decides within."""

    return {
        "saison_id": saison_id,
        "date": {"$gte": today, "$lte": clock.days_after(day=today, days=AUFSTELLUNG_REMINDER_DAYS)},
        "time": {"$ne": None},
        "team1": {"$ne": None},
        "team2": {"$ne": None},
        "ergebnis": None,
        "sonderereignis": None,
    }


def aufstellung_reminder_key(*, spiel_id: Any, team_id: Any, seat: str) -> str:
    """The key of a club's line-up reminder for a fixture to one seat's mailbox: any seat's stored is the club reminded."""

    # No line-up document exists to stamp, so the outbox row, kept far past the window, holds the reminder to one.
    return f"aufstellung/{spiel_id}/{team_id}/{seat}"


def find_undated_refusal(marks: FLAufstellungMarks | None) -> APIError | None:
    """`aufstellung_spiel_undated`: a fixture holding no day or no hour owes no line-up and takes none, from anybody."""

    if marks is not None:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.AUFSTELLUNG_SPIEL_UNDATED)


def find_locked_refusal(marks: FLAufstellungMarks | None) -> APIError | None:
    """`aufstellung_locked`: from the lock the line-up is the administration's, refused to a seat alone and never for being due or overdue."""

    if marks is None or marks.phase != "locked":
        return None

    return APIError(HTTPStatus.CONFLICT, Code.AUFSTELLUNG_LOCKED)


def judge_the_anpfiff(marks: FLAufstellungMarks | None, *, locks: bool) -> None:
    """The fixture's clock, as a save asks it inside its transaction: `locks` for a seat's save alone."""

    refuse(find_undated_refusal(marks))
    if locks:
        refuse(find_locked_refusal(marks))


def aufstellung_stands(saved: Mapping[str, Any] | None) -> bool:
    """Whether the club's stored line-up holds an entry, so one emptied by its club or by an erasure stays due."""

    return saved is not None and bool(saved["spieler"])


def count_nameless(saved: Mapping[str, Any] | None) -> int:
    """How many of the stored line-up's entries name nobody, the most a save may send."""

    return 0 if saved is None else sum(entry["spieler_id"] is None for entry in saved["spieler"])


def newly_named(entries: Sequence[FLAufstellungEntry], saved: Mapping[str, Any] | None) -> set[ObjectId]:
    """The pupils this save names that the stored line-up did not, the only ones judged against the squad, so one ausgetragen since stays."""

    stored = set() if saved is None else {entry["spieler_id"] for entry in saved["spieler"] if entry["spieler_id"] is not None}

    return {entry.spieler_id for entry in entries if entry.spieler_id is not None} - stored


def find_not_in_kader_refusal(
    *, entries: Sequence[FLAufstellungEntry], new: set[ObjectId], nameless: int, kader: Sequence[Mapping[str, Any]]
) -> tuple[FieldFault, ...]:
    """`spieler_not_in_kader`: a pupil newly named is in the club's live squad, and an entry naming nobody is one the line-up holds."""

    live = {row["spieler_id"] for row in kader if row["inactive_since"] is None}
    # A save keeps at most the `nameless` stored entries naming nobody, since only an erasure makes one.
    nobody = [index for index, entry in enumerate(entries) if entry.spieler_id is None]
    return tuple(
        FieldFault(path=("spieler", index, "spieler_id"), code=Code.SPIELER_NOT_IN_KADER, status=HTTPStatus.CONFLICT)
        for index, entry in enumerate(entries)
        if entry.spieler_id in new - live or index in nobody[nameless:]
    )


def find_nominee_refusal(*, entries: Sequence[FLAufstellungEntry], kader: Sequence[Mapping[str, Any]]) -> FieldFault | None:
    """`aufstellung_nominee_without_shortage`: a line-up names nominees only into the gap its regular players leave below eleven."""

    # A pupil holding no squad row of the club, and an entry naming nobody, count as regular players: only a row says who
    # was nominated late.
    nominees = {row["spieler_id"] for row in kader if row["is_nachnominiert"]}
    named_nominees = sum(entry.spieler_id in nominees for entry in entries)
    regular = len(entries) - named_nominees
    if named_nominees <= max(0, AUFSTELLUNG_STARTERS_MAX - regular):
        return None

    # The bound on the list, so the screen words the eleven from the server rather than a copied figure.
    return FieldFault(
        path=("spieler",), code=Code.AUFSTELLUNG_NOMINEE_WITHOUT_SHORTAGE, status=HTTPStatus.CONFLICT, bounds={"max": AUFSTELLUNG_STARTERS_MAX}
    )


def judge_the_names(*, entries: Sequence[FLAufstellungEntry], new: set[ObjectId], nameless: int, kader: Sequence[Mapping[str, Any]]) -> None:
    """Every box the line-up's names are refused on, in one answer."""

    refuse_faults(
        find_not_in_kader_refusal(entries=entries, new=new, nameless=nameless, kader=kader), find_nominee_refusal(entries=entries, kader=kader)
    )


_NUMMER_ORDER = "nummer_order"
_UNNUMBERED = "unnumbered"


def build_aufstellung_kader_pipeline(*, saison_id: str, team_id: ObjectId) -> list[Mapping[str, Any]]:
    """Every squad row of one club in one season, live and ausgetragen alike, with its pupil's two names, in shirt-number order."""

    return [
        {"$match": {"saison_id": saison_id, "team_id": team_id}},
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
                "first_name": "$person.first_name",
                "last_name": "$person.last_name",
                "nummer": 1,
                "position": 1,
                "rolle": 1,
                "is_nachnominiert": 1,
                "inactive_since": 1,
                # The number as the shirt reads it, so `7` comes before `10`; null for a row holding none.
                _NUMMER_ORDER: {"$convert": {"input": "$nummer", "to": "int", "onError": None, "onNull": None}},
            }
        },
        # A null sorts ahead of every number, so the rows holding none are put after the numbered ones.
        {"$set": {_UNNUMBERED: {"$eq": [f"${_NUMMER_ORDER}", None]}}},
        {"$sort": {_UNNUMBERED: 1, _NUMMER_ORDER: 1, "last_name": 1, "first_name": 1, "spieler_id": 1}},
        {"$unset": [_NUMMER_ORDER, _UNNUMBERED]},
    ]


_KICK_OFF_AS = "kick_off"


def build_last_aufstellung_pipeline(*, saison_id: str, team_id: ObjectId, spiel_id: ObjectId, date: str, time: str) -> list[Mapping[str, Any]]:
    """The club's latest other line-up of the season naming a starter, whose fixture kicks off before `date` at `time`."""

    return [
        {
            "$match": {
                "saison_id": saison_id,
                "team_id": team_id,
                "spiel_id": {"$ne": spiel_id},
                "spieler": {"$elemMatch": {"starts": True, "spieler_id": {"$ne": None}}},
            }
        },
        {
            "$lookup": {
                "from": Collection.SPIELE,
                "localField": "spiel_id",
                "foreignField": "_id",
                "pipeline": [{"$project": {"_id": 0, "date": 1, "time": 1}}],
                "as": _KICK_OFF_AS,
            }
        },
        {"$unwind": f"${_KICK_OFF_AS}"},
        # A string bound matches strings alone, so a fixture undated since its line-up was stored never counts as earlier.
        {
            "$match": {
                "$or": [
                    {f"{_KICK_OFF_AS}.date": {"$lt": date}},
                    {f"{_KICK_OFF_AS}.date": date, f"{_KICK_OFF_AS}.time": {"$lt": time}},
                ]
            }
        },
        {"$sort": {f"{_KICK_OFF_AS}.date": -1, f"{_KICK_OFF_AS}.time": -1, "_id": -1}},
        {"$limit": 1},
        {"$project": {"_id": 0, "formation": 1, "spieler": 1}},
    ]


def compose_last_aufstellung(last: Mapping[str, Any] | None) -> FLAufstellungLast | None:
    """The last line-up's formation, its named starters' spots and its named bench, its nameless entries left out."""

    if last is None:
        return None

    named = [entry for entry in last["spieler"] if entry["spieler_id"] is not None]
    return FLAufstellungLast(
        formation=last["formation"],
        spieler=[FLAufstellungLastEntry(spieler_id=entry["spieler_id"], slot=entry["slot"]) for entry in named if entry["starts"]],
        bank=[entry["spieler_id"] for entry in named if not entry["starts"]],
    )


PUBLIC_AUFSTELLUNGEN_AS = "aufstellungen_rows"


def public_aufstellungen_lookup() -> Mapping[str, Any]:
    """The line-ups of the clubs a fixture fields now, with their squad rows, each pupil through `PUBLIC_PICTURED_PERSON` at the join."""

    return {
        "$lookup": {
            "from": Collection.AUFSTELLUNGEN,
            "localField": "_id",
            "foreignField": "spiel_id",
            # Each side's club as the fixture's own join left it, null on an open knockout slot, which no line-up names.
            "let": {"fielded": ["$team1.team_id", "$team2.team_id"]},
            "pipeline": [
                # By club, never by side, since a club a knockout correction replaced keeps a line-up no side then joins.
                {"$match": {"$expr": {"$in": ["$team_id", "$$fielded"]}}},
                {
                    "$lookup": {
                        "from": Collection.SPIELER,
                        "localField": "spieler.spieler_id",
                        "foreignField": "_id",
                        "pipeline": PUBLIC_PICTURED_PERSON,
                        "as": "persons",
                    }
                },
                {
                    "$lookup": {
                        "from": Collection.SAISON_SPIELER,
                        "localField": "spieler.spieler_id",
                        "foreignField": "spieler_id",
                        "let": {"saison_id": "$saison_id", "team_id": "$team_id"},
                        "pipeline": [
                            {"$match": {"$expr": {"$and": [{"$eq": ["$saison_id", "$$saison_id"]}, {"$eq": ["$team_id", "$$team_id"]}]}}},
                            {"$project": {"_id": 0, "spieler_id": 1, "nummer": 1, "rolle": 1}},
                        ],
                        "as": "kader_rows",
                    }
                },
                {"$project": {"_id": 0, "team_id": 1, "formation": 1, "spieler": 1, "persons": 1, "kader_rows": 1}},
            ],
            "as": PUBLIC_AUFSTELLUNGEN_AS,
        }
    }


def compose_public_aufstellungen(spiel_raw: Mapping[str, Any], *, now: datetime) -> FLAufstellungenPublic:
    """Each side's line-up from the lock on, null before it and where none stands."""

    # The phase is the clock's alone; before the lock the club may still change it, and the other club would read its shape.
    marks = aufstellung_marks(date=spiel_raw.get("date"), time=spiel_raw.get("time"), stored=False, now=now)
    if marks is None or marks.phase != "locked":
        return FLAufstellungenPublic(team1=None, team2=None)

    by_team = {row["team_id"]: row for row in spiel_raw[PUBLIC_AUFSTELLUNGEN_AS]}

    def side_of(side: FLSpielSide) -> dict[str, Any] | None:
        row = by_team.get(team_id_of(spiel_raw, side))
        if row is None or not aufstellung_stands(row):
            return None

        persons = {person["_id"]: person for person in row["persons"]}
        kader_rows = {kader_row["spieler_id"]: kader_row for kader_row in row["kader_rows"]}

        def entry(stored: Mapping[str, Any]) -> dict[str, Any]:
            # A null forename is the mask's answer for a withheld name, and an entry naming nobody joins no person.
            person = persons.get(stored["spieler_id"], {})
            if person.get("first_name") is None:
                return {
                    **dict.fromkeys(("first_name", "last_name", "nummer", "rolle", "photo_id")),
                    "starts": stored["starts"],
                    "slot": stored["slot"],
                }

            kader_row = kader_rows.get(stored["spieler_id"], {})
            return {
                "first_name": person["first_name"],
                "last_name": person.get("last_name"),
                "nummer": kader_row.get("nummer"),
                "rolle": kader_row.get("rolle"),
                "photo_id": person["photo_id"],
                "starts": stored["starts"],
                "slot": stored["slot"],
            }

        entries = [entry(stored) for stored in row["spieler"]]
        # Stable, so the named rows keep the club's order: the stored order is the shirt numbers', so a nameless row left in
        # its place would say whose it is.
        return {"formation": row["formation"], "spieler": sorted(entries, key=lambda served: served["first_name"] is None)}

    return FLAufstellungenPublic.model_validate({side: side_of(side) for side in SIDES})
