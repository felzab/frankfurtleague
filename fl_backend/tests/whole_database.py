"""Each collection holding a value anywhere in the database, so a value is looked for where nobody thought to put it."""

from collections.abc import Iterator, Mapping, Sequence
from typing import Annotated, Any, TypeAliasType, get_args, get_origin

from pydantic import BaseModel
from pymongo.asynchronous.database import AsyncDatabase

from app.core.collections import Collection
from app.shared.folding import sign_in_identifier
from app.shared.schemas.kontakt import CustomStoredAddress

# What marks a field as a stored address, by which `address_paths` finds each.
_HELD_FOLDED = get_args(CustomStoredAddress)[-1]

# The fields keeping an id by design, each saying what an act or a mail was about rather than whose it
# was: a log row's record, and an owed mail's key and record, which a revoke leaves alike.
_ABOUT: Mapping[str, tuple[str, ...]] = {
    Collection.ACTION_LOG: ("record_id",),
    Collection.OUTBOX: ("key", "reference"),
}


async def everything_in(database: AsyncDatabase) -> dict[str, list[Any]]:
    """Every document of every collection, in a fixed order, so two reads compare equal only where nothing was written."""

    return {name: await database[name].find().sort("_id", 1).to_list(length=None) for name in sorted(await database.list_collection_names())}


async def where_held(database: AsyncDatabase, *values: str, folded: bool = False, beside: Sequence[str] = ()) -> dict[str, list[str]]:
    """Per value, the collections holding it, named so a failure says where, exact unless `folded`."""

    def matchable(text: str) -> str:
        return text.casefold() if folded else text

    # Out before the search, each of `beside` being somebody else's text that spells a value: an address sharing the
    # person's local part spells their names.
    def searched(text: str) -> str:
        for other in map(matchable, beside):
            text = text.replace(other, "")
        return text

    rendered = {
        name: searched(matchable(str(await database[name].find().to_list(length=None)))) for name in await database.list_collection_names()
    }

    return {value: sorted(name for name, text in rendered.items() if matchable(value) in text) for value in values}


def _leaves(value: Any) -> Iterator[Any]:
    if isinstance(value, Mapping):
        for member in value.values():
            yield from _leaves(member)
    elif isinstance(value, list):
        for member in value:
            yield from _leaves(member)
    else:
        yield value


async def _leaves_by_collection(database: AsyncDatabase, *, apart: Mapping[str, tuple[str, ...]]) -> dict[str, list[Any]]:
    leaves: dict[str, list[Any]] = {}
    for name in await database.list_collection_names():
        for document in await database[name].find().to_list(length=None):
            kept = {key: member for key, member in document.items() if key not in apart.get(name, ())}
            leaves.setdefault(name, []).extend(_leaves(kept))

    return leaves


async def where_folded_to(database: AsyncDatabase, identifier: str) -> list[str]:
    """The collections holding a string the sign-in fold reads as `identifier`, a fullwidth or decomposed domain among them."""

    return sorted(
        name
        for name, leaves in (await _leaves_by_collection(database, apart={})).items()
        if any(isinstance(leaf, str) and sign_in_identifier(leaf) == identifier for leaf in leaves)
    )


async def where_referenced(database: AsyncDatabase, *ids: Any) -> dict[Any, list[str]]:
    """Per id, the collections holding it as a value or inside a string, the fields saying what a write or a notice was about apart."""

    by_collection = await _leaves_by_collection(database, apart=_ABOUT)

    def names(leaf: Any, record_id: Any) -> bool:
        return leaf == record_id or (isinstance(leaf, str) and str(record_id) in leaf)

    return {
        record_id: sorted(name for name, leaves in by_collection.items() if any(names(leaf, record_id) for leaf in leaves)) for record_id in ids
    }


def address_paths(model: type[BaseModel]) -> set[str]:
    """The dotted path of each field of a record model storing an address, a list's members at the list's own path."""

    def within(annotation: Any, metadata: Sequence[Any]) -> Iterator[str]:
        """The rest of the path to each address under one annotation, empty where it is one itself."""

        if _HELD_FOLDED in metadata:
            yield ""
        elif isinstance(annotation, TypeAliasType):
            yield from within(annotation.__value__, ())
        elif isinstance(annotation, type) and issubclass(annotation, BaseModel):
            yield from (f".{path}" for path in address_paths(annotation))
        elif get_origin(annotation) is Annotated:
            yield from within(annotation.__origin__, annotation.__metadata__)
        else:
            for member in get_args(annotation):
                yield from within(member, ())

    return {f"{field.alias or name}{rest}" for name, field in model.model_fields.items() for rest in within(field.annotation, field.metadata)}


def values_at(document: Any, path: str) -> list[Any]:
    """Every value standing at a dotted path of a stored document, through the lists on the way."""

    reached = [document]
    for step in path.split("."):
        members = [value[step] for value in reached if isinstance(value, Mapping) and value.get(step) is not None]
        reached = [each for member in members for each in (member if isinstance(member, list) else [member])]

    return reached
