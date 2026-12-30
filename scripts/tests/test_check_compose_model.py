"""One planted fault for each rule over the models Compose renders, run as the gate runs the checker."""

from __future__ import annotations

import json
import subprocess
import sys
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any, Final

import check_compose_model as checker
import pytest
from conftest import REPO_ROOT, run_bounded

Model = dict[str, Any]

CONNECTOR: Final = "172.30.0.250"
SHARED: Final = f"""resolver 127.0.0.11 valid=10s;
set_real_ip_from {CONNECTOR};
real_ip_header CF-Connecting-IP;
location / {{ proxy_pass http://$frontend_upstream; }}
"""
CHECKER_FILES: Final = ("scripts/checks/check_compose_model.py", "scripts/lib/checker_kernel.py", "scripts/lib/nginx_conf.py")


def stack(name: str) -> Model:
    """A stack every rule passes, as `docker compose config` renders the lists its file writes."""
    names = ("backend", "cloudflared", "frontend", "nginx") if name == "production" else ("backend", "frontend", "mongo", "nginx")
    services: dict[str, Model] = {
        service: {
            "cap_drop": ["ALL"],
            "cap_add": sorted(checker.CAPABILITIES_ADDED.get(service, ())),
            "security_opt": ["no-new-privileges:true"],
            "networks": dict.fromkeys(checker.SERVICE_NETWORKS[service]),
            "secrets": [{"source": secret} for secret, holders in checker.SECRET_HOLDERS[name].items() if service in holders],
        }
        for service in names
    }
    services["frontend"]["environment"] = {"APP_ENV": name}
    model: Model = {"services": services, "secrets": {secret: {} for secret in checker.SECRET_HOLDERS[name]}}
    if name == "production":
        services["cloudflared"]["networks"] = {checker.EDGE_NETWORK: {"ipv4_address": CONNECTOR}}
    else:
        model["configs"] = {"local_mongodb_uri": {"content": checker.LOCAL_DATABASE_URI}}
    return model


def judged(root: Path, *, shared: str = SHARED, faulty: Mapping[str, Model] | None = None) -> subprocess.CompletedProcess[str]:
    """The checker's run over the three models, in a checkout whose edges read `shared`."""
    for rel in CHECKER_FILES:
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_bytes((REPO_ROOT / rel).read_bytes())
    for directory in ("prod", "local", "shared"):
        (root / "nginx" / directory).mkdir(parents=True)
    (root / "nginx/shared/http.conf").write_bytes(shared.encode())
    models = {"production": stack("production"), "local": stack("local"), "e2e": stack("local")} | dict(faulty or {})
    for name, model in models.items():
        (root / f"{name}.json").write_bytes(json.dumps(model).encode())
    return run_bounded((sys.executable, str(root / CHECKER_FILES[0]), *(str(root / f"{name}.json") for name in models)))


def findings(done: subprocess.CompletedProcess[str]) -> list[str]:
    return [line.strip().removeprefix("✗").strip() for line in done.stdout.splitlines() if line.strip().startswith("✗")]


def test_stacks_that_keep_every_rule_pass(tmp_path: Path):
    """What keeps the faults below from passing on a run that fails anyway."""
    done = judged(tmp_path)

    assert done.returncode == 0, done.stdout + done.stderr


def port(host_ip: str | None = None) -> Model:
    return {"ports": [{"target": 80, "published": "3000"} | ({} if host_ip is None else {"host_ip": host_ip})]}


