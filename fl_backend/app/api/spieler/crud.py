from collections.abc import Mapping
from datetime import datetime
from typing import Any, NamedTuple

from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.api.aufstellungen.crud import erase_pupil_from_aufstellungen_in_session
from app.api.invitations.services import confirmed_recipients
from app.api.outbox.schemas import FLKaderNoticeData, FLKaderReleaseData, FLOutboxReference, FLOutboxTeam
from app.api.outbox.services import OwedMail, enqueue_mails
from app.api.photos.crud import remove_picture_in_session
from app.api.saisons.schemas import FLSaisonRules
from app.api.saisons.services import find_saison_past_refusal
from app.api.spielberichte.crud import empty_pupil_entries_in_session
from app.api.spieler.schemas import FLKaderRoom, FLSpielerRolle
from app.api.spieler.services import (
    build_live_kader_filter,
    build_live_rolle_filter,
    build_self_pupil_filter,
    build_waiting_kader_filter,
    find_full_kader_refusal,
    find_kader_rolle_refusal,
)
from app.api.teams.services import find_austritt_standing_refusal
from app.core.collections import Collection
from app.core.crud import (
    GERMAN_COLLATION,
    VERSION_FIELD,
    anchor_in_db,
    delete_many_from_db,
    patch_many_in_db,
    pull_and_anchor_one_in_db,
    pull_one_from_db,
    pull_whole_from_db,
    refuse,
)
from app.core.exceptions import FieldFault
from app.core.readonly import ReadCollection
from app.shared.schemas.custom import CustomObjectId


async def refuse_a_full_kader(
    *,
    saison_spieler_collection: AsyncCollection,
    saisons_collection: AsyncCollection,
    saison_id: str,
    # The season's rules, which the caller reads in this session beside whatever else of the season it needs: the
    # anchor below, not that read, is what closes the race.
    rules: FLSaisonRules,
    team_id: CustomObjectId,
    spieler_id: CustomObjectId,
    # Whether the row entering is a nominee's, which the caller reads or derives: a nominee stands outside the cap.
    nominee: bool,
    # Required: the anchor below is what closes the race, so forgetting the session has to be a
    # TypeError at the call rather than a silent reopening of it.
    session: AsyncClientSession,
) -> None:
    """Refuse `kader_full` when this team's squad for this season is already at the season's cap."""

    # A count is a read no snapshot re-validates, so two writers pass one figure unless this anchor puts them in one
    # write set; a nominee's write anchors too, contending with a window moved under the verdict that made them one.
    await anchor_in_db(
        collection=saisons_collection,
        db_filter={"_id": saison_id},
        session=session,
    )

    room = await pull_kader_room(
        saison_spieler_collection=saison_spieler_collection,
        saison_id=saison_id,
        team_id=team_id,
        rules=rules,
        excluding_spieler_id=spieler_id,
        session=session,
    )

    refuse(find_full_kader_refusal(room=room, nominee=nominee))


async def pull_kader_room(
    *,
    saison_spieler_collection: ReadCollection,
    saison_id: str,
    team_id: CustomObjectId,
    # Validated by the caller, so a season holding rules the model refuses fails there rather than admitting a player
    # against a bound nobody chose, or reading every squad as full.
    rules: FLSaisonRules,
    # The writing player, whose own row takes no place from them; `None` where the count is asked for nobody.
    excluding_spieler_id: CustomObjectId | None,
    session: AsyncClientSession | None,
) -> FLKaderRoom:
    """How many capped rows the squad holds and the season's cap on them."""

    # Under the squad index's collation, without which the count walks every squad row of every kept season.
    size = await saison_spieler_collection.count_documents(
        build_live_kader_filter(saison_id=saison_id, team_id=team_id, excluding_spieler_id=excluding_spieler_id),
        session=session,
        collation=GERMAN_COLLATION,
    )

    return FLKaderRoom(size=size, cap=rules.max_kader_size)


