import pytest

from app.shared.folding import normalise_phone


class TestOneNumberHasOneSpelling:
    """What `normalise_phone` folds, which is the whole of what makes the distinctness rule work on a free-form field."""

    @pytest.mark.parametrize(
        ("written", "normalised"),
        [
            pytest.param("+49 171 3920000", "01713920000", id="the international form"),
            pytest.param("0049-171-3920000", "01713920000", id="the international form with a zero prefix"),
            pytest.param("0171 3920000", "01713920000", id="the national form"),
            pytest.param("(0171) 392 00 00", "01713920000", id="brackets and spaces"),
            # The commonest German spelling of all: the trunk zero kept in brackets after the
            # country code, which no international-format number really carries.
            pytest.param("+49 (0)171 3920000", "01713920000", id="the bracketed trunk zero"),
            pytest.param("0049 (0)171 3920000", "01713920000", id="the bracketed trunk zero, zero-prefixed"),
            pytest.param("+490171 3920000", "01713920000", id="the trunk zero with no brackets at all"),
            pytest.param("069 90009123", "06990009123", id="a landline, untouched"),
            # The fold must not reach a NATIONAL number whose digits after the trunk zero begin 49; the
            # trunk zero in front of them is what keeps the two apart. An area code alone, with no
            # subscriber number, reaches no line, and the fold reads only the prefix.
            pytest.param("0491", "0491", id="digits after the trunk zero that begin 49"),
        ],
    )
    def test_two_spellings_of_one_number_compare_equal(self, written: str, normalised: str):
        assert normalise_phone(written) == normalised

    def test_a_national_number_is_not_folded_onto_an_international_one_of_another_line(self):
        """The other control: an over-eager fold would collapse `0491` onto `+49 1`."""

        assert normalise_phone("0491") != normalise_phone("+49 1")
