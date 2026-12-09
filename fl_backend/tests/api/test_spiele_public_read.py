from collections.abc import Mapping
from typing import Any

import pytest
from bson import ObjectId
from pydantic import BaseModel

from app.api.spiele.schemas import (
    FLSpielJoined,
    FLSpielJoinedAdmin,
    FLSpielortFieldPublic,
    FLSpielSchiedsrichterFieldPublic,
    FLSpielTeamFieldJoined,
)
from app.api.spieltage.services import build_spielplan
from tests.app_client import app_under_test
from tests.core.app_source import api_routes
from tests.documents import AUSTRITT, spiel_document, spieltag_document

# The two figures the base tier never serves, the rent and the fee, spelled as a document spells them: the
# assertions below search published property names, where a model's field name need not match.
MIETPREIS_KEY = "mietpreis"
PAYMENT_KEY = "payment"
MONEY_KEYS = frozenset({MIETPREIS_KEY, PAYMENT_KEY})

# What the backend keeps off a served fixture side, the stored exit's free text naming a school and its day, spelled as a
# document spells them, since a model's field name need not match: the day is served as `exited_since` alone.
AUSTRITT_DETAIL_KEYS = frozenset({"reason", "date"})

# Searched per side rather than over the whole body: a fixture's own `date` shares its name with a
# withdrawal's, so a body-wide search for that key could never fail.
SIDES = ("team1", "team2")

SAISON_ID = "2026"

SPIEL_ID = ObjectId("6890a1b2c3d4e5f607240001")
SPIELTAG_ID = ObjectId("6890a1b2c3d4e5f6072400a1")
HOME = ObjectId("6890a1b2c3d4e5f607240011")
AWAY = ObjectId("6890a1b2c3d4e5f607240012")
SPIELORT_ID = ObjectId("6890a1b2c3d4e5f607240021")
SCHIEDSRICHTER_ID = ObjectId("6890a1b2c3d4e5f607240022")

MIETPREIS = 80
PAYMENT = 30

SPIELORT_NAME = "Sportplatz Ost"

# Written out rather than composed from the pair, so a reducer agreeing with any spelling of the
# rule -- the whole surname, or the initial without its dot -- fails these cases.
SCHIEDSRICHTER_SURNAME = "Kern"
SCHIEDSRICHTER_NAME = f"Ada {SCHIEDSRICHTER_SURNAME}"
PUBLIC_SCHIEDSRICHTER_NAME = "Ada K."


def stored_document() -> dict[str, Any]:
    """The fixture as `spiele` holds it: both figures present, and no `austritt`, which a read joins on."""

    return spiel_document(
        spiel_id=SPIEL_ID,
        saison_id=SAISON_ID,
        spiel_nr=1,
        spieltag_id=SPIELTAG_ID,
        team1={"team_id": HOME, "tore": 2},
        team2={"team_id": AWAY, "tore": 1},
        date="2026-03-15",
        time="14:00:00",
        spielort={"spielort_id": SPIELORT_ID, "mietpreis": MIETPREIS},
        schiedsrichter={"schiedsrichter_id": SCHIEDSRICHTER_ID, "payment": PAYMENT},
        ergebnis="2:1",
    )


def joined_document() -> dict[str, Any]:
    """The same fixture as the pipeline hands it to a read model, derived from `stored_document` so its money is the money stored."""

    document = stored_document()

    return {
        **document,
        "team1": {**document["team1"], "name": "Alpha", "shorthand": "ALX", "gruppe": "A", "logo_id": None, "austritt": None, "exited": None},
        "team2": {
            **document["team2"],
            "name": "Beta",
            "shorthand": "BEX",
            "gruppe": "A",
            "logo_id": None,
            "austritt": dict(AUSTRITT),
            "exited": {"austritt_type": AUSTRITT["type"], "exited_since": AUSTRITT["date"]},
        },
        "spielort": {**document["spielort"], "name": SPIELORT_NAME, "maps_query": "Sportplatz Ost, Frankfurt"},
        "ansetzung_confirmed": None,
        "for_third_place": False,
        # A referee publishing their name and agreeing to this fixture: both gates pass, so the reduction is what is left.
        "schiedsrichter": {**document["schiedsrichter"], "name": SCHIEDSRICHTER_NAME, "name_is_public": True, "einsatz_confirmed": True},
    }


