"""The deploy's verdict, driven through `scripts/ops/deploy.sh` itself in a fixture tree, behind stand-ins for the server's engine and host."""

from __future__ import annotations

import os
import shutil
from pathlib import Path
from typing import Final

import pytest
from conftest import BASH, REPO_ROOT, base_env, run_shell, write_shell

PREVIOUS: Final = "sha-aaaaaaa"
NEW: Final = "sha-bbbbbbb"
SERVICES: Final = ("frontend", "backend", "nginx", "cloudflared")
HEALTHY: Final = {service: "running healthy" for service in SERVICES}
SAID_HEALTHY: Final = "every service is running and healthy"
# A failed run's last line, which names the way back and leaves running it to the operator.
GO_BACK: Final = f"go back to the build pinned before it:  ./scripts/ops/deploy.sh {PREVIOUS}"
# Its way back where nginx or the connector is at fault, which the script's help states whole.
PULL_A_COMMIT: Final = (
    "Pull a commit whose configuration nginx and the connector take and deploy it, as docs/ops/runbooks.md section 1, Going back by hand, says."
)
# What it names first where the connector fails without nginx, whose token file no commit carries.
TOKEN_FILE_FIRST: Final = "Check the connector's token file first, as docs/ops/spec.md section 3 says where no tunnel registers."  # noqa: S105 -- a message

# The engine, logging each call with its tag, its `ps` answering as Docker documents it
# (https://docs.docker.com/reference/cli/docker/compose/ps/), the stopped and one-off containers under `--all` alone.
DOCKER: Final = r"""#!/usr/bin/env bash
d="$FL_DEPLOY_DIR"
printf '%s TAG=%s\n' "$*" "${TAG-}" >> "$d/calls"
[[ "$1" == compose ]] || exit 0
shift
unread="$(cat "$d/unread" 2>/dev/null)"
case "$1" in
  version) exit "$(cat "$d/compose-version")" ;;
  up)
    if [[ "${!#}" == nginx ]]; then
      if [[ -f "$d/recreated" ]]; then cp "$d/recreated" "$d/containers"; fi
      exit "$(cat "$d/recreate")"
    fi
    exit "$(cat "$d/up")" ;;
  pull) exit "$(cat "$d/pull" 2>/dev/null || printf 0)" ;;
  config)
    if [[ "$unread" == config-fails ]]; then printf '%s\n' 'service "backend" refers to undefined secret' >&2; exit 1; fi
    printf '%s\n' frontend backend nginx cloudflared ;;
  exec)
    if [[ " $* " == *" nginx -t "* ]]; then
      code="$(cat "$d/nginx-t")"
      # nginx's own refusal, as nginx 1.x writes it.
      if [[ "$code" == 1 ]]; then
        printf '%s\n' 'nginx: [emerg] unknown directive "limit_reqq" in /etc/nginx/conf.d/site.conf:3' \
          'nginx: configuration file /etc/nginx/nginx.conf test failed' >&2
      fi
      exit "$code"
    fi ;;
  logs) if [[ " $* " == *" --since "*" frontend "* && -f "$d/frontend-log" ]]; then cat "$d/frontend-log"; fi ;;
  ps)
    if [[ "$unread" == ps-fails ]]; then printf '%s\n' 'Cannot connect to the Docker daemon' >&2; exit 1; fi
    all=0 format=0
    for arg in "$@"; do
      case "$arg" in --all|-a) all=1 ;; --format) format=1 ;; esac
    done
    if (( ! format )); then printf '%s\n' 'NAME SERVICE STATUS'; exit 0; fi
    while read -r service state health; do
      if (( all )) || [[ "$state" == running ]]; then printf '%s %s %s\n' "$service" "$state" "${health-}"; fi
    done < "$d/containers"
    if (( all )) && [[ -f "$d/one-offs" ]]; then cat "$d/one-offs"; fi ;;
esac
exit 0
"""

UNAME: Final = "#!/usr/bin/env bash\nprintf '%s\\n' Linux\n"

