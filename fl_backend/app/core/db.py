import functools
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping
from contextlib import asynccontextmanager
from typing import Annotated, Any, Final, NamedTuple

import pymongo
from fastapi import Depends, FastAPI, Request
from pymongo import AsyncMongoClient
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import ConfigurationError, OperationFailure

from app.core.collections import Collection
from app.core.config import MONGODB_URI_FILE, BackendConfig, get_app_config
from app.core.constraints import apply_constraints
from app.core.logging import fl_logger


class Refusal(NamedTuple):
    """A boot refusal's log line key and the sentence its error carries."""

    event: str
    sentence: str


UNREACHABLE = Refusal("db.unreachable", f"{MONGODB_URI_FILE}: the MongoDB server could not be reached, so the application will not start.")
NO_SERVER = Refusal("db.no_server", f"{MONGODB_URI_FILE}: the value did not yield a server to connect to, so the application will not start.")
REJECTED = Refusal("db.rejected", f"{MONGODB_URI_FILE}: the server refused to authenticate this value, so the application will not start.")


class DatabaseUnreachableError(Exception):
    """The boot's database refusal, its own type since the driver's quotes what it parsed out of the URI."""


def _refusal_for(error: BaseException) -> Refusal:
    """Which refusal an operator is handed, by the driver's exception class alone: `str(error)` quotes what it parsed."""
    # The server answered and refused, which sends an operator to the secret file rather than to the network.
    if isinstance(error, OperationFailure):
        return REJECTED
    # `AsyncMongoClient.__init__` parses the URI, so these arrive from the construction as well as
    # the ping: `InvalidURI` is a `ConfigurationError`, and a bad port is a plain `ValueError`.
    if isinstance(error, (ConfigurationError, ValueError)):
        return NO_SERVER
    # The residual takes the reachability sentence rather than a fourth: past the classes above, a
    # driver failure at the boot is the server not answering.
    return UNREACHABLE


# Warnings rather than refusals: the public site needs no administrator, and a boot refused over the grants would take
# it down until a hand-run `mongosh` file repaired them.
NO_GRANT = "grants.no_grant"
NO_OWNER = "grants.no_owner"


async def warn_about_the_grants(grants_collection: AsyncCollection) -> None:
    """Warn at boot of a list that admits nobody or protects nobody, naming no address: the log outlives the grants."""

    grants = await grants_collection.find({}, projection={"admin_tier": 1}).to_list(length=None)

    if not grants:
        fl_logger.warning(NO_GRANT)
        return

    if all(grant.get("admin_tier") != "owner" for grant in grants):
        fl_logger.warning(NO_OWNER)


# Only the boot waits this long, a request's deadline being shorter; well inside a deploy's wait for the stack's health,
# so a failed ping's reason reaches the log lines the deploy prints.
SERVER_SELECTION_TIMEOUT_MS = 15_000

# `standard` reads a stored UUID back as `uuid.UUID` rather than `Binary`, and `tz_aware` a stored instant marked UTC: a
# client without either compares and serialises such a field differently.
CLIENT_OPTIONS: Final[Mapping[str, Any]] = {
    "serverSelectionTimeoutMS": SERVER_SELECTION_TIMEOUT_MS,
    "uuidRepresentation": "standard",
    "tz_aware": True,
}


def new_client(uri: str) -> AsyncMongoClient:
    """A client of `uri` on `CLIENT_OPTIONS`; constructed, not yet connected."""

    return AsyncMongoClient(host=uri, **CLIENT_OPTIONS)


# Inside the 0.8 s the stop grace leaves past uvicorn's graceful wait, where `close` would otherwise wait out the boot's
# server selection for its `endSessions`, whose errors drivers ignore and whose sessions the server ends in 30 minutes.
CLOSE_TIMEOUT_S: Final = 0.5


@asynccontextmanager
async def lifespan(app: FastAPI):
    config: BackendConfig = app.state.config
    client: AsyncMongoClient | None = None

    try:
        try:
            # Constructed inside the handled region: the driver parses the URI here, so a value it refuses would
            # otherwise leave as its own traceback, quoting what it read.
            client = new_client(config.mongodb_uri.get_secret_value())
            app.state.db_client = client
            await client.admin.command("ping")
        except Exception as error:
            refusal = _refusal_for(error)
            # The file by its name, the one an operator goes and fixes; never its value.
            fl_logger.critical(refusal.event, extra={"file": MONGODB_URI_FILE})
            # No `exc_info`, and a new error `from None`: the driver's own message carries the host
            # it resolved out of the value, which is the half an operator must not be handed.
            raise DatabaseUnreachableError(refusal.sentence) from None

        # Reapplied on every boot, and a failure refuses the start.
        try:
            indexes = await apply_constraints(app.state.db_client[config.db_base_name])
        except RuntimeError as refusal:
            # Its message is the whole fact, naming the collection, the index and the server's code, so no `exc_info`.
            fl_logger.critical("db.indexes_failed", extra={"refusal": str(refusal)})
            raise
        fl_logger.info("db.indexes_applied", extra={"indexes": indexes})

        await warn_about_the_grants(app.state.db_client[config.db_base_name][Collection.GRANTS])

        # The one line per start that says which build runs: the json-file driver records no image version of its own.
        fl_logger.info("system.started", extra={"version": config.app_version})

        yield

    finally:
        # The local rather than `app.state`, which the construction above may not have reached: a
        # lookup that raises here would replace the refusal on its way out with an `AttributeError`.
        if client is not None:
            # A deadline rather than a client setting: the driver bounds the selection by the
            # deadline's remaining time wherever one is set, as every request's is.
            with pymongo.timeout(CLOSE_TIMEOUT_S):
                await client.close()


async def get_db_client(request: Request) -> AsyncMongoClient:
    # Always set: the lifespan sets it before it yields, and a boot that cannot reach the database ends instead.
    return request.app.state.db_client


async def get_database(
    client: Annotated[AsyncMongoClient, Depends(get_db_client)],
    config: Annotated[BackendConfig, Depends(get_app_config)],
) -> AsyncDatabase:
    # The application's settings, not `get_config()`: reading the environment would resolve every
    # collection dependency against its database rather than the one the application was built with.
    return client[config.db_base_name]


async def get_snapshot_session(client: Annotated[AsyncMongoClient, Depends(get_db_client)]) -> AsyncIterator[AsyncClientSession]:
    """A session whose reads all see one moment, for an operation writing nothing that reads several times."""

    async with client.start_session(snapshot=True) as session:
        yield session


@functools.cache
def collection_dependency(collection: Collection) -> Callable[..., Awaitable[AsyncCollection]]:
    """The one dependency per collection, the same object on every call, so an override and FastAPI's per-request cache both key on it."""

    async def get_collection(db: Annotated[AsyncDatabase, Depends(get_database)]) -> AsyncCollection:
        return db[collection]

    return get_collection
