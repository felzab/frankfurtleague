from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import BaseModel, Field, model_validator

from app.api.address_change.services import FLAddressChangeNewState
from app.api.outbox.schemas import FLOutboxStatus
from app.shared.schemas.confirmation import CustomToken
from app.shared.schemas.custom import (
    CustomDateString,
    CustomObjectId,
)
from app.shared.schemas.kontakt import CustomEmail, CustomStoredAddress
from app.shared.schemas.literals import FLAddressChangeEndKind, FLAddressChangeWaitsOn, FLAdminTier
from app.shared.schemas.responses import BasePayload, BaseReadModel

type FLAddressChangeAnswer = Literal["confirmed", "declined"]


class FLAddressChangeEnded(BaseModel):
    kind: FLAddressChangeEndKind
    at: datetime


class FLAddressChange(BaseModel):
    """One change, whose hashes are whole credentials read by their links' lookups alone and on no read model."""

    id: CustomObjectId = Field(validation_alias="_id", serialization_alias="id")
    # Null once ended, as `email` is: a tombstone holds no address.
    address: CustomStoredAddress | None
    email: CustomStoredAddress | None
    valid_until: datetime | None
    confirmed_at: datetime | None
    effective_from: datetime | None
    ended: FLAddressChangeEnded | None


class FLAddressChangeStop(BaseModel):
    """The address on file's link, which stops the change."""

    token_hashes: list[str]


class FLAddressChangeRecord(FLAddressChange):
    """One change as `address_changes` stores it, its two links' hashes with it, each minted as its mail is handed out."""

    # Empty until the new mailbox's link is handed out.
    token_hashes: list[str]
    stop: FLAddressChangeStop


class FLAddressChangeAddressPayload(BasePayload):
    """Exactly one key: the new mailbox's link token, or the change a re-send names."""

    token: CustomToken | None = None
    address_change_id: CustomObjectId | None = None

    @model_validator(mode="after")
    def exactly_one_key(self) -> Self:
        if (self.token is None) == (self.address_change_id is None):
            raise ValueError("name either the link's token or the change, and not both")

        return self


class FLAddressChangeAddressResponse(BaseReadModel):
    """A live change's new address and nothing else, server to server alone."""

    # Folded as the sign-in store keys an account; null where the key names no live change.
    email: str | None


class FLAddressChangeViewNew(BaseReadModel):
    """What the new mailbox's link opens while the change stands."""

    side: Literal["new"]
    state: FLAddressChangeNewState
    effective_from: datetime | None
    # The address this link was mailed to, exactly where `valid`: the question its holder answers names it, and the holder
    # of that mailbox knows it.
    email: str | None
    # The German day the new mailbox confirmed it; `effective_from` is the wait's end.
    confirmed_on: CustomDateString | None


class FLAddressChangeViewPrevious(BaseReadModel):
    """What the address on file's link opens while the change stands: the stop."""

    side: Literal["previous"]
    state: Literal["open"]
    effective_from: datetime | None
    # The new address masked: its holder cannot judge a change without it, and the start may be a pretext for learning it.
    email: str


class FLAddressChangeViewEnded(BaseReadModel):
    """What either link opens once its change ended, for as long as its record is kept."""

    side: Literal["new", "previous"]
    state: Literal["ended"]
    kind: FLAddressChangeEndKind
    # The German day it ended on, which the page names beside what became of it.
    ended_on: CustomDateString
    # The German day the new mailbox confirmed it, on the new side once it has: `ended_on` is the effect's day.
    confirmed_on: CustomDateString | None


# One member per side and state, never a name or the id, and the new address whole to its own mailbox alone.
FLAddressChangeViewResponse = Annotated[
    FLAddressChangeViewNew | FLAddressChangeViewPrevious | FLAddressChangeViewEnded, Field(discriminator="state")
]


class FLAddressChangeAnswerPayload(BasePayload):
    token: CustomToken
    # Required rather than defaulted: a page that omitted it would have the model answer for the person whether a mailbox is theirs.
    answer: FLAddressChangeAnswer


class FLAddressChangeAnswerResponse(BaseReadModel):
    """The answer recorded, and no new address."""

    answer: FLAddressChangeAnswer
    # When a confirmed change takes effect; null on a decline.
    effective_from: datetime | None


class FLAddressChangeAdminOpen(BaseModel):
    """One live change, with both its addresses."""

    id: CustomObjectId
    address: str
    email: str
    # The tier the changing address holds, whose holders a change in its wait mails; null for anyone else.
    holder: FLAdminTier | None
    waits_on: FLAddressChangeWaitsOn
    valid_until: datetime | None
    effective_from: datetime | None
    # What became of the new mailbox's last link mail; null where none was owed.
    delivery: FLOutboxStatus | None
    # Judged as the hourly pass ends one, so the tool marks a lapsed change without a clock of its own.
    expired: bool


class FLAddressChangeAdminListResponse(BaseReadModel):
    """The running changes this administrator may act on, newest first."""

    changes: list[FLAddressChangeAdminOpen]


class FLAddressChangeAdminPayload(BasePayload):
    """The address a change starts on, and the address it goes to."""

    address: CustomEmail
    email: CustomEmail


class FLAddressChangeSweepResponse(BaseReadModel):
    """One pass over the live changes whose step lapsed or whose waiting time ended; a pass the deadline cut leaves the rest due."""

    removed: int
    # Due changes a judgement refused at the end of their waiting time, and due ones taken effect, each notice queued.
    discarded: int = Field(ge=0)
    effective: int = Field(ge=0)
    # The due changes whose effect failed, and the lapsed ones together where their ending failed: each stays due.
    failed: int = Field(ge=0)
