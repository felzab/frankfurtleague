import json
from collections.abc import AsyncIterator, Callable, Coroutine
from typing import Any, NamedTuple

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.saisons.public_router import get_team
from app.api.saisons.schemas import FLTeamPageResponse
from tests.database import held_corpus, shared_client
from tests.documents import (
    SPIELER_TEXT_VERSIONS,
    own_einwilligung_document,
    picture_document,
    saison_document,
    saison_spieler_document,
    saison_team_document,
    spieler_document,
    team_document,
)
from tests.handles import wired
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_spieler_public_read_test")

SAISON = "2026"
TEAM_OID = ObjectId("6890a1b2c3d4e5f607390001")

# What the base tier serves, and the whole of it.
PUBLIC_FIELDS = {"first_name", "last_name", "nummer", "position", "rolle", "photo_id"}

# The club whose page serves the squad, in every corpus below: the page answers 404 for a club the
# season does not hold, so each corpus enters it in each season it reads.
TEAM_NAME, TEAM_SHORTHAND = "Helmholtz", "HGX"

# The one person whose squad row is retired, searched for as an absence.
RETIRED_ROW_FIRST_NAME = "Nils"

SPIELER_OIDS = {
    "Mueller": ObjectId("6890a1b2c3d4e5f607390011"),
    "Adler": ObjectId("6890a1b2c3d4e5f607390012"),
    "Oeztuerk": ObjectId("6890a1b2c3d4e5f607390014"),
    "Weber": ObjectId("6890a1b2c3d4e5f607390015"),
    # A retired squad row, the one match pinned by a row it really removes.
    "Kraus": ObjectId("6890a1b2c3d4e5f607390016"),
    "Seidel": ObjectId("6890a1b2c3d4e5f607390017"),
    "Winkler": ObjectId("6890a1b2c3d4e5f607390018"),
    "Huber": ObjectId("6890a1b2c3d4e5f607390019"),
    "Pohl": ObjectId("6890a1b2c3d4e5f60739001a"),
}

STORED_SURNAMES = ("Müller", "Adler", "Öztürk", "Weber")


def _einwilligung(scope: str, **fields: Any) -> dict[str, Any]:
    """A record its person confirmed under `scope`, `fields` laid over it."""

    return {**own_einwilligung_document(text_versions=SPIELER_TEXT_VERSIONS, confirmed_at="2026-01-20", scope=scope), **fields}


def _spieler(key: str, first_name: str, last_name: str | None) -> dict[str, Any]:
    """A person as their admission writes them, a published consent passed rather than defaulted, since the initials served are its arm."""

    return spieler_document(SPIELER_OIDS[key], first_name, last_name, einwilligung=_einwilligung("kader_public"))


def _kader_row(
    key: str,
    *,
    nummer: str | None,
    position: str | None,
    stufe: str | None,
    rolle: str | None = None,
    inactive_since: str | None = None,
) -> dict[str, Any]:
    return saison_spieler_document(
        SPIELER_OIDS[key], SAISON, TEAM_OID, nummer=nummer, position=position, stufe=stufe, rolle=rolle, inactive_since=inactive_since
    )


def _team(*saison_ids: str) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """The club's document and its junction row in each season named."""

    return team_document(TEAM_OID, TEAM_NAME, TEAM_SHORTHAND), [
        saison_team_document(saison_id, TEAM_OID, TEAM_NAME, TEAM_SHORTHAND) for saison_id in saison_ids
    ]


async def _enter_the_team(database: AsyncDatabase, *saison_ids: str) -> None:
    team, rows = _team(*saison_ids)
    await database.teams.insert_one(team)
    await database.saison_teams.insert_many(rows)


async def team_page(database: AsyncDatabase) -> FLTeamPageResponse:
    """The club's page in the season, whose squad is the one base-tier read of a squad."""

    return await get_team(saison_id=SAISON, team_id=TEAM_OID, **wired(get_team, database))


