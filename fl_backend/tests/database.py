"""The bound each case runs under, the client per url, a case's database and a module's corpus judged after use, a validator failing a write."""

import asyncio
import io
from collections.abc import AsyncGenerator, Awaitable, Callable, Coroutine, Iterable, Mapping, Sequence
from contextlib import AsyncExitStack, asynccontextmanager, redirect_stdout
from typing import Any

import pymongo
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.uri_parser import parse_uri

from app.core.collections import Collection
from app.core.concurrency import concurrently
from app.core.constraints import apply_constraints
from app.core.db import new_client
from app.core.middlewares import REQUEST_DEADLINE_S
from app.readback import read_back

# MongoDB's code for a document a `$jsonSchema` refused, which the driver names nowhere; asserted on rather than caught
# broadly, so no other failure passes as the refusal a case drives.
DOCUMENT_VALIDATION_FAILED = 121


async def refuse_writes_breaking(database: AsyncDatabase, collection: Collection, schema: Mapping[str, Any]) -> None:
    """A `$jsonSchema` refusing every write to `collection` that breaks `schema`, so a case fails one write mid-transaction."""

    await database.command("collMod", str(collection), validator={"$jsonSchema": dict(schema)}, validationLevel="strict")


# One collection's enforcement: any validator a case installed, both validation modes, and every index it carries.
Enforcement = dict[str, Any]
Schema = dict[str, Enforcement]

# A url's options never enter the key, so two spellings of one server, one adding `appName` for a fail point, share one
# baseline rather than one rebuild dropping what the other's baseline lists.
_Key = tuple[tuple[tuple[str, int], ...], str]

# A module global rather than a fixture, since the runner a case enters takes no fixture; the tier -- one
# worker of it, under `-n` -- runs in one process.
_BUILT: dict[_Key, tuple[bool, Schema]] = {}

# A module global, as `_BUILT` is. A client belongs to the loop it first ran on, and every async case and fixture runs
# on the session's.
_CLIENTS: dict[str, AsyncMongoClient] = {}

# Bounds each close. A serial `pytest -m db` may have stopped the containers by the time the session's loop closes its
# clients, so a close would otherwise wait pymongo's selection timeout per client.
_CLOSE_TIMEOUT_S = 2.0

# The longest a case waits on purpose: the request deadline's cuts wait out a whole deadline and the aborts' grace
# after it, which these 10 s past the deadline hold.
LONGEST_WAIT_S = REQUEST_DEADLINE_S + 10

# MongoDB's default `transactionLifetimeLimitSeconds`, which the test servers keep
# (https://www.mongodb.com/docs/manual/reference/parameters/#mongodb-parameter-param.transactionLifetimeLimitSeconds).
SERVER_TRANSACTION_LIFETIME_S = 60

# Under the server's transaction lifetime, so a rival deadlocked on its write's own transaction fails the case by name
# before the server's abort lets a retry pass it; above the longest wait, so no case that would finish is cut.
CASE_BOUND_S = 30.0

assert LONGEST_WAIT_S < CASE_BOUND_S < SERVER_TRANSACTION_LIFETIME_S, (
    "the case bound must cut no case that would finish, and a deadlock before the server frees it"
)

_UNFINISHED = (
    "{what} ran past {bound:g} s and was cancelled. Where it waits inside a write's transaction, the likely cause is a"
    " rival run inside that write which waits on the write's own transaction: run the rival before the write it contends"
    " with."
)


async def bounded[T](work: Awaitable[T], *, what: str = "this", bound_s: float = CASE_BOUND_S) -> T:
    """`work` under `bound_s`, cancelled and unwound past it; a `TimeoutError` the work raises itself passes as it was."""

    bound = asyncio.timeout(bound_s)
    try:
        async with bound:
            return await work
    # Any failure, not the `TimeoutError` alone: work the bound cut can raise something else as it unwinds, a run of
    # `concurrently` crashing in its cleanup among them, and the cut is still what stopped it.
    except Exception as raised:
        if bound.expired():
            raise TimeoutError(_UNFINISHED.format(what=what, bound=bound_s)) from raised
        raise


async def close_the_shared_clients() -> None:
    """Every client `shared_client` opened, closed on the session's loop before it stops, since `close` is a coroutine."""

    while _CLIENTS:
        _, client = _CLIENTS.popitem()
        # Only a deadline bounds `close`, which selects a server to end the sessions; the error a deadline raises there is
        # swallowed, as a driver must ignore an `endSessions` failure.
        with pymongo.timeout(_CLOSE_TIMEOUT_S):
            await client.close()


