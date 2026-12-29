from collections.abc import Mapping
from datetime import datetime
from typing import Any

from pymongo import ASCENDING, AsyncMongoClient
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.aufstellungen.services import (
    aufstellung_marks,
    aufstellung_reminder_key,
    aufstellung_reminder_owed,
    aufstellung_stands,
    build_aufstellung_reminder_filter,
)
from app.api.invitations.services import confirmed_recipients
from app.api.outbox.schemas import FLAufstellungReminderData, FLBerichtReminderData, FLOutboxReference, FLOutboxTeam
from app.api.outbox.services import OwedMail, enqueue_mails
from app.api.schiedsrichter.services import owes_a_bericht
from app.api.spielberichte.services import bericht_reminder_until, build_bericht_reminder_filter
from app.api.spielbestaetigungen.crud import (
    JUDGED_SPIEL_FIELDS,
    PassCollections,
    PassCount,
    anchor_the_schiedsrichter_told,
    anchor_the_spiele_acted_on,
    pull_junctions,
    pull_named_spiele,
)
from app.api.spielbestaetigungen.services import (
    austritt_ends_the_booking,
    austritte_of,
    decision_of,
    spiel_mail_ansetzung_of,
    view_ansetzung_of,
)
from app.core import clock
from app.core.collections import Collection
from app.core.crud import pull_whole_from_db
from app.core.transactions import Saved, save_each
from app.shared.schemas.literals import KONTAKT_SEATS, SIDES


async def remind_aufstellungen(*, db: AsyncMongoClient, collections: PassCollections, saison_id: str, now: datetime) -> Saved[PassCount]:
    """Owe each club without a line-up its one reminder, a fixture inside the reminder's window at a time."""

    spiele = await pull_named_spiele(
        spiele_collection=collections.spiele_collection,
        db_filter=build_aufstellung_reminder_filter(saison_id=saison_id, today=clock.german_day(now)),
        projection={"_id": 1, "date": 1, "time": 1},
        sort_by=[("date", ASCENDING), ("time", ASCENDING), ("_id", ASCENDING)],
    )
    due = [spiel for spiel in spiele if aufstellung_reminder_owed(date=spiel["date"], time=spiel["time"], now=now)]

    async def remind_one(session: AsyncClientSession, listed: Mapping[str, Any]) -> PassCount:
        mails = await _aufstellung_reminders(collections=collections, saison_id=saison_id, spiel_id=listed["_id"], now=now, session=session)
        if mails:
            # Ahead of the writes: the fixture the reminders state and time.
            await anchor_the_spiele_acted_on(spiele_collection=collections.spiele_collection, spiel_ids=[listed["_id"]], session=session)
        await enqueue_mails(outbox_collection=collections.outbox_collection, session=session, mails=mails, now=now)

        return PassCount(mails=len(mails))

    return await save_each(db=db, rows=due, save=remind_one, what="Confirmation", clock="aufstellung")


async def _aufstellung_reminders(
    *, collections: PassCollections, saison_id: str, spiel_id: Any, now: datetime, session: AsyncClientSession
) -> list[OwedMail]:
    """The reminders one fixture owes: to each club still playing it that holds no line-up and was never reminded."""

    spiele = await pull_named_spiele(
        spiele_collection=collections.spiele_collection,
        db_filter={"_id": spiel_id, **build_aufstellung_reminder_filter(saison_id=saison_id, today=clock.german_day(now))},
        projection=JUDGED_SPIEL_FIELDS,
        session=session,
    )
    if not spiele or not aufstellung_reminder_owed(date=spiele[0]["date"], time=spiele[0]["time"], now=now):
        return []
    spiel = spiele[0]

    aufstellungen = await pull_whole_from_db(
        collection=collections.aufstellungen_collection,
        db_filter={"spiel_id": spiel_id},
        projection=["spiel_id", "team_id", "spieler"],
        session=session,
    )
    stored = {row["team_id"] for row in aufstellungen if aufstellung_stands(row)}
    team_ids = [spiel[side]["team_id"] for side in SIDES]
    # Every club a fixture fields holds its season row: no write removes one, and a replacement moves the fixtures.
    junctions = await pull_junctions(
        saison_teams_collection=collections.saison_teams_collection, saison_id=saison_id, team_ids=team_ids, session=session
    )
    if decision_of(spiel=spiel, austritte=austritte_of(junctions.values()).values(), tag=spiel["date"]) is not None:
        return []

    def key_of(team_id: Any, seat: str) -> str:
        return aufstellung_reminder_key(spiel_id=spiel_id, date=spiel["date"], team_id=team_id, seat=seat)

    owed = [team_id for team_id in team_ids if team_id not in stored]
    reminded = await pull_whole_from_db(
        collection=collections.outbox_collection,
        db_filter={"key": {"$in": [key_of(team_id, seat) for team_id in owed for seat in KONTAKT_SEATS]}},
        projection={"key": 1, "_id": 0},
        session=session,
    )
    keys = {row["key"] for row in reminded}
    marks = aufstellung_marks(date=spiel["date"], time=spiel["time"], stored=False, now=now)
    assert marks is not None

    mails: list[OwedMail] = []
    for team_id in owed:
        # Any seat's key stored is the club reminded, whoever holds its seats now.
        if any(key_of(team_id, seat) in keys for seat in KONTAKT_SEATS):
            continue
        junction = junctions[team_id]
        data = FLAufstellungReminderData(
            kind="aufstellung_reminder",
            team=junction["name"],
            team_id=team_id,
            saison_id=saison_id,
            ansetzung=spiel_mail_ansetzung_of(view_ansetzung_of(spiel)),
            due_at=marks.due_at,
        )
        mails += [
            OwedMail(
                key=key_of(team_id, recipient.seat),
                to=recipient.email,
                data=data,
                reference=FLOutboxReference(collection=Collection.SAISON_TEAMS, id=junction["_id"], seat=None),
                # Given up at the due mark: sent later, it would ask for the line-up by a moment gone by.
                valid_until=marks.due_at,
                team=FLOutboxTeam(saison_id=saison_id, team_id=team_id),
            )
            for recipient in confirmed_recipients(kontakte=junction.get("kontakte"))
        ]

    return mails


