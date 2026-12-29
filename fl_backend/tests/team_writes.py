"""The team editor's writes as a test drives them."""

import secrets
from collections.abc import Mapping
from datetime import datetime
from typing import Any, NamedTuple

from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase

from app.api.bewerbungen.services import compose_einwilligung
from app.api.teams.admin_router import (
    KONTAKT_WRITE_FIELDS,
    patch_team_saison,
    post_team,
    post_team_entry,
    put_austritt,
    put_kontakt_seat,
    replace_saison_team,
    write_the_kontakte_block,
)
from app.api.teams.schemas import (
    FLAustrittPayload,
    FLKontaktMint,
    FLKontaktSeatPayload,
    FLKontaktSeatResponse,
    FLPatchTeamSaisonPayload,
    FLPostTeamEntryPayload,
    FLPostTeamPayload,
    FLReplaceSaisonTeamPayload,
)
from app.core import clock
from app.core.collections import Collection
from app.core.crud import VERSION_FIELD, pull_one_from_db
from app.core.transactions import transaction_session
from app.shared.schemas.literals import FLKontaktSeat
from tests.handles import wired

TEAM_FIELDS = ("name", "shorthand", "description", "full_name", "schulform", "website_url", "address")


async def save_the_team(
    database: AsyncDatabase,
    *,
    team_id: Any,
    saison_id: str,
    teams_collection: Any = None,
    saison_teams_collection: Any = None,
    saisons_collection: Any = None,
    **changes: Any,
) -> Any:
    """The editor's save on the club and its row, if it holds one, as stored, with `changes` over them, on the count the editor would hold."""

    team = await database[Collection.TEAMS].find_one({"_id": team_id})
    assert team is not None, "the seed holds no club to save"
    row = await database[Collection.SAISON_TEAMS].find_one({"team_id": team_id, "saison_id": saison_id}) or {}

    body = {
        **{field: team[field] for field in TEAM_FIELDS},
        "gruppe": row.get("gruppe"),
        "trikot_farbe": row.get("trikot_farbe"),
        "version": team.get("version", 0) + row.get("version", 0),
        **changes,
    }

    replaced = {
        "teams_collection": teams_collection,
        "saison_teams_collection": saison_teams_collection,
        "saisons_collection": saisons_collection,
    }

    return await patch_team_saison(
        team_id=team_id,
        saison_id=saison_id,
        team_data=FLPatchTeamSaisonPayload.model_validate(body),
        **wired(patch_team_saison, database, **{name: handle for name, handle in replaced.items() if handle is not None}),
        db=database.client,
    )


class BlockWritten(NamedTuple):
    """Each person the write owed a link."""

    confirmations: list[FLKontaktMint]


def seat_sent(seat: Mapping[str, Any], *, today: str) -> dict[str, Any]:
    """One seat as `compose_seat_block` hands it on: the person as the seat write's payload takes them, under the record it bears them with."""

    sent = {field: value for field, value in seat.items() if field != "einwilligung"}
    person = FLKontaktSeatPayload.model_validate({**sent, "version": 0}).model_dump(mode="json", exclude={"version"}, exclude_unset=True)

    return {**person, "einwilligung": compose_einwilligung(today=today)}


async def write_the_block(
    database: AsyncDatabase,
    block: Mapping[str, Any],
    *,
    team_id: Any,
    saison_id: str,
    version: int,
    today: str,
    germany_now: datetime,
) -> BlockWritten:
    """What `put_kontakt_seat` stores, for a block placed whole as no route sends it: a seed or a rival beside what a case is about."""

    proposed = {seat: seat_sent(person, today=today) if isinstance(person, Mapping) else person for seat, person in block.items()}
    nonce = secrets.token_hex(8)

    async def write(session: AsyncClientSession) -> BlockWritten:
        stored = await pull_one_from_db(
            collection=database[Collection.SAISON_TEAMS],
            db_filter={"team_id": team_id, "saison_id": saison_id},
            projection=KONTAKT_WRITE_FIELDS,
            session=session,
        )
        confirmations = await write_the_kontakte_block(
            stored=stored,
            proposed=proposed,
            expected_version=version,
            team_id=team_id,
            saison_id=saison_id,
            **wired(write_the_kontakte_block, database),
            nonce=nonce,
            today=today,
            germany_now=germany_now,
            session=session,
        )

        return BlockWritten(confirmations=confirmations)

    async with transaction_session(database.client) as session:
        return await session.with_transaction(write)


