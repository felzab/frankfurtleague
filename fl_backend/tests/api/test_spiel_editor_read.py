"""The match editor's confirmation rows, judged as the party's pages judge them, its line-ups, report, pictures and whom they may not show."""

from collections.abc import Awaitable, Mapping, Sequence
from datetime import datetime
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.aufstellungen.schemas import FLAufstellungSummary
from app.api.saisons.overview import SPIELE_AS, FLOverviewVorschlagRow, build_overview_pipeline, overview_of
from app.api.spiele.crud import preview_spiel_save
from app.api.spiele.editor import FLSpielbestaetigungEditorRow, FLSpieleAdminSingleResponse, FLSpielEditorAufstellungen, read_spiel_editor
from app.api.spiele.schemas import FLPatchSpielDataPayload, FLSpielJoinedInternalListAdapter
from app.core import clock
from app.core.codes import Code
from app.core.collections import Collection
from app.core.crud import aggregate_many_from_db
from app.core.exceptions import FieldRefusal
from tests import documents
from tests.database import a_clean_database
from tests.handles import wired
from tests.payloads import spiel_patch_body
from tests.spiel_saves import save_collections
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_spiel_editor_read_test")

SAISON_ID = "2026"
HOME, AWAY = (ObjectId(f"6890a1b2c3d4e5f6074600{n:02d}") for n in (1, 2))

SCHIEDSRICHTER = ObjectId("6890a1b2c3d4e5f607460041")

# The day a row's request was mailed, where a case's party was asked.
ASKED = "2026-04-20"

AGREED = {"kind": "agreed", "at": "2026-04-20", "by": {"kind": "kontakt", "seat": "trainer"}, "vorschlag": None, "reason": None}


def _spiel(**fields: Any) -> dict[str, Any]:
    """A match between both clubs on 2 May, a week after the deadline a row carries unless set otherwise, 25 April."""

    return documents.spiel_document(
        spiel_id=ObjectId("6890a1b2c3d4e5f607460021"),
        saison_id=SAISON_ID,
        spiel_nr=1,
        spieltag_id=ObjectId("6890a1b2c3d4e5f607460031"),
        team1={"team_id": HOME, "tore": None},
        team2={"team_id": AWAY, "tore": None},
        date="2026-05-02",
        time="16:00:00",
        **fields,
    )


def _party_id(row: FLSpielbestaetigungEditorRow) -> Any:
    """The club or referee a served row is about: the editor tells a party's rows apart by it."""

    return row.party.team_id if row.party.kind == "team" else row.party.schiedsrichter_id


async def _read(
    url: str,
    spiel: Mapping[str, Any],
    *,
    rows: Sequence[Mapping[str, Any]] = (),
    aufstellungen: Sequence[Mapping[str, Any]] = (),
    junctions: Sequence[Mapping[str, Any]] = (),
    today: str = "2026-04-27",
) -> FLSpieleAdminSingleResponse:
    """The editor's read of `spiel` at noon `today`, beside what is stored for it, the away club having left the season on 1 May."""

    async with a_clean_database(url, DATABASE_NAME) as (_, database):
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON_ID, "active"))
        await database[Collection.SPIELE].insert_one(spiel)
        await database[Collection.SAISON_TEAMS].insert_many(
            [
                documents.saison_team_document(SAISON_ID, HOME, "Alpha", "ALP"),
                documents.saison_team_document(
                    SAISON_ID, AWAY, "Beta", "BET", austritt={"type": "rueckzug", "reason": "Schulwechsel", "date": "2026-05-01"}
                ),
                *junctions,
            ]
        )
        for collection, stored in ((Collection.SPIELBESTAETIGUNGEN, rows), (Collection.AUFSTELLUNGEN, aufstellungen)):
            if stored:
                await database[collection].insert_many(stored)
        return await _editor_read(database, spiel["_id"], now=clock.german_instant(today, "12:00:00"))


