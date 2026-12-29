from collections.abc import Awaitable, Callable, Mapping
from functools import partial
from typing import Any

from fastapi import APIRouter
from pymongo import ASCENDING, ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.bewerbungen.services import (
    build_deletion_filter,
    build_ended_after_filter,
    build_lapsed_trainer_filter,
    build_reminder_filter,
    compose_lapsed_seats_update,
    compose_reminder_update,
    outbox_key,
    owed_deletion_notices,
    owed_link,
    people_with_address,
    pull_people_still_in,
    pull_schule_name,
    reminder_seats,
    unreachable_seats,
)
from app.api.outbox.crud import deliveries_of
from app.api.outbox.services import OwedMail, enqueue_mails
from app.api.saisons.services import has_started
from app.core.clock import days_after
from app.core.collections import Collection
from app.core.crud import (
    delete_many_from_db,
    patch_one_in_db,
    patch_past_the_version_in_db,
    pull_many_from_db,
)
from app.core.dependencies import (
    BewerbungenCollection,
    DBClient,
    GermanDay,
    GermanyNow,
    OutboxCollection,
    SaisonsCollection,
    SaisonTeamsCollection,
    TeamsCollection,
)
from app.core.middlewares import PASS
from app.core.recording import ACT_BY_SYSTEM, record_act
from app.core.security import SYSTEM_TIER
from app.core.transactions import Saved, pass_each, save_each
from app.shared.schemas.bounds import CONFIRMATION_DEADLINE_DAYS, LIST_LIMIT_DEFAULT
from app.shared.schemas.responses import FLSaisonRetentionResponse

# System tier: the sweep holds no session, so `bind_actor` would refuse it.
router = APIRouter(prefix="/bewerbungen", dependencies=SYSTEM_TIER)


