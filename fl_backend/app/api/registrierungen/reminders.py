"""The mail telling a team's two signatories that pupils wait for their answer."""

from collections import Counter
from collections.abc import Mapping
from datetime import datetime, timedelta
from typing import Any, Final

from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase

from app.api.invitations.services import confirmed_recipients
from app.api.outbox.schemas import FLOutboxReference, FLOutboxTeam, FLRegistrierungReminderData
from app.api.outbox.services import OwedMail, enqueue_mails
from app.api.registrierungen.services import SUBMITTED
from app.api.spiele.schemas import is_unplayed, team_id_of
from app.core import clock
from app.core.collections import Collection
from app.core.crud import pull_whole_from_db
from app.core.transactions import Saved, save_each
from app.shared.schemas.bounds import REGISTRIERUNG_REMINDER_DAYS
from app.shared.schemas.literals import SIDES, SIGNATORY_SEATS

WAITING_FOR: Final = timedelta(days=REGISTRIERUNG_REMINDER_DAYS)
EVERY: Final = timedelta(days=7)


async def remind_the_teams(*, db: AsyncDatabase, saison_id: str, now: datetime) -> Saved[int]:
    """Owe each team's signatories one mail once a confirmed pupil has waited three days, and at most one a week, while the team plays on."""

    confirmed = await pull_whole_from_db(
        collection=db[Collection.REGISTRIERUNGEN],
        db_filter={"saison_id": saison_id, "status": SUBMITTED, "einwilligung.confirmed_at": {"$type": "string"}},
        projection={"team_id": 1, "einwilligung.confirmed_at": 1},
    )
    long_enough = clock.german_day(now - WAITING_FOR)
    overdue = {row["team_id"] for row in confirmed if row["einwilligung"]["confirmed_at"] <= long_enough}
    waiting = Counter(row["team_id"] for row in confirmed)

    spiele = await pull_whole_from_db(
        collection=db[Collection.SPIELE],
        db_filter={"saison_id": saison_id},
        projection=["saison_phase", "team1.team_id", "team2.team_id", "ergebnis", "sonderereignis"],
    )
    to_come = [spiel for spiel in spiele if is_unplayed(ergebnis=spiel["ergebnis"], sonderereignis=spiel["sonderereignis"])]
    # Before the draw, or while the groups still decide who goes on, no team is out.
    if spiele and all(spiel["saison_phase"] != "gruppenphase" for spiel in to_come):
        overdue &= {team_id_of(spiel, side) for spiel in to_come for side in SIDES}

    async def remind_one(session: AsyncClientSession, junction: Mapping[str, Any]) -> int:
        reference = FLOutboxReference(collection=Collection.SAISON_TEAMS, id=junction["_id"], seat=None)
        # The Postausgang keeps a mail's row a month, so it says when the team was last reminded.
        reminded = await db[Collection.OUTBOX].find_one(
            {
                "reference.collection": str(reference.collection),
                "reference.id": reference.id,
                "kind": "registrierung_reminder",
                "recorded_at": {"$gt": now - EVERY},
            },
            {"_id": 1},
            session=session,
        )
        if reminded is not None:
            return 0

        team_id = junction["team_id"]
        mails = [
            OwedMail(
                key=f"registrierung_reminder/{junction['_id']}/{clock.german_day(now)}/{person.seat}",
                to=person.email,
                data=FLRegistrierungReminderData(
                    kind="registrierung_reminder", team=junction["name"], team_id=team_id, saison_id=saison_id, waiting=waiting[team_id]
                ),
                reference=reference,
                team=FLOutboxTeam(saison_id=saison_id, team_id=team_id),
            )
            for person in confirmed_recipients(kontakte=junction["kontakte"], seats=SIGNATORY_SEATS)
        ]
        await enqueue_mails(db=db, session=session, mails=mails, now=now)

        return len(mails)

    teams = await pull_whole_from_db(
        collection=db[Collection.SAISON_TEAMS],
        db_filter={"saison_id": saison_id, "team_id": {"$in": sorted(overdue)}, "austritt": None},
        projection=["team_id", "name", "kontakte"],
    )

    return await save_each(db=db, rows=teams, save=remind_one, what="Team", clock="registration reminder")