async def _editor_read(database: AsyncDatabase, spiel_id: Any, *, now: datetime) -> FLSpieleAdminSingleResponse:
    return await read_spiel_editor(spiel_id=spiel_id, **wired(read_spiel_editor, database), now=now)


async def test_each_row_is_judged_by_its_stored_deadline_its_teams_austritt_and_its_closing(mongo_replica_set_url: str):
    """The home club agreed past its deadline, the away club leaves before the day, and the referee's row closed unanswered at the old slot."""

    spiel = _spiel()
    agreed = documents.spielbestaetigung_document(spiel, party={"kind": "team", "team_id": HOME}, answer=AGREED, asked_at=ASKED)
    left = documents.spielbestaetigung_document(spiel, party={"kind": "team", "team_id": AWAY}, deadline="2026-04-29", asked_at=ASKED)
    schiedsrichter = documents.spielbestaetigung_document(
        {**spiel, "date": "2026-04-25"},
        party={"kind": "schiedsrichter", "schiedsrichter_id": SCHIEDSRICHTER},
        deadline="2026-04-18",
        closed={"reason": "spiel_past"},
    )

    answer = await _read(mongo_replica_set_url, spiel, rows=[agreed, left, schiedsrichter])

    assert {_party_id(row): (row.state, row.lapsed_on, row.due_by, row.enterable) for row in answer.spielbestaetigungen} == {
        HOME: ("agreed", None, "2026-04-25", False),
        AWAY: ("expired", None, "2026-04-29", False),
        SCHIEDSRICHTER: ("expired", "2026-04-25", "2026-04-25", False),
    }


async def test_an_open_row_on_a_called_off_spiel_reads_cancelled(mongo_replica_set_url: str):
    """Still in time and unanswered, on a match called off since, which takes no answer."""

    spiel = _spiel(sonderereignis="ausgefallen")
    in_time = documents.spielbestaetigung_document(spiel, party={"kind": "team", "team_id": HOME}, deadline="2026-04-29")

    answer = await _read(mongo_replica_set_url, spiel, rows=[in_time])

    assert [row.state for row in answer.spielbestaetigungen] == ["cancelled"]


async def test_an_agreement_closed_at_its_anpfiff_reads_agreed(mongo_replica_set_url: str):
    """The home club's agreement closed at the kick-off: read off the open rows alone, nobody would have agreed to the match played."""

    played = {**_spiel(), "date": "2026-04-25"}
    agreed = documents.spielbestaetigung_document(
        played, party={"kind": "team", "team_id": HOME}, answer=AGREED, closed={"reason": "spiel_past"}
    )

    assert [row.state for row in (await _read(mongo_replica_set_url, played, rows=[agreed])).spielbestaetigungen] == ["agreed"]


async def test_an_aufstellung_holding_no_entry_reads_as_none_stored(mongo_replica_set_url: str):
    """The home club's line-up names a pupil and the away club's, stored, holds no entry: only the first stands."""

    # Before the away club leaves, so the match still owes its line-ups.
    spiel = {**_spiel(), "date": "2026-04-30"}
    aufstellungen = [documents.aufstellung_document(spiel, HOME, starters=[ObjectId()]), documents.aufstellung_document(spiel, AWAY)]

    marks = (await _read(mongo_replica_set_url, spiel, aufstellungen=aufstellungen)).aufstellung_marks

    assert [None if side is None else side.stored for side in (marks.team1, marks.team2)] == [True, False]