# journald's merged configuration as `systemd-analyze cat-config` prints it on the server: each file
# under a comment naming it, the main file setting nothing and the drop-ins in file-name order.
JOURNAL_MAIN: Final = "# /etc/systemd/journald.conf\n[Journal]\n#Storage=auto\n#MaxRetentionSec=0\n#MaxFileSec=1month\n#ForwardToSyslog=yes\n\n"
JOURNAL_LEAGUE: Final = (
    "# /etc/systemd/journald.conf.d/frankfurtleague.conf\n[Journal]\nStorage=persistent\nMaxFileSec=12h\nMaxRetentionSec=204h\n\n"
)
JOURNAL: Final = JOURNAL_MAIN + JOURNAL_LEAGUE + "# /etc/systemd/journald.conf.d/syslog.conf\n[Journal]\nForwardToSyslog=no\n"
# The command's own answer where there is none, bash's for a name on no PATH.
SYSTEMD_ANALYZE: Final = r"""#!/usr/bin/env bash
d="$FL_DEPLOY_DIR"
if [[ ! -f "$d/journal" ]]; then printf '%s\n' 'bash: systemd-analyze: command not found' >&2; exit 127; fi
cat "$d/journal"
"""
# The public address, answering the start page and the season's as the site draws them.
CURL: Final = r"""#!/usr/bin/env bash
if [[ "${!#}" == */saisons ]]; then cat "$FL_DEPLOY_DIR/saison-page"; else printf '%s\n' '<h1 class="x">Titel</h1>'; fi
"""
# The frontend's line for an index the store refused, as the frontend logs it.
UNBUILT: Final = (
    '{"timestamp":"2026-11-28T10:00:01.000Z","level":"ERROR","service":"fl_frontend","trace_id":"SYSTEM",'
    '"message":"auth.index_unbuilt","index":"user_email_uidx","name":"MongoServerError","code":11000,"codeName":"DuplicateKey"}\n'
)


def containers(**states: str | None) -> str:
    """The project's containers as `service state health` lines: `HEALTHY` with `states` over it, None removing one."""
    merged = HEALTHY | states
    return "".join(f"{service} {merged[service]}\n" for service in SERVICES if merged.get(service) is not None)


def deploy(
    scratch: Path,
    *,
    new: str = containers(),
    new_up: int = 0,
    one_offs: str = "",
    unread: str = "",
    nginx_t: int = 0,
    recreate: int = 0,
    recreated: str | None = None,
    pin: str | None = PREVIOUS,
    pull: int = 0,
    deployed: str | None = NEW,
    compose_version: int = 0,
    journal: str | None = JOURNAL,
    frontend_log: str = "",
    env_lines: str = "",
    saison_page: str = '<div aria-label="Saison 2030"></div>',
) -> tuple[int, str, str, list[str], str | None]:
    """One run deploying `NEW` over a stack whose `.env` pins `pin`, answering its code, its streams, the engine's calls and the `.env` left."""
    assert BASH is not None, "no bash on PATH -- every script in scripts/ needs one"
    root = scratch / "checkout"
    for script in ("scripts/ops/deploy.sh", "scripts/lib/_lib.sh"):
        (root / script).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(REPO_ROOT / script, root / script)
    (root / "secrets").mkdir(exist_ok=True)
    if pin is not None:
        (root / ".env").write_bytes(f"TAG={pin}\n{env_lines}".encode())
    engine = scratch / "engine"
    stubs = engine / "stubs"
    stubs.mkdir(parents=True)
    for name, text in (("docker", DOCKER), ("uname", UNAME), ("curl", CURL), ("systemd-analyze", SYSTEMD_ANALYZE)):
        os.chmod(write_shell(stubs / name, text), 0o700)
    if journal is not None:
        (engine / "journal").write_bytes(journal.encode())
    (engine / "frontend-log").write_bytes(frontend_log.encode())
    (engine / "saison-page").write_bytes(saison_page.encode())
    (engine / "containers").write_bytes(new.encode())
    (engine / "up").write_bytes(str(new_up).encode())
    (engine / "nginx-t").write_bytes(str(nginx_t).encode())
    (engine / "recreate").write_bytes(str(recreate).encode())
    if recreated is not None:
        (engine / "recreated").write_bytes(recreated.encode())
    (engine / "pull").write_bytes(str(pull).encode())
    (engine / "compose-version").write_bytes(str(compose_version).encode())
    if one_offs:
        (engine / "one-offs").write_bytes(one_offs.encode())
    (engine / "unread").write_bytes(unread.encode())
    environment = base_env() | {"PATH": str(stubs) + os.pathsep + os.environ["PATH"], "FL_DEPLOY_DIR": engine.as_posix()}
    environment.pop("TAG", None)
    done = run_shell(BASH, root / "scripts/ops/deploy.sh", *([deployed] if deployed else []), env=environment, cwd=root)
    calls = (engine / "calls").read_bytes().decode().splitlines() if (engine / "calls").exists() else []
    env = root / ".env"
    return done.returncode, done.stdout, done.stderr, calls, env.read_bytes().decode() if env.exists() else None


