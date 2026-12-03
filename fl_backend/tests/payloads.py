"""The request bodies a test submits, built from a stored document, the factories' type and the bracket's source builders."""

from collections.abc import Callable, Mapping
from typing import Any

from pydantic import BaseModel

from app.api.spiele.schemas import SPIEL_PATCH_WRITTEN_FIELDS, FLSpielortFieldPayload, FLSpielSchiedsrichterFieldPayload

PayloadFactory = Callable[..., dict[str, Any]]
SpielFactory = Callable[..., dict[str, Any]]


def sieger(spiel_nr: int) -> dict[str, Any]:
    return {"type": "spiel", "spiel_nr": spiel_nr, "ausgang": "sieger"}


def verlierer(spiel_nr: int) -> dict[str, Any]:
    return {"type": "spiel", "spiel_nr": spiel_nr, "ausgang": "verlierer"}


def gruppenplatz(gruppe: str, platz: int) -> dict[str, Any]:
    return {"type": "gruppe", "gruppe": gruppe, "platz": platz}


# The two blocks a payload takes field by field, which refuse any other: a test's document may carry
# more than the stored shape, the name a read joins among it.
NESTED_PAYLOAD_BLOCKS: Mapping[str, type[BaseModel]] = {
    "spielort": FLSpielortFieldPayload,
    "schiedsrichter": FLSpielSchiedsrichterFieldPayload,
}


def spiel_patch_body(stored: Mapping[str, Any], **overrides: Any) -> dict[str, Any]:
    """`stored` as the editor would submit it; overriding nothing gives the no-op save.

    Not the document: the editor sends the fixture's fields and the `version` it read, and none of the names a read joins.
    """

    body: dict[str, Any] = {field: stored.get(field) for field in SPIEL_PATCH_WRITTEN_FIELDS}

    for key, block in NESTED_PAYLOAD_BLOCKS.items():
        stored_block = body.get(key)
        if stored_block is not None:
            # Indexed rather than `.get`, so a stored block missing a field the payload needs fails
            # here rather than downstream on a body that looks well formed.
            body[key] = {field: stored_block[field] for field in block.model_fields}

    # The precondition is the version the editor was served, which no override of a field moves.
    body["version"] = stored.get("version", 0)

    return {**body, **overrides}
