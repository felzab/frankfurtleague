"""The sign-in's read run outside a request."""

from datetime import datetime

from pymongo.asynchronous.database import AsyncDatabase

from app.api.identity.schemas import FLSignInResponse
from app.api.identity.system_router import get_sign_in
from app.shared.schemas.kontakt import FLEmailPayload


async def call_sign_in(database: AsyncDatabase, email: str, *, germany_now: datetime) -> FLSignInResponse:
    """The sign-in's read of `email` outside a request."""

    return await get_sign_in(
        sign_in_data=FLEmailPayload(email=email),
        db=database,
        germany_now=germany_now,
    )
