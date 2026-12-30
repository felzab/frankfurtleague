import copy
from collections.abc import AsyncGenerator, Mapping, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import OperationFailure

from app.api.outbox.schemas import FLAustrittDepartedData, FLBewerbungZusageData
from app.core import clock
from app.core.codes import Code
from app.core.collections import Collection
from app.core.crud import ANCHOR_FIELD, VERSION_FIELD
from app.core.exceptions import DocumentNotFoundError
from tests.database import a_clean_database
from tests.documents import (
    aufstellung_document,
    bewerbung_document,
    confirmed_kenntnisnahme,
    kontaktperson_document,
    new_schule_document,
    saison_document,
    saison_spieler_document,
    saison_team_document,
    spiel_document,
    spieler_document,
    team_document,
)
from tests.isolation import COMMITTED, InterleavedCollection, SaisonsRunningARivalAfterTheSessionRead, outcome_of, refused_code
from tests.outbox import drained
from tests.team_writes import replace_the_team
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_replacement_test")

SAISON_ID = "2026"
PRIOR_SAISON_ID = "2025"

WITHDRAWN = ObjectId("6890a1b2c3d4e5f607260001")
INCOMING = ObjectId("6890a1b2c3d4e5f607260002")
RIVAL = ObjectId("6890a1b2c3d4e5f607260003")
ENTERED = ObjectId("6890a1b2c3d4e5f607260004")
RETIRED = ObjectId("6890a1b2c3d4e5f607260005")
ABSENT = ObjectId("6890a1b2c3d4e5f607260009")

# The club's current identity, which is what a replacement seeds the row and the fixtures from.
TEAM_NAMES = {
    WITHDRAWN: ("Withdrawn", "WDX"),
    INCOMING: ("Incoming", "INX"),
    RIVAL: ("Rival", "RIX"),
    ENTERED: ("Entered", "ENX"),
    RETIRED: ("Retired", "REX"),
}

# The season's own copy, deliberately not the club's current one: a reseed taken off the junction
# row rather than off `teams` would leave these spellings in place and pass every other assertion.
PLAYED_AS = {
    WITHDRAWN: ("Withdrawn-Alt", "WXX"),
    RIVAL: ("Rival-Alt", "RXX"),
    ENTERED: ("Entered-Alt", "EXX"),
}

SPIELTAG_OID = ObjectId("6890a1b2c3d4e5f6072600f1")

INCOMING_SIDE = {"team_id": INCOMING, "tore": None}

# The day the replacement runs, and a departure from the same squad that predates it.
REPLACED_ON = "2026-04-15"
# After the replacement day, and the season's start unless a case says so, so the season it runs on has not started.
FIRST_GRUPPE_SPIEL_DAY = "2026-05-01"
LEFT_EARLIER_ON = "2026-03-01"

# A prefix of their own, so a squad row's id cannot be mistaken for a club's in a failure message.
KADER_ROW_ID = "6890a1b2c3d4e5f60726a{:03d}"
KADER_PERSON_ID = "6890a1b2c3d4e5f60726b{:03d}"


# What the outgoing school filled in. Seeded on every row so the clearing below has something to
# clear: a test over a row that carried no contacts would pass against an endpoint that clears none.
OUTGOING_KONTAKTPERSON = {
    "first_name": "Anke",
    "last_name": "Koerner",
    "email": "a.koerner@outgoing.example.net",
    "phone": "+49 171 3920000",
    "birth_date": "1984-05-09",
    "einwilligung": confirmed_kenntnisnahme(),
}

OUTGOING_KONTAKTE = {
    "trainer": dict(OUTGOING_KONTAKTPERSON),
    "ansprechperson": dict(OUTGOING_KONTAKTPERSON),
    "stellvertretung": dict(OUTGOING_KONTAKTPERSON),
    "trainer_is_also": "ansprechperson",
}

OUTGOING_TRIKOT_FARBE = "bordeaux"


def junction(team_id: ObjectId, gruppe: str) -> dict[str, Any]:
    name, shorthand = PLAYED_AS[team_id]

    return saison_team_document(
        SAISON_ID,
        team_id,
        name,
        shorthand,
        gruppe=gruppe,
        trikot_farbe=OUTGOING_TRIKOT_FARBE,
        kontakte=copy.deepcopy(OUTGOING_KONTAKTE),
    )


