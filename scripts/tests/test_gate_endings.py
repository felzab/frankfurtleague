"""A scope's status read into the exit contract, alone or beside others, since a wrong class prints the same lines and no reader sees it."""

from __future__ import annotations

import os
import re
import shutil
from pathlib import Path
from typing import Final

import pytest
from conftest import BASH, REPO_ROOT, base_env, run_bounded, run_shell, write_shell

# The engine, each `compose` call but `version` a render, and `run` the docs scope's lychee answering `FL_LYCHEE_EXIT` or
# an image probe answering as a clean image does.
DOCKER: Final = r"""#!/usr/bin/env bash
case "${1:-}" in
  version) printf 'stub\n'; exit 0 ;;
  compose) exit 0 ;;
  run)
    if [[ " $* " == *" id -u "* ]]; then printf '1001\n'; exit 0; fi
    printf 'stub: lychee answered %s\n' "${FL_LYCHEE_EXIT:-0}"; exit "${FL_LYCHEE_EXIT:-0}" ;;
esac
printf 'stub: no answer for docker %s\n' "$*" >&2
exit 1
"""

# pnpm answering each command as `FL_PNPM_<command>` says, `<status>:<code>` printing `Error: ERR_PNPM_<code>` as pnpm
# 12.26.0 prints it, and Orval writing the committed client under `FL_CONTRACT=written`.
PNPM: Final = r"""#!/usr/bin/env bash
if [[ "$1" == --dir ]]; then cd "$2" || exit 1; shift 2; fi
if [[ "$1" == exec ]]; then
  if [[ "${2:-}" == orval && "${FL_CONTRACT:-}" == written ]]; then cp -r src/core/generated "${CONTRACT_SCRATCH}/generated"; fi
  exit 0
fi
variable="FL_PNPM_${1//[^A-Za-z]/_}"
answer="${!variable:-0}"
if [[ "$answer" == *:* ]]; then printf 'Error: ERR_PNPM_%s\n  stub: pnpm %s\n' "${answer#*:}" "$*" >&2; fi
exit "${answer%%:*}"
"""


def _answers(variable: str) -> str:
    """A stand-in answering the status `variable` names, 0 where it names none."""
    return f'#!/usr/bin/env bash\nexit "${{{variable}:-0}}"\n'


# The virtualenv's interpreter, every module answering 0 but the edge test's pytest, which ends as `FL_EDGE` says, its
# refusal as `pytest.exit` ends one. Under `FL_CONTRACT=written` the document generator writes the committed document.
PYTHON: Final = r"""#!/usr/bin/env bash
if [[ "${1:-} ${2:-}" == "-m app.openapi_document" && "${FL_CONTRACT:-}" == written ]]; then cp openapi.json "$3"; fi
if [[ "$*" == "-m pytest scripts/checks/edge_test.py" && "${FL_EDGE:-pass}" == refusal ]]; then
  printf 'stub: could not start the pinned nginx for the edge test.\n'
  exit 2
fi
exit 0
"""

# The self-check, a script on the library too, passing.
SELFCHECK: Final = r"""#!/usr/bin/env bash
source "$(dirname "${BASH_SOURCE[0]}")/../lib/_lib.sh"
ok "the scripts passed"
"""

COPIED: Final = (
    "scripts/gate/verify.sh",
    "scripts/lib/_lib.sh",
    "docker-compose.yml",
    "docker-compose.local.yml",
    "docker-compose.e2e.yml",
    "scripts/gate/tools.Dockerfile",
)


def _committed(root: Path) -> None:
    """The fixture tree as a repository holding its every file, which the format and db scopes ask git about."""
    for command in (
        ("git", "init", "--quiet"),
        ("git", "add", "--all"),
        ("git", "-c", "user.name=fixture", "-c", "user.email=fixture@example.com", "commit", "--quiet", "--message=fixture"),
    ):
        done = run_bounded(command, cwd=root)
        assert done.returncode == 0, done.stdout + done.stderr


