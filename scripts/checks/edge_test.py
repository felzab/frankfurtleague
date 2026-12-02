"""OPS · the running edge: what its logs contain, which headers it sends, and which it hands upstream.

`nginx -t` parses, seeing no log line and no response, so a query written to the access line and a location dropping
a header both pass it. This serves the checkout's own files, mounted as the stacks mount them, and grades what nginx
wrote, sent and answered: `nginx/local/` for every location, and `nginx/prod/` for the blocks production alone serves,
each started with the image and privileges the local stack's model gives nginx. It answers nothing about which
locations the edge makes reachable. Run it from the repository root, in the backend's virtualenv:

    uv run --project fl_backend --frozen pytest scripts/checks/edge_test.py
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
from nginx_conf import NginxSyntax, figure, headers, location, read, returned
from testcontainers.core.container import DockerContainer
from testcontainers.core.network import Network
from testcontainers.core.wait_strategies import LogMessageWaitStrategy

NGINX: Final = REPO_ROOT / "nginx"
SITE: Final = read(NGINX / "shared" / "site.conf")
# Each header's name and value off the file the set is written in, so a location restating the set with a
# different value fails as surely as one dropping it.
SECURITY_HEADERS: Final = dict(headers(read(NGINX / "shared" / "security_headers.conf"), "security_headers.conf"))


def returned_by(named: str, status: str) -> bytes:
    """What one of site.conf's named locations returns, as the bytes nginx sends, so a rewording there is graded too."""
    return returned(location(SITE, named, "site.conf"), status, "site.conf").encode()


REFUSAL: Final = returned_by("@edge_refusal", "429")
REFUSAL_PAGE: Final = returned_by("@edge_refusal_page", "429")
OUTAGE_PAGE: Final = returned_by("@edge_outage_page", "503")
# The bot check's script and widget, which the sign-in and both public forms load.
BOT_CHECK_ORIGIN: Final = "https://challenges.cloudflare.com"


def probe_path(spelled: str) -> str:
    """A path into the location whose arguments read `spelled`."""
    if spelled.startswith("= "):
        return spelled.removeprefix("= ")
    if spelled.startswith("/"):
        return "/" if spelled == "/" else f"{spelled.rstrip('/')}/probe"
    # A regex location answers no path this can derive, and probing around it would call the file covered.
    raise NginxSyntax(f"site.conf: `location {spelled}` answers no path this test can derive")


# One request into every location site.conf declares, read off the file so a location added there is probed without
# this test learning it. A named location is reached through `error_page` alone, and the zones' cases ask it.
PROBED: Final = tuple(probe_path(" ".join(one.args)) for one in SITE if one.name == "location" and not one.args[0].startswith("@"))
# Each a prefix location's path without its slash, which the edge answers 404 itself: nginx would redirect it to the
# slashed path, which Next redirects back. Written here rather than read off the configuration, which they judge.
EDGE_NOT_FOUND: Final = ("/api/auth", "/_next/static")
# The trace a visitor may not choose: nginx forwards every request header no `proxy_set_header` names, so a location
# dropping the inherited set hands it to Next as it arrived.
CLIENT_TRACE: Final = "0af7651916cd43dd8448eb211c80319c"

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


def assert_security_headers(response: httpx2.Response) -> None:
    """Each security header sent once, as written.

    None is a location whose own `add_header` dropped the inherited set, two a copy restated beside the include: for the
    CSP, a second enforcing policy.
    """
    assert {name: response.headers.get_list(name) for name in SECURITY_HEADERS} == {name: [value] for name, value in SECURITY_HEADERS.items()}


def assert_edge_page(response: httpx2.Response, page: bytes) -> None:
    """One of the edge's own pages as sent."""
    # The charset in the header: a page with none is read in whatever encoding the browser guesses first.
    assert response.headers.get("content-type") == "text/html; charset=utf-8"
    # A page like any other to Cloudflare, which would inject its script into it.
    assert response.headers.get_list("cache-control") == ["no-transform"]
    assert response.content == page
    assert_security_headers(response)


