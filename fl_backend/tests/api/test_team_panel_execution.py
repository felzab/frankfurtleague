"""A team's Übersicht and fixtures as the wire serves them to its seat holders, so a key a nested block would smuggle in shows."""

import json
from collections.abc import Iterator, Mapping
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.collections import Collection
from tests import documents
from tests.app_client import app_client, app_under_test
from tests.config import ADMIN_KEY
from tests.database import a_clean_database
from tests.session_headers import StampedHeaders
from tests.worker import worker_database

# Module level: each read opens a snapshot session against a real mongod.
pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_team_panel_test")

SAISON_ID = "2026"
PAST_SAISON_ID = "2025"
NEXT_SAISON_ID = "2027"
TODAY = "2026-04-01"
NOW = datetime(2026, 4, 1, 12, 30, tzinfo=ZoneInfo("Europe/Berlin"))

TEAM = ObjectId("6890a1b2c3d4e5f607990001")
OTHER = ObjectId("6890a1b2c3d4e5f607990002")
# Two clubs out of this season from a day before their fixture with the team, one fielded at home and one away.
LEFT_HOME_TEAM = ObjectId("6890a1b2c3d4e5f607990003")
LEFT_AWAY_TEAM = ObjectId("6890a1b2c3d4e5f607990004")
SPIELTAG = ObjectId("6890a1b2c3d4e5f6079900a1")
SPIELORT = ObjectId("6890a1b2c3d4e5f6079900b1")

# This season: Theo the confirmed Trainer, Anna an unanswered Ansprechperson, the Stellvertretung empty. Past season:
# Paula. Next season: Nora, confirmed. Otto holds the other club's seat.
THEO = "theo@example.com"
OTTO = "otto@example.com"
NORA = "nora@example.com"

CONFIRMED_ON = "2026-03-21"
OTHERS_REASON = "Unsere Halle ist belegt"
OWN_REASON = "Wir sind auf Klassenfahrt"


def spiel(
    number: int, date: str | None, time: str | None = "18:00:00", *, home: ObjectId = TEAM, away: ObjectId | None = None, **fields: Any
) -> dict[str, Any]:
    away = away or (OTHER if home == TEAM else TEAM)

    return documents.spiel_document(
        spiel_id=ObjectId(f"6890a1b2c3d4e5f6079900{number:02d}"),
        saison_id=SAISON_ID,
        spiel_nr=number,
        spieltag_id=SPIELTAG,
        team1={"team_id": home, "tore": None},
        team2={"team_id": away, "tore": None},
        date=date,
        time=time,
        spielort={"spielort_id": SPIELORT, "mietpreis": 40},
        **fields,
    )


# Each fixture is the case its name gives, the rows below setting its team row's answer.
EXPIRED = spiel(5, TODAY, "13:00:00")  # Past its deadline unanswered, kicking off within the hour, so its line-up is locked.
VORSCHLAG = spiel(1, "2026-04-15")  # Open while the other club's decline proposes another date.
DECLINED = spiel(2, "2026-04-22", home=OTHER)  # Declined by the team.
AGREED = spiel(3, "2026-04-29")  # Agreed, its line-up stored.
OVERDUE = spiel(4, "2026-04-02", "12:00:00")  # A decline the league discarded, kicking off tomorrow at noon, its line-up overdue.
UNDATED = spiel(6, None, None)
MOVED = spiel(7, "2026-05-06")  # A row about the slot a move left.
VALID = spiel(8, "2026-05-13")  # Unanswered yet, holding a stored line-up, so it asks for none.
LEFT_HOME = spiel(9, "2026-05-20", home=LEFT_HOME_TEAM)  # The opponent's exit by its day ends the question and the line-up owed.
LEFT_AWAY = spiel(10, "2026-05-24", away=LEFT_AWAY_TEAM)  # The same, the departed club fielded away.
CALLED_OFF = spiel(11, "2026-05-27", sonderereignis="ausgefallen")  # Its row not yet closed by the hourly pass, asking nothing.
NOT_ASKED = spiel(12, "2026-06-03")  # No club asked about its date yet, its line-up still in time.
NOT_ASKED_OVERDUE = spiel(13, "2026-04-02", "11:00:00")  # The same, its line-up overdue.
NOT_ASKED_REMINDED = spiel(14, "2026-04-03", "11:00:00")  # The same, its line-up inside the reminder's window.
SPIELE = [
    VORSCHLAG,
    DECLINED,
    AGREED,
    OVERDUE,
    EXPIRED,
    UNDATED,
    MOVED,
    VALID,
    LEFT_HOME,
    LEFT_AWAY,
    CALLED_OFF,
    NOT_ASKED,
    NOT_ASKED_OVERDUE,
    NOT_ASKED_REMINDED,
]
AUSTRITT = {"type": "rueckzug", "reason": "Schule zieht zurück", "date": "2026-05-01"}


