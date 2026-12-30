"""Database access, a `*_one_*` helper raising `DocumentNotFoundError` on a miss and a write helper's `session` taking no default."""

from collections.abc import Mapping, Sequence
from datetime import datetime
from http import HTTPStatus
from typing import Any, Final

from pydantic import BaseModel, Field
from pymongo import ReturnDocument, UpdateOne
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection
from pymongo.errors import BulkWriteError, DuplicateKeyError
from pymongo.results import DeleteResult, InsertManyResult, InsertOneResult, UpdateResult

from app.core.codes import Code
from app.core.collections import EDITED_COLLECTIONS
from app.core.exceptions import (
    APIError,
    DocumentNotFoundError,
    FieldCheck,
    FieldRefusal,
    faults_of,
    link_invalid,
)
from app.core.readonly import ReadCollection

# „Ö“ sits beside „O“ and a lower-case initial beside its capital, ordered per read rather than by
# a collection default, since a collated operation cannot use a simple-collation index on a string bound.
GERMAN_COLLATION: Mapping[str, Any] = {"locale": "de"}

# „Buche“ and „buche“ as one name, which the German collation above tells apart; accents still differ at this strength.
GERMAN_CASELESS_COLLATION: Mapping[str, Any] = {"locale": "de", "strength": 2}


async def pull_one_from_db(
    *,
    collection: ReadCollection,
    db_filter: Mapping[str, Any],
    projection: Mapping[str, Any] | list[str] | None = None,
    session: AsyncClientSession | None = None,
) -> Mapping[str, Any]:
    """`session` is what makes a read inside a transaction see that transaction's own writes."""

    doc = await collection.find_one(filter=db_filter, projection=projection or {}, session=session)
    if doc is None:
        raise DocumentNotFoundError()

    return doc


async def pull_and_anchor_one_in_db(
    *,
    collection: AsyncCollection,
    db_filter: Mapping[str, Any],
    projection: Mapping[str, Any] | list[str],
    session: AsyncClientSession,
) -> Mapping[str, Any]:
    """The document a judgement reads, anchored as `anchor_in_db` anchors in the same command, so a rival writing it since conflicts.

    Past the `version`, as every anchor is: it changes nothing a form saves.
    """

    doc = await collection.find_one_and_update(filter=db_filter, update={"$inc": {ANCHOR_FIELD: 1}}, projection=projection, session=session)
    if doc is None:
        raise DocumentNotFoundError()

    return doc


async def pull_by_token(
    *,
    collection: ReadCollection,
    db_filter: Mapping[str, Any],
    projection: Mapping[str, Any],
    # An answer's read passes its transaction's, so a second press is refused by the first answer it sees.
    session: AsyncClientSession | None = None,
) -> Mapping[str, Any]:
    """The record a mailed link's token opens, a miss answering `link_invalid` rather than `document_not_found`."""

    doc = await collection.find_one(filter=db_filter, projection=projection, session=session)
    if doc is None:
        raise link_invalid()

    return doc


async def pull_many_from_db(
    *,
    collection: ReadCollection,
    db_filter: Mapping[str, Any],
    # Stated by every caller, since a set past it is cut in silence; a judgement over a whole set reads `pull_whole_from_db`.
    limit: int,
    sort_by: Sequence[tuple[str, int]] | None = None,
    projection: Mapping[str, Any] | list[str] | None = None,
    collation: Mapping[str, Any] | None = None,
    session: AsyncClientSession | None = None,
) -> list[Mapping[str, Any]]:
    """Up to `limit` documents, `collation` governing the whole read, `sort_by` included."""

    cursor = collection.find(filter=db_filter, projection=projection or {}, collation=collation, session=session)

    if sort_by is not None:
        cursor = cursor.sort(sort_by)

    return await cursor.limit(limit).to_list(length=limit)


async def pull_whole_from_db(
    *,
    collection: ReadCollection,
    db_filter: Mapping[str, Any],
    sort_by: Sequence[tuple[str, int]] | None = None,
    projection: Mapping[str, Any] | list[str] | None = None,
    collation: Mapping[str, Any] | None = None,
    session: AsyncClientSession | None = None,
) -> list[Mapping[str, Any]]:
    """Every document `db_filter` matches, uncapped, since a judgement missing one row answers wrongly."""

    cursor = collection.find(filter=db_filter, projection=projection or {}, collation=collation, session=session)

    if sort_by is not None:
        cursor = cursor.sort(sort_by)

    return await cursor.to_list(length=None)


