from collections import Counter, defaultdict
from collections.abc import Mapping, Sequence
from http import HTTPStatus
from typing import Any, Final, get_args

from app.api.photos.services import PHOTO_IS_PUBLIC
from app.api.saisons.schemas import SAISON_FRAME_FIELDS, SAISON_FRAME_ORDER
from app.api.saisons.services import SPIELTAG_POSITION_LOOKUP
from app.api.spiele.schemas import unplayed_filter
from app.api.spiele.services import build_spiele_pipeline
from app.api.spieler.schemas import KADER_NUMMER_MAX, KADER_NUMMER_MIN, KADER_NUMMER_RESERVE_KEEPER, FLKaderRoom, FLSpielerRolle
from app.core.codes import Code
from app.core.collections import Collection
from app.core.exceptions import APIError, FieldFault
from app.shared.einwilligung import NAME_IS_PUBLIC
from app.shared.schemas.bounds import LIST_LIMIT_DEFAULT
from app.shared.schemas.custom import CustomObjectId
from app.shared.schemas.literals import FLSpielerPosition

AS_NAME = "person"

# The surname must not reach the base tier at all, so the initial is composed here rather than by a serialiser a later
# reader could go around; the dot belongs to the value.
PUBLIC_LAST_NAME: Mapping[str, Any] = {
    "$cond": {
        # By type, not by `$eq: null`: an absent key and a stored null both mean no surname, and an
        # initial invented for one nobody holds would read as a name.
        "if": {"$eq": [{"$type": "$last_name"}, "string"]},
        # `$substrCP`, never `$substr`: the byte form halves a multi-byte letter, so `Öztürk` breaks.
        "then": {"$concat": [{"$substrCP": ["$last_name", 0, 1]}, "."]},
        "else": None,
    }
}

# The two name fields alone: what a read serves beside a withheld name is that read's to withhold. The
# record is read here and projected nowhere.
PUBLIC_PERSON: Mapping[str, Any] = {
    "first_name": {"$cond": {"if": NAME_IS_PUBLIC, "then": "$first_name", "else": None}},
    "last_name": {"$cond": {"if": NAME_IS_PUBLIC, "then": PUBLIC_LAST_NAME, "else": None}},
}

_PHOTO_AS = "photo"

# A list's person with their photo's id, judged inside the join, so no read serves the id of a photo it must not show.
PUBLIC_PICTURED_PERSON: Final[Sequence[Mapping[str, Any]]] = (
    {
        "$lookup": {
            "from": Collection.PICTURES,
            "localField": "_id",
            "foreignField": "owner_id",
            "pipeline": [{"$project": {"_id": 1}}],
            "as": _PHOTO_AS,
        }
    },
    {
        "$project": {
            **PUBLIC_PERSON,
            # `$ifNull`, so a person holding no photo serves null rather than leaving the field out.
            "photo_id": {"$cond": {"if": PHOTO_IS_PUBLIC, "then": {"$ifNull": [{"$first": f"${_PHOTO_AS}._id"}, None]}, "else": None}},
        }
    },
)


# The key a nameless row sorts by, true where the join withheld the name, so those rows come after the named ones.
_NAMELESS = "nameless"

# The other keys a served row sorts by: its position's place on the pitch, and its shirt number as a figure.
_POSITION_ORDER = "position_order"
_NUMMER_ORDER = "nummer_order"

# Fixed rather than asked for, since ordering by a key reads it out whether or not the response carries it; it stops at
# the forename, a withheld surname ordering nothing, and a nameless row's null position and number say nothing of it.
KADER_ORDER: Mapping[str, int] = {_NAMELESS: 1, _POSITION_ORDER: 1, _NUMMER_ORDER: 1, "first_name": 1}


# Whether the join withheld the person's name, as the mask answers it.
_NAME_WITHHELD: Mapping[str, Any] = {"$eq": [f"${AS_NAME}.first_name", None]}


