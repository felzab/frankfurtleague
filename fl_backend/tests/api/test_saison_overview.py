"""The Übersicht places each kind of open work on its card, and leaves out what asks nothing."""

from collections.abc import AsyncIterator
from datetime import datetime
from typing import Any, ClassVar
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from httpx2 import Response
from pymongo.asynchronous.database import AsyncDatabase

from app.api.saisons.overview import (
    AUFSTELLUNGEN_AS,
    BEWERBUNGEN_AS,
    BEWERBUNGEN_SAISON_AS,
    GRUPPEN_AS,
    KADER_WAITING_AS,
    PICKED_TEAM_AS,
    PLANNED_AS,
    QUEUE_ROWS_AS,
    SAISON_TEAMS_AS,
    SPIELBERICHTE_AS,
    SPIELE_AS,
    FLOverviewBewerbungRow,
    FLOverviewKaderRow,
    _gaps,
    _lacks_aufstellung,
    _undrawn,
    build_overview_pipeline,
    fault_line,
    overview_of,
)
from app.api.spiele.schemas import (
    FLBracketFault,
    FLBracketFaultClash,
    FLBracketFaultGruppe,
    FLBracketFaultOccupant,
    FLBracketFaultSpiel,
    FLBracketFaultWiring,
    FLSpielJoinedInternal,
    FLSpielJoinedInternalListAdapter,
)
from app.core.collections import Collection
from app.core.crud import aggregate_many_from_db
from tests import documents
from tests.app_client import app_client, app_under_test
from tests.config import ADMIN_AUTH, build_test_config, grants_for_the_suite
from tests.database import a_clean_database, held_corpus
from tests.worker import worker_database

SAISON = "2026"
OTHER_SAISON = "2025"
PATH = f"/api/saisons/{SAISON}/overview"

NOW = datetime(2026, 3, 15, 12, tzinfo=ZoneInfo("Europe/Berlin"))
TODAY = "2026-03-15"

# Its own hex range, as every module in this suite carves one.
OID = "6890a1b2c3d4e5f6079a{:04x}"
HOME, AWAY, PICKED = ObjectId(OID.format(0x101)), ObjectId(OID.format(0x102)), ObjectId(OID.format(0x103))
EXITED = ObjectId(OID.format(0x104))
SPIELORT, SCHIEDSRICHTER = ObjectId(OID.format(0x201)), ObjectId(OID.format(0x202))
NEW_SCHOOL, PICKED_TEAM, DECIDED = ObjectId(OID.format(0x301)), ObjectId(OID.format(0x302)), ObjectId(OID.format(0x303))
CLASH_SPIELTAG = ObjectId(OID.format(0x400))

# One fixture per kind, numbered so a failure names it.
OVERDUE, MOVED, UNPLAYED, REPORTED, PROPOSED, UNDATED, DECLINED, OPEN_SIDE = range(1, 9)
CLASH_FIRST, CLASH_SECOND, CALLED_OFF, OTHER_SAISONS, SCHIEDSRICHTER_OWED, SHORT_NOTICE, LINED_UP, STRUCK_OUT = range(9, 17)

# As `spiele` stores them: every name the Übersicht serves is joined from the rows seeded beside them.
ORT = {"spielort_id": SPIELORT, "mietpreis": 40}
SCHIEDSRICHTER_BOOKING = {"schiedsrichter_id": SCHIEDSRICHTER, "payment": 20}


def _side(team_id: ObjectId, tore: int | None = None) -> dict[str, Any]:
    return {"team_id": team_id, "tore": tore}


