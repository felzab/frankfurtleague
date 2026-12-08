from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.shared.schemas.custom import CustomObjectId
from app.shared.schemas.kontakt import CustomStoredAddress

type FLPictureKind = Literal["spieler", "team", "spiel"]

type FLReportReason = Literal["shown", "nudity", "abuse", "other"]


class FLPictureReport(BaseModel):
    """One visitor's open report of a picture, its address null where none was given or its person was erased."""

    reason: FLReportReason
    note: str | None
    email: CustomStoredAddress | None
    received_at: datetime


class FLPictureRecord(BaseModel):
    """One picture as `pictures` stores it: a pupil's own photo, a club's logo or a match's picture."""

    # New at each upload, so an address never serves a second picture.
    id: CustomObjectId = Field(validation_alias="_id", serialization_alias="id")
    kind: FLPictureKind
    # The pupil's, the club's or the match's id.
    owner_id: CustomObjectId
    # A match picture's season, null for the two kinds that outlive one.
    saison_id: str | None
    image: bytes
    # A match picture's small copy, null for the two kinds stored small.
    preview: bytes | None
    # Set means hidden, so a picture holds one open report at most.
    report: FLPictureReport | None
