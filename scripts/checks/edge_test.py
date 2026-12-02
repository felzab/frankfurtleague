"""OPS · the running edge: what its logs contain, which headers it sends, and which it hands upstream.

`nginx -t` parses, seeing no log line and no response, so a query written to the access line and a location dropping
a header both pass it. This serves the checkout's own files, mounted as the stacks mount them, and grades what nginx
wrote, sent and answered: `nginx/local/` for every location, and `nginx/prod/` for the blocks production alone serves,
each started with the image and privileges the local stack's model gives nginx. It answers nothing about which
locations the edge makes reachable. Run it from the repository root, in the backend's virtualenv:

    fl_backend/.venv/Scripts/python -m pytest scripts/checks/edge_test.py
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
from collections.abc import Generator, Iterator
from contextlib import contextmanager
from typing import Any, Final

import httpx2
import pytest
from checker_kernel import REPO_ROOT
from nginx_conf import headers, location, read, returned
from testcontainers.core.container import DockerContainer
from testcontainers.core.network import Network
from testcontainers.core.wait_strategies import LogMessageWaitStrategy

NGINX: Final = REPO_ROOT / "nginx"
SITE: Final = read(NGINX / "shared" / "site.conf")
# Each header's name and value off the file the set is written in, so a location restating the set with a
# different value fails as surely as one dropping it.
SECURITY_HEADERS: Final = dict(headers(read(NGINX / "shared" / "security_headers.conf"), "security_headers.conf"))


def page_of(named: str, status: str) -> str:
    """What one of site.conf's named locations returns, as nginx sends it."""
    return returned(location(SITE, named, "site.conf"), status, "site.conf")


# A mailed link's token, distinctive enough that a substring test over a whole log is the assertion.
TOK: Final = "Rk9VUlRJTUVTQlJPS0VO"
LINK_PAGES: Final = ("/confirm/kontakt", "/registrierung", "/erasure")
# Next's server-action client asks for this alone, and a browser's page load names `text/html` first. Every
# other request asks with httpx's own `*/*`, as an in-page navigation's and a prefetch's fetch does.
ACTION_ACCEPT: Final = {"Accept": "text/x-component"}
NAVIGATION_ACCEPT: Final = {"Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"}
ACTION: Final = {"Next-Action": "7f3c0ffee7f3c0ffee7f3c0ffee7f3c0ffee7f3c0f", "Content-Type": "text/plain;charset=UTF-8"}

# The frontend and the backend in one nginx, answering with the headers it was handed, so a case reads what reached
# the application, and with its own copy of every security header, which the edge must not pass beside its own.
STUB: Final = "\n".join(
    (
        "server {",
        "    listen 3000;",
        "    listen 8000;",
        "    add_header X-Seen-Traceparent $http_traceparent always;",
        "    add_header X-Seen-Forwarded-Proto $http_x_forwarded_proto always;",
        # Any body, so a 413 is the edge's and never the stub's own 1m default.
        "    client_max_body_size 0;",
        # A frontend failing mid-request: the connection closed with no answer, which nginx answers 502.
        "    if ($arg_upstream = fail) { return 444; }",
        *(f'    add_header {name} "upstream" always;' for name in SECURITY_HEADERS),
        # A page and a file, each with a Cache-Control of its own as Next sends one, for the edge's.
        '    location = /cache-page { default_type text/html; add_header Cache-Control "private, no-store" always; return 200 "<p>stub</p>"; }',
        '    location = /cache-file { add_header Cache-Control "public, max-age=31536000, immutable" always; return 200 "stub"; }',
        '    location / { return 200 "stub"; }',
        "}",
        "",
    )
).encode()


@pytest.fixture(scope="module")
def nginx_service() -> dict[str, Any]:
    """nginx as the local stack's model starts it, rendered from a copy of the compose files alone.

    A copy, as the gate renders every model, so no `.env` or other file a developer keeps beside them reaches it.
    """
    with tempfile.TemporaryDirectory() as staged:
        for name in ("docker-compose.yml", "docker-compose.local.yml"):
            shutil.copy(REPO_ROOT / name, staged)
        # The base file names its images by the tag a deploy pins and refuses to parse without one; a rendered model
        # runs no image, so any word stands in.
        rendered = subprocess.run(
            ("docker", "compose", "-f", "docker-compose.yml", "-f", "docker-compose.local.yml", "config", "--format", "json"),
            cwd=staged,
            env=os.environ | {"TAG": "gate"},
            stdout=subprocess.PIPE,
            check=True,
        )
    return json.loads(rendered.stdout)["services"]["nginx"]


