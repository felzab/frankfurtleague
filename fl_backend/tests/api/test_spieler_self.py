from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from httpx2 import AsyncClient, Response
from pymongo.asynchronous.database import AsyncDatabase

from app.api.spieler.admin_router import get_spieler_saison
from app.api.spieler.schemas import FLPatchSpielerSaisonPayload
from app.core.codes import Code
from app.core.collections import Collection
from app.shared.einwilligung_evidence import EVIDENCE, evidence_state_of
from tests.app_client import app_client, app_under_test
from tests.config import ADMIN_KEY, grants_for_the_suite
from tests.database import a_clean_database
from tests.documents import (
    SPIELER_TEXT_VERSIONS,
    aufstellung_document,
    bericht_document,
    own_einwilligung_document,
    picture_document,
    saison_document,
    saison_spieler_document,
    saison_team_document,
    spiel_document,
    spielbericht_document,
    spielbericht_sides,
    spieler_document,
    spieltag_document,
    team_document,
)
from tests.handles import wired
from tests.session_headers import StampedHeaders
from tests.stored import the_row
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_spieler_self_test")

PATCH_PATH = "/api/spieler/self/einwilligung"
# The account page's read, which serves the consent and the evidence a press echoes.
ACCOUNT_PATH = "/api/account/einwilligungen"

NOW = datetime(2026, 10, 3, 12, 0, tzinfo=ZoneInfo("Europe/Berlin"))

PAST_SAISON = "2025"
ACTIVE_SAISON = "2026"

# Stored folded, as every pupil row stores its address.
IDENTIFIER = "ortrud.zwiebelmayer@schule.example.org"
BYSTANDER = "baldur.krautzberger@example.com"
NOBODY = "niemand@schule.example.org"
# The administrator saving the Spieler editor.
EDITOR = "admin@frankfurtleague.de"

# The pupil's club A above B: a join over `uniq_aufstellung_spiel_id_team_id` meets a fixture's two line-ups B's first,
# so a read taking the fixture's first line-up rather than its club's reads B's.
TEAM_A_OID = ObjectId("6890a1b2c3d4e5f607840002")
TEAM_B_OID = ObjectId("6890a1b2c3d4e5f607840001")
PUPIL_OID = ObjectId("6890a1b2c3d4e5f607840011")
BYSTANDER_OID = ObjectId("6890a1b2c3d4e5f607840019")

# The name each season row was entered under, apart from the club's current one, so serving the
# club's own would be observable.
ROW_NAME_A_PAST = "Helmholtz"
ROW_NAME_A_ACTIVE = "Helmholtz-Gymnasium"
TEAM_NAME_A_NOW = "Helmholtzschule Frankfurt"
ROW_NAME_B = "Lessing"

ADULT_BIRTHDATE = "2000-05-09"

# A fixture the pupil's team plays this season: the document a consent verdict would be denormalised onto.
SPIEL = spiel_document(
    spiel_id=ObjectId("6890a1b2c3d4e5f607840041"),
    saison_id=ACTIVE_SAISON,
    spiel_nr=1,
    spieltag_id=ObjectId("6890a1b2c3d4e5f607840042"),
    team1={"team_id": TEAM_A_OID, "tore": None},
    team2={"team_id": TEAM_B_OID, "tore": None},
)

# `NOW` in UTC, as evidence spells its instant.
NOW_UTC = "2026-10-03T10:00:00+00:00"

# The evidence the record already carries: the scope granted on the account page, the media answer
# at the confirmation. Two acts, so a press is seen to restamp the choice it moves and no other.
EARLIER_EVIDENCE = {
    "scope": {"at": "2026-09-20T17:30:00+00:00", "text_version": SPIELER_TEXT_VERSIONS["scope"]},
    "media": {"at": "2026-09-02T08:00:00+00:00", "text_version": SPIELER_TEXT_VERSIONS["media"]},
}


# The instant each seeded record's own confirmation was pressed.
CONFIRMED_AT = "2026-09-02T08:00:00+00:00"


def _einwilligung(**fields: Any) -> dict[str, Any]:
    return own_einwilligung_document(text_versions=SPIELER_TEXT_VERSIONS, confirmed_at="2026-09-02", at=CONFIRMED_AT, **fields)


# What a page served that record echoes.
EARLIER_STATE = evidence_state_of(blocks=[{**_einwilligung(), EVIDENCE: EARLIER_EVIDENCE}])