def keys_anywhere(payload: Any) -> set[str]:
    """Every mapping key at every depth, since a per-path check proves only the paths somebody thought of."""

    if isinstance(payload, Mapping):
        return set(payload) | {key for value in payload.values() for key in keys_anywhere(value)}

    if isinstance(payload, list):
        return {key for item in payload for key in keys_anywhere(item)}

    return set()


def keys_under(payload: Any, field: str) -> set[str]:
    """Every mapping key at every depth beneath any `field` key, wherever one is nested."""

    if isinstance(payload, Mapping):
        nested = {key for value in payload.values() for key in keys_under(value, field)}
        return nested | keys_anywhere(payload.get(field))

    if isinstance(payload, list):
        return {key for item in payload for key in keys_under(item, field)}

    return set()


# The whole membership of each base-tier embedded shape, so a field added to one is named here or fails.
PUBLIC_EMBEDDED_FIELDS = [
    pytest.param(FLSpielortFieldPublic, frozenset({"spielort_id", "name", "maps_query"}), id="the venue"),
    pytest.param(FLSpielSchiedsrichterFieldPublic, frozenset({"name", "name_is_public"}), id="the referee"),
]

# The base-tier fixture's whole membership: its aggregation projects no allow-list, so a field added to `FLSpielCommon`
# would reach an anonymous caller unnamed.
BASE_TIER_SPIEL_FIELDS = frozenset(
    {
        "id",
        "team1",
        "team2",
        "team1_quelle",
        "team2_quelle",
        "date",
        "time",
        "spielort",
        "schiedsrichter",
        "ergebnis",
        "elfmeterschiessen",
        "spieltag_id",
        "spiel_nr",
        "sonderereignis",
        "saison_phase",
        "saison_id",
        # Published by decision, and past what an erasure rewrites.
        "note",
        # A verdict and never a row: no seat, no answer's reason.
        "ansetzung_confirmed",
        # The one rule for the match for third place, which the join composes.
        "for_third_place",
    }
)


class TestTheEmbeddedShapes:
    """What each embedded base-tier model declares, read off `model_fields` rather than off an instance."""

    @pytest.mark.parametrize(("public_model", "public_fields"), PUBLIC_EMBEDDED_FIELDS)
    def test_the_base_tier_shape_declares_exactly_these_fields(self, public_model: type[BaseModel], public_fields: frozenset[str]):
        """Pinned whole, since the venue's money-bearing twin extends this shape and a subset relation survives a field added here."""

        assert set(public_model.model_fields) == public_fields


class TestTheJoinedSideShapes:
    """What the served side declares, read off `model_fields` rather than off an instance."""

    def test_the_served_side_declares_exactly_these_fields(self):
        """Pinned whole, since the internal shape inherits it and a subset relation against that survives a field added here."""

        assert set(FLSpielTeamFieldJoined.model_fields) == {"team_id", "name", "shorthand", "gruppe", "logo_id", "exited", "tore"}


# A withheld name reads `name` null, which the frontend words as „anonym“, and a published name keeps its surname's
# initial alone; the consent itself is not served, since the name it decides is the answer.
SCHIEDSRICHTER_STATES = [
    pytest.param({"name_is_public": True}, {"name": PUBLIC_SCHIEDSRICHTER_NAME}, id="published"),
    pytest.param({"name_is_public": False}, {"name": None}, id="withheld"),
]

# The two base-tier reads listing a season's fixtures, each with the fields its answer holds beside the matchdays.
SCHEDULE_READS = [
    pytest.param("/api/saisons/{saison_id}/spielplan", {"current_spieltag_id": None}, id="Spielplan"),
    pytest.param("/api/saisons/{saison_id}/ko_runde", {}, id="K.-o.-Runde"),
]


class TestTheScheduleServesTheSchiedsrichterByEinwilligung:
    """Built into each schedule route's own response model, since the schedule lists its fixtures through a model of its own."""

    @pytest.mark.parametrize(("path", "beside"), SCHEDULE_READS)
    @pytest.mark.parametrize(("schiedsrichter", "served"), SCHIEDSRICHTER_STATES)
    def test_a_public_reader_gets_no_name_whole_and_none_withheld(
        self, path: str, beside: dict[str, Any], schiedsrichter: dict[str, Any], served: dict[str, Any]
    ):
        document = joined_document()
        fixture = {**document, "schiedsrichter": {**document["schiedsrichter"], **schiedsrichter}}
        spieltag = spieltag_document(SPIELTAG_ID, SAISON_ID, 1)
        (route,) = [route for route in api_routes(app_under_test()) if route.path == path and route.methods == {"GET"}]

        spieltage = build_spielplan([spieltag], [fixture])
        answer = route.response_model.model_validate({"spieltage": spieltage, **beside}).model_dump(mode="json", by_alias=True)

        # The whole block, so the record id and the fee are refused as well as the name.
        assert [spiel["schiedsrichter"] for spiel in answer["spieltage"][0]["spiele"]] == [served]


