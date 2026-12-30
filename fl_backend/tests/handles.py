"""The database a handler takes, some of its collections stood in for."""

from typing import Any, cast

from pymongo.asynchronous.database import AsyncDatabase

from app.core.collections import Collection


class _Replacing:
    def __init__(self, database: AsyncDatabase, stand_ins: dict[Collection, Any]) -> None:
        self._database = database
        self._stand_ins = stand_ins

    @property
    def client(self) -> Any:
        return self._database.client

    def __getitem__(self, name: str) -> Any:
        return self._stand_ins[Collection(name)] if name in self._stand_ins else self._database[name]


def replacing(database: AsyncDatabase, /, **stand_ins: Any) -> AsyncDatabase:
    """`database`, each keyword's stand-in handed out for the collection of that name, a stand-in of `None` left out."""

    # A name of no collection fails at `Collection(...)` rather than as a stand-in nothing asks for.
    return cast(
        AsyncDatabase, _Replacing(database, {Collection(name): stand_in for name, stand_in in stand_ins.items() if stand_in is not None})
    )
