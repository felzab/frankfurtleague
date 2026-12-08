from collections.abc import AsyncIterator
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.saisons.public_router import get_teams as get_saison_teams
from app.api.saisons.schemas import FLSaisonRules
from app.api.spiele.crud import advance_bracket_winners
from app.api.spiele.services import build_spiele_pipeline
from app.api.teams.services import build_team_pipeline
from app.core.collections import Collection
from tests import documents
from tests.database import a_clean_database, held_corpus
from tests.documents import confirmed_kenntnisnahme
from tests.handles import wired
from tests.stored import the_row
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_teams_public_read_test")
BRACKET_DATABASE_NAME = worker_database("fl_teams_bracket_placings_test")

SAISON = "2026"
PAST_SAISON = "2025"

TEAM_OIDS = {
    "Helmholtz": ObjectId("6890a1b2c3d4e5f607420001"),
    # The club that left the league while still holding the running season's junction row. The row is
    # what would carry it into a standing the moment the match on `inactive_since` is dropped.
    "Lessing": ObjectId("6890a1b2c3d4e5f607420002"),
    "Goethe": ObjectId("6890a1b2c3d4e5f607420003"),
}

# After the running season's end date, which a season outlives until the next one is activated: a
# match on that date rather than on `status` would list Lessing there.
RETIRED_ON = "2026-08-01"

# The three values a leak would carry: a teacher's mailbox, the number the league runs its whole
# WhatsApp channel on, and a private person's date of birth.
KONTAKT_EMAIL = "a.koerner@helmholtz.example.net"
KONTAKT_PHONE = "+49 171 3920000"
KONTAKT_BIRTH_DATE = "1984-05-09"


# Helmholtz's logo stands, and a report hides Goethe's.
LOGOS = {
    "Helmholtz": documents.picture_document("team", TEAM_OIDS["Helmholtz"]),
    "Goethe": documents.picture_document("team", TEAM_OIDS["Goethe"], report=documents.report_document()),
}


def saison_document(saison_id: str = SAISON, status: str = "active") -> dict[str, Any]:
    """The Tabelle derives every figure in it from these rules, and the finale is seeded from the placings they rank."""

    rules = documents.rules_document(win_points=3, draw_points=1, qualifiers_per_gruppe=2, tiebreak_order="tordifferenz")

    return documents.saison_document(saison_id, status, rules=rules)


def team_document(key: str, shorthand: str, *, inactive_since: str | None) -> dict[str, Any]:
    return documents.team_document(TEAM_OIDS[key], key, shorthand, full_name=f"{key}-Gymnasium", inactive_since=inactive_since)


def kontaktperson(last_name: str) -> dict[str, Any]:
    return {
        "first_name": "Anke",
        "last_name": last_name,
        "email": KONTAKT_EMAIL,
        "phone": KONTAKT_PHONE,
        "birth_date": KONTAKT_BIRTH_DATE,
        "einwilligung": confirmed_kenntnisnahme(),
    }


def junction_row(key: str, shorthand: str, saison_id: str = SAISON) -> dict[str, Any]:
    return documents.saison_team_document(
        saison_id,
        TEAM_OIDS[key],
        key,
        shorthand,
        gruppe="A",
        trikot_farbe="dunkelblau",
        # What the withholding cases below are about.
        kontakte={
            "trainer": kontaktperson("Trainerin"),
            "ansprechperson": kontaktperson("Ansprechpartnerin"),
            "stellvertretung": kontaktperson("Vertretung"),
            "trainer_is_also": None,
        },
    )


@pytest.fixture(scope="module")
async def corpus(mongo_replica_set_url: str) -> AsyncIterator[AsyncDatabase]:
    """A running season and two clubs drawn against each other, each junction row carrying three people's contact records."""

    async def seed(database: AsyncDatabase) -> AsyncDatabase:
        await database[Collection.SAISONS].insert_one(saison_document())
        await database[Collection.TEAMS].insert_many([team_document(key, SHORTHANDS[key], inactive_since=None) for key in LOGOS])
        await database[Collection.SAISON_TEAMS].insert_many([junction_row(key, SHORTHANDS[key]) for key in LOGOS])
        await database[Collection.SPIELE].insert_one(spiel(FINALE, 1, SAISON, team1=side("Helmholtz", 2), team2=side("Goethe", 1)))
        await database[Collection.PICTURES].insert_many(LOGOS.values())

        return database

    async with held_corpus(mongo_replica_set_url, DATABASE_NAME, seed) as database:
        yield database


async def read_saison_teams(database: AsyncDatabase, saison_id: str = SAISON) -> Any:
    return await get_saison_teams(saison_id=saison_id, **wired(get_saison_teams, database))


GRUPPENPHASE_SPIELTAG = ObjectId("6890a1b2c3d4e5f607420101")
FINALE_SPIELTAG = ObjectId("6890a1b2c3d4e5f607420102")
FINALE = ObjectId("6890a1b2c3d4e5f607420103")


SHORTHANDS = {"Helmholtz": "HGX", "Lessing": "LEX", "Goethe": "GOX"}


def side(key: str, tore: int) -> dict[str, Any]:
    """A side as a fixture stores it: the club and its goals, its name joined at read."""

    return {"team_id": TEAM_OIDS[key], "tore": tore}


def spiel(spiel_id: ObjectId, nr: int, saison_id: str, **overrides: Any) -> dict[str, Any]:
    return {
        **documents.spiel_document(
            spiel_id=spiel_id,
            saison_id=saison_id,
            spiel_nr=nr,
            spieltag_id=GRUPPENPHASE_SPIELTAG,
            date=f"{saison_id}-03-15",
            time="14:00:00",
        ),
        **overrides,
    }


