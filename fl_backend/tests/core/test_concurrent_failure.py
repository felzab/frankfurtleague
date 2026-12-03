"""What a failed run does to the runs started beside it."""

import asyncio

import pytest

from app.core.concurrency import concurrently
from app.core.exceptions import DocumentNotFoundError


async def test_a_failure_stops_the_other_runs_and_escapes_as_itself():
    """No read outlives its request, and the failure escapes bare, never in an `ExceptionGroup`, so a 404 raised in a run answers 404."""

    refusal = DocumentNotFoundError()
    stopped = asyncio.Event()

    async def refused() -> None:
        await asyncio.sleep(0)
        raise refusal

    async def unanswered() -> None:
        try:
            await asyncio.Event().wait()
        finally:
            stopped.set()

    with pytest.raises(DocumentNotFoundError) as raised:
        await concurrently(refused(), unanswered())

    assert raised.value is refusal
    assert stopped.is_set(), "the other run was still going when the failure escaped"