def row(spiel_raw: Mapping[str, Any], team_id: ObjectId, **fields: Any) -> dict[str, Any]:
    return documents.spielbestaetigung_document(
        spiel_raw, party={"kind": "team", "team_id": team_id}, **{"deadline": "2026-04-08", "asked_at": "2026-03-25", **fields}
    )


def declined(seat: str, reason: str, date: str) -> dict[str, Any]:
    return documents.kontakt_answer_document(seat, reason=reason, vorschlag={"date": date, "time": "17:00:00"})


ROWS = [
    row(EXPIRED, TEAM, deadline="2026-03-31"),
    row(VORSCHLAG, TEAM),
    row(VORSCHLAG, OTHER, answer=declined("trainer", OTHERS_REASON, "2026-04-16")),
    row(DECLINED, TEAM, answer=declined("ansprechperson", OWN_REASON, "2026-04-23")),
    row(AGREED, TEAM, answer={"kind": "agreed", "at": TODAY, "by": {"kind": "kontakt", "seat": "trainer"}, "vorschlag": None, "reason": None}),
    row(OVERDUE, TEAM, answer=declined("trainer", OWN_REASON, "2026-04-03"), closed={"reason": "discarded"}),
    {**row(MOVED, TEAM), "ansetzung": {**row(MOVED, TEAM)["ansetzung"], "time": "16:00:00"}},
    row(VALID, TEAM),
    row(LEFT_HOME, TEAM),
    row(LEFT_AWAY, TEAM),
    row(CALLED_OFF, TEAM),
]


REGISTRIERUNG_END = "2025-12-15"

# The one address the Übersicht serves: a referee the team's own seat entered, who has not answered yet.
CLUB_ENTRY = "kai.pfeife@example.com"
RITA = ObjectId("6890a1b2c3d4e5f6079900d1")
KAI = ObjectId("6890a1b2c3d4e5f6079900d2")


def schiedsrichter(oid: ObjectId, email: str, name: str | None, **fields: Any) -> dict[str, Any]:
    """A referee, confirmed where named."""

    if name is None:
        return documents.schiedsrichter_document(oid, email=email, name=None, default_payment=None, einwilligung=None, **fields)

    return documents.confirmed_schiedsrichter_document(oid, email, name, confirmed_at="2026-03-22", **fields)


SCHIEDSRICHTER = [
    # Tied to the team by the league and confirmed: listed by name, with a licence seen through the season.
    schiedsrichter(RITA, "rita@example.com", "Rita Richter", team_id=TEAM, schein_expires_on="2026-06-30"),
    # Entered by the team's own seat, unanswered: listed by the address the team typed.
    schiedsrichter(
        KAI,
        CLUB_ENTRY,
        None,
        team_id=TEAM,
        entered_by_team_id=TEAM,
        confirmation={"token_hashes": [], "sent_at": "2026-03-25", "deadline": "2026-04-08"},
    ),
    # Retired: off the card.
    schiedsrichter(ObjectId(), "ina@example.com", "Ina Ruhe", team_id=TEAM, inactive_since="2026-03-01"),
    # Tied to the team by the league before answering: an address the team was never given, so off the card.
    schiedsrichter(ObjectId(), "lea.liga@example.com", None, team_id=TEAM),
    # Another club's.
    schiedsrichter(ObjectId(), "olaf@example.com", "Olaf Anders", team_id=OTHER, entered_by_team_id=OTHER),
]


