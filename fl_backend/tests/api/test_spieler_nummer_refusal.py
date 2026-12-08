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
    ("nummer", "stored", "refusal"),
    [
        ("0", None, OUTSIDE),
        ("1", None, None),
        ("30", None, None),
        ("31", None, OUTSIDE),
        ("99", None, None),
        ("07", None, None),
        ("42", "42", None),
        ("43", "42", OUTSIDE),
    ],
)
def test_a_number_is_one_to_thirty_the_reserve_keepers_or_the_stored_one(nummer: str, stored: str | None, refusal: FieldFault | None):
    """Compared as text, the printed `07` would be refused, and judged on every save, an old row's 42 would lock the rest of the row."""

    assert find_kader_nummer_refusal(nummer=nummer, stored_nummer=stored) == refusal
