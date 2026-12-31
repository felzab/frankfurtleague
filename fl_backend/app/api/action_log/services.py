import re
from collections.abc import Collection, Sequence
from datetime import date, datetime, time
from typing import Any, Final, get_args

from bson import ObjectId

from app.api.action_log.schemas import FLActionLogFilterPayload
from app.core import clock
from app.core.recording import FLAction, FLActionType

# The act whose row names a referee, whom the page reads from their record.
LICENCE_LOOK: Final[FLAction] = "schiedsrichter.schein_seen"


def _actions_of(types: Sequence[FLActionType]) -> list[str]:
    """Every action of these categories: the category is the name's first half, and no stored field."""

    return [action for action in get_args(FLAction.__value__) if action.split(".")[0] in types]


def _german_midnight(day: date) -> datetime:
    """Where a German day starts, as the instant a stored `at` compares with across either clock change."""

    return datetime.combine(day, time(), tzinfo=clock.GERMANY)


def build_schiedsrichter_named_query(q: str) -> dict[str, Any]:
    """The referees a licence look names by `q`, over the words its row shows: their name, or their address until they gave one."""

    searched = {"regex": re.escape(q), "options": "i"}
    name = {"$concat": [{"$ifNull": ["$first_name", ""]}, " ", {"$ifNull": ["$last_name", ""]}]}
    shown = {"$cond": [{"$eq": [name, " "]}, "$kontakt.email", name]}
    return {"$expr": {"$regexMatch": {"input": shown, **searched}}}


def build_action_log_query(filters: FLActionLogFilterPayload, *, named: Collection[ObjectId] = ()) -> dict[str, Any]:
    """The read's whole filter: `by`, the season and the fixture equalities, and each other term compiled, as none is stored as it is asked.

    `named` is the referees the search names, whose looks it keeps too.
    """

    query: dict[str, Any] = {} if filters.by is None else {"by": filters.by}
    if filters.cursor is not None:
        query["_id"] = {"$lt": filters.cursor}
    if filters.type is not None:
        query["action"] = {"$in": _actions_of(filters.type)}
    if filters.saison_id is not None:
        query["saison_id"] = filters.saison_id
    if filters.spiel_nr is not None:
        query["spiel_nr"] = filters.spiel_nr
    if filters.from_day is not None:
        query["at"] = {"$gte": _german_midnight(filters.from_day)}
    # A blank search is none: an empty pattern would keep only the rows holding a team, a season or a label.
    if filters.q:
        pattern = {"$regex": re.escape(filters.q), "$options": "i"}
        acts = [{"action": {"$in": filters.q_actions}}] if filters.q_actions else []
        looks = [{"action": LICENCE_LOOK, "record_id": {"$in": list(named)}}] if named else []
        query["$or"] = [{"team": pattern}, {"saison_id": pattern}, {"label": pattern}, *acts, *looks]

    return query