# --- the access lines and the security headers ---------------------------------------------------------------------


def test_a_mailed_link_is_logged_by_its_path_alone(mailed_link: str) -> None:
    assert json.loads(mailed_link)["path"] == "/confirm/kontakt"


@pytest.mark.parametrize("directive", ["script-src", "frame-src"])
def test_the_policy_admits_the_bot_check(directive: str) -> None:
    """A policy losing the origin from either directive breaks the sign-in and both public forms, every header matching the file."""
    sources = re.search(rf"(?:^|;)\s*{directive}\s+([^;]*)", SECURITY_HEADERS["content-security-policy"])
    assert sources is not None
    assert BOT_CHECK_ORIGIN in sources[1].split()


@pytest.fixture(scope="module")
def probed(local: httpx2.Client) -> dict[str, httpx2.Response]:
    """One GET into each location, which the action zone leaves out and every other zone's burst holds."""
    visitor = {"traceparent": f"00-{CLIENT_TRACE}-b7ad6b7169203331-01", "X-Forwarded-Proto": "https"}
    return {path: local.get(path, headers=visitor) for path in PROBED}


@pytest.mark.parametrize("path", PROBED)
def test_a_location_sends_the_header_set(probed: dict[str, httpx2.Response], path: str) -> None:
    assert_security_headers(probed[path])


@pytest.mark.parametrize("path", [path for path in PROBED if path not in EDGE_NOT_FOUND])
def test_a_location_hands_next_the_edge_s_own_trace_and_scheme(probed: dict[str, httpx2.Response], path: str) -> None:
    """The visitor's traceparent replaced, and the local edge's own scheme, from which Next builds the request's URL."""
    seen = probed[path].headers
    assert re.fullmatch(r"00-[0-9a-f]{32}-[0-9a-f]{16}-01", seen.get("x-seen-traceparent", ""))
    assert CLIENT_TRACE not in seen["x-seen-traceparent"]
    assert seen.get("x-seen-forwarded-proto") == "http"


# Cloudflare injects its JavaScript Detections script into an HTML page unless its one Cache-Control carries
# `no-transform`: a page keeps its own directives and gains that one, a file keeps its own alone, and an answer the
# upstream sent none gains none. The edge's own pages are graded with their bodies.
@pytest.mark.parametrize(
    ("path", "sent"),
    [("/cache-page", ["private, no-store, no-transform"]), ("/cache-file", ["public, max-age=31536000, immutable"]), ("/", [])],
)
def test_cache_control(local: httpx2.Client, path: str, sent: list[str]) -> None:
    assert local.get(path).headers.get_list("cache-control") == sent


def test_the_link_pages_prefix_without_its_slash_reaches_next(local: httpx2.Client) -> None:
    """nginx would redirect it to the slashed path, which Next redirects back, so a typed `/confirm` would loop."""
    answer = local.get("/confirm")
    assert answer.status_code == 200
    assert "x-seen-traceparent" in answer.headers


@pytest.mark.parametrize("path", EDGE_NOT_FOUND)
def test_another_prefix_without_its_slash_is_the_edge_s_own_404(local: httpx2.Client, path: str) -> None:
    answer = local.get(path)
    assert answer.status_code == 404
    assert "x-seen-traceparent" not in answer.headers


# --- the rate zones ------------------------------------------------------------------------------------------------

LINK_ACTIONS: Final = tuple(f"link-action {page}" for page in LINK_PAGES)
JSON: Final = {"Content-Type": "application/json"}
OTP: Final = "/api/auth/sign-in/email-otp"


