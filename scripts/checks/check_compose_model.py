"""Each stack's rules, read off the model `docker compose config` renders, which is what the engine runs, rather than off the YAML."""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Final

# Run by hand, a script's sys.path opens with its own directory, and `lib/` is a sibling of it rather
# than in it.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "lib"))

from checker_kernel import (
    CONTINUATION,
    EXIT_REFUSED,
    REPO_ROOT,
    UNREADABLE,
    Finding,
    report_findings,
    run,
)
from nginx_conf import NginxSyntax, parse, walk

# Pinned rather than read off either file: a service joining production is a decision about what
# the server runs, and the one this pin exists for is a database.
PRODUCTION_SERVICES: Final = frozenset({"frontend", "backend", "nginx", "cloudflared"})

EDGE_SERVICE: Final = "nginx"

# The long form's `host_ip` as Compose renders a loopback binding, IPv6 unbracketed.
LOOPBACK: Final = frozenset({"127.0.0.1", "::1"})

# The one service whose requests production's edge takes the visitor's address from.
CONNECTOR_SERVICE: Final = "cloudflared"

# Every service's networks, exactly: the connector shares one with nginx alone, and the application
# pair and the local database share the other with nginx.
EDGE_NETWORK: Final = "frankfurtleague-net"
APP_NETWORK: Final = "frankfurtleague-app"
SERVICE_NETWORKS: Final = {
    CONNECTOR_SERVICE: frozenset({EDGE_NETWORK}),
    EDGE_SERVICE: frozenset({EDGE_NETWORK, APP_NETWORK}),
    "frontend": frozenset({APP_NETWORK}),
    "backend": frozenset({APP_NETWORK}),
    "mongo": frozenset({APP_NETWORK}),
}

# The local stack's one database, which asks no login, so its address may stand in a tracked file.
LOCAL_DATABASE_URI: Final = "mongodb://mongo:27017/?directConnection=true"

_FRONTEND: Final = frozenset({"frontend"})
_BACKEND: Final = frozenset({"backend"})
_BOTH: Final = frozenset({"frontend", "backend"})
_EITHER_STACK: Final = {
    "auth_secret": _FRONTEND,
    "internal_api_key_base": _BOTH,
    "internal_api_key_system": _BOTH,
    "internal_api_key_admin": _BOTH,
}

# Every secret each stack declares, by its holders: one that does not read it is one more place it leaks from, and a
# reader lacking it refuses its boot.
SECRET_HOLDERS: Final[dict[str, dict[str, frozenset[str]]]] = {
    "production": {
        **_EITHER_STACK,
        "tunnel_token": frozenset({CONNECTOR_SERVICE}),
        "auth_resend_key": _FRONTEND,
        "resend_webhook_secret": _FRONTEND,
        "betterstack_heartbeat_url": _FRONTEND,
        "turnstile_secret_key": _FRONTEND,
        "stubpunch_key": _FRONTEND,
        "frontend_mongodb_uri": _FRONTEND,
        "backend_mongodb_uri": _BACKEND,
    },
    # No connector, no mail and no provider event, and the database's address is the inline config `local_database` judges.
    "local": _EITHER_STACK,
}

# What each service adds back after dropping every capability: nginx's master fails to start without
# each of its three, and every other service runs as its own user.
CAPABILITIES_ADDED: Final = {EDGE_SERVICE: frozenset({"CHOWN", "SETUID", "SETGID"})}

# The checkout directories each stack's edge reads its configuration from.
EDGE_DIRECTORIES: Final = {"production": ("nginx/prod", "nginx/shared"), "local": ("nginx/local", "nginx/shared")}

# The header the edge takes the visitor's address from: Cloudflare's single-address header.
REAL_IP_HEADER: Final = "CF-Connecting-IP"

# Docker's embedded DNS, the one resolver that finds a container by its service name, and how long its answer holds.
RESOLVER: Final = r"127\.0\.0\.11 valid=\d+s"
# A variable is resolved as requests arrive, the one form the edge keeps of the two nginx 1.27.3 offers, the other being
# `resolve` on the servers of an `upstream` in a `zone`.
UPSTREAM_VARIABLES: Final = frozenset({"http://$frontend_upstream", "http://$backend_upstream"})


@dataclass(frozen=True)
class Stack:
    """One rendered model as every rule reads it, `connector` being production's address, which either edge trusts alone."""

    model: dict[str, Any]
    name: str
    connector: str | None = None
    conf: str = ""

    @property
    def services(self) -> list[tuple[str, dict[str, Any]]]:
        return sorted(self.model["services"].items())