@pytest.mark.parametrize(
    ("name", "fault", "said"),
    [
        pytest.param("production", lambda m: m["services"]["nginx"].update(port("127.0.0.1")), "nginx publishes", id="a-port-in-production"),
        pytest.param("local", lambda m: m["services"]["nginx"].update(port()), "on every interface", id="a-local-port-off-loopback"),
        pytest.param("e2e", lambda m: m["services"]["nginx"].update(port("0.0.0.0")), "on 0.0.0.0", id="an-end-to-end-port-off-loopback"),  # noqa: S104 -- the fault
        pytest.param("production", lambda m: m["services"]["backend"].update(network_mode="host"), "host's own network", id="host-networking"),
        pytest.param(
            "production", lambda m: m["services"].update(mongo=stack("local")["services"]["mongo"]), "declares", id="a-database-in-production"
        ),
        pytest.param(
            "production",
            lambda m: m["services"]["frontend"].update(networks={checker.APP_NETWORK: None, checker.EDGE_NETWORK: None}),
            "frontend joins",
            id="the-application-beside-the-connector",
        ),
        pytest.param("production", lambda m: m["services"]["nginx"]["cap_add"].append("NET_RAW"), "nginx adds back", id="a-capability-kept"),
        pytest.param("production", lambda m: m["services"]["backend"].update(cap_drop=["NET_RAW"]), "not ALL", id="one-capability-dropped"),
        pytest.param("local", lambda m: m["services"]["mongo"].update(security_opt=[]), "no-new-privileges", id="privileges-regained"),
        pytest.param(
            "production", lambda m: m["services"]["nginx"]["secrets"].append({"source": "auth_secret"}), "'nginx'", id="a-second-holder"
        ),
        pytest.param("production", lambda m: m["services"]["backend"].update(secrets=[]), "holds the secret", id="a-reader-without-its-key"),
        pytest.param("production", lambda m: m["secrets"].update(copy={}), "the secret copy", id="a-secret-nobody-listed"),
        pytest.param(
            "local",
            lambda m: m["configs"]["local_mongodb_uri"].update(content="mongodb://user:pass@cluster0.example.net/"),
            "not the stack's own database",
            id="a-login-in-a-tracked-file",
        ),
        pytest.param("production", lambda m: m["services"]["frontend"].update(environment={}), "APP_ENV None", id="no-deployment-name"),
        pytest.param(
            "production",
            lambda m: m["services"]["cloudflared"].update(networks={checker.EDGE_NETWORK: None}),
            "0 static addresses",
            id="a-connector-without-an-address",
        ),
    ],
)
def test_each_fault_of_a_stack_fails_the_run(name: str, fault: Callable[[Model], object], said: str, tmp_path: Path):
    changed = stack("production" if name == "production" else "local")
    fault(changed)

    done = judged(tmp_path, faulty={name: changed})

    assert done.returncode == 1, done.stdout + done.stderr
    assert any(line.startswith(f"{name}: ") and said in line for line in findings(done)), done.stdout


@pytest.mark.parametrize(
    ("shared", "said"),
    [
        pytest.param(SHARED + "set_real_ip_from 173.245.48.0/20;\n", "set_real_ip_from", id="trust-widened"),
        pytest.param(SHARED + "server {\n real_ip_header X-Forwarded-For;\n}\n", "real_ip_header", id="a-server-reading-another-header"),
        pytest.param(SHARED + "location = /x { proxy_pass http://frontend:3000; }\n", "names no upstream variable", id="a-literal-host"),
        pytest.param(SHARED.replace("127.0.0.11", "127.0.0.11 1.1.1.1"), "declares resolver", id="a-second-resolver"),
    ],
)
def test_each_fault_of_the_shared_configuration_fails_both_edges(shared: str, said: str, tmp_path: Path):
    """nginx takes a level's own setting over the inherited one, so a directive counts wherever it stands."""
    done = judged(tmp_path, shared=shared)

    assert done.returncode == 1, done.stdout + done.stderr
    assert [line.split("'s edge")[0] for line in findings(done) if said in line] == ["production", "local"], done.stdout


def test_a_configuration_the_parser_cannot_read_is_a_refusal(tmp_path: Path):
    assert judged(tmp_path, shared=SHARED + "location / {\n").returncode == checker.EXIT_REFUSED
