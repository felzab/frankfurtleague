from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import OperationFailure

from app.api.invitations.schemas import FLInvitationMailPayload
from app.api.invitations.services import (
    InvitationRecipient,
    find_live_invitation_filter,
    owed_invitation_mails,
)
from app.api.outbox.services import enqueue_mails, final_update
from app.api.saisons.admin_router import post_invitations_mail
from app.api.teams.admin_router import delete_invitation, get_team_saison_admin, post_invitation, post_invitation_mail
from app.core.codes import Code
from app.core.collections import Collection
from app.core.exceptions import DocumentNotFoundError
from app.shared.tokens import hash_token
from tests.database import a_clean_database
from tests.documents import kontaktperson_document, rules_document, saison_document, saison_team_document, team_document
from tests.handles import wired
from tests.isolation import refused_code
from tests.outbox import MAIL_NOW
from tests.whole_database import where_held
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_invitation_test")

SAISON_ID = "2026"
TODAY = "2026-04-01"
CONFIRMED_ON = "2026-03-20"

# One per skip state, plus the team the press mails and a club the season never admitted.
TWO_SEATS = ObjectId("6890a1b2c3d4e5f607260001")
UNCONFIRMED = ObjectId("6890a1b2c3d4e5f607260002")
NO_BLOCK = ObjectId("6890a1b2c3d4e5f607260003")
ALREADY_MAILED = ObjectId("6890a1b2c3d4e5f607260004")
WITHDRAWN = ObjectId("6890a1b2c3d4e5f607260006")
NOT_ENTERED = ObjectId("6890a1b2c3d4e5f607260005")

SEEDED_INVITATION = ObjectId("6890a1b2c3d4e5f607260011")

REGISTRIERUNG: Mapping[str, Any] = {"open": True, "end": "2026-04-30"}

# A season's status and stored window in each state where a link opens on a closed registration.
TAKES_NO_REGISTRIERUNG = pytest.mark.parametrize(
    ("saison_status", "registrierung"),
    [("future", REGISTRIERUNG), ("active", {**REGISTRIERUNG, "open": False}), ("active", None)],
    ids=["planned", "paused", "no window"],
)

TEAM_NAMES = {TWO_SEATS: "Adler", UNCONFIRMED: "Bieber", NO_BLOCK: "Cronberg", ALREADY_MAILED: "Dornbusch", WITHDRAWN: "Eschborn"}

AUSTRITT: Mapping[str, Any] = {"type": "rueckzug", "reason": "Zu wenige Spieler", "date": "2026-03-25"}


def kontaktperson(first_name: str, email: str, *, confirmed_at: str | None) -> dict[str, Any]:
    return kontaktperson_document(first_name, confirmed_at=confirmed_at, email=email, phone="+49 69 90009123")


def kontakte(*, trainer: Any = None, ansprechperson: Any = None) -> dict[str, Any]:
    return {"trainer": trainer, "ansprechperson": ansprechperson, "stellvertretung": None, "trainer_is_also": None}


SEEDED_KONTAKTE: Mapping[ObjectId, Any] = {
    TWO_SEATS: kontakte(
        trainer=kontaktperson("Bramblewick", "bramblewick@example.com", confirmed_at=CONFIRMED_ON),
        ansprechperson=kontaktperson("Quillhilde", "quillhilde@example.com", confirmed_at=CONFIRMED_ON),
    ),
    UNCONFIRMED: kontakte(trainer=kontaktperson("Zorbanax", "zorbanax@example.com", confirmed_at=None)),
    NO_BLOCK: None,
    ALREADY_MAILED: kontakte(trainer=kontaktperson("Fendrick", "fendrick@example.com", confirmed_at=CONFIRMED_ON)),
    # Confirmed, so the skip below is the withdrawal's and not the block's: seeded unconfirmed, this
    # team would be skipped by a press that had never heard of an `austritt`.
    WITHDRAWN: kontakte(trainer=kontaktperson("Gwendolyn", "gwendolyn@example.com", confirmed_at=CONFIRMED_ON)),
}


