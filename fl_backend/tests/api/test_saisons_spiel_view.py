import json
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.aufstellungen.schemas import FLAufstellungPublic
from app.api.aufstellungen.services import PUBLIC_AUFSTELLUNGEN_AS, compose_public_aufstellungen
from app.api.saisons.public_router import get_spiel
from app.api.spielberichte.services import PUBLIC_PERSONS_AS, compose_public_bericht
from app.core.collections import Collection
from tests import documents
from tests.database import held_corpus, shared_client
from tests.handles import wired
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_saisons_spiel_view_test")

EARLIER, SAISON, LATER = "2025", "2026", "2027"
# `adopted_spiel` kicks off on Saturday 9 May 2026 at 16:00 in Berlin, 14:00 UTC, and its line-ups lock an hour before.
LOCK = datetime(2026, 5, 9, 13, tzinfo=UTC)
AFTER_THE_MATCH = datetime(2026, 5, 9, 18, tzinfo=UTC)
# The home club's id above the away club's, and the replaced club's below both: a line-up read off in the order the
# database holds them, by club, rather than picked by the club on each side, lands on the wrong side.
HOME, AWAY, REPLACED = ObjectId("6890a1b2c3d4e5f607430002"), ObjectId("6890a1b2c3d4e5f607430001"), ObjectId("6890a1b2c3d4e5f607430000")
NAMED, INTERNAL = ObjectId("6890a1b2c3d4e5f607430011"), ObjectId("6890a1b2c3d4e5f607430012")


def adopted_spiel() -> dict[str, Any]:
    """A 2:0 the report proposed, the administrator adopted and nobody changed since."""

    return documents.spiel_document(
        spiel_id=ObjectId("6890a1b2c3d4e5f607430021"),
        saison_id=SAISON,
        spiel_nr=1,
        spieltag_id=ObjectId("6890a1b2c3d4e5f607430031"),
        team1={"team_id": HOME, "tore": 2},
        team2={"team_id": AWAY, "tore": 0},
        ergebnis="2:0",
        date="2026-05-09",
        time="16:00:00",
    )


def spielbericht_of(spiel: dict[str, Any], **bericht: Any) -> dict[str, Any]:
    """Two goals for the home side, one by a named pupil and one by nobody named; a card to an internal pupil and one to an erased one."""

    return documents.spielbericht_document(
        spiel,
        bericht=documents.bericht_document(
            ergebnis_vorschlag={"team1_tore": 2, "team2_tore": 0, "elfmeterschiessen": None, "sonderereignis": None},
            scorers=[
                {"side": "team1", "spieler_id": None, "minute": "80", "eigentor": False},
                {"side": "team1", "spieler_id": NAMED, "minute": "45+2", "eigentor": False},
            ],
            cards=[
                {"side": "team2", "spieler_id": INTERNAL, "minute": "60", "colour": "gelb"},
                {"side": "team2", "spieler_id": None, "minute": "70", "colour": "rot"},
            ],
            sides=documents.spielbericht_sides(spiel),
            **{"adopted": True, **bericht},
        ),
    )


@pytest.mark.parametrize(
    ("adoption", "public"),
    [
        pytest.param({}, True, id="adopted"),
        pytest.param({"adopted": False}, False, id="never adopted, or corrected since"),
    ],
)
def test_only_an_adopted_spielbericht_publishes_its_scorers_and_cards(adoption: dict[str, Any], public: bool):
    spiel = adopted_spiel()
    served = compose_public_bericht(spielbericht_of(spiel, **adoption), spiel)

    assert (served.scorers is not None, served.cards is not None) == (public, public)


def test_a_card_names_the_pupil_it_was_shown_to():
    """The seeded report's cards name nobody the public may read, so a card serving nobody would pass every case below."""

    spiel = adopted_spiel()
    spielbericht = spielbericht_of(spiel)
    to_named = {"side": "team2", "spieler_id": NAMED, "minute": "60", "colour": "gelb"}
    joined = {
        **spielbericht,
        "bericht": {**spielbericht["bericht"], "cards": [to_named]},
        PUBLIC_PERSONS_AS: [{"_id": NAMED, "first_name": "Maxim", "last_name": "M."}],
    }

    served = compose_public_bericht(joined, spiel)

    assert served.cards is not None
    assert [card.spieler.model_dump() for card in served.cards] == [{"first_name": "Maxim", "last_name": "M."}]


def named_only_spiel() -> dict[str, Any]:
    """A 1:0 the report proposed and the administrator adopted, beside `adopted_spiel` in the same season."""

    return documents.spiel_document(
        spiel_id=ObjectId("6890a1b2c3d4e5f607430022"),
        saison_id=SAISON,
        spiel_nr=2,
        spieltag_id=adopted_spiel()["spieltag_id"],
        team1={"team_id": HOME, "tore": 1},
        team2={"team_id": AWAY, "tore": 0},
        ergebnis="1:0",
        date="2026-05-09",
        time="18:00:00",
    )