def kader_row(
    index: int,
    *,
    team_id: ObjectId,
    inactive_since: str | None,
    saison_id: str = SAISON_ID,
    person: int | None = None,
) -> dict[str, Any]:
    """One `saison_spieler` row keyed back by its `nummer`, a live one carrying the explicit `None` the retirement matches on."""

    return saison_spieler_document(
        ObjectId(KADER_PERSON_ID.format(index if person is None else person)),
        saison_id,
        team_id,
        _id=ObjectId(KADER_ROW_ID.format(index)),
        nummer=str(index),
        inactive_since=inactive_since,
    )


# The outgoing club's live squad, a row that left it earlier, another club's squad in the same
# season, and row 1's own player one season back -- the four sets the retirement has to tell apart.
KADER_ROWS = [
    kader_row(1, team_id=WITHDRAWN, inactive_since=None),
    kader_row(2, team_id=WITHDRAWN, inactive_since=None),
    kader_row(3, team_id=WITHDRAWN, inactive_since=LEFT_EARLIER_ON),
    kader_row(4, team_id=RIVAL, inactive_since=None),
    kader_row(5, team_id=WITHDRAWN, inactive_since=None, saison_id=PRIOR_SAISON_ID, person=1),
]


def team(team_id: ObjectId, inactive_since: str | None = None) -> dict[str, Any]:
    name, shorthand = TEAM_NAMES[team_id]

    return team_document(
        team_id,
        name,
        shorthand,
        full_name=f"{name}-Schule Frankfurt",
        website_url=f"https://{shorthand.lower()}.example.net",
        inactive_since=inactive_since,
    )


def side(team_id: ObjectId, tore: int | None = None) -> dict[str, Any]:
    """A side as `spiele` stores it: the club and its goals, the name joined at read off the season's row."""

    return {"team_id": team_id, "tore": tore}


def gruppen_spiel(
    spiel_nr: int,
    home: ObjectId,
    away: ObjectId,
    *,
    ergebnis: str | None = None,
    tore: tuple[int | None, int | None] = (None, None),
    saison_id: str = SAISON_ID,
) -> dict[str, Any]:
    """`date`, `time` and `spieltag_id` are the schedule a replacement leaves standing, so every fixture carries all three."""

    return spiel_document(
        spiel_id=ObjectId(),
        saison_id=saison_id,
        spiel_nr=spiel_nr,
        spieltag_id=SPIELTAG_OID,
        date=FIRST_GRUPPE_SPIEL_DAY,
        time="18:00:00",
        team1=side(home, tore[0]),
        team2=side(away, tore[1]),
        ergebnis=ergebnis,
    )


def knockout_spiel(spiel_nr: int, home: ObjectId) -> dict[str, Any]:
    """A bracket slot with its second side still unfilled -- a shape the replacement has to survive."""

    return spiel_document(
        spiel_id=ObjectId(),
        saison_id=SAISON_ID,
        spiel_nr=spiel_nr,
        spieltag_id=SPIELTAG_OID,
        saison_phase="viertelfinale",
        date="2026-05-20",
        time="18:00:00",
        team1=side(home),
    )


# Three fixtures field the outgoing club and two do not: a group fixture on each slot, a bracket
# slot, one fixture between two other clubs, and one from the season before.
SAISON_SPIELE = [
    gruppen_spiel(1, WITHDRAWN, RIVAL),
    gruppen_spiel(2, RIVAL, WITHDRAWN),
    gruppen_spiel(3, RIVAL, ENTERED),
    knockout_spiel(4, WITHDRAWN),
    gruppen_spiel(5, WITHDRAWN, RIVAL, ergebnis="3:1", tore=(3, 1), saison_id=PRIOR_SAISON_ID),
]


