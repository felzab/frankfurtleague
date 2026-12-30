"""A database that can only be read, so an operation writing nothing is one the type checker holds to it."""

from collections.abc import AsyncIterator, Mapping
from typing import Any, Protocol

from pymongo.asynchronous.client_session import AsyncClientSession


class ReadCommandCursor[DocumentT](Protocol):
    """What a read takes from `AsyncCommandCursor`: its documents, and not the `session` it holds."""

    def __aiter__(self) -> AsyncIterator[DocumentT]: ...

    async def to_list(self, length: int | None = None) -> list[DocumentT]: ...


class ReadCursor[DocumentT](ReadCommandCursor[DocumentT], Protocol):
    """What a read takes from `AsyncCursor`, and not the `collection` or the `session` it holds, each a way back to a write."""

    def sort(self, key_or_list: Any, direction: int | str | None = None) -> ReadCursor[DocumentT]: ...

    def limit(self, limit: int) -> ReadCursor[DocumentT]: ...

    def skip(self, skip: int) -> ReadCursor[DocumentT]: ...

    # Its context, which closes it on the way out, so a read stopping at its first match frees the server's cursor.
    async def __aenter__(self) -> ReadCursor[DocumentT]: ...

    async def __aexit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None: ...


# What the type checker misses: the snapshot session's `client`, a `$out` or `$merge` stage, a handle passed through `Any`, a
# narrowing to the driver's class, the client on `request.app.state`, a `cast`, a dynamic call and a comment silencing pyright.
class ReadCollection[DocumentT: Mapping[str, Any]](Protocol):
    """The reads of `AsyncCollection`, cursors narrowed to their reads, a pipeline and an index hint `Any` as the driver's types are private."""

    def find(self, *args: Any, **kwargs: Any) -> ReadCursor[DocumentT]: ...

    async def find_one(self, filter: Any | None = None, *args: Any, **kwargs: Any) -> DocumentT | None: ...

    async def aggregate(
        self,
        pipeline: Any,
        session: AsyncClientSession | None = None,
        let: Mapping[str, Any] | None = None,
        comment: Any | None = None,
        **kwargs: Any,
    ) -> ReadCommandCursor[DocumentT]: ...

    async def count_documents(
        self,
        filter: Mapping[str, Any],
        session: AsyncClientSession | None = None,
        comment: Any | None = None,
        **kwargs: Any,
    ) -> int: ...

    async def distinct(
        self,
        key: str,
        filter: Mapping[str, Any] | None = None,
        session: AsyncClientSession | None = None,
        comment: Any | None = None,
        hint: Any | None = None,
        **kwargs: Any,
    ) -> list[Any]: ...


class ReadDatabase(Protocol):
    """The collections of `AsyncDatabase`, each to read alone, and not the `client` it holds."""

    def __getitem__(self, name: str, /) -> ReadCollection[Mapping[str, Any]]: ...