def shared_client(url: str) -> AsyncMongoClient:
    """One client per url for the whole tier, connecting on its first operation: a handshake costs a client, not a case."""

    client = _CLIENTS.get(url)
    if client is None:
        client = _CLIENTS[url] = new_client(url)

    return client


_DRIFT = (
    "'{database}' carries enforcement this session did not build ({moved}). A body that installs a validator, or adds or drops"
    " an index, must say so where it seeds -- pass `mutates_schema=True` -- or what it changed poisons every test after it."
)

_REFUSED = (
    "'{database}' holds documents their collection's record model refuses, as `python -m app.readback` would after a"
    " deploy:\n{lines}\nA seed holds the shape a write stores, so a case never passes on a document no write leaves; a"
    " write leaving one is a defect. A body storing one on purpose names why in `stores_a_refused_shape`."
)


async def _refused_records(client: AsyncMongoClient, name: str) -> str | None:
    """Every document the read-back refuses, as it names them, through its own judgement rather than a copy of it."""

    printed = io.StringIO()
    with redirect_stdout(printed):
        refused = await read_back(client, name)

    return printed.getvalue() if refused else None


def _data(infos: Iterable[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    """Views and `system.*` are listed beside real collections and answer neither a validator nor `delete_many`."""

    return [info for info in infos if info.get("type") == "collection" and not str(info["name"]).startswith("system.")]


def _indexes(specs: Iterable[Mapping[str, Any]]) -> dict[str, Any]:
    """`v` dropped: an index's format version tracks the server rather than anything a test body did."""

    return {spec["name"]: {key: list(value.items()) if key == "key" else value for key, value in spec.items() if key != "v"} for spec in specs}


def _enforcement(info: Mapping[str, Any], specs: Iterable[Mapping[str, Any]]) -> Enforcement:
    options = info.get("options") or {}

    return {
        "validator": options.get("validator"),
        # Both modes, not the validator alone: `warn` turns every refusal this tier asserts into an
        # acceptance while the validator itself compares byte-identical.
        "level": options.get("validationLevel"),
        "action": options.get("validationAction"),
        # `listCollections` cannot see an index and `delete_many` does not touch one, so without this
        # a dropped unique index silently changes what a neighbour's duplicate insert does.
        "indexes": _indexes(specs),
    }


async def _index_specs(database: AsyncDatabase, name: str) -> Sequence[Mapping[str, Any]]:
    """`list_indexes` hands its cursor back through a coroutine, so a run beside others needs a call of its own to await twice."""

    return await (await database[name].list_indexes()).to_list(length=None)


async def _schema(database: AsyncDatabase) -> Schema:
    infos = _data(await (await database.list_collections()).to_list(length=None))
    # Concurrently: one `listIndexes` per collection is the whole added cost of naming the culprit.
    specs = await concurrently(*(_index_specs(database, info["name"]) for info in infos))

    return {info["name"]: _enforcement(info, found) for info, found in zip(infos, specs, strict=True)}


def _enforces(enforcement: Enforcement) -> bool:
    """Whether a collection carries more than an ordinary insert creates, which is itself and an `_id_` index."""

    return enforcement["validator"] is not None or bool(enforcement["indexes"].keys() - {"_id_"})


def _moved(baseline: Schema, present: Schema) -> list[str]:
    """Every collection whose enforcement differs from what the last call left."""

    gone = baseline.keys() - present.keys()
    changed = {name for name, found in present.items() if name in baseline and found != baseline[name]}
    # An addition counts too: a `constraints=False` database starts empty, so a validator a body
    # builds onto a collection it seeded is compared against nothing at all.
    added = {name for name, found in present.items() if name not in baseline and _enforces(found)}
    return sorted(gone | changed | added)


def _guard(message: str, name: str, baseline: Schema, present: Schema) -> None:
    if moved := _moved(baseline, present):
        raise AssertionError(message.format(database=name, moved=", ".join(moved)))


def _key(url: str, name: str) -> _Key:
    return tuple(sorted(parse_uri(url)["nodelist"])), name


def _reusable(key: _Key, constraints: bool) -> Schema | None:
    """The baseline to clear against, or `None` when this database has to be built."""

    built = _BUILT.get(key)
    if built is None or built[0] != constraints:
        return None

    return built[1]


async def _build(client: AsyncMongoClient, database: AsyncDatabase, constraints: bool) -> Schema:
    await client.drop_database(database.name)
    if constraints:
        await apply_constraints(database)

    return await _schema(database)


async def _clear(database: AsyncDatabase, baseline: Schema) -> None:
    """Isolation without rebuilding a schema no test changed: every collection the last call left is emptied."""

    # Concurrently: ten sequential round trips is most of what building the schema once saves.
    await concurrently(*(database[name].delete_many({}) for name in baseline))


@asynccontextmanager
async def a_clean_database(
    url: str,
    name: str,
    *,
    constraints: bool = True,
    # A body that installs a validator or moves an index, which the next caller then rebuilds.
    mutates_schema: bool = False,
    # Why a body stores on purpose a document its record model refuses.
    stores_a_refused_shape: str | None = None,
) -> AsyncGenerator[tuple[AsyncMongoClient, AsyncDatabase]]:
    """The tier's client and a database emptied on a schema built once, its schema and each document's shape judged as it leaves."""

    # Shared; closing it belongs to `close_the_shared_clients` as the session's loop ends, so a body that raises leaves
    # the next test a client rather than none.
    client = shared_client(url)
    key = _key(url, name)
    database = client[name]

    baseline = _reusable(key, constraints)
    # Dropped before either path runs: a build or a clear that raises would otherwise leave an
    # entry describing a database that no longer matches it, failing the next test for this one.
    _BUILT.pop(key, None)

    if baseline is None:
        baseline = await _build(client, database, constraints)
    else:
        await _clear(database, baseline)

    yield client, database

    # After the body rather than before the next one, so the test pytest names is the one that
    # moved the schema -- and so being last, or alone under `-k`, cannot exempt a body from this.
    if not mutates_schema:
        present = await _schema(database)
        _guard(_DRIFT, name, baseline, present)
        _BUILT[key] = (constraints, present)

    if stores_a_refused_shape is None and (refused := await _refused_records(client, name)):
        raise AssertionError(_REFUSED.format(database=name, lines=refused))


# One module's shared corpus: every collection it holds, each as its documents in an order two
# reads of an untouched database agree on.
Corpus = dict[str, list[str]]

_WROTE = (
    "'{database}' holds documents its seed did not put there ({moved}). A module sharing one corpus across its tests admits reads"
    " alone: a body that writes hands the next test a corpus nobody seeded, and fails it somewhere else entirely."
)


async def _corpus(database: AsyncDatabase) -> Corpus:
    """Views and `system.*` are listed beside real collections and hold nothing a seed put there."""

    names = [info["name"] for info in _data(await (await database.list_collections()).to_list(length=None))]
    found = await concurrently(*(database[name].find().to_list(length=None) for name in names))

    return {name: sorted(repr(document) for document in documents) for name, documents in zip(names, found, strict=True)}


def _moved_documents(seeded: Corpus, present: Corpus) -> list[str]:
    return sorted(name for name in seeded.keys() | present.keys() if seeded.get(name) != present.get(name))


@asynccontextmanager
async def held_corpus[T](
    url: str,
    name: str,
    seed: Callable[[AsyncDatabase], Coroutine[Any, Any, T]],
    *,
    constraints: bool = True,
    stores_a_refused_shape: str | None = None,
) -> AsyncGenerator[T]:
    """A module's corpus, seeded once and held across its fixture's `yield`, what `seed` returns, judged after the cases."""

    async with AsyncExitStack() as held:

        async def seeded_once() -> tuple[AsyncDatabase, T, Corpus]:
            cleaned = a_clean_database(url, name, constraints=constraints, stores_a_refused_shape=stores_a_refused_shape)
            _, database = await held.enter_async_context(cleaned)
            result = await seed(database)
            return database, result, await _corpus(database)

        database, result, seeded = await bounded(seeded_once(), what=f"the setup of the corpus '{name}'")

        yield result

        # Judged after the cases, so a moved document fails this module, and the checks the database runs as it leaves
        # blame the schema and shapes the cases left on this module rather than the next.
        if moved := _moved_documents(seeded, await _corpus(database)):
            raise AssertionError(_WROTE.format(database=name, moved=", ".join(moved)))
