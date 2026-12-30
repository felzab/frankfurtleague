from datetime import datetime
from typing import Annotated

from fastapi import Depends
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase

from app.core import clock
from app.core.db import get_database, get_snapshot_session
from app.core.readonly import ReadDatabase

# The database a route reads and writes, its client opening the transactions.
WriteDb = Annotated[AsyncDatabase, Depends(get_database)]

# The same database typed for reading alone, for an operation the contract marks as writing nothing.
ReadDb = Annotated[ReadDatabase, Depends(get_database)]

# Ended when the handler returns, before the response is sent (FastAPI's `scope="function"`), so no session outlives
# the reads it served. Cached per request as every dependency is: an admin view shares its guard's, one after the other.
SnapshotSession = Annotated[AsyncClientSession, Depends(get_snapshot_session, scope="function")]


# Injected rather than read at the call site, which is what keeps "today" substitutable in tests.
def get_germany_now() -> datetime:
    return clock.now()


GermanyNow = Annotated[datetime, Depends(get_germany_now)]


def get_german_date_str(germany_now: GermanyNow) -> str:
    return clock.german_day(germany_now)


GermanDay = Annotated[str, Depends(get_german_date_str)]