# Every document of an `EDITED_COLLECTIONS` member carries this count: 0 when created, and raised by every update
# through the patch helpers below. A save passes the count its form was read at as `expected_version`, and matches
# only while the count stands there: MongoDB's documented pattern, "include the expected current value in the update
# filter" (the manual's write-operations atomicity page), Mongoose's `optimisticConcurrency`.
#
# The count is scoped by field, as that option is with `exclude`: it counts the writes to what a form shows and saves.
# A write to a field no form saves goes through `patch_past_the_version_in_db` and leaves the count standing, so it
# refuses no save of a form read before it.
VERSION_FIELD: Final = "version"


def composite_version(*documents: Mapping[str, Any]) -> int:
    """The one count an editor saves on: its documents' versions added, which over the same documents stands only while none has moved."""

    return sum(int(document[VERSION_FIELD]) for document in documents)


def find_stale_save_refusal(*documents: Mapping[str, Any], version: int) -> APIError | None:
    """`version_stale`: one of the documents an editor saves together has moved since it read them."""

    if composite_version(*documents) == version:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.VERSION_STALE)


def find_stale_first_save_refusal(saved: Mapping[str, Any] | None, *, version: int | None) -> APIError | None:
    """`version_stale` for the save of a document its form's first save creates.

    A null `version` says the form showed no document, and matches only absence: a first save committed since refuses
    it, as a number refuses once the document moved or went.
    """

    if (None if saved is None else int(saved[VERSION_FIELD])) == version:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.VERSION_STALE)


def _versioned(collection: AsyncCollection, update: Mapping[str, Any]) -> Mapping[str, Any]:
    """`update` raising the version, on a collection whose documents count their writes."""

    if collection.name not in EDITED_COLLECTIONS:
        return update

    return {**update, "$inc": {**update.get("$inc", {}), VERSION_FIELD: 1}}


async def patch_one_in_db(
    *,
    collection: AsyncCollection,
    db_filter: Mapping[str, Any],
    update: Mapping[str, Any],
    session: AsyncClientSession | None,
) -> Mapping[str, Any]:
    """One document's update, answering it as written; a form's save is `save_one_in_db`'s, which checks the version it read."""

    document = await collection.find_one_and_update(
        filter=db_filter, update=_versioned(collection, update), session=session, return_document=ReturnDocument.AFTER
    )
    if document is None:
        raise DocumentNotFoundError()

    return document


async def save_one_in_db(
    *,
    collection: AsyncCollection,
    db_filter: Mapping[str, Any],
    update: Mapping[str, Any],
    expected_version: int,
    session: AsyncClientSession | None,
) -> Mapping[str, Any]:
    """`patch_one_in_db` for a form's save, refused `version_stale` once another write has raised the version the form read."""

    if collection.name not in EDITED_COLLECTIONS:
        raise ValueError(f"{collection.name} is in no EDITED_COLLECTIONS, so a write to it checks no {VERSION_FIELD}")

    try:
        return await patch_one_in_db(
            collection=collection, db_filter={**db_filter, VERSION_FIELD: expected_version}, update=update, session=session
        )
    except DocumentNotFoundError as error:
        # A removed document reads as a changed one, as no second read tells the two apart.
        raise APIError(HTTPStatus.CONFLICT, Code.VERSION_STALE) from error


def _changed_by(db_filter: Mapping[str, Any], update: Mapping[str, Any]) -> Mapping[str, Any]:
    """`db_filter` narrowed to the documents a `$set` of plain paths changes, so the version's `$inc` raises no other's."""

    fields = update.get("$set")
    if set(update) != {"$set"} or not fields or any("$" in path for path in fields):
        return db_filter

    return {"$and": [db_filter, {"$or": [{path: {"$ne": value}} for path, value in fields.items()]}]}


