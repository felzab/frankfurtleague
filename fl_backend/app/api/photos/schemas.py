from datetime import datetime
from typing import Annotated, Final, Literal

from pydantic import BaseModel, Field, StringConstraints

from app.shared.schemas.custom import PARAGRAPH_PATTERN, CustomObjectId
from app.shared.schemas.kontakt import CustomEmail, CustomStoredAddress
from app.shared.schemas.responses import BasePayload, BaseReadModel

type FLPictureKind = Literal["spieler", "team", "spiel"]

type FLReportReason = Literal["person", "sexual", "abuse", "other"]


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
    # The small copy a list loads.
    preview: bytes
    # Set means hidden, so a picture holds one open report at most.
    report: FLPictureReport | None


REPORT_NOTE_MAX_LENGTH: Final = 1000


class FLReportPayload(BasePayload):
    """A visitor's report of one picture, with the address its answers go to where they gave one."""

    reason: FLReportReason
    note: Annotated[str, StringConstraints(min_length=1, max_length=REPORT_NOTE_MAX_LENGTH, pattern=PARAGRAPH_PATTERN)] | None
    email: CustomEmail | None


class FLRemovePicturePayload(BasePayload):
    """Why the administration removes a picture, which the photo's person or the club's contact people are told."""

    reason: FLReportReason


class FLPictureOfSpieler(BaseModel):
    """The pupil an own photo shows."""

    kind: Literal["spieler"]
    spieler_id: CustomObjectId
    first_name: str
    last_name: str | None
    # The newest season they stand in a squad of, null where no squad row is left.
    saison_id: str | None


class FLPictureOfTeam(BaseModel):
    """The club a logo belongs to."""

    kind: Literal["team"]
    team_id: CustomObjectId
    name: str
    # The newest season the club is entered in, null where it is entered in none.
    saison_id: str | None


class FLPictureOfSpiel(BaseModel):
    """The match a picture was taken at, each side's name null while no club is set."""

    kind: Literal["spiel"]
    spiel_id: CustomObjectId
    saison_id: str
    spiel_nr: int
    team1: str | None
    team2: str | None


FLPictureBelongsTo = Annotated[FLPictureOfSpieler | FLPictureOfTeam | FLPictureOfSpiel, Field(discriminator="kind")]


class FLReportRow(BaseReadModel):
    """One open report as the list shows it."""

    photo_id: CustomObjectId
    belongs_to: FLPictureBelongsTo
    reason: FLReportReason
    received_at: datetime


class FLReportListResponse(BaseReadModel):
    """Every open report, oldest first."""

    reports: list[FLReportRow]


class FLReportedPerson(BaseReadModel):
    """What a ban is judged on: the address of the photo's pupil, and how many photos of theirs the administration removed in 12 months."""

    email: str
    removed_count: int


class FLReportResponse(FLReportRow):
    """One open report with everything its decision reads."""

    note: str | None
    # The reporter's address, null where none was given or its person was erased.
    email: str | None
    # Null on a logo's and a match picture's report.
    person: FLReportedPerson | None
