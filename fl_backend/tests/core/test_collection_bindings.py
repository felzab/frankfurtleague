"""Every route takes the collection its parameter names, which `tests.handles.wired`, handing collections over by that name, never tells."""

from collections.abc import Iterator

from fastapi.dependencies.models import Dependant

from app.core.collections import Collection
from app.core.db import collection_dependency
from tests.app_client import app_under_test
from tests.core.app_source import api_routes

SUFFIX = "_collection"

COLLECTION_OF = {collection_dependency(collection): collection for collection in Collection}


def misbound(dependant: Dependant) -> Iterator[str]:
    for dependency in dependant.dependencies:
        bound = COLLECTION_OF.get(dependency.call) if dependency.call is not None else None
        if bound is not None and dependency.name is not None and dependency.name.endswith(SUFFIX) and dependency.name != f"{bound}{SUFFIX}":
            yield f"{dependency.name} is {bound}"
        yield from misbound(dependency)


def test_every_parameter_named_for_a_collection_is_bound_to_it():
    """The ban list's parameter bound to the grants lets a banned person sign in, and every case calling the handler by name stays green."""

    assert [f"{route.path}: {fault}" for route in api_routes(app_under_test()) for fault in misbound(route.dependant)] == []