def spiel(nr: int, date: str | None, *, saison_id: str = SAISON, **fields: Any) -> dict[str, Any]:
    """A group fixture of its own matchday, slot and cast set unless `fields` empties one."""

    set_for = {
        "spieltag_id": ObjectId(OID.format(0x500 + nr)),
        "team1": _side(HOME),
        "team2": _side(AWAY),
        "date": date,
        "time": None if date is None else "15:00:00",
        "spielort": None if date is None else ORT,
        "schiedsrichter": None if date is None else SCHIEDSRICHTER_BOOKING,
    }

    return documents.spiel_document(spiel_id=ObjectId(OID.format(nr)), saison_id=saison_id, spiel_nr=nr, **{**set_for, **fields})


def team_row(spiel: dict[str, Any], team_id: ObjectId, **fields: Any) -> dict[str, Any]:
    return documents.spielbestaetigung_document(spiel, party={"kind": "team", "team_id": team_id}, **fields)


SCHIEDSRICHTER_PARTY = {"kind": "schiedsrichter", "schiedsrichter_id": SCHIEDSRICHTER}


SPIELE = {
    OVERDUE: spiel(OVERDUE, "2026-03-20"),
    MOVED: spiel(MOVED, "2026-03-21"),
    UNPLAYED: spiel(UNPLAYED, "2026-03-10"),
    REPORTED: spiel(REPORTED, "2026-03-08", ergebnis="2:1", team1=_side(HOME, 2), team2=_side(AWAY, 1)),
    PROPOSED: spiel(PROPOSED, "2026-03-25"),
    UNDATED: spiel(UNDATED, None),
    DECLINED: spiel(DECLINED, "2026-03-28", schiedsrichter=None),
    OPEN_SIDE: spiel(OPEN_SIDE, "2026-03-29", saison_phase="halbfinale", team1=None),
    # One club fielded twice on one matchday: the smallest stored fault, reported on both fixtures.
    CLASH_FIRST: spiel(CLASH_FIRST, "2026-04-01", spieltag_id=CLASH_SPIELTAG, time="10:00:00"),
    CLASH_SECOND: spiel(CLASH_SECOND, "2026-04-01", spieltag_id=CLASH_SPIELTAG, time="18:00:00", team2=_side(PICKED), schiedsrichter=None),
    CALLED_OFF: spiel(CALLED_OFF, None, sonderereignis="ausgefallen"),
    STRUCK_OUT: spiel(STRUCK_OUT, None, sonderereignis="annulliert"),
    OTHER_SAISONS: spiel(OTHER_SAISONS, None, saison_id=OTHER_SAISON),
    SCHIEDSRICHTER_OWED: spiel(SCHIEDSRICHTER_OWED, "2026-03-19"),
    SHORT_NOTICE: spiel(SHORT_NOTICE, "2026-03-17"),
    # Its line-ups due since 10:00 today, and both in.
    LINED_UP: spiel(LINED_UP, "2026-03-16", time="10:00:00"),
}

AUFSTELLUNGEN = [documents.aufstellung_document(SPIELE[LINED_UP], team_id, starters=[ObjectId()]) for team_id in (HOME, AWAY)]

ROWS = [
    team_row(SPIELE[OVERDUE], HOME, deadline="2026-03-14", asked_at="2026-03-10"),
    # Minted for the day the fixture was set for before it moved: it speaks for an Ansetzung the fixture has left.
    team_row({**SPIELE[MOVED], "date": "2026-03-22"}, HOME, deadline="2026-03-14", asked_at="2026-03-10"),
    team_row(
        SPIELE[PROPOSED],
        AWAY,
        deadline="2026-03-20",
        asked_at="2026-03-12",
        answer={
            "kind": "declined",
            "at": "2026-03-14",
            "by": {"kind": "kontakt", "seat": "trainer"},
            "vorschlag": {"date": "2026-03-27", "time": "16:00:00"},
            "reason": None,
        },
    ),
    documents.spielbestaetigung_document(
        SPIELE[DECLINED],
        party=SCHIEDSRICHTER_PARTY,
        asked_at="2026-03-10",
        closed={"reason": "schiedsrichter_declined"},
    ),
    # The booked referee owing an answer past the deadline too: the fixture's one row names both parties.
    documents.spielbestaetigung_document(SPIELE[OVERDUE], party=SCHIEDSRICHTER_PARTY, deadline="2026-03-14", asked_at="2026-03-10"),
    # The referee alone still to answer, past the clubs' deadline: a referee answers until the kick-off, so nothing lapsed.
    documents.spielbestaetigung_document(SPIELE[SCHIEDSRICHTER_OWED], party=SCHIEDSRICHTER_PARTY, deadline="2026-03-12", asked_at="2026-03-05"),
    # Asked yesterday inside the notice period, so due today.
    team_row(SPIELE[SHORT_NOTICE], HOME, deadline=TODAY, asked_at="2026-03-14"),
]


