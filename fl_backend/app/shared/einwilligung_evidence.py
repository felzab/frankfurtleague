"""The proof Art. 7(1) DSGVO puts on the league: when each choice was set, under which wording, and a withdrawal's ended grant."""

from collections.abc import Collection, Mapping
from datetime import datetime
from typing import Any, Final, Literal, get_args

EVIDENCE: Final = "evidence"
GIVEN_BEFORE: Final = "given_before"
# A receipt's mark of a withdrawal an administrator entered from the person's mail, standing where a press's label does.
VIA: Final = "via"
MAIL: Final = "mail"

type FLEinwilligungChoice = Literal["website_name", "website_media", "instagram_name", "instagram_media", "whatsapp"]
CHOICES: Final[tuple[FLEinwilligungChoice, ...]] = get_args(FLEinwilligungChoice.__value__)


def is_given(block: Mapping[str, Any] | None, choice: FLEinwilligungChoice) -> bool:
    """Whether this block grants the choice; one its kind never asks, and one absent, grants nothing."""

    return block is not None and block.get(choice) is True


def _receipt(stamp: Mapping[str, Any], *, saved: Mapping[str, Any], choice: FLEinwilligungChoice, value: bool) -> dict[str, Any]:
    """`stamp`, the act's instant and its label or its mark, as the evidence of a choice set to `value` keeps it, `saved` standing before."""

    receipt: dict[str, Any] = dict(stamp)
    if VIA in receipt:
        # Stated on every withdrawal by mail, whose record model holds the key required.
        receipt[GIVEN_BEFORE] = None
    if value:
        return receipt

    if is_given(saved, choice):
        # The grant this withdrawal ends, read as the renewal reads it.
        before = receipt_of(saved, choice)
        if before is not None:
            receipt[GIVEN_BEFORE] = before[1]
        return receipt

    standing = _evidence_of(saved, choice)
    if standing is not None and isinstance(standing.get(GIVEN_BEFORE), Mapping):
        # A withdrawal restated keeps the grant the first one ended.
        receipt[GIVEN_BEFORE] = dict(standing[GIVEN_BEFORE])

    return receipt


def compose_choices(
    *, path: str, saved: Mapping[str, Any], chosen: Mapping[FLEinwilligungChoice, bool], at: str, text_version: str
) -> dict[str, Any]:
    """The dotted `$set` a person's own press makes on the block at `path`, never the block whole, which is the record's."""

    set_document: dict[str, Any] = {}
    for choice, value in chosen.items():
        set_document[f"{path}.{choice}"] = value
        set_document[f"{path}.{EVIDENCE}.{choice}"] = _receipt(
            {"at": at, "text_version": text_version}, saved=saved, choice=choice, value=value
        )

    return set_document


def _evidence_of(block: Mapping[str, Any], choice: FLEinwilligungChoice) -> Mapping[str, Any] | None:
    evidence_set = block.get(EVIDENCE)
    receipt = evidence_set.get(choice) if isinstance(evidence_set, Mapping) else None

    return receipt if isinstance(receipt, Mapping) else None


def _at_of(block: Mapping[str, Any], choice: FLEinwilligungChoice) -> datetime | None:
    receipt = _evidence_of(block, choice)

    return datetime.fromisoformat(receipt["at"]) if receipt is not None and isinstance(receipt.get("at"), str) else None


def receipt_of(block: Mapping[str, Any], choice: FLEinwilligungChoice) -> tuple[datetime, dict[str, str]] | None:
    """When a block's choice was set, and its evidence but the grant it ended; `None` where no evidence says, its person never having set it."""

    at = _at_of(block, choice)
    if at is None:
        return None

    receipt = block[EVIDENCE][choice]

    return at, {field: value for field, value in receipt.items() if field != GIVEN_BEFORE}


def compose_renewed(*, path: str, saved: Mapping[str, Any], renewed: Mapping[str, Any]) -> dict[str, Any]:
    """The dotted `$set` renewing the block at `path` from `renewed`, its person's later answers, moving a choice set later with evidence."""

    # The confirmation's day only from a confirmation no older than the stored one:
    # an older registration admitted after a newer one would date the record backwards.
    new_at, old_at = renewed.get("confirmed_at"), saved.get("confirmed_at")
    younger = not (isinstance(old_at, str) and old_at) or (isinstance(new_at, str) and new_at >= old_at)
    set_fields: dict[str, Any] = (
        {f"{path}.{field}": value for field, value in renewed.items() if field not in (*CHOICES, EVIDENCE)} if younger else {}
    )
    for choice in CHOICES:
        new, old = receipt_of(renewed, choice), receipt_of(saved, choice)
        if choice not in renewed or new is None or (old is not None and new[0] <= old[0]):
            continue

        set_fields[f"{path}.{choice}"] = renewed[choice]
        # Judged against the stored block, so a withdrawal names the grant it ended there.
        set_fields[f"{path}.{EVIDENCE}.{choice}"] = _receipt(new[1], saved=saved, choice=choice, value=renewed[choice])

    return set_fields


def compose_mail_withdrawal(*, blocks: Mapping[str, Mapping[str, Any]], choices: Collection[FLEinwilligungChoice], at: str) -> dict[str, Any]:
    """The dotted `$set` withdrawing every one of `choices` a block grants, `blocks` keyed by their path; empty where none grants."""

    set_document: dict[str, Any] = {}
    for path, saved in blocks.items():
        for choice in choices:
            if not is_given(saved, choice):
                continue
            set_document[f"{path}.{choice}"] = False
            set_document[f"{path}.{EVIDENCE}.{choice}"] = _receipt({"at": at, VIA: MAIL}, saved=saved, choice=choice, value=False)

    return set_document


def compose_initial(*, confirmed_at: str, chosen: Mapping[FLEinwilligungChoice, bool], at: str, text_version: str) -> dict[str, Any]:
    """A person's block as their own confirmation writes it whole: the day, each choice, and its evidence under the page's wording."""

    evidence = {
        choice: _receipt({"at": at, "text_version": text_version}, saved={}, choice=choice, value=value) for choice, value in chosen.items()
    }

    return {"confirmed_at": confirmed_at, **chosen, EVIDENCE: evidence}
