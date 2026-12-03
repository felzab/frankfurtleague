from collections.abc import Mapping
from typing import Any


def build_key_filter(*, key: str) -> Mapping[str, Any]:
    """The key lookup, carrying the unique index's partial term, which an equality alone does not imply, or the planner scans."""

    return {"idempotency_key": {"$eq": key, "$type": "string"}}
