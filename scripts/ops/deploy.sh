#!/usr/bin/env bash
#
# Puts one published build live by its tag.
#
#   ./scripts/ops/deploy.sh                  deploy the build of the checkout's HEAD, sha-<first 7 hex>
#   ./scripts/ops/deploy.sh sha-1a2b3c4      deploy one published build, or go back to one
#   ./scripts/ops/deploy.sh --help
#
# Exit codes:
#   0          deployed
#   1          failed, the stack left as it stands
#   2          refused, a wrong argument, a machine that is not Linux, Docker or its Compose plugin
#              not answering, or journald's age limit or forwarding set otherwise than
#              docs/ops/runbooks.md section 7, with the stack unchanged
#   130        interrupted, the stack as far as compose took it
#   3 or more  a step before the start that crashed, a HEAD git could not name or a failed pull, each
#              leaving the stack unchanged and its sentence saying so
#
# A 1 once the start has begun, of the start, of the reads after it or of nginx's test and
# recreation, prints each service's account, and its last line names the way back:
#   - where nginx refused the configuration or did not come up after it was recreated, or where a
#     state read, the start's included, finds nginx or the connector failing while the frontend and
#     the backend are healthy: docs/ops/runbooks.md section 1, Going back by hand, and before it,
#     where the connector fails without nginx, the token file's row of docs/ops/spec.md section 3;
#   - otherwise: the command that deploys the build pinned before, never to be run after a deploy
#     whose migration has changed the stored data.
# A pin that could not be written after the recreation leaves the new build live, the last line
# naming the run that pins it.
#
# A build is pinned as TAG= in the .env beside the compose file once it is judged healthy, and
# compose reads that file for every command, so `docker compose ps` and `logs` typed by hand reach
# the stack.

source "$(dirname "${BASH_SOURCE[0]}")/../lib/_lib.sh" || exit 3

# The tag CI pushes a build under: docker/metadata-action's `type=sha`, seven hex digits by default.
TAG_RE='^sha-[0-9a-f]{7}$'

# Above the start period plus three failed probes of the compose file's `x-healthcheck-timing`, so
# a service's own healthcheck judges it before the wait gives up on it.
WAIT_S=180

SITE=https://frankfurtleague.de

tag=""
for arg in "$@"; do
  case "$arg" in
    --help|-h) usage ;;
    -*) refuse "Unknown option: ${arg}. Try --help." ;;
    *)
      [[ -z "$tag" ]] || refuse "Two tags given, ${tag} and ${arg}. A deploy puts one build live."
      tag="$arg" ;;
  esac
done

# `cut` rather than `git rev-parse --short`, which lengthens a prefix another object shares.
if [[ -z "$tag" ]]; then
  head="$(git rev-parse HEAD)" || crash "git could not name the checkout's HEAD, so there is no tag to deploy.
Name one:  ./scripts/ops/deploy.sh sha-1a2b3c4"
  tag="sha-$(printf '%s' "$head" | cut -c1-7)"
fi
[[ "$tag" =~ $TAG_RE ]] || refuse "${tag} is not a tag CI publishes, which is sha- and seven hex digits, as sha-1a2b3c4."

# On a development machine the base file alone is production's stack, which `up --remove-orphans`
# would put in place of the local one's containers.
require_platform linux
require_docker
require_compose

# The privacy notice's nine days of server logs rest on journald's settings, compared as
# docs/ops/runbooks.md section 7 spells them, since no systemd command prints the parsed values.
JOURNAL_SETTINGS=(MaxRetentionSec=204h MaxFileSec=12h ForwardToSyslog=no)
step "The journal's age limit"
if quietly systemd-analyze --no-pager cat-config systemd/journald.conf; then
  declare -A journal=()
  while IFS= read -r line; do
    if [[ "$line" =~ ^[[:space:]]*([A-Za-z]+)[[:space:]]*=[[:space:]]*(.*[^[:space:]])?[[:space:]]*$ ]]; then
      journal[${BASH_REMATCH[1]}]="${BASH_REMATCH[2]}"
    fi
  done <<<"$QUIETLY_OUTPUT"
  differing=""
  for setting in "${JOURNAL_SETTINGS[@]}"; do
    key="${setting%%=*}"
    if [[ "${journal[$key]-}" != "${setting#*=}" ]]; then
      differing+="
