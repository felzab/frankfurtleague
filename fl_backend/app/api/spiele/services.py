import math
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from http import HTTPStatus
from typing import Any, Final, Literal

from app.api.invitations.services import confirmed_recipients
from app.api.outbox.schemas import (
    FLOutboxData,
    FLOutboxReference,
    FLOutboxTeam,
    FLSpielAwardedData,
    FLSpielErgebnisVoidedData,
    FLSpielMailEntry,
    FLSpielMailErgebnis,
    FLSpielMailPair,
)
from app.api.outbox.services import OwedMail
from app.api.saisons.schemas import FLSaisonRules
from app.api.schiedsrichter.schemas import schein_state_of
from app.api.spielbestaetigungen.services import (
    ANSETZUNG_QUELLEN,
    build_closable_filter,
)
from app.api.spiele.schemas import (
    PHASE_RANK,
    SONDEREREIGNIS_FORFEITED_BY,
    SONDEREREIGNIS_KEEPING_ITS_SLOT,
    SONDEREREIGNIS_PRODUCING_A_RECORD,
    SONDEREREIGNIS_SPIELVERLUST,
    SONDEREREIGNIS_WITHOUT_AN_ERGEBNIS,
    FLBracketFault,
    FLBracketFaultBooking,
    FLBracketFaultClash,
    FLBracketFaultGruppe,
    FLBracketFaultOccupant,
    FLBracketFaultSpiel,
    FLBracketFaultSpieltag,
    FLBracketFaultWiring,
    FLPatchSpielDataPayload,
    FLSpiel,
    FLSpielCommon,
    FLSpielElfmeterschiessen,
    FLSpielJoinedAdmin,
    FLSpielJoinedInternal,
    FLSpielortFieldPayload,
    FLSpielortFieldRecord,
    FLSpielQuelle,
    FLSpielQuelleGruppe,
    FLSpielQuelleSpiel,
    FLSpielSchiedsrichterFieldPayload,
    FLSpielSchiedsrichterFieldRecord,
    FLSpielSlotHolder,
    FLSpielTeamField,
    FLSpielTeamFieldJoinedInternal,
    FLSpielTeamFieldPayload,
    FLSpielVoidedErgebnis,
    is_played,
    is_unplayed,
    records_an_absence,
)
from app.api.teams.services import LOGO_ID, build_logo_lookup, offered_gruppen
from app.api.teams.tabelle import DecidedTabelle, in_the_saison_when_decided
from app.core.clock import days_after
from app.core.codes import Code, FieldCode
from app.core.collections import Collection
from app.core.exceptions import APIError, Bound, FieldFault, FieldPath, faults_of
from app.shared.einwilligung import NAME_IS_PUBLIC
from app.shared.schemas.custom import CustomObjectId
from app.shared.schemas.literals import SIDES, FLGruppenNames, FLSonderereignis, FLSpielSide

SAISON_TEAMS_AS_NAME = "saison_teams_rows"


def _joined_side(side: FLSpielSide) -> Mapping[str, Any]:
    """One side with its season row folded in by `$mergeObjects`, never a rebuilt object, which would copy `FLSpielTeamField`'s keys."""

    matching_row = {"$filter": {"input": f"${SAISON_TEAMS_AS_NAME}", "cond": {"$eq": ["$$this.team_id", f"${side}.team_id"]}}}
    # From the exit's day on, an undated fixture included: a string compares as a day, and a missing `date` reads as null,
    # which no day equals.
    exited = {
        "$cond": [
            {
                "$and": [
                    {"$ne": [{"$ifNull": ["$$row.austritt", None]}, None]},
                    {"$or": [{"$eq": [{"$ifNull": ["$date", None]}, None]}, {"$gte": ["$date", "$$row.austritt.date"]}]},
                ]
            },
            "$$row.austritt.type",
            None,
        ]
    }
    # One `$let` for every key, so the name a side is served under and the way its club left can never
    # be answered off different rows. Merged last, so the row's name wins over anything the document holds.
    joined_state = {
        "$let": {
            "vars": {"row": {"$first": matching_row}},
            "in": {
                "name": "$$row.name",
                "shorthand": "$$row.shorthand",
                "gruppe": "$$row.gruppe",
                "austritt": {"$ifNull": ["$$row.austritt", None]},
                "exited": exited,
                "logo_id": "$$row.logo_id",
            },
        }
    }

    return {
        "$cond": [
            # `$eq` against null also catches a document missing the key, so an unresolved slot
            # never becomes an object holding only an austritt.
            {"$eq": [f"${side}", None]},
            None,
            {"$mergeObjects": [f"${side}", joined_state]},
        ]
    }


SPIELBESTAETIGUNGEN_AS_NAME = "spielbestaetigungen_rows"

# The served verdict's key, which `FLSpielJoined` declares and no stored shape does.
ANSETZUNG_CONFIRMED = "ansetzung_confirmed"


# Each joined row's marks: whether it is about the Ansetzung the fixture stands at now, and whether the team
# verdict counts it as its club's agreement.
_CURRENT = "current"
_TEAM_AGREED = "team_agreed"


def _spielbestaetigungen_lookup() -> Mapping[str, Any]:
    """Every unclosed row and every referee's answer, marked against the fixture's own values, so an answer stops counting at a move."""

    current = {"$and": [{"$eq": [f"$ansetzung.{key}", f"$${key}"]} for key in ANSETZUNG_QUELLEN]}

    return {
        "$lookup": {
            "from": Collection.SPIELBESTAETIGUNGEN,
            "let": {
                "spiel_saison_id": "$saison_id",
                "spiel_id": "$_id",
                # `$ifNull`, not the bare path: an absent ground leaves `$spielort.spielort_id` missing, which
                # equals no stored null, and `compose_ansetzung` stores a null there.
                **{key: {"$ifNull": [f"${path}", None]} for key, path in ANSETZUNG_QUELLEN.items()},
            },
            "pipeline": [
                {
                    "$match": {
                        # Answered rows too, and a club's discarded proposal, the league having kept the date: left
                        # out, the club reads as never asked.
                        "$or": [
                            build_closable_filter(),
                            {"party.kind": "team", "closed.reason": "discarded"},
                            # A referee's every answer, closed or not, so their own decline is told from an answer since.
                            {"party.kind": "schiedsrichter", "answer": {"$ne": None}},
                        ],
                        "$expr": {
                            "$and": [
                                # The two keys `spielbestaetigungen_saison_id_spiel_id` leads with: without
                                # them every fixture of the most-read endpoint scans the collection.
                                {"$eq": ["$saison_id", "$$spiel_saison_id"]},
                                {"$eq": ["$spiel_id", "$$spiel_id"]},
                                # A discard about an Ansetzung the fixture has left settles nothing, as the close
                                # would have shut an unclosed row about it; a referee's decline stands whatever moved since.
                                {"$or": [{"$eq": ["$closed", None]}, {"$ne": ["$party.kind", "team"]}, current]},
                            ]
                        },
                    }
                },
                # No seat, no hash, no `reason`: the verdict is what leaves the join. The club's id
                # is the fixture's own side id, public already, and lets the verdict count clubs, not rows.
                {
                    "$project": {
                        "party.kind": 1,
                        "party.team_id": 1,
                        # A club's only closed rows the match admits are its discards.
                        _TEAM_AGREED: {"$or": [{"$eq": ["$answer.kind", "agreed"]}, {"$ne": ["$closed", None]}]},
                        _CURRENT: current,
                        # The referee gate's own inputs: their id tells the booked referee's rows from a replaced
                        # one's; the close tells their open rows from their closed answers, which the pass-minted id orders.
                        "_id": 1,
                        "party.schiedsrichter_id": 1,
                        "closed": 1,
                        "answer.kind": 1,
                    }
                },
            ],
            "as": SPIELBESTAETIGUNGEN_AS_NAME,
        }
    }


def _ansetzung_confirmed() -> Mapping[str, Any]:
    """Three-valued, `None` never folding into `False`, which marks the card provisional; a discard counts as its club's agreement."""

    team_rows = {"$filter": {"input": f"${SPIELBESTAETIGUNGEN_AS_NAME}", "cond": {"$eq": ["$$this.party.kind", "team"]}}}
    current_rows = {"$filter": {"input": "$$team_rows", "cond": f"$$this.{_CURRENT}"}}
    all_agreed = {"$allElementsTrue": [{"$map": {"input": "$$current_rows", "in": f"$$this.{_TEAM_AGREED}"}}]}
    # `$ifNull`, not the bare path, so a null side reads as null; it matches no row's snapshot, so it never confirms.
    sides = [{"$ifNull": [f"${ANSETZUNG_QUELLEN[key]}", None]} for key in ("team1_id", "team2_id")]
    # The agreeing clubs are the two sides, never merely two rows: two answers of one club leave the
    # other's agreement missing.
    both_teams = {"$setEquals": [{"$map": {"input": "$$current_rows", "in": "$$this.party.team_id"}}, sides]}

    return {
        "$let": {
            "vars": {"team_rows": team_rows},
            "in": {
                "$cond": [
                    {"$eq": [{"$size": "$$team_rows"}, 0]},
                    None,
                    {"$let": {"vars": {"current_rows": current_rows}, "in": {"$and": [all_agreed, both_teams]}}},
                ]
            },
        }
    }


SCHIEDSRICHTER_AS_NAME = "schiedsrichter_rows"
SPIELORTE_AS_NAME = "spielorte_rows"

# The served mark's key, which `FLSpielJoined` declares and no stored shape does.
FOR_THIRD_PLACE = "for_third_place"

FINALE_KEY_NAME = "finale_key"
FINALE_AS_NAME = "finale_rows"


