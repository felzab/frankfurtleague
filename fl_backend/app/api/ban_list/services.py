from collections.abc import Iterable, Mapping
from http import HTTPStatus
from typing import Any

from app.api.identity.schemas import FLSubjectSeat
from app.core.codes import Code
from app.core.exceptions import FieldFault
from app.shared.schemas.bounds import BAN_DURATION_YEARS


def last_day_of(created_at: str) -> str:
    """The last day of a ban entered on this one, inclusive: the year's last, `BAN_DURATION_YEARS` on."""

    return f"{int(created_at[:4]) + BAN_DURATION_YEARS}-12-31"


def build_lapsed_bans_filter(*, today: str) -> Mapping[str, Any]:
    """Every ban whose `last_day_of` is behind `today`."""

    return {"created_at": {"$lt": f"{int(today[:4]) - BAN_DURATION_YEARS}-01-01"}}


def seat_teams(seats: Iterable[FLSubjectSeat]) -> list[str]:
    """Each club's name once, in the seats' order: one person may hold two seats of a club, and its seat in two seasons."""

    names = {seat.team_id: seat.team_name for seat in seats}

    return list(names.values())


def find_admin_refusal(*, address: str, administrators: Iterable[str], incoming: bool) -> FieldFault | None:
    """`ban_list_admin` on the typed address: it has a row in `grants`, in effect or waiting, or a holder's live change moves to it."""

    # `incoming` here, since nothing judges a ban at the switch, which would move the grant onto an address that cannot
    # sign in or be mailed.
    if not incoming and address not in set(administrators):
        return None

    return FieldFault(path=("email",), code=Code.BAN_LIST_ADMIN, status=HTTPStatus.CONFLICT)