@pytest.fixture(scope="module")
def limits(prod: httpx2.Client) -> dict[str, list[httpx2.Response]]:
    """Every zone flooded past its burst on production's edge, each on a key nothing before it spent, and asked again.

    Each burst is read off the block naming the zone, so a flood spends the key whatever the figure: nginx admits a
    key's first request and then as many as the burst holds. A spent key still admits one request per refill interval,
    which a lone probe can land on, so each probe of a spent key is two requests back to back, which never hold two
    admissions.
    """
    sent: dict[str, list[httpx2.Response]] = {}

    def send(label: str, times: int, method: str, path: str, headers: dict[str, str] | None = None, **body: Any) -> None:
        sent[label] = [prod.request(method, path, headers=headers, **body) for _ in range(times)]

    def burst(spelled: str, zone: str) -> int:
        return figure(location(SITE, spelled, "site.conf"), "limit_req", zone, "site.conf")

    # The server-action zone: thirty past the burst, inside the same seconds, spend the burst and its refill.
    send("action-flood", burst("/", "action") + 31, "POST", "/", ACTION, content="[]")
    # A form's post carrying no `Next-Action`, as one sent before the page's script loads does: refused only where the
    # zone meters a POST by its method alone.
    send("multipart", 2, "POST", "/", files={"probe": (None, "1")})
    send("urlencoded", 2, "POST", "/", data={"probe": "1"})
    send("static-prefix", 2, "POST", "/_next/static/chunk.js", ACTION, content="[]")
    # A path merely opening with the sign-in library's prefix, which a prefix written without its slash would meter on
    # the library's zone alone, a budget beside this one.
    send("auth-lookalike", 2, "POST", "/api/authx", ACTION, content="[]")
    # Each link page's block restates the action zone: a block dropping it, or restating it higher, passes these.
    for page, label in zip(LINK_PAGES, LINK_ACTIONS, strict=True):
        send(label, 2, "POST", page, ACTION | ACTION_ACCEPT, content="[]")
    send("refusal", 2, "POST", "/", ACTION | ACTION_ACCEPT, content="[]")
    send("page-load", 1, "GET", "/")
    send("asset-load", 1, "GET", "/_next/static/chunk.js")
    # The policy reports' zone, which spares the code check: Safari and older browsers post one report per violation,
    # so reports on the form zone would refuse a typed code. Ahead of the form zone's flood, whose key the code check
    # would otherwise meet spent.
    send(
        "report-flood",
        burst("= /api/csp-report", "cspreport") + 11,
        "POST",
        "/api/csp-report",
        {"Content-Type": "application/reports+json"},
        content="[]",
    )
    send("report-code", 1, "POST", OTP, JSON, content="{}")
    # The form zone, its two locations on one key: crash reports spend it, and the code check, metered on it rather than
    # on the library's prefix five times as loose, is refused once they have.
    send("form-flood", burst("= /api/client-error", "form") + 6, "POST", "/api/client-error", JSON, content="{}")
    send("form-code", 2, "POST", OTP, JSON, content="{}")
    # The sign-in library's zone, on every method, and the landing, the readiness probe and the code check, asked with
    # a GET the form zone's key leaves out, on the same key.
    send("auth-flood", burst("/api/auth/", "authapi") + 11, "GET", "/api/auth/probe")
    send("auth-landing", 2, "GET", "/signin/continue", NAVIGATION_ACCEPT)
    send("auth-ready", 2, "GET", "/api/system/is_ready")
    send("auth-code", 2, "GET", OTP)
    return sent


def refused(limits: dict[str, list[httpx2.Response]], label: str) -> httpx2.Response:
    """The first of a label's requests the edge refused."""
    answers = [answer for answer in limits[label] if answer.status_code == 429]
    assert answers, f"no {label} request was refused: nginx answered {[answer.status_code for answer in limits[label]]}"
    return answers[0]


@pytest.mark.parametrize(
    "label",
    [
        "action-flood",
        "multipart",
        "urlencoded",
        "static-prefix",
        "auth-lookalike",
        *LINK_ACTIONS,
        "refusal",
        "report-flood",
        "form-flood",
        "form-code",
        "auth-flood",
        "auth-landing",
        "auth-ready",
        "auth-code",
    ],
)
def test_a_spent_key_is_refused(limits: dict[str, list[httpx2.Response]], label: str) -> None:
    refused(limits, label)


