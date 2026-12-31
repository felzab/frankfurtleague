from collections.abc import Mapping
from datetime import datetime
from typing import Any

from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase

from app.api.invitations.services import (
    build_live_team_filter,
    build_replaced_mailed_filter,
    compose_invitation,
    compose_sent_update,
    owed_invitation_mails,
    plan_invitation_mail,
)
from app.api.outbox.services import enqueue_mails
from app.core.collections import Collection
from app.core.crud import patch_one_in_db, post_one_to_db, pull_many_from_db, pull_whole_from_db
from app.shared.tokens import mint_token


async def owe_the_invitation_in_session(
    *,
    db: AsyncDatabase,
    saison_id: str,
    registrierung: Mapping[str, Any],
    team: Mapping[str, Any],
    today: str,
    now: datetime,
    session: AsyncClientSession,
) -> bool:
    """Owe a season row's confirmed seats the team's registration link, the live one or a new one; whether any was owed it."""

    live = await pull_many_from_db(
        collection=db[Collection.INVITATIONS],
        db_filter=build_live_team_filter(saison_id=saison_id, team_id=team["team_id"]),
        limit=1,
        session=session,
    )
    # A link already sent is read off the day stored on it, never off the Postausgang, whose row is erased a retention
    # after it settles: pressing twice mails nobody twice.
    plan = plan_invitation_mail(
        austritt=team.get("austritt"),
        kontakte=team.get("kontakte"),
        invitation_raw=live[0] if live else None,
    )

    if plan.skipped is not None:
        return False

    # A team whose mailed link an administrator replaced is mailed here, and told the earlier one no longer opens.
    replaced = (
        await db[Collection.INVITATIONS].find_one(
            build_replaced_mailed_filter(saison_id=saison_id, team_id=team["team_id"]), projection={"_id": 1}, session=session
        )
        is not None
    )

    if live:
        # The team's own link and never a new one, which whoever was already given it opens.
        invitation_id, token = live[0]["_id"], str(live[0]["token"])
        await patch_one_in_db(
            collection=db[Collection.INVITATIONS],
            db_filter={"_id": invitation_id},
            update=compose_sent_update(today=today),
            session=session,
        )
    else:
        token, _ = mint_token()
        post_operation = await post_one_to_db(
            collection=db[Collection.INVITATIONS],
            document=compose_invitation(saison_id=saison_id, team_id=team["team_id"], token=token, sent_at=today),
            session=session,
        )
        invitation_id = post_operation.inserted_id
    await enqueue_mails(
        db=db,
        session=session,
        mails=owed_invitation_mails(
            invitation_id=invitation_id,
            token=token,
            team_id=team["team_id"],
            team_name=team["name"],
            saison_id=saison_id,
            recipients=plan.recipients,
            occasion="dispatch",
            replaces_mailed_link=replaced,
            registrierung=registrierung,
            today=today,
        ),
        now=now,
    )

    return True


async def owe_the_late_invitation_in_session(
    *,
    db: AsyncDatabase,
    saison_id: str,
    registrierung: Mapping[str, Any],
    team: Mapping[str, Any],
    today: str,
    now: datetime,
    session: AsyncClientSession,
) -> None:
    """Owe a team confirming once the season's links went out its own, unless one of its links was ever sent or withdrawn."""

    # The withdrawn ones too: an administrator who took a link back sends the next one by hand.
    handled = await pull_whole_from_db(
        collection=db[Collection.INVITATIONS],
        db_filter={"saison_id": saison_id, "$or": [{"sent_at": {"$type": "string"}}, {"revoked_at": {"$type": "string"}}]},
        projection=["team_id", "sent_at"],
        session=session,
    )
    if any(row["team_id"] == team["team_id"] for row in handled) or all(row["sent_at"] is None for row in handled):
        return

    await owe_the_invitation_in_session(
        db=db, saison_id=saison_id, registrierung=registrierung, team=team, today=today, now=now, session=session
    )