def last_line(stream: str) -> str:
    return [line for line in stream.splitlines() if line.strip()][-1]


def recreated_nginx(calls: list[str]) -> bool:
    """Whether nginx was recreated on this checkout's `nginx/`, since Compose recreates only a service whose definition or image moved."""
    return any(call.startswith("compose up ") and "--force-recreate" in call and f" nginx TAG={NEW}" in call for call in calls)


@pytest.mark.parametrize(
    ("named", "new"),
    [
        pytest.param("frontend", containers(frontend="running starting"), id="starting"),
        pytest.param("backend", containers(backend=None), id="no-container-at-all"),
        pytest.param("backend", containers() + "backend running unhealthy\n", id="one-of-two-containers-unhealthy"),
    ],
)
def test_a_service_the_last_read_names_fails_the_deploy_although_up_answered_0(named: str, new: str, tmp_path: Path):
    """`up --wait` judges each service once, and Compose 2.40.3 answered 0 at its timeout with one still starting."""
    code, out, err, calls, pinned = deploy(tmp_path, new=new)

    assert code == 1, out + err
    assert pinned == f"TAG={PREVIOUS}\n"
    assert named in last_line(err) and GO_BACK in last_line(err), err
    assert f"compose logs --tail=60 {named} TAG={NEW}" in calls, calls
    assert SAID_HEALTHY not in out + err
    assert not recreated_nginx(calls), calls


@pytest.mark.parametrize(
    ("new_up", "new", "said", "logged"),
    [
        pytest.param(1, containers(nginx="exited"), f"{NEW} did not come up.", "nginx", id="the-start-fails"),
        pytest.param(
            0,
            containers(nginx=None),
            f"{NEW} came up, but the last read finds nginx not running",
            "nginx",
            id="the-read-after-it-names-nginx",
        ),
        # Read as a list, since the repository's IFS joins a list's words with a newline.
        pytest.param(
            0,
            containers(nginx=None, cloudflared=None),
            f"{NEW} came up, but the last read finds nginx, cloudflared not running",
            "nginx cloudflared",
            id="beside-the-connector",
        ),
        pytest.param(1, containers(cloudflared="running unhealthy"), f"{NEW} did not come up.", "cloudflared", id="the-connector-alone"),
    ],
)
def test_an_nginx_or_connector_the_start_leaves_failing_names_the_commit_to_pull(new_up: int, new: str, said: str, logged: str, tmp_path: Path):
    """nginx loads the checkout's configuration and the connector runs the image its compose file pins, either met again by the build before."""
    code, out, err, calls, pinned = deploy(tmp_path, new_up=new_up, new=new)

    assert code == 1, out + err
    assert f"compose logs --tail=60 {logged} TAG={NEW}" in calls, calls
    assert not recreated_nginx(calls), calls
    assert pinned == f"TAG={PREVIOUS}\n"
    assert said in last_line(err) and PULL_A_COMMIT in last_line(err), err
    assert (TOKEN_FILE_FIRST in last_line(err)) == ("nginx" not in logged), err
    assert GO_BACK not in err, err


