#!/usr/bin/env bash
#
# SCRIPTS · put one published build live by its tag.
#
#   ./scripts/ops/deploy.sh                  deploy the build of the checkout's HEAD, sha-<first 7 hex>
#   ./scripts/ops/deploy.sh sha-1a2b3c4      deploy one published build, or go back to one
#   ./scripts/ops/deploy.sh --help
#
# Exit 0 deployed; 1 failed, the stack left as it stands: once the start has begun, every failure, of
# the start, of the reads after it and of nginx's test and restart, prints each service's account, and
# the last line names the way back: where nginx refused the configuration, did not come up after its
# restart, or a state read finds it or the connector failing with the frontend and the backend
# healthy, the start's included, docs/ops/runbooks.md section 1, Going back by hand, after the token
# file's row of docs/ops/spec.md section 3 where the connector fails without nginx, and otherwise
# the command that deploys the build pinned before, never to be run after a deploy whose migration
# has changed the stored data; a pin that could not be written after the restart leaves the new build
# live, the last line naming the run that pins it; 2 refused, a wrong argument, a machine that is not
# Linux, Docker or its Compose plugin not answering, or journald's age limit or forwarding set
# otherwise than docs/ops/runbooks.md section 7, with the stack unchanged; 130 interrupted, the stack
# as far as compose took it; 3 or more a step before the start that crashed, a HEAD git could not
# name or a failed pull, each leaving the stack unchanged and its sentence saying so. A build is
# pinned as TAG= in the .env beside the compose file once it is judged healthy, and compose reads
# that file for every command, so `docker compose ps` and `logs` typed by hand reach the stack.

source "$(dirname "${BASH_SOURCE[0]}")/../lib/_lib.sh" || exit 3

# The tag CI pushes a build under: docker/metadata-action's `type=sha`, seven hex digits by default.
TAG_RE='^sha-[0-9a-f]{7}$'

# Above the start period plus three failed probes of the healthcheck timings `docker-compose.yml`
# sets once, in `x-healthcheck-timing`, so a service is judged by its own healthcheck before the
# wait gives up on it.
WAIT_S=180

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

# The privacy notice gives the server's log lines nine days, which rest on journald's settings on this
# host, docs/ops/runbooks.md section 7's drop-ins. Each value is the last assignment of its key in the
# merged configuration, as journald reads its drop-ins in file-name order after the main file. Each is
# compared as section 7 spells it, since no systemd command prints the values journald parsed, so an
# equal value spelled otherwise, `false` for `no` or `8d 12h` for `204h`, is refused. A read that
# fails refuses nothing: a check that cannot read must not stop every deploy, a security release's
# among them.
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
  warn "systemd-analyze could not read journald's configuration, its own account above, so the journal's
age limit was not checked against docs/ops/runbooks.md section 7. The deploy goes on."
fi

# The build last pinned, the way back a failing run names unless the checkout is at fault; a first run finds none.
prev=""
if [[ -f .env ]]; then prev="$(sed -n 's/^TAG=//p' .env | tail -n 1)"; fi

# Every compose call below takes the tag from here, over any TAG the operator's shell exports.
export TAG="$tag"

# Before the pull, whose images no container references yet: `-a` removes every image but those a
# container references, so this keeps the running build. The one this run replaces then stays on
# this host until the next deploy, and going back to it by hand needs no registry.
step "Images nothing runs"
if quietly docker image prune -af; then ok "removed"; else warn "the prune failed, and its account is above."; fi

# `missing`: an image already on this host is taken as it is. A sha- tag names one commit's build as
# the publish job pushed it, though whoever can push to the repository can push another image over
# it, and the edge's images are pinned by digest.
step "Pulling every image ${tag} runs with"
quietly docker compose pull --policy missing \
  || crash "the pull failed, and compose's own account is above: a tag CI never pushed, the registry, or this
host's network. The stack has not changed."
ok "every image is on this host"

# It keeps the running .env's `RESTORE_HOLD` lines, where a restore holds the frontend's background
# passes (docs/ops/runbooks.md section 2), so a deploy during a restore never lifts the hold.
pin() {
  local hold=""
  if [[ -f .env ]]; then hold="$(sed -n '/^RESTORE_HOLD=/p' .env)" || return 1; fi
  # Renamed over .env whole, so a write that fails, on a full disk say, leaves the last pin and its hold.
  { printf 'TAG=%s\n' "$1"; if [[ -n "$hold" ]]; then printf '%s\n' "$hold"; fi; } > .env.next && mv -f .env.next .env
}