async def test_the_read_serves_the_span_of_the_spiels_spieltag(mongo_replica_set_url: str):
    """The date box names the matchday's span, the bound its save refuses a day outside of."""

    spiel = _spiel()
    spieltag = documents.spieltag_document(spiel["spieltag_id"], SAISON_ID, 1, start="2026-05-01", end="2026-05-03")

    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON_ID, "active"))
        await database[Collection.SPIELTAGE].insert_one(spieltag)
        await database[Collection.SPIELE].insert_one(spiel)
        await database[Collection.SAISON_TEAMS].insert_many(
            [documents.saison_team_document(SAISON_ID, HOME, "Alpha", "ALP"), documents.saison_team_document(SAISON_ID, AWAY, "Beta", "BET")]
        )
        editor = await _editor_read(database, spiel["_id"], now=clock.now())

    assert (editor.spieltag_start, editor.spieltag_end) == ("2026-05-01", "2026-05-03")


SPIELORT = ObjectId("6890a1b2c3d4e5f607460061")


@pytest.mark.parametrize(
    ("today", "request_on", "stand_in_enterable"),
    [pytest.param("2026-04-27", "2026-05-11", False, id="weeks ahead"), pytest.param("2026-06-01", None, True, id="on the day")],
)
async def test_the_read_serves_the_day_the_pass_first_asks_and_whether_the_league_enters_the_referees_zusage(
    mongo_replica_set_url: str, today: str, request_on: str | None, stand_in_enterable: bool
):
    """A match on 1 June is first asked about 21 days before it, on 11 May; on its day no pass asks, so the league enters the Zusage."""

    spiel = {
        **_spiel(spielort={"spielort_id": SPIELORT, "mietpreis": 40}, schiedsrichter={"schiedsrichter_id": SCHIEDSRICHTER, "payment": 20}),
        "date": "2026-06-01",
    }

    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON_ID, "active"))
        await database[Collection.SPIELORTE].insert_one(documents.spielort_document(SPIELORT, "Halle Ost"))
        await database[Collection.SPIELE].insert_one(spiel)
        await database[Collection.SAISON_TEAMS].insert_many(
            [documents.saison_team_document(SAISON_ID, HOME, "Alpha", "ALP"), documents.saison_team_document(SAISON_ID, AWAY, "Beta", "BET")]
        )
        editor = await _editor_read(database, spiel["_id"], now=clock.german_instant(today, "12:00:00"))

    assert (editor.request_on, editor.stand_in_enterable) == (request_on, stand_in_enterable)


REPLACED = ObjectId("6890a1b2c3d4e5f607460005")
LINA, OLE, MIA, TOM = (ObjectId(f"6890a1b2c3d4e5f6074600{n:02d}") for n in (11, 12, 13, 14))


async def test_each_side_counts_this_spiels_aufstellung_of_the_team_it_fields_now(mongo_replica_set_url: str):
    """Both sides stored, the home club's line-up of another fixture last; an open away slot; only the replaced club's line-up stored."""

    def fixture(spiel_nr: int, team2: ObjectId | None) -> dict[str, Any]:
        return documents.spiel_document(
            spiel_id=ObjectId(f"6890a1b2c3d4e5f6074600{50 + spiel_nr:02d}"),
            saison_id=SAISON_ID,
            spiel_nr=spiel_nr,
            spieltag_id=ObjectId("6890a1b2c3d4e5f607460031"),
            team1={"team_id": HOME, "tore": None},
            team2=None if team2 is None else {"team_id": team2, "tore": None},
        )

    both, elsewhere, open_slot, replaced = fixture(1, AWAY), fixture(2, REPLACED), fixture(3, None), fixture(4, AWAY)

    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON_ID, "active"))
        await database[Collection.SPIELE].insert_many([both, elsewhere, open_slot, replaced])
        await database[Collection.SAISON_TEAMS].insert_many(
            [
                documents.saison_team_document(SAISON_ID, HOME, "Alpha", "ALP"),
                documents.saison_team_document(SAISON_ID, AWAY, "Beta", "BET"),
                documents.saison_team_document(SAISON_ID, REPLACED, "Gamma", "GAM"),
            ]
        )
        await database[Collection.AUFSTELLUNGEN].insert_many(
            [
                documents.aufstellung_document(both, HOME, starters=[LINA, OLE], bench=[MIA]),
                documents.aufstellung_document(both, AWAY, starters=[TOM], bench=[OLE]),
                documents.aufstellung_document(open_slot, HOME, starters=[LINA]),
                # Keyed by its club, so it stands on the fixture though no side fields that club any more.
                documents.aufstellung_document(replaced, REPLACED, starters=[TOM]),
                # Stored last, so a read not keyed by the fixture keeps it for the home club.
                documents.aufstellung_document(elsewhere, HOME, bench=[MIA, TOM]),
            ]
        )
        fielded, open_answer, replaced_answer = [
            (await _editor_read(database, spiel["_id"], now=clock.now())).aufstellungen for spiel in (both, open_slot, replaced)
        ]

    assert fielded == FLSpielEditorAufstellungen(
        team1=FLAufstellungSummary(count=3, starters=2), team2=FLAufstellungSummary(count=2, starters=1)
    )
    assert open_answer == FLSpielEditorAufstellungen(team1=FLAufstellungSummary(count=1, starters=1), team2=None)
    assert replaced_answer == FLSpielEditorAufstellungen(team1=None, team2=None)


