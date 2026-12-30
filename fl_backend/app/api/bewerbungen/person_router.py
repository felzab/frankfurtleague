from fastapi import APIRouter, status

from app.api.account.services import press_own_seats
from app.core.collections import Collection
from app.core.dependencies import BewerbungenCollection, DBClient, GermanyNow
from app.core.routing import by_id
from app.core.security import PERSON_TIER, PersonIdentifier
from app.shared.schemas.custom import CustomObjectId
from app.shared.schemas.einwilligung import FLSeatEinwilligungPayload

# A person's route in place of `bind_actor`: a seat holder signs in by code and holds no grant, so the administrator's
# actor check would refuse every one of them.
router = APIRouter(prefix="/bewerbungen", dependencies=PERSON_TIER)


@router.patch(
    f"{by_id('bewerbung_id')}/einwilligung",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Withdraw a seat holder's own consents on a pending Bewerbung",
)
async def patch_einwilligung(
    bewerbung_id: CustomObjectId,
    einwilligung_data: FLSeatEinwilligungPayload,
    identifier: PersonIdentifier,
    bewerbungen_collection: BewerbungenCollection,
    db: DBClient,
    germany_now: GermanyNow,
) -> None:
    """Withdraw the consents the signed-in person moved, on every seat they hold on this pending application; a grant is refused."""

    await press_own_seats(
        einwilligung_data=einwilligung_data,
        kind=Collection.BEWERBUNGEN,
        collection=bewerbungen_collection,
        # Pending alone: an accepted application's seats are its season row's, and a declined one is decided.
        own_entry={"_id": bewerbung_id, "status": "submitted"},
        identifier=identifier,
        # Withdraw-only: nothing on an application grants a panel to answer a grant against.
        may_give=None,
        db=db,
        now=germany_now,
    )