def _block(einwilligung: dict[str, Any]) -> dict[str, Any]:
    """The block without its evidence, which the cases on a press assert by themselves."""

    return {key: value for key, value in einwilligung.items() if key != EVIDENCE}


def _payload(*, scope: str = "kader_public", media: bool = False, state: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """A press from a page served the record as the suite seeds it, unless `state` says otherwise."""

    return {
        "scope": scope,
        "media": media,
        "text_versions": dict(SPIELER_TEXT_VERSIONS),
        "evidence_state": dict(state) if state is not None else evidence_state_of(blocks=[_einwilligung()]),
    }


def _person(email: str) -> StampedHeaders:
    return StampedHeaders(email, ADMIN_KEY, lane="person")


async def _seed(database: AsyncDatabase) -> None:
    await database[Collection.SAISONS].insert_many([saison_document(PAST_SAISON, "past"), saison_document(ACTIVE_SAISON, "active")])
    await database[Collection.TEAMS].insert_many(
        [team_document(TEAM_A_OID, TEAM_NAME_A_NOW, "HEX"), team_document(TEAM_B_OID, ROW_NAME_B, "LEX")]
    )
    await database[Collection.SAISON_TEAMS].insert_many(
        [
            saison_team_document(PAST_SAISON, TEAM_A_OID, ROW_NAME_A_PAST, "HEX"),
            saison_team_document(ACTIVE_SAISON, TEAM_A_OID, ROW_NAME_A_ACTIVE, "HEX"),
            saison_team_document(ACTIVE_SAISON, TEAM_B_OID, ROW_NAME_B, "LEX"),
        ]
    )

    def pupil(oid: ObjectId, first_name: str, last_name: str, email: str, **fields: Any) -> dict[str, Any]:
        return spieler_document(
            oid, first_name, last_name, email=email, **{"birth_date": ADULT_BIRTHDATE, "einwilligung": _einwilligung(), **fields}
        )

    await database[Collection.SPIELER].insert_many(
        [
            pupil(PUPIL_OID, "Ortrud", "Zwiebelmayer", IDENTIFIER),
            pupil(BYSTANDER_OID, "Baldur", "Krautzberger", BYSTANDER),
        ]
    )
    await database[Collection.SPIELE].insert_one(dict(SPIEL))
    await database[Collection.SAISON_SPIELER].insert_many(
        [
            saison_spieler_document(PUPIL_OID, PAST_SAISON, TEAM_A_OID, nummer="7", inactive_since="2025-06-30"),
            saison_spieler_document(PUPIL_OID, ACTIVE_SAISON, TEAM_A_OID, nummer="07", rolle="kapitaen", is_nachnominiert=True),
            saison_spieler_document(BYSTANDER_OID, ACTIVE_SAISON, TEAM_B_OID, nummer="9"),
        ]
    )


@asynccontextmanager
async def served(url: str) -> AsyncGenerator[tuple[AsyncClient, AsyncDatabase]]:
    """A freshly seeded database, served on the clock `NOW` reads."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (_client, database):
        await _seed(database)
        async with app_client(url, app=app_under_test(DATABASE_NAME), now=NOW) as http:
            yield http, database


async def _records(database: AsyncDatabase) -> dict[Any, Any]:
    return {row["_id"]: row async for row in database[Collection.SPIELER].find({}, {"einwilligung": 1})}


async def _press(
    http: AsyncClient, database: AsyncDatabase, email: str, payload: dict[str, Any]
) -> tuple[Response, dict[Any, Any], dict[Any, Any], list[Any]]:
    """One PATCH, with the records as they stood before it and after it, and every fixture as it stands after it."""

    stored = await _records(database)
    response = await http.patch(PATCH_PATH, json=payload, headers=_person(email))
    return response, stored, await _records(database), await database[Collection.SPIELE].find({}).to_list()


SAISONS_PATH = "/api/spieler/self/saisons"
# The two matchdays of the active season's group phase.
SPIELTAG_1_OID = SPIEL["spieltag_id"]
SPIELTAG_2_OID = ObjectId("6890a1b2c3d4e5f607840043")


def _saison_path(saison_id: str) -> str:
    return f"/api/spieler/self/saisons/{saison_id}"


def _team_spiel(spiel_nr: int, team1: ObjectId, team2: ObjectId | None, *, spieltag_id: ObjectId = SPIELTAG_2_OID) -> dict[str, Any]:
    return spiel_document(
        spiel_id=ObjectId(f"6890a1b2c3d4e5f6078400{50 + spiel_nr}"),
        saison_id=ACTIVE_SAISON,
        spiel_nr=spiel_nr,
        spieltag_id=spieltag_id,
        team1={"team_id": team1, "tore": None},
        team2=None if team2 is None else {"team_id": team2, "tore": None},
    )


# Club A's fixtures beside the seeded first, each placing the pupil apart in A's line-up: benched, unnamed, none stored.
BENCHED, UNNAMED, NONE_STORED = (
    _team_spiel(2, TEAM_B_OID, TEAM_A_OID),
    _team_spiel(3, TEAM_A_OID, TEAM_B_OID),
    _team_spiel(4, TEAM_B_OID, TEAM_A_OID),
)
# Club B's alone, its other side still empty.
NOT_THE_TEAMS = _team_spiel(5, TEAM_B_OID, None)


async def _seed_the_saison(database: AsyncDatabase) -> None:
    """The matchdays and the fixtures the one-season read serves, with the line-ups it reads `starts` off."""

    await database[Collection.SPIELTAGE].insert_many(
        [spieltag_document(oid, ACTIVE_SAISON, position) for oid, position in ((SPIELTAG_1_OID, 1), (SPIELTAG_2_OID, 2))]
    )
    await database[Collection.SPIELE].insert_many([BENCHED, UNNAMED, NONE_STORED, NOT_THE_TEAMS])
    await database[Collection.AUFSTELLUNGEN].insert_many(
        [
            aufstellung_document(SPIEL, TEAM_A_OID, starters=[PUPIL_OID]),
            aufstellung_document(BENCHED, TEAM_A_OID, bench=[PUPIL_OID]),
            # The other club's line-up for the same fixture, starting the pupil, so a read keyed by the fixture alone shows.
            aufstellung_document(BENCHED, TEAM_B_OID, starters=[PUPIL_OID]),
            aufstellung_document(UNNAMED, TEAM_A_OID, starters=[BYSTANDER_OID]),
        ]
    )


@pytest.mark.db
class TestTheOwnSaisons:
    @pytest.mark.parametrize("path", [SAISONS_PATH, _saison_path(ACTIVE_SAISON)], ids=["saisons", "saison"])
    async def test_an_address_holding_no_record_is_refused(self, mongo_replica_set_url: str, path: str):
        async with served(mongo_replica_set_url) as (http, _):
            response = await http.get(path, headers=_person(NOBODY))

        assert (response.status_code, response.json()["error_code"]) == (403, Code.ROLE_NOT_HELD)


@pytest.mark.db
class TestTheOwnSaison:
    async def test_the_row_and_the_teams_spiele_each_with_where_its_aufstellung_puts_the_pupil(self, mongo_replica_set_url: str):
        async with served(mongo_replica_set_url) as (http, database):
            await _seed_the_saison(database)
            response = await http.get(_saison_path(ACTIVE_SAISON), headers=_person(IDENTIFIER))

        assert response.status_code == 200, response.text
        body = response.json()
        assert (body["kader"]["team_name"], body["kader"]["nummer"], body["kader"]["rolle"]) == (ROW_NAME_A_ACTIVE, "07", "kapitaen")
        assert [
            (spiel["spiel_nr"], spiel["spieltag_position"], spiel["count_spieltage_in_phase"], spiel["starts"]) for spiel in body["spiele"]
        ] == [
            (1, 1, 2, True),
            (2, 2, 2, False),
            (3, 2, 2, None),
            (4, 2, 2, None),
        ]


# A third club, which the pupil's first club, B, played before the pupil moved to A, the club their row names now.
TEAM_C_OID = ObjectId("6890a1b2c3d4e5f607840003")


def _played(spiel_nr: int, team1: tuple[ObjectId, int], team2: tuple[ObjectId, int]) -> dict[str, Any]:
    return spiel_document(
        spiel_id=ObjectId(f"6890a1b2c3d4e5f6078400{50 + spiel_nr}"),
        saison_id=ACTIVE_SAISON,
        spiel_nr=spiel_nr,
        spieltag_id=SPIELTAG_1_OID,
        team1={"team_id": team1[0], "tore": team1[1]},
        team2={"team_id": team2[0], "tore": team2[1]},
        ergebnis=f"{team1[1]}:{team2[1]}",
    )


FOR_THE_FIRST_CLUB = _played(6, (TEAM_B_OID, 2), (TEAM_C_OID, 0))
BEFORE_THE_MOVE = _played(7, (TEAM_A_OID, 1), (TEAM_C_OID, 1))
TO_COME = _team_spiel(8, TEAM_C_OID, TEAM_A_OID)


async def _seed_a_move(database: AsyncDatabase) -> None:
    """The pupil's season after moving from B to A: B's played match naming them, and A's earlier one and next one."""

    await database[Collection.TEAMS].insert_one(team_document(TEAM_C_OID, "Goethe", "GOX"))
    await database[Collection.SAISON_TEAMS].insert_one(saison_team_document(ACTIVE_SAISON, TEAM_C_OID, "Goethe", "GOX"))
    await database[Collection.SPIELTAGE].insert_many(
        [spieltag_document(oid, ACTIVE_SAISON, position) for oid, position in ((SPIELTAG_1_OID, 1), (SPIELTAG_2_OID, 2))]
    )
    await database[Collection.SPIELE].insert_many([FOR_THE_FIRST_CLUB, BEFORE_THE_MOVE, TO_COME])
    await database[Collection.AUFSTELLUNGEN].insert_many(
        [
            aufstellung_document(FOR_THE_FIRST_CLUB, TEAM_B_OID, starters=[PUPIL_OID]),
            aufstellung_document(BEFORE_THE_MOVE, TEAM_A_OID, starters=[BYSTANDER_OID]),
        ]
    )


@pytest.mark.db
class TestAPupilWhoChangedClub:
    async def test_the_first_clubs_played_match_naming_them_stays_and_the_new_clubs_earlier_one_is_not_theirs(self, mongo_replica_set_url: str):
        """Read by club alone, the overview drops the match the pupil played and lists one played before they joined."""

        async with served(mongo_replica_set_url) as (http, database):
            await _seed_a_move(database)
            response = await http.get(_saison_path(ACTIVE_SAISON), headers=_person(IDENTIFIER))

        assert response.status_code == 200, response.text
        # The seeded first fixture and the eighth are A's to come; the sixth is B's, which they started for.
        assert [(spiel["spiel_nr"], spiel["starts"]) for spiel in response.json()["spiele"]] == [(1, None), (6, True), (8, None)]

    async def test_a_pupil_taken_out_keeps_the_match_they_played_and_no_match_still_to_come(self, mongo_replica_set_url: str):
        """The club's next matches under „Ausgetragen“ read as ones the pupil still has."""

        async with served(mongo_replica_set_url) as (http, database):
            await _seed_a_move(database)
            await database[Collection.SAISON_SPIELER].update_one(
                {"spieler_id": PUPIL_OID, "saison_id": ACTIVE_SAISON}, {"$set": {"inactive_since": "2026-10-01"}}
            )
            response = await http.get(_saison_path(ACTIVE_SAISON), headers=_person(IDENTIFIER))

        assert response.status_code == 200, response.text
        assert [(spiel["spiel_nr"], spiel["starts"]) for spiel in response.json()["spiele"]] == [(6, True)]

    async def test_their_goals_of_the_saison_count_the_first_clubs_adopted_report(self, mongo_replica_set_url: str):
        """Counted as the Torschützen count, over every club they played for: their own goal and another pupil's count nothing."""

        bericht = bericht_document(
            sides=spielbericht_sides(FOR_THE_FIRST_CLUB),
            ergebnis_vorschlag={"team1_tore": 2, "team2_tore": 0, "elfmeterschiessen": None, "sonderereignis": None},
            scorers=[
                {"side": "team1", "spieler_id": PUPIL_OID, "minute": "12", "eigentor": False},
                {"side": "team1", "spieler_id": PUPIL_OID, "minute": "70", "eigentor": False},
                {"side": "team2", "spieler_id": PUPIL_OID, "minute": "80", "eigentor": True},
                {"side": "team1", "spieler_id": BYSTANDER_OID, "minute": "88", "eigentor": False},
            ],
            adopted=True,
        )

        async with served(mongo_replica_set_url) as (http, database):
            await _seed_a_move(database)
            await database[Collection.SPIELBERICHTE].insert_one(spielbericht_document(FOR_THE_FIRST_CLUB, bericht=bericht))
            response = await http.get(_saison_path(ACTIVE_SAISON), headers=_person(IDENTIFIER))

        assert response.status_code == 200, response.text
        assert response.json()["kader"]["tore"] == 2


@pytest.mark.db
class TestTheTwoChoices:
    async def test_moving_the_scope_moves_this_record_alone_and_leaves_the_media_answer(self, mongo_replica_set_url: str):
        """With the next case, the pair that goes red the day the handler writes the payload wholesale."""

        async with served(mongo_replica_set_url) as (http, database):
            response, before, after, spiele = await _press(http, database, IDENTIFIER, _payload(scope="internal"))

        assert response.status_code == 204, response.text
        assert _block(after[PUPIL_OID]["einwilligung"]) == {**_block(before[PUPIL_OID]["einwilligung"]), "scope": "internal"}
        assert {key: value for key, value in after.items() if key != PUPIL_OID} == {
            key: value for key, value in before.items() if key != PUPIL_OID
        }
        # No copy of the verdict on any fixture, the seeded one held byte for byte.
        assert spiele == [SPIEL]

    async def test_moving_the_media_answer_leaves_the_scope_and_the_confirmation(self, mongo_replica_set_url: str):
        """The confirmation day is what the panel and the publication mask read."""

        async with served(mongo_replica_set_url) as (http, database):
            response, before, after, _ = await _press(http, database, IDENTIFIER, _payload(media=True))

        assert response.status_code == 204, response.text
        assert _block(after[PUPIL_OID]["einwilligung"]) == {**_block(before[PUPIL_OID]["einwilligung"]), "media": True}


@pytest.mark.db
class TestAnEditorReadBeforeThePress:
    async def test_the_editors_save_lands_and_the_press_stands(self, mongo_replica_set_url: str):
        """The press moves no field the Spieler editor saves, so a count it raised would refuse that editor's next save for nothing."""

        async with served(mongo_replica_set_url) as (http, database):
            read = await get_spieler_saison(spieler_id=PUPIL_OID, saison_id=ACTIVE_SAISON, **wired(get_spieler_saison, database))
            pressed = await http.patch(PATCH_PATH, json=_payload(scope="internal"), headers=_person(IDENTIFIER))
            # The editor's save as its page sends it, by an administrator the suite's grants hold, on the read's version.
            await database[Collection.GRANTS].insert_many(grants_for_the_suite())
            saved = await http.patch(
                f"/api/spieler/{PUPIL_OID}/saisons/{ACTIVE_SAISON}",
                json=FLPatchSpielerSaisonPayload(
                    first_name="Ortrun",
                    last_name="Zwiebelmayer",
                    birth_date=ADULT_BIRTHDATE,
                    nummer="07",
                    position=None,
                    stufe=None,
                    rolle="kapitaen",
                    version=read.version,
                ).model_dump(mode="json"),
                headers=StampedHeaders(EDITOR, ADMIN_KEY),
            )
            stored = await the_row(database, Collection.SPIELER, PUPIL_OID)

        assert (pressed.status_code, saved.status_code) == (204, 200), (pressed.text, saved.text)
        assert (stored["first_name"], stored["einwilligung"]["scope"]) == ("Ortrun", "internal")


@pytest.mark.db
class TestTheEvidence:
    """Each press restamps the choice it moves and no other (Art. 7(1) DSGVO)."""

    @staticmethod
    async def _earlier_evidence(database: AsyncDatabase) -> None:
        await database[Collection.SPIELER].update_one({"_id": PUPIL_OID}, {"$set": {"einwilligung.evidence": EARLIER_EVIDENCE}})

    async def test_a_withdrawal_keeps_the_grant_it_ended_and_leaves_the_other_choices_evidence(self, mongo_replica_set_url: str):
        """The case that goes red the day a write sets the block, or its evidence, whole."""

        async with served(mongo_replica_set_url) as (http, database):
            await self._earlier_evidence(database)
            response, _, after, _ = await _press(http, database, IDENTIFIER, _payload(scope="internal", state=EARLIER_STATE))

        assert response.status_code == 204, response.text
        assert after[PUPIL_OID]["einwilligung"][EVIDENCE] == {
            "scope": {"at": NOW_UTC, "text_version": SPIELER_TEXT_VERSIONS["scope"], "given_before": EARLIER_EVIDENCE["scope"]},
            "media": EARLIER_EVIDENCE["media"],
        }

    async def test_a_grant_after_a_withdrawal_is_its_own_evidence(self, mongo_replica_set_url: str):
        """Seeded with evidence, so the withdrawal names the grant it ended and the re-grant is seen to drop it."""

        async with served(mongo_replica_set_url) as (http, database):
            await self._earlier_evidence(database)
            withdrawn = await http.patch(PATCH_PATH, json=_payload(scope="internal", state=EARLIER_STATE), headers=_person(IDENTIFIER))
            between = (await _records(database))[PUPIL_OID]["einwilligung"][EVIDENCE]["scope"]
            served_state = (await http.get(ACCOUNT_PATH, headers=_person(IDENTIFIER))).json()["spieler"]["evidence_state"]
            granted = await http.patch(PATCH_PATH, json=_payload(scope="kader_public", state=served_state), headers=_person(IDENTIFIER))
            after = await _records(database)

        assert (withdrawn.status_code, granted.status_code) == (204, 204), granted.text
        assert between["given_before"] == EARLIER_EVIDENCE["scope"], "the withdrawal named no earlier grant, so this case proves nothing"
        # Bounded at one act per choice: the grant standing drops the withdrawal's earlier grant.
        assert after[PUPIL_OID]["einwilligung"][EVIDENCE] == {
            "scope": {"at": NOW_UTC, "text_version": SPIELER_TEXT_VERSIONS["scope"]},
            "media": EARLIER_EVIDENCE["media"],
        }
        assert _block(after[PUPIL_OID]["einwilligung"]) == _block(_einwilligung())

    async def test_a_press_moving_nothing_restamps_nothing(self, mongo_replica_set_url: str):
        async with served(mongo_replica_set_url) as (http, database):
            await self._earlier_evidence(database)
            response, _, after, _ = await _press(http, database, IDENTIFIER, _payload(state=EARLIER_STATE))

        assert response.status_code == 204, response.text
        assert after[PUPIL_OID]["einwilligung"][EVIDENCE] == EARLIER_EVIDENCE


@pytest.mark.db
class TestAStalePage:
    """`choices_stale`: a press answers the evidence its page was served, or is refused and writes nothing."""

    async def test_a_page_served_before_a_withdrawal_elsewhere_cannot_re_grant_it(self, mongo_replica_set_url: str):
        """Two tabs: the second withdraws the media consent, then the first, still showing it on, narrows the scope."""

        async with served(mongo_replica_set_url) as (http, database):
            await database[Collection.SPIELER].update_one({"_id": PUPIL_OID}, {"$set": {"einwilligung.media": True}})
            await database[Collection.PICTURES].insert_one(picture_document("spieler", PUPIL_OID))
            first_tab = (await http.get(ACCOUNT_PATH, headers=_person(IDENTIFIER))).json()["spieler"]
            withdrawn = await http.patch(PATCH_PATH, json=_payload(media=False, state=first_tab["evidence_state"]), headers=_person(IDENTIFIER))
            photos = await database[Collection.PICTURES].count_documents({})
            before = await _records(database)
            stale = await http.patch(
                PATCH_PATH, json=_payload(scope="internal", media=True, state=first_tab["evidence_state"]), headers=_person(IDENTIFIER)
            )
            after = await _records(database)

        assert withdrawn.status_code == 204, withdrawn.text
        assert (first_tab["photo_id"] is not None, photos) == (True, 0)
        assert (stale.status_code, stale.json()["error_code"]) == (409, Code.CHOICES_STALE)
        assert after == before
        assert after[PUPIL_OID]["einwilligung"]["media"] is False

    async def test_two_acts_in_one_second_leave_no_state_a_stale_press_can_echo(self, mongo_replica_set_url: str):
        """The clock is frozen, so both acts stamp one instant: a tab served between them undoes the second unseen, but for content."""

        async with served(mongo_replica_set_url) as (http, database):
            withdrawn = await http.patch(PATCH_PATH, json=_payload(scope="internal"), headers=_person(IDENTIFIER))
            between = (await http.get(ACCOUNT_PATH, headers=_person(IDENTIFIER))).json()["spieler"]["evidence_state"]
            granted = await http.patch(PATCH_PATH, json=_payload(scope="kader_public", state=between), headers=_person(IDENTIFIER))
            before = await _records(database)
            stale = await http.patch(PATCH_PATH, json=_payload(scope="internal", state=between), headers=_person(IDENTIFIER))
            after = await _records(database)

        assert (withdrawn.status_code, granted.status_code) == (204, 204), granted.text
        assert (stale.status_code, stale.json()["error_code"]) == (409, Code.CHOICES_STALE)
        assert after == before