@pytest.mark.db
class TestTheBaseTierReadExecuted:
    """The whole chain against a real mongod: what is stored, what the pipeline yields, and what the club page serialises."""

    async def _read(self, url: str) -> dict[str, Any]:
        """The page's own answer, dumped as the wire carries it -- the only shape that can show nothing leaked."""

        return (await team_page(shared_client(url)[DATABASE_NAME])).model_dump(mode="json", by_alias=True)

    async def _by_first_name(self, url: str) -> dict[str, dict[str, Any]]:
        return {row["first_name"]: row for row in (await self._read(url))["kader"]}

    async def test_a_retired_kader_row_stays_out(self, seeded_url: str):
        """The retirement this read filters on."""
        assert RETIRED_ROW_FIRST_NAME not in await self._by_first_name(seeded_url)

    async def test_no_stored_surname_appears_anywhere_in_the_response(self, seeded_url: str):
        """Against the serialised body rather than one field: what the page ships is the whole payload, not the part it renders."""
        body = json.dumps(await self._read(seeded_url), ensure_ascii=False)

        assert [surname for surname in STORED_SURNAMES if surname in body] == []

    async def test_the_squad_stands_in_the_order_of_the_pitch_then_by_shirt_number(self, seeded_url: str):
        """Sorted as words, the positions put the goalkeepers last and a pupil without one first; `10` as text comes before `5`."""

        assert [(row["first_name"], row["position"], row["nummer"]) for row in (await self._read(seeded_url))["kader"]] == [
            ("Jonas", "Tor", "1"),
            ("Marek", "Abwehr", "3"),
            ("Timo", "Mittelfeld", "5"),
            ("Anton", "Mittelfeld", "10"),
            ("Bea", "Mittelfeld", None),
            ("Maxim", "Angriff", "7"),
            ("Nora", None, None),
            # A withheld name, after a named row holding neither of the two.
            (None, None, None),
        ]


@pytest.fixture(scope="module")
async def seeded_url(mongo_replica_set_url: str) -> AsyncIterator[str]:
    """Nine people and their squad rows, one row retired and one name withheld."""

    async def seed(database: AsyncDatabase) -> None:
        await database.saisons.insert_one(saison_document(SAISON, "active"))
        await _enter_the_team(database, SAISON)
        await database.spieler.insert_many(
            [
                # Distinct forenames, none of them holding a surname as a substring: the rows
                # are keyed by forename below, and one case greps the whole payload for a leak.
                _spieler("Mueller", "Maxim", "Müller"),
                _spieler("Adler", "Marek", "Adler"),
                _spieler("Oeztuerk", "Timo", "Öztürk"),
                _spieler("Weber", "Jonas", "Weber"),
                _spieler("Kraus", RETIRED_ROW_FIRST_NAME, "Kraus"),
                _spieler("Seidel", "Anton", "Seidel"),
                _spieler("Winkler", "Bea", "Winkler"),
                _spieler("Huber", "Nora", "Huber"),
                spieler_document(SPIELER_OIDS["Pohl"], "Clara", "Pohl", einwilligung=_einwilligung("internal")),
            ]
        )
        await database.saison_spieler.insert_many(
            [
                _kader_row("Mueller", nummer="7", position="Angriff", stufe="Q3", rolle="kapitaen"),
                _kader_row("Adler", nummer="3", position="Abwehr", stufe="E1"),
                _kader_row("Oeztuerk", nummer="5", position="Mittelfeld", stufe="Q1"),
                _kader_row("Weber", nummer="1", position="Tor", stufe="Q2"),
                _kader_row("Kraus", nummer="12", position="Angriff", stufe="Q4", inactive_since="2026-03-01"),
                _kader_row("Seidel", nummer="10", position="Mittelfeld", stufe="Q1"),
                _kader_row("Winkler", nummer=None, position="Mittelfeld", stufe="Q1"),
                _kader_row("Huber", nummer=None, position=None, stufe="Q1"),
                _kader_row("Pohl", nummer="2", position="Tor", stufe="Q1"),
            ]
        )

    async with held_corpus(mongo_replica_set_url, DATABASE_NAME, seed):
        yield mongo_replica_set_url