def _third_place_stages() -> list[Mapping[str, Any]]:
    """Mark the match for third place: the lower-numbered of a Finale's two, by number since an admin may clear a `verlierer` source."""

    return [
        # Keyed on the season for a Finale match alone: every other match looks up a null key, which no fixture holds,
        # so only the Finale's two read their phase.
        {"$set": {FINALE_KEY_NAME: {"$cond": [{"$eq": ["$saison_phase", "finale"]}, "$saison_id", None]}}},
        {
            "$lookup": {
                "from": Collection.SPIELE,
                "localField": FINALE_KEY_NAME,
                "foreignField": "saison_id",
                "pipeline": [{"$match": {"saison_phase": "finale"}}, {"$project": {"_id": 0, "spiel_nr": 1}}],
                "as": FINALE_AS_NAME,
            }
        },
        {
            "$set": {
                FOR_THIRD_PLACE: {
                    "$and": [
                        {"$eq": [{"$size": f"${FINALE_AS_NAME}"}, 2]},
                        {"$eq": ["$spiel_nr", {"$min": f"${FINALE_AS_NAME}.spiel_nr"}]},
                    ]
                }
            }
        },
    ]


# The served verdicts' keys on the referee block, which no stored shape declares.
NAME_IS_PUBLIC_KEY = "name_is_public"
EINSATZ_CONFIRMED = "einsatz_confirmed"


# A referee's two names as every read that only shows them serves one: null while either is, as `$concat` answers for a
# null or missing part, so an entry its person has not confirmed is served nameless and never by its address.
SCHIEDSRICHTER_NAME: Final[Mapping[str, Any]] = {"$concat": ["$first_name", " ", "$last_name"]}


def _schiedsrichter_lookup() -> Mapping[str, Any]:
    """The booked referee's current name and consent verdict alone: no address, nothing the admin tier does not serve already."""

    return {
        "$lookup": {
            "from": Collection.SCHIEDSRICHTER,
            # `$ifNull`, not the bare path: an empty slot matches no row rather than one by accident.
            "let": {"schiedsrichter_id": {"$ifNull": ["$schiedsrichter.schiedsrichter_id", None]}},
            "pipeline": [
                {"$match": {"$expr": {"$eq": ["$_id", "$$schiedsrichter_id"]}}},
                # The pupils' predicate itself, never a third spelling of it.
                {"$project": {"_id": 0, "name": SCHIEDSRICHTER_NAME, NAME_IS_PUBLIC_KEY: NAME_IS_PUBLIC}},
            ],
            "as": SCHIEDSRICHTER_AS_NAME,
        }
    }


def _spielort_lookup() -> Mapping[str, Any]:
    """The booked venue's current name and its Maps search, and nothing else of its row."""

    return {
        "$lookup": {
            "from": Collection.SPIELORTE,
            # A fixture with no venue looks up a missing path, which the manual reads as null: no venue's `_id` is.
            "localField": "spielort.spielort_id",
            "foreignField": "_id",
            "pipeline": [{"$project": {"_id": 0, "name": 1, "maps_query": 1}}],
            "as": SPIELORTE_AS_NAME,
        }
    }


def _joined_spielort() -> Mapping[str, Any]:
    """The venue block with its row's name and link folded in, a fixture with no venue staying null."""

    return {
        "$cond": [
            {"$eq": ["$spielort", None]},
            None,
            {"$mergeObjects": ["$spielort", {"$ifNull": [{"$first": f"${SPIELORTE_AS_NAME}"}, {}]}]},
        ]
    }


def _einsatz_confirmed() -> Mapping[str, Any]:
    """`True` only where the booked referee's open rows, else their latest answer, agree to the Ansetzung as it stands.

    A latest answer the pass closed agrees as the close judged it, against the Ansetzung as it stood then.
    """

    own_rows = {
        "$filter": {
            "input": f"${SPIELBESTAETIGUNGEN_AS_NAME}",
            "cond": {
                "$and": [
                    {"$eq": ["$$this.party.kind", "schiedsrichter"]},
                    {"$eq": ["$$this.party.schiedsrichter_id", "$schiedsrichter.schiedsrichter_id"]},
                ]
            },
        }
    }
    open_rows = {"$filter": {"input": "$$own_rows", "cond": {"$eq": [{"$ifNull": ["$$this.closed", None]}, None]}}}
    answered = {"$filter": {"input": "$$own_rows", "cond": {"$ne": [{"$ifNull": ["$$this.answer.kind", None]}, None]}}}

    def agreed(row: str) -> Mapping[str, Any]:
        # A closed row by the match the pass's close stored, so a correction of the fixture since re-judges none of them, as
        # `state_of` reads it; any other by `current`. `$ifNull` on both: no latest answer leaves `$$latest` missing, which
        # must read as not agreed, never as null.
        return {
            "$and": [
                {"$ifNull": [f"{row}.closed.matched", f"{row}.{_CURRENT}", False]},
                {"$eq": [{"$ifNull": [f"{row}.answer.kind", None]}, "agreed"]},
            ]
        }

    # Open rows first, being newer, and two-valued: a `None` for a booking the pass has not reached would publish its referee.
    judged = {
        "$cond": [
            {"$gt": [{"$size": "$$open_rows"}, 0]},
            {"$allElementsTrue": [{"$map": {"input": "$$open_rows", "in": agreed("$$this")}}]},
            agreed("$$latest"),
        ]
    }

    return {
        "$let": {
            "vars": {"own_rows": own_rows},
            "in": {
                "$let": {
                    "vars": {"open_rows": open_rows, "latest": {"$last": {"$sortArray": {"input": answered, "sortBy": {"_id": 1}}}}},
                    "in": judged,
                }
            },
        }
    }


def _joined_schiedsrichter() -> Mapping[str, Any]:
    """The block with its row's name and both verdicts folded in, an empty slot staying null."""

    joined = {
        # Null where no row answers: a booking naming nobody is served nameless.
        "name": {"$ifNull": [{"$first": f"${SCHIEDSRICHTER_AS_NAME}.name"}, None]},
        # A join answering nothing withholds: it costs a page a name, never a person theirs.
        NAME_IS_PUBLIC_KEY: {"$ifNull": [{"$first": f"${SCHIEDSRICHTER_AS_NAME}.{NAME_IS_PUBLIC_KEY}"}, False]},
        EINSATZ_CONFIRMED: _einsatz_confirmed(),
    }

    return {"$cond": [{"$eq": ["$schiedsrichter", None]}, None, {"$mergeObjects": ["$schiedsrichter", joined]}]}


def _junctions_lookup() -> Mapping[str, Any]:
    """Both sides' rows of the fixture's own season: the name and shorthand each is played under, its group, the way it left and its logo."""

    return {
        "$lookup": {
            "from": Collection.SAISON_TEAMS,
            "let": {
                "spiel_saison_id": "$saison_id",
                # `$ifNull`, not the bare path: a null side makes `$teamN.team_id` missing, and
                # a missing element shifts the other into its position.
                "team1_id": {"$ifNull": ["$team1.team_id", None]},
                "team2_id": {"$ifNull": ["$team2.team_id", None]},
            },
            "pipeline": [
                {
                    "$match": {
                        "$expr": {
                            "$and": [
                                {"$eq": ["$saison_id", "$$spiel_saison_id"]},
                                # No junction row carries a null `team_id`, so a null slot
                                # matches nothing rather than a row by accident.
                                {"$in": ["$team_id", ["$$team1_id", "$$team2_id"]]},
                            ]
                        }
                    }
                },
                build_logo_lookup("team_id"),
                {"$project": {"_id": 0, "team_id": 1, "name": 1, "shorthand": 1, "gruppe": 1, "austritt": 1, "logo_id": LOGO_ID}},
            ],
            "as": SAISON_TEAMS_AS_NAME,
        }
    }


def _ordered(db_filter: Mapping[str, Any], sort_by: Sequence[tuple[str, int]] | None, limit: int | None) -> list[Mapping[str, Any]]:
    pipeline: list[Mapping[str, Any]] = [{"$match": db_filter}]

    if sort_by is not None:
        # A dict, so `$sort` keeps its order; safe only while a caller's sort repeats no key.
        pipeline.append({"$sort": dict(sort_by)})

    if limit is not None:
        pipeline.append({"$limit": limit})

    return pipeline


def build_named_spiele_pipeline(
    db_filter: Mapping[str, Any],
    *,
    projection: Mapping[str, Any],
    sort_by: Sequence[tuple[str, int]] | None = None,
    limit: int | None = None,
) -> list[Mapping[str, Any]]:
    """The fixtures `db_filter` selects, sides and venue named, the referee's name left to `build_spiele_pipeline`'s consent verdict."""

    return [
        *_ordered(db_filter, sort_by, limit),
        _junctions_lookup(),
        _spielort_lookup(),
        {
            "$set": {
                "team1": _joined_side("team1"),
                "team2": _joined_side("team2"),
                "spielort": _joined_spielort(),
            }
        },
        {"$project": dict(projection)},
    ]


def build_spiele_pipeline(
    db_filter: Mapping[str, Any],
    sort_by: Sequence[tuple[str, int]] | None = None,
    limit: int | None = None,
) -> list[Mapping[str, Any]]:
    """Every match read runs this, naming each side off its season row, and each read model declares what it serves of it."""

    pipeline = _ordered(db_filter, sort_by, limit)

    pipeline.append(_junctions_lookup())

    pipeline.append(_spielbestaetigungen_lookup())

    pipeline.append(_schiedsrichter_lookup())

    pipeline.append(_spielort_lookup())

    pipeline.extend(_third_place_stages())

    pipeline.append(
        {
            "$set": {
                "team1": _joined_side("team1"),
                "team2": _joined_side("team2"),
                ANSETZUNG_CONFIRMED: _ansetzung_confirmed(),
                "schiedsrichter": _joined_schiedsrichter(),
                "spielort": _joined_spielort(),
            }
        }
    )

    # Dropped here rather than at validation: `extra="ignore"` discards these scratch rows in
    # silence, after the driver has carried one array per fixture across every list read.
    pipeline.append(
        {
            "$unset": [
                SAISON_TEAMS_AS_NAME,
                SPIELBESTAETIGUNGEN_AS_NAME,
                SCHIEDSRICHTER_AS_NAME,
                SPIELORTE_AS_NAME,
                FINALE_KEY_NAME,
                FINALE_AS_NAME,
            ]
        }
    )

    return pipeline