def named_only_spielbericht(spiel: dict[str, Any]) -> dict[str, Any]:
    """One goal by the named pupil and no card: no entry naming nobody, whose null would join every pupil to the report."""

    return documents.spielbericht_document(
        spiel,
        bericht=documents.bericht_document(
            ergebnis_vorschlag={"team1_tore": 1, "team2_tore": 0, "elfmeterschiessen": None, "sonderereignis": None},
            scorers=[{"side": "team1", "spieler_id": NAMED, "minute": "12", "eigentor": False}],
            cards=[],
            sides=documents.spielbericht_sides(spiel),
            adopted=True,
        ),
    )


def finished_spiel() -> dict[str, Any]:
    """A 1:0 of the season before, which has ended."""

    return documents.spiel_document(
        spiel_id=ObjectId("6890a1b2c3d4e5f607430023"),
        saison_id=EARLIER,
        spiel_nr=1,
        spieltag_id=ObjectId("6890a1b2c3d4e5f607430032"),
        team1={"team_id": HOME, "tore": 1},
        team2={"team_id": AWAY, "tore": 0},
        ergebnis="1:0",
        date="2025-05-10",
        time="16:00:00",
    )


@pytest.fixture(scope="module")
async def seeded_url(mongo_replica_set_url: str) -> AsyncIterator[str]:
    spiel, finished = adopted_spiel(), finished_spiel()
    internal = {**documents.EINWILLIGUNG, "scope": "internal"}

    async def seed(database: AsyncDatabase) -> None:
        await database[Collection.SAISONS].insert_many(
            [documents.saison_document(SAISON, "active"), documents.saison_document(EARLIER, "past")]
        )
        await database[Collection.SPIELTAGE].insert_many(
            [documents.spieltag_document(spiel["spieltag_id"], SAISON, 1), documents.spieltag_document(finished["spieltag_id"], EARLIER, 1)]
        )
        await database[Collection.SAISON_TEAMS].insert_many(
            [
                documents.saison_team_document(saison_id, team_id, name, shorthand)
                for saison_id in (SAISON, EARLIER)
                for team_id, name, shorthand in ((HOME, "Alpha", "ALP"), (AWAY, "Beta", "BET"))
            ]
        )
        await database[Collection.SPIELE].insert_many([spiel, named_only_spiel(), finished])
        await database[Collection.SPIELBERICHTE].insert_many([spielbericht_of(spiel), named_only_spielbericht(named_only_spiel())])
        await database[Collection.SPIELER].insert_many(
            [
                documents.spieler_document(NAMED, "Maxim", "Müller"),
                documents.spieler_document(INTERNAL, "Nadja", "Gerber", einwilligung=internal),
            ]
        )
        await database[Collection.AUFSTELLUNGEN].insert_many(
            [
                # The club a knockout correction replaced on a side keeps its line-up, which no side joins.
                documents.aufstellung_document(spiel, REPLACED, starters=[NAMED]),
                # An erased pupil's entry, which names nobody, and a withheld one: served alike.
                documents.aufstellung_document(spiel, AWAY, starters=[None], bench=[INTERNAL]),
                documents.aufstellung_document(spiel, HOME, starters=[NAMED]),
                documents.aufstellung_document(finished, HOME, starters=[NAMED], formation="4-4-2", slots=[9]),
            ]
        )
        await database[Collection.SAISON_SPIELER].insert_many(
            [
                documents.saison_spieler_document(NAMED, SAISON, HOME, nummer="7", position="Angriff", rolle="kapitaen"),
                # A captaincy beside a withheld name would say who the nameless pupil is.
                documents.saison_spieler_document(INTERNAL, SAISON, AWAY, nummer="4", position="Abwehr", rolle="co_kapitaen"),
                # The same pupil for the same club the seasons either side, under other numbers, so whichever row a join
                # without the season term kept last, it would not be this season's.
                documents.saison_spieler_document(NAMED, EARLIER, HOME, nummer="98", position="Abwehr"),
                documents.saison_spieler_document(NAMED, LATER, HOME, nummer="99", position="Abwehr"),
            ]
        )

    async with held_corpus(mongo_replica_set_url, DATABASE_NAME, seed):
        yield mongo_replica_set_url


async def the_page(url: str, spiel_id: ObjectId | None = None, *, saison_id: str = SAISON, now: datetime = AFTER_THE_MATCH) -> Any:
    return await get_spiel(
        saison_id=saison_id,
        spiel_id=spiel_id or adopted_spiel()["_id"],
        **wired(get_spiel, shared_client(url)[DATABASE_NAME], germany_now=now),
    )


PHOTO = ObjectId("6890a1b2c3d4e5f607430041")