def test_a_stopped_one_off_container_names_nothing(tmp_path: Path):
    """`ps --all` lists the container a `docker compose run` left under its service's name, which the read must not."""
    code, out, err, calls, pinned = deploy(tmp_path, one_offs="backend exited \n")

    assert code == 0, out + err
    assert f"{NEW} is live." in last_line(out), out
    assert SAID_HEALTHY in out
    assert pinned == f"TAG={NEW}\n"
    assert recreated_nginx(calls), calls


@pytest.mark.parametrize("read", ["ps-fails", "config-fails"])
def test_a_read_compose_cannot_answer_judges_nothing_live(read: str, tmp_path: Path):
    """A read that fails names no service failing, so it is no answer."""
    code, out, err, calls, pinned = deploy(tmp_path, unread=read)

    assert code == 1, out + err
    assert pinned == f"TAG={PREVIOUS}\n"
    assert "compose could not read each service's state" in last_line(err) and GO_BACK in last_line(err), err
    assert SAID_HEALTHY not in out + err
    assert not recreated_nginx(calls), calls


def test_a_start_that_fails_names_the_failing_service_from_a_read_of_its_own(tmp_path: Path):
    """No read ran before the failed `up`, so its account reads each service itself."""
    code, out, err, calls, pinned = deploy(tmp_path, new_up=1, new=containers(frontend="running unhealthy"))

    assert code == 1, out + err
    assert f"compose logs --tail=60 frontend TAG={NEW}" in calls, calls
    assert pinned == f"TAG={PREVIOUS}\n"
    assert f"{NEW} did not come up." in last_line(err) and GO_BACK in last_line(err), err


def test_a_configuration_nginx_t_refuses_fails_with_nginx_not_recreated(tmp_path: Path):
    """A recreation on a refused configuration would leave the site down, where the nginx serving keeps the one it had."""
    code, out, err, calls, pinned = deploy(tmp_path, nginx_t=1)

    assert code == 1, out + err
    assert not recreated_nginx(calls), calls
    assert pinned == f"TAG={PREVIOUS}\n"
    assert "still holds the configuration nginx refused" in err, err
    assert "still runs the one it had." in last_line(err) and PULL_A_COMMIT in last_line(err), err
    assert GO_BACK not in err, err


@pytest.mark.parametrize(
    ("recreate", "recreated", "said"),
    [
        pytest.param(1, None, "nginx did not come up on this checkout's configuration.", id="the-wait-fails"),
        # The wait judges each service once, so it can answer 0 with nginx still starting.
        pytest.param(
            0,
            containers(nginx="running starting"),
            "nginx came up on this checkout's configuration, but the last read finds nginx not running",
            id="the-read-after-it-names-nginx",
        ),
    ],
)
def test_an_nginx_that_does_not_come_up_after_its_recreation_fails_the_deploy(recreate: int, recreated: str | None, said: str, tmp_path: Path):
    code, out, err, calls, pinned = deploy(tmp_path, recreate=recreate, recreated=recreated)

    assert code == 1, out + err
    assert recreated_nginx(calls), calls
    assert pinned == f"TAG={PREVIOUS}\n"
    assert said in last_line(err) and PULL_A_COMMIT in last_line(err), err
    assert GO_BACK not in err, err


def test_another_service_failing_after_nginx_came_up_names_the_build_before(tmp_path: Path):
    """nginx has taken the checkout's configuration, so the build before runs under it."""
    code, out, err, calls, pinned = deploy(tmp_path, recreated=containers(backend="running unhealthy"))

    assert code == 1, out + err
    assert recreated_nginx(calls), calls
    assert pinned == f"TAG={PREVIOUS}\n"
    assert "the last read finds backend not running" in last_line(err) and GO_BACK in last_line(err), err
    assert PULL_A_COMMIT not in err, err