# Two groups of an odd and an even size, each club by its group.
GRUPPEN = {"Ahorn": "A", "Birke": "A", "Eiche": "A", "Linde": "B", "Ulme": "B"}
CLUB_IDS = {name: ObjectId(f"6890a1b2c3d4e5f6072401{index:02d}") for index, name in enumerate(GRUPPEN)}


def club_side(name: str) -> dict[str, Any]:
    """A side as the join hands it to the Spielplan, its group the club's season row's."""

    return {
        "team_id": CLUB_IDS[name],
        "tore": None,
        "name": name,
        "shorthand": name[:3].upper(),
        "gruppe": GRUPPEN[name],
        "logo_id": None,
        "austritt": None,
        "exited": None,
    }


def a_pairing(spiel_nr: int, spieltag_id: ObjectId, home: str, away: str, saison_phase: str = "gruppenphase") -> dict[str, Any]:
    document = joined_document()

    return {
        **document,
        "_id": ObjectId(),
        "spiel_nr": spiel_nr,
        "spieltag_id": spieltag_id,
        "saison_phase": saison_phase,
        "team1": club_side(home),
        "team2": club_side(away),
        "ergebnis": None,
    }


class TestEachGroupMatchdayNamesItsByes:
    def test_a_club_of_a_group_on_none_of_the_matchdays_spiele_sits_it_out(self):
        """Derived on read: a group of three leaves one club out of every matchday, and a group with no match that day all of it."""

        first, second, knockout = ObjectId(), ObjectId(), ObjectId()
        spieltage = [
            spieltag_document(first, SAISON_ID, 1),
            spieltag_document(second, SAISON_ID, 2),
            spieltag_document(knockout, SAISON_ID, 1, saison_phase="viertelfinale"),
        ]
        spiele = [
            a_pairing(1, first, "Ahorn", "Birke"),
            a_pairing(2, first, "Linde", "Ulme"),
            a_pairing(3, second, "Birke", "Eiche"),
            a_pairing(4, knockout, "Ahorn", "Linde", saison_phase="viertelfinale"),
        ]

        served = build_spielplan(spieltage, spiele)

        assert [[(bye.name, bye.gruppe) for bye in spieltag.byes] for spieltag in served] == [
            [("Eiche", "A")],
            [("Ahorn", "A"), ("Linde", "B"), ("Ulme", "B")],
            # A knockout round fields whom the bracket names, so nobody sits it out.
            [],
        ]

    def test_a_club_gone_by_the_matchdays_first_match_sits_none_of_it_out(self):
        """Eiche leaves on the third matchday's day: it sits the first out, plays the second, and is no bye on the third."""

        first, second, third = ObjectId(), ObjectId(), ObjectId()
        spieltage = [spieltag_document(spieltag_id, SAISON_ID, position) for position, spieltag_id in enumerate((first, second, third), 1)]
        pairings = [
            {**a_pairing(1, first, "Ahorn", "Birke"), "date": "2026-03-01"},
            {**a_pairing(2, second, "Birke", "Eiche"), "date": "2026-03-08"},
            {**a_pairing(3, third, "Ahorn", "Birke"), "date": "2026-03-15"},
        ]
        # The join folds the club's season row into each of its sides, so every one of Eiche's carries its exit.
        left = {**AUSTRITT, "date": "2026-03-15"}
        spiele = [
            {**spiel, **{slot: {**spiel[slot], "austritt": left} for slot in SIDES if spiel[slot]["name"] == "Eiche"}} for spiel in pairings
        ]

        served = build_spielplan(spieltage, spiele)

        assert [[bye.name for bye in spieltag.byes] for spieltag in served] == [["Eiche"], ["Ahorn"], []]