ZETA, OESTERBERG = (ObjectId(f"6890a1b2c3d4e5f6074600{n:02d}") for n in (3, 4))


async def test_a_knockout_spiel_offers_every_team_of_the_saison_in_german_order_judged_by_its_austritt(mongo_replica_set_url: str):
    """„Österberg“ sorts before „Zeta“, and a club gone before the match is fieldable only where it already stands on a side."""

    junctions = [
        documents.saison_team_document(SAISON_ID, ZETA, "Zeta", "ZET"),
        documents.saison_team_document(
            SAISON_ID, OESTERBERG, "Österberg", "OES", austritt={"type": "rueckzug", "reason": "Schulwechsel", "date": "2026-04-01"}
        ),
    ]

    answer = await _read(mongo_replica_set_url, _spiel(saison_phase="halbfinale"), junctions=junctions)

    assert answer.teams is not None
    assert [(team.id, team.name, team.shorthand, team.on_spieltag, team.fieldable) for team in answer.teams] == [
        (HOME, "Alpha", "ALP", False, True),
        (AWAY, "Beta", "BET", False, True),
        (OESTERBERG, "Österberg", "OES", False, False),
        (ZETA, "Zeta", "ZET", False, True),
    ]


async def test_a_standing_vorschlag_serves_its_row_as_the_uebersicht_does(mongo_replica_set_url: str):
    """An id served otherwise than the Übersicht serves it sends an act to another row."""

    spiel = _spiel(schiedsrichter={"schiedsrichter_id": SCHIEDSRICHTER, "payment": 20})
    vorschlag = {"date": "2026-05-09", "time": "16:00:00"}
    declined = {"kind": "declined", "at": "2026-04-21", "by": {"kind": "kontakt", "seat": "trainer"}, "vorschlag": vorschlag, "reason": None}
    proposing = documents.spielbestaetigung_document(
        spiel, party={"kind": "team", "team_id": AWAY}, deadline="2026-04-29", asked_at=ASKED, answer=declined
    )
    rows = [
        proposing,
        documents.spielbestaetigung_document(
            spiel, party={"kind": "team", "team_id": HOME}, deadline="2026-04-29", asked_at=ASKED, answer=AGREED
        ),
        documents.spielbestaetigung_document(
            spiel, party={"kind": "schiedsrichter", "schiedsrichter_id": SCHIEDSRICHTER}, deadline="2026-04-29", asked_at=ASKED
        ),
    ]
    now = clock.german_instant("2026-04-27", "12:00:00")

    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON_ID, "active"))
        await database[Collection.SPIELE].insert_one(spiel)
        await database[Collection.SAISON_TEAMS].insert_many(
            [
                documents.saison_team_document(SAISON_ID, HOME, "Alpha", "ALP"),
                documents.saison_team_document(SAISON_ID, AWAY, "Beta", "BET"),
            ]
        )
        await database[Collection.SCHIEDSRICHTER].insert_one(
            documents.schiedsrichter_document(
                SCHIEDSRICHTER, email="anna.koerner@example.com", name="Anna Körner", default_payment=20, einwilligung=None
            )
        )
        await database[Collection.SPIELBESTAETIGUNGEN].insert_many(rows)

        editor = await _editor_read(database, spiel["_id"], now=now)
        (saison,) = await aggregate_many_from_db(
            collection=database[Collection.SAISONS], pipeline=build_overview_pipeline(saison_id=SAISON_ID, today=clock.german_day(now))
        )
        spiele = FLSpielJoinedInternalListAdapter.validate_python(saison[SPIELE_AS])
        overview = overview_of(read=saison, spiele=spiele, faults=[], now=now)

    (uebersicht,) = [row for card in overview.cards for row in card.rows if isinstance(row, FLOverviewVorschlagRow)]
    served = {_party_id(row): row for row in editor.spielbestaetigungen}

    assert (served[AWAY].id, served[AWAY].vorschlag_open) == (uebersicht.spielbestaetigung_id, uebersicht.vorschlag)
    assert served[AWAY].id == proposing["_id"]
    # Both clubs have answered, so the referee's row alone takes an answer.
    assert {party: (row.vorschlag_open is not None, row.enterable) for party, row in served.items()} == {
        AWAY: (True, False),
        HOME: (False, False),
        SCHIEDSRICHTER: (False, True),
    }