def bewerbung(bewerbung_id: ObjectId, status: str, submitted_at: str, **fields: Any) -> dict[str, Any]:
    """Two of its three seats confirmed by their own people."""

    kontakte = documents.kontakte_document(
        trainer=documents.kontaktperson_document("Anna", confirmed_at="2026-03-01"),
        ansprechperson=documents.kontaktperson_document("Ben"),
        stellvertretung=documents.kontaktperson_document("Cem", confirmed_at="2026-03-02"),
    )

    return documents.bewerbung_document(bewerbung_id, SAISON, status, kontakte=kontakte, submitted_at=submitted_at, **fields)


ONE_CONFIRMED = documents.kontakte_document(stellvertretung=documents.kontaktperson_document("Dana", confirmed_at="2026-03-01"))

# One confirmed signatory acts for a club, a confirmed Trainer alone does not, and a club out of the season needs nobody.
SAISON_TEAMS = [
    documents.saison_team_document(SAISON, HOME, "Lessing", "LES", kontakte=ONE_CONFIRMED),
    documents.saison_team_document(SAISON, AWAY, "Goethe", "GOE", kontakte=ONE_CONFIRMED),
    documents.saison_team_document(
        SAISON,
        PICKED,
        "Schiller",
        "SCH",
        kontakte=documents.kontakte_document(trainer=documents.kontaktperson_document("Emil", confirmed_at="2026-03-01")),
    ),
    documents.saison_team_document(
        SAISON, EXITED, "Herder", "HER", austritt={"type": "rueckzug", "reason": "Schulwechsel", "date": "2026-03-01"}
    ),
]

# A live row the league has not released keeps its pupil out of every line-up; a released row, a retired one, one of
# another season and one of a club out of the season ask nothing.
KADER = [
    documents.saison_spieler_document(ObjectId(OID.format(0x601)), SAISON, AWAY, released_on=None),
    documents.saison_spieler_document(ObjectId(OID.format(0x602)), SAISON, HOME),
    documents.saison_spieler_document(ObjectId(OID.format(0x603)), SAISON, PICKED, released_on=None, inactive_since="2026-03-01"),
    documents.saison_spieler_document(ObjectId(OID.format(0x604)), OTHER_SAISON, HOME, released_on=None),
    documents.saison_spieler_document(ObjectId(OID.format(0x605)), SAISON, EXITED, released_on=None),
    documents.saison_spieler_document(ObjectId(OID.format(0x606)), SAISON, AWAY),
    documents.saison_spieler_document(ObjectId(OID.format(0x607)), SAISON, AWAY, inactive_since="2026-03-01"),
]