@contextmanager
def started(container: DockerContainer) -> Generator[DockerContainer]:
    """`with container:`, but nginx refusing its configuration fails with nginx's own words, which removal discards."""
    try:
        try:
            container.start()
        except RuntimeError as error:
            error.add_note(container.get_logs()[1].decode(errors="replace"))
            raise
        yield container
    finally:
        container.stop()


def nginx(image: str, network: Network) -> DockerContainer:
    """One nginx of the edge's image on the run's network, ready once nginx has started its workers."""
    return DockerContainer(image).with_network(network).waiting_for(LogMessageWaitStrategy("start worker process").with_poll_interval(0.1))


@pytest.fixture(scope="module")
def network() -> Iterator[Network]:
    """A network of its own, as each stack's is: only a user-defined one carries the DNS the edge finds upstreams through."""
    with Network() as created:
        yield created


@pytest.fixture(scope="module")
def stub(nginx_service: dict[str, Any], network: Network) -> Iterator[DockerContainer]:
    """Started before either edge, as compose starts the pair before nginx."""
    container = nginx(nginx_service["image"], network).with_network_aliases("frontend", "backend")
    with started(container.with_copy_into_container(STUB, "/etc/nginx/conf.d/default.conf")) as running:
        yield running


def edge(nginx_service: dict[str, Any], network: Network, entry: str) -> DockerContainer:
    """An edge over the checkout's `nginx/<entry>/` and `nginx/shared/`, with the capabilities and options of the model."""
    privileges = {key: nginx_service.get(key) or [] for key in ("cap_drop", "cap_add", "security_opt")}
    return (
        nginx(nginx_service["image"], network)
        .with_exposed_ports(80)
        .with_volume_mapping(NGINX / entry, "/etc/nginx/conf.d")
        .with_volume_mapping(NGINX / "shared", "/etc/nginx/shared")
        .with_kwargs(**privileges)
    )


@pytest.fixture(scope="module")
def local_edge(nginx_service: dict[str, Any], network: Network, stub: DockerContainer) -> Iterator[DockerContainer]:
    with started(edge(nginx_service, network, "local")) as running:
        yield running


@pytest.fixture(scope="module")
def prod_edge(nginx_service: dict[str, Any], network: Network, stub: DockerContainer) -> Iterator[DockerContainer]:
    with started(edge(nginx_service, network, "prod")) as running:
        yield running


@contextmanager
def client(container: DockerContainer, host: str) -> Generator[httpx2.Client]:
    """One client for an edge, every request naming `host` unless it names its own.

    The loopback address, where testcontainers names `localhost`: Windows tries `::1` first, which Docker Desktop
    leaves unanswered until the client's timeout.
    """
    address = f"http://127.0.0.1:{container.get_exposed_port(80)}"
    with httpx2.Client(base_url=address, headers={"Host": host}, timeout=10) as opened:
        yield opened


@pytest.fixture(scope="module")
def local(local_edge: DockerContainer) -> Iterator[httpx2.Client]:
    with client(local_edge, "localhost") as opened:
        yield opened


@pytest.fixture(scope="module")
def prod(prod_edge: DockerContainer) -> Iterator[httpx2.Client]:
    """Production's edge, as its own name."""
    with client(prod_edge, "frankfurtleague.de") as opened:
        yield opened


def logged(container: DockerContainer, pattern: str) -> tuple[str, str]:
    """The container's stdout and stderr once either holds `pattern`: Docker carries a line after the answer has left."""
    LogMessageWaitStrategy(pattern).with_poll_interval(0.1).with_startup_timeout(10).wait_until_ready(container)
    stdout, stderr = container.get_logs()
    return stdout.decode(), stderr.decode()


@pytest.fixture(scope="module")
def mailed_link(local: httpx2.Client, local_edge: DockerContainer) -> str:
    """The access line of a mailed link's request, its token in the query as every link this site mints carries it."""
    local.get(f"/confirm/kontakt?token={TOK}", headers={"User-Agent": "fl-mailed-link"})
    stdout, _ = logged(local_edge, re.escape('"user_agent":"fl-mailed-link"'))
    return next(line for line in stdout.splitlines() if '"user_agent":"fl-mailed-link"' in line)


def test_a_mailed_link_is_logged_by_its_path_alone(mailed_link: str) -> None:
    assert '"path":"/confirm/kontakt",' in mailed_link