@asynccontextmanager
async def on_a_seeded_saison(
    url: str,
    *,
    spiele: Sequence[dict[str, Any]] | None = None,
    saison_status: str = "active",
    start_date: str = FIRST_GRUPPE_SPIEL_DAY,
) -> AsyncGenerator[AsyncDatabase]:
    """Activated and not yet started by default: a club leaving before the start is the one a replacement takes."""

    async with a_clean_database(url, DATABASE_NAME) as (_, database):
        # No case here turns on a season's rules; each season spans its own calendar year.
        await database[Collection.SAISONS].insert_many(
            [saison_document(SAISON_ID, saison_status, start_date=start_date), saison_document(PRIOR_SAISON_ID, "past")]
        )
        await database[Collection.SAISON_TEAMS].insert_many([junction(WITHDRAWN, "A"), junction(RIVAL, "A"), junction(ENTERED, "B")])
        await database[Collection.TEAMS].insert_many(
            [team(WITHDRAWN), team(INCOMING), team(RIVAL), team(ENTERED), team(RETIRED, inactive_since="2026-02-01")]
        )
        await database[Collection.SAISON_SPIELER].insert_many(list(KADER_ROWS))
        await database[Collection.SPIELE].insert_many(list(SAISON_SPIELE if spiele is None else spiele))

        yield database


async def call_replace(database: AsyncDatabase, incoming_team_id: ObjectId = INCOMING, **replaced: Any) -> None:
    await replace_the_team(database, team_id=WITHDRAWN, saison_id=SAISON_ID, incoming_team_id=incoming_team_id, today=REPLACED_ON, **replaced)


async def the_write_fails() -> None:
    raise OperationFailure("the write could not be applied")


async def row_of(database: AsyncDatabase, team_id: ObjectId) -> dict[str, Any] | None:
    return await database[Collection.SAISON_TEAMS].find_one({"saison_id": SAISON_ID, "team_id": team_id})


async def spiele_now(database: AsyncDatabase) -> dict[int, dict[str, Any]]:
    rows = await database[Collection.SPIELE].find({}).to_list(length=None)

    return {row["spiel_nr"]: row for row in rows}


async def kader_now(database: AsyncDatabase) -> dict[int, dict[str, Any]]:
    """Every squad row of every season, keyed by the `nummer` its seed carries."""

    rows = await database[Collection.SAISON_SPIELER].find({}).to_list(length=None)

    return {int(row["nummer"]): row for row in rows}


async def _refused(database: AsyncDatabase, incoming: ObjectId = INCOMING) -> Any:
    """The code, plus the two surfaces a refusal has to have left alone."""

    return (
        await refused_code(call_replace(database, incoming_team_id=incoming)),
        await row_of(database, WITHDRAWN),
        await spiele_now(database),
    )


def uncounted(document: Mapping[str, Any]) -> dict[str, Any]:
    """A document without its write count and its anchor count, which a write raises and no reader shows."""

    return {key: value for key, value in document.items() if key not in (VERSION_FIELD, ANCHOR_FIELD)}


@dataclass(frozen=True)
class League:
    """What a replacement can reach, as a later request would read it."""

    #: This season's rows, by club.
    rows: dict[ObjectId, dict[str, Any]]
    #: Every season's fixtures, by number.
    spiele: dict[int, dict[str, Any]]
    #: Every season's squad rows, by `nummer`: the club and the day it left.
    kader: dict[int, tuple[ObjectId, str | None]]
    #: Every line-up's season and club.
    aufstellungen: list[tuple[str, ObjectId]]


async def league_now(database: AsyncDatabase) -> League:
    rows = await database[Collection.SAISON_TEAMS].find({"saison_id": SAISON_ID}).to_list(length=None)

    return League(
        rows={row["team_id"]: uncounted(row) for row in rows},
        spiele={nr: uncounted(spiel) for nr, spiel in (await spiele_now(database)).items()},
        kader={nr: (row["team_id"], row["inactive_since"]) for nr, row in (await kader_now(database)).items()},
        aufstellungen=[(row["saison_id"], row["team_id"]) async for row in database[Collection.AUFSTELLUNGEN].find().sort("_id")],
    )


def handed_over(spiel: dict[str, Any], *slots: str) -> dict[str, Any]:
    return {**spiel, **{slot: INCOMING_SIDE for slot in slots}}