@pytest.fixture(scope="module")
async def seeded_url(mongo_replica_set_url: str) -> AsyncIterator[str]:
    database_name = build_test_config().db_base_name

    async def seed(database: AsyncDatabase) -> None:
        await database[Collection.GRANTS].insert_many(grants_for_the_suite())
        await database[Collection.SAISONS].insert_many(
            [documents.saison_document(OTHER_SAISON, "past"), documents.saison_document(SAISON, "active")]
        )
        await database[Collection.TEAMS].insert_many(
            [
                documents.team_document(HOME, "Lessing", "LES"),
                documents.team_document(AWAY, "Goethe", "GOE"),
                documents.team_document(PICKED, "Schiller", "SCH"),
            ]
        )
        await database[Collection.SAISON_TEAMS].insert_many(SAISON_TEAMS)
        await database[Collection.SAISON_SPIELER].insert_many(KADER)
        await database[Collection.SPIELORTE].insert_one(documents.spielort_document(SPIELORT, "Halle Ost", default_mietpreis=40))
        await database[Collection.SCHIEDSRICHTER].insert_one(
            documents.schiedsrichter_document(
                SCHIEDSRICHTER, email="anna.koerner@example.com", name="Anna Körner", default_payment=20, einwilligung=None
            )
        )
        await database[Collection.SPIELE].insert_many(list(SPIELE.values()))
        await database[Collection.SPIELBESTAETIGUNGEN].insert_many(ROWS)
        await database[Collection.SPIELBERICHTE].insert_one(documents.spielbericht_document(SPIELE[REPORTED]))
        await database[Collection.AUFSTELLUNGEN].insert_many(AUFSTELLUNGEN)
        await database[Collection.BEWERBUNGEN].insert_many(
            [
                bewerbung(NEW_SCHOOL, "submitted", "2026-02-01", schule=documents.new_schule_document("Riedberg")),
                bewerbung(PICKED_TEAM, "submitted", "2026-02-10", team_id=PICKED),
                bewerbung(DECIDED, "declined", "2026-01-20", schule=documents.new_schule_document("Westend")),
            ]
        )

    async with held_corpus(mongo_replica_set_url, database_name, seed):
        yield mongo_replica_set_url


async def answered(uri: str, path: str) -> Response:
    async with app_client(uri, app=app_under_test(), now=NOW) as http:
        return await http.get(path, headers=dict(ADMIN_AUTH))


def placed(response: Response) -> dict[str, list[tuple[str, Any]]]:
    """Each card's rows in order, a fixture's by its number, a club's and an application's by its name."""

    return {
        card["card"]: [(row["kind"], row["spiel"]["spiel_nr"] if "spiel" in row else row["name"]) for row in card["rows"]]
        for card in response.json()["cards"]
    }