def build_spieler_pipeline(*, team_id: CustomObjectId, saison_id: str) -> list[Mapping[str, Any]]:
    """One club's squad in one season as the base tier serves it, run on `saison_spieler`.

    The caller resolves the season, which no default here can. Both terms are required, since a squad is one club's in
    one season and a term left out would serve that club's rows from every season; and they are the whole of what the
    read narrows on, since a term on a field the response withholds rebuilds it from squads of one.
    """

    # First, so the read examines the one club's rows in the one season, through
    # `saison_spieler_saison_id_team_id_de` under the collation the callers pass, and never every person.
    kader_match: dict[str, Any] = {
        "team_id": team_id,
        "saison_id": saison_id,
        # The squad row's retirement. No switch: this tier marks no row it would un-hide.
        "inactive_since": None,
    }

    return [
        {"$match": kader_match},
        {
            "$lookup": {
                "from": Collection.SPIELER,
                "localField": "spieler_id",
                "foreignField": "_id",
                # The mask applied inside the join, so the consent record it reads and every other
                # field of the person never leave the sub-pipeline.
                "pipeline": PUBLIC_PICTURED_PERSON,
                "as": AS_NAME,
            }
        },
        # Strict: a squad row naming nobody is a hand edit, and serves no slot.
        {"$unwind": f"${AS_NAME}"},
        # An allow-list of what the squad table renders, since what is projected reaches the page's payload whether
        # rendered or not.
        {
            "$project": {
                # Named to drop the squad row's id; `spieler_id` goes unnamed, since the person's id would tie together
                # every row of a pupil whose name is withheld.
                "_id": 0,
                "first_name": f"${AS_NAME}.first_name",
                "last_name": f"${AS_NAME}.last_name",
                "photo_id": f"${AS_NAME}.photo_id",
                # The number, the position and the captaincy beside a name alone: beside a withheld one they would
                # say which of the squad the nameless row is.
                **{field: {"$cond": {"if": _NAME_WITHHELD, "then": None, "else": f"${field}"}} for field in ("position", "nummer", "rolle")},
                _NAMELESS: _NAME_WITHHELD,
            }
        },
        # After the projection, so every key orders by what is served, which is null beside a withheld name.
        {
            "$set": {
                # The null closes the list, so a row holding no position comes after the attack.
                _POSITION_ORDER: {"$indexOfArray": [[*get_args(FLSpielerPosition.__value__), None], "$position"]},
                # The number as the shirt reads it, so `7` comes before `10`; with four digits at most, a row holding none comes last.
                _NUMMER_ORDER: {"$convert": {"input": "$nummer", "to": "int", "onError": 10000, "onNull": 10000}},
            }
        },
        {"$sort": dict(KADER_ORDER)},
        {"$unset": [_NAMELESS, _POSITION_ORDER, _NUMMER_ORDER]},
        # One page, as every season-scoped read takes.
        {"$limit": LIST_LIMIT_DEFAULT},
    ]


# The rows inside `max_kader_size`, whichever squad is counted. Retired rows are out: a player who left gave their place
# back. Nominees are out: they stand outside the cap, so entering one neither needs a place nor takes one.
CAPPED_KADER_ROW: Mapping[str, Any] = {"inactive_since": None, "is_nachnominiert": False}


def build_live_kader_filter(*, saison_id: str, team_id: CustomObjectId, excluding_spieler_id: CustomObjectId | None) -> Mapping[str, Any]:
    """Which rows of one squad count towards `max_kader_size`."""

    return {
        "saison_id": saison_id,
        "team_id": team_id,
        **CAPPED_KADER_ROW,
        # The writing player is out, so a no-op reactivating a live row is not refused by its own place; `None` where the
        # count is asked for nobody, a registration not yet being a squad row.
        **({} if excluding_spieler_id is None else {"spieler_id": {"$ne": excluding_spieler_id}}),
    }


def build_waiting_kader_filter(*, saison_id: str, team_id: CustomObjectId) -> Mapping[str, Any]:
    """The live rows of one squad the league has not released."""

    # A retired row waits for nothing: its re-admission writes it afresh, unreleased.
    return {"saison_id": saison_id, "team_id": team_id, "inactive_since": None, "released_on": None}


def find_full_kader_refusal(*, room: FLKaderRoom, nominee: bool) -> APIError | None:
    """`kader_full` where the squad takes no further entry, or `None`, a nominee standing outside the cap."""

    if nominee or room.size < room.cap:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.KADER_FULL)