class TestAReplacementHandsTheWholePlaceOver:
    """The row, its fixtures, the squad and the line-ups as one after-image, since each half of a half-done one passes."""

    async def test_everything_the_outgoing_team_held_moves_or_retires_and_nothing_else_changes(self, mongo_replica_set_url: str):
        async with on_a_seeded_saison(mongo_replica_set_url) as database:
            await database[Collection.AUFSTELLUNGEN].insert_many(
                [
                    aufstellung_document({"_id": ObjectId(), "saison_id": saison_id}, team_id, starters=[ObjectId()])
                    for saison_id, team_id in ((SAISON_ID, WITHDRAWN), (SAISON_ID, RIVAL), (PRIOR_SAISON_ID, WITHDRAWN))
                ]
            )
            before = await league_now(database)
            await call_replace(database)

            after = await league_now(database)
            acts = [(act["saison_id"], act["label"]) async for act in database[Collection.ACTION_LOG].find({"action": "team.replaced"})]

        # Both clubs, so the Protokoll's search finds the act by the school that left.
        assert acts == [(SAISON_ID, "Withdrawn-Alt · Incoming")]

        # The seed read first: a cleared colour or block proves nothing about a row that went in holding none.
        outgoing = before.rows[WITHDRAWN]
        assert (outgoing["trikot_farbe"], outgoing["kontakte"]) == (OUTGOING_TRIKOT_FARBE, OUTGOING_KONTAKTE)

        assert after.rows == {
            # In place, its `_id` and group kept: a delete-and-insert frees the place and lets the group refill.
            INCOMING: {
                **outgoing,
                "team_id": INCOMING,
                "name": "Incoming",
                "shorthand": "INX",
                "trikot_farbe": None,
                "kontakte": None,
                "confirmations": None,
            },
            RIVAL: before.rows[RIVAL],
            ENTERED: before.rows[ENTERED],
        }, (
            "the season's rows: the outgoing row is handed over in place under the incoming club's own name, its colour and "
            "its three people cleared, and every other row stands"
        )
        assert after.spiele == {
            **before.spiele,
            1: handed_over(before.spiele[1], "team1"),
            2: handed_over(before.spiele[2], "team2"),
            4: handed_over(before.spiele[4], "team1"),
        }, (
            "the fixtures: each side the outgoing club held is handed over, on both slots and in the bracket, with its "
            "opponent and schedule kept; a fixture of two other clubs and the season before's stand"
        )
        assert after.kader == {
            1: (WITHDRAWN, REPLACED_ON),
            2: (WITHDRAWN, REPLACED_ON),
            3: (WITHDRAWN, LEFT_EARLIER_ON),
            4: (RIVAL, None),
            5: (WITHDRAWN, None),
        }, (
            "the squads: the outgoing club's live rows retire on the day and stay its own, an earlier departure keeps its date, "
            "and another club's squad and another season's row stand"
        )
        assert after.aufstellungen == [(SAISON_ID, RIVAL), (PRIOR_SAISON_ID, WITHDRAWN)], (
            "the line-ups: the outgoing club's of this season go, and another club's and another season's stand"
        )