${key} is ${journal[$key]:-not set}, where docs/ops/runbooks.md section 7 sets ${setting#*=}."
    fi
  done
  [[ -z "$differing" ]] || refuse "journald on this host does not keep the settings the privacy notice's nine days of server logs rest on:${differing}
Install that section's drop-ins, restart journald, then deploy again. The stack has not changed."
  ok "MaxRetentionSec, MaxFileSec and ForwardToSyslog are as docs/ops/runbooks.md section 7 sets them"
else
  # A failed read refuses nothing, so it never stops a deploy, a security release's among them.
  warn "systemd-analyze could not read journald's configuration, its own account above, so the journal's
age limit was not checked against docs/ops/runbooks.md section 7. The deploy goes on."
fi

# The build last pinned, which a failing run names as the way back, and none on a first run.
prev=""
if [[ -f .env ]]; then prev="$(sed -n 's/^TAG=//p' .env | tail -n 1)"; fi

# Empty until the league sells through StubPunch: compose starts no service whose secret file is
# missing. Readable by the frontend's own user, which the file written later belongs to.
if [[ ! -e secrets/stubpunch_key ]]; then
  { : > secrets/stubpunch_key && chmod 644 secrets/stubpunch_key; } \
    || crash "secrets/stubpunch_key could not be made. It may stay empty, and no service starts without it.
The stack has not changed."
fi

# Every compose call below takes the tag from here, over any TAG the operator's shell exports.
export TAG="$tag"

# Before the pull, whose images no container references yet for `-a` to keep, and the running build
# stays on this host once replaced, so going back to it by hand needs no registry.
step "Images nothing runs"
if quietly docker image prune -af; then ok "removed"; else warn "the prune failed, and its account is above."; fi

# An image already on this host is taken as it is, though whoever can push to the repository can
# push another image over a sha- tag.
step "Pulling every image ${tag} runs with"
quietly docker compose pull --policy missing \
  || crash "the pull failed, and compose's own account is above: a tag CI never pushed, the registry, or this
host's network. The stack has not changed."
ok "every image is on this host"

# It keeps the running .env's `RESTORE_HOLD`, `KOSTENBEITRAG_IBAN` and `STUBPUNCH_URL` lines, set
# there by hand, so no deploy lifts a hold, drops the league's account or ends the online sale.
pin() {
  local kept=""
  if [[ -f .env ]]; then kept="$(sed -n -E '/^(RESTORE_HOLD|KOSTENBEITRAG_IBAN|STUBPUNCH_URL)[[:space:]]*[=:]/p' .env)" || return 1; fi
  # Renamed over .env whole, so a failed write leaves the last pin and the lines it kept.
  { printf 'TAG=%s\n' "$1"; if [[ -n "$kept" ]]; then printf '%s\n' "$kept"; fi; } > .env.next && mv -f .env.next .env
}

# Every defined service not running and healthy, into FAILING, since `up --wait` judges each service
# once and Compose 2.40.3 on the server answered 0 at the timeout with one still starting.
FAILING=()
read_states() {
  local defined listed service state health
  local -A running=() other=()
  FAILING=()
  defined="$(docker compose config --services)" || return 2
  # Without `--all`, which lists a one-off container `docker compose run` left under its service.
  listed="$(docker compose ps --format '{{.Service}} {{.State}} {{.Health}}')" || return 2
  while IFS=' ' read -r service state health; do
    if [[ "$state" == running && ( -z "$health" || "$health" == healthy ) ]]; then
      running[$service]=1
    elif [[ -n "$service" ]]; then
      other[$service]=1
    fi
  done <<<"$listed"
  while IFS= read -r service; do
    if [[ -z "$service" ]]; then continue; fi
    if [[ -n "${other[$service]-}" || -z "${running[$service]-}" ]]; then FAILING+=("$service"); fi
  done <<<"$defined"
  (( ${#FAILING[@]} == 0 ))
}

# Whether nginx or the connector fails alone, each run as the checkout sets it whatever the tag,
# since each starts only once the frontend and the backend are healthy.
checkout_at_fault() {
  local service at_fault=0
  for service in "${FAILING[@]}"; do
    case "$service" in
      nginx|cloudflared) at_fault=1 ;;
      frontend|backend) return 1 ;;
    esac
  done
  (( at_fault ))
}

# Whether the connector fails without nginx, where the cause may be its token file, which no commit
# carries, rather than the image the checkout pins.
connector_alone() {
  local service connector=0
  for service in "${FAILING[@]}"; do
    case "$service" in
      cloudflared) connector=1 ;;
      nginx) return 1 ;;
    esac
  done
  (( connector ))
}

