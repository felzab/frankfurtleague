"""The deploy's verdict, driven through `scripts/ops/deploy.sh` itself behind a stand-in engine

No case can run the script against a real engine or host, which are the server's alone. Each copies
it with `_lib.sh` and `docs/ops/spec.md` into a fixture tree of its own, where it `cd`s and writes
`.env`, and puts a stand-in `docker`, `uname`, `systemd-analyze` and `stat` first on PATH, and for
one case each an `mv` the filesystem refuses and an `ls` refused the secret folder. The stand-in
answers `docker compose ps` as Docker documents it
(https://docs.docker.com/reference/cli/docker/compose/ps/): only running containers by default, and
with `--all` the stopped ones too, a one-off container `docker compose run` left among them. Its
nginx answers each case's `nginx -t`, and its restart, an `up` naming nginx alone, answers the
case's code and leaves the containers the case gives for after it.
"""

from __future__ import annotations

import os
import shutil
from typing import Final

import pytest
from conftest import BASH, REPO_ROOT, base_env, new_root, run_shell, write_shell

PREVIOUS: Final = "sha-aaaaaaa"
NEW: Final = "sha-bbbbbbb"
SERVICES: Final = ("frontend", "backend", "nginx", "cloudflared")
HEALTHY: Final = {service: "running healthy" for service in SERVICES}
SAID_HEALTHY: Final = "every service is running and healthy"

# Every engine call the script makes, logged one per line with the tag it ran under. `ps` reads the
# containers of the tag the script exported, `service state health` a line, and prints the stopped
# ones and the one-offs only under `--all`. `unread.<tag>` names the read that fails under a tag. A
# `config` that fails answers 1, as Compose 5.7.0 does for a service naming a secret nobody declared:
# its source hands such an error to the CLI's plugin runner, which answers 1. nginx's restart, the
# `up` that names it, answers `restart` and puts `restarted.<tag>` in place of the tag's containers.
DOCKER: Final = r"""#!/usr/bin/env bash
d="$FL_DEPLOY_DIR"
printf '%s TAG=%s\n' "$*" "${TAG-}" >> "$d/calls"
[[ "$1" == compose ]] || exit 0
shift
unread="$(cat "$d/unread.${TAG-}" 2>/dev/null)"
case "$1" in
  version) exit "$(cat "$d/compose-version")" ;;
  up)
    if [[ "${!#}" == nginx ]]; then
      if [[ -f "$d/restarted.$TAG" ]]; then cp "$d/restarted.$TAG" "$d/containers.$TAG"; fi
      exit "$(cat "$d/restart")"
    fi
    exit "$(cat "$d/up.$TAG" 2>/dev/null || printf 0)" ;;
  pull) exit "$(cat "$d/pull" 2>/dev/null || printf 0)" ;;
  config)
    if [[ "$unread" == config-fails ]]; then printf '%s\n' 'service "backend" refers to undefined secret' >&2; exit 1; fi
    if [[ "$unread" != config-empty ]]; then printf '%s\n' frontend backend nginx cloudflared; fi ;;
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
    done < "$d/containers.$TAG"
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
# Each secret file as `owner:group mode`, set as `docs/ops/spec.md` section 1.2's table names it,
# which the deploy reads from the spec copied into each case's tree. GNU `stat -c '%u:%g %a'` prints
# that shape, which the stand-in answers per file, a file it holds no answer for missing, as GNU
# `stat` words it. Each file it answers is also an empty file under the tree's `secrets/`, which the
# deploy lists for a file no row names.
SECRET_FILES: Final = {
    "tunnel_token": "65532:65532 400",
    **dict.fromkeys(
        (
            "frontend_mongodb_uri",
            "auth_secret",
            "auth_resend_key",
            "resend_webhook_secret",
            "turnstile_secret_key",
            "betterstack_heartbeat_url",
        ),
        "1001:1001 400",
    ),
    "backend_mongodb_uri": "1002:1002 400",
    **dict.fromkeys(("internal_api_key_base", "internal_api_key_system", "internal_api_key_admin"), "0:1003 440"),
}
STAT: Final = r"""#!/usr/bin/env bash
path="${!#}"
answer="$FL_DEPLOY_DIR/stat/${path##*/}"
if [[ ! -f "$answer" ]]; then printf 'stat: cannot statx %s: No such file or directory\n' "$path" >&2; exit 1; fi
cat "$answer"
"""
# The frontend's line for an index the store refused, as `fl_frontend/src/core/authIndexes.ts :: logUnbuilt` logs it.
UNBUILT: Final = (
    '{"timestamp":"2026-11-28T10:00:01.000Z","level":"ERROR","service":"fl_frontend","trace_id":"SYSTEM",'
    '"message":"auth.index_unbuilt","index":"user_email_uidx","name":"MongoServerError","code":11000,"codeName":"DuplicateKey"}\n'
)
FAILING_MV: Final = "#!/usr/bin/env bash\nprintf '%s\\n' 'mv: cannot move: Read-only file system' >&2\nexit 1\n"
# GNU ls on a folder this user can search but not read: its own words, and its 2 for a "serious trouble".
UNLISTABLE_LS: Final = "#!/usr/bin/env bash\nprintf '%s\\n' \"ls: cannot open directory 'secrets': Permission denied\" >&2\nexit 2\n"


def containers(**states: str | None) -> str:
    """The project's containers as `service state health` lines: `HEALTHY` with `states` over it, None removing one."""
    merged = HEALTHY | states
    return "".join(f"{service} {merged[service]}\n" for service in SERVICES if merged.get(service) is not None)