def seat(first_name: str, *, confirmed: bool = True) -> dict[str, Any]:
    return documents.kontaktperson_document(first_name, confirmed_at=CONFIRMED_ON if confirmed else None)


def kontakte(**seats: Any) -> dict[str, Any]:
    return documents.kontakte_document(**seats)


async def seed(database: AsyncDatabase) -> None:
    await database[Collection.SAISONS].insert_many(
        [
            documents.saison_document(SAISON_ID, "active", registrierung={"open": True, "end": REGISTRIERUNG_END}),
            documents.saison_document(PAST_SAISON_ID, "past"),
            documents.saison_document(NEXT_SAISON_ID, "future"),
        ]
    )
    await database[Collection.TEAMS].insert_many(
        [
            documents.team_document(TEAM, "Zorbanax", "ZOX"),
            documents.team_document(OTHER, "Quillhilde", "QUX"),
            documents.team_document(LEFT_HOME_TEAM, "Brackenmoor", "BRX"),
            documents.team_document(LEFT_AWAY_TEAM, "Wraxlington", "WRX"),
        ]
    )
    await database[Collection.SAISON_TEAMS].insert_many(
        [
            documents.saison_team_document(
                SAISON_ID, TEAM, "Zorbanax", "ZOX", kontakte=kontakte(trainer=seat("Theo"), ansprechperson=seat("Anna", confirmed=False))
            ),
            documents.saison_team_document(PAST_SAISON_ID, TEAM, "Zorbanax", "ZOX", kontakte=kontakte(ansprechperson=seat("Paula"))),
            documents.saison_team_document(NEXT_SAISON_ID, TEAM, "Zorbanax", "ZOX", kontakte=kontakte(ansprechperson=seat("Nora"))),
            documents.saison_team_document(SAISON_ID, OTHER, "Quillhilde", "QUX", kontakte=kontakte(trainer=seat("Otto"))),
            # The other club's exit from another season, which judges none of this season's rows.
            documents.saison_team_document(PAST_SAISON_ID, OTHER, "Quillhilde", "QUX", austritt={**AUSTRITT, "date": "2025-06-01"}),
            documents.saison_team_document(SAISON_ID, LEFT_HOME_TEAM, "Brackenmoor", "BRX", austritt=dict(AUSTRITT)),
            documents.saison_team_document(SAISON_ID, LEFT_AWAY_TEAM, "Wraxlington", "WRX", austritt=dict(AUSTRITT)),
        ]
    )
    await database[Collection.SPIELTAGE].insert_one(documents.spieltag_document(SPIELTAG, SAISON_ID, 1, start="2026-03-01", end="2026-06-30"))
    await database[Collection.SPIELORTE].insert_one(documents.spielort_document(SPIELORT, "Halle Ost", default_mietpreis=40))
    await database[Collection.SPIELE].insert_many([dict(spiel_raw) for spiel_raw in SPIELE])
    await database[Collection.SPIELBESTAETIGUNGEN].insert_many([dict(stored) for stored in ROWS])
    await database[Collection.SCHIEDSRICHTER].insert_many([dict(stored) for stored in SCHIEDSRICHTER])
    await database[Collection.AUFSTELLUNGEN].insert_many(
        [
            *(documents.aufstellung_document(stored, TEAM, starters=[ObjectId()]) for stored in (AGREED, VALID, EXPIRED)),
        ]
    )
    await database[Collection.REGISTRIERUNGEN].insert_many(
        [
            documents.registrierung_document(
                ObjectId("6890a1b2c3d4e5f6079900c1"),
                "ole@example.com",
                saison_id=SAISON_ID,
                team_id=TEAM,
                first_name="Ole",
                last_name="Sommer",
                token="ole-link",
                submitted_at="2026-03-28",
                deadline="2026-04-11",
                position="Abwehr",
                stufe="Q2",
                confirmed=documents.registrierung_confirmed(
                    birth_date="2009-05-04", today="2026-03-29", at="2026-03-29T08:00:00+00:00", website_name=False, website_media=False
                ),
            ),
            documents.registrierung_document(
                ObjectId("6890a1b2c3d4e5f6079900c2"),
                "pia@example.com",
                saison_id=SAISON_ID,
                team_id=TEAM,
                first_name="Pia",
                last_name="Winter",
                token="pia-link",
                submitted_at="2026-03-30",
                deadline="2026-04-13",
            ),
        ]
    )


