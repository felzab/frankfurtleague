from collections.abc import Iterable
from http import HTTPStatus

from app.api.ban_list.schemas import FLBanListSeatTeam
from app.api.identity.schemas import FLSubjectSeat
from app.core.codes import Code
from app.core.exceptions import APIError, FieldFault
from app.shared.schemas.bounds import BAN_DURATION_SAISONS


def compose_barred_until_saison_id(*, running_saison_id: str) -> str:
    """The last season a ban entered now still covers, `BAN_DURATION_SAISONS` past the running season."""

    # The activation's lapse orders two of these as strings, which holds while every id is four ASCII digits.
    return str(int(running_saison_id) + BAN_DURATION_SAISONS)


def seat_teams(seats: Iterable[FLSubjectSeat]) -> list[FLBanListSeatTeam]:
    """Each club once, in the seats' order: one person may hold two seats of a club, and its seat in two seasons."""

    names = {seat.team_id: seat.team_name for seat in seats}

    return [FLBanListSeatTeam(team_id=team_id, name=name) for team_id, name in names.items()]


def find_no_saison_refusal(*, running_saison_id: str | None) -> APIError | None:
    """`ban_list_no_saison`: while no season is running there is nothing to count `BAN_DURATION_SAISONS` seasons from."""

    if running_saison_id is not None:
        return None

    return APIError(HTTPStatus.CONFLICT, Code.BAN_LIST_NO_SAISON)


def find_admin_refusal(*, address: str, administrators: Iterable[str], incoming: bool) -> FieldFault | None:
    """`ban_list_admin` on the typed address: it has a row in `grants`, in effect or waiting, or a holder's live change moves to it."""

    # `incoming` here, since nothing judges a ban at the switch, which would move the grant onto an address that cannot
    # sign in or be mailed.
    if not incoming and address not in set(administrators):
        return None

    return FieldFault(path=("email",), code=Code.BAN_LIST_ADMIN, status=HTTPStatus.CONFLICT)