@pytest.mark.db
class TestEachKindLandsOnItsCard:
    async def test_every_kind_is_on_its_card_and_nothing_else_is(self, seeded_url: str):
        """A kind left out, one widened to another season or a stale row, or a fixture twice on a card changes a list here."""

        response = await answered(seeded_url, PATH)

        assert response.status_code == 200
        assert placed(response) == {
            "due": [
                ("spielbestaetigung_overdue", OVERDUE),
                ("spielbestaetigung_due", SHORT_NOTICE),
                ("spielbestaetigung_due", SCHIEDSRICHTER_OWED),
                # Played with no line-up and no result yet.
                ("aufstellung_missing", UNPLAYED),
            ],
            "ergebnisse": [("spielbericht_open", REPORTED), ("ergebnis_missing", UNPLAYED)],
            "teams": [("kontakt_missing", "Schiller"), ("kader_waiting", "Goethe")],
            "dates": [
                # The fixtures by day, whatever each lacks.
                ("vorschlag_open", PROPOSED),
                # The referee's own decline is a referee missing, one row.
                ("schiedsrichter_missing", DECLINED),
                ("team_missing", OPEN_SIDE),
                ("bracket_fault", CLASH_FIRST),
                # Its referee missing too, which waits for the fault.
                ("bracket_fault", CLASH_SECOND),
                # Undated, so last; lacking its slot, its ground and its referee, it stands once, for the first of them.
                ("appointment_missing", UNDATED),
                # Undated too: it lacks every booking, and only that it was called off is said.
                ("called_off", CALLED_OFF),
            ],
            "bewerbungen": [("bewerbung", "Riedberg"), ("bewerbung", "Schiller")],
        }

    async def test_each_row_carries_what_its_act_writes(self, seeded_url: str):
        """A referee left off the owed parties cannot be entered from the page."""

        rows = {
            (row["kind"], row["spiel"]["spiel_nr"] if "spiel" in row else row["name"]): row
            for card in (await answered(seeded_url, PATH)).json()["cards"]
            for row in card["rows"]
        }
        proposed = rows[("vorschlag_open", PROPOSED)]
        overdue = rows[("spielbestaetigung_overdue", OVERDUE)]
        riedberg = rows[("bewerbung", "Riedberg")]

        assert (proposed["spielbestaetigung_id"], proposed["team_id"], proposed["vorschlag"]) == (
            str(ROWS[2]["_id"]),
            str(AWAY),
            {"date": "2026-03-27", "time": "16:00:00"},
        )
        home, schiedsrichter = (
            {"kind": "team", "team_id": str(HOME)},
            {"kind": "schiedsrichter", "schiedsrichter_id": str(SCHIEDSRICHTER)},
        )
        assert sorted(overdue["parties"], key=str) == sorted(
            [
                {
                    "spielbestaetigung_id": str(ROWS[0]["_id"]),
                    "party": home,
                    "name": "Lessing",
                    "asked_at": "2026-03-10",
                    "due_by": "2026-03-14",
                    "lapsed_on": "2026-03-14",
                },
                # The clubs' deadline binds no referee, who answers until the kick-off: due by the fixture's day.
                {
                    "spielbestaetigung_id": str(ROWS[4]["_id"]),
                    "party": schiedsrichter,
                    "name": "Anna Körner",
                    "asked_at": "2026-03-10",
                    "due_by": "2026-03-20",
                    "lapsed_on": None,
                },
            ],
            key=str,
        )
        assert (riedberg["bewerbung_id"], riedberg["seats_confirmed"]) == (str(NEW_SCHOOL), 2)

    async def test_a_fault_row_serves_only_what_its_line_words(self, seeded_url: str):
        """The club standing twice on the clash's matchday, by its season name: the fixture is the row's own, so nothing else is served."""

        rows = {
            (row["kind"], row["spiel"]["spiel_nr"]): row
            for card in (await answered(seeded_url, PATH)).json()["cards"]
            for row in card["rows"]
            if "spiel" in row
        }

        assert [rows[("bracket_fault", nr)]["fault"] for nr in (CLASH_FIRST, CLASH_SECOND)] == [
            {"reason": "fielded_twice", "team_name": "Lessing"},
            {"reason": "fielded_twice", "team_name": "Lessing"},
        ]


PLANNED = "2027"
NORDEND, LATE = ObjectId(OID.format(0x304)), ObjectId(OID.format(0x305))


@pytest.mark.db
async def test_the_bewerbungen_card_lists_the_open_applications_of_the_saison_read_and_of_the_planned_one(mongo_replica_set_url: str):
    # The running season's Übersicht is where the administration opens: the next season's applications, listed only on its
    # own, would wait unseen there, as would the last ones of a season activated before its first day.

    async with a_clean_database(mongo_replica_set_url, worker_database("fl_saison_overview_test")) as (_, database):
        await database[Collection.SAISONS].insert_many(
            [documents.saison_document(SAISON, "active"), documents.saison_document(PLANNED, "future")]
        )
        await database[Collection.BEWERBUNGEN].insert_many(
            [
                {**bewerbung(LATE, "submitted", "2026-02-01", schule=documents.new_schule_document("Bornheim")), "saison_id": SAISON},
                {**bewerbung(NORDEND, "submitted", "2026-03-01", schule=documents.new_schule_document("Nordend")), "saison_id": PLANNED},
            ]
        )
        (read,) = await aggregate_many_from_db(
            collection=database[Collection.SAISONS], pipeline=build_overview_pipeline(saison_id=SAISON, today=TODAY)
        )

    overview = overview_of(read=read, spiele=FLSpielJoinedInternalListAdapter.validate_python(read[SPIELE_AS]), faults=[], now=NOW)
    (card,) = [card for card in overview.cards if card.card == "bewerbungen"]

    assert (
        overview.bewerbungen_saison_id,
        [(row.name, row.saison_id) for row in card.rows if isinstance(row, FLOverviewBewerbungRow)],
    ) == (PLANNED, [("Bornheim", SAISON), ("Nordend", PLANNED)])