async def test_a_live_schiedsrichter_holding_no_fee_yet_is_offered_without_one(mongo_replica_set_url: str):
    """A club's entry holds no fee until an administrator's first save; read as a fee, it would stop every fixture's editor opening."""

    spiel = _spiel()

    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON_ID, "active"))
        await database[Collection.SPIELE].insert_one(spiel)
        await database[Collection.SAISON_TEAMS].insert_many(
            [documents.saison_team_document(SAISON_ID, HOME, "Alpha", "ALP"), documents.saison_team_document(SAISON_ID, AWAY, "Beta", "BET")]
        )
        await database[Collection.SCHIEDSRICHTER].insert_one(
            documents.schiedsrichter_document(
                SCHIEDSRICHTER, email="neu.eingetragen@example.com", name=None, default_payment=None, einwilligung=None
            )
        )
        editor = await _editor_read(database, spiel["_id"], now=clock.now())

    assert [(entry.id, entry.name, entry.default_payment) for entry in editor.schiedsrichter] == [
        (SCHIEDSRICHTER, "neu.eingetragen@example.com", None)
    ]


async def _booking_refused(judged: Awaitable[Any]) -> tuple[str, dict[str, Any]] | None:
    """The code and bounds the save's judgement refuses the referee's box with, or `None` where it passes."""

    try:
        await judged
    except FieldRefusal as refusal:
        (fault,) = (fault for fault in refusal.faults if fault.path == ("schiedsrichter", "schiedsrichter_id"))
        return fault.code, dict(fault.bounds)

    return None


# Read and judged on 27 April, the match on 2 May, which the save below moves to 3 May.
JUDGED_AT = clock.german_instant("2026-04-27", "12:00:00")
MOVED_TO = "2026-05-03"
SCHEIN_VALID = "2027-06-30"