# The `bool` says whether either side differs from the occupant stored.
ResolvedSides = tuple[FLSpielTeamField | None, FLSpielTeamField | None, bool]


def voided_forfeit(sonderereignis: FLSonderereignis | None) -> FLSonderereignis | None:
    """The event a write rewriting a side destroys, or `None`: a forfeit kept beside an emptied slot is one no save repairs."""

    return sonderereignis if sonderereignis in SONDEREREIGNIS_FORFEITED_BY else None


def reopens(stored: FLSpielCommon, *, ergebnis: str | None, sonderereignis: FLSonderereignis | None) -> bool:
    """Whether a write leaving this fixture with `ergebnis` and `sonderereignis` puts it back among those still to be played."""

    return not is_unplayed(ergebnis=stored.ergebnis, sonderereignis=stored.sonderereignis) and is_unplayed(
        ergebnis=ergebnis, sonderereignis=sonderereignis
    )


@dataclass(frozen=True)
class SlotAdvancement:
    """One fixture whose slots resolve to something other than what it stores; goals go with the occupant that left."""

    spiel_id: CustomObjectId
    spiel_nr: int
    team1: FLSpielTeamField | None
    team2: FLSpielTeamField | None
    voided_ergebnis: str | None
    voided_elfmeterschiessen: FLSpielElfmeterschiessen | None
    # Null unless this rewrite destroys the event too, so the write path decides with a null check.
    voided_sonderereignis: FLSonderereignis | None


def _is_same_team(left: FLSpielTeamField | None, right: FLSpielTeamField | None) -> bool:
    """The same club, by id alone: a joined side's name and shorthand are its season row's, never part of its identity."""

    if left is None or right is None:
        return left is None and right is None

    return left.team_id == right.team_id


@dataclass(frozen=True)
class BracketResolution:
    """What one season's bracket should hold, its faults reported alongside the writes rather than instead of them."""

    advancements: list[SlotAdvancement]
    bracket_faults: list[FLBracketFault]


@dataclass(frozen=True)
class _BracketWalk:
    """One resolution pass: the season's facts, and the memo and faults it fills so a fixture reached twice resolves once."""

    by_nr: Mapping[int, FLSpielCommon]
    tabellen: Mapping[FLGruppenNames, DecidedTabelle]
    opening_round_rank: int | None
    shared_quellen: frozenset[tuple[Any, ...]]
    memo: dict[int, ResolvedSides]
    faults: list[FLBracketFault]


def _quellen_feeding_two_spiele(spiele: Iterable[FLSpielCommon]) -> frozenset[tuple[Any, ...]]:
    """Every source stored on more than one knockout fixture, counted once per fixture."""

    counts = Counter(
        key
        for spiel in spiele
        if spiel.saison_phase != "gruppenphase"
        for key in {_quelle_key(quelle) for quelle in (spiel.team1_quelle, spiel.team2_quelle) if quelle is not None}
    )

    return frozenset(key for key, count in counts.items() if count > 1)


def _opening_round_rank(spiele: Iterable[FLSpielCommon]) -> int | None:
    """The round this season's bracket opens on, read off the rounds it holds, or `None` where it plays none."""

    ranks = [PHASE_RANK[spiel.saison_phase] for spiel in spiele if spiel.saison_phase != "gruppenphase"]

    return min(ranks) if ranks else None


def _is_followed(spiel: FLSpielCommon, quelle: FLSpielQuelle, walk: _BracketWalk) -> bool:
    """Whether the walk follows this reference: only into an earlier knockout round, so a cycle ends and a dangling number raises nothing."""

    # The schedule draws a group fixture's sides, so following a reference stored on one would
    # rewrite a match that was played.
    if spiel.saison_phase == "gruppenphase":
        return False

    # Followed into both, one source would field one club in two fixtures, and on one Spieltag
    # refuse every result save of the season.
    if _quelle_key(quelle) in walk.shared_quellen:
        return False

    if isinstance(quelle, FLSpielQuelleGruppe):
        # A group the season does not run is handed no standing, and only the round the bracket opens
        # on is fed by a placing.
        return quelle.gruppe in walk.tabellen and walk.opening_round_rank == PHASE_RANK[spiel.saison_phase]

    source = walk.by_nr.get(quelle.spiel_nr)

    # A group match is no bracket edge: its winner is the table's answer, and a group draw states no
    # winner at all.
    return source is not None and source.saison_phase != "gruppenphase" and PHASE_RANK[source.saison_phase] < PHASE_RANK[spiel.saison_phase]


def _seed_from_gruppe(
    spiel: FLSpielCommon,
    quelle: FLSpielQuelleGruppe,
    tabelle: DecidedTabelle,
    walk: _BracketWalk,
) -> tuple[FLSpielTeamField | None, bool]:
    """The team a group placing seeds in and whether that maintains the slot, an undecided placing emptying it."""

    # A placing this group can never produce reads as a typo, so the slot keeps what it holds.
    if quelle.platz > tabelle.eligible:
        walk.faults.append(
            FLBracketFaultGruppe(
                reason="gruppe_too_small", spiel_id=spiel.id, spiel_nr=spiel.spiel_nr, gruppe=quelle.gruppe, platz=quelle.platz
            )
        )
        return None, False

    team = tabelle.by_platz.get(quelle.platz)
    if team is not None:
        return FLSpielTeamField(team_id=team.id, tore=None), True

    # Played out and still level on every criterion: naming either team would be a guess, so the
    # slot is emptied and the way past it is to clear the `quelle` by hand.
    if tabelle.is_complete:
        walk.faults.append(
            FLBracketFaultGruppe(reason="tie_unresolved", spiel_id=spiel.id, spiel_nr=spiel.spiel_nr, gruppe=quelle.gruppe, platz=quelle.platz)
        )

    return None, True


def _occupant_of(
    spiel: FLSpielCommon,
    stored: FLSpielTeamField | None,
    quelle: FLSpielQuelle | None,
    walk: _BracketWalk,
) -> tuple[FLSpielTeamField | None, bool]:
    """Who one slot should hold, where `False` leaves the slot as it stands and `(None, True)` empties it."""

    # No reference: a group fixture, or a slot an admin took over by clearing it.
    if quelle is None:
        return stored, False

    # Wiring the save refuses states no outcome, so it removes no team -- and it is reported, because
    # a slot nothing mentions is one an admin cannot discover.
    if not _is_followed(spiel, quelle, walk):
        walk.faults.append(FLBracketFaultWiring(reason="wiring", spiel_id=spiel.id, spiel_nr=spiel.spiel_nr))
        return stored, False

    if isinstance(quelle, FLSpielQuelleGruppe):
        return _seed_from_gruppe(spiel, quelle, walk.tabellen[quelle.gruppe], walk)

    return _ausgang_of(quelle.spiel_nr, quelle.ausgang, walk), True


def _resolve_sides(spiel_nr: int, walk: _BracketWalk) -> ResolvedSides:
    """The two sides one fixture should hold, a stored side kept where it is correct so its goals survive."""

    if spiel_nr in walk.memo:
        return walk.memo[spiel_nr]

    spiel = walk.by_nr[spiel_nr]
    sides: list[FLSpielTeamField | None] = []
    an_occupant_changed = False
    a_side_is_maintained = False

    for stored, quelle in ((spiel.team1, spiel.team1_quelle), (spiel.team2, spiel.team2_quelle)):
        occupant, is_maintained = _occupant_of(spiel, stored, quelle, walk)
        a_side_is_maintained = a_side_is_maintained or is_maintained

        if not is_maintained or _is_same_team(occupant, stored):
            sides.append(stored)
            continue

        sides.append(occupant.model_copy(update={"tore": None}) if occupant is not None else None)
        an_occupant_changed = True

    both_sides_one_team = sides[0] is not None and sides[1] is not None and sides[0].team_id == sides[1].team_id

    # Reported even where nothing moves: a fixture already holding the club its source resolves to
    # stores the contradiction rather than producing it, and the write path cannot refuse that.
    if both_sides_one_team and a_side_is_maintained:
        walk.faults.append(FLBracketFaultSpiel(reason="same_team", spiel_id=spiel.id, spiel_nr=spiel_nr))

    # Recorded as not maintained: claiming a change would void this result and the whole subtree's.
    if an_occupant_changed and both_sides_one_team:
        walk.memo[spiel_nr] = (spiel.team1, spiel.team2, False)
        return walk.memo[spiel_nr]

    walk.memo[spiel_nr] = (sides[0], sides[1], an_occupant_changed)
    return walk.memo[spiel_nr]


def _ausgang_of(spiel_nr: int, ausgang: str, walk: _BracketWalk) -> FLSpielTeamField | None:
    """The side that came out of one match as `ausgang`, judged without consulting `sonderereignis`."""

    spiel = walk.by_nr[spiel_nr]
    team1, team2, an_occupant_changed = _resolve_sides(spiel_nr, walk)

    # The stored result was scored by a side no longer in the fixture, so it is void for this whole
    # pass -- which is what carries a corrected quarter-final through to the final.
    if an_occupant_changed:
        return None

    decided = winner_and_loser(team1, team2, spiel.elfmeterschiessen)
    if decided is None:
        return None

    winner, loser = decided

    return winner if ausgang == "sieger" else loser


def winner_and_loser[Side: FLSpielTeamField](
    team1: Side | None, team2: Side | None, elfmeterschiessen: FLSpielElfmeterschiessen | None
) -> tuple[Side, Side] | None:
    """A knockout match's winner and loser by its goals, a level one by its shoot-out; `None` while it names neither."""

    # The goals are the result: a save composes `ergebnis` from them, so the two agree.
    if team1 is None or team2 is None or team1.tore is None or team2.tore is None:
        return None

    if team1.tore == team2.tore:
        # No group fixture reaches this: a group feeder is a fault the walk reports before asking its outcome.
        if elfmeterschiessen is None:
            return None

        # Total, because `FLSpielElfmeterschiessen` refuses a level shoot-out.
        team1_won = elfmeterschiessen.team1 > elfmeterschiessen.team2
    else:
        team1_won = team1.tore > team2.tore

    return (team1, team2) if team1_won else (team2, team1)