@pytest.mark.db
@pytest.mark.parametrize(
    ("fields", "drawn", "kinds"),
    [
        pytest.param({}, False, ["bewerbungsfenster_missing"], id="without its window"),
        pytest.param({"bewerbung": {"start": "2026-09-01", "end": "2026-10-01", "open": True}}, False, [], id="with it"),
        pytest.param({}, True, [], id="drawn without one"),
    ],
)
async def test_a_planned_saison_without_its_bewerbungsfenster_is_named_on_a_finished_ones_uebersicht(
    mongo_replica_set_url: str, fields: dict[str, Any], drawn: bool, kinds: list[str]
):
    """No school can apply until it is set, and a finished season's Übersicht drops every other gap."""

    async with a_clean_database(mongo_replica_set_url, worker_database("fl_saison_overview_test")) as (_, database):
        await database[Collection.SAISONS].insert_many(
            [documents.saison_document(SAISON, "past"), documents.saison_document(PLANNED, "future", **fields)]
        )
        if drawn:
            await database[Collection.SPIELE].insert_one(spiel(1, None, saison_id=PLANNED))
        (read,) = await aggregate_many_from_db(
            collection=database[Collection.SAISONS], pipeline=build_overview_pipeline(saison_id=SAISON, today=TODAY)
        )

    assert [row.kind for card in overview_of(read=read, spiele=[], faults=[], now=NOW).cards for row in card.rows] == kinds


@pytest.mark.db
@pytest.mark.parametrize(
    ("end", "waits"), [pytest.param(TODAY, [], id="on its last day"), pytest.param("2026-03-14", [("Goethe", 1, 2)], id="the day after")]
)
async def test_a_waiting_kader_shows_once_the_registrierung_has_ended(mongo_replica_set_url: str, end: str, waits: list[tuple[str, int, int]]):
    """Shown before, every club with one admission would ask for a release while its squad still fills."""

    async with a_clean_database(mongo_replica_set_url, worker_database("fl_saison_overview_test")) as (_, database):
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON, "active", registrierung={"end": end, "open": True}))
        await database[Collection.SAISON_TEAMS].insert_many(SAISON_TEAMS)
        await database[Collection.SAISON_SPIELER].insert_many(KADER)
        (read,) = await aggregate_many_from_db(
            collection=database[Collection.SAISONS], pipeline=build_overview_pipeline(saison_id=SAISON, today=TODAY)
        )

    overview = overview_of(read=read, spiele=[], faults=[], now=NOW)

    assert [
        (row.name, row.released, row.kader_size) for card in overview.cards for row in card.rows if isinstance(row, FLOverviewKaderRow)
    ] == waits


def test_a_finished_saisons_uebersicht_keeps_its_applications_alone():
    # A finished season's fixtures take no act any more, so a gap left on one would stand on its Übersicht for good.

    read = {
        SPIELE_AS: [documents.joined_spiel_document(SPIELE[UNDATED])],
        AUFSTELLUNGEN_AS: [],
        QUEUE_ROWS_AS: [],
        SPIELBERICHTE_AS: [],
        "rules": {},
        GRUPPEN_AS: [],
        SAISON_TEAMS_AS: [],
        KADER_WAITING_AS: [],
        PLANNED_AS: [],
        BEWERBUNGEN_AS: [
            {**bewerbung(NEW_SCHOOL, "submitted", "2026-02-01", schule=documents.new_schule_document("Riedberg")), PICKED_TEAM_AS: []}
        ],
        "status": "past",
        BEWERBUNGEN_SAISON_AS: SAISON,
    }

    overview = overview_of(read=read, spiele=FLSpielJoinedInternalListAdapter.validate_python(read[SPIELE_AS]), faults=[], now=NOW)

    assert [(card.card, row.kind) for card in overview.cards for row in card.rows] == [("bewerbungen", "bewerbung")]


