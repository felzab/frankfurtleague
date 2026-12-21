"""The rules a line-up's save judges whom it names by, pinned on made-up squads."""

from typing import Any

import pytest
from bson import ObjectId
from pydantic import ValidationError

from app.api.aufstellungen.schemas import FLAufstellungEntry, FLAufstellungPayload
from app.api.aufstellungen.services import count_nameless, find_not_in_kader_refusal, judge_the_names, newly_named
from app.core.codes import Code
from app.core.exceptions import APIError
from app.shared.schemas.bounds import AUFSTELLUNG_STARTERS_MAX

# One past a side, so a line-up can name more pupils than start.
REGULAR = [ObjectId() for _ in range(12)]
NOMINEES = [ObjectId() for _ in range(2)]
KADER = [
    *({"spieler_id": pupil, "is_nachnominiert": False, "released_on": "2026-08-01"} for pupil in REGULAR),
    *({"spieler_id": pupil, "is_nachnominiert": True, "released_on": "2026-08-01"} for pupil in NOMINEES),
]
LIVE_KADER = [{**row, "inactive_since": None} for row in KADER]


def test_twelve_named_pupils_save_with_late_entries_among_them():
    """A released late entry plays as any other pupil does, so no count of regular pupils beside them refuses the line-up."""

    named = [*REGULAR[:10], *NOMINEES]
    entries = [FLAufstellungEntry(spieler_id=pupil, starts=False, slot=None) for pupil in named]

    judge_the_names(entries=entries, new=set(named), nameless=0, kader=LIVE_KADER)


def test_a_pupil_newly_named_outside_the_live_kader_is_refused_on_each_entry_naming_one():
    """The paths the screen marks its rows by: an entry stored before, or in the squad, is never among them."""

    outside, withdrawn = ObjectId(), ObjectId()
    kader = [
        *({**row, "inactive_since": None} for row in KADER),
        {"spieler_id": withdrawn, "is_nachnominiert": False, "inactive_since": "2026-10-01"},
    ]
    saved = {"spieler": [{"spieler_id": withdrawn, "starts": False}]}
    entries = [FLAufstellungEntry(spieler_id=pupil, starts=False, slot=None) for pupil in (REGULAR[0], outside, withdrawn, outside)]

    faults = find_not_in_kader_refusal(entries=entries, new=newly_named(entries, saved), nameless=0, kader=kader)

    assert [(fault.code, fault.path) for fault in faults] == [
        (Code.SPIELER_NOT_IN_KADER, ("spieler", 1, "spieler_id")),
        (Code.SPIELER_NOT_IN_KADER, ("spieler", 3, "spieler_id")),
    ]


def test_a_pupil_newly_named_while_unreleased_is_refused_and_one_named_before_stays():
    """Named, the pupil would play without the release the participation agreement requires; the administration releases first."""

    waiting, named_before = ObjectId(), ObjectId()
    unreleased = {"is_nachnominiert": False, "inactive_since": None, "released_on": None}
    kader = [*LIVE_KADER, {"spieler_id": waiting, **unreleased}, {"spieler_id": named_before, **unreleased}]
    entries = [FLAufstellungEntry(spieler_id=pupil, starts=False, slot=None) for pupil in (REGULAR[0], waiting, named_before)]
    saved = {"spieler": [{"spieler_id": named_before, "starts": False}]}

    with pytest.raises(APIError) as refused:
        judge_the_names(entries=entries, new=newly_named(entries, saved), nameless=0, kader=kader)

    assert [(fault.code, fault.path) for fault in refused.value.faults] == [(Code.SPIELER_NOT_RELEASED, ("spieler", 1, "spieler_id"))]


def test_a_first_save_judges_everyone_it_names_against_the_kader():
    """With no stored line-up, none of its pupils is spared the squad's judgement, as one a stored line-up names is."""

    entries = [FLAufstellungEntry(spieler_id=pupil, starts=False, slot=None) for pupil in REGULAR[:2]]

    assert newly_named(entries, None) == set(REGULAR[:2])


def _starters(count: int) -> list[dict[str, Any]]:
    return [{"spieler_id": pupil, "starts": True, "slot": None} for pupil in [*REGULAR, *NOMINEES][:count]]


def refusals_of(entries: list[dict[str, Any]], *, formation: str = "ohne") -> list[tuple[str, Any]]:
    """Each refusal the payload's validation raises, by its kind and its bounds."""

    try:
        FLAufstellungPayload.model_validate({"formation": formation, "spieler": entries, "version": None})
    except ValidationError as failure:
        return [(error["type"], error.get("ctx")) for error in failure.errors()]

    return []