def podium_of(finale: Sequence[FLSpielJoinedInternal]) -> list[tuple[int, FLSpielTeamFieldJoinedInternal | None]]:
    """Places one to four as the Finale decides them, each pair once its match has; a place its club had left is decided but vacant."""

    plaetze: list[tuple[int, FLSpielTeamFieldJoinedInternal | None]] = []
    for spiel in finale:
        first = 3 if spiel.for_third_place else 1
        decided = winner_and_loser(spiel.team1, spiel.team2, spiel.elfmeterschiessen)
        if decided is not None:
            plaetze.extend(
                (platz, side if in_the_saison_when_decided(side.austritt, spiel.date) else None)
                for platz, side in ((first, decided[0]), (first + 1, decided[1]))
            )

    # By place, whichever order the Finale's two were read in.
    return sorted(plaetze, key=lambda platz: platz[0])


def _fault_order(fault: FLBracketFault) -> tuple[int, str, str, int]:
    """One fault's place in the report, spelled out per variant because the variants share no field set."""

    if isinstance(fault, FLBracketFaultGruppe):
        return (fault.spiel_nr, fault.reason, fault.gruppe, fault.platz)
    return (fault.spiel_nr, fault.reason, "", 0)


def resolve_bracket(spiele: Iterable[FLSpielCommon], tabellen: Mapping[FLGruppenNames, DecidedTabelle]) -> BracketResolution:
    """Every fixture of one season whose slots disagree with its wiring, given a standing for each group it runs that a slot names."""

    by_nr = {spiel.spiel_nr: spiel for spiel in spiele}
    walk = _BracketWalk(
        by_nr=by_nr,
        tabellen=tabellen,
        opening_round_rank=_opening_round_rank(by_nr.values()),
        shared_quellen=_quellen_feeding_two_spiele(by_nr.values()),
        memo={},
        faults=[],
    )

    advancements: list[SlotAdvancement] = []
    for spiel_nr in sorted(by_nr):
        spiel = by_nr[spiel_nr]
        team1, team2, an_occupant_changed = _resolve_sides(spiel_nr, walk)
        if not an_occupant_changed:
            continue

        # Both sides lose their goals, not only the one that moved: the other side scored against
        # the occupant being replaced.
        advancements.append(
            SlotAdvancement(
                spiel_id=spiel.id,
                spiel_nr=spiel_nr,
                team1=team1.model_copy(update={"tore": None}) if team1 is not None else None,
                team2=team2.model_copy(update={"tore": None}) if team2 is not None else None,
                voided_ergebnis=spiel.ergebnis,
                voided_elfmeterschiessen=spiel.elfmeterschiessen,
                voided_sonderereignis=voided_forfeit(spiel.sonderereignis),
            )
        )

    # Bracket order, not the order the recursion happened to reach each fixture.
    walk.faults.sort(key=_fault_order)

    return BracketResolution(advancements=advancements, bracket_faults=walk.faults)


@dataclass(frozen=True)
class SaisonMembership:
    """One club's `saison_teams` row: the name this season is played under, and the day the club left it."""

    name: str
    #: `None` while the club still competes.
    departed_from: str | None


@dataclass(frozen=True)
class BookedSpielort:
    """The `spielorte` row a fixture's venue reference names, as it stands now."""

    inactive_since: str | None


@dataclass(frozen=True)
class BookedSchiedsrichter:
    """The `schiedsrichter` row a fixture's referee reference names, as the booking judges it."""

    inactive_since: str | None
    #: Whether the referee's own confirmation stands on the record; no write takes one back.
    confirmed: bool
    #: The club the referee belongs to, whose matches they are never booked onto.
    team_id: CustomObjectId | None
    #: The last day of the licence the league saw live, null until it has.
    schein_expires_on: str | None


# Why a referee cannot be booked onto a fixture, in the order they are judged.
type FLBookingRefusalReason = Literal["retired", "unconfirmed", "without_schein", "schein_expires", "own_team"]

BOOKING_REFUSAL_CODES: Final[Mapping[FLBookingRefusalReason, FieldCode]] = {
    "retired": Code.BOOKING_UNKNOWN_RESOURCE,
    "unconfirmed": Code.BOOKING_UNCONFIRMED_SCHIEDSRICHTER,
    "without_schein": Code.BOOKING_WITHOUT_SCHEIN,
    "schein_expires": Code.BOOKING_SCHEIN_EXPIRES,
    "own_team": Code.BOOKING_OWN_TEAM,
}


@dataclass(frozen=True)
class BookingRefusal:
    """Why a referee cannot be booked onto a fixture, and for a licence ending before its day, that last day."""

    reason: FLBookingRefusalReason
    schein_expires_on: str | None = None


def judge_schiedsrichter_booking(
    schiedsrichter: BookedSchiedsrichter, *, date: str | None, team_ids: Iterable[CustomObjectId | None], today: str
) -> BookingRefusal | None:
    """Why this referee cannot be booked onto a fixture dated `date` fielding `team_ids`, or `None`, asked by the save and the picker.

    An undated fixture, or a side not yet known, judges only what it holds.
    """

    if schiedsrichter.inactive_since is not None:
        return BookingRefusal("retired")

    if not schiedsrichter.confirmed:
        return BookingRefusal("unconfirmed")

    expires_on = schiedsrichter.schein_expires_on
    if expires_on is None or schein_state_of(expires_on=expires_on, today=today) == "missing":
        return BookingRefusal("without_schein")

    if date is not None and expires_on < date:
        return BookingRefusal("schein_expires", schein_expires_on=expires_on)

    if schiedsrichter.team_id is not None and schiedsrichter.team_id in set(team_ids):
        return BookingRefusal("own_team")

    return None


@dataclass(frozen=True)
class ResolvedReferences:
    """The venue and the referee this payload's references name, read by the caller to keep this module synchronous."""

    #: `None` where the payload names none, and where the id names no row at all.
    spielort: BookedSpielort | None = None
    schiedsrichter: BookedSchiedsrichter | None = None


def _composed_side(submitted: FLSpielTeamFieldPayload | None, tore: int | None) -> FLSpielTeamField | None:
    """One side as the document will hold it: the team, and the goals the result composes."""

    return None if submitted is None else FLSpielTeamField(team_id=submitted.team_id, tore=tore)


def _composed_spielort(submitted: FLSpielortFieldPayload | None) -> FLSpielortFieldRecord | None:
    return None if submitted is None else FLSpielortFieldRecord(spielort_id=submitted.spielort_id, mietpreis=submitted.mietpreis)


def _composed_schiedsrichter(submitted: FLSpielSchiedsrichterFieldPayload | None) -> FLSpielSchiedsrichterFieldRecord | None:
    return (
        None
        if submitted is None
        else FLSpielSchiedsrichterFieldRecord(schiedsrichter_id=submitted.schiedsrichter_id, payment=submitted.payment)
    )


@dataclass(frozen=True)
class ComposedErgebnis:
    """The goals a payload leaves on its fixture, and the side whose forfeit composed them where one did."""

    team1_tore: int | None
    team2_tore: int | None
    forfeited_by: FLSpielSide | None

    @property
    def ergebnis(self) -> str | None:
        return f"{self.team1_tore}:{self.team2_tore}" if self.team1_tore is not None and self.team2_tore is not None else None


def compose_ergebnis(payload: FLPatchSpielDataPayload, rules: FLSaisonRules) -> ComposedErgebnis:
    """The result as the save composes it."""

    # An unresolved slot has nobody to score, so an unresolved fixture carries no goals rather than
    # a partial result `counted_tore` has to pass over.
    both_sides_known = payload.team1 is not None and payload.team2 is not None
    team1_tore = payload.team1.tore if both_sides_known and payload.team1 is not None else None
    team2_tore = payload.team2.tore if both_sides_known and payload.team2 is not None else None

    # `both_sides_known` again, so this function keeps the invariant its first lines state rather
    # than resting on `state_forfeit_without_two_sides` refusing the same shape one layer up.
    forfeited_by = SONDEREREIGNIS_FORFEITED_BY.get(payload.sonderereignis or "") if both_sides_known else None
    if forfeited_by is not None:
        # Composed, since a figure the client supplied can disagree with the regulation; the side that stayed away, or
        # that the league declared the match lost for, takes the loser's goals.
        awarded = rules.forfeit_ergebnis
        team1_tore, team2_tore = (
            (awarded.verlierer_tore, awarded.sieger_tore) if forfeited_by == "team1" else (awarded.sieger_tore, awarded.verlierer_tore)
        )

    return ComposedErgebnis(team1_tore=team1_tore, team2_tore=team2_tore, forfeited_by=forfeited_by)


def apply_payload_to_spiel(stored: FLSpiel, payload: FLPatchSpielDataPayload, rules: FLSaisonRules, *, now: datetime) -> FLSpiel:
    """The fixture the save and its dry run compose, the forfeit off the season's `rules` and `now` judging it played or to come."""

    result = compose_ergebnis(payload, rules)

    schiedsrichter = _composed_schiedsrichter(payload.schiedsrichter)
    # A match to come books nobody it cannot name: a re-dating that puts a played match back among those to come leaves
    # its slot empty for a referee to be booked.
    if schiedsrichter is not None and schiedsrichter.schiedsrichter_id is None and not is_played(date=payload.date, time=payload.time, now=now):
        schiedsrichter = None

    plays_elfmeterschiessen = stored.saison_phase != "gruppenphase" or rules.points.kind == "elfmeterschiessen"
    # A forfeit's composed result is never level, since its award names a winner, so it keeps no shoot-out.
    keeps_elfmeterschiessen = plays_elfmeterschiessen and result.ergebnis is not None and result.team1_tore == result.team2_tore

    return stored.model_copy(
        update={
            "date": payload.date,
            "time": payload.time,
            "spielort": _composed_spielort(payload.spielort),
            "schiedsrichter": schiedsrichter,
            "team1": _composed_side(payload.team1, result.team1_tore),
            "team2": _composed_side(payload.team2, result.team2_tore),
            "team1_quelle": payload.team1_quelle,
            "team2_quelle": payload.team2_quelle,
            "ergebnis": result.ergebnis,
            "elfmeterschiessen": payload.elfmeterschiessen if keeps_elfmeterschiessen else None,
            "sonderereignis": payload.sonderereignis,
        }
    )


