def oldest_kept_saison_id(today: str) -> str:
    """The season before this calendar year's: what belongs to an older one is due, so a season's data ends with the year after it."""

    # An id is the year its season is played in (`saison_outside_year`), in four ASCII digits, so ids compare as strings.
    return str(int(today[:4]) - 1)


def saison_is_over(saison_id: str, today: str) -> bool:
    """Whether the season's own year has ended, whatever its status: one nobody closed holds nothing undecided past it."""

    return saison_id < today[:4]