async def patch_many_in_db(
    *,
    collection: AsyncCollection,
    db_filter: Mapping[str, Any],
    update: Mapping[str, Any],
    # An update using them keeps the caller's filter unnarrowed, so that filter matches only the documents holding an
    # element to change.
    array_filters: Sequence[Mapping[str, Any]] | None = None,
    session: AsyncClientSession | None,
) -> UpdateResult:
    """The driver's result; on an edited collection a document the update would leave as it stands keeps its version."""

    matched = _changed_by(db_filter, update) if collection.name in EDITED_COLLECTIONS else db_filter

    return await collection.update_many(filter=matched, update=_versioned(collection, update), array_filters=array_filters, session=session)


# The one field every anchor advances: one rather than one per rule, so a further rule decided on the
# same document takes it with no decision, and two writers contending on it is a retry.
ANCHOR_FIELD: Final = "bounded_writes"


class Anchored(BaseModel):
    """The stored anchor count a record model inherits: absent until the first anchor, and withheld from every answer."""

    anchors: int = Field(default=0, validation_alias=ANCHOR_FIELD, exclude=True)


async def is_held_elsewhere(
    *,
    collection: AsyncCollection,
    key: str,
    value: Any,
    # The document the write saves, whose own value is no other's; `None` for a create.
    own_id: Any,
    # Required: asked in the write's transaction, so a retry asks it again.
    session: AsyncClientSession,
    # The unique index's own, so the read finds what the index would refuse and walks its keys.
    collation: Mapping[str, Any] | None = None,
) -> bool:
    """Whether another document holds `value` at `key`, a retired one included, so a typed field is refused before the index."""

    db_filter: dict[str, Any] = {key: value} if own_id is None else {key: value, "_id": {"$ne": own_id}}

    return await collection.find_one(db_filter, projection={"_id": 1}, collation=collation, session=session) is not None


async def patch_past_the_version_in_db(
    *,
    collection: AsyncCollection,
    db_filter: Mapping[str, Any],
    update: Mapping[str, Any],
    # Required: the write's own transaction, in which its caller read what it judged, so two such writes to one
    # document conflict and the later is judged again.
    session: AsyncClientSession,
) -> int:
    """Write fields no form saves onto the documents the filter names, each one's `version` left standing, and answer how many it matched.

    A way past the count, for seven kinds of write: an anchor, which changes nothing a reader sees; a link's
    hash, minted when its mail is handed out; a person's own press on their own block, a consent moved or a seat
    confirmed; an administrator's entry of a withdrawal its person asked for by mail, which moves what their press
    moves; an erasure or an address change rewriting `schein_seen_by` where an erased or moved administrator stood as
    who looked at a licence; the referees' pass clearing `schein_seen_by` once the licence it vouches for has run out; and a job
    writing only bookkeeping no form saves, a reminder stamped, so no administrator's save is
    refused over mail bookkeeping. A press names the state it moves in `db_filter`, or judges
    it on a read inside `session`, so a second press finds it moved: the count is not what holds a press.

    Never for a field a form saves: a save read before such a write would then put the old value back unrefused. A
    job or a fan-out changing a field a form saves goes through `patch_one_in_db` or `patch_many_in_db`, which raise the
    count.
    """

    return (await collection.update_many(filter=db_filter, update=update, session=session)).matched_count


async def anchor_in_db(
    *,
    collection: AsyncCollection,
    db_filter: Mapping[str, Any],
    # Required: committed on its own, an anchor conflicts with nobody.
    session: AsyncClientSession,
) -> None:
    """Write the documents a judgement inside this transaction is scoped by, so a rival writing them conflicts."""

    # `$inc`, never a `$set` of a constant, which rewrites nothing the second time and joins no write set.
    await patch_past_the_version_in_db(collection=collection, db_filter=db_filter, update={"$inc": {ANCHOR_FIELD: 1}}, session=session)


async def anchor_mailboxes_in_db(
    *,
    collection: AsyncCollection,
    ids: Sequence[str],
    at: datetime,
    session: AsyncClientSession,
) -> None:
    """`anchor_in_db` over documents nothing else creates: a press makes its own, and each lapses by the `at` last written."""

    if not ids:
        return

    await collection.bulk_write(
        [UpdateOne({"_id": anchor_id}, {"$inc": {ANCHOR_FIELD: 1}, "$set": {"anchored_at": at}}, upsert=True) for anchor_id in ids],
        session=session,
    )