def stored_in_slice(spiel_id: CustomObjectId, saison: Sequence[FLSpiel]) -> FLSpiel:
    """The fixture under edit from the caller's slice, raising where a truncated or wrong-season slice lacks it."""

    stored = next((spiel for spiel in saison if spiel.id == spiel_id), None)
    if stored is None:
        raise ValueError(f"the season slice does not hold spiel {spiel_id}, so no refusal over it can be trusted")

    return stored


def find_state_refusal(payload: FLPatchSpielDataPayload) -> FieldFault | None:
    """Why this patch's sonderereignis must be refused, or `None`, judged on the payload, which states the event and the goals."""

    submitted_tore = [side.tore for side in (payload.team1, payload.team2) if side is not None and side.tore is not None]

    # Refused rather than silently emptied: the goals are somebody's typing, and a save that discards
    # them without saying so is how a real result disappears.
    if payload.sonderereignis in SONDEREREIGNIS_WITHOUT_AN_ERGEBNIS and submitted_tore:
        return FieldFault(path=("sonderereignis",), code=Code.STATE_ERGEBNIS_ON_A_NON_EVENT, status=HTTPStatus.UNPROCESSABLE_CONTENT)

    # An unresolved slot has nobody who could have failed to appear or lost the match, and the award below would have
    # no side to land on.
    if payload.sonderereignis in SONDEREREIGNIS_FORFEITED_BY and (payload.team1 is None or payload.team2 is None):
        return FieldFault(path=("sonderereignis",), code=Code.STATE_FORFEIT_WITHOUT_TWO_SIDES, status=HTTPStatus.UNPROCESSABLE_CONTENT)

    return None


def find_missing_elfmeterschiessen_refusal(patched: FLSpiel, rules: FLSaisonRules) -> tuple[FieldFault, ...]:
    """A fault on each shoot-out box where a level group result lacks the shoot-out its season decides it by, or none.

    Whatever befell the match: an abandoned one left level names no winner, so the committee leaves it without a result
    while it decides, then has it replayed, awards a score that is not level, or annuls it.
    """

    if rules.points.kind != "elfmeterschiessen" or patched.saison_phase != "gruppenphase" or patched.elfmeterschiessen is not None:
        return ()

    if patched.ergebnis is None or patched.team1 is None or patched.team2 is None:
        return ()

    if patched.team1.tore != patched.team2.tore:
        return ()

    return tuple(
        FieldFault(path=("elfmeterschiessen", side), code=Code.PAYLOAD_REFUSED, status=HTTPStatus.UNPROCESSABLE_CONTENT) for side in SIDES
    )


def find_ergebnis_before_start_refusal(stored: FLSpiel, patched: FLSpiel, *, started: bool) -> APIError | None:
    """`ergebnis_before_saison_start`: goals, a shoot-out, a forfeit or an abandonment a save would newly store before the season's start."""

    if started:
        return None

    # Against the stored fixture and the composed one, so a result resubmitted unchanged or cleared passes and no fixture
    # already holding one is trapped.
    new_tore = any(
        saved is not None and saved.tore is not None and saved.tore != (None if held is None else held.tore)
        for saved, held in ((patched.team1, stored.team1), (patched.team2, stored.team2))
    )
    new_record = patched.sonderereignis in SONDEREREIGNIS_PRODUCING_A_RECORD and patched.sonderereignis != stored.sonderereignis
    # A shoot-out decides a level result, compared by its counts: the composed fixture carries the payload's
    # model, and two models of different classes never compare equal.
    saved_elfmeterschiessen, held_elfmeterschiessen = patched.elfmeterschiessen, stored.elfmeterschiessen
    new_elfmeterschiessen = saved_elfmeterschiessen is not None and (
        held_elfmeterschiessen is None
        or (saved_elfmeterschiessen.team1, saved_elfmeterschiessen.team2) != (held_elfmeterschiessen.team1, held_elfmeterschiessen.team2)
    )

    if not new_tore and not new_record and not new_elfmeterschiessen:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.ERGEBNIS_BEFORE_SAISON_START)


def find_team_not_in_saison_refusal(
    spiel_id: CustomObjectId,
    payload: FLPatchSpielDataPayload,
    saison: Sequence[FLSpiel],
    membership: Mapping[CustomObjectId, SaisonMembership],
) -> APIError | None:
    """`eligibility_team_not_in_saison`: a side newly fielding a club the season holds no row for, so a stored one stays correctable."""

    stored = stored_in_slice(spiel_id, saison)

    for submitted, stored_side in ((payload.team1, stored.team1), (payload.team2, stored.team2)):
        if submitted is None or (stored_side is not None and stored_side.team_id == submitted.team_id):
            continue

        if submitted.team_id not in membership:
            return APIError(HTTPStatus.CONFLICT, Code.ELIGIBILITY_TEAM_NOT_IN_SAISON)

    return None


def find_eligibility_refusal(
    spiel_id: CustomObjectId,
    payload: FLPatchSpielDataPayload,
    saison: Sequence[FLSpiel],
    membership: Mapping[CustomObjectId, SaisonMembership],
) -> tuple[FieldFault, ...]:
    """Each side whose club this patch fields past its exit, keyed on the payload's `date`, so an undated fixture is refused."""

    stored = stored_in_slice(spiel_id, saison)
    faults: list[FieldFault] = []

    for label, submitted, stored_side in (("team1", payload.team1, stored.team1), ("team2", payload.team2, stored.team2)):
        if submitted is None:
            continue

        stays = stored_side is not None and stored_side.team_id == submitted.team_id
        member = membership.get(submitted.team_id)

        # Every input the predicate reads, the date and the event as well as the side, so clearing the carve-out is
        # judged as a re-dating is and the escape this refusal names is no one-way door.
        if stays and payload.date == stored.date and payload.sonderereignis == stored.sonderereignis:
            continue

        if member is None or member.departed_from is None:
            continue

        absence_recorded = records_an_absence(side=label, sonderereignis=payload.sonderereignis, saison_phase=stored.saison_phase)

        if absence_recorded or (payload.date is not None and payload.date < member.departed_from):
            continue

        faults.append(FieldFault(path=(label, "team_id"), code=Code.ELIGIBILITY_DISQUALIFIED, status=HTTPStatus.CONFLICT))

    return tuple(faults)


# A match plus its overrun, the changeover and the travel: the league plays several matches at one
# ground, so this spaces them rather than banning the pairing.
CLASH_BUFFER_MINUTES = 4 * 60

MINUTES_PER_DAY = 24 * 60

# Derived rather than assumed to be one: widen the buffer past a day and the read below has to widen
# with it, or the rule silently stops seeing the fixtures it now reaches.
CLASH_REACH_DAYS = math.ceil(CLASH_BUFFER_MINUTES / MINUTES_PER_DAY)


def _minutes_into_day(time: str) -> int:
    """`HH:MM:SS` as minutes past midnight, its seconds dropped since nothing is scheduled to the second."""

    hours, minutes, _ = time.split(":")

    return int(hours) * 60 + int(minutes)


def _minutes_of(day: str, time: str) -> int:
    """Minutes past midnight alone put 23:30 and 00:30 twenty-three hours apart when they are one apart."""

    return date.fromisoformat(day).toordinal() * MINUTES_PER_DAY + _minutes_into_day(time)


def days_a_clash_can_reach(day: str) -> list[str]:
    """Every day a fixture dated `day` can clash into, this one included -- the days a booking read has to fetch."""

    return [days_after(day=day, days=offset) for offset in range(-CLASH_REACH_DAYS, CLASH_REACH_DAYS + 1)]


def find_spiel_date_refusal(*, date: str | None, spieltag_start: str | None, spieltag_end: str | None) -> FieldFault | None:
    """Why this fixture's date must be refused, bounded by the side of the span it falls past, or `None`, an undated one included."""

    if date is None or spieltag_start is None or spieltag_end is None:
        return None

    if spieltag_start <= date <= spieltag_end:
        return None

    bounds: dict[str, Bound] = {"earliest": spieltag_start} if date < spieltag_start else {"latest": spieltag_end}

    return FieldFault(path=("date",), code=Code.SPIEL_OUTSIDE_SPIELTAG, status=HTTPStatus.CONFLICT, bounds=bounds)


# A fixture whose referee block carries the record's id: never `FLSpielJoined`, whose block withholds it.
type BookedSpiel = FLSpiel | FLSpielJoinedAdmin


@dataclass(frozen=True)
class BookedReferences:
    """A fixture's venue and referee, each `None` where the question this answers leaves that reference out."""

    spielort_id: CustomObjectId | None
    schiedsrichter_id: CustomObjectId | None


def _chosen_references(spiel: BookedSpiel | FLPatchSpielDataPayload | FLSpielSlotHolder) -> BookedReferences:
    return BookedReferences(
        spielort_id=spiel.spielort.spielort_id if spiel.spielort is not None else None,
        schiedsrichter_id=spiel.schiedsrichter.schiedsrichter_id if spiel.schiedsrichter is not None else None,
    )


def _side_ids(spiel: FLSpiel | FLPatchSpielDataPayload) -> tuple[CustomObjectId | None, CustomObjectId | None]:
    """The clubs a fixture fields, by id alone, an unresolved slot as `None`."""

    return (
        spiel.team1.team_id if spiel.team1 is not None else None,
        spiel.team2.team_id if spiel.team2 is not None else None,
    )