def exposure(stack: Stack) -> list[Finding]:
    """Production publishes nothing and runs its pinned services alone, and a local stack, whose database asks no login, binds loopback."""
    production = stack.name == "production"
    findings: list[Finding] = []
    if production and {service for service, _ in stack.services} != PRODUCTION_SERVICES:
        findings.append(
            Finding(
                f"production: declares {[service for service, _ in stack.services]}, not {sorted(PRODUCTION_SERVICES)}\n"
                f"{CONTINUATION}production runs no database; a new service is a change to PRODUCTION_SERVICES",
            )
        )
    for service, definition in stack.services:
        if definition.get("network_mode") == "host":
            findings.append(Finding(f"{stack.name}: {service} takes the host's own network, publishing everything it listens on"))
        for port in definition.get("ports") or []:
            if production or port.get("host_ip") not in LOOPBACK:
                where = port.get("host_ip") or "every interface"
                rule = "production publishes nothing" if production else "nothing of a local stack is reachable off this host; bind 127.0.0.1"
                published = f"{port.get('published')}->{port.get('target')} on {where}"
                findings.append(Finding(f"{stack.name}: {service} publishes {published}\n{CONTINUATION}{rule}"))
    return findings


def networks(stack: Stack) -> list[Finding]:
    """Each service on exactly its `SERVICE_NETWORKS`, so the application is reached through nginx alone."""
    return [
        Finding(
            f"{stack.name}: {service} joins {sorted(joined)}, not {sorted(expected)}\n"
            f"{CONTINUATION}the connector reaches nginx alone, and the application is reached only through nginx",
        )
        for service, definition in stack.services
        if (joined := frozenset(definition.get("networks") or {})) != (expected := SERVICE_NETWORKS.get(service, frozenset()))
    ]


def privileges(stack: Stack) -> list[Finding]:
    """Every service drops `ALL`, takes `no-new-privileges` and adds back only `CAPABILITIES_ADDED`, since `NET_RAW` can sniff its network."""
    findings: list[Finding] = []
    for service, definition in stack.services:
        added, allowed = frozenset(definition.get("cap_add") or []), CAPABILITIES_ADDED.get(service, frozenset())
        if definition.get("cap_drop") != ["ALL"]:
            findings.append(Finding(f"{stack.name}: {service} drops {definition.get('cap_drop') or 'nothing'}, not ALL"))
        if added != allowed:
            findings.append(Finding(f"{stack.name}: {service} adds back {sorted(added) or 'nothing'}, not {sorted(allowed) or 'nothing'}"))
        if "no-new-privileges:true" not in (definition.get("security_opt") or []):
            findings.append(Finding(f"{stack.name}: {service} does not set no-new-privileges:true"))
    return findings


def secret_holders(stack: Stack) -> list[Finding]:
    """Exactly `SECRET_HOLDERS`, a secret under a second name being one it does not list."""
    expected = SECRET_HOLDERS[stack.name]
    held: dict[str, set[str]] = {secret: set() for secret in {*(stack.model.get("secrets") or {}), *expected}}
    for service, definition in stack.services:
        for entry in definition.get("secrets") or []:
            held[entry["source"]].add(service)
    return [
        Finding(
            f"{stack.name}: {sorted(services) or 'nothing'} holds the secret {secret}, not {sorted(expected.get(secret, ())) or 'nothing'}\n"
            f"{CONTINUATION}who may read a secret is a change to SECRET_HOLDERS",
        )
        for secret, services in sorted(held.items())
        if services != expected.get(secret)
    ]


def local_database(stack: Stack) -> list[Finding]:
    """Every config is the stack's own database without a login: a login would stand in a tracked file and aim the stack elsewhere."""
    return [
        Finding(f"{stack.name}: the config {config} is not the stack's own database, {LOCAL_DATABASE_URI}")
        for config, declared in sorted((stack.model.get("configs") or {}).items())
        if stack.name != "local" or str(declared.get("content")).strip() != LOCAL_DATABASE_URI
    ]


def deployment_name(stack: Stack) -> list[Finding]:
    """The frontend's `APP_ENV` is the stack's own: it decides whom the site mails and what its boot demands."""
    said = ((stack.model["services"].get("frontend") or {}).get("environment") or {}).get("APP_ENV")
    return [] if said == stack.name else [Finding(f"{stack.name}: the frontend runs as APP_ENV {said!r}, not {stack.name!r}")]


