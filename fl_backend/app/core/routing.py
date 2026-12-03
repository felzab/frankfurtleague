from http import HTTPStatus
from typing import Annotated, Any, Final

from fastapi import Query
from starlette.convertors import Convertor, register_url_convertor
from starlette.responses import Response

from app.shared.schemas.custom import OBJECT_ID_REGEX

CONVERTOR_NAME = "objectid"

# A POST writing nothing, "safe" as RFC 9110 section 9.2.1 means it, published so the frontend's client sends it as a
# read; it is handed read-only collections alone, and a test holds the mark to those types both ways.
SAFE: Final[dict[str, Any]] = {"x-safe": True}

# An operation writing nothing whenever this boolean query parameter is true, a write's dry run.
SAFE_WHEN: Final[dict[str, Any]] = {"x-safe-when": "dry_run"}

# A write's dry run answering only whether the write would land: refused as the write would be, and written nothing.
DryRun = Annotated[bool, Query(description="Judge this write as it would be judged, and write nothing")]

# Such a dry run's answer where the write would land: no content, since nothing was created to name.
DRY_RUN_PASSED: Final[dict[int | str, dict[str, Any]]] = {
    HTTPStatus.NO_CONTENT: {"description": "The `dry_run` found nothing the write would refuse"}
}


def dry_run_passed() -> Response:
    """The answer of a dry run the write would pass, which `DRY_RUN_PASSED` publishes."""

    return Response(status_code=HTTPStatus.NO_CONTENT)


class ObjectIdConvertor(Convertor[str]):
    # Constraining the parameter keeps a static path out of an id route whatever order the routers
    # load, and makes a malformed id a 404.
    regex = OBJECT_ID_REGEX

    def convert(self, value: str) -> str:
        return value

    def to_string(self, value: str) -> str:
        return value


# An import side effect -- `by_id()` is what keeps this module's import real.
register_url_convertor(CONVERTOR_NAME, ObjectIdConvertor())


def by_id(parameter: str) -> str:
    """The sub-path addressing one document by its ObjectId, `/{spiel_id:objectid}`, published without the convertor."""
    return f"/{{{parameter}:{CONVERTOR_NAME}}}"
