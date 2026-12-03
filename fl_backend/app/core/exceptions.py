from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from http import HTTPStatus
from typing import Any, Literal, LiteralString

from pydantic_core import PydanticCustomError  # noqa: TID251 -- the one place a rule is raised

from app.core.codes import Code, FieldCode, Rule

# The path inside the body a refusal judged, as a `payload_refused` names its own, so a form can mark the field.
FieldPath = tuple[str | int, ...]

# One bound a rule holds a refused value to, by the name the rule gives it: a JSON scalar, or a list of whole numbers
# such as the fixtures a retirement waits on, which is all a failure body's `ctx` carries.
type Bound = str | int | float | bool | list[int]

# Where the field a refusal names arrived: the body, or the path a by-id write names its record in.
type FieldLocation = Literal["body", "path"]

# What a fault judged: who asks against the typed value (403), the value against what is stored (409), or the payload
# against itself (422).
type FaultStatus = Literal[HTTPStatus.FORBIDDEN, HTTPStatus.CONFLICT, HTTPStatus.UNPROCESSABLE_CONTENT]


@dataclass(frozen=True, slots=True, kw_only=True)
class FieldFault:
    """One box a judge refused, never raised alone: its `bounds` reach the caller as `ctx`, so a moved bound moves the box's phrase."""

    path: FieldPath
    code: FieldCode
    status: FaultStatus
    bounds: Mapping[str, Bound] = field(default_factory=dict[str, Bound])


# What a field check answers: the fault it found, one per box where its rule names several, or `None`.
type FieldCheck = FieldFault | Sequence[FieldFault] | None


def faults_of(checks: Iterable[FieldCheck]) -> tuple[FieldFault, ...]:
    """Every fault these checks found, in the order they were asked."""

    return tuple(fault for check in checks if check is not None for fault in ((check,) if isinstance(check, FieldFault) else check))


@dataclass(frozen=True, slots=True, kw_only=True)
class Subject:
    """The one field a gate's refusal stands at, never a box's fault: its caller picks the gate's sentence by it, marking no box."""

    path: FieldPath
    location: FieldLocation
    bounds: Mapping[str, Bound] = field(default_factory=dict[str, Bound])


def is_bound(value: Any) -> bool:
    """Whether a context member is a `Bound` a failure body can carry: anything else names nothing a caller could word."""

    if isinstance(value, list):
        return all(isinstance(member, int) and not isinstance(member, bool) for member in value)

    return isinstance(value, str | int | float | bool)


def rule_refusal(rule: Rule, message: LiteralString, bounds: Mapping[str, Bound] | None = None) -> PydanticCustomError:
    """A domain rule's refusal for a validator to raise: its kind one of `Rule`'s, so a kind the contract does not publish fails the type check.

    `message` is the English a log line reads, never a visitor.
    """

    return PydanticCustomError(rule, message, None if bounds is None else dict(bounds))


class APIError(Exception):
    """A gate's refusal: its status, the code naming its reason and at most the one field it stands at, all a failure body carries.

    A gate check returns one unraised, or `None`, so a page can be served the code a press would meet before anyone presses.
    """

    def __init__(
        self,
        status: HTTPStatus,
        code: Code,
        *,
        headers: Mapping[str, str] | None = None,
        subject: Subject | None = None,
    ):
        super().__init__(code)
        self.status_code = int(status)
        self.error_code = code
        self.headers = headers
        self.subject = subject

    @property
    def faults(self) -> tuple[FieldFault, ...]:
        """The box faults this refusal names: none, on a gate."""

        return ()


class FieldRefusal(APIError):
    """Every fault one collecting call found, as one refusal whose code and status are the first fault's."""

    def __init__(self, faults: tuple[FieldFault, ...]):
        first, *_ = faults
        super().__init__(first.status, first.code)
        self._faults = faults

    @property
    def faults(self) -> tuple[FieldFault, ...]:
        """Every fault the collecting call found, in the order it asked them."""

        return self._faults


class DocumentNotFoundError(APIError):
    """A read or a filtered write that matched nothing, its own type so a caller taking a miss as an answer catches no other."""

    def __init__(self) -> None:
        super().__init__(HTTPStatus.NOT_FOUND, Code.DOCUMENT_NOT_FOUND)


# Factories rather than shared instances: a raised exception keeps its traceback and context, which one shared instance
# would carry from every earlier raise and request into the next.


def link_invalid() -> APIError:
    """`link_invalid` at 404: the link opens no record, a stranger's guess and a spent link alike."""

    return APIError(HTTPStatus.NOT_FOUND, Code.LINK_INVALID)


def link_expired() -> APIError:
    """`link_expired` at 410: the link opens its record, which takes no answer through it any more; no write reopens it."""

    return APIError(HTTPStatus.GONE, Code.LINK_EXPIRED)


def as_judged_on_stored_state(check: FieldCheck) -> APIError | None:
    """`check`'s faults as a write judging stored values it carries no body for answers them: one gate, its status and code the first's.

    Never on a field, whose path would name a box of a body the request has not got.
    """

    faults = faults_of((check,))
    if not faults:
        return None

    return APIError(faults[0].status, faults[0].code)


# RFC 9110's 401 must carry a challenge, and `Bearer` would name the tier key, which passed: the
# scheme names the actor's own headers instead.
ACTOR_CHALLENGE = "FL-Actor"