MASK_DATABASE_NAME = worker_database("fl_spieler_mask_read_test")


class MaskedRow(NamedTuple):
    """One seeded person and their consent record."""

    oid: ObjectId
    first_name: str
    last_name: str
    einwilligung: dict[str, Any]


# No forename holds a surname as a substring: one case greps the whole payload.
MASKED_KADER = {
    "Offen": MaskedRow(ObjectId("6890a1b2c3d4e5f607390031"), "Alina", "Falk", _einwilligung("kader_public", media=True)),
    "Internal": MaskedRow(ObjectId("6890a1b2c3d4e5f607390032"), "Bruno", "Gerber", _einwilligung("internal", media=True)),
}

# Both hold a photo and the media consent, so the withheld name alone keeps the second photo's id back.
MASK_PHOTOS = {"Offen": ObjectId("6890a1b2c3d4e5f607390033"), "Internal": ObjectId("6890a1b2c3d4e5f607390034")}

# A shirt per row.
MASK_NUMMERN = {case: str(place) for place, case in enumerate(MASKED_KADER, start=1)}

# Both rows hold a captaincy, and the read serves the one beside a published name alone.
MASK_ROLLEN = {"Offen": "kapitaen", "Internal": "co_kapitaen"}

# Both names of both withheld rows: a payload grep on the surnames alone leaves the forename, which
# is the half the surname's reduction never withheld and the consent gate is the first rule to reach.
WITHHELD_NAMES = ("Bruno", "Gerber")


@pytest.mark.db
class TestThePublicationGate:
    """The consent gate over the club page's squad, holding one row per state the predicate decides between."""

    async def _read(self, url: str) -> dict[str, Any]:
        return (await team_page(shared_client(url)[MASK_DATABASE_NAME])).model_dump(mode="json", by_alias=True)

    async def _rows(self, url: str) -> list[dict[str, Any]]:
        return (await self._read(url))["kader"]

    async def test_a_nameless_row_serves_the_name_alone_after_the_named_ones(self, masked_url: str):
        """A number, a position, a mark or a place among the named rows beside a withheld name would say who the row is."""

        assert await self._rows(masked_url) == [
            {
                "first_name": "Alina",
                "last_name": "F.",
                "nummer": MASK_NUMMERN["Offen"],
                "position": "Angriff",
                "rolle": "kapitaen",
                "photo_id": str(MASK_PHOTOS["Offen"]),
            },
            dict.fromkeys(PUBLIC_FIELDS),
        ]

    @pytest.mark.parametrize("name", WITHHELD_NAMES)
    async def test_no_withheld_name_appears_anywhere_in_the_response(self, masked_url: str, name: str):
        """Against the serialised body: what the page ships is the whole payload, not the part it renders."""
        assert name not in json.dumps(await self._read(masked_url), ensure_ascii=False)

    async def test_the_withheld_pupil_s_record_id_appears_nowhere_in_the_response(self, masked_url: str):
        """Against the serialised body: an id outlives every season and team, so it would tie a withheld row to its others."""
        assert str(MASKED_KADER["Internal"].oid) not in json.dumps(await self._read(masked_url))


@pytest.fixture(scope="module")
async def masked_url(mongo_replica_set_url: str) -> AsyncIterator[str]:
    """One squad in one season, holding a row for every consent state the gate parts."""

    async def seed(database: AsyncDatabase) -> None:
        await database.saisons.insert_one(saison_document(SAISON, "active"))
        await _enter_the_team(database, SAISON)
        await database.spieler.insert_many(
            [spieler_document(row.oid, row.first_name, row.last_name, einwilligung=row.einwilligung) for row in MASKED_KADER.values()]
        )
        await database.pictures.insert_many([picture_document("spieler", row.oid, _id=MASK_PHOTOS[case]) for case, row in MASKED_KADER.items()])
        await database.saison_spieler.insert_many(
            [
                {
                    **_kader_row("Mueller", nummer=MASK_NUMMERN[case], position="Angriff", stufe="Q3", rolle=MASK_ROLLEN[case]),
                    "spieler_id": row.oid,
                }
                for case, row in MASKED_KADER.items()
            ]
        )

    async with held_corpus(mongo_replica_set_url, MASK_DATABASE_NAME, seed):
        yield mongo_replica_set_url