async def write_the_seat(
    database: AsyncDatabase,
    seat: FLKontaktSeat,
    sent: Mapping[str, Any],
    *,
    team_id: Any,
    saison_id: str,
    version: int,
    today: str,
    germany_now: datetime,
    **replaced: Any,
) -> FLKontaktSeatResponse:
    """`PUT .../kontakte/{seat}` on `version`, in the request's snapshot session, any collection replaced by name."""

    async with database.client.start_session(snapshot=True) as session:
        written = await put_kontakt_seat(
            team_id=team_id,
            saison_id=saison_id,
            seat=seat,
            seat_data=FLKontaktSeatPayload.model_validate({**sent, "version": version}),
            **wired(put_kontakt_seat, database, **replaced),
            db=database.client,
            today=today,
            germany_now=germany_now,
            session=session,
        )
    # Only a dry run answers the bare 204, and this call asks none.
    assert isinstance(written, FLKontaktSeatResponse)

    return written


async def record_the_austritt(
    database: AsyncDatabase,
    austritt: Mapping[str, Any],
    *,
    team_id: Any,
    saison_id: str,
    today: str,
    germany_now: datetime,
    version: int | None = None,
) -> None:
    """`PUT .../austritt` recording `austritt` as the exit dialog sends it, on the row's own count unless `version` names a page's."""

    if version is None:
        row = await database[Collection.SAISON_TEAMS].find_one({"team_id": team_id, "saison_id": saison_id}) or {}
        version = row.get(VERSION_FIELD, 0)

    await put_austritt(
        team_id=team_id,
        saison_id=saison_id,
        austritt_data=FLAustrittPayload.model_validate({**austritt, "version": version}),
        **wired(put_austritt, database),
        db=database.client,
        today=today,
        germany_now=germany_now,
    )


async def replace_the_team(
    database: AsyncDatabase,
    *,
    team_id: Any,
    saison_id: str,
    incoming_team_id: Any = None,
    bewerbung: Mapping[str, Any] | None = None,
    today: str,
    **replaced: Any,
) -> None:
    """`POST .../replace`: a club or an application's school takes `team_id`'s place, any collection replaced by name, at noon of `today`."""

    await replace_saison_team(
        team_id=team_id,
        saison_id=saison_id,
        replacement_data=FLReplaceSaisonTeamPayload.model_validate({"incoming_team_id": incoming_team_id, "bewerbung": bewerbung}),
        **wired(replace_saison_team, database, **replaced),
        db=database.client,
        today=today,
        germany_now=clock.german_instant(today, "12:00:00"),
    )


async def create_the_team(database: AsyncDatabase, team: Mapping[str, Any]) -> None:
    await post_team(team_data=FLPostTeamPayload.model_validate(dict(team)), **wired(post_team, database), db=database.client)


async def enter_the_team(
    database: AsyncDatabase, *, saison_id: str, team_id: Any, gruppe: str, trikot_farbe: str | None, **replaced: Any
) -> None:
    """`POST .../entry` of a club the league holds, any collection replaced by name."""

    await post_team_entry(
        saison_id=saison_id,
        entry_data=FLPostTeamEntryPayload.model_validate({"team_id": team_id, "gruppe": gruppe, "trikot_farbe": trikot_farbe}),
        **wired(post_team_entry, database, **replaced),
        db=database.client,
    )