def deploy(
    *args: str,
    new: str = containers(),
    previous: str = containers(),
    new_up: int = 0,
    previous_up: int = 0,
    one_offs: str = "",
    unread: dict[str, str] | None = None,
    nginx_t: int = 0,
    restart: int = 0,
    restarted: str | None = None,
    pin: str | None = PREVIOUS,
    pull: int = 0,
    deployed: str | None = NEW,
    compose_version: int = 0,
    unwritable_pin: bool = False,
    unrenamed_pin: bool = False,
    journal: str | None = JOURNAL,
    secrets: dict[str, str | None] | None = None,
    unlistable_secrets: bool = False,
    spec: str | None = None,
    frontend_log: str = "",
    env_lines: str = "",
) -> tuple[int, str, str, list[str], str | None]:
    """One run deploying `NEW` over a stack whose `.env` pins `pin`, then holds `env_lines`, or with no `.env` for None.

    `restarted` is `NEW`'s containers once nginx's restart has answered `restart`, where they move,
    and `journal` journald's merged configuration, None for a host with no `systemd-analyze`.
    `secrets` sets files over `SECRET_FILES`, None removing one, and `unlistable_secrets` refuses the folder's listing;
    `spec` replaces the tree's spec.
    Its exit code, stdout, stderr, the engine calls and the `.env` it left, None where there is none.
    """
    assert BASH is not None, "no bash on PATH -- every script in scripts/ needs one"
    root = new_root("fl-deploy-")
    for script in ("scripts/ops/deploy.sh", "scripts/lib/_lib.sh", "docs/ops/spec.md"):
        (root / script).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(REPO_ROOT / script, root / script)
    if spec is not None:
        (root / "docs/ops/spec.md").write_bytes(spec.encode())
    if pin is not None:
        (root / ".env").write_bytes(f"TAG={pin}\n{env_lines}".encode())
    engine = new_root("fl-deploy-engine-")
    stubs = engine / "stubs"
    stubs.mkdir()
    for name, text in (("docker", DOCKER), ("uname", UNAME), ("systemd-analyze", SYSTEMD_ANALYZE), ("stat", STAT)):
        os.chmod(write_shell(stubs / name, text), 0o755)
    if journal is not None:
        (engine / "journal").write_bytes(journal.encode())
    (engine / "stat").mkdir()
    (root / "secrets").mkdir()
    for file, answer in (SECRET_FILES | (secrets or {})).items():
        if answer is not None:
            (engine / "stat" / file).write_bytes(f"{answer}\n".encode())
            (root / "secrets" / file).write_bytes(b"")
    (engine / "frontend-log").write_bytes(frontend_log.encode())
    # A rename the filesystem refuses, the pin's second file already written.
    if unrenamed_pin:
        os.chmod(write_shell(stubs / "mv", FAILING_MV), 0o755)
    if unlistable_secrets:
        os.chmod(write_shell(stubs / "ls", UNLISTABLE_LS), 0o755)
    (engine / f"containers.{NEW}").write_bytes(new.encode())
    (engine / f"containers.{PREVIOUS}").write_bytes(previous.encode())
    (engine / f"up.{NEW}").write_bytes(str(new_up).encode())
    (engine / f"up.{PREVIOUS}").write_bytes(str(previous_up).encode())
    (engine / "nginx-t").write_bytes(str(nginx_t).encode())
    (engine / "restart").write_bytes(str(restart).encode())
    if restarted is not None:
        (engine / f"restarted.{NEW}").write_bytes(restarted.encode())
    (engine / "pull").write_bytes(str(pull).encode())
    (engine / "compose-version").write_bytes(str(compose_version).encode())
    # A directory where the pin's second file goes, which no write can replace.
    if unwritable_pin:
        (root / ".env.next").mkdir()
    if one_offs:
        (engine / "one-offs").write_bytes(one_offs.encode())
    for tag, read in (unread or {}).items():
        (engine / f"unread.{tag}").write_bytes(read.encode())
    environment = base_env() | {"PATH": str(stubs) + os.pathsep + os.environ["PATH"], "FL_DEPLOY_DIR": engine.as_posix()}
    environment.pop("TAG", None)
    done = run_shell(BASH, root / "scripts/ops/deploy.sh", *([deployed] if deployed else []), *args, env=environment, cwd=root)
    calls = (engine / "calls").read_bytes().decode().splitlines() if (engine / "calls").exists() else []
    env = root / ".env"
    return done.returncode, done.stdout, done.stderr, calls, env.read_bytes().decode() if env.exists() else None