class TestTheSpielShapes:
    """What each fixture model declares, and what survives validation of one raw document through it."""

    def test_a_booked_schiedsrichter_yet_to_agree_is_withheld_whole(self):
        document = joined_document()
        yet_to_agree = {
            **document,
            "schiedsrichter": {**document["schiedsrichter"], "name": None, "name_is_public": False, "einsatz_confirmed": False},
        }

        assert FLSpielJoined.model_validate(yet_to_agree).schiedsrichter is None

    def test_the_base_tier_spiel_declares_exactly_these_fields(self):
        """Pinned whole, since the admin and the internal shapes inherit it and a subset relation survives a field added here."""

        assert set(FLSpielJoined.model_fields) == BASE_TIER_SPIEL_FIELDS

    def test_the_base_tier_spiel_drops_the_reason_and_the_day(self):
        """`FLSpielJoined` is what the Spielplan and a match's page answer with, and Pydantic ignores an undeclared key."""

        dumped = FLSpielJoined.model_validate(joined_document()).model_dump()

        for side in SIDES:
            assert AUSTRITT_DETAIL_KEYS & keys_under(dumped, side) == set()


# (stored, what the base tier serves): the first word and the last one's initial, whatever stands between them.
SCHIEDSRICHTER_NAME_CASES = [
    pytest.param(SCHIEDSRICHTER_NAME, PUBLIC_SCHIEDSRICHTER_NAME, id="one surname"),
    pytest.param("Ada van der Berg", "Ada B.", id="a particle"),
]


class TestTheSurnameReduction:
    """A rule shortening the last word alone would serve `Ada van der B.`, publishing a particle or half a double surname."""

    @pytest.mark.parametrize(("stored", "served"), SCHIEDSRICHTER_NAME_CASES)
    def test_the_base_tier_shape_applies_it(self, stored: str, served: str):
        """Through the model, which is how the rule reaches a caller: a reducer nothing calls would pass a case on the rule alone."""

        published = {"schiedsrichter_id": SCHIEDSRICHTER_ID, "name": stored, "name_is_public": True}

        assert FLSpielSchiedsrichterFieldPublic.model_validate(published).name == served


# What no base-tier read may publish anywhere in its answer: the admin fixture shape, either figure, and the booked
# referee's record id. Property names as the document publishes them, which are the keys a body carries.
WITHHELD_PROPERTIES = MONEY_KEYS | {"schiedsrichter_id"}
ADMIN_SPIEL_SCHEMA = FLSpielJoinedAdmin.__name__


def _reached(document: Mapping[str, Any], schema: Any) -> tuple[set[str], set[str]]:
    """Every component schema and every property name a response schema reaches, through every `$ref` and nesting."""

    components = document["components"]["schemas"]
    names: set[str] = set()
    properties: set[str] = set()
    pending = [schema]
    while pending:
        node = pending.pop()
        if isinstance(node, list):
            pending.extend(node)
        elif isinstance(node, dict):
            ref = node.get("$ref")
            if ref is None:
                properties.update(node.get("properties", {}))
                pending.extend(node.values())
            elif (name := ref.rsplit("/", 1)[-1]) not in names:
                names.add(name)
                pending.append(components[name])

    return names, properties


def _reads_under(document: Mapping[str, Any], scheme: str) -> dict[str, tuple[set[str], set[str]]]:
    """Every GET the document publishes under `scheme` alone, with what its answer reaches."""

    return {
        path: _reached(document, operation["responses"]["200"]["content"])
        for path, operations in document["paths"].items()
        for method, operation in operations.items()
        if method == "get" and operation.get("security") == [{scheme: []}]
    }


def test_no_base_tier_read_publishes_the_admin_spiel_shape_either_figure_or_the_schiedsrichters_record():
    """Read off the published document, so every base-tier read serving a fixture is held, a new one with no case of its own among them."""

    document = app_under_test().openapi()
    reads = _reads_under(document, "BaseKey")

    leaks = {path: sorted(({ADMIN_SPIEL_SCHEMA} & names) | (WITHHELD_PROPERTIES & properties)) for path, (names, properties) in reads.items()}
    assert {path: leaked for path, leaked in leaks.items() if leaked} == {}

    # Non-vacuous: the base-tier reads serving a fixture are among those walked, and the walk sees a leak where one
    # stands, the admin fixture reads reaching the shape and all three keys.
    assert [path for path, (_, properties) in reads.items() if "spiel_nr" in properties]
    admin_spiel_reads = [properties for names, properties in _reads_under(document, "AdminKey").values() if ADMIN_SPIEL_SCHEMA in names]
    assert admin_spiel_reads
    assert all(WITHHELD_PROPERTIES <= properties for properties in admin_spiel_reads)