def junction_row(team_id: ObjectId, *, saison_id: str = SAISON_ID) -> dict[str, Any]:
    name = TEAM_NAMES[team_id]

    return saison_team_document(
        saison_id,
        team_id,
        name,
        name[:3].upper(),
        _id=ObjectId(),
        austritt=dict(AUSTRITT) if team_id == WITHDRAWN else None,
        kontakte=SEEDED_KONTAKTE[team_id],
    )


def invitation_row(team_id: ObjectId, *, _id: ObjectId | None = None, sent_at: str | None = None) -> dict[str, Any]:
    return {
        "_id": _id or ObjectId(),
        "saison_id": SAISON_ID,
        "team_id": team_id,
        "token_hashes": [hash_token(f"seeded-{team_id}")],
        "revoked_at": None,
        "sent_at": sent_at,
    }


@asynccontextmanager
async def on_a_league(
    url: str, *, saison_status: str = "active", registrierung: Mapping[str, Any] | None = REGISTRIERUNG
) -> AsyncGenerator[AsyncDatabase]:
    """The shipped indexes, one season, and the four teams in their four skip states."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (_, database):
        await database[Collection.SAISONS].insert_one(
            saison_document(
                SAISON_ID,
                saison_status,
                rules=rules_document(number_of_gruppen=2, max_kader_size=50),
                registrierung=registrierung,
            )
        )
        await database[Collection.TEAMS].insert_many([team_document(team_id, name, name[:3].upper()) for team_id, name in TEAM_NAMES.items()])
        await database[Collection.SAISON_TEAMS].insert_many([junction_row(team_id) for team_id in TEAM_NAMES])
        await database[Collection.INVITATIONS].insert_one(invitation_row(ALREADY_MAILED, _id=SEEDED_INVITATION, sent_at="2026-03-15"))
        await a_sent_mail(database, SEEDED_INVITATION, "fendrick@example.com")

        yield database


async def a_sent_mail(database: AsyncDatabase, invitation_id: ObjectId, to: str) -> None:
    """One mail about this invite, owed and reported sent, as the drain leaves it."""

    async with database.client.start_session() as session:
        await enqueue_mails(
            outbox_collection=database[Collection.OUTBOX],
            session=session,
            mails=owed_invitation_mails(
                invitation_id=invitation_id,
                team_id=ALREADY_MAILED,
                team_name="Seeded",
                saison_id=SAISON_ID,
                recipients=[InvitationRecipient(seat="trainer", email=to)],
                occasion="dispatch",
                replaces_mailed_link=False,
            ),
            now=MAIL_NOW,
        )
    await database[Collection.OUTBOX].update_many({"reference.id": invitation_id}, dict(final_update("sent", now=MAIL_NOW)))


@dataclass(frozen=True)
class Minted:
    """The raw link a mint answered, and the stored row holding its hash, which the answer does not name."""

    token: str
    invitation_id: ObjectId


async def mint(database: AsyncDatabase, team_id: ObjectId) -> Minted:
    answer = await post_invitation(
        team_id=team_id,
        saison_id=SAISON_ID,
        **wired(post_invitation, database),
        db=database.client,
        today=TODAY,
    )
    stored = await database[Collection.INVITATIONS].find_one({"token_hashes": hash_token(answer.token)}, {"_id": 1})
    assert stored is not None, "the mint answered a link no stored row holds"

    return Minted(token=answer.token, invitation_id=stored["_id"])


async def revoke(database: AsyncDatabase, team_id: ObjectId) -> None:
    await delete_invitation(
        team_id=team_id,
        saison_id=SAISON_ID,
        **wired(delete_invitation, database),
        today=TODAY,
        db=database.client,
    )


async def read_state(database: AsyncDatabase, team_id: ObjectId) -> Any:
    """The team editor's read, whose `link` serves the live invitation."""

    return await get_team_saison_admin(team_id=team_id, saison_id=SAISON_ID, **wired(get_team_saison_admin, database), today=TODAY)