def joined(**fields: Any) -> FLSpielJoinedInternal:
    """One fixture of the season as the read joins it, its two clubs named, every gap but those `fields` open closed."""

    closed = {
        "date": "2026-04-01",
        "time": "18:00:00",
        "spielort": {"spielort_id": SPIELORT, "mietpreis": 40},
        "schiedsrichter": {"schiedsrichter_id": SCHIEDSRICHTER, "payment": 20},
        "team1": {"team_id": HOME, "tore": None},
        "team2": {"team_id": AWAY, "tore": None},
    }
    stored = documents.spiel_document(spiel_id=ObjectId(), saison_id=SAISON, spiel_nr=1, spieltag_id=ObjectId(), **{**closed, **fields})

    return FLSpielJoinedInternal.model_validate(documents.joined_spiel_document(stored))


class TestWhatASpielStillLacks:
    """The gaps the Übersicht's dates card lists, judged without the database: a gap missed leaves a fixture unprepared unseen."""

    def test_a_dated_spiel_with_no_time_still_lacks_its_date(self):
        assert _gaps(joined(time=None), today=TODAY) == ["appointment_missing"]

    @pytest.mark.parametrize(
        ("fields", "lacks"),
        [
            pytest.param({"date": TODAY}, ["schiedsrichter_missing"], id="on its day"),
            pytest.param({"date": "2026-03-14"}, ["ergebnis_missing"], id="the day after"),
            pytest.param({"date": TODAY, "ergebnis": "2:1", "team1": _side(HOME, 2), "team2": _side(AWAY, 1)}, [], id="with its result"),
        ],
    )
    def test_a_spiel_lacks_its_schiedsrichter_until_it_is_played(self, fields: dict[str, Any], lacks: list[str]):
        """A match played without a booked referee is done: a row asking for one would stand open for good."""

        assert _gaps(joined(schiedsrichter=None, **fields), today=TODAY) == lacks

    def test_a_knockout_spiel_stored_level_lacks_its_ergebnis(self):
        """It sends nobody on and closes no season, so taken for a finished result it holds both up unseen."""

        level = joined(saison_phase="finale", date="2026-03-14", ergebnis="1:1", team1=_side(HOME, 1), team2=_side(AWAY, 1))

        assert _gaps(level, today=TODAY) == ["ergebnis_missing"]

    def test_a_knockout_side_awaiting_its_quelle_is_no_missing_team(self):
        """Its club arrives with the bracket's resolution: listed, it asks the administrator to pick a club the draw will place."""

        sourced = joined(saison_phase="halbfinale", team2=None, team2_quelle={"type": "gruppe", "gruppe": "A", "platz": 1})
        open_side = joined(saison_phase="halbfinale", team2=None)

        assert (_gaps(sourced, today=TODAY), _gaps(open_side, today=TODAY)) == ([], ["team_missing"])