def played_gruppe(saison_id: str) -> list[dict[str, Any]]:
    """Group A played out, Lessing first wherever it holds a placing, and a Finale drawn from the group's first two placings."""

    return [
        spiel(ObjectId("6890a1b2c3d4e5f607420111"), 1, saison_id, team1=side("Lessing", 5), team2=side("Helmholtz", 0), ergebnis="5:0"),
        spiel(ObjectId("6890a1b2c3d4e5f607420112"), 2, saison_id, team1=side("Lessing", 5), team2=side("Goethe", 0), ergebnis="5:0"),
        spiel(ObjectId("6890a1b2c3d4e5f607420113"), 3, saison_id, team1=side("Helmholtz", 2), team2=side("Goethe", 1), ergebnis="2:1"),
        spiel(
            FINALE,
            4,
            saison_id,
            saison_phase="finale",
            spieltag_id=FINALE_SPIELTAG,
            team1_quelle={"type": "gruppe", "gruppe": "A", "platz": 1},
            team2_quelle={"type": "gruppe", "gruppe": "A", "platz": 2},
        ),
    ]


@pytest.mark.db
class TestTheBracketPlacesTheTeamsTheTabelleRanks:
    """Through the save's own resolution, over a season holding a club that left the league."""

    @pytest.mark.parametrize(
        ("saison_id", "status", "seeded"),
        [
            pytest.param(PAST_SAISON, "past", ("Lessing", "Helmholtz"), id="a past season seeds the retired club it placed"),
            # The club the table withholds holds no placing, so the two still in the league take first and second.
            pytest.param(SAISON, "active", ("Helmholtz", "Goethe"), id="a running season seeds the clubs below the retired one"),
        ],
    )
    async def test_the_finale_is_seeded_from_the_plaetze_the_tabelle_ranks(
        self, mongo_replica_set_url: str, saison_id: str, status: str, seeded: tuple[str, str]
    ):
        async with a_clean_database(mongo_replica_set_url, BRACKET_DATABASE_NAME, constraints=True) as (client, database):
            await database[Collection.SAISONS].insert_one(saison_document(saison_id, status=status))
            await database[Collection.TEAMS].insert_many(
                [
                    team_document(key, shorthand, inactive_since=RETIRED_ON if key == "Lessing" else None)
                    for key, shorthand in SHORTHANDS.items()
                ]
            )
            await database[Collection.SAISON_TEAMS].insert_many(
                [junction_row(key, shorthand, saison_id=saison_id) for key, shorthand in SHORTHANDS.items()]
            )
            await database[Collection.SPIELE].insert_many(played_gruppe(saison_id))

            rules = FLSaisonRules.model_validate(saison_document(saison_id)["rules"])
            async with client.start_session() as session:

                async def resolve(transaction: Any) -> Any:
                    return await advance_bracket_winners(
                        **wired(advance_bracket_winners, database),
                        saison_id=saison_id,
                        rules=rules,
                        session=transaction,
                    )

                await session.with_transaction(resolve)

            finale = await database[Collection.SPIELE].find_one({"_id": FINALE}) or {}

            # The stored side names its club by id alone.
            keys: dict[Any, str] = {team_id: key for key, team_id in TEAM_OIDS.items()}
            finalists = keys.get((finale.get("team1") or {}).get("team_id")), keys.get((finale.get("team2") or {}).get("team_id"))

        assert finalists == seeded


@pytest.mark.db
class TestTheBaseTierReadsWithholdTheJunctionsKontaktRecords:
    """Three people's email, phone number and date of birth sit on the junction row, and the season's team list joins it."""

    async def test_the_aggregation_carries_none_of_it_back(self, corpus: AsyncDatabase):
        """The raw documents, before any model sees them: what the driver returned is what a leak would have to travel in."""

        pipeline = build_team_pipeline(saison_id=SAISON)
        stored = await the_row(corpus, Collection.SAISON_TEAMS, {"team_id": TEAM_OIDS["Helmholtz"]})
        rows = await (await corpus[Collection.TEAMS].aggregate(pipeline)).to_list(length=None)

        # Every case of this class would pass as well over a season whose rows carried no contacts at all.
        assert stored["kontakte"]["trainer"]["email"] == KONTAKT_EMAIL
        assert stored["kontakte"]["stellvertretung"]["birth_date"] == KONTAKT_BIRTH_DATE
        assert rows, "the pipeline matched nothing, so withholding is not what this proves"
        for row in rows:
            assert "kontakte" not in row
            assert KONTAKT_PHONE not in repr(row)

    async def test_the_saison_s_team_list_serves_none_of_it(self, corpus: AsyncDatabase):
        response = await read_saison_teams(corpus)

        assert response.teams
        assert KONTAKT_EMAIL not in response.model_dump_json()


@pytest.mark.db
async def test_a_reported_logo_s_id_is_served_by_no_public_join(corpus: AsyncDatabase):
    """The address it names answers 404, so a page drawing it shows nothing that looks wrong."""

    teams = await (await corpus[Collection.TEAMS].aggregate(build_team_pipeline(saison_id=SAISON))).to_list(length=None)
    (fixture,) = await (await corpus[Collection.SPIELE].aggregate(build_spiele_pipeline({"_id": FINALE}))).to_list(length=None)

    served = {"Helmholtz": LOGOS["Helmholtz"]["_id"], "Goethe": None}
    assert {row["name"]: row["logo_id"] for row in teams} == served
    assert {row["name"]: row["logo_id"] for row in (fixture["team1"], fixture["team2"])} == served