def joined_aufstellung() -> dict[str, Any]:
    """The home club's line-up as the page's join hands it over: a nameless starter on his spot, a withheld one benched, a named one."""

    return {
        "team_id": HOME,
        "formation": "4-4-2",
        "spieler": [
            {"spieler_id": None, "starts": True, "slot": 4},
            {"spieler_id": INTERNAL, "starts": False, "slot": None},
            {"spieler_id": NAMED, "starts": True, "slot": 0},
        ],
        "persons": [
            {"_id": INTERNAL, "first_name": None, "last_name": None, "photo_id": None},
            {"_id": NAMED, "first_name": "Maxim", "last_name": "M.", "photo_id": PHOTO},
        ],
        "kader_rows": [
            {"spieler_id": INTERNAL, "nummer": "4", "rolle": "co_kapitaen"},
            {"spieler_id": NAMED, "nummer": "7", "rolle": None},
        ],
    }


def test_an_aufstellungs_nameless_rows_read_alike_after_its_named_ones():
    """The stored order is the shirt numbers', so a nameless row left in its place would say whose it is, as would a field beside it."""

    served = compose_public_aufstellungen({**adopted_spiel(), PUBLIC_AUFSTELLUNGEN_AS: [joined_aufstellung()]}, now=LOCK)

    assert served.team1 is not None and served.team2 is None
    nobody = dict.fromkeys(("first_name", "last_name", "nummer", "rolle", "photo_id"))
    # The nameless starter keeps his spot, which says nothing of who he is.
    assert (served.team1.formation, [entry.model_dump() for entry in served.team1.spieler]) == (
        "4-4-2",
        [
            {"first_name": "Maxim", "last_name": "M.", "nummer": "7", "rolle": None, "photo_id": str(PHOTO), "starts": True, "slot": 0},
            {**nobody, "starts": True, "slot": 4},
            {**nobody, "starts": False, "slot": None},
        ],
    )


@pytest.mark.parametrize(
    ("now", "served"),
    [pytest.param(LOCK - timedelta(minutes=1), False, id="a minute before the lock"), pytest.param(LOCK, True, id="at the lock")],
)
def test_a_line_up_is_served_from_the_lock_and_not_a_minute_before(now: datetime, served: bool):
    """Served earlier, the other club reads a club's shape a day or more before the match, and nothing shows it."""

    both = [joined_aufstellung(), {**joined_aufstellung(), "team_id": AWAY}]
    aufstellungen = compose_public_aufstellungen({**adopted_spiel(), PUBLIC_AUFSTELLUNGEN_AS: both}, now=now)

    assert (aufstellungen.team1 is not None, aufstellungen.team2 is not None) == (served, served)


@pytest.mark.db
async def test_each_entry_reads_as_a_name_or_as_nobody(seeded_url: str):
    """By minute; a withheld name, an erased pupil and a scorer nobody named are served alike, and no card says which."""

    bericht = (await the_page(seeded_url)).bericht
    entries = [*bericht.scorers, *bericht.cards]
    served = [(entry.minute, entry.spieler.model_dump()) for entry in entries]

    nobody = {"first_name": None, "last_name": None}
    assert served == [("45+2", {"first_name": "Maxim", "last_name": "M."}), ("80", nobody), ("60", nobody), ("70", nobody)]
    assert not {"Gerber", "Nadja", "Müller", "reason", "foulspiel"} & set(json.dumps(bericht.model_dump(mode="json")).replace('"', " ").split())


@pytest.mark.db
async def test_a_spielbericht_naming_only_pupils_joins_each_by_their_id(seeded_url: str):
    """The case above holds a null entry, which a broken join matches against every pupil and so still names the scorer."""

    scorers = (await the_page(seeded_url, named_only_spiel()["_id"])).bericht.scorers

    assert scorers is not None
    assert [scorer.spieler.model_dump() for scorer in scorers] == [{"first_name": "Maxim", "last_name": "M."}]


@pytest.mark.db
async def test_each_side_serves_the_aufstellung_of_its_team_through_the_mask(seeded_url: str):
    """In the order saved, the captaincy beside a published name alone; the replaced club's line-up never."""

    aufstellungen = (await the_page(seeded_url)).aufstellungen

    # The number is this season's, never one the club gave the pupil in another.
    assert served(aufstellungen.team1) == [("Maxim", "M.", "7", "kapitaen", True, None)]
    assert served(aufstellungen.team2) == [(None, None, None, None, True, None), (None, None, None, None, False, None)]


def served(side: FLAufstellungPublic | None) -> list[tuple[Any, ...]]:
    assert side is not None
    return [(entry.first_name, entry.last_name, entry.nummer, entry.rolle, entry.starts, entry.slot) for entry in side.spieler]


@pytest.mark.db
async def test_a_finished_saisons_match_serves_its_line_ups(seeded_url: str):
    """Its lock long past, so the record of whom each club fielded stays readable, the home side's on its formation's spots."""

    aufstellungen = (await the_page(seeded_url, finished_spiel()["_id"], saison_id=EARLIER)).aufstellungen

    assert aufstellungen.team1 is not None
    assert (aufstellungen.team1.formation, served(aufstellungen.team1), aufstellungen.team2) == (
        "4-4-2",
        [("Maxim", "M.", "98", None, True, 9)],
        None,
    )