class TestAnUndrawnSaison:
    """A season with no fixture yet: what its draw still waits on, which nothing else in the administration lists."""

    RULES: ClassVar[Any] = {"number_of_gruppen": 3, "teams_per_gruppe": 4}

    def test_its_spielplan_is_missing(self):
        full = [{"_id": gruppe, "teams": 4} for gruppe in "ABC"]

        assert [row.kind for row in _undrawn(rules=self.RULES, gruppen=full)] == ["spielplan_missing"]

    def test_each_gruppe_short_of_its_teams_is_named(self):
        """Group B holds three of its four clubs and group C none, so the draw waits on both."""

        held = [{"_id": "A", "teams": 4}, {"_id": "B", "teams": 3}]

        assert [row.model_dump() for row in _undrawn(rules=self.RULES, gruppen=held)] == [
            {"kind": "gruppe_short", "gruppe": "B"},
            {"kind": "gruppe_short", "gruppe": "C"},
            {"kind": "spielplan_missing"},
        ]


# A kick-off tomorrow at noon, whose line-ups are due from `NOW` itself on.
DUE_NOW: dict[str, Any] = {"date": "2026-03-16", "time": "12:00:00"}
PLAYED = {"ergebnis": "2:1", "team1": _side(HOME, 2), "team2": _side(AWAY, 1)}


@pytest.mark.parametrize(
    ("fields", "entered", "lacks"),
    [
        pytest.param({"time": "12:01:00"}, (), False, id="before the due mark"),
        pytest.param({"date": "2026-03-14"}, (), True, id="played with no result yet"),
        pytest.param({}, (HOME,), True, id="one of both in"),
        pytest.param({}, (HOME, AWAY), False, id="both in"),
        pytest.param(PLAYED, (), False, id="with its result"),
    ],
)
def test_a_spiel_lacks_its_aufstellungen_from_their_due_mark_until_both_are_in_or_its_ergebnis_is(
    fields: dict[str, Any], entered: tuple[ObjectId, ...], lacks: bool
):
    """A line-up missing is told to nobody else at the league: a row left out leaves the match played without one."""

    stored = spiel(1, **{**DUE_NOW, **fields})
    aufstellungen = [documents.aufstellung_document(stored, team_id, starters=[ObjectId()]) for team_id in entered]

    assert _lacks_aufstellung(documents.joined_spiel_document(stored), aufstellungen=aufstellungen, now=NOW) is lacks


# Where a fault stands, which the line never words.
AT = {"spiel_id": ObjectId(OID.format(0x600)), "spiel_nr": 1}


@pytest.mark.parametrize(
    ("fault", "line"),
    [
        pytest.param(
            FLBracketFaultGruppe(reason="tie_unresolved", gruppe="A", platz=2, **AT),
            {"reason": "tie_unresolved", "gruppe": "A", "platz": 2},
            id="a tie",
        ),
        pytest.param(FLBracketFaultWiring(reason="wiring", **AT), {"reason": "wiring"}, id="wiring the save refuses"),
        pytest.param(FLBracketFaultSpiel(reason="same_team", **AT), {"reason": "wiring"}, id="one club on both sides"),
        pytest.param(
            FLBracketFaultOccupant(
                reason="departed_occupant",
                side="team1",
                team_id=HOME,
                team_name="Lessing",
                austritt_type="rueckzug",
                exited_since="2026-03-01",
                spiel_date=TODAY,
                **AT,
            ),
            {"reason": "departed_occupant", "team_name": "Lessing", "austritt_type": "rueckzug", "exited_since": "2026-03-01"},
            id="a departed club",
        ),
        pytest.param(
            FLBracketFaultClash(
                reason="double_booked",
                saison_id=SAISON,
                booking="schiedsrichter",
                name="Anna Körner",
                other_spiel_id=ObjectId(OID.format(0x601)),
                other_saison_id=SAISON,
                other_spiel_nr=2,
                other_date=TODAY,
                other_time="15:00:00",
                **AT,
            ),
            {"reason": "double_booked", "booking": "schiedsrichter"},
            id="a double booking",
        ),
    ],
)
def test_a_fault_is_served_as_its_line_words_it(fault: FLBracketFault, line: dict[str, Any]):
    """A reason the line words on its own keeps its values; every wiring shape folds into the one line no screen repairs."""

    assert fault_line(fault).model_dump(mode="json") == line
