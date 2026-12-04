"""One logger for the service: a message is a constant `<slice>.<event>`, each value a field in `extra=`, never one a person typed."""

import json
import logging
import logging.config
import re
import sys
from collections.abc import Mapping
from contextvars import ContextVar
from datetime import UTC, datetime

FL_LOGGER_NAME = "frankfurtleague"

# A sentinel rather than an absent field, so a reader can rely on the key on every line.
NO_REQUEST_SENTINEL = "SYSTEM"
trace_id_var: ContextVar[str] = ContextVar("trace_id", default=NO_REQUEST_SENTINEL)

# Taken out of every line, a library's text included, in the classes the frontend spells too, which a shared case holds
# alike; the top-level label opens with a letter, sparing a package path's `name@1.2.3`.
# The second branch keeps a run no address ends whole, so the search resumes past it and runs in time linear in the text.
ADDRESS = re.compile(r"([\w.!#$%&'*+/=?^`{|}~-]+@[\w-]+(?:\.[\w-]+)*\.[^\W\d_][\w-]*)|[\w.!#$%&'*+/=?^`{|}~-]+")
SCRUBBED = "[address]"


def _address_scrubbed(match: re.Match[str]) -> str:
    """An address as `SCRUBBED`, and a run that holds none as it stands."""
    return match[0] if match[1] is None else SCRUBBED


# What every record carries, so whatever else a call passes in `extra=` is a field of its line.
# uvicorn adds `color_message`, a copy of its message with terminal escapes in it.
_RECORD_ATTRIBUTES = frozenset(vars(logging.makeLogRecord({}))) | {"message", "asctime", "trace_id", "color_message"}


class TraceContextFilter(logging.Filter):
    """The request's trace id onto every record, a library's included, since the handler sees them all."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.trace_id = trace_id_var.get()
        return True


def _fields(record: logging.LogRecord) -> dict[str, object]:
    return {key: value for key, value in vars(record).items() if key not in _RECORD_ATTRIBUTES}


def _scrubbed(value: object) -> object:
    """Every string inside `value` without an address, scrubbed before serialising, where an escaped `\\n` would lose its `n`."""

    if isinstance(value, str):
        return ADDRESS.sub(_address_scrubbed, value)
    if isinstance(value, Mapping):
        return {key: _scrubbed(item) for key, item in value.items()}
    if isinstance(value, list | tuple):
        return [_scrubbed(item) for item in value]
    return value


class JSONFormatter(logging.Formatter):
    """The service's line: one JSON document, in the envelope the frontend writes too."""

    def format(self, record: logging.LogRecord) -> str:
        line: dict[str, object] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "level": record.levelname,
            "service": "fl_backend",
            # Stamped by `TraceContextFilter`, which the one handler formatting this line carries; read off the record's
            # attributes as a `%(name)s` format reads one, since `LogRecord` declares none for it.
            "trace_id": vars(record)["trace_id"],
            "message": record.getMessage(),
            "module": record.module,
            "line": record.lineno,
            **_fields(record),
        }
        if record.exc_info and record.exc_info[1] is not None:
            failure = record.exc_info[1]
            line["error"] = {"name": type(failure).__name__, "message": str(failure), "stack": self.formatException(record.exc_info)}
        # A field holding an id or an instant is written as its text, scrubbed too, rather than failing the line.
        return json.dumps(_scrubbed(line), ensure_ascii=False, default=lambda value: _scrubbed(str(value)))


def setup_logging() -> None:
    """Every record to stdout, ours and the libraries' alike, as one JSON document each, wherever the service runs."""

    logging.config.dictConfig(
        {
            "version": 1,
            "disable_existing_loggers": False,
            "filters": {"trace": {"()": TraceContextFilter}},
            "formatters": {"line": {"()": JSONFormatter}},
            "handlers": {"stdout": {"class": "logging.StreamHandler", "stream": sys.stdout, "formatter": "line", "filters": ["trace"]}},
            "root": {"handlers": ["stdout"], "level": "INFO"},
            "loggers": {
                # Configured to take uvicorn's own plain-text handlers off, so its lines reach the root's.
                "uvicorn": {"propagate": True},
                # Off by name: configuring `uvicorn` sets every child of it to propagate, and
                # `TraceContextMiddleware` writes the request's one line.
                "uvicorn.access": {"propagate": False},
            },
        }
    )


fl_logger = logging.getLogger(FL_LOGGER_NAME)