def last_line(stream: str) -> str:
    return [line for line in stream.splitlines() if line.strip()][-1]


def went_back(calls: list[str]) -> bool:
    return any(call.startswith("compose up ") and call.endswith(f"TAG={PREVIOUS}") for call in calls)


def restarted_nginx(calls: list[str]) -> bool:
    """Whether nginx was restarted on this checkout's `nginx/`, which going back leaves as pulled and loaded.

    Recreated, since Compose recreates only a service whose definition or image moved, and a mounted directory's
    content is neither: without `--force-recreate` nginx would keep the configuration it had.
    """
    return any(call.startswith("compose up ") and "--force-recreate" in call and f" nginx TAG={NEW}" in call for call in calls)


@pytest.mark.parametrize(
    ("named", "new"),
    [
        pytest.param("frontend", containers(frontend="running starting"), id="starting"),
        pytest.param("nginx", containers(nginx=None), id="no-container-at-all"),
        pytest.param("backend", containers() + "backend running unhealthy\n", id="one-of-two-containers-unhealthy"),
    ],
)
def test_a_service_the_last_read_names_goes_back_although_up_answered_0(named: str, new: str):
    """`up --wait` judges each service once, and on some Compose releases answers 0 at its timeout with one still starting."""
    code, out, err, calls, pinned = deploy(new=new)

    assert code == 1, out + err
    assert went_back(calls), calls
    assert pinned == f"TAG={PREVIOUS}\n"
    assert f"so the stack went back to {PREVIOUS}, which is live." in last_line(err) and named in last_line(err), err
    assert f"compose logs --tail=60 {named} TAG={NEW}" in calls, calls
    assert SAID_HEALTHY not in out + err
    assert not restarted_nginx(calls), calls


def test_a_stopped_one_off_container_names_nothing():
    """`ps --all` lists the container a `docker compose run` left under its service's name; the read must not."""
    code, out, err, calls, pinned = deploy(one_offs="backend exited \n")

    assert code == 0, out + err
    assert f"{NEW} is live." in last_line(out), out
    assert SAID_HEALTHY in out
    assert pinned == f"TAG={NEW}\n"
    assert not went_back(calls)
    assert restarted_nginx(calls), calls


@pytest.mark.parametrize("read", ["ps-fails", "config-fails", "config-empty"])
def test_a_read_compose_cannot_answer_judges_nothing_live(read: str):
    """A list naming no defined service names none failing, so it is no answer either."""
    code, out, err, calls, pinned = deploy(unread={NEW: read})

    assert code == 1, out + err
    assert went_back(calls), calls
    assert pinned == f"TAG={PREVIOUS}\n"
    assert "compose could not read each service's state" in last_line(err), err
    assert f"so the stack went back to {PREVIOUS}, which is live." in last_line(err), err
    assert SAID_HEALTHY not in out + err
    assert not restarted_nginx(calls), calls