SORT_ORACLE_DATABASE_NAMES = {
    "first": worker_database("fl_spieler_sort_oracle_first_test"),
    "last": worker_database("fl_spieler_sort_oracle_last_test"),
}

# The one value the two corpora differ in, chosen to sort either side of both published forenames:
# an order reading the stored name puts the withheld row at a different index in each.
WITHHELD_FORENAMES = {"first": "Ada", "last": "Zita"}

SORT_ORACLE_OIDS = {
    "Zurueckgehalten": ObjectId("6890a1b2c3d4e5f607390041"),
    "Berger": ObjectId("6890a1b2c3d4e5f607390042"),
    "Yilmaz": ObjectId("6890a1b2c3d4e5f607390043"),
}

# Equal across the three rows, so the club page's order, position first, falls through to the
# chain's `first_name`.
SORT_ORACLE_NUMMER = "7"
SORT_ORACLE_POSITION = "Angriff"


@pytest.mark.db
class TestTheOrderIsNoOracleForAWithheldName:
    """One squad seeded twice, differing only in the withheld row's stored forename: its place in the answer may not move with it."""

    async def _served_names(self, url: str, corpus: str) -> list[str | None]:
        """Each row's served forename, in the club page's order: `None` is the withheld row, the corpus holding one."""

        return [row.first_name for row in (await team_page(shared_client(url)[SORT_ORACLE_DATABASE_NAMES[corpus]])).kader]

    async def test_the_withheld_row_holds_one_place_whatever_forename_it_stores(self, sort_oracle_url: str):
        places = {corpus: (await self._served_names(sort_oracle_url, corpus)).index(None) for corpus in WITHHELD_FORENAMES}

        assert places["first"] == places["last"]


@pytest.fixture(scope="module")
async def sort_oracle_url(mongo_replica_set_url: str) -> AsyncIterator[str]:
    """Two corpora, each one squad of three: two published rows and one the `internal` scope withholds."""

    def withholding(withheld_forename: str) -> Callable[[AsyncDatabase], Coroutine[Any, Any, None]]:
        async def seed(database: AsyncDatabase) -> None:
            await database.saisons.insert_one(saison_document(SAISON, "active"))
            await _enter_the_team(database, SAISON)
            await database.spieler.insert_many(
                [
                    spieler_document(SORT_ORACLE_OIDS["Zurueckgehalten"], withheld_forename, "Kessler", einwilligung=_einwilligung("internal")),
                    spieler_document(SORT_ORACLE_OIDS["Berger"], "Bea", "Berger", einwilligung=_einwilligung("kader_public")),
                    spieler_document(SORT_ORACLE_OIDS["Yilmaz"], "Yara", "Yilmaz", einwilligung=_einwilligung("kader_public")),
                ]
            )
            await database.saison_spieler.insert_many(
                [
                    {
                        **_kader_row("Mueller", nummer=SORT_ORACLE_NUMMER, position=SORT_ORACLE_POSITION, stufe="Q3"),
                        "spieler_id": oid,
                    }
                    for oid in SORT_ORACLE_OIDS.values()
                ]
            )

        return seed

    async with (
        held_corpus(mongo_replica_set_url, SORT_ORACLE_DATABASE_NAMES["first"], withholding(WITHHELD_FORENAMES["first"]), constraints=False),
        held_corpus(mongo_replica_set_url, SORT_ORACLE_DATABASE_NAMES["last"], withholding(WITHHELD_FORENAMES["last"]), constraints=False),
    ):
        yield mongo_replica_set_url