class TestTheOutgoingTeamHearsOfItsReplacement:
    """Owed in the replacement's own write, which clears the seats and retires the squad that nothing else would tell."""

    async def test_its_confirmed_seats_and_its_live_pupils_are_told_and_no_other_teams_pupil(self, mongo_replica_set_url: str):
        async with on_a_seeded_saison(mongo_replica_set_url) as database:
            # A person behind each squad row of this season: the outgoing club's two live, its earlier leaver and the rival's.
            await database[Collection.SPIELER].insert_many(
                [spieler_document(ObjectId(KADER_PERSON_ID.format(index)), f"Person {index}", None) for index in (1, 2, 3, 4)]
            )
            await call_replace(database)

            # Handed out on the replacement's day, so a mail checked against the seats the write cleared would be dropped here.
            told = [
                mail
                for mail in await drained(database, now=clock.german_instant(REPLACED_ON, "12:00:00"))
                if isinstance(mail.data, FLAustrittDepartedData)
            ]

        assert sorted(mail.to for mail in told) == sorted(
            [OUTGOING_KONTAKTPERSON["email"], *(f"{KADER_PERSON_ID.format(index)}@schule.example" for index in (1, 2))]
        )
        expected = FLAustrittDepartedData(kind="austritt_departed", team=PLAYED_AS[WITHDRAWN][0], saison_id=SAISON_ID, austritt=None)
        assert [mail.data for mail in told] == [expected] * len(told)

    async def test_a_club_whose_exit_told_them_is_not_told_twice_and_its_place_is_open_again(self, mongo_replica_set_url: str):
        """An exit left on the row would show the arriving club as gone, its matches with it."""

        async with on_a_seeded_saison(mongo_replica_set_url) as database:
            austritt = {"type": "rueckzug", "reason": "Zu wenige Spieler", "date": "2026-02-01"}
            await database[Collection.SAISON_TEAMS].update_one({"team_id": WITHDRAWN}, {"$set": {"austritt": austritt}})
            await call_replace(database)
            told = [
                mail
                for mail in await drained(
                    database,
                )
                if isinstance(mail.data, FLAustrittDepartedData)
            ]
            arrived = await row_of(database, INCOMING)

        assert told == []
        assert arrived is not None and arrived["austritt"] is None

    async def test_a_club_brought_back_and_replaced_again_is_told_again(self, mongo_replica_set_url: str):
        """Its place handed back to it by a second replacement, whose seats it then filled again, before a third hands it over once more."""

        async with on_a_seeded_saison(mongo_replica_set_url) as database:
            await call_replace(database)
            await replace_the_team(database, team_id=INCOMING, saison_id=SAISON_ID, incoming_team_id=WITHDRAWN, today=REPLACED_ON)
            await database[Collection.SAISON_TEAMS].update_one(
                {"saison_id": SAISON_ID, "team_id": WITHDRAWN}, {"$set": {"kontakte": copy.deepcopy(OUTGOING_KONTAKTE)}}
            )
            await call_replace(database)

            told = [
                mail.to
                for mail in await drained(database, now=clock.german_instant(REPLACED_ON, "12:00:00"))
                if isinstance(mail.data, FLAustrittDepartedData)
            ]

        assert told == [OUTGOING_KONTAKTPERSON["email"]] * 2


NEW_SCHOOL_BEWERBUNG = ObjectId("6890a1b2c3d4e5f607260010")
NEW_SCHOOL_NAME, NEW_SCHOOL_SHORTHAND = "Newcomer", "NWX"
# Every seat confirmed by its own person, each at an address of its own, so each is owed a „Zusage“ of its own.
COMPLETE_SEATS = {
    seat: kontaktperson_document(name, confirmed_at="2026-01-16", einwilligung={"date": "2026-01-15"})
    for seat, name in (("trainer", "Wren"), ("ansprechperson", "Odile"), ("stellvertretung", "Pim"))
}
COMPLETE_KONTAKTE = {**COMPLETE_SEATS, "trainer_is_also": None}


async def seed_the_new_school(database: AsyncDatabase) -> None:
    """A complete application of a new school, wishing for a colour no case picks."""

    await database[Collection.BEWERBUNGEN].insert_one(
        bewerbung_document(
            NEW_SCHOOL_BEWERBUNG,
            SAISON_ID,
            "submitted",
            kontakte=copy.deepcopy(COMPLETE_KONTAKTE),
            submitted_at="2026-02-01",
            schule=new_schule_document(NEW_SCHOOL_NAME),
            trikot={"existing_set": "none", "wunschfarbe": "blau"},
        )
    )