def test_a_rollback_whose_build_does_not_come_up_is_never_called_live():
    code, out, err, calls, pinned = deploy(new_up=1, previous_up=1)

    assert code == 1, out + err
    assert went_back(calls), calls
    assert pinned == f"TAG={PREVIOUS}\n"
    assert f"{PREVIOUS} did not come up either" in last_line(err), err
    assert "which is live" not in out + err


def test_a_rollback_whose_build_reads_unhealthy_is_never_called_live():
    """The failed `up` comes first: its account names the service from a read of its own, since no read ran before it."""
    code, out, err, calls, pinned = deploy(
        new_up=1, new=containers(frontend="running unhealthy"), previous=containers(backend="running unhealthy")
    )

    assert code == 1, out + err
    assert f"compose logs --tail=60 frontend TAG={NEW}" in calls, calls
    assert went_back(calls), calls
    assert pinned == f"TAG={PREVIOUS}\n"
    assert f"{PREVIOUS} did not come up either" in last_line(err), err
    assert "which is live" not in out + err


def test_a_rollback_whose_read_compose_cannot_answer_says_only_that():
    """The run knows the previous build's `up` answered 0 and nothing of its services, so it says neither live nor down."""
    code, out, err, calls, pinned = deploy(new_up=1, unread={PREVIOUS: "ps-fails"})

    assert code == 1, out + err
    assert went_back(calls), calls
    assert pinned == f"TAG={PREVIOUS}\n"
    said = last_line(err)
    assert f"the stack went back to {PREVIOUS}, but compose could not read each service's state after it" in said, err
    assert "did not come up either" not in said and "which is live" not in said, err


def test_a_configuration_nginx_t_refuses_goes_back_with_nginx_unrestarted():
    """A restart on a refused configuration would leave the site down, where the nginx serving keeps the one it had."""
    code, out, err, calls, pinned = deploy(nginx_t=1)

    assert code == 1, out + err
    assert went_back(calls), calls
    assert not restarted_nginx(calls), calls
    assert pinned == f"TAG={PREVIOUS}\n"
    assert "still holds the configuration nginx refused" in err, err
    assert f"still runs the one it had, so the stack went back to {PREVIOUS}, which is live." in last_line(err), err


@pytest.mark.parametrize(
    ("restart", "restarted", "said"),
    [
        pytest.param(1, None, "nginx did not come up on this checkout's configuration, so", id="the-wait-fails"),
        # The wait judges each service once, so it can answer 0 with nginx still starting.
        pytest.param(
            0,
            containers(nginx="running starting"),
            "nginx came up on this checkout's configuration, but the last read finds nginx not running",
            id="the-read-after-it-names-nginx",
        ),
    ],
)
def test_an_nginx_that_does_not_come_up_after_its_restart_goes_back(restart: int, restarted: str | None, said: str):
    code, out, err, calls, pinned = deploy(restart=restart, restarted=restarted)

    assert code == 1, out + err
    assert restarted_nginx(calls), calls
    assert went_back(calls), calls
    assert pinned == f"TAG={PREVIOUS}\n"
    assert said in last_line(err) and f"went back to {PREVIOUS}, which is live." in last_line(err), err


def test_no_rollback_stops_on_a_service_the_last_read_names():
    code, out, err, calls, pinned = deploy("--no-rollback", new=containers(backend="running unhealthy"))

    assert code == 1, out + err
    assert not went_back(calls), calls
    assert not restarted_nginx(calls), calls
    assert pinned == f"TAG={NEW}\n"
    assert "--no-rollback leaves the stack as it stands" in err and "backend" in err, err


@pytest.mark.parametrize(
    "pin",
    [
        pytest.param(NEW, id="the-failed-tag-pinned"),
        pytest.param(None, id="no-env"),
    ],
)
def test_a_failed_run_with_no_other_build_pinned_goes_back_to_none(pin: str | None):
    """The runbook's rerun of a failed tag finds it pinned after `--no-rollback`, and a first run no `.env`.

    Neither is a build to go back to.
    """
    code, out, err, calls, pinned = deploy(pin=pin, new=containers(backend="running unhealthy"))

    assert code == 1, out + err
    assert "no other build is pinned to go back to" in last_line(err), err
    starts = [call for call in calls if call.startswith("compose up ")]
    assert len(starts) == 1 and starts[0].endswith(f"TAG={NEW}"), calls
    assert pinned == (None if pin is None else f"TAG={pin}\n")


