"""A POST the published contract marks safe is handed read-only database handles alone, and no other POST is."""

import inspect
from collections.abc import AsyncGenerator, AsyncIterator, Callable, Generator, Iterator
from typing import Any, Union, get_args, get_origin, get_type_hints

import pytest
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute
from pymongo import AsyncMongoClient
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection
from pymongo.asynchronous.database import AsyncDatabase

from app.core.collections import Collection
from app.core.db import collection_dependency, get_snapshot_session
from app.core.readonly import ReadCollection
from app.core.routing import SAFE, SAFE_WHEN
from tests.app_client import app_under_test
from tests.core.app_source import api_routes

# A handle every write goes through: a collection, or a database or client handing one out.
WRITABLE = (AsyncCollection, AsyncDatabase, AsyncMongoClient)
# The handles writing nothing: a read-only collection, and the request's snapshot session.
READ_ONLY = (ReadCollection, AsyncClientSession)
# The providers handing out the driver's own handle, narrowed to read-only by their consumer's annotation alone; any other
# provider of a read-only handle is opened, since it could write through a writable one and hand it back typed read-only.
FACTORIES = frozenset({*map(collection_dependency, Collection), get_snapshot_session})
# What a generator dependency is declared to return, of which FastAPI hands its consumer the yielded value.
GENERATORS = (AsyncGenerator, AsyncIterator, Generator, Iterator)

(SAFE_KEY,) = SAFE
(SAFE_WHEN_KEY,) = SAFE_WHEN

DOCUMENT = app_under_test().openapi()

POST_ROUTES = sorted(
    (route for route in api_routes(app_under_test()) if route.include_in_schema and "POST" in (route.methods or ())),
    key=lambda route: route.path,
)


def _handle_kind(declared: Any) -> type | None:
    """The handle class a parameter is declared as, or `None`; a union answers its writable member, else its read-only one."""

    if get_origin(declared) is Union:
        kinds = [kind for kind in map(_handle_kind, get_args(declared)) if kind is not None]
        return next((kind for kind in kinds if kind not in READ_ONLY), next(iter(kinds), None))
    kind = get_origin(declared) or declared
    # By identity, since `issubclass` refuses a protocol no runtime check is declared for.
    if kind in READ_ONLY:
        return kind
    if isinstance(kind, type) and issubclass(kind, WRITABLE):
        return kind
    return None


def _provided(call: Callable[..., Any]) -> Any:
    """The type a provider declares it hands its consumer: its return, or what it yields."""

    returned = get_type_hints(call).get("return")
    return get_args(returned)[0] if get_origin(returned) in GENERATORS else returned


def handles(dependant: Dependant) -> Iterator[tuple[str, type]]:
    """Every database handle the tree declares, named by consumer and parameter, with the class its consumer, else its provider, declares."""

    # The signature FastAPI injects by, `Annotated` taken off: a class's `__init__`, never the narrower annotations a class
    # may declare, and a callable instance's `__call__`.
    call = dependant.call
    target = call.__init__ if inspect.isclass(call) else call if inspect.isroutine(call) else type(call).__call__
    declared = get_type_hints(target) if call is not None else {}
    for sub in dependant.dependencies:
        kind = _handle_kind(declared.get(sub.name)) if sub.name is not None else None
        if kind is None and sub.call is not None:
            kind = _handle_kind(_provided(sub.call))
        # A factory is not opened, since below it the provider holds the client every handle comes from.
        if kind is None or (kind in READ_ONLY and sub.call not in FACTORIES):
            yield from handles(sub)
        else:
            yield f"{getattr(dependant.call, '__qualname__', dependant.call)}({sub.name})", kind


def _writable(route: APIRoute) -> list[str]:
    return sorted(where for where, kind in handles(route.dependant) if kind not in READ_ONLY)


def _marked(route: APIRoute) -> bool:
    return DOCUMENT["paths"][route.path_format]["post"].get(SAFE_KEY) is True


@pytest.mark.parametrize("route", POST_ROUTES, ids=lambda route: route.path)
def test_a_post_is_marked_safe_exactly_where_it_is_handed_no_writable_handle(route: APIRoute):
    """Both ways: a write marked safe misses the cache clear, and a read left unmarked clears it on every call."""

    writable = _writable(route)

    if _marked(route):
        assert writable == [], f"POST {route.path} is marked safe and is handed a writable handle: {writable}"
    else:
        assert writable != [], f"POST {route.path} is handed read-only handles alone, so the document must mark it `{SAFE_KEY}`"


def test_a_dry_run_mark_names_a_boolean_query_parameter():
    """The client reads it off the URL it sends, and Orval compares the mark with `DRY_RUN` but not the parameter's type."""

    for path, operations in DOCUMENT["paths"].items():
        for method, operation in operations.items():
            if SAFE_WHEN_KEY in operation:
                parameter = operation[SAFE_WHEN_KEY]
                kinds = {(each["in"], each["schema"].get("type")) for each in operation.get("parameters", []) if each["name"] == parameter}
                assert kinds == {("query", "boolean")}, f"{method.upper()} {path} is safe when `{parameter}`, which is no boolean query"
