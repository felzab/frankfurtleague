from http import HTTPStatus

import pytest

from app.api.spieler.services import find_kader_nummer_refusal
from app.core.codes import Code
from app.core.exceptions import FieldFault

OUTSIDE = FieldFault(
    path=("nummer",),
    code=Code.KADER_NUMMER_OUTSIDE_RANGE,
    status=HTTPStatus.UNPROCESSABLE_CONTENT,
    bounds={"min": 1, "max": 30},
)


@pytest.mark.parametrize(
    ("nummer", "refusal"),
    [("0", OUTSIDE), ("1", None), ("30", None), ("31", OUTSIDE), ("99", None), ("07", None)],
)
def test_a_number_is_one_to_thirty_or_the_reserve_keepers(nummer: str, refusal: FieldFault | None):
    """Compared as text, the printed `07` would be refused; the bounds are what the box's phrase names."""

    assert find_kader_nummer_refusal(nummer=nummer, stored_nummer=None) == refusal