def build_live_rolle_filter(
    *, saison_id: str, team_id: CustomObjectId, rolle: FLSpielerRolle, excluding_spieler_id: CustomObjectId
) -> Mapping[str, Any]:
    """Which other live rows already hold `rolle` in this squad, so a save is never refused by the writing player's own armband."""

    return {
        "saison_id": saison_id,
        "team_id": team_id,
        "rolle": rolle,
        "inactive_since": None,
        "spieler_id": {"$ne": excluding_spieler_id},
    }


def find_kader_rolle_refusal(*, rolle: FLSpielerRolle | None, taken: bool) -> FieldFault | None:
    """Why this squad role may not be given away, a role being one squad row's alone, or `None`."""

    # A row holding no role competes with nobody, which is what makes the rule at-most-one rather
    # than exactly-one: a squad still being set up has neither.
    if rolle is None or not taken:
        return None

    return FieldFault(path=("rolle",), code=Code.KADER_ROLLE_TAKEN, status=HTTPStatus.CONFLICT)


def joined_person(*more: str) -> tuple[Mapping[str, Any], ...]:
    """The stages joining a squad row to its pupil as `person`: both names, and `more` of the record where asked.

    An address asked for finds the person's other records, and is served to nobody.
    """

    return (
        {
            "$lookup": {
                "from": Collection.SPIELER,
                "localField": "spieler_id",
                "foreignField": "_id",
                # An allow-list inside the join as well as after it: what the join carries is one `$project` edit from the wire.
                "pipeline": [{"$project": {"_id": 0, **{field: 1 for field in ("first_name", "last_name", *more)}}}],
                "as": "person",
            }
        },
        # Strict: the erasure removes a person's squad rows before the person, in one transaction,
        # so a row with no person is a hand edit, left off the squad and answered 404 to a write naming it.
        {"$unwind": "$person"},
    )


def build_kader_pipeline(*, saison_id: str, team_id: CustomObjectId | None, for_the_administration: bool = False) -> list[Mapping[str, Any]]:
    """Every squad row of one season, of one team or of all, live and ausgetragen alike, with its person's two names whole.

    The administration's also says whether the person's name and photos may stand on Instagram, and nothing more of the person is read.
    """

    return [
        {"$match": {"saison_id": saison_id, **({} if team_id is None else {"team_id": team_id})}},
        *joined_person("einwilligung.instagram_name", "einwilligung.instagram_media"),
        {
            "$project": {
                "_id": 0,
                "spieler_id": 1,
                "team_id": 1,
                "first_name": "$person.first_name",
                "last_name": "$person.last_name",
                "nummer": 1,
                "position": 1,
                "stufe": 1,
                "rolle": 1,
                "is_nachnominiert": 1,
                "inactive_since": 1,
                "released_on": 1,
                "version": 1,
                **(
                    {"instagram_name": "$person.einwilligung.instagram_name", "instagram_media": "$person.einwilligung.instagram_media"}
                    if for_the_administration
                    else {}
                ),
            }
        },
        # The id last, so two pupils of one name keep one order between two reads.
        {"$sort": {"first_name": 1, "last_name": 1, "spieler_id": 1}},
    ]


def build_waiting_kader_pipeline(*, saison_id: str, team_id: CustomObjectId) -> list[Mapping[str, Any]]:
    """One squad's rows a release would take, each named and in the squad's own order."""

    return [
        {"$match": build_waiting_kader_filter(saison_id=saison_id, team_id=team_id)},
        *build_kader_pipeline(saison_id=saison_id, team_id=team_id),
    ]


def shared_nummern(rows: Sequence[Mapping[str, Any]]) -> frozenset[str]:
    """Each `nummer` two or more live rows of one squad wear, an ausgetragen row wearing none."""

    # Compared as stored, never as a number: `07` is a printed shirt and not `7`.
    worn = Counter(row["nummer"] for row in rows if row.get("inactive_since") is None and row.get("nummer") is not None)

    return frozenset(nummer for nummer, wearers in worn.items() if wearers > 1)