def connector_address(model: dict[str, Any]) -> tuple[str | None, list[Finding]]:
    """The one static address production gives the connector, or none and the finding, since Docker's own differs per host."""
    joined = (model["services"].get(CONNECTOR_SERVICE) or {}).get("networks") or {}
    addresses = [str(network["ipv4_address"]) for network in joined.values() if network and network.get("ipv4_address")]
    if len(addresses) == 1:
        return addresses[0], []
    return None, [Finding(f"production: {CONNECTOR_SERVICE} has {len(addresses)} static addresses, not the one the edges trust")]


def edge(stack: Stack) -> list[Finding]:
    """The edge trusts the connector alone for a visitor's address, and finds its upstreams through Docker's DNS as requests arrive.

    Every directive of the mounted directories counts, at any depth, since a server or a location may override the shared one.
    """
    declared: dict[str, list[str]] = {}
    for directive in walk(parse(stack.conf, stack.name)):
        if directive.block is None:
            declared.setdefault(directive.name, []).append(" ".join(directive.args))
    findings: list[Finding] = []
    for name, expected in (("set_real_ip_from", stack.connector), ("real_ip_header", REAL_IP_HEADER)):
        if declared.get(name) != [expected]:
            findings.append(
                Finding(
                    f"{stack.name}'s edge declares {name} {declared.get(name) or 'nowhere'}, not once as {expected}\n"
                    f"{CONTINUATION}it then takes a visitor's address from another than the connector, or from nobody",
                )
            )
    findings += [
        Finding(
            f"{stack.name}'s edge: proxy_pass {target} names no upstream variable\n"
            f"{CONTINUATION}nginx resolves a literal host once, as it loads, and keeps a recreated container's old address",
        )
        for target in declared.get("proxy_pass", [])
        if target not in UPSTREAM_VARIABLES
    ]
    if not re.fullmatch(RESOLVER, " | ".join(declared.get("resolver", []))):
        findings.append(
            Finding(
                f"{stack.name}'s edge declares resolver {declared.get('resolver') or 'nowhere'}, not once as 127.0.0.11 valid=<time>\n"
                f"{CONTINUATION}it then keeps a recreated container's old address, or asks a server that cannot find the new one",
            )
        )
    return findings


# Every rule `main` runs over both stacks, in one table, so a rule left out is a reader's to see rather than a call to miss.
RULES: Final[tuple[Callable[[Stack], list[Finding]], ...]] = (
    exposure,
    networks,
    privileges,
    secret_holders,
    local_database,
    deployment_name,
    edge,
)


def _configuration(name: str) -> str:
    """Every file of the directories the edge reads, joined."""
    return "\n".join(
        file.read_text(encoding="utf-8") for directory in EDGE_DIRECTORIES[name] for file in sorted((REPO_ROOT / directory).iterdir())
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Does any stack expose more than its edge, or hand out more than each service needs?")
    parser.add_argument("production", metavar="PROD_JSON", help="docker compose -f docker-compose.yml config --format json")
    parser.add_argument("local", metavar="LOCAL_JSON", help="the same, with docker-compose.local.yml merged over it")
    parser.add_argument("e2e", metavar="E2E_JSON", help="the same, with docker-compose.e2e.yml merged over the local pair")
    args = parser.parse_args()
    try:
        prod_model, local_model, e2e_model = (json.loads(Path(path).read_bytes()) for path in (args.production, args.local, args.e2e))
        connector, findings = connector_address(prod_model)
        stacks = [Stack(model, name, connector, _configuration(name)) for name, model in (("production", prod_model), ("local", local_model))]
        findings += [finding for rule in RULES for stack in stacks for finding in rule(stack)]
        # The end-to-end stack is the local one again under its own project, with its own keys, settings
        # and made-up data, so it is held to what it can still loosen there: where it publishes.
        findings += exposure(Stack(e2e_model, "e2e"))
    # `JSONDecodeError` alone of `ValueError`'s kind: a file that is not JSON is no model at all.
    except (*UNREADABLE, json.JSONDecodeError, NginxSyntax) as error:
        print(f"      {error}", file=sys.stderr)
        print("      Nothing was judged, so this is a refusal rather than a verdict on any stack.", file=sys.stderr)
        return EXIT_REFUSED
    return report_findings(findings)


if __name__ == "__main__":
    sys.exit(run(main))