# Each read accounts for a failure already decided, so one compose cannot give is passed over, since
# ending the run there would lose the last line, which names the way back.
show_failure() {
  local IFS=' '
  info "compose's own account of each service:"
  docker compose ps --all 2>&1 | detail || true
  read_states || true
  if (( ${#FAILING[@]} )); then
    info "the last 60 lines of ${FAILING[*]}:"
    docker compose logs --tail=60 "${FAILING[@]}" 2>&1 | detail || true
  fi
}

# `--remove-orphans`, so a service deleted from the compose file leaves no container running.
up() { quietly docker compose up -d --wait --wait-timeout "$WAIT_S" --remove-orphans; }

# Recreated rather than reloaded, so nginx loads the checkout's configuration whole and its own
# healthcheck judges whether it serves under it.
recreate_nginx() { quietly docker compose up -d --wait --wait-timeout "$WAIT_S" --no-deps --force-recreate nginx; }

# The failure a state read named, after `$1`, what had come up before it. `$2` is the read's answer.
read_failure() {
  local named
  if (( $2 == 1 )); then
    printf -v named '%s, ' "${FAILING[@]}"
    failure="$1, but the last read finds ${named%, } not running and healthy"
  else
    failure="$1, but compose could not read each service's state after it"
  fi
}

# The checks below report on a build already judged live, so they warn and never end the run.

# The frontend serves over an index of the sign-in store it could not build, logging an
# `auth.index_unbuilt` line only a reader of its log sees.
warn_unbuilt_indexes() {
  local said unbuilt
  if ! said="$(docker compose logs --no-log-prefix --since "$STARTED" frontend 2>&1)"; then
    warn "compose could not read the frontend's log, so its index builds were not read. Read them by
docs/ops/runbooks.md section 14."
    return 0
  fi
  unbuilt="$(grep -F '"message":"auth.index_unbuilt"' <<<"$said" || true)"
  if [[ -z "$unbuilt" ]]; then ok "the frontend logged no index it could not build"; return 0; fi
  warn "the frontend serves without an index of the sign-in store it could not build. Each line's code
says what to do in docs/ops/runbooks.md section 14:
${unbuilt}"
}

# Two pages as a visitor meets them, through Cloudflare: container health says nothing of a page.
warn_unopened_pages() {
  local missing page
  missing="$(pages_not_whole "$SITE")"
  if [[ -z "$missing" ]]; then ok "the start page and the season's open"; return 0; fi
  while IFS= read -r page; do
    warn "Did not open whole: ${page}. Open it in a browser: where it fails there too, docs/ops/runbooks.md
section 1, When a run fails, says how to go on. The build stays live."
  done <<<"$missing"
}

step "Starting ${tag}"
failure="${tag} did not come up"
way_back=""
# The way back wherever the checkout is at fault: nginx reads its files at any start, and the
# connector runs the image its compose file pins, so a deploy of an earlier build meets them again.
BY_HAND="Pull a commit whose configuration nginx and the connector take and deploy it, as docs/ops/runbooks.md section 1, Going back by hand, says."
CONNECTOR_FIRST="Check the connector's token file first, as docs/ops/spec.md section 3 says where no tunnel registers. Only where its lines above show the pinned image failing: ${BY_HAND}"
# Docker's `--since` takes a Unix timestamp with a point, whatever separator the locale gives.
STARTED="${EPOCHREALTIME/,/.}"
# From here each step runs as a condition and none ends the run, so every failure reaches the
# account and the last line below.
if up; then
  # What `up` answered and nothing more: the read below judges each service.
  ok "compose's wait ended without a failure"
  # Before nginx is recreated, so a run this read fails leaves nginx on the configuration it had,
  # unless the start recreated it.
  step "Every service's state"
  read_rc=0
  read_states || read_rc=$?
  if (( read_rc == 0 )); then
    ok "every service is running and healthy"
    # A mounted configuration loads only as nginx starts, so it is tested in the running container
    # first, where a refusal stops nothing.
    step "nginx's configuration"
    failure="nginx did not take this checkout's configuration and still runs the one it had"
    way_back="$BY_HAND"
    if ! quietly docker compose exec -T nginx nginx -t; then
      warn "nginx -t did not pass this checkout's nginx/, its own account above. Where nginx refused it, the
checkout still holds the configuration nginx refused, which a restart of nginx, a reboot included,
loads and fails on."
    else
      ok "nginx -t passed it"
      step "Recreating nginx on it"
      failure="nginx did not come up on this checkout's configuration"
      read_rc=3
      if recreate_nginx; then
        ok "compose's wait ended without a failure"
        read_rc=0
        read_states || read_rc=$?
      fi
      if (( read_rc == 0 )); then
        ok "every service is running and healthy"
        step "The frontend's index builds"
        warn_unbuilt_indexes
        # Moved by a healthy verdict alone, so a run ending without one, an interrupt included,
        # leaves the pin on the last build that came up.
        step "Pinning ${tag}"
        pin "$tag" || die "${tag} is live and healthy under this checkout's nginx configuration, but .env could not be
written, its account above, so a later failing run would not name it as the way back. Once the cause is
fixed, deploy it again to pin it:  ./scripts/ops/deploy.sh ${tag}"
        # After the pin, since the look can take minutes and an interrupt in it must not leave the
        # build before pinned under this one.
        step "Two pages, as a visitor opens them"
        warn_unopened_pages
        ok "${tag} is live.${prev:+ The build before it was ${prev}.}"
        exit 0
      fi
      # 3 is the recreation's own failure, whose `failure` above says all there is.
      if (( read_rc < 3 )); then
        read_failure "nginx came up on this checkout's configuration" "$read_rc"
        # nginx has taken the configuration, so the build before runs under it unless the checkout
        # is at fault.
        if ! checkout_at_fault; then way_back=""; fi
      fi
    fi
  else
    read_failure "${tag} came up" "$read_rc"
  fi
fi

show_failure
if checkout_at_fault; then way_back="$BY_HAND"; fi
if [[ "$way_back" == "$BY_HAND" ]] && connector_alone; then way_back="$CONNECTOR_FIRST"; fi
if [[ -n "$way_back" ]]; then die "${failure}. The stack stands as it is. ${way_back}"; fi
# Never to the tag that has just failed.
if [[ -z "$prev" || "$prev" == "$tag" ]]; then
  die "${failure}, and no other build is pinned to go back to, so the stack stands as it is."
fi
# Printed rather than run: after a migration has changed the stored data the build before must never
# start again, and nothing here tells such a deploy from another.
die "${failure}. The stack stands as it is. Unless a migration has changed the stored data for ${tag}, go back to the build pinned before it:  ./scripts/ops/deploy.sh ${prev}"