def mark_shared_nummern(rows: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Each row with `nummer_double`, in their order, judged against its own team's rows alone."""

    kader_by_team: defaultdict[Any, list[Mapping[str, Any]]] = defaultdict(list)
    for row in rows:
        kader_by_team[row["team_id"]].append(row)
    shared = {team_id: shared_nummern(kader) for team_id, kader in kader_by_team.items()}

    # `shared` holds no null, so a row without a number is never marked.
    return [{**row, "nummer_double": row.get("inactive_since") is None and row.get("nummer") in shared[row["team_id"]]} for row in rows]


def find_kader_stufe_refusal(*, stufe: str | None, stored_stufe: str | None, allowed_stufen: Sequence[str]) -> APIError | None:
    """`kader_stufe_not_allowed`, a gate: the edit writes a Stufe the season's rules do not offer."""

    # The stored value passes, since refusing a value a season narrowed since would lock the row's other fields too.
    if stufe is None or stufe == stored_stufe or stufe in allowed_stufen:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.KADER_STUFE_NOT_ALLOWED)


def find_kader_nummer_refusal(*, nummer: str | None, stored_nummer: str | None) -> FieldFault | None:
    """`kader_nummer_outside_range` on the number's box: the write brings a number the league's contract does not allow."""

    # The stored value passes, since refusing it would lock the row's and its person's other fields too.
    if nummer is None or nummer == stored_nummer:
        return None
    # As a figure: `07` is a printed shirt.
    if KADER_NUMMER_MIN <= int(nummer) <= KADER_NUMMER_MAX or int(nummer) == KADER_NUMMER_RESERVE_KEEPER:
        return None

    return FieldFault(
        path=("nummer",),
        code=Code.KADER_NUMMER_OUTSIDE_RANGE,
        status=HTTPStatus.UNPROCESSABLE_CONTENT,
        bounds={"min": KADER_NUMMER_MIN, "max": KADER_NUMMER_MAX},
    )


def build_self_pupil_filter(*identifiers: str) -> Mapping[str, Any]:
    """The pupil row each of these addresses holds, one at most an address, as `spieler.email` stores the folded form.

    The `$type` term is the unique index's partial filter, which a match on the address alone does not imply.
    """

    return {"email": {"$in": sorted(set(identifiers)), "$type": "string"}}


# The order the account read ranks an address's pupil rows in.
SELF_PUPIL_ORDER: Final[Mapping[str, int]] = {"_id": 1}


def build_self_saisons_pipeline(identifier: str) -> list[Mapping[str, Any]]:
    """This address's pupil row with every season it holds a squad row in, the newest first, each with its span."""

    return [
        {"$match": build_self_pupil_filter(identifier)},
        # The consent block, for the confirmation the caller judges, and no other field of the person.
        {"$project": {"einwilligung": 1}},
        {
            "$lookup": {
                "from": Collection.SAISON_SPIELER,
                "localField": "_id",
                "foreignField": "spieler_id",
                "pipeline": [{"$project": {"_id": 0, "saison_id": 1}}],
                "as": "kader",
            }
        },
        {
            "$lookup": {
                "from": Collection.SAISONS,
                "localField": "kader.saison_id",
                "foreignField": "_id",
                "pipeline": [{"$project": dict.fromkeys(SAISON_FRAME_FIELDS, 1)}, {"$sort": dict(SAISON_FRAME_ORDER)}],
                "as": "saisons",
            }
        },
        {"$project": {"einwilligung": 1, "saisons": 1}},
    ]


_AUFSTELLUNG_AS = "aufstellung"


_NAMED_IN_AS = "named_in"


def _own_spiele_lookup(*, saison_id: str, db_filter: Mapping[str, Any], line_up: Mapping[str, Any], as_: str) -> Mapping[str, Any]:
    """Run on the pupil's squad row: the fixtures `db_filter` picks, each with its matchday and the pupil's `starts` in `line_up`'s line-up."""

    own_entry = {
        "$first": {
            "$filter": {
                "input": {"$ifNull": [{"$first": f"${_AUFSTELLUNG_AS}.spieler"}, []]},
                "cond": {"$eq": ["$$this.spieler_id", "$$own_spieler_id"]},
            }
        }
    }

    return {
        "$lookup": {
            "from": Collection.SPIELE,
            # Prefixed, so none of the fixture read's own lookups shadows them.
            "let": {"own_team_id": "$team_id", "own_spieler_id": "$spieler_id", "named_in": f"${_NAMED_IN_AS}.spiel_id"},
            "pipeline": [
                *build_spiele_pipeline(db_filter={"saison_id": saison_id, **db_filter}),
                SPIELTAG_POSITION_LOOKUP,
                {
                    "$lookup": {
                        "from": Collection.AUFSTELLUNGEN,
                        "localField": "_id",
                        "foreignField": "spiel_id",
                        "pipeline": [{"$match": line_up}, {"$project": {"_id": 0, "spieler": 1}}],
                        "as": _AUFSTELLUNG_AS,
                    }
                },
                # `$ifNull`, so an entry not found serves null rather than leaving the field out.
                {"$set": {"starts": {"$let": {"vars": {"entry": own_entry}, "in": {"$ifNull": ["$$entry.starts", None]}}}}},
                # The club's whole line-up names its other pupils, so it never leaves the read.
                {"$unset": _AUFSTELLUNG_AS},
            ],
            "as": as_,
        }
    }


