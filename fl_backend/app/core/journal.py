"""The journal: a line for each erasure, withdrawal and objection, which a restore of the database and its log undoes."""

import secrets
from collections.abc import Awaitable, Callable, Sequence
from itertools import batched
from types import TracebackType
from typing import Final, Literal

from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.errors import PyMongoError

from app.core.logging import fl_logger
from app.core.transactions import UNKNOWN_COMMIT_RESULT

PrivacyAct = Literal["erasure", "withdrawal", "objection"]

# Docker cuts a line at 16 KiB, and a `grep` for the message misses everything past a cut. The longest entry, a
# seat's, is 67 bytes once quoted, so a part stays near 8 KiB.
PART_ENTRIES_MAX: Final = 120


def privacy_line(
    act: PrivacyAct, records: Sequence[str], choices: Sequence[str] = (), seats: Sequence[str] = (), rows: Sequence[str] = ()
) -> None:
    """INFO lines naming the act and each record as `collection/id`, never an address or a name, in parts sharing an `act_id`.

    An erasure's `seats` read `collection/id/seat`, a confirmed seat's day after them, and its `rows` `collection/id/path`
    for every other field that named the address; a withdrawal's or an objection's `seats` say whose block it was.
    """

    held = {"records": records, "choices": choices, "seats": seats, "rows": rows}
    entries = [(key, entry) for key, values in held.items() for entry in values]
    parts = list(batched(entries, PART_ENTRIES_MAX, strict=False)) or [()]
    act_id = secrets.token_hex(8)
    for part, chunk in enumerate(parts, start=1):
        fl_logger.info(
            "journal.act",
            extra={
                "act": act,
                "act_id": act_id,
                "part": part,
                "parts": len(parts),
                **{key: [entry for owner, entry in chunk if owner == key] for key in held},
            },
        )


def _lost_its_answer(failure: BaseException | None) -> bool:
    """Whether a transaction's failure is a commit whose answer never came: it may have landed."""

    return isinstance(failure, PyMongoError) and failure.has_error_label(UNKNOWN_COMMIT_RESULT)


class Journal:
    """Entered around a transaction block, writing what its last attempt noted once the commit lands or loses its answer.

    Outside the block, whose abort a failure meets first; never in the callback.
    """

    def __init__(self) -> None:
        self._noted: list[tuple[PrivacyAct, Sequence[str], Sequence[str], Sequence[str], Sequence[str]]] = []

    def attempted[T, *Arguments](
        self, callback: Callable[[AsyncClientSession, *Arguments], Awaitable[T]]
    ) -> Callable[[AsyncClientSession, *Arguments], Awaitable[T]]:
        """`callback`, noting afresh in each attempt: the driver runs it again on a transient error, and a rolled-back attempt did nothing."""

        async def noting_afresh(session: AsyncClientSession, *arguments: *Arguments) -> T:
            self._noted = []
            return await callback(session, *arguments)

        return noting_afresh

    def note(
        self, act: PrivacyAct, records: Sequence[str], choices: Sequence[str] = (), seats: Sequence[str] = (), rows: Sequence[str] = ()
    ) -> None:
        self._noted.append((act, records, choices, seats, rows))

    async def __aenter__(self) -> Journal:
        return self

    async def __aexit__(self, kind: type[BaseException] | None, failure: BaseException | None, traceback: TracebackType | None) -> None:
        # A lost answer writes too: the act may have landed, and repeating what its person asked for wrongs nobody.
        if failure is None or _lost_its_answer(failure):
            for noted in self._noted:
                privacy_line(*noted)