async def press(database: AsyncDatabase, **replaced: Any) -> Any:
    return await post_invitations_mail(
        saison_id=SAISON_ID,
        **wired(post_invitations_mail, database, **replaced),
        db=database.client,
        today=TODAY,
        germany_now=MAIL_NOW,
    )


async def owed_for(database: AsyncDatabase, team_id: ObjectId) -> list[str]:
    """The addresses every invite of this team was owed, oldest first."""

    ids = [row["_id"] for row in await database[Collection.INVITATIONS].find({"team_id": team_id}, {"_id": 1}).to_list(length=None)]
    rows = await database[Collection.OUTBOX].find({"reference.id": {"$in": ids}}).sort("_id", 1).to_list(length=None)

    return [row["to"] for row in rows]


async def dispatched(database: AsyncDatabase) -> list[str | None]:
    """The season named by each row a press wrote: nameless, the Protokoll cannot say which season was mailed."""

    return [row["saison_id"] async for row in database[Collection.ACTION_LOG].find({"action": "saison.invitations_dispatched"})]


async def live_count(database: AsyncDatabase, team_id: ObjectId) -> int:
    return await database[Collection.INVITATIONS].count_documents({"saison_id": SAISON_ID, "team_id": team_id, "revoked_at": None})


class _InsertFailsForOneTeam:
    """The real collection with one team's insert raising, handed to the parameter the endpoint declares."""

    def __init__(self, collection: Any, team_id: ObjectId) -> None:
        self._collection = collection
        self._team_id = team_id

    def __getattr__(self, name: str) -> Any:
        return getattr(self._collection, name)

    async def insert_one(self, document: Any, **rest: Any) -> Any:
        if document.get("team_id") == self._team_id:
            raise OperationFailure("the write could not be applied")

        return await self._collection.insert_one(document, **rest)


class TestWhatAMintStores:
    async def test_the_raw_link_reaches_the_answer_and_nothing_stored(self, mongo_replica_set_url: str):
        """A link recoverable from any stored row, its log row included, would make every read of the database a leak of it."""

        async with on_a_league(mongo_replica_set_url) as database:
            response = await mint(database, TWO_SEATS)
            logged = await database[Collection.ACTION_LOG].count_documents({"action": "team.invitation_created"})
            held = await where_held(database, response.token)

        assert logged == 1, "the mint filed no log row, so the search below holds of none"
        assert held == {response.token: []}

    async def test_the_withdrawal_is_logged_under_the_team(self, mongo_replica_set_url: str):
        """A row naming only a season says nothing of whose link went, and a search by the club misses it."""

        async with on_a_league(mongo_replica_set_url) as database:
            await mint(database, TWO_SEATS)
            await revoke(database, TWO_SEATS)
            labels = [row["label"] async for row in database[Collection.ACTION_LOG].find({"action": "team.invitation_withdrawn"})]

        assert labels == [TEAM_NAMES[TWO_SEATS]]


class TestReissuingALink:
    async def test_a_second_mint_leaves_exactly_one_live_invitation(self, mongo_replica_set_url: str):
        """The revoke and the mint are one transaction, so the team is never without a link and never holds two."""

        async with on_a_league(mongo_replica_set_url) as database:
            first = await mint(database, TWO_SEATS)
            second = await mint(database, TWO_SEATS)
            rows = await database[Collection.INVITATIONS].find({"team_id": TWO_SEATS}).to_list(length=None)

        assert first.invitation_id != second.invitation_id
        # The replaced row stays: a delivery event about the message carrying it still has to land.
        assert len(rows) == 2
        assert [row["revoked_at"] for row in rows if row["_id"] == first.invitation_id] == [TODAY]
        assert [row["revoked_at"] for row in rows if row["_id"] == second.invitation_id] == [None]

    async def test_the_replaced_links_hash_then_opens_nothing(self, mongo_replica_set_url: str):
        """The live link's filter finds nothing: the revocation term is half of it, and a hash alone finds the spent row."""

        async with on_a_league(mongo_replica_set_url) as database:
            first = await mint(database, TWO_SEATS)
            await mint(database, TWO_SEATS)

            found = await database[Collection.INVITATIONS].find_one(dict(find_live_invitation_filter(token_hash=hash_token(first.token))))
            by_hash_alone = await database[Collection.INVITATIONS].count_documents({"token_hashes": hash_token(first.token)})

        assert found is None
        # The row is still there, which is what makes the revocation term load-bearing.
        assert by_hash_alone == 1