def find_new_bookings(stored: FLSpiel, payload: FLPatchSpielDataPayload, rules: FLSaisonRules) -> BookedReferences:
    """Which references the booking rules judge: each one it moves or keeps on a fixture it reopens, and a kept referee's moved match.

    The kept referee is judged again where the save moves the day or a side of a fixture it leaves to be played.

    Two changes that can break a booking are judged by no save, and the match editor's read serves the booked referee's
    reason in their place. The bracket's own fill of a knockout side, which `advance_bracket_winners` writes inside a
    result's save: refusing it would refuse a result about another fixture. And a change on the referee's own record, a
    club set or the licence's day moved earlier: the referee editor's save would then be refused over fixtures it does not
    show.
    """

    chosen = _chosen_references(payload)
    held = _chosen_references(stored)
    ergebnis = compose_ergebnis(payload, rules).ergebnis

    # A retirement passes a played or called-off fixture by and leaves its booking, so the save
    # putting it back among those still to be played is the booking nothing judged.
    reopened = reopens(stored, ergebnis=ergebnis, sonderereignis=payload.sonderereignis)
    # A match to be played alone: correcting the day of one played, or called off, books nobody for it.
    moved = is_unplayed(ergebnis=ergebnis, sonderereignis=payload.sonderereignis) and (
        payload.date != stored.date or _side_ids(payload) != _side_ids(stored)
    )

    return BookedReferences(
        spielort_id=chosen.spielort_id if reopened or chosen.spielort_id != held.spielort_id else None,
        schiedsrichter_id=chosen.schiedsrichter_id if reopened or moved or chosen.schiedsrichter_id != held.schiedsrichter_id else None,
    )


# Where the save's payload holds each resource: a refusal about one names it, so the editor marks that field.
RESOURCE_PATHS: Final[Mapping[Literal["Spielort", "Schiedsrichter"], FieldPath]] = {
    "Spielort": ("spielort", "spielort_id"),
    "Schiedsrichter": ("schiedsrichter", "schiedsrichter_id"),
}


def find_booking_refusal(
    spiel_id: CustomObjectId,
    payload: FLPatchSpielDataPayload,
    saison: Sequence[FLSpiel],
    resolved: ResolvedReferences,
    rules: FLSaisonRules,
    *,
    today: str,
) -> tuple[FieldFault, ...]:
    """Why this patch's venue and referee must be refused, each on its own box, judging only a reference `find_new_bookings` names."""

    stored = stored_in_slice(spiel_id, saison)
    new = find_new_bookings(stored, payload, rules)

    def unknown(path: FieldPath, chosen: CustomObjectId | None, row: BookedSpielort | None) -> FieldFault | None:
        if chosen is None or (row is not None and row.inactive_since is None):
            return None

        return FieldFault(path=path, code=Code.BOOKING_UNKNOWN_RESOURCE, status=HTTPStatus.CONFLICT)

    def schiedsrichter() -> FieldFault | None:
        path = RESOURCE_PATHS["Schiedsrichter"]
        # A booking naming nobody is kept where the fixture stores one, and never made: only an erasure makes one.
        if (
            payload.schiedsrichter is not None
            and payload.schiedsrichter.schiedsrichter_id is None
            and (stored.schiedsrichter is None or stored.schiedsrichter.schiedsrichter_id is not None)
        ):
            return FieldFault(path=path, code=Code.BOOKING_UNKNOWN_RESOURCE, status=HTTPStatus.CONFLICT)

        if new.schiedsrichter_id is None:
            return None

        # An id naming no row reads as a retired one.
        if resolved.schiedsrichter is None:
            return FieldFault(path=path, code=Code.BOOKING_UNKNOWN_RESOURCE, status=HTTPStatus.CONFLICT)

        # The fixture as the save leaves it.
        refusal = judge_schiedsrichter_booking(resolved.schiedsrichter, date=payload.date, team_ids=_side_ids(payload), today=today)
        if refusal is None:
            return None

        bounds: dict[str, Bound] = {} if refusal.schein_expires_on is None else {"valid_until": refusal.schein_expires_on}
        return FieldFault(path=path, code=BOOKING_REFUSAL_CODES[refusal.reason], status=HTTPStatus.CONFLICT, bounds=bounds)

    return faults_of((unknown(RESOURCE_PATHS["Spielort"], new.spielort_id, resolved.spielort), schiedsrichter()))


@dataclass(frozen=True)
class BookedSlot:
    """One other fixture's claim on a venue or a referee."""

    spiel_id: CustomObjectId
    # Beside the number, which is unique within one season alone, and this claim can sit in any.
    saison_id: str
    spiel_nr: int
    date: str
    time: str
    resource: Literal["Spielort", "Schiedsrichter"]


@dataclass(frozen=True)
class SlotClaim:
    """One venue or referee a fixture holds at the hour `spiel_double_booked` measures from."""

    resource: Literal["Spielort", "Schiedsrichter"]
    #: The `spiele` path holding the reference, which the read of the other fixtures is keyed on.
    field: Literal["spielort.spielort_id", "schiedsrichter.schiedsrichter_id"]
    reference: CustomObjectId
    date: str
    time: str


def find_slot_claims(spiel: BookedSpiel | FLPatchSpielDataPayload) -> list[SlotClaim]:
    """Every venue and referee `spiel_double_booked` judges on this fixture, asked of a payload and of the fixture it replaces alike."""

    # The partition the read of the other fixtures filters on: an event freeing the slot double-books nothing, and
    # judging it would make the admin move a fixture before recording that it was called off.
    if spiel.date is None or spiel.time is None or spiel.sonderereignis not in SONDEREREIGNIS_KEEPING_ITS_SLOT:
        return []

    held = _chosen_references(spiel)
    claims: list[SlotClaim] = []

    if held.spielort_id is not None:
        claims.append(SlotClaim("Spielort", "spielort.spielort_id", held.spielort_id, spiel.date, spiel.time))

    if held.schiedsrichter_id is not None:
        claims.append(SlotClaim("Schiedsrichter", "schiedsrichter.schiedsrichter_id", held.schiedsrichter_id, spiel.date, spiel.time))

    return claims


def find_claims_made(stored: BookedSpiel, payload: FLPatchSpielDataPayload) -> list[SlotClaim]:
    """Every claim this payload makes that the stored fixture did not already make."""

    # A claim the fixture already made was in every rival's snapshot or anchored, and judging it again would refuse every
    # save of a fixture a reopening left clashing until somebody moves it.
    standing = set(find_slot_claims(stored))

    return [claim for claim in find_slot_claims(payload) if claim not in standing]


def build_slot_holder_filter(claims: Sequence[SlotClaim]) -> dict[str, Any]:
    references: dict[str, set[Any]] = {}
    for claim in claims:
        references.setdefault(claim.field, set()).add(claim.reference)

    return {
        # No `saison_id`: a double booking crosses competitions.
        "$or": [{field: {"$in": list(ids)}} for field, ids in references.items()],
        # The neighbouring days too: the rule measures a real interval, so a fixture at 00:30 clashes with
        # one at 23:30 the evening before, which a read scoped to the claim's own date never fetches.
        "date": {"$in": sorted({day for claim in claims for day in days_a_clash_can_reach(claim.date)})},
        "time": {"$ne": None},
        # An abandoned match used the ground and the referee; the rest freed both.
        "sonderereignis": {"$in": list(SONDEREREIGNIS_KEEPING_ITS_SLOT)},
    }


def slots_booked_against(claim: SlotClaim, holders: Sequence[FLSpielSlotHolder], *, spiel_id: CustomObjectId) -> list[BookedSlot]:
    """Every fixture in `holders` but `spiel_id` holding `claim`'s row."""

    return [
        BookedSlot(
            spiel_id=holder.id,
            saison_id=holder.saison_id,
            spiel_nr=holder.spiel_nr,
            date=holder.date,
            time=holder.time,
            resource=claim.resource,
        )
        for holder in holders
        if holder.id != spiel_id and _reference_of(_chosen_references(holder), claim.resource) == claim.reference
    ]


def find_schiedsrichter_to_anchor(stored: FLSpiel, payload: FLPatchSpielDataPayload, rules: FLSaisonRules) -> CustomObjectId | None:
    """The referee the save anchors, read off the functions the booking and clash rules read, so it misses none a rule judged."""

    new = find_new_bookings(stored, payload, rules)
    claimed = any(claim.resource == "Schiedsrichter" for claim in find_claims_made(stored, payload))

    return _chosen_references(payload).schiedsrichter_id if new.schiedsrichter_id is not None or claimed else None


def find_clash_refusal(*, date: str | None, time: str | None, booked: Sequence[BookedSlot]) -> tuple[FieldFault, ...]:
    """Why this fixture's venue and referee must be refused, each on its own box, against `booked`, every other fixture holding either."""

    if date is None or time is None:
        return ()

    return tuple(
        FieldFault(path=RESOURCE_PATHS[resource], code=Code.SPIEL_DOUBLE_BOOKED, status=HTTPStatus.CONFLICT)
        for resource in RESOURCE_PATHS
        if _first_clash(date=date, time=time, booked=[slot for slot in booked if slot.resource == resource]) is not None
    )


def _first_clash(*, date: str, time: str, booked: Sequence[BookedSlot]) -> BookedSlot | None:
    """The earliest slot in `booked` less than the buffer away."""

    start = _minutes_of(date, time)
    for slot in sorted(booked, key=lambda entry: (entry.date, entry.time, entry.saison_id, entry.spiel_nr)):
        if abs(_minutes_of(slot.date, slot.time) - start) < CLASH_BUFFER_MINUTES:
            return slot

    return None


def find_ergebnis_removal_refusal(spiel_id: CustomObjectId, payload: FLPatchSpielDataPayload, saison: Sequence[FLSpiel]) -> APIError | None:
    """Why emptying a side that holds stored goals must be refused."""

    stored = stored_in_slice(spiel_id, saison)

    for submitted, stored_side in ((payload.team1, stored.team1), (payload.team2, stored.team2)):
        if submitted is not None or stored_side is None or stored_side.tore is None:
            continue

        return APIError(HTTPStatus.CONFLICT, Code.ERGEBNIS_SIDE_EMPTIED)

    return None


