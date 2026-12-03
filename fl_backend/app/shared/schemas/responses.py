from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.core.codes import Code
from app.core.exceptions import Bound
from app.shared.schemas.custom import CustomVersion


class BaseReadModel(BaseModel):
    """The base a served model holding a field with a default takes, so the field the answer always carries is published as required."""

    # Per model, a nested one's included; a model a payload also declares stays off it, or its schemas part in two.
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class BasePayload(BaseModel):
    """Every request body's base and each nested model's: an undeclared key is refused, and text is stripped before any bound."""

    # Beside the read base, never above it, lest a read refuse a key a stored document has grown, and named last by a
    # payload deriving from a read shape, the later base's configuration winning.
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class FLRefusedField(BaseModel):
    # The first member of every `loc` FastAPI reports: a set that moves with FastAPI, never with this file.
    in_: Literal["body", "query", "path", "header", "cookie"] = Field(alias="in")
    path: list[str | int]
    # Pydantic's error `type`, never its English `msg`: one of Pydantic's own, a domain rule's `Rule`, or on an
    # endpoint's refusal its `Code`.
    kind: str
    # The bounds the rule holds the refused value to, JSON scalars or whole-number lists by the rule's names, one possibly
    # another field of the payload; empty for Pydantic's own kinds and where the rule names none.
    ctx: dict[str, Bound]


# The failure body as published, never as built: the handler writes plain dicts, since a model raising inside a
# handler leaves the caller with no answer at all.
class FLFailureBody(BaseModel):
    """Every refusal's one body, whatever its status, in the shape of RFC 9457's problem details.

    Its members are this API's own extensions alone: a client words a refusal from its code, so no
    `type`, `title` or `detail` carries English a visitor would read.
    """

    error_code: Code
    trace_id: str
    # Each field the refusal judged, so a form marks it; empty where it judged none.
    fields: list[FLRefusedField]


class FLVersionResponse(BaseReadModel):
    """The record's version after an editor's save, which the editor's next save sends."""

    version: CustomVersion


class FLSaisonRetentionResponse(BaseReadModel):
    """A retention pass over the seasons: how many of its writes failed, each met again by the next pass."""

    # One sum over every clock rather than a count per clock: the line logging each row names its clock.
    failed: int