@pytest.mark.parametrize(
    ("entries", "refusals"),
    [
        pytest.param(_starters(AUFSTELLUNG_STARTERS_MAX), [], id="a whole side starting"),
        pytest.param(
            _starters(AUFSTELLUNG_STARTERS_MAX + 1),
            [("starters_exceed_eleven", {"max": AUFSTELLUNG_STARTERS_MAX})],
            id="one starter past a side",
        ),
        pytest.param(
            [{"spieler_id": REGULAR[0], "starts": True, "slot": None}, {"spieler_id": REGULAR[0], "starts": False, "slot": None}],
            [("spieler_named_twice", None)],
            id="one pupil twice",
        ),
        pytest.param(
            [{"spieler_id": None, "starts": True, "slot": None}, {"spieler_id": None, "starts": False, "slot": None}],
            [],
            id="two entries naming nobody",
        ),
    ],
)
def test_the_list_names_each_pupil_once_and_a_side_of_starters_at_most(entries: list[dict[str, Any]], refusals: list[Any]):
    """A `>=` refuses a team ticking a whole side; a pupil named twice holds two places in the match."""

    assert refusals_of(entries) == refusals


def _on(index: int, slot: int | None, *, starts: bool = True) -> dict[str, Any]:
    return {"spieler_id": REGULAR[index], "starts": starts, "slot": slot}


@pytest.mark.parametrize(
    ("formation", "entries", "refused"),
    [
        pytest.param("4-4-2", [_on(0, 0), _on(1, 10), _on(2, None, starts=False)], None, id="the keeper and the eleventh spot"),
        pytest.param("4-4-2", [_on(0, 0), {"spieler_id": None, "starts": True, "slot": 5}], None, id="a nameless starter on his spot"),
        pytest.param("ohne", [_on(0, None), {"spieler_id": None, "starts": True, "slot": None}], None, id="no formation and no spot"),
        pytest.param(
            "4-4-2", [_on(0, 3), {"spieler_id": None, "starts": True, "slot": 3}], "slot_named_twice", id="a nameless starter on a taken spot"
        ),
        pytest.param("4-4-2", [_on(0, AUFSTELLUNG_STARTERS_MAX)], "less_than_equal", id="a spot past the eleventh"),
        pytest.param("4-4-2", [_on(0, 0), _on(1, None)], "slot_against_formation", id="a starter without a spot under a formation"),
        pytest.param("ohne", [_on(0, 0)], "slot_against_formation", id="a spot under no formation"),
    ],
)
def test_each_starter_holds_one_spot_of_the_formation_and_each_spot_holds_one(
    formation: str, entries: list[dict[str, Any]], refused: str | None
):
    """A starter with no spot vanishes from the pitch and two on one spot hide one, which only a contact counting would see."""

    assert [kind for kind, _ in refusals_of(entries, formation=formation)] == ([] if refused is None else [refused])


@pytest.mark.parametrize(("sent", "refused"), [pytest.param(1, (), id="the one stored"), pytest.param(2, (2,), id="one more")])
def test_a_save_keeps_the_entries_naming_nobody_and_adds_none(sent: int, refused: tuple[int, ...]):
    """Only an erasure makes an entry naming nobody: one a save added would field a place in a played match nobody filled."""

    saved = {"spieler": [{"spieler_id": REGULAR[0], "starts": True}, {"spieler_id": None, "starts": True}]}
    entries = [
        FLAufstellungEntry(spieler_id=REGULAR[0], starts=True, slot=None),
        *(FLAufstellungEntry(spieler_id=None, starts=False, slot=None) for _ in range(sent)),
    ]

    faults = find_not_in_kader_refusal(entries=entries, new=newly_named(entries, saved), nameless=count_nameless(saved), kader=LIVE_KADER)

    assert [(fault.code, fault.path) for fault in faults] == [
        (Code.SPIELER_NOT_IN_KADER, ("spieler", index, "spieler_id")) for index in refused
    ]


def test_a_first_save_adds_no_entry_naming_nobody():
    """No line-up is stored yet, so it holds no entry naming nobody for the save to keep."""

    entries = [FLAufstellungEntry(spieler_id=None, starts=True, slot=None)]

    faults = find_not_in_kader_refusal(entries=entries, new=set(), nameless=count_nameless(None), kader=[])

    assert [(fault.code, fault.path) for fault in faults] == [(Code.SPIELER_NOT_IN_KADER, ("spieler", 0, "spieler_id"))]