def find_departed_occupants(spiele: Sequence[FLSpielJoinedInternal]) -> list[FLBracketFaultOccupant]:
    """Every fixture fielding a team that left the season, in every phase, judged by the `exited` its read serves."""

    faults: list[FLBracketFaultOccupant] = []
    for spiel in sorted(spiele, key=lambda entry: (entry.saison_id, entry.spiel_nr)):
        for side in SIDES:
            occupant: FLSpielTeamFieldJoinedInternal | None = getattr(spiel, side)
            if occupant is None or occupant.austritt is None or occupant.exited is None:
                continue

            if records_an_absence(side=side, sonderereignis=spiel.sonderereignis, saison_phase=spiel.saison_phase):
                continue

            faults.append(
                FLBracketFaultOccupant(
                    reason="departed_occupant",
                    spiel_id=spiel.id,
                    spiel_nr=spiel.spiel_nr,
                    side=side,
                    team_id=occupant.team_id,
                    team_name=occupant.name,
                    austritt_type=occupant.austritt.type,
                    exited_since=occupant.austritt.date,
                    spiel_date=spiel.date,
                )
            )

    return faults


def _fielded_twice[Spiel: FLSpielCommon](spiele: Sequence[Spiel]) -> list[tuple[Spiel, FLSpielSide]]:
    """`spieltag_occupied`'s state wherever stored: each side whose club stands twice on its Spieltag, grouped by matchday alone."""

    keyed: list[tuple[tuple[CustomObjectId, CustomObjectId], Spiel, FLSpielSide]] = []

    for spiel in sorted(spiele, key=lambda entry: (entry.saison_id, entry.spiel_nr)):
        for side in SIDES:
            occupant: FLSpielTeamField | None = getattr(spiel, side)
            if occupant is not None:
                keyed.append(((spiel.spieltag_id, occupant.team_id), spiel, side))

    # Built for every side and kept only where the club appears twice, so the report stays in fixture
    # order: each appearance is a place the correction could be made, and the choice is the admin's.
    appearances = Counter(key for key, _, _ in keyed)

    return [(spiel, side) for key, spiel, side in keyed if appearances[key] > 1]


def find_double_entries(spiele: Sequence[FLSpielJoinedInternal]) -> list[FLBracketFaultSpieltag]:
    """Every appearance `_fielded_twice` finds, as the report names it: off the joined fixtures, which carry each side's name."""

    faults: list[FLBracketFaultSpieltag] = []
    for spiel, side in _fielded_twice(spiele):
        occupant: FLSpielTeamFieldJoinedInternal = getattr(spiel, side)
        faults.append(
            FLBracketFaultSpieltag(
                reason="fielded_twice",
                spiel_id=spiel.id,
                spiel_nr=spiel.spiel_nr,
                spieltag_id=spiel.spieltag_id,
                side=side,
                team_id=occupant.team_id,
                team_name=occupant.name,
            )
        )

    return faults


def find_retired_bookings(
    spiele: Sequence[FLSpielJoinedAdmin],
    *,
    retired_spielorte: Mapping[CustomObjectId, str],
    retired_schiedsrichter: Mapping[CustomObjectId, str],
) -> list[FLBracketFaultBooking]:
    """`booking_unknown_resource`'s state on a fixture still to be played, wherever it got stored."""

    faults: list[FLBracketFaultBooking] = []

    for spiel in sorted(spiele, key=lambda entry: (entry.saison_id, entry.spiel_nr)):
        # A played or called-off fixture keeps a retired row lawfully: `spielort_still_booked` lets the row retire past it.
        if not is_unplayed(ergebnis=spiel.ergebnis, sonderereignis=spiel.sonderereignis):
            continue

        if spiel.spielort is not None and (retired_on := retired_spielorte.get(spiel.spielort.spielort_id)) is not None:
            faults.append(
                FLBracketFaultBooking(
                    reason="retired_booking",
                    spiel_id=spiel.id,
                    spiel_nr=spiel.spiel_nr,
                    booking="spielort",
                    booking_id=spiel.spielort.spielort_id,
                    name=spiel.spielort.name,
                    inactive_since=retired_on,
                )
            )

        # A booking naming nobody joins no row, so neither a name nor a retirement.
        schiedsrichter = spiel.schiedsrichter
        if (
            schiedsrichter is not None
            and schiedsrichter.schiedsrichter_id is not None
            and schiedsrichter.name is not None
            and (retired_on := retired_schiedsrichter.get(schiedsrichter.schiedsrichter_id)) is not None
        ):
            faults.append(
                FLBracketFaultBooking(
                    reason="retired_booking",
                    spiel_id=spiel.id,
                    spiel_nr=spiel.spiel_nr,
                    booking="schiedsrichter",
                    booking_id=schiedsrichter.schiedsrichter_id,
                    name=schiedsrichter.name,
                    inactive_since=retired_on,
                )
            )

    return faults


def find_double_bookings(spiele: Sequence[FLSpielJoinedAdmin], holders: Sequence[FLSpielSlotHolder]) -> list[FLBracketFaultClash]:
    """`spiel_double_booked`'s state wherever stored, judged as a save would be, `holders` holding every fixture claiming these rows."""

    faults: list[FLBracketFaultClash] = []

    for spiel in sorted(spiele, key=lambda entry: (entry.saison_id, entry.spiel_nr)):
        for claim in find_slot_claims(spiel):
            slot = _first_clash(date=claim.date, time=claim.time, booked=slots_booked_against(claim, holders, spiel_id=spiel.id))
            if slot is None:
                continue

            held = spiel.spielort if claim.resource == "Spielort" else spiel.schiedsrichter

            faults.append(
                FLBracketFaultClash(
                    reason="double_booked",
                    spiel_id=spiel.id,
                    spiel_nr=spiel.spiel_nr,
                    saison_id=spiel.saison_id,
                    booking="spielort" if claim.resource == "Spielort" else "schiedsrichter",
                    name=held.name if held is not None else None,
                    other_spiel_id=slot.spiel_id,
                    other_saison_id=slot.saison_id,
                    other_spiel_nr=slot.spiel_nr,
                    other_date=slot.date,
                    other_time=slot.time,
                )
            )

    return faults


def _reference_of(references: BookedReferences, resource: Literal["Spielort", "Schiedsrichter"]) -> CustomObjectId | None:
    return references.spielort_id if resource == "Spielort" else references.schiedsrichter_id


@dataclass(frozen=True)
class SpieltagRelease:
    """One side emptied so a team can be fielded here, carrying what that fixture loses lest a deleted scoreline read as an emptied slot."""

    spiel_id: CustomObjectId
    spiel_nr: int
    side: FLSpielSide
    other_side_present: bool
    voided_ergebnis: str | None
    voided_elfmeterschiessen: FLSpielElfmeterschiessen | None
    # Carried because the `$set` cannot read the fixture it empties.
    voided_sonderereignis: FLSonderereignis | None


@dataclass(frozen=True)
class SpieltagVerdict:
    """What fielding this payload does to the rest of the Spieltag; `releases` is void unless `refusal` is `None`."""

    refusal: APIError | None
    releases: list[SpieltagRelease]


def judge_spieltag_occupancy(
    spiel_id: CustomObjectId,
    payload: FLPatchSpielDataPayload,
    saison: Sequence[FLSpiel],
) -> SpieltagVerdict:
    """Where this payload's teams already stand on the same Spieltag."""

    stored = stored_in_slice(spiel_id, saison)

    if payload.team1 is not None and payload.team2 is not None and payload.team1.team_id == payload.team2.team_id:
        return SpieltagVerdict(
            refusal=APIError(HTTPStatus.CONFLICT, Code.SPIELTAG_OCCUPIED),
            releases=[],
        )

    fielded = {side.team_id for side in (payload.team1, payload.team2) if side is not None}
    releases: list[SpieltagRelease] = []

    same_spieltag = (spiel for spiel in saison if spiel.id != spiel_id and spiel.spieltag_id == stored.spieltag_id)

    # Sorted, so a refusal names the earliest offending fixture and two runs plan the same releases.
    for other in sorted(same_spieltag, key=lambda spiel: spiel.spiel_nr):
        sides: tuple[tuple[FLSpielSide, FLSpielTeamField | None, FLSpielQuelle | None], ...] = (
            ("team1", other.team1, other.team1_quelle),
            ("team2", other.team2, other.team2_quelle),
        )

        for label, occupant, quelle in sides:
            if occupant is None or occupant.team_id not in fielded:
                continue

            if quelle is not None:
                return SpieltagVerdict(
                    refusal=APIError(HTTPStatus.CONFLICT, Code.SPIELTAG_OCCUPIED),
                    releases=[],
                )

            releases.append(
                SpieltagRelease(
                    spiel_id=other.id,
                    spiel_nr=other.spiel_nr,
                    side=label,
                    # The write path strips the other side's goals -- scored against the team being
                    # removed -- so it has to know whether a side is there to strip.
                    other_side_present=(other.team2 if label == "team1" else other.team1) is not None,
                    voided_ergebnis=other.ergebnis,
                    voided_elfmeterschiessen=other.elfmeterschiessen,
                    voided_sonderereignis=voided_forfeit(other.sonderereignis),
                )
            )

    return SpieltagVerdict(refusal=None, releases=releases)


def find_advancement_occupancy_refusal(saison: Sequence[FLSpielCommon], advancements: Sequence[SlotAdvancement]) -> APIError | None:
    """Why resolving the bracket must be refused, or `None`: the sides it fills from the wiring reach no request's occupancy rule."""

    moved = {advancement.spiel_id: advancement for advancement in advancements}
    resolved = [
        spiel.model_copy(update={"team1": moved[spiel.id].team1, "team2": moved[spiel.id].team2}) if spiel.id in moved else spiel
        for spiel in saison
    ]

    # `_fielded_twice` on both sides, so the fault refused here is the one the report shows.
    def keys(spiele: Sequence[FLSpielCommon]) -> set[tuple[CustomObjectId, CustomObjectId]]:
        return {(spiel.spieltag_id, getattr(spiel, side).team_id) for spiel, side in _fielded_twice(spiele)}

    # A pair already stored is skipped: refusing over a standing fault would block every edit that could repair it.
    if not keys(resolved) - keys(saison):
        return None

    return APIError(HTTPStatus.CONFLICT, Code.SPIELTAG_OCCUPIED_BY_THE_RESOLUTION)