@pytest.mark.parametrize("label", ["page-load", "asset-load", "report-code"])
def test_a_zone_admits_what_it_does_not_meter(limits: dict[str, list[httpx2.Response]], label: str) -> None:
    assert [answer.status_code for answer in limits[label]] == [200]


# A link page's action still reads the sentence, and one refused at an asset's address, which nginx would type by its
# `.js`: the page is a page load's alone.
@pytest.mark.parametrize("label", ["refusal", "static-prefix", *LINK_ACTIONS, "form-code", "auth-ready", "auth-code"])
def test_a_refusal_is_the_sentence_next_reads(limits: dict[str, list[httpx2.Response]], label: str) -> None:
    answer = refused(limits, label)
    # Exactly, as Next compares it: a `charset` appended is the failure this case exists for.
    assert answer.headers.get("content-type") == "text/plain"
    # Bytes in printable ASCII alone: an appended newline or a byte outside it changes what the frontend compares.
    assert answer.content == REFUSAL
    assert re.fullmatch(rb"[ -~]*", answer.content)
    assert_security_headers(answer)


def test_a_refused_page_load_meets_the_page(limits: dict[str, list[httpx2.Response]]) -> None:
    assert_edge_page(refused(limits, "auth-landing"), REFUSAL_PAGE)


# --- the body caps -------------------------------------------------------------------------------------------------

# Each cap posted at its figure and a byte past it: the byte past holds a cap raised or dropped, which lets the edge
# buffer a body the application refuses, and the figure holds one lowered, which refuses a body the application takes.
# The figures are the application's own, written here rather than read off site.conf, which is what they judge.
BODY_CAPS: Final = {
    # Next's `serverActions.bodySizeLimit` at its default, which the frontend's config leaves standing. Every page path
    # takes a server action, so `/` stands for the server block's cap.
    "/": 1024 * 1024,
    # Room for the largest report the client-error route takes, its fields bounded by the frontend's `CLIENT_ERROR_MAX`.
    "/api/client-error": 32 * 1024,
    # A Chromium batch of policy reports: a hundred at most, the most it queues for one upload, at about a kilobyte each.
    "/api/csp-report": 128 * 1024,
    # No application figure bounds these two: the edge's own headroom over an address and six digits, and over a
    # delivery event of about a kilobyte.
    OTP: 8 * 1024,
    "/api/mail/delivery": 8 * 1024,
}


def post_body(local: httpx2.Client, path: str, size: int) -> httpx2.Response:
    """A body of `size` bytes on the local edge, inside every zone's burst there, so its answer is the cap's verdict."""
    return local.post(path, content=bytes(size), headers={"Content-Type": "application/octet-stream"})


@pytest.mark.parametrize(("path", "cap"), BODY_CAPS.items())
def test_a_body_at_its_cap_is_taken(local: httpx2.Client, path: str, cap: int) -> None:
    assert post_body(local, path, cap).status_code == 200


@pytest.mark.parametrize(("path", "cap"), BODY_CAPS.items())
def test_a_body_past_its_cap_is_refused(local: httpx2.Client, path: str, cap: int) -> None:
    answer = post_body(local, path, cap + 1)
    assert answer.status_code == 413
    # The edge's own answer, which only `always` gives the header set.
    assert_security_headers(answer)


# --- the blocks production alone serves ----------------------------------------------------------------------------


def test_www_redirects_to_the_apex_with_the_header_set(prod: httpx2.Client) -> None:
    """The one block outside site.conf including the set: a redirect dropping HSTS lets it lapse for the subdomain."""
    answer = prod.get("/probe", headers={"Host": "www.frankfurtleague.de"})
    assert answer.status_code == 301
    assert answer.headers.get("location") == "https://frankfurtleague.de/probe"
    assert_security_headers(answer)


def test_a_host_no_block_names_reaches_neither_the_frontend_nor_a_redirect(prod: httpx2.Client) -> None:
    assert prod.get("/", headers={"Host": "unrecognised.invalid"}).status_code == 421