async def remind_schiedsrichter(*, db: AsyncMongoClient, collections: PassCollections, saison_id: str, now: datetime) -> Saved[PassCount]:
    """Owe each referee whose report is missing its one reminder, a fixture inside the reminder's window at a time."""

    spiele = await pull_named_spiele(
        spiele_collection=collections.spiele_collection,
        db_filter=build_bericht_reminder_filter(saison_id=saison_id, today=clock.german_day(now)),
        projection={"_id": 1, "date": 1, "time": 1},
        sort_by=[("date", ASCENDING), ("time", ASCENDING), ("_id", ASCENDING)],
    )
    due = [spiel for spiel in spiele if bericht_reminder_until(date=spiel["date"], time=spiel["time"], now=now) is not None]

    async def remind_one(session: AsyncClientSession, listed: Mapping[str, Any]) -> PassCount:
        mail = await _bericht_reminder(collections=collections, saison_id=saison_id, spiel_id=listed["_id"], now=now, session=session)
        if mail is None:
            return PassCount()
        await enqueue_mails(outbox_collection=collections.outbox_collection, session=session, mails=[mail], now=now)

        return PassCount(mails=1)

    return await save_each(db=db, rows=due, save=remind_one, what="Confirmation", clock="bericht")


async def _bericht_reminder(
    *, collections: PassCollections, saison_id: str, spiel_id: Any, now: datetime, session: AsyncClientSession
) -> OwedMail | None:
    """The reminder one fixture owes its referee, the fixture and the referee anchored, or `None`."""

    spiele = await pull_named_spiele(
        spiele_collection=collections.spiele_collection,
        db_filter={"_id": spiel_id, **build_bericht_reminder_filter(saison_id=saison_id, today=clock.german_day(now))},
        projection={**JUDGED_SPIEL_FIELDS, "team1.austritt.date": 1, "team2.austritt.date": 1},
        session=session,
    )
    if not spiele:
        return None
    spiel = spiele[0]

    until = bericht_reminder_until(date=spiel["date"], time=spiel["time"], now=now)
    spielbericht = await collections.spielberichte_collection.find_one({"spiel_id": spiel_id}, {"bericht.sides": 1}, session=session)
    # Played inside the window and its season running, the fixture takes a report from whoever still officiates it.
    if until is None or not owes_a_bericht(
        reportable=not austritt_ends_the_booking(spiel),
        bericht=None if spielbericht is None else spielbericht["bericht"],
        spiel_raw=spiel,
    ):
        return None

    schiedsrichter_id = spiel["schiedsrichter"]["schiedsrichter_id"]
    # Only its outbox row holds that the reminder went, which an address change deletes once sent; the day in the key
    # gives a replay a reminder of its own.
    key = f"bericht/{spiel_id}/{schiedsrichter_id}/{spiel['date']}"
    # A referee retired or never confirmed keeps the booking and cannot open the report.
    schiedsrichter = await collections.schiedsrichter_collection.find_one(
        {"_id": schiedsrichter_id, "inactive_since": None, "einwilligung.confirmed_at": {"$ne": None}}, {"kontakt.email": 1}, session=session
    )
    if schiedsrichter is None or await collections.outbox_collection.find_one({"key": key}, {"_id": 1}, session=session) is not None:
        return None

    # Ahead of the write: the fixture and the referee it was judged by, so a report sent, a save or an address moved
    # beside this step conflicts with it.
    await anchor_the_spiele_acted_on(spiele_collection=collections.spiele_collection, spiel_ids=[spiel_id], session=session)
    await anchor_the_schiedsrichter_told(
        schiedsrichter_collection=collections.schiedsrichter_collection, schiedsrichter_ids=[schiedsrichter_id], session=session
    )

    return OwedMail(
        key=key,
        to=schiedsrichter["kontakt"]["email"],
        data=FLBerichtReminderData(
            kind="bericht_reminder", spiel_id=spiel_id, saison_id=saison_id, ansetzung=spiel_mail_ansetzung_of(view_ansetzung_of(spiel))
        ),
        reference=FLOutboxReference(collection=Collection.SPIELE, id=spiel_id, seat=None),
        valid_until=until,
    )