async def refuse_a_closed_kader(
    *,
    saisons_collection: AsyncCollection,
    saison_id: str,
    # Required: the anchor below closes the race.
    session: AsyncClientSession,
) -> None:
    """Refuse `saison_past` to a write moving a finished season's squad row, never to a person's own facts, which belong to no season."""

    # Anchored, so the status belongs to this write set: a rollover landing under the write conflicts and the retry
    # reads `past`.
    saison_raw = await pull_and_anchor_one_in_db(
        collection=saisons_collection, db_filter={"_id": saison_id}, projection=["status"], session=session
    )

    refuse(find_saison_past_refusal(saison_status=str(saison_raw["status"])))


async def find_a_taken_rolle(
    *,
    saison_spieler_collection: AsyncCollection,
    saisons_collection: AsyncCollection,
    saison_id: str,
    team_id: CustomObjectId,
    spieler_id: CustomObjectId,
    rolle: FLSpielerRolle | None,
    # Required: the anchor below closes the race.
    session: AsyncClientSession,
) -> FieldFault | None:
    """`kader_rolle_taken` when another live row in this squad already holds `rolle`, for the caller's one collecting call."""

    # Before the anchor: a row holding no role competes with nobody, so there is no count to protect.
    if rolle is None:
        return None

    # Its own anchor rather than the cap's: a caller running this without `refuse_a_full_kader` --
    # a representative's edit, which cannot cross the cap -- would otherwise let two captains through.
    await anchor_in_db(
        collection=saisons_collection,
        db_filter={"_id": saison_id},
        session=session,
    )

    taken = (
        await saison_spieler_collection.find_one(
            build_live_rolle_filter(saison_id=saison_id, team_id=team_id, rolle=rolle, excluding_spieler_id=spieler_id),
            projection={"_id": 1},
            session=session,
            # The squad index's, without which the match walks every squad row of every kept season.
            collation=GERMAN_COLLATION,
        )
    ) is not None

    return find_kader_rolle_refusal(rolle=rolle, taken=taken)


async def another_pupil_holds(
    *,
    spieler_collection: ReadCollection,
    # Folded, the form `spieler.email` stores.
    identifier: str,
    spieler_id: CustomObjectId,
    # The writing transaction's, so the judgement is read where the write lands; `None` for the link's view alone.
    session: AsyncClientSession | None,
) -> bool:
    """Whether a pupil other than this one signs in on the address."""

    # One holder at most, `uniq_spieler_email` being unique, so the one read is compared rather than
    # narrowed by an `_id` term the composed filter would part from the address under `$and`.
    holder = await spieler_collection.find_one(build_self_pupil_filter(identifier), projection={"_id": 1}, session=session)

    return holder is not None and holder["_id"] != spieler_id


def kader_row_notice_key(*, row: Mapping[str, Any], data: FLKaderNoticeData) -> str:
    """A squad row's notice key by its count after the write, which every retirement and return raises, so each owes its own."""

    return f"{Collection.SAISON_SPIELER}/{row['_id']}/{data.kind}/{row[VERSION_FIELD]}"


async def owe_the_kader_notice(
    *,
    spieler_collection: AsyncCollection,
    outbox_collection: AsyncCollection,
    spieler_id: CustomObjectId,
    data: FLKaderNoticeData,
    key: str,
    now: datetime,
    # Required: the mail is owed by the write whose transaction this is.
    session: AsyncClientSession,
) -> None:
    """The pupil's one mail of their squad row's write, to the address their record holds."""

    person_raw = await pull_one_from_db(collection=spieler_collection, db_filter={"_id": spieler_id}, projection=["email"], session=session)
    await enqueue_mails(
        outbox_collection=outbox_collection,
        session=session,
        mails=[OwedMail(key=key, to=str(person_raw["email"]), data=data)],
        now=now,
    )


class KaderReleased(NamedTuple):
    # The name the club plays the season under.
    team: str
    rows: int