def _gate(scratch: Path, *scopes: str, answers: dict[str, str], committed: bool = True) -> tuple[int, str]:
    """`verify.sh` run once over `scopes` behind the stand-ins, its exit code and both streams, the tree a repository where `committed`."""
    assert BASH is not None, "no bash on PATH -- every script in scripts/ needs one"
    root = scratch / "checkout"
    for path in COPIED:
        (root / path).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(REPO_ROOT / path, root / path)
    write_shell(root / "scripts" / "gate" / "selfcheck.sh", SELFCHECK)
    (root / "fl_frontend" / "src" / "core" / "generated").mkdir(parents=True)
    write_shell(root / "fl_frontend" / "src" / "core" / "generated" / "client.ts", "export {};\n")
    (root / "fl_backend").mkdir()
    write_shell(root / "fl_backend" / "openapi.json", "{}\n")
    answers = {"FL_CONTRACT": "written", "VERIFY_IMAGES_BUILT": "1"} | answers
    if committed:
        _committed(root)
    venv = root / "fl_backend" / ".venv" / "bin"
    venv.mkdir(parents=True)
    os.chmod(write_shell(venv / "python", PYTHON), 0o755)
    os.chmod(write_shell(venv / "zizmor", _answers("FL_ZIZMOR_EXIT")), 0o755)
    stubs = scratch / "engine"
    stubs.mkdir()
    os.chmod(write_shell(stubs / "docker", DOCKER), 0o755)
    os.chmod(write_shell(stubs / "uv", _answers("FL_UV_EXIT")), 0o755)
    os.chmod(write_shell(stubs / "pnpm", PNPM), 0o755)
    (root / "fl_frontend" / "node_modules").mkdir(parents=True)
    environment = base_env() | {"PATH": str(stubs) + os.pathsep + os.environ["PATH"]} | answers
    done = run_shell(BASH, root / "scripts" / "gate" / "verify.sh", *scopes, env=environment, cwd=root)
    return done.returncode, done.stdout + done.stderr


def _wrong(exited: int, output: str, code: int, says: str) -> list[str]:
    wrong: list[str] = []
    if exited != code:
        wrong.append(f"exited {exited}, and the exit contract gives it {code}")
    if says not in output:
        wrong.append(f"nothing it printed says {says!r}")
    return wrong


def test_a_green_run_closes_on_what_ran(tmp_path: Path) -> None:
    """A run naming fewer scopes counts them, and never closes as a run of every scope."""
    exited, output = _gate(tmp_path, "--scripts", "--backend", "--frontend", answers={})
    wrong = _wrong(exited, output, 0, "Green — 3 scopes, no findings, ")
    assert not wrong, "\n".join(wrong) + "\n" + output


@pytest.mark.parametrize(
    ("answers", "code", "row", "closes"),
    [
        # lychee answers 2 for a broken link and 1 for its own failure.
        pytest.param({"FL_LYCHEE_EXIT": "2"}, 1, ("docs", "failed"), "finding(s) in this run", id="a-finding"),
        pytest.param({"FL_EDGE": "refusal"}, 2, ("ops", "refused"), "Refused after", id="a-refusal"),
        pytest.param({"FL_LYCHEE_EXIT": "1"}, 3, ("docs", "crashed"), "Crashed after", id="a-crash"),
    ],
)
def test_a_run_beside_others_ends_on_the_class_its_scope_ended_on(
    answers: dict[str, str], code: int, row: tuple[str, str], closes: str, tmp_path: Path
) -> None:
    """The docs and ops scopes side by side, one ending on a finding, a refusal or a crash: the run and its row end so."""
    exited, output = _gate(tmp_path, "--docs", "--ops", answers=answers)
    wrong = _wrong(exited, output, code, "running side by side: docs ops")
    scope, result = row
    if not re.search(rf"^\s+{scope}\s+{result}\s", output, re.MULTILINE):
        wrong.append(f"the table gives the {scope} row no {result!r}")
    if closes not in output:
        wrong.append(f"the run closed on no {closes!r}")
    assert not wrong, "\n".join(wrong) + "\n" + output


def test_a_registry_pnpm_cannot_reach_is_a_refusal(tmp_path: Path) -> None:
    """pnpm answers 1 for a registry it could not reach as for a finding, so its code decides."""
    exited, output = _gate(tmp_path, "--frontend", answers={"FL_PNPM_dedupe": "1:META_FETCH_FAIL"})
    wrong = _wrong(exited, output, 2, "pnpm could not read the registry")
    assert not wrong, "\n".join(wrong) + "\n" + output


def test_a_contract_check_git_cannot_answer_is_a_crash(tmp_path: Path) -> None:
    """Outside a repository git answers 128 for the untracked files it was asked, and the check ends as a crash rather than reading none."""
    exited, output = _gate(tmp_path, "--db", answers={}, committed=False)
    wrong = _wrong(exited, output, 3, "fatal: not a git repository")
    assert not wrong, "\n".join(wrong) + "\n" + output