@pytest.mark.parametrize(
    ("record", "served", "code", "bounds"),
    [
        pytest.param({"inactive_since": "2026-04-20"}, {"reason": "retired"}, Code.BOOKING_UNKNOWN_RESOURCE, {}, id="retired"),
        pytest.param({"einwilligung": None}, {"reason": "unconfirmed"}, Code.BOOKING_UNCONFIRMED_SCHIEDSRICHTER, {}, id="unconfirmed"),
        pytest.param({"schein_expires_on": None}, {"reason": "without_schein"}, Code.BOOKING_WITHOUT_SCHEIN, {}, id="never-seen"),
        pytest.param({"schein_expires_on": "2026-04-26"}, {"reason": "without_schein"}, Code.BOOKING_WITHOUT_SCHEIN, {}, id="ended"),
        pytest.param(
            {"schein_expires_on": "2026-05-01"},
            {"reason": "schein_expires", "schein_expires_on": "2026-05-01"},
            Code.BOOKING_SCHEIN_EXPIRES,
            {"valid_until": "2026-05-01"},
            id="ends-before-the-day",
        ),
        pytest.param({"team_id": HOME}, {"reason": "own_team"}, Code.BOOKING_OWN_TEAM, {}, id="own-team"),
        pytest.param({}, None, None, {}, id="bookable"),
    ],
)
async def test_the_picker_serves_the_reason_the_save_refuses_a_booking_for(
    mongo_replica_set_url: str, record: dict[str, Any], served: dict[str, Any] | None, code: Code | None, bounds: dict[str, Any]
):
    """The offer and the refusal read one judgement: a referee the picker offers is one the save books, and a greyed one it refuses."""

    spiel = _spiel(schiedsrichter={"schiedsrichter_id": SCHIEDSRICHTER, "payment": 20})
    schiedsrichter = documents.confirmed_schiedsrichter_document(
        SCHIEDSRICHTER, "pfiff@example.com", "Rita Pfiff", confirmed_at="2026-03-01", **{"schein_expires_on": SCHEIN_VALID, **record}
    )

    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (client, database):
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON_ID, "active"))
        await database[Collection.SPIELE].insert_one(spiel)
        await database[Collection.SAISON_TEAMS].insert_many(
            [documents.saison_team_document(SAISON_ID, HOME, "Alpha", "ALP"), documents.saison_team_document(SAISON_ID, AWAY, "Beta", "BET")]
        )
        await database[Collection.SCHIEDSRICHTER].insert_one(schiedsrichter)
        editor = await _editor_read(database, spiel["_id"], now=JUDGED_AT)
        # The save moving the match a day keeps the referee and judges the booking again, as a fresh booking is judged.
        payload = FLPatchSpielDataPayload.model_validate(spiel_patch_body(spiel, date=MOVED_TO))
        async with client.start_session(snapshot=True) as session:
            refused = await _booking_refused(
                preview_spiel_save(
                    spiel_id=spiel["_id"], payload=payload, collections=save_collections(database), now=JUDGED_AT, session=session
                )
            )

    (offered,) = editor.schiedsrichter
    assert (None if offered.refusal is None else offered.refusal.model_dump()) == served
    assert refused == (None if code is None else (code, bounds))


async def test_everyone_of_the_spiel_without_the_media_consent_is_named(mongo_replica_set_url: str):
    """A pupil left off this list is shown in public against their word, and only they would notice."""

    spiel = _spiel(schiedsrichter={"schiedsrichter_id": SCHIEDSRICHTER, "payment": 20})
    # The trainer holds a second seat, so the block names one person twice.
    trainer = documents.kontaktperson_document("Tarek", last_name="Trainer", confirmed_at="2026-03-21")
    kontakte = documents.kontakte_document(trainer=trainer, ansprechperson=trainer, trainer_is_also="ansprechperson")

    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON_ID, "active"))
        await database[Collection.SPIELE].insert_one(spiel)
        await database[Collection.SAISON_TEAMS].insert_many(
            [
                documents.saison_team_document(SAISON_ID, HOME, "Alpha", "ALP"),
                documents.saison_team_document(SAISON_ID, AWAY, "Beta", "BET", kontakte=kontakte),
            ]
        )
        await database[Collection.SPIELER].insert_many(
            [
                documents.spieler_document(OLE, "Ole", "Ohne"),
                documents.spieler_document(MIA, "Mia", "Mit", einwilligung={**documents.EINWILLIGUNG, "media": True}),
            ]
        )
        await database[Collection.SAISON_SPIELER].insert_many(
            [
                # Taken out of the squad, and still in a picture of a match played before.
                documents.saison_spieler_document(OLE, SAISON_ID, HOME, inactive_since="2026-04-20"),
                documents.saison_spieler_document(MIA, SAISON_ID, HOME),
            ]
        )
        await database[Collection.SCHIEDSRICHTER].insert_one(
            documents.schiedsrichter_document(
                SCHIEDSRICHTER, email="anna.koerner@example.com", name="Anna Körner", default_payment=20, einwilligung=None
            )
        )
        editor = await _editor_read(database, spiel["_id"], now=clock.now())

    assert editor.without_einwilligung == ["Ole Ohne", "Tarek Trainer", "Anna Körner"]