# Every service the compose file defines that is not running and healthy, into FAILING, a health of
# `starting` included. `up --wait` judges each service once, so one can turn unhealthy while it waits
# on another, and Compose 2.40.3 on the server answered 0 at the timeout with one still starting.
# `ps` without `--all` lists the project's running containers alone, never a one-off container
# `docker compose run` left, which `--all` lists under its service's name. Answers 0 for none, 1 for
# some, and 2 where compose could not answer either read, which would read as none failing.
FAILING=()
read_states() {
  local defined listed service state health
  local -A running=() other=()
  FAILING=()
  defined="$(docker compose config --services)" || return 2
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

# Whether nginx or the connector fails alone, each run as the checkout sets it whatever the tag; each
# starts only once the frontend and the backend are healthy, so a failure beside them says nothing.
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

# The services' own healthchecks decide, and their last lines say why. Each read is an account of a
# failure already decided, so one compose cannot give is shown and passed: ending the run there would
# lose the last line, which names the way back.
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
# healthcheck judges whether it serves under it, read by the wait and by the state read after it.
# `--no-deps`, since the services it waits on have just been judged. Visitors meet Cloudflare's error
# page for the second or two nginx is down, longer by any request it is still answering as it stops,
# up to the stop_grace_period docker-compose.yml gives it.
restart_nginx() { quietly docker compose up -d --wait --wait-timeout "$WAIT_S" --no-deps --force-recreate nginx; }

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

# The check below reports on a build already judged live, so it warns and never ends the run.

# The frontend serves over an index of the sign-in store it could not build, logging an
# `auth.index_unbuilt` line for each, which only a reader of its log sees. Read from this run's start,
# so a frontend this run did not boot repeats nothing. Its builds start as it boots, and a store's
# refusal answers within moments, so by now its lines are logged; a build the store left unanswered
# is built again on its own once the store answers, and logs again if it fails.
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

step "Starting ${tag}"
failure="${tag} did not come up"
way_back=""
# The way back wherever the checkout is at fault: nginx reads its files at any start, and the
# connector runs the image its compose file pins, so a deploy of an earlier build meets them again.
BY_HAND="Pull a commit whose configuration nginx and the connector take and deploy it, as docs/ops/runbooks.md section 1, Going back by hand, says."
CONNECTOR_FIRST="Check the connector's token file first, as docs/ops/spec.md section 3 says where no tunnel registers. Only where its lines above show the pinned image failing: ${BY_HAND}"
# Where the frontend's log is read from, as Docker's `--since` takes a Unix timestamp:
# seconds[.nanoseconds], a point whatever separator the locale gives the clock.
STARTED="${EPOCHREALTIME/,/.}"
# From here each step runs as a condition and none ends the run, so every failure reaches the account
# and the last line below.
if up; then
  # What `up` answered and nothing more: the read below judges each service.
  ok "compose's wait ended without a failure"
  # Before nginx is restarted, so a run this read fails leaves nginx on the configuration it had,
  # unless the start recreated it.
  step "Every service's state"
  read_rc=0
  read_states || read_rc=$?
  if (( read_rc == 0 )); then
    ok "every service is running and healthy"
    # A mounted configuration loads only when nginx starts. Tested first in the running container, so a
    # refused one is named by nginx -t and the nginx serving is never stopped for it.
    step "nginx's configuration"
    failure="nginx did not take this checkout's configuration and still runs the one it had"
    way_back="$BY_HAND"
    if ! quietly docker compose exec -T nginx nginx -t; then
      warn "nginx -t did not pass this checkout's nginx/, its own account above. Where nginx refused it, the
checkout still holds the configuration nginx refused, which a restart of nginx, a reboot included,
loads and fails on."
    else
      ok "nginx -t passed it"
      step "Restarting nginx on it"
      failure="nginx did not come up on this checkout's configuration"
      read_rc=3
      if restart_nginx; then
        ok "compose's wait ended without a failure"
        read_rc=0
        read_states || read_rc=$?
      fi
      if (( read_rc == 0 )); then
        ok "every service is running and healthy"
        step "The frontend's index builds"
        warn_unbuilt_indexes
        # Moved by a healthy verdict alone, so a run ending without one, an interrupt included, leaves it
        # on the last build that came up.
        step "Pinning ${tag}"
        pin "$tag" || die "${tag} is live and healthy under this checkout's nginx configuration, but .env could not be
written, its account above, so a later failing run would not name it as the way back. Once the cause is
fixed, deploy it again to pin it:  ./scripts/ops/deploy.sh ${tag}"
        ok "${tag} is live.${prev:+ The build before it was ${prev}.}"
        exit 0
      fi
      # 3 is the restart's own failure, whose `failure` above says all there is.
      if (( read_rc < 3 )); then
        read_failure "nginx came up on this checkout's configuration" "$read_rc"
        # nginx has taken the configuration, so unless the checkout is at fault the build before runs under it.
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
