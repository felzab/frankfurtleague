from typing import Annotated, Final

from pydantic import BaseModel, Field, StringConstraints

from app.shared.schemas.bounds import SAISON_ID_LENGTH
from app.shared.schemas.custom import SINGLE_LINE_PATTERN, CustomDateString, CustomNonEmptyString, CustomObjectId
from app.shared.schemas.kontakt import CustomEmail, CustomStoredAddress
from app.shared.schemas.responses import BasePayload, BaseReadModel


class FLBanListRow(BaseModel):
    """One ban as the list serves it."""

    id: CustomObjectId = Field(validation_alias="_id", serialization_alias="id")
    # Folded as every address payload is, so a check is an equality.
    address: CustomNonEmptyString
    ban_reason: CustomNonEmptyString
    created_at: CustomDateString
    # The last season the ban covers, inclusive, served so an administrator can tell a lapsing ban from a standing one.
    barred_until_saison_id: str = Field(min_length=SAISON_ID_LENGTH, max_length=SAISON_ID_LENGTH)


class FLBanListRecord(FLBanListRow):
    """One ban as the collection stores it, its address folded as the sign-in folds it, for the record models alone."""

    address: CustomStoredAddress


# Why an address was barred, in an administrator's own words: a sentence rather than a page, read on a card.
BAN_REASON_MAX_LENGTH: Final = 500


class FLPostBanListEntryPayload(BasePayload):
    email: CustomEmail
    # Whether the address is told of its ban: only where it has a sign-in account, which the frontend's store alone knows.
    notify: bool
    # Single-line because the admin card renders it beside the day.
    ban_reason: Annotated[str, StringConstraints(min_length=1, max_length=BAN_REASON_MAX_LENGTH, pattern=SINGLE_LINE_PATTERN)]


class FLBanListSeatTeam(BaseModel):
    """A club whose requests go to the address, by the name its season row holds."""

    team_id: CustomObjectId
    name: str


class FLPostBanListEntryResponse(BaseReadModel):
    """Each club whose confirmed contact seat the address holds in a running or planned season, once, in a fixed order."""

    teams: list[FLBanListSeatTeam]


class FLBanListResponse(BaseReadModel):
    """Every ban, newest first."""

    ban_list: list[FLBanListRow]