async def read(url: str, what: str, *, identifier: str = THEO, saison_id: str = SAISON_ID) -> tuple[int, Any]:
    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (_, database):
        await seed(database)
        async with app_client(url, app=app_under_test(DATABASE_NAME), now=NOW) as http:
            response = await http.get(
                f"/api/teams/{TEAM}/saisons/{saison_id}/{what}",
                headers=StampedHeaders(identifier, ADMIN_KEY, lane="person"),
            )

        return response.status_code, response.json()


def keys_at_every_depth(value: Any) -> Iterator[str]:
    if isinstance(value, Mapping):
        for key, inner in value.items():
            yield key
            yield from keys_at_every_depth(inner)
    elif isinstance(value, list):
        for inner in value:
            yield from keys_at_every_depth(inner)


def values_at_every_depth(value: Any) -> Iterator[str]:
    if isinstance(value, Mapping):
        for inner in value.values():
            yield from values_at_every_depth(inner)
    elif isinstance(value, list):
        for inner in value:
            yield from values_at_every_depth(inner)
    elif isinstance(value, str):
        yield value


class TestEachReadAnswersTheTeamsSeatHoldersAlone:
    @pytest.mark.parametrize(
        ("what", "identifier"),
        [("overview", OTTO), ("spiele", OTTO), ("overview", NORA)],
        ids=("another team's seat on the overview", "another team's seat on the fixtures", "the same team in another season"),
    )
    async def test_a_seat_granting_nothing_here_is_refused(self, mongo_replica_set_url: str, what: str, identifier: str):
        status, served = await read(mongo_replica_set_url, what, identifier=identifier)

        assert (status, served["error_code"]) == (403, "role_not_held")

    @pytest.mark.parametrize(("what", "addresses"), [("overview", [CLUB_ENTRY]), ("spiele", [])])
    async def test_no_address_telephone_birthdate_or_other_teams_reason_at_any_depth(
        self, mongo_replica_set_url: str, what: str, addresses: list[str]
    ):
        """Over the serialised body, keys and values both, so a nested block cannot smuggle one in."""

        status, served = await read(mongo_replica_set_url, what)

        # A refused read would pass the scan below with nothing scanned.
        assert status == 200
        assert not {"email", "phone", "birth_date", "einwilligung", "confirmed_at", "by", "schein_expires_on"} & set(
            keys_at_every_depth(served)
        )
        text = json.dumps(served)
        assert not any(value in text for value in ("+49", "2009-05-04", CONFIRMED_ON, OTHERS_REASON))
        assert [value for value in values_at_every_depth(served) if "@" in value] == addresses