@router.post(
    "/sweep",
    summary="Run every season's application clocks",
    openapi_extra=PASS,
)
async def sweep_saison(
    bewerbungen_collection: BewerbungenCollection,
    saisons_collection: SaisonsCollection,
    saison_teams_collection: SaisonTeamsCollection,
    teams_collection: TeamsCollection,
    outbox_collection: OutboxCollection,
    db: DBClient,
    today: GermanDay,
    germany_now: GermanyNow,
) -> FLSaisonRetentionResponse:
    """Run each season's application clocks as of today, each reminder and deletion notice owed in the write it belongs to.

    A row or a season that cannot be written is passed over, counted in `failed` and met again by the next pass, and
    what each clock erased is recorded in the action log.
    """

    async def sweep_one(saison_raw: Mapping[str, Any]) -> Saved[Any]:
        saison_id = str(saison_raw["_id"])
        # The walk's own read carries the status and the start: this season's own start is a clock too.
        saison_status = saison_raw.get("status")

        # Read once, here: no planned season stands below one that has ended, as no season is made while a planned one
        # stands, so no activation can land between this read and the clock it gates.
        ended_raw = None if saison_status == "active" else await saisons_collection.find_one(build_ended_after_filter(saison_id), {"status": 1})
        later_saison_status = ended_raw.get("status") if ended_raw is not None else None

        # The one row of a step the season takes whole, which a failure's line names.
        the_saison = [{"_id": saison_id}]

        async def erase(ids: list[Any], session: AsyncClientSession, *, label: str | None = None) -> int:
            """Applications gone with their one row, in their own transaction, so no deletion stands without its row."""

            result = await delete_many_from_db(collection=bewerbungen_collection, db_filter={"_id": {"$in": ids}}, session=session)
            if result.deleted_count:
                await record_act(
                    collection=bewerbungen_collection,
                    action="retention.bewerbungen",
                    by=ACT_BY_SYSTEM,
                    saison_id=saison_id,
                    label=label,
                    count=result.deleted_count,
                    session=session,
                )

            return result.deleted_count

        async def due_rows(db_filter: Mapping[str, Any], *, sort_by: list[tuple[str, int]] | None = None) -> list[Mapping[str, Any]]:
            """One read's worth of a clock's rows, each judged again in its own transaction; what the deadline leaves is the next pass's."""

            return await pull_many_from_db(
                collection=bewerbungen_collection, db_filter=db_filter, projection=["_id"], sort_by=sort_by, limit=LIST_LIMIT_DEFAULT
            )

        async def erase_due(clock: Mapping[str, Any], label: str) -> Saved[int]:
            """Owe each application `clock` takes its notices and erase it, one at a time, the clock judged again in each one's write."""

            async def erase_one(session: AsyncClientSession, row: Mapping[str, Any]) -> int:
                stored = await bewerbungen_collection.find_one({"_id": row["_id"], **clock}, session=session)
                if stored is None:
                    return 0

                notices = owed_deletion_notices(bewerbung_raw=stored, saison_id=saison_id)
                # The notice names no school, so a person whose school is in by another way would read that it is out.
                still_in = await pull_people_still_in(
                    bewerbung_raw=stored,
                    emails=[mail.to for mail in notices],
                    bewerbungen_collection=bewerbungen_collection,
                    saison_teams_collection=saison_teams_collection,
                    session=session,
                )
                # In the erasure's own write: nothing of the application is left to read once this commits.
                await enqueue_mails(
                    outbox_collection=outbox_collection,
                    session=session,
                    mails=[mail for mail in notices if mail.to not in still_in],
                    now=germany_now,
                )

                # Nobody decided this one, so its row is the office's one word of which school ended.
                schule = await pull_schule_name(bewerbung_raw=stored, teams_collection=teams_collection, session=session)

                return await erase([stored["_id"]], session, label=schule)

            return await save_each(db=db, rows=await due_rows(clock), save=erase_one, what="Application", clock=label)

        async def clear_the_trainer() -> Saved[int]:
            """Empty the seat of each Trainer who let their day pass, one application at a time, which then stands without one."""

            clock = build_lapsed_trainer_filter(saison_id=saison_id, today=today)

            async def clear_one(session: AsyncClientSession, row: Mapping[str, Any]) -> int:
                stored = await bewerbungen_collection.find_one({"_id": row["_id"], **clock}, {"kontakte": 1}, session=session)
                if stored is None:
                    return 0

                await patch_one_in_db(
                    collection=bewerbungen_collection,
                    db_filter={"_id": stored["_id"]},
                    update=compose_lapsed_seats_update(kontakte=stored["kontakte"], seats=["trainer"]),
                    session=session,
                    expected_version=None,
                    return_document=ReturnDocument.BEFORE,
                )
                await record_act(
                    collection=bewerbungen_collection,
                    action="retention.kontakte",
                    by=ACT_BY_SYSTEM,
                    saison_id=saison_id,
                    count=1,
                    session=session,
                )

                return 1

            return await save_each(db=db, rows=await due_rows(clock), save=clear_one, what="Application", clock="lapsed Trainer")

        async def remind() -> Saved[int]:
            """Stamp each seat due its one reminder and owe its person the mail, one application at a time."""

            clock = build_reminder_filter(saison_id=saison_id, today=today)

            async def remind_one(session: AsyncClientSession, row: Mapping[str, Any]) -> int:
                stored = await bewerbungen_collection.find_one({"_id": row["_id"], **clock}, session=session)
                if stored is None:
                    return 0

                # The seats' last mails, read in the same transaction: a seat whose mail did not arrive is not chased.
                states = await deliveries_of(
                    outbox_collection=outbox_collection, collection=Collection.BEWERBUNGEN, ids=[stored["_id"]], session=session
                )
                unreachable = unreachable_seats(row=stored, states=states)
                seats = reminder_seats(bewerbung_raw=stored, today=today, unreachable=unreachable)
                # One mail a person: an address is one person, whose one link answers every seat they hold.
                people = people_with_address(kontakte=stored.get("kontakte"), seats=seats)

                mails: list[OwedMail] = []
                if people:
                    # Built before any stamp, so a row the mail's facts refuse writes nothing.
                    mails = [
                        owed_link(
                            kind="bewerbung_reminder",
                            bewerbung_id=stored["_id"],
                            kontakte=stored["kontakte"],
                            confirmations=stored["confirmations"],
                            seats=held,
                            saison_id=saison_id,
                            # The day too: a re-send clears the stamp, and the seat's next reminder is a mail of its own.
                            key=outbox_key(stored["_id"], "reminder", held[0], today),
                        )
                        for _, held in people
                    ]
                    # Past the version: the stamp is mail bookkeeping no form saves, so a decision read before the pass
                    # still lands.
                    await patch_past_the_version_in_db(
                        collection=bewerbungen_collection,
                        db_filter={"_id": stored["_id"]},
                        update=compose_reminder_update(seats=[seat for _, held in people for seat in held], today=today),
                        session=session,
                    )
                # In the stamp's own transaction: a stamp never stands without its mail, nor a mail without its stamp.
                await enqueue_mails(outbox_collection=outbox_collection, session=session, mails=mails, now=germany_now)

                return len(mails)

            # Oldest first, as near the confirmation deadline's order as a key on the record comes, each seat keeping its own
            # day; `_id` makes the read the same whichever plan the server picks.
            rows = await due_rows(clock, sort_by=[("submitted_at", ASCENDING), ("_id", ASCENDING)])

            return await save_each(db=db, rows=rows, save=remind_one, what="Application", clock="reminder")

        # One write rather than one a row: no validator guards what it writes and no unique index the rows it takes, so no row
        # can fail alone, and a write that fails leaves every row due and is logged under the season.
        async def erase_all(db_filter: Mapping[str, Any], label: str) -> Saved[int]:
            """Erase every application `db_filter` takes, in one write."""

            async def erase_them(session: AsyncClientSession, _: Mapping[str, Any]) -> int:
                rows = await pull_many_from_db(
                    collection=bewerbungen_collection, db_filter=db_filter, projection=["_id"], limit=LIST_LIMIT_DEFAULT, session=session
                )
                ids = [row["_id"] for row in rows]

                return await erase(ids, session) if ids else 0

            return await save_each(db=db, rows=the_saison, save=erase_them, what="Season", clock=label)

        steps: list[Callable[[], Awaitable[Saved[Any]]]] = []
        # An active season accepts no application from its start, where a planned one past that date still does; ahead of the
        # deadline's clock and the reminder, since it leaves nobody to chase.
        if saison_status == "past" or (saison_status == "active" and has_started(start_date=str(saison_raw["start_date"]), today=today)):
            steps.append(partial(erase_due, {"saison_id": saison_id, "status": "submitted"}, "season's start"))
        # A declined application goes a confirmation deadline's days after the decision, that day included; the rule in the
        # query, as a read full of fresh decisions would hide a due one.
        declined = {
            "saison_id": saison_id,
            "status": "declined",
            "decision.made_at": {"$lte": days_after(day=today, days=-CONFIRMATION_DEADLINE_DAYS)},
        }
        steps.append(partial(erase_all, declined, "decline"))
        # An accepted application goes once a later season has ended, as its season row's blocks do.
        if later_saison_status == "past":
            steps.append(partial(erase_all, {"saison_id": saison_id, "status": "accepted"}, "acceptance"))
        # Every erasure before the reminder, which owes a mail only to an application still standing.
        steps += [
            partial(erase_due, build_deletion_filter(saison_id=saison_id, today=today), "confirmation deadline"),
            clear_the_trainer,
            remind,
        ]

        swept: Saved[Any] = Saved()
        for step in steps:
            saved = await step()
            swept.failed += saved.failed
            # The deadline cut it, and every later step would meet the same deadline.
            if saved.cut:
                swept.cut = True
                break

        return swept

    # Every status: a `future` season holds every open application.
    saisons = await pull_many_from_db(
        collection=saisons_collection, db_filter={}, projection=["status", "start_date"], sort_by=[("_id", ASCENDING)], limit=LIST_LIMIT_DEFAULT
    )
    walked = await pass_each(rows=saisons, run=sweep_one, what="Season", clock="application")

    return FLSaisonRetentionResponse(failed=walked.failed)