def _own_spiele_lookups(saison_id: str) -> list[Mapping[str, Any]]:
    """Run on the pupil's squad row: the played fixtures any club's line-up names them in, and their own club's to come."""

    # Both sides spelled out, never `$in` over an array of the two: a fixture's empty side leaves its path missing, and
    # the club's id equals no missing value.
    fields_the_team = {"$or": [{"$eq": ["$team1.team_id", "$$own_team_id"]}, {"$eq": ["$team2.team_id", "$$own_team_id"]}]}

    return [
        {
            "$lookup": {
                "from": Collection.AUFSTELLUNGEN,
                "localField": "spieler_id",
                "foreignField": "spieler.spieler_id",
                "pipeline": [{"$match": {"saison_id": saison_id}}, {"$project": {"_id": 0, "spiel_id": 1}}],
                "as": _NAMED_IN_AS,
            }
        },
        _own_spiele_lookup(
            saison_id=saison_id,
            db_filter={"$expr": {"$in": ["$_id", "$$named_in"]}, "$nor": [unplayed_filter()]},
            line_up={"$expr": {"$in": ["$$own_spieler_id", "$spieler.spieler_id"]}},
            as_="played",
        ),
        _own_spiele_lookup(
            saison_id=saison_id,
            db_filter={"$expr": fields_the_team, **unplayed_filter()},
            line_up={"$expr": {"$eq": ["$team_id", "$$own_team_id"]}},
            as_="coming",
        ),
    ]


def build_self_saison_pipeline(*, identifier: str, saison_id: str) -> list[Mapping[str, Any]]:
    """This address's pupil row with its squad row of one season, the name its club played the season under, and the pupil's fixtures."""

    return [
        {"$match": build_self_pupil_filter(identifier)},
        {"$project": {"einwilligung": 1}},
        {
            "$lookup": {
                "from": Collection.SAISON_SPIELER,
                "localField": "_id",
                "foreignField": "spieler_id",
                "pipeline": [
                    {"$match": {"saison_id": saison_id}},
                    {
                        "$lookup": {
                            "from": Collection.SAISON_TEAMS,
                            "localField": "team_id",
                            "foreignField": "team_id",
                            "pipeline": [
                                {"$match": {"saison_id": saison_id}},
                                {"$project": {"_id": 0, "name": 1}},
                            ],
                            "as": "saison_team",
                        }
                    },
                    *_own_spiele_lookups(saison_id),
                    {
                        "$project": {
                            "_id": 0,
                            "team_id": 1,
                            # The season row's name, never the club's current one.
                            "team_name": {"$first": "$saison_team.name"},
                            "saison_id": 1,
                            "nummer": 1,
                            "position": 1,
                            "stufe": 1,
                            "rolle": 1,
                            "is_nachnominiert": 1,
                            "inactive_since": 1,
                            "released_on": 1,
                            # One list in the draw's order: no fixture is both played and to come, and a pupil taken out
                            # has no club whose next ones are theirs.
                            "spiele": {
                                "$sortArray": {
                                    "input": {"$concatArrays": ["$played", {"$cond": [{"$eq": ["$inactive_since", None]}, "$coming", []]}]},
                                    "sortBy": {"spiel_nr": 1},
                                }
                            },
                        }
                    },
                ],
                # That one row or none, `uniq_spieler_id_saison_id` allowing no second, so a pupil holding no row of the season
                # reads no fixture.
                "as": "kader",
            }
        },
    ]
