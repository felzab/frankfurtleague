from typing import Annotated, Final

from pydantic import BaseModel, Field, StringConstraints

from app.shared.schemas.custom import SINGLE_LINE_PATTERN, CustomDateString, CustomNonEmptyString, CustomObjectId
from app.shared.schemas.kontakt import CustomEmail, CustomStoredAddress
from app.shared.schemas.responses import BasePayload, BaseReadModel


class _Ban(BaseModel):
    id: CustomObjectId = Field(validation_alias="_id", serialization_alias="id")
    # Folded as every address payload is, so a check is an equality.
    address: CustomNonEmptyString
    ban_reason: CustomNonEmptyString
    created_at: CustomDateString


class FLBanListRow(_Ban):
    """One ban as the list serves it."""

    # Inclusive, and worked out from the day it was entered, so the page and the pass that deletes it name one day.
    last_day: CustomDateString


class FLBanListRecord(_Ban):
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


class FLPostBanListEntryResponse(BaseReadModel):
    """The clubs whose confirmed contact seat the address holds in a running or planned season."""

    teams: list[str]


class FLBanListResponse(BaseReadModel):
    """Every ban, newest first."""

    ban_list: list[FLBanListRow]
