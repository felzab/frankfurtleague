"""The one place the backend reads the wall clock, which a request reads through `get_germany_now` so a test substitutes it.

A session's age and the action log's stamp read `now` directly, a session's sign-in being stamped on the real clock.
"""

from datetime import UTC, date, datetime, timedelta
from typing import Final
from zoneinfo import ZoneInfo

GERMANY: Final = ZoneInfo("Europe/Berlin")


def now() -> datetime:
    """The current instant, in German time: an aware value, so it compares and stores as the same instant in any zone."""

    return datetime.now(GERMANY)  # noqa: TID251


def german_day(instant: datetime) -> str:
    """The German day `instant` falls on, as every stored and served day is spelled."""

    return instant.astimezone(GERMANY).strftime("%Y-%m-%d")


def days_after(*, day: str, days: int) -> str:
    return (date.fromisoformat(day) + timedelta(days=days)).isoformat()


def german_instant(day: str, wall_time: str) -> datetime:
    """The instant a German day and clock time name, in UTC, since two Berlin-zoned values misorder a clock change's hour."""

    return datetime.fromisoformat(f"{day}T{wall_time}").replace(tzinfo=GERMANY).astimezone(UTC)


def utc_stamp(moment: datetime) -> str:
    """The instant a person's evidence is stamped with, in UTC with an offset: a local string sorts October's repeated hour wrongly."""

    return moment.astimezone(UTC).isoformat(timespec="seconds")