def _voided_key(result: FLSpielVoidedErgebnis) -> str:
    """One deleted result as a comparable identity: its fixture and each value it held."""

    return result.model_dump_json()


def voided_ergebnisse_of(rewrites: Iterable[FLSpielVoidedErgebnis]) -> list[FLSpielVoidedErgebnis]:
    """Every stored result `rewrites` delete, each once by number, read alike by the dry run and the save comparing what was confirmed."""

    voided = {
        _voided_key(rewrite): rewrite
        for rewrite in rewrites
        if rewrite.voided_ergebnis is not None or rewrite.voided_elfmeterschiessen is not None or rewrite.voided_sonderereignis is not None
    }

    return sorted(voided.values(), key=lambda result: result.spiel_nr)


def find_voided_ergebnisse_refusal(*, confirmed: Iterable[FLSpielVoidedErgebnis], voided: Iterable[FLSpielVoidedErgebnis]) -> APIError | None:
    """Refuse a save deleting later results other than those it confirms, by value, so a result changed since is asked again."""

    if {_voided_key(result) for result in confirmed} == {_voided_key(result) for result in voided}:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.VOIDED_RESULTS_STALE)


def _quelle_key(quelle: FLSpielQuelle) -> tuple[Any, ...]:
    """One source as a hashable identity, so 'the same outcome feeding two slots' is a set lookup."""

    if isinstance(quelle, FLSpielQuelleSpiel):
        return ("spiel", quelle.spiel_nr, quelle.ausgang)
    return ("gruppe", quelle.gruppe, quelle.platz)


def _wiring_refusal() -> APIError:
    """One code for every shape with the same repair -- the season moved under the page, so reload."""

    return APIError(HTTPStatus.CONFLICT, Code.WIRING_UNSUPPORTED)


def find_wiring_refusal(
    spiel_id: CustomObjectId,
    payload: FLPatchSpielDataPayload,
    saison: Sequence[FLSpiel],
    *,
    # No default: a caller that forgot it would accept a slot wired to a group the season does not run.
    number_of_gruppen: int,
) -> APIError | None:
    """Why this patch's bracket wiring must be refused -- the write path only."""

    stored = stored_in_slice(spiel_id, saison)

    # A group fixture's clubs are the draw's, sent back as stored: another club, or none, would file the fixture under
    # another group or under none, and the table reads a fixture only where both its clubs share a group.
    if stored.saison_phase == "gruppenphase" and any(
        (submitted.team_id if submitted is not None else None) != (kept.team_id if kept is not None else None)
        for submitted, kept in ((payload.team1, stored.team1), (payload.team2, stored.team2))
    ):
        return _wiring_refusal()

    by_nr = {spiel.spiel_nr: spiel for spiel in saison}
    used = {
        _quelle_key(quelle)
        for spiel in saison
        if spiel.id != spiel_id
        for quelle in (spiel.team1_quelle, spiel.team2_quelle)
        if quelle is not None
    }

    sides = (
        ("team1", payload.team1, payload.team1_quelle, stored.team1_quelle),
        ("team2", payload.team2, payload.team2_quelle, stored.team2_quelle),
    )

    # A source this payload keeps still holds, so the other side cannot point at it, seeded before the loop so the answer
    # does not depend on which side the admin moved.
    used |= {_quelle_key(quelle) for _, _, quelle, stored_quelle in sides if quelle is not None and quelle == stored_quelle}

    opening_round_rank = _opening_round_rank(saison)

    for _, _, quelle, stored_quelle in sides:
        # The payload replaces the fixture wholesale, so a rule reading it alone would latch every
        # later edit of a fixture already wired this way.
        if quelle is None or quelle == stored_quelle:
            continue

        if stored.saison_phase == "gruppenphase":
            return _wiring_refusal()

        if isinstance(quelle, FLSpielQuelleSpiel):
            source = by_nr.get(quelle.spiel_nr)
            if source is None:
                return _wiring_refusal()
            if source.saison_phase == "gruppenphase":
                return _wiring_refusal()
            if PHASE_RANK[source.saison_phase] >= PHASE_RANK[stored.saison_phase]:
                return _wiring_refusal()

        # Before the round check, as a dangling `spiel_nr` is judged before its phase: whether the
        # season runs the group at all comes first, whichever round the slot is in.
        if isinstance(quelle, FLSpielQuelleGruppe) and quelle.gruppe not in offered_gruppen(number_of_gruppen):
            return APIError(HTTPStatus.CONFLICT, Code.WIRING_GRUPPE_NOT_RUN)

        if isinstance(quelle, FLSpielQuelleGruppe) and opening_round_rank is not None and opening_round_rank < PHASE_RANK[stored.saison_phase]:
            return APIError(HTTPStatus.CONFLICT, Code.WIRING_SEED_PAST_THE_OPENING_ROUND)

        key = _quelle_key(quelle)
        if key in used:
            return _wiring_refusal()
        used.add(key)

    for label, team, quelle, _ in sides:
        if quelle is None:
            continue

        stored_team = stored.team1 if label == "team1" else stored.team2
        stored_id = stored_team.team_id if stored_team is not None else None
        submitted_id = team.team_id if team is not None else None
        if stored_id != submitted_id:
            return _wiring_refusal()

    return None


def _mail_ergebnis_of(spiel: FLSpielCommon) -> FLSpielMailErgebnis | None:
    """A fixture's result as a mail states it, `None` while either side holds no goals."""

    if spiel.team1 is None or spiel.team2 is None or spiel.team1.tore is None or spiel.team2.tore is None:
        return None

    shoot_out = spiel.elfmeterschiessen

    return FLSpielMailErgebnis(
        tore=FLSpielMailPair(team1=spiel.team1.tore, team2=spiel.team2.tore),
        elfmeterschiessen=None if shoot_out is None else FLSpielMailPair(team1=shoot_out.team1, team2=shoot_out.team2),
    )


def _mail_entry_of(spiel: FLSpielCommon, junctions: Mapping[Any, Mapping[str, Any]]) -> FLSpielMailEntry:
    """A fixture holding both sides as a mail names it, each club by its season row's name."""

    if spiel.team1 is None or spiel.team2 is None:
        raise ValueError(f"spiel {spiel.spiel_nr} holds a result, so it fields both sides")

    return FLSpielMailEntry(
        team1=junctions[spiel.team1.team_id]["name"], team2=junctions[spiel.team2.team_id]["name"], date=spiel.date, time=spiel.time
    )


def _clubs_mails(*, spiel: FLSpielCommon, junctions: Mapping[Any, Mapping[str, Any]], data: FLOutboxData, occasion: str) -> list[OwedMail]:
    """A mail to each confirmed seat of both clubs `spiel` fields, keyed by `occasion`, the club and the seat."""

    return [
        OwedMail(
            key=f"{occasion}/{side.team_id}/{recipient.seat}",
            to=recipient.email,
            data=data,
            reference=FLOutboxReference(collection=Collection.SPIELE, id=spiel.id, seat=None),
            team=FLOutboxTeam(saison_id=spiel.saison_id, team_id=side.team_id),
        )
        for side in (spiel.team1, spiel.team2)
        if side is not None
        for recipient in confirmed_recipients(kontakte=junctions[side.team_id].get("kontakte"))
    ]


def brings_a_declared_loss(*, stored: FLSpiel, patched: FLSpiel) -> bool:
    """Whether a save leaving `stored` as `patched` brings a declared loss: the event newly entered, or turned to the other side."""

    return patched.sonderereignis in SONDEREREIGNIS_SPIELVERLUST and patched.sonderereignis != stored.sonderereignis


def award_notices_of(*, stored: FLSpiel, patched: FLSpiel, junctions: Mapping[Any, Mapping[str, Any]]) -> list[OwedMail]:
    """Both clubs' word where this save brings a declared loss, keyed by `stored.version` so a retried transaction owes nothing twice."""

    lost_by = SONDEREREIGNIS_SPIELVERLUST.get(patched.sonderereignis or "")
    if lost_by is None or not brings_a_declared_loss(stored=stored, patched=patched):
        return []

    after = _mail_ergebnis_of(patched)
    if after is None:
        raise ValueError("a declared loss composes its result, which `state_forfeit_without_two_sides` guarantees")

    data = FLSpielAwardedData(
        kind="spiel_awarded",
        spiel_nr=patched.spiel_nr,
        spiel=_mail_entry_of(patched, junctions),
        lost_by=lost_by,
        before=_mail_ergebnis_of(stored),
        after=after,
    )

    return _clubs_mails(spiel=patched, junctions=junctions, data=data, occasion=f"spiel/{patched.id}/awarded/{stored.version}")


def voided_notices_of(
    *,
    saison: Sequence[FLSpiel],
    voided: Sequence[FLSpielVoidedErgebnis],
    caused_by_spiel_nr: int,
    junctions: Mapping[Any, Mapping[str, Any]],
) -> list[OwedMail]:
    """Both clubs' word of each result a save deletes, as `saison` held it, keyed by that `version`, which each deletion raises."""

    by_id = {spiel.id: spiel for spiel in saison}
    mails: list[OwedMail] = []
    for spiel_id in sorted({each.spiel_id for each in voided}, key=str):
        held = by_id[spiel_id]
        data = FLSpielErgebnisVoidedData(
            kind="spiel_ergebnis_voided",
            spiel_nr=held.spiel_nr,
            spiel=_mail_entry_of(held, junctions),
            voided=_mail_ergebnis_of(held),
            caused_by_spiel_nr=caused_by_spiel_nr,
        )
        mails += _clubs_mails(spiel=held, junctions=junctions, data=data, occasion=f"spiel/{spiel_id}/voided/{held.version}")

    return mails