def test_an_nginx_failing_beside_the_frontend_at_the_start_names_the_build_before(tmp_path: Path):
    """nginx starts only once both are healthy, so at the start its failure beside either one says nothing of its configuration."""
    code, out, err, _, pinned = deploy(tmp_path, new_up=1, new=containers(frontend="running unhealthy", nginx=None))

    assert code == 1, out + err
    assert pinned == f"TAG={PREVIOUS}\n"
    assert GO_BACK in last_line(err), err
    assert PULL_A_COMMIT not in err, err


@pytest.mark.parametrize(
    "pin",
    [
        pytest.param(NEW, id="the-failed-tag-pinned"),
        pytest.param(None, id="no-env"),
    ],
)
def test_a_failed_run_with_no_other_build_pinned_names_none_to_go_back_to(pin: str | None, tmp_path: Path):
    """A rerun of the build pinned live and a first run with no `.env` each have no other build to go back to."""
    code, out, err, calls, pinned = deploy(tmp_path, pin=pin, new=containers(backend="running unhealthy"))

    assert code == 1, out + err
    assert "no other build is pinned to go back to" in last_line(err), err
    starts = [call for call in calls if call.startswith("compose up ")]
    assert len(starts) == 1 and starts[0].endswith(f"TAG={NEW}"), calls
    assert pinned == (None if pin is None else f"TAG={pin}\n")


def test_a_pull_that_failed_is_a_crash_with_the_stack_unchanged(tmp_path: Path):
    """Compose answers any error of a pull with its 1, a wrong flag of ours among them, so nothing was judged."""
    code, out, err, calls, pinned = deploy(tmp_path, pull=1)

    assert code == 3, out + err
    assert "The stack has not changed." in err, err
    assert not any(call.startswith("compose up ") for call in calls), calls
    assert pinned == f"TAG={PREVIOUS}\n", pinned


@pytest.mark.parametrize("delimiter", ["=", " = ", ": "], ids=["bare", "spaced", "colon"])
def test_the_pin_keeps_the_league_s_account_its_stubpunch_and_the_restore_hold_and_no_other(delimiter: str, tmp_path: Path):
    """Dropped, an account leaves the transfer out of every mail, StubPunch's address ends the sale, and a hold lets the passes run."""
    account = f"KOSTENBEITRAG_IBAN{delimiter}XX00 MADE UP FOR THIS TEST\n"
    account += f"STUBPUNCH_URL{delimiter}https://tickets.example.org\n"
    code, out, err, _, pinned = deploy(tmp_path, env_lines=f"{account}STRAY=1\nRESTORE_HOLD=on\n")

    assert code == 0, out + err
    assert pinned == f"TAG={NEW}\n{account}RESTORE_HOLD=on\n", pinned


@pytest.mark.parametrize("held", [None, "a made-up key"], ids=["missing", "written"])
def test_the_ticket_shop_s_key_is_made_empty_where_it_is_missing_and_kept_where_it_stands(held: str | None, tmp_path: Path):
    """Compose starts no frontend without the file, so a server that sells nothing would go down with the first deploy naming it."""
    key = tmp_path / "checkout/secrets/stubpunch_key"
    if held is not None:
        key.parent.mkdir(parents=True)
        key.write_bytes(held.encode())
    code, out, err, _, _ = deploy(tmp_path)

    assert code == 0, out + err
    assert key.read_bytes().decode() == (held or "")


def test_a_missing_compose_plugin_is_a_refusal_with_the_stack_unchanged(tmp_path: Path):
    """Docker answers 1 for a plugin it does not hold, which the wait's row would read as a build that never came up."""
    code, out, err, calls, pinned = deploy(tmp_path, compose_version=1)

    assert code == 2, out + err
    assert "Docker Compose did not answer" in err, err
    assert [call for call in calls if not call.startswith(("version ", "compose version "))] == [], calls
    assert pinned == f"TAG={PREVIOUS}\n", pinned