def test_a_pull_that_failed_is_a_crash_with_the_stack_unchanged():
    """Compose answers any error of a pull with its 1, a wrong flag of ours among them, so nothing was judged."""
    code, out, err, calls, pinned = deploy(pull=1)

    assert code == 3, out + err
    assert "The stack has not changed." in err, err
    assert not any(call.startswith("compose up ") for call in calls), calls
    assert pinned == f"TAG={PREVIOUS}\n", pinned


def test_a_wait_killed_before_the_pin_goes_back():
    """Past the start the stack is half moved, so no failure there ends the run where it stands."""
    code, out, err, calls, pinned = deploy(new_up=137)

    assert code == 1, out + err
    assert went_back(calls), calls
    assert pinned == f"TAG={PREVIOUS}\n", pinned
    said = last_line(err)
    assert f"{NEW} did not come up" in said and f"so the stack went back to {PREVIOUS}, which is live." in said, err


def test_a_pin_rename_that_fails_after_the_restart_leaves_the_new_build_live():
    """Going back would put the build before under the configuration nginx has just loaded."""
    code, out, err, calls, pinned = deploy(unrenamed_pin=True)

    assert code == 1, out + err
    assert restarted_nginx(calls), calls
    assert not went_back(calls), calls
    assert pinned == f"TAG={PREVIOUS}\n", pinned
    assert "mv -f .env.next .env" in last_line(err), err
    assert f"{NEW} is live and healthy" in err, err


@pytest.mark.parametrize(
    ("env_lines", "kept"),
    [
        pytest.param("RESTORE_HOLD=on\n", "RESTORE_HOLD=on\n", id="a-restore-holding-the-passes"),
        pytest.param("STRAY=1\n", "", id="a-line-of-no-hold"),
    ],
)
def test_the_pin_keeps_the_restore_hold_the_running_env_holds_and_no_other(env_lines: str, kept: str):
    """A deploy during a restore that lifted the hold would let the hourly passes run on data the read-back has not passed."""
    code, out, err, calls, pinned = deploy(env_lines=env_lines)

    assert code == 0, out + err
    assert pinned == f"TAG={NEW}\n{kept}", pinned


@pytest.mark.parametrize("args", [pytest.param((), id="rollback"), pytest.param(("--no-rollback",), id="no-rollback")])
def test_a_pin_that_cannot_be_written_is_a_crash_before_the_build_starts(args: tuple[str, ...]):
    code, out, err, calls, pinned = deploy(*args, unwritable_pin=True)

    assert code == 3, out + err
    assert "the .env could not be written, so" in err, err
    assert not any(call.startswith("compose up ") for call in calls), calls
    assert pinned == f"TAG={PREVIOUS}\n", pinned


def test_a_missing_compose_plugin_is_a_refusal_with_the_stack_unchanged():
    """Docker answers 1 for a plugin it does not hold, which the wait's row would read as a build that never came up."""
    code, out, err, calls, pinned = deploy(compose_version=1)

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
def test_journald_set_otherwise_than_the_runbook_is_a_refusal_with_the_stack_unchanged(journal: str, said: str):
    """The privacy notice's nine days of server logs rest on these settings, which nothing else on the host reads back."""
    code, out, err, calls, pinned = deploy(journal=journal)

    assert code == 2, out + err
    assert said in err and "Install that section's drop-ins" in err, err
    assert [call for call in calls if not call.startswith(("version ", "compose version "))] == [], calls
    assert pinned == f"TAG={PREVIOUS}\n", pinned


def test_a_journal_configuration_that_cannot_be_read_is_said_and_the_deploy_goes_on():
    """A check that cannot read must not stop every deploy, a security release's among them."""
    code, out, err, calls, pinned = deploy(journal=None)

    assert code == 0, out + err
    assert "systemd-analyze could not read journald's configuration" in err, err
    assert f"{NEW} is live." in last_line(out), out
    assert pinned == f"TAG={NEW}\n", pinned