async def post_one_to_db(
    *,
    collection: AsyncCollection,
    document: Mapping[str, Any],
    session: AsyncClientSession | None,
) -> InsertOneResult:
    return await collection.insert_one(document=_created(collection, document), session=session)


async def post_many_to_db(
    *,
    collection: AsyncCollection,
    documents: Sequence[Mapping[str, Any]],
    # Required: `insert_many` is ordered and not atomic, so a refused document leaves every one before it written, and
    # only the caller's transaction, aborting, takes them back.
    session: AsyncClientSession,
) -> InsertManyResult:
    """The driver's result, unwrapped: `inserted_ids` is in input order, so a caller can pair an id back to what it sent."""

    try:
        return await collection.insert_many(documents=[_created(collection, document) for document in documents], session=session)
    except BulkWriteError as failure:
        if (refusal := _duplicate_key_of(failure)) is not None:
            raise refusal from failure
        raise


def _created(collection: AsyncCollection, document: Mapping[str, Any]) -> Mapping[str, Any]:
    """`document` with its version at 0 where its collection is edited, so its first read serves one."""

    return {**document, VERSION_FIELD: 0} if collection.name in EDITED_COLLECTIONS else document


# The server's code for a unique index's refusal: the driver exports no name for it and compares the number itself.
DUPLICATE_KEY_ERROR = 11000


def _duplicate_key_of(failure: BulkWriteError) -> DuplicateKeyError | None:
    """So a batch answers 409 `duplicate_key` as one insert does, unless a write-concern error beside it says more."""

    report = failure.details or {}
    errors = report.get("writeErrors") or []
    if not errors or report.get("writeConcernErrors") or any(error.get("code") != DUPLICATE_KEY_ERROR for error in errors):
        return None

    first = errors[0]

    return DuplicateKeyError(first.get("errmsg", ""), DUPLICATE_KEY_ERROR, first)


async def delete_many_from_db(
    *,
    collection: AsyncCollection,
    db_filter: Mapping[str, Any],
    # Required: a removal is one half of what the caller does in its transaction.
    session: AsyncClientSession,
) -> DeleteResult:
    return await collection.delete_many(filter=db_filter, session=session)


async def aggregate_many_from_db(
    *,
    collection: ReadCollection,
    pipeline: Sequence[Mapping[str, Any]],
    collation: Mapping[str, Any] | None = None,
    session: AsyncClientSession | None = None,
    limit: int | None = None,
) -> list[Mapping[str, Any]]:
    """`limit` caps the cursor's iteration alone, and is unset by default, as a number here would drop documents in silence."""

    cursor = await collection.aggregate(pipeline, collation=collation, session=session)

    return await cursor.to_list(length=limit)


def refuse(refusal: APIError | None) -> None:
    """One gate, never varargs, which would run every check after one has refused: a gate stops the write ahead of the boxes."""

    if refusal is not None:
        raise refusal


def refuse_faults(*checks: FieldCheck) -> None:
    """Every fault these field checks found, raised as one refusal naming each box; nothing where none found one."""

    faults = faults_of(checks)
    if faults:
        raise FieldRefusal(faults)


async def set_inactive_since(
    *,
    collection: AsyncCollection,
    db_filter: Mapping[str, Any],
    when: str | None,
    session: AsyncClientSession | None,
) -> Mapping[str, Any] | None:
    """Retire a row at `when`, or revive it at `None`, answering the row moved, or `None` where it already stood so."""

    # The write matches a row it would move alone: the stamp is the day the row left, so a second retire, from a second
    # open tab say, keeps that day and raises no version.
    try:
        return await patch_one_in_db(
            collection=collection,
            db_filter={**db_filter, "inactive_since": {"$ne": None} if when is None else None},
            update={"$set": {"inactive_since": when}},
            session=session,
        )
    except DocumentNotFoundError:
        await pull_one_from_db(collection=collection, db_filter=db_filter, projection=["_id"], session=session)
        return None


async def insert_live(
    *,
    collection: AsyncCollection,
    document: Mapping[str, Any],
    session: AsyncClientSession | None,
) -> InsertOneResult:
    """`inactive_since` is on no create payload, so a create states it here rather than in each router."""

    return await post_one_to_db(collection=collection, document={**document, "inactive_since": None}, session=session)