class TestAnApplicationTakesThePlace:
    """A replacement seating the application's people while the application stays open lapses it with a deletion mail."""

    # The colour the administrator picked, never the wish, which the dialog only proposes.
    @pytest.mark.parametrize(
        "trikot_farbe",
        [pytest.param("rot", id="a colour picked over the wish"), pytest.param(None, id="no colour picked")],
    )
    async def test_the_new_school_is_founded_seated_and_its_application_closed_with_its_zusage_owed(
        self, mongo_replica_set_url: str, trikot_farbe: str | None
    ):
        async with on_a_seeded_saison(mongo_replica_set_url) as database:
            await seed_the_new_school(database)
            await replace_the_team(
                database,
                team_id=WITHDRAWN,
                saison_id=SAISON_ID,
                bewerbung={"id": NEW_SCHOOL_BEWERBUNG, "version": 0, "shorthand": NEW_SCHOOL_SHORTHAND, "trikot_farbe": trikot_farbe},
                today=REPLACED_ON,
            )
            founded = await database[Collection.TEAMS].find_one({"shorthand": NEW_SCHOOL_SHORTHAND})
            stored = await database[Collection.BEWERBUNGEN].find_one({"_id": NEW_SCHOOL_BEWERBUNG})
            assert founded is not None and stored is not None
            row = await row_of(database, founded["_id"])
            zusagen = [
                mail.to
                for mail in await drained(database, now=clock.german_instant(REPLACED_ON, "12:00:00"))
                if isinstance(mail.data, FLBewerbungZusageData)
            ]

        assert row is not None, "the place was not handed to the new school's club"
        assert (row["name"], row["gruppe"], row["trikot_farbe"], row["kontakte"]) == (NEW_SCHOOL_NAME, "A", trikot_farbe, COMPLETE_KONTAKTE)
        assert (stored["status"], stored["team_id"]) == ("accepted", founded["_id"]), "the application stayed open beside its seated people"
        assert sorted(zusagen) == sorted(person["email"] for person in COMPLETE_SEATS.values())

    async def test_a_colour_another_row_holds_is_refused_and_nothing_written(self, mongo_replica_set_url: str):
        """Every other row of the season holds the outgoing club's colour too, so it stays taken though the outgoing row gives it up."""

        async with on_a_seeded_saison(mongo_replica_set_url) as database:
            await seed_the_new_school(database)
            code = await refused_code(
                replace_the_team(
                    database,
                    team_id=WITHDRAWN,
                    saison_id=SAISON_ID,
                    bewerbung={
                        "id": NEW_SCHOOL_BEWERBUNG,
                        "version": 0,
                        "shorthand": NEW_SCHOOL_SHORTHAND,
                        "trikot_farbe": OUTGOING_TRIKOT_FARBE,
                    },
                    today=REPLACED_ON,
                )
            )
            row = await row_of(database, WITHDRAWN)
            founded = await database[Collection.TEAMS].find_one({"shorthand": NEW_SCHOOL_SHORTHAND})

        assert code == Code.TRIKOT_FARBE_TAKEN
        assert row is not None, "the place was handed over under a colour another row holds"
        assert founded is None, "the new school's club was founded before the refusal"


class TestAnAbortTakesTheRetirementBack:
    async def test_the_kader_stays_live_when_a_later_write_fails(self, mongo_replica_set_url: str):
        """Kills dropping `session=`, which retires a squad for a replacement whose line-ups' removal then fails."""

        async with on_a_seeded_saison(mongo_replica_set_url) as database:
            with pytest.raises(OperationFailure):
                await call_replace(
                    database,
                    aufstellungen=InterleavedCollection(database[Collection.AUFSTELLUNGEN], the_write_fails, before="delete_many"),
                )
            kader = await kader_now(database)

        assert [kader[index]["inactive_since"] for index in (1, 2)] == [None, None]


class TestAStartedSaisonIsNotReplaced:
    async def test_a_saison_starting_on_the_replacement_day_refuses_it(self, mongo_replica_set_url: str):
        """From the season's `start_date` a club leaves by its Austritt and is not replaced, with the whole write rolled back."""

        async with on_a_seeded_saison(
            mongo_replica_set_url, spiele=[gruppen_spiel(1, WITHDRAWN, RIVAL), gruppen_spiel(2, RIVAL, WITHDRAWN)], start_date=REPLACED_ON
        ) as database:
            code, row, spiele = await _refused(database)

        assert code == Code.REPLACE_SAISON_STARTED
        assert row is not None, "the junction row was handed over anyway"
        assert spiele[2]["team2"] == side(WITHDRAWN), "the fan-out ran before the refusal, or outside the transaction"