def test_an_index_the_new_frontend_could_not_build_is_warned_and_the_build_goes_live():
    """The frontend serves over a refused index, so its log line is the only sign of it."""
    code, out, err, calls, pinned = deploy(frontend_log='{"message":"auth.indexes_built"}\n' + UNBUILT)

    assert code == 0, out + err
    assert "docs/ops/runbooks.md section 14" in err and UNBUILT.strip() in err, err
    assert "auth.indexes_built" not in err, err
    assert f"{NEW} is live." in last_line(out), out
    assert pinned == f"TAG={NEW}\n", pinned


@pytest.mark.parametrize(
    ("secrets", "said"),
    [
        pytest.param(
            {"auth_secret": "1001:1001 444"},
            "secrets/auth_secret: 1001:1001 444, where the table names 1001:1001 400",
            id="readable-by-every-user",
        ),
        pytest.param(
            {"internal_api_key_admin": "0:0 440"},
            "secrets/internal_api_key_admin: 0:0 440, where the table names 0:1003 440",
            id="an-internal-key-in-the-wrong-group",
        ),
        # stat's own reason, which tells a file that is not there from a secrets/ this user cannot search.
        pytest.param(
            {"tunnel_token": None},
            "secrets/tunnel_token: No such file or directory, where the table names 65532:65532 400",
            id="missing",
        ),
        # A file under secrets/ that no row names, which a check of the rows alone never reaches.
        pytest.param({"stray_key": "1001:1001 444"}, "secrets/stray_key", id="named-by-no-row"),
        # An editor's copy of a secret, which a glob skips.
        pytest.param({".auth_secret.swp": "1001:1001 444"}, "secrets/.auth_secret.swp", id="a-dotfile-named-by-no-row"),
    ],
)
def test_a_secret_file_set_otherwise_than_the_spec_is_warned_and_the_build_goes_live(secrets: dict[str, str | None], said: str):
    """A file readable beyond its holders boots normally, and nothing else reports it."""
    code, out, err, calls, pinned = deploy(secrets=secrets)

    assert code == 0, out + err
    # The file named and no other.
    assert [line.strip() for line in err.splitlines() if line.strip().startswith("secrets/")] == [said], err
    assert "every secret file has" not in out, out
    assert f"{NEW} is live." in last_line(out), out
    assert pinned == f"TAG={NEW}\n", pinned


def test_a_secret_folder_this_user_cannot_list_is_warned_and_no_ok_line_is_printed():
    """A folder searchable but not readable answers every stat, so only its listing shows that no stray was looked for."""
    code, out, err, calls, pinned = deploy(unlistable_secrets=True)

    assert code == 0, out + err
    assert "secrets/ could not be listed: Permission denied." in err and "sudo chmod o+rx secrets" in err, err
    assert "every secret file has" not in out, out
    assert f"{NEW} is live." in last_line(out), out
    assert pinned == f"TAG={NEW}\n", pinned


def test_a_run_over_files_the_spec_names_and_a_frontend_that_built_every_index_warns_of_nothing():
    """The spec's own table is read, so a row the deploy cannot read, or reads wrong, warns on every deploy."""
    code, out, err, calls, pinned = deploy()

    assert code == 0, out + err
    assert "every secret file has the owner, group and mode docs/ops/spec.md section 1.2 names" in out, out
    assert "!!" not in err, err


def test_a_spec_whose_table_the_deploy_cannot_read_is_said():
    """A table reshaped past the deploy's reading would otherwise check no file at all."""
    code, out, err, calls, pinned = deploy(
        spec="# Ops — spec\n\n### 1.2 Mounts and secrets\n\nNo table.\n", secrets={"auth_secret": "1001:1001 444"}
    )

    assert code == 0, out + err
    assert "holds no row of section 1.2's table of secret files this deploy can read" in err, err
    assert pinned == f"TAG={NEW}\n", pinned


def test_a_head_git_cannot_name_is_a_crash_before_compose_is_asked():
    code, out, err, calls, pinned = deploy(deployed=None)

    assert code == 3, out + err
    assert "git could not name the checkout's HEAD" in err, err
    assert not any(call.startswith("compose ") for call in calls), calls
    assert pinned == f"TAG={PREVIOUS}\n", pinned