class TestTheOverview:
    async def test_it_lists_the_open_work_and_nothing_settled(self, mongo_replica_set_url: str):
        status, served = await read(mongo_replica_set_url, "overview")

        assert status == 200
        assert (served["shorthand"], served["full_name"]) == ("ZOX", "Zorbanax-Schule")
        # The date agreed, the discarded decline, the row about a slot left and the call-off ask nothing; the others by
        # their day.
        assert [
            (spielbestaetigung["spiel_id"], spielbestaetigung["state"], spielbestaetigung["side"], spielbestaetigung["vorschlag"])
            for spielbestaetigung in served["spielbestaetigungen"]
        ] == [
            (str(EXPIRED["_id"]), "expired", "team1", None),
            # The other club's proposed date and hour.
            (str(VORSCHLAG["_id"]), "vorschlag", "team1", {"date": "2026-04-16", "time": "17:00:00"}),
            (str(DECLINED["_id"]), "declined", "team2", {"date": "2026-04-23", "time": "17:00:00"}),
            (str(VALID["_id"]), "valid", "team1", None),
        ]
        # Half the rent, the other club paying the rest, and no fee while no referee is booked.
        assert served["spielbestaetigungen"][3]["kostenanteil"] == {"mietpreis": 20, "payment": None}
        # The days the decline's calendar offers: from the matchday's start to the season's end.
        assert {(entry["spieltag_start"], entry["saison_end"]) for entry in served["spielbestaetigungen"]} == {("2026-03-01", "2026-06-30")}
        # Stored, locked within the hour, undated, called off, against a club gone by its day, or in time with neither a club
        # asked about its date nor a reminder due, a fixture asks for no line-up; the overdue ones come first.
        assert [(entry["spiel_id"], entry["marks"]["phase"]) for entry in served["aufstellungen"]] == [
            (str(NOT_ASKED_OVERDUE["_id"]), "overdue"),
            (str(OVERDUE["_id"]), "overdue"),
            (str(NOT_ASKED_REMINDED["_id"]), "open"),
            (str(VORSCHLAG["_id"]), "open"),
            (str(DECLINED["_id"]), "open"),
            (str(MOVED["_id"]), "open"),
        ]
        assert [
            (registrierung["first_name"], registrierung["position"], registrierung["stufe"], registrierung["admissible"])
            for registrierung in served["registrierungen"]
        ] == [("Pia", None, None, False), ("Ole", "Abwehr", "Q2", True)]
        assert [(entry["seats"], entry["name"], entry["confirmed"]) for entry in served["seats"]] == [
            (["trainer"], "Theo Theo-Mustermann", True),
            (["ansprechperson"], "Anna Anna-Mustermann", False),
            (["stellvertretung"], None, False),
        ]
        assert served["registrierung_ends_on"] == REGISTRIERUNG_END

    async def test_it_lists_the_teams_referees_by_what_the_team_may_see(self, mongo_replica_set_url: str):
        """A confirmed referee by name and the team's own unanswered entry by its address and last day, the rest off the card."""

        status, served = await read(mongo_replica_set_url, "overview")

        assert status == 200
        assert served["schiedsrichter"] == [
            {"schiedsrichter_id": str(KAI), "name": CLUB_ENTRY, "state": "valid", "deadline": "2026-04-08", "schein_state": "missing"},
            {"schiedsrichter_id": str(RITA), "name": "Rita Richter", "state": "confirmed", "deadline": None, "schein_state": "valid"},
        ]


class TestTheTeamsSpiele:
    async def test_each_spiel_carries_its_date_s_state_and_its_aufstellung_s_marks(self, mongo_replica_set_url: str):
        status, served = await read(mongo_replica_set_url, "spiele")

        assert status == 200
        by_spiel = {entry["id"]: entry for entry in served["spiele"]}
        assert [entry["spiel_nr"] for entry in served["spiele"]] == sorted(spiel_raw["spiel_nr"] for spiel_raw in SPIELE)
        assert {spiel_raw["spiel_nr"]: by_spiel[str(spiel_raw["_id"])]["spielbestaetigung"] for spiel_raw in SPIELE} == {
            1: "vorschlag",
            2: "declined",
            3: "agreed",
            4: None,
            5: "expired",
            6: None,
            7: None,
            8: "valid",
            # Inside their deadline, the opponent's exit by the fixture's day ends the question rather than lapsing it.
            9: None,
            10: None,
            11: None,
            12: None,
            13: None,
            14: None,
        }
        marks = {spiel_raw["spiel_nr"]: by_spiel[str(spiel_raw["_id"])]["aufstellung"] for spiel_raw in SPIELE}
        # Undated, against a club gone by the day, or called off: no line-up owed, as the line-up's reminder judges it.
        assert [marks[number] for number in (6, 9, 10, 11)] == [None, None, None, None]
        assert (marks[3]["stored"], marks[3]["phase"]) == (True, "open")
        assert (marks[4]["phase"], marks[5]["phase"]) == ("overdue", "locked")
        # Locked, so the entries of the pupil erased since keep it standing.
        assert marks[5]["stored"] is True
        assert {entry["spieltag_position"] for entry in served["spiele"]} == {1}