def test_production_reaches_the_frontend_by_name_and_says_https(prod: httpx2.Client) -> None:
    """A `resolver` of the block's own would replace the shared one, and a public one finds no `frontend`.

    Every visitor reached Cloudflare over https, which this plain hop's own scheme does not say.
    """
    answer = prod.get("/")
    assert answer.status_code == 200
    assert "x-seen-traceparent" in answer.headers
    assert answer.headers.get("x-seen-forwarded-proto") == "https"


# --- a frontend failing --------------------------------------------------------------------------------------------

# A static file a link page asked for, the page's address in its `Referer` under a token of its own: the edge cannot
# keep that header out of the error line, so this line is written, and is the control that the run read the error log
# at all. Only the `Referrer-Policy` keeps a browser from sending it.
REFERRED_TOK: Final = "UkVGRVJSRURMSU5LVE9L"
# Every link page loaded, and a server action posted to each link page's block, against a frontend closing the
# connection unanswered, with a page load outside them; the control last, so its error line is the run's last.
FAILING: Final = {
    "the load of /": ("GET", "/?upstream=fail", NAVIGATION_ACCEPT, None),
    **{f"the load of {page}": ("GET", f"{page}?token={TOK}&upstream=fail", NAVIGATION_ACCEPT, None) for page in LINK_PAGES},
    **{f"an action posted to {page}": ("POST", f"{page}?token={TOK}&upstream=fail", ACTION | ACTION_ACCEPT, "[]") for page in LINK_PAGES},
    "a static file a link page asked for": (
        "GET",
        "/_next/static/chunks/referred.js?upstream=fail",
        {"Referer": f"http://localhost/confirm/kontakt?token={REFERRED_TOK}"},
        None,
    ),
}


@pytest.fixture(scope="module")
def failing_frontend(local: httpx2.Client, local_edge: DockerContainer) -> tuple[dict[str, httpx2.Response], str]:
    """Each request's answer, and the local edge's stderr once the control's error line is in it."""
    answers = {
        label: local.request(method, path, headers=headers, content=content) for label, (method, path, headers, content) in FAILING.items()
    }
    _, stderr = logged(local_edge, REFERRED_TOK)
    return answers, stderr


@pytest.mark.parametrize("label", FAILING)
def test_a_failing_frontend_is_answered_the_outage_page(failing_frontend: tuple[dict[str, httpx2.Response], str], label: str) -> None:
    """nginx answers the closed connection 502, which leaves as a 503 Cloudflare passes on rather than replacing."""
    answer = failing_frontend[0][label]
    assert answer.status_code == 503
    assert_edge_page(answer, OUTAGE_PAGE)


def test_a_link_page_writes_no_error_line(failing_frontend: tuple[dict[str, httpx2.Response], str]) -> None:
    """nginx's error line about a request carries its request line whole, the query and its token with it."""
    assert TOK not in failing_frontend[1]


# --- every access line ---------------------------------------------------------------------------------------------


def stdout_lines(*edges: DockerContainer) -> list[str]:
    return [line for edge in edges for line in edge.get_logs()[0].decode().splitlines()]


@pytest.mark.usefixtures("mailed_link", "limits", "failing_frontend")
def test_every_access_line_holds_a_trace_id_and_no_query(local_edge: DockerContainer, prod_edge: DockerContainer) -> None:
    """The floods' lines included: the trace id joins each to the application's lines, and a query carries a token.

    An access line is a JSON document; the image's entrypoint writes lines of its own to stdout too.
    """
    lines = [json.loads(line) for line in stdout_lines(local_edge, prod_edge) if line.startswith("{")]
    assert lines
    assert [line for line in lines if not re.fullmatch(r"[0-9a-f]{32}", line["trace_id"]) or "?" in line["path"]] == []


@pytest.mark.usefixtures("mailed_link", "failing_frontend")
def test_no_line_of_stdout_holds_a_token(local_edge: DockerContainer, prod_edge: DockerContainer) -> None:
    """Every line, which also catches a log beside ours writing the request line whole."""
    assert [line for line in stdout_lines(local_edge, prod_edge) if TOK in line] == []
