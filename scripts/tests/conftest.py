"""The readers and runners the scripts' suites share whole, since a module's own copy of one comes to disagree with it."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Final

import pytest

REPO_ROOT: Final = Path(__file__).resolve().parent.parent.parent

# Not a skip condition: every script under `scripts/` is bash, so a machine without one cannot run
# the gate at all, and a contract silently skipped is what the suites driving one exist to stop.
BASH: Final = shutil.which("bash")

WINDOWS: Final = sys.platform == "win32"
# The runtime Git Bash's own bash runs on, which none of the launchers in front of it sits beside.
MSYS_RUNTIME: Final = "msys-2.0.dll"


def base_env() -> dict[str, str]:
    """The environment a script-driving case must not inherit: a parent gate run's colour and Actions state."""
    env = {name: value for name, value in os.environ.items() if not name.startswith("FL_GATE_")}
    env.pop("GITHUB_ACTIONS", None)
    env.pop("VERBOSE", None)
    env["FL_GATE_COLOR"] = "0"
    return env


def write_shell(path: Path, text: str) -> Path:
    """One shell fixture on disk, written with `newline=""`, since bash reads a Windows text-mode write's line ends as stray returns."""
    with path.open("w", encoding="utf-8", newline="") as handle:
        handle.write(text)
    return path


# The longest a process a case drives may run, below the gate's `faulthandler_timeout`, so a stand-in that never answers
# fails its case with the command named rather than holding the run to the CI job's timeout.
PROCESS_BOUND_S: Final = 120


def run_bounded(
    command: Sequence[str], *, env: Mapping[str, str] | None = None, cwd: Path | None = None, bound_s: float = PROCESS_BOUND_S
) -> subprocess.CompletedProcess[str]:
    """The one way a case runs a process, to its end or to `bound_s`, decoded as utf-8 by name, since `text=True` takes the locale's."""
    # `errors="replace"`: a byte outside utf-8 belongs in the output being asserted on rather than
    # in a decode error that says nothing about the run.
    return subprocess.run(  # noqa: S603 -- each case writes its own command
        tuple(command), capture_output=True, encoding="utf-8", errors="replace", env=env, cwd=cwd, timeout=bound_s, check=False
    )


def run_shell(
    bash: str, script: Path, *args: str, env: dict[str, str] | None = None, cwd: Path | None = None
) -> subprocess.CompletedProcess[str]:
    """One shell script run through `run_bounded`."""
    return run_bounded((bash, script.as_posix(), *args), env=env, cwd=cwd)


def _foreign_bash(found: str | None, *, windows: bool) -> str | None:
    """Why `found`, such as WSL's launcher or the one in Git's top `bin`, would fail cases that pass, or None where it runs them as written."""
    if not windows or found is None or (Path(found).parent / MSYS_RUNTIME).is_file():
        return None
    return (
        f"{found} is the first bash on PATH and not Git Bash's own, so cases that pass would fail under it."
        " Run pytest from Git Bash, whose PATH finds its own bash first."
    )


def pytest_configure() -> None:
    """Refused before collection: under a foreign bash every case running a script fails, saying nothing of why."""
    reason = _foreign_bash(BASH, windows=WINDOWS)
    if reason is not None:
        raise pytest.UsageError(reason)