class TestAStartMovedUnderTheReplacementIsJudgedAgain:
    """The season has not started when the replacement judges, and has when it writes: `PATCH /saisons` moved its start."""

    async def test_the_replacement_is_refused_on_the_start_moved_under_it(self, mongo_replica_set_url: str):
        """Drop the season's anchor from `replace_saison_team` and this fails: it reads the start and never writes the season."""

        async with on_a_seeded_saison(
            mongo_replica_set_url, spiele=[gruppen_spiel(1, WITHDRAWN, RIVAL), gruppen_spiel(2, RIVAL, WITHDRAWN)]
        ) as database:

            async def move_the_start_to_the_replacement_day() -> None:
                # The season patch's own write, the one document both share.
                await database[Collection.SAISONS].update_one({"_id": SAISON_ID}, {"$set": {"start_date": REPLACED_ON}})

            saisons = SaisonsRunningARivalAfterTheSessionRead(database[Collection.SAISONS], move_the_start_to_the_replacement_day)
            outcome = await outcome_of(call_replace(database, saisons=saisons))

            row = await row_of(database, WITHDRAWN)

        assert outcome != COMMITTED, "the replacement committed on a start it judged before the patch moved it"
        assert outcome == Code.REPLACE_SAISON_STARTED
        assert row is not None, "the junction row was handed over anyway"


class TestTheSaisonGateOnTheRoute:
    async def test_a_finished_saison_refuses_it_and_writes_nothing(self, mongo_replica_set_url: str):
        """`saison_past` through the route: a past season's fixtures are the record of who played."""

        async with on_a_seeded_saison(mongo_replica_set_url, saison_status="past") as database:
            code, row, spiele = await _refused(database)

        assert code == Code.SAISON_PAST
        assert row is not None
        assert spiele[1]["team1"] == side(WITHDRAWN)


class TestWhoMayArrive:
    async def test_a_team_the_saison_already_holds_is_refused(self, mongo_replica_set_url: str):
        """`saison_teams` holds one row a club, and the row handed over would be its second."""

        async with on_a_seeded_saison(mongo_replica_set_url) as database:
            code, row, spiele = await _refused(database, incoming=RIVAL)

        assert code == Code.REPLACE_INCOMING_ALREADY_ENTERED
        assert row is not None
        assert spiele[1]["team1"] == side(WITHDRAWN)

    @pytest.mark.parametrize(
        "names_it",
        [
            pytest.param({"team_id": INCOMING}, id="by the club"),
            pytest.param({"schule": new_schule_document(TEAM_NAMES[INCOMING][0].upper())}, id="by its name, capitals aside"),
        ],
    )
    async def test_a_team_an_open_bewerbung_names_is_refused(self, mongo_replica_set_url: str, names_it: dict[str, Any]):
        """Its application is the way in: entered on its own, its people confirm twice and the application lapses with a deletion mail."""

        async with on_a_seeded_saison(mongo_replica_set_url) as database:
            await database[Collection.BEWERBUNGEN].insert_one(
                bewerbung_document(
                    ObjectId(), SAISON_ID, "submitted", kontakte=copy.deepcopy(COMPLETE_KONTAKTE), submitted_at="2026-02-01", **names_it
                )
            )
            code, row, spiele = await _refused(database)

        assert code == Code.TEAM_ENTRY_BEWERBUNG_OPEN
        assert row is not None
        assert spiele[1]["team1"] == side(WITHDRAWN)

    async def test_a_team_that_left_the_league_is_refused(self, mongo_replica_set_url: str):
        """The entry gate's own code, because a replacement is one more way of bringing a club into a season."""

        async with on_a_seeded_saison(mongo_replica_set_url) as database:
            code, _, _ = await _refused(database, incoming=RETIRED)

        assert code == Code.TEAM_RETIRED

    async def test_an_id_naming_no_team_is_a_404(self, mongo_replica_set_url: str):
        """Kills pointing the row at a club that is not there: the season would field a club no `teams` document holds."""

        async with on_a_seeded_saison(mongo_replica_set_url) as database:
            with pytest.raises(DocumentNotFoundError):
                await call_replace(database, incoming_team_id=ABSENT)
            row = await row_of(database, WITHDRAWN)

        assert row is not None, "the row was rewritten before the incoming club was resolved"
