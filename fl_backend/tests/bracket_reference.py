"""The bracket rows the draw's seeding is held to, written by hand: rows taken from the construction would compare it with itself."""

from collections.abc import Mapping

from app.shared.schemas.literals import FLGruppenNames

# A shape absent here is constructed all the same, so widening the season rules' bounds owes this table no row.
BRACKET_SEEDING: Mapping[tuple[int, int], tuple[tuple[FLGruppenNames, int], ...]] = {
    (1, 4): (("A", 1), ("A", 4), ("A", 2), ("A", 3)),
    (1, 8): (("A", 1), ("A", 8), ("A", 4), ("A", 5), ("A", 2), ("A", 7), ("A", 3), ("A", 6)),
    (2, 2): (("A", 1), ("B", 2), ("B", 1), ("A", 2)),
    (2, 4): (("A", 1), ("B", 4), ("A", 2), ("B", 3), ("B", 1), ("A", 4), ("B", 2), ("A", 3)),
    (2, 8): (
        ("A", 1),
        ("B", 8),
        ("A", 4),
        ("B", 5),
        ("A", 2),
        ("B", 7),
        ("A", 3),
        ("B", 6),
        ("B", 1),
        ("A", 8),
        ("B", 4),
        ("A", 5),
        ("B", 2),
        ("A", 7),
        ("B", 3),
        ("A", 6),
    ),
    (4, 1): (("A", 1), ("B", 1), ("C", 1), ("D", 1)),
    (4, 2): (("A", 1), ("B", 2), ("C", 1), ("D", 2), ("B", 1), ("A", 2), ("D", 1), ("C", 2)),
    (4, 4): (
        ("A", 1),
        ("B", 4),
        ("C", 2),
        ("D", 3),
        ("B", 1),
        ("A", 4),
        ("D", 2),
        ("C", 3),
        ("C", 1),
        ("D", 4),
        ("A", 2),
        ("B", 3),
        ("D", 1),
        ("C", 4),
        ("B", 2),
        ("A", 3),
    ),
    (8, 1): (("A", 1), ("B", 1), ("C", 1), ("D", 1), ("E", 1), ("F", 1), ("G", 1), ("H", 1)),
}