@pytest.mark.parametrize(
    ("journal", "said"),
    [
        # Ubuntu's own drop-in, which the league's second one overrides by its place in /etc.
        pytest.param(
            JOURNAL_MAIN + JOURNAL_LEAGUE + "# /usr/lib/systemd/journald.conf.d/syslog.conf\n[Journal]\nForwardToSyslog=yes\n",
            "ForwardToSyslog is yes, where docs/ops/runbooks.md section 7 sets no.",
            id="a-rebuilt-server-forwarding-to-syslog",
        ),
        # The first assignment of the key holds 204h, which a later file overrides.
        pytest.param(
            JOURNAL + "\n# /etc/systemd/journald.conf.d/zz-local.conf\n[Journal]\nMaxRetentionSec=1month\n",
            "MaxRetentionSec is 1month, where docs/ops/runbooks.md section 7 sets 204h.",
            id="a-later-drop-in-overriding-the-age",
        ),
        # Retention removes whole archived files, so a file kept open for journald's default month outlives the age.
        pytest.param(
            JOURNAL.replace("MaxFileSec=12h\n", ""),
            "MaxFileSec is not set, where docs/ops/runbooks.md section 7 sets 12h.",
            id="a-league-drop-in-without-the-file-age",
        ),
    ],
)
def test_journald_set_otherwise_than_the_runbook_is_a_refusal_with_the_stack_unchanged(journal: str, said: str, tmp_path: Path):
    """The privacy notice's nine days of server logs rest on these settings, which nothing else on the host reads back."""
    code, out, err, calls, pinned = deploy(tmp_path, journal=journal)

    assert code == 2, out + err
    assert said in err and "Install that section's drop-ins" in err, err
    assert [call for call in calls if not call.startswith(("version ", "compose version "))] == [], calls
    assert pinned == f"TAG={PREVIOUS}\n", pinned


def test_a_journal_configuration_that_cannot_be_read_is_said_and_the_deploy_goes_on(tmp_path: Path):
    """A check that cannot read must not stop every deploy, a security release's among them."""
    code, out, err, _, pinned = deploy(tmp_path, journal=None)

    assert code == 0, out + err
    assert "systemd-analyze could not read journald's configuration" in err, err
    assert f"{NEW} is live." in last_line(out), out
    assert pinned == f"TAG={NEW}\n", pinned


def test_an_index_the_new_frontend_could_not_build_is_warned_and_the_build_goes_live(tmp_path: Path):
    """The frontend serves over a refused index, so its log line is the only sign of it."""
    code, out, err, _, pinned = deploy(tmp_path, frontend_log='{"message":"auth.indexes_built"}\n' + UNBUILT)

    assert code == 0, out + err
    assert "docs/ops/runbooks.md section 14" in err and UNBUILT.strip() in err, err
    assert "auth.indexes_built" not in err, err
    assert f"{NEW} is live." in last_line(out), out
    assert pinned == f"TAG={NEW}\n", pinned


def test_a_page_that_does_not_open_whole_is_warned_and_the_build_stays_live(tmp_path: Path):
    """A page whose league read failed can still answer 200, and every container is healthy all the while."""
    code, out, err, _, pinned = deploy(tmp_path, saison_page='<nav aria-label="Saison"></nav>')

    assert code == 0, out + err
    assert "frankfurtleague.de/saisons (answered, without its content)" in err and "frankfurtleague.de/ (" not in err, out + err
    assert pinned == f"TAG={NEW}\n", pinned


def test_a_head_git_cannot_name_is_a_crash_before_compose_is_asked(tmp_path: Path):
    code, out, err, calls, pinned = deploy(tmp_path, deployed=None)

    assert code == 3, out + err
    assert "git could not name the checkout's HEAD" in err, err
    assert not any(call.startswith("compose ") for call in calls), calls
    assert pinned == f"TAG={PREVIOUS}\n", pinned