class TestWhatAMintRefuses:
    async def test_a_team_the_saison_does_not_hold_is_refused_and_writes_nothing(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as database:
            code, stored = (
                await refused_code(mint(database, NOT_ENTERED)),
                await database[Collection.INVITATIONS].count_documents({"team_id": NOT_ENTERED}),
            )

        assert code == Code.INVITATION_TEAM_NOT_ENTERED
        assert stored == 0

    async def test_a_row_whose_austritt_stands_is_refused_as_a_stale_page(self, mongo_replica_set_url: str):
        """The page locks the press once the exit stands, and the link would open nothing."""

        async with on_a_league(mongo_replica_set_url) as database:
            code, live = await refused_code(mint(database, WITHDRAWN)), await live_count(database, WITHDRAWN)

        assert (code, live) == (Code.VERSION_STALE, 0)

    async def test_a_saison_that_has_ended_is_refused(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, saison_status="past") as database:
            # The team the refused mint named: the seeded league holds an invitation of its own,
            # and a count over the collection would pass for holding that row rather than none.
            code, stored = (
                await refused_code(mint(database, TWO_SEATS)),
                await database[Collection.INVITATIONS].count_documents({"team_id": TWO_SEATS}),
            )

        assert code == Code.SAISON_PAST
        assert stored == 0


class TestRevokingALink:
    async def test_the_row_is_stamped_and_kept(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as database:
            minted = await mint(database, TWO_SEATS)
            await revoke(database, TWO_SEATS)
            stored = await database[Collection.INVITATIONS].find_one({"_id": minted.invitation_id})

            assert stored is not None
            revoked_at = stored["revoked_at"]

        # The minted row is the one stamped, and it stays stored.
        assert revoked_at == TODAY

    async def test_a_link_already_revoked_is_not_revoked_twice(self, mongo_replica_set_url: str):
        """The second call must not re-stamp a spent row with today's date, which would rewrite when the link died."""

        async with on_a_league(mongo_replica_set_url) as database:
            await mint(database, TWO_SEATS)
            await revoke(database, TWO_SEATS)

            with pytest.raises(DocumentNotFoundError):
                await revoke(database, TWO_SEATS)
            live = await live_count(database, TWO_SEATS)

        assert live == 0


async def mail(database: AsyncDatabase, team_id: ObjectId, invitation_id: Any, *, today: str = TODAY) -> Any:
    return await post_invitation_mail(
        team_id=team_id,
        saison_id=SAISON_ID,
        mail_data=FLInvitationMailPayload(invitation_id=invitation_id),
        **wired(post_invitation_mail, database),
        db=database.client,
        today=today,
        germany_now=MAIL_NOW,
    )


async def replacing(database: AsyncDatabase, team_id: ObjectId) -> list[bool]:
    """Whether each mail owed for this team's links, oldest first, tells its seat that a mailed link no longer opens."""

    ids = [row["_id"] for row in await database[Collection.INVITATIONS].find({"team_id": team_id}, {"_id": 1}).to_list(length=None)]
    rows = await database[Collection.OUTBOX].find({"reference.id": {"$in": ids}, "state": "open"}).sort("_id", 1).to_list(length=None)

    return [row["data"]["replaces_mailed_link"] for row in rows]


class TestTheTeamsMailPress:
    async def test_it_owes_each_confirmed_seat_once_and_leaves_the_copied_link_alone(self, mongo_replica_set_url: str):
        """Pressed twice on one day, the second owes nothing; the write mints nothing, so the link shown for copying still opens."""

        async with on_a_league(mongo_replica_set_url) as database:
            minted = await mint(database, TWO_SEATS)
            first = await mail(database, TWO_SEATS, minted.invitation_id)
            await mail(database, TWO_SEATS, minted.invitation_id)
            copied = await database[Collection.INVITATIONS].find_one(dict(find_live_invitation_filter(token_hash=hash_token(minted.token))))
            mailed, owed, opens = first.mailed, await owed_for(database, TWO_SEATS), copied is not None

        assert mailed == 2
        assert owed == ["bramblewick@example.com", "quillhilde@example.com"]
        assert opens

    async def test_a_row_whose_austritt_stands_owes_its_confirmed_seat_nothing(self, mongo_replica_set_url: str):
        """A live link minted before the exit stands, and the stale page's press would mail it dead."""

        async with on_a_league(mongo_replica_set_url) as database:
            live = await database[Collection.INVITATIONS].insert_one(invitation_row(WITHDRAWN))
            code, owed = await refused_code(mail(database, WITHDRAWN, live.inserted_id)), await owed_for(database, WITHDRAWN)

        assert (code, owed) == (Code.VERSION_STALE, [])

    async def test_a_saison_that_has_ended_is_refused_owing_nothing(self, mongo_replica_set_url: str):
        """A page read before the next season's activation, whose press would mail a link that opens nothing for good."""

        async with on_a_league(mongo_replica_set_url, saison_status="past") as database:
            live = await database[Collection.INVITATIONS].insert_one(invitation_row(TWO_SEATS))
            code, owed = await refused_code(mail(database, TWO_SEATS, live.inserted_id)), await owed_for(database, TWO_SEATS)

        assert (code, owed) == (Code.SAISON_PAST, [])

    @TAKES_NO_REGISTRIERUNG
    async def test_a_saison_taking_no_registration_is_refused_owing_nothing(
        self, mongo_replica_set_url: str, saison_status: str, registrierung: Mapping[str, Any] | None
    ):
        """Mailed then, the link opens on a closed registration, and nothing tells the club."""

        async with on_a_league(mongo_replica_set_url, saison_status=saison_status, registrierung=registrierung) as database:
            minted = await mint(database, TWO_SEATS)
            code, owed = await refused_code(mail(database, TWO_SEATS, minted.invitation_id)), await owed_for(database, TWO_SEATS)

        assert (code, owed) == (Code.VERSION_STALE, [])

    async def test_the_first_mail_of_a_link_replacing_a_mailed_one_says_the_earlier_one_died(self, mongo_replica_set_url: str):
        """Untold, a seat keeps passing on the link it was mailed first, which opens nothing, and nothing fails anywhere."""

        async with on_a_league(mongo_replica_set_url) as database:
            first = await mint(database, TWO_SEATS)
            await mail(database, TWO_SEATS, first.invitation_id)
            second = await mint(database, TWO_SEATS)
            await mail(database, TWO_SEATS, second.invitation_id)
            # The same link mailed again a day later replaces nothing: the links of its first mail still open.
            await mail(database, TWO_SEATS, second.invitation_id, today="2026-04-02")
            found = await replacing(database, TWO_SEATS)

        assert found == [False, False, True, True, False, False]

    async def test_an_invite_replaced_since_the_panel_read_it_is_a_404_owing_nothing(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as database:
            shown = await mint(database, TWO_SEATS)
            await mint(database, TWO_SEATS)
            with pytest.raises(DocumentNotFoundError):
                await mail(database, TWO_SEATS, shown.invitation_id)
            owed = await owed_for(database, TWO_SEATS)

        assert owed == []


class TestTheTeamEditorsRead:
    async def test_it_serves_the_live_link(self, mongo_replica_set_url: str):
        """The editor's one read of a link: a failure here breaks the page for every club holding one."""

        async with on_a_league(mongo_replica_set_url) as database:
            minted = await mint(database, TWO_SEATS)
            never_mailed, mailed, none = (
                (await read_state(database, TWO_SEATS)).link.invitation,
                (await read_state(database, ALREADY_MAILED)).link.invitation,
                (await read_state(database, UNCONFIRMED)).link.invitation,
            )

        assert (never_mailed.id, never_mailed.sent_at, mailed.id) == (minted.invitation_id, None, SEEDED_INVITATION)
        assert none is None


class TestTheDayALinkWasSent:
    """The season press skips a team on its link's stored day, so a press owing the link's mails and stamping none has it mailed over."""

    async def test_the_team_press_stamps_the_link_it_owes(self, mongo_replica_set_url: str):
        """The team's own press sends the same live link without minting, so a day the season press alone stamped would miss it."""

        async with on_a_league(mongo_replica_set_url) as database:
            minted = await mint(database, TWO_SEATS)
            await mail(database, TWO_SEATS, minted.invitation_id)
            stored = await database[Collection.INVITATIONS].find_one({"_id": minted.invitation_id})

            assert stored is not None
            sent_at = stored["sent_at"]

        assert sent_at == TODAY


class TestTheSaisonWidePress:
    """One press over a season whose four teams sit in the four states it can meet."""

    async def test_a_mailed_link_whose_outbox_row_is_gone_is_not_mailed_again(self, mongo_replica_set_url: str):
        """The row is erased a retention after it settles: judged by it, the press would mail the club again and kill the link it holds."""

        async with on_a_league(mongo_replica_set_url) as database:
            await database[Collection.OUTBOX].delete_many({})
            await press(database)
            live = await database[Collection.INVITATIONS].find_one({"team_id": ALREADY_MAILED, "revoked_at": None}, {"_id": 1})

        assert live is not None and live["_id"] == SEEDED_INVITATION

    async def test_it_mails_the_confirmed_seats_of_the_team_it_reaches(self, mongo_replica_set_url: str):
        """One live invitation where it minted, one where it skipped a mailed team, and none elsewhere."""

        async with on_a_league(mongo_replica_set_url) as database:
            done = await press(database)
            counts = {str(team_id): await live_count(database, team_id) for team_id in TEAM_NAMES}
            fresh = await database[Collection.INVITATIONS].find_one({"team_id": TWO_SEATS, "revoked_at": None})

            assert fresh is not None
            owed = {str(team_id): await owed_for(database, team_id) for team_id in (TWO_SEATS, UNCONFIRMED, NO_BLOCK, WITHDRAWN)}
            hashes = fresh["token_hashes"]

        assert counts == {str(TWO_SEATS): 1, str(UNCONFIRMED): 0, str(NO_BLOCK): 0, str(ALREADY_MAILED): 1, str(WITHDRAWN): 0}
        # The fresh row holds no link: each owed mail mints its own when it is handed out.
        assert hashes == []
        assert owed[str(TWO_SEATS)] == ["bramblewick@example.com", "quillhilde@example.com"]
        # Nobody is owed a mail for a team the press skipped.
        assert owed[str(UNCONFIRMED)] == []
        assert owed[str(NO_BLOCK)] == []
        # The withdrawn team's own seat is confirmed, so an empty list here is the withdrawal's doing.
        assert owed[str(WITHDRAWN)] == []
        assert (done.mailed, done.failed) == (1, 0)

    async def test_a_link_copied_and_never_mailed_is_mailed_on_its_own_row_and_still_opens(self, mongo_replica_set_url: str):
        """An administrator passed it on by hand: replaced, it opens nothing for whoever holds it, and nobody is told."""

        async with on_a_league(mongo_replica_set_url) as database:
            minted = await mint(database, TWO_SEATS)
            await press(database)
            copied = await database[Collection.INVITATIONS].find_one(dict(find_live_invitation_filter(token_hash=hash_token(minted.token))))
            owed, replaced = await owed_for(database, TWO_SEATS), await replacing(database, TWO_SEATS)

            assert copied is not None, "the copied link opens nothing"
            stamped = (copied["_id"], copied["sent_at"])

        assert stamped == (minted.invitation_id, TODAY)
        assert (owed, replaced) == (["bramblewick@example.com", "quillhilde@example.com"], [False, False])

    async def test_it_tells_a_team_whose_mailed_link_was_replaced_that_the_earlier_one_died(self, mongo_replica_set_url: str):
        """A replacement left unsent is mailed by this press, whose seats would otherwise keep passing on the dead link."""

        async with on_a_league(mongo_replica_set_url) as database:
            await mint(database, ALREADY_MAILED)
            await press(database)
            replaced, fresh = await replacing(database, ALREADY_MAILED), await replacing(database, TWO_SEATS)

        assert replaced and all(replaced)
        assert fresh == [False, False]

    async def test_the_press_writes_one_row_across_the_teams_it_mails(self, mongo_replica_set_url: str):
        """One press is one act in the Protokoll, though each team it mails commits in a transaction of its own."""

        async with on_a_league(mongo_replica_set_url) as database:
            # Every link gone, so the press mails several teams, each in its own transaction.
            await database[Collection.INVITATIONS].delete_many({})
            mailed, recorded = (await press(database)).mailed, await dispatched(database)

        assert mailed > 1
        assert recorded == [SAISON_ID]

    async def test_a_second_press_skips_the_team_whose_mails_are_owed(self, mongo_replica_set_url: str):
        """The whole of the idempotence: a mail still waiting in the outbox counts as sent, so a second press owes nothing twice."""

        async with on_a_league(mongo_replica_set_url) as database:
            await press(database)
            second = await press(database)
            mailed, live, owed = second.mailed, await live_count(database, TWO_SEATS), await owed_for(database, TWO_SEATS)

        assert mailed == 0
        assert live == 1
        assert len(owed) == 2

    async def test_a_saison_that_has_ended_refuses_the_press(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, saison_status="past") as database:
            code, live = await refused_code(press(database)), await database[Collection.INVITATIONS].count_documents({"revoked_at": None})

        assert code == Code.SAISON_PAST
        # The seeded invitation is untouched, so the refusal stopped the whole press rather than part of it.
        assert live == 1

    @TAKES_NO_REGISTRIERUNG
    async def test_a_saison_taking_no_registration_refuses_the_press(
        self, mongo_replica_set_url: str, saison_status: str, registrierung: Mapping[str, Any] | None
    ):
        """Mailed then, every link opens on a closed registration, and nothing here says so."""

        async with on_a_league(mongo_replica_set_url, saison_status=saison_status, registrierung=registrierung) as database:
            code, owed = await refused_code(press(database)), await owed_for(database, TWO_SEATS)

        assert (code, owed) == (Code.VERSION_STALE, [])

    async def test_one_team_s_transaction_failing_leaves_every_other_team_answered(self, mongo_replica_set_url: str):
        """The press answers for every team, or the teams already done hold mails nobody is told were owed."""

        async with on_a_league(mongo_replica_set_url) as database:
            # The seeded link gone, so the press mints its team one and reaches the insert that fails.
            await database[Collection.INVITATIONS].delete_one({"_id": SEEDED_INVITATION})
            done = await press(database, invitations_collection=_InsertFailsForOneTeam(database[Collection.INVITATIONS], ALREADY_MAILED))
            live, owed = await live_count(database, TWO_SEATS), await owed_for(database, TWO_SEATS)

        # The failed team, counted apart from the one mailed; the three the plan skips are counted in neither.
        assert (done.mailed, done.failed) == (1, 1)
        # Every other team is served as though nothing had gone wrong, its seats owed.
        assert owed == ["bramblewick@example.com", "quillhilde@example.com"]
        assert live == 1
