from datetime import datetime
from typing import Annotated

from fastapi import Depends
from pymongo import AsyncMongoClient
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection
from pymongo.asynchronous.database import AsyncDatabase

from app.core import clock
from app.core.collections import Collection
from app.core.db import collection_dependency, get_database, get_db_client, get_snapshot_session
from app.core.readonly import ReadCollection

DBClient = Annotated[AsyncMongoClient, Depends(get_db_client)]

DB = Annotated[AsyncDatabase, Depends(get_database)]

SpieleCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.SPIELE))]

SpielerCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.SPIELER))]

SpieltageCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.SPIELTAGE))]

TeamsCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.TEAMS))]

SaisonsCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.SAISONS))]

SpielorteCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.SPIELORTE))]

SchiedsrichterCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.SCHIEDSRICHTER))]

SaisonTeamsCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.SAISON_TEAMS))]

SaisonSpielerCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.SAISON_SPIELER))]

ActionLogCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.ACTION_LOG))]

BewerbungenCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.BEWERBUNGEN))]

BanListCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.BAN_LIST))]

InvitationsCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.INVITATIONS))]

RegistrierungenCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.REGISTRIERUNGEN))]

GrantsCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.GRANTS))]


SpielbestaetigungenCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.SPIELBESTAETIGUNGEN))]

SpielberichteCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.SPIELBERICHTE))]

AufstellungenCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.AUFSTELLUNGEN))]

AddressChangeCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.ADDRESS_CHANGES))]


OutboxCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.OUTBOX))]

MailboxAnchorsCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.MAILBOX_ANCHORS))]

PicturesCollection = Annotated[AsyncCollection, Depends(collection_dependency(Collection.PICTURES))]

# The same collections typed for reading alone, for an operation the contract marks as writing nothing. The same
# dependency as the writable alias, so an override and FastAPI's per-request cache both still key on it.
SpieleReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.SPIELE))]

SpielerReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.SPIELER))]

SpieltageReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.SPIELTAGE))]

TeamsReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.TEAMS))]

SaisonsReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.SAISONS))]

SpielorteReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.SPIELORTE))]

SchiedsrichterReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.SCHIEDSRICHTER))]

SaisonTeamsReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.SAISON_TEAMS))]

SaisonSpielerReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.SAISON_SPIELER))]

ActionLogReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.ACTION_LOG))]

BewerbungenReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.BEWERBUNGEN))]

BanListReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.BAN_LIST))]

InvitationsReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.INVITATIONS))]

RegistrierungenReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.REGISTRIERUNGEN))]

GrantsReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.GRANTS))]


SpielbestaetigungenReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.SPIELBESTAETIGUNGEN))]

SpielberichteReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.SPIELBERICHTE))]

AufstellungenReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.AUFSTELLUNGEN))]

AddressChangeReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.ADDRESS_CHANGES))]


OutboxReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.OUTBOX))]

PicturesReadCollection = Annotated[ReadCollection, Depends(collection_dependency(Collection.PICTURES))]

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