async def release_the_kader(
    *,
    saison_spieler_collection: AsyncCollection,
    saison_teams_collection: AsyncCollection,
    saisons_collection: AsyncCollection,
    outbox_collection: AsyncCollection,
    saison_id: str,
    team_id: CustomObjectId,
    # The one pupil the press names, `None` for the whole squad.
    spieler_id: CustomObjectId | None,
    today: str,
    # Drawn outside the transaction: a retried one owes this press's mails once, and a later press its own.
    nonce: str,
    now: datetime,
    # Required: the anchor below closes the race, and the mails are owed by this transaction.
    session: AsyncClientSession,
) -> KaderReleased:
    """Release the squad's waiting rows as of `today`, and mail each confirmed seat their number where any waited."""

    # First: nothing released repairs a season that has ended, whose squads are its record.
    await refuse_a_closed_kader(saisons_collection=saisons_collection, saison_id=saison_id, session=session)

    row = await pull_one_from_db(
        collection=saison_teams_collection,
        db_filter={"saison_id": saison_id, "team_id": team_id},
        projection=["name", "kontakte", "austritt"],
        session=session,
    )
    refuse(find_austritt_standing_refusal(stored=row.get("austritt")))

    team = str(row["name"])
    # Read by the squad index, then written by id: the write takes the rows this transaction read.
    waiting = await pull_whole_from_db(
        collection=saison_spieler_collection,
        db_filter={
            **build_waiting_kader_filter(saison_id=saison_id, team_id=team_id),
            **({} if spieler_id is None else {"spieler_id": spieler_id}),
        },
        projection=["_id"],
        collation=GERMAN_COLLATION,
        session=session,
    )
    if not waiting:
        return KaderReleased(team=team, rows=0)

    # Through the count: the release is the league's act on what the squad pages show.
    await patch_many_in_db(
        collection=saison_spieler_collection,
        db_filter={"_id": {"$in": [kader["_id"] for kader in waiting]}},
        update={"$set": {"released_on": today}},
        session=session,
    )
    data = FLKaderReleaseData(kind="kader_released", team=team, saison_id=saison_id, count=len(waiting))
    await enqueue_mails(
        outbox_collection=outbox_collection,
        session=session,
        mails=[
            OwedMail(
                key=f"{Collection.SAISON_TEAMS}/{row['_id']}/kader_released/{nonce}/{recipient.seat}",
                to=recipient.email,
                data=data,
                # About the club's row with no seat, since on a seat the team editor would read it as that seat's link.
                reference=FLOutboxReference(collection=Collection.SAISON_TEAMS, id=row["_id"], seat=None),
                team=FLOutboxTeam(saison_id=saison_id, team_id=team_id),
            )
            for recipient in confirmed_recipients(kontakte=row.get("kontakte"))
        ],
        now=now,
    )

    return KaderReleased(team=team, rows=len(waiting))


class PersonErased(NamedTuple):
    spieler: int
    saison_spieler: int


async def erase_person_in_session(
    *,
    spieler_collection: AsyncCollection,
    saison_spieler_collection: AsyncCollection,
    spielberichte_collection: AsyncCollection,
    aufstellungen_collection: AsyncCollection,
    pictures_collection: AsyncCollection,
    # A pupil the caller has judged erasable, which nothing here asks again.
    spieler_id: CustomObjectId,
    now: datetime,
    # Required, so a caller forgetting it is a TypeError rather than writes committing one by one.
    session: AsyncClientSession,
) -> PersonErased:
    """Empty their report and played line-up entries, drop their other ones, remove them, their photo and their squad rows."""

    # Before any write, so an id no person holds is a 404 rather than an erasure of nothing.
    await pull_one_from_db(collection=spieler_collection, db_filter={"_id": spieler_id}, projection={"_id": 1}, session=session)

    # Before the removal, as the erasure reaches every reference to a person before the person: an
    # entry left naming the id names a row nothing holds.
    await empty_pupil_entries_in_session(spielberichte_collection=spielberichte_collection, spieler_id=spieler_id, session=session)
    await erase_pupil_from_aufstellungen_in_session(
        aufstellungen_collection=aufstellungen_collection, spieler_id=spieler_id, now=now, session=session
    )
    await remove_picture_in_session(pictures_collection=pictures_collection, db_filter={"owner_id": spieler_id}, session=session)

    # The squad rows first: the public read starts from them and drops a row whose person its `$lookup` cannot
    # find, so a row left behind is orphaned invisibly rather than surfacing as a fault somebody would notice.
    erased_rows = await delete_many_from_db(collection=saison_spieler_collection, db_filter={"spieler_id": spieler_id}, session=session)
    erased_person = await delete_many_from_db(collection=spieler_collection, db_filter={"_id": spieler_id}, session=session)

    return PersonErased(spieler=erased_person.deleted_count, saison_spieler=erased_rows.deleted_count)