async def test_the_spielbericht_serves_its_cards_by_pupil_and_its_remarks(mongo_replica_set_url: str):
    """An administrator answering a school about a red card needs the card, its pupil and the referee's remarks."""

    spiel = _spiel()
    remarks = "Rot nach Tätlichkeit, die Partie lief danach ruhig."
    bericht = documents.bericht_document(
        scorers=[{"side": "team1", "spieler_id": LINA, "minute": "23", "eigentor": False}],
        cards=[{"side": "team2", "spieler_id": MIA, "minute": "61", "colour": "rot"}],
        remarks=remarks,
        sides=documents.spielbericht_sides(spiel),
    )

    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON_ID, "active"))
        await database[Collection.SPIELE].insert_one(spiel)
        await database[Collection.SAISON_TEAMS].insert_many(
            [documents.saison_team_document(SAISON_ID, HOME, "Alpha", "ALP"), documents.saison_team_document(SAISON_ID, AWAY, "Beta", "BET")]
        )
        await database[Collection.SPIELER].insert_many(
            [documents.spieler_document(LINA, "Lina", "Lang"), documents.spieler_document(MIA, "Mia", "Mit")]
        )
        await database[Collection.SPIELBERICHTE].insert_one(documents.spielbericht_document(spiel, bericht=bericht))
        editor = await _editor_read(database, spiel["_id"], now=clock.now())

    assert editor.spielbericht is not None
    served = editor.spielbericht
    # The card's pupil is named though no goal names her: a card naming nobody reads as an unknown player.
    assert (
        [(card.side, card.spieler_id, card.minute, card.colour) for card in served.cards],
        served.remarks,
        {person.spieler_id: (person.first_name, person.last_name) for person in served.named},
    ) == ([("team2", MIA, "61", "rot")], remarks, {LINA: ("Lina", "Lang"), MIA: ("Mia", "Mit")})


async def test_a_report_naming_a_replaced_club_serves_its_moved_side_on_a_match_the_league_declared_lost(mongo_replica_set_url: str):
    """The award reads ahead of the moved side, so only the side served keeps the page from listing the replaced club's entries."""

    spiel = {
        **_spiel(ergebnis="0:3", sonderereignis="spielverlust_team1"),
        "team1": {"team_id": HOME, "tore": 0},
        "team2": {"team_id": AWAY, "tore": 3},
    }
    bericht = documents.bericht_document(sides={"team1": HOME, "team2": REPLACED})

    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON_ID, "active"))
        await database[Collection.SPIELE].insert_one(spiel)
        await database[Collection.SAISON_TEAMS].insert_many(
            [documents.saison_team_document(SAISON_ID, HOME, "Alpha", "ALP"), documents.saison_team_document(SAISON_ID, AWAY, "Beta", "BET")]
        )
        await database[Collection.SPIELBERICHTE].insert_one(documents.spielbericht_document(spiel, bericht=bericht))
        editor = await _editor_read(database, spiel["_id"], now=clock.now())

    assert editor.spielbericht is not None
    assert (editor.spielbericht.state, editor.spielbericht.sides_changed) == ("awarded", ["team2"])
