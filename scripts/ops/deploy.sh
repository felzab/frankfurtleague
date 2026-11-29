#!/usr/bin/env bash
#
# SCRIPTS · put one published build live by its tag, and go back to the build before it if it fails.
#
#   ./scripts/ops/deploy.sh                  deploy the build of the checkout's HEAD, sha-<first 7 hex>
#   ./scripts/ops/deploy.sh sha-1a2b3c4      deploy one published build, or go back to one
#   ./scripts/ops/deploy.sh --no-rollback    on a failure, stop and leave the stack as it stands, for a
#                                            build the one before must never run after, such as one
#                                            whose migration has already changed the data; it is
#                                            pinned before it starts, so no later run goes back past it
#   ./scripts/ops/deploy.sh --help
#
# Exit 0 deployed; 1 failed, and the last line says whether the stack went back: once the start has
# begun, every failure, of the start, of the reads after it and of nginx's test and restart, goes
# back to the build before, and a pin that could not be renamed into place after the restart leaves
# the new build live, the last line naming the hand step; 2 refused, a wrong argument, a machine
# that is not Linux, Docker or its Compose plugin not answering, or journald's age limit or
# forwarding set otherwise than docs/ops/runbooks.md section 7, with the stack unchanged; 130
# interrupted, the stack as far as compose took it; 3 or more a step before the start that crashed,
# a HEAD git could not name, a failed pull or a pin it could not write, each leaving the stack
# unchanged and its sentence saying so. A build is pinned as TAG= in the .env beside the compose
# file once it is judged healthy, or as --no-rollback starts it, and compose reads that file for every
# command, so `docker compose ps` and `logs` typed by hand reach the stack, and a later run that fails
# goes back to the build last pinned.

source "$(dirname "${BASH_SOURCE[0]}")/../lib/_lib.sh" || exit 3

# The tag CI pushes a build under: docker/metadata-action's `type=sha`, seven hex digits by default.
TAG_RE='^sha-[0-9a-f]{7}$'

# Above the start period plus three failed probes of the healthcheck timings `docker-compose.yml`
# sets once, in `x-healthcheck-timing`, so a service is judged by its own healthcheck before the
# wait gives up on it.
WAIT_S=180

ROLLBACK=1
tag=""
for arg in "$@"; do
  case "$arg" in
    --no-rollback) ROLLBACK=0 ;;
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

# The build last pinned, by this script or by docs/ops/runbooks.md section 1's hand step. A first run
# finds none and rolls nothing back: the build it replaces is then the one from before this script,
# which never runs again.
prev=""
if [[ -f .env ]]; then prev="$(sed -n 's/^TAG=//p' .env | tail -n 1)"; fi
# Any other shape was written by hand, and may name images from before this script.
if [[ -n "$prev" && ! "$prev" =~ $TAG_RE ]]; then
  warn ".env pins TAG=${prev}, which is no build's tag, so no build is pinned to go back to."
  prev=""
fi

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

# Through a second file and a rename, so the pin is never half written. The file is written before the start, where a
# full disk or a permission leaves the stack unchanged, so only the rename is left once the build is live.
# It keeps the running .env's `RESTORE_HOLD` lines, where a restore holds the frontend's background
# passes (docs/ops/runbooks.md section 2), so a deploy during a restore never lifts the hold.
stage_pin() {
  local hold=""
  if [[ -f .env ]]; then hold="$(sed -n '/^RESTORE_HOLD=/p' .env)" || return 1; fi
  { printf 'TAG=%s\n' "$1"; if [[ -n "$hold" ]]; then printf '%s\n' "$hold"; fi; } > .env.next
}
pin() { mv -f .env.next .env; }

# Every service the compose file defines that is not running and healthy, into FAILING, a health of
# `starting` included. `up --wait` judges each service once, so one can turn unhealthy while it waits
# on another, and some Compose releases answer 0 at the timeout with one still starting. `ps` without
# `--all` lists the project's running containers alone, never a one-off container `docker compose
# run` left, which `--all` lists under its service's name. Answers 0 for none, 1 for some, and 2
# where compose could not answer either read or named no service, which would read as none failing.
FAILING=()
read_states() {
  local defined listed service state health
  local -i services=0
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
    services+=1
    if [[ -n "${other[$service]-}" || -z "${running[$service]-}" ]]; then FAILING+=("$service"); fi
  done <<<"$defined"
  (( services )) || return 2
  (( ${#FAILING[@]} == 0 ))
}

# The services' own healthchecks decide, and their last lines say why. Each read is an account of a
# failure already decided, so one compose cannot give is shown and passed: ending the run there would
# leave the stack where it stands rather than going back.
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

# The checks below report on a build already judged live, so each warns and none ends the run.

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

# Each secret file's owner, group and mode against docs/ops/spec.md section 1.2's table, read from the
# spec itself so that no copy of the table can part from it. Compose mounts the host file as it is,
# so a file readable beyond its holders boots normally and nothing else reports it. `stat` reads the
# inode alone, which secrets/, listable by every user, gives the deploying user without sudo.
SPEC=docs/ops/spec.md
# A row as `| files | owner | mode |`, each file a name of lower-case letters, digits and underscores.
SECRET_ROW_RE='^\|([^|]*)\|[[:space:]]*(uid and gid ([0-9]+)|root, group ([0-9]+))[^|]*\|[^0-9|]*([0-7]{3,4})[^0-9|]*\|$'
SECRET_NAME_RE='[a-z][a-z0-9_]*'
warn_secret_modes() {
  local line cells name want have listing
  local -i in_section=0 rows=0 listed=1
  local -a wrong=() unnamed=()
  local -A named=()
  if [[ -r "$SPEC" ]]; then
    while IFS= read -r line || [[ -n "$line" ]]; do
      if [[ "$line" == '### '* ]]; then
        in_section=0
        if [[ "$line" == '### 1.2 '* ]]; then in_section=1; fi
        continue
      fi
      if (( ! in_section )) || [[ ! "$line" =~ $SECRET_ROW_RE ]]; then continue; fi
      rows+=1
      cells="${BASH_REMATCH[1]}"
      # "uid and gid N" is N for both, and "root, group N" uid 0.
      if [[ -n "${BASH_REMATCH[3]}" ]]; then
        want="${BASH_REMATCH[3]}:${BASH_REMATCH[3]} ${BASH_REMATCH[5]}"
      else
        want="0:${BASH_REMATCH[4]} ${BASH_REMATCH[5]}"
      fi
      while [[ "$cells" =~ $SECRET_NAME_RE ]]; do
        name="${BASH_REMATCH[0]}"
        cells="${cells#*"$name"}"
        named[$name]=1
        # stat's own reason, past its last colon: a secrets/ this user cannot search fails stat as an
        # absent file does, and writing such a file again by section 16 replaces one that is there.
        if ! have="$(stat -L -c '%u:%g %a' "secrets/${name}" 2>&1)"; then
          wrong+=("secrets/${name}: ${have##*: }, where the table names ${want}
  missing: docs/ops/runbooks.md section 16 writes it; permission denied:  sudo chmod o+rx secrets")
        elif [[ "$have" != "$want" ]]; then
          wrong+=("secrets/${name}: ${have}, where the table names ${want}
  sudo chown ${want% *} secrets/${name} && sudo chmod ${want#* } secrets/${name}")
        fi
      done
    done < "$SPEC"
  fi
  if (( ! rows )); then
    warn "${SPEC} holds no row of section 1.2's table of secret files this deploy can read, so no secret
file's owner, group and mode was checked."
    return 0
  fi
  # A secret added to the compose file without its row would otherwise pass every deploy unchecked.
  # ls rather than a glob, which a secrets/ this user can search but not read leaves unexpanded, as if
  # the folder held nothing; -A lists a dotfile too, such as an editor's copy of a secret.
  if ! listing="$(ls -A secrets 2>&1)"; then
    listed=0
    warn "secrets/ could not be listed: ${listing##*: }. So no file that no row of ${SPEC} section 1.2's
table names was looked for. Let every user list it:  sudo chmod o+rx secrets"
  else
    while IFS= read -r name; do
      if [[ -n "$name" && -z "${named[$name]-}" ]]; then unnamed+=("secrets/${name}"); fi
    done <<<"$listing"
  fi
  if (( ${#wrong[@]} )); then
    warn "a secret file differs from ${SPEC} section 1.2's table, as owner:group mode. Each line names the
file, then how to set it as the table names:
${wrong[*]}"
  fi
  if (( ${#unnamed[@]} )); then
    warn "no row of ${SPEC} section 1.2's table names these files, so their owner, group and mode were not
checked. A secret the compose file mounts takes its row there:
${unnamed[*]}"
  fi
  if (( listed && ! ${#wrong[@]} && ! ${#unnamed[@]} )); then
    ok "every secret file has the owner, group and mode ${SPEC} section 1.2 names"
  fi
}

# Moved by a healthy verdict alone, so a run ending without one, an interrupt included, leaves it on
# the last build that came up. --no-rollback's build retires the one before as it starts.
stage_pin "$tag" || crash "the .env could not be written, so ${tag} was not started. The stack has not changed."
if (( ! ROLLBACK )); then
  pin || crash "the .env could not be written, so ${tag} was not started. The stack has not changed."
fi
step "Starting ${tag}"
failure="${tag} did not come up"
# Where the frontend's log is read from, as Docker's `--since` takes a Unix timestamp:
# seconds[.nanoseconds], a point whatever separator the locale gives the clock.
STARTED="${EPOCHREALTIME/,/.}"
# From here every failure before the pin goes back, so each step runs as a condition and none ends the run.
if up; then
  # What `up` answered and nothing more: the read below judges each service.
  ok "compose's wait ended without a failure"
  # Before nginx is restarted, so a run this read fails goes back with nginx on the configuration it had.
  step "Every service's state"
  read_rc=0
  read_states || read_rc=$?
  if (( read_rc == 0 )); then
    ok "every service is running and healthy"
    # A mounted configuration loads only when nginx starts. Tested first in the running container, so a
    # refused one is named by nginx -t and the nginx serving is never stopped for it.
    step "nginx's configuration"
    failure="nginx did not take this checkout's configuration and still runs the one it had"
    if ! quietly docker compose exec -T nginx nginx -t; then
      # Going back moves the images alone, and nginx reads the checkout's files at any restart.
      warn "nginx -t did not pass this checkout's nginx/, its own account above. Where nginx refused it, the
checkout still holds the configuration nginx refused, which a restart of nginx, a reboot included,
loads and fails on. Pull a commit whose configuration nginx takes and deploy it."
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
        step "The frontend's index builds and the secret files"
        warn_unbuilt_indexes
        warn_secret_modes
        if (( ROLLBACK )); then
          step "Pinning ${tag}"
          # Not gone back: the build is live and whole under the configuration nginx has just loaded, which going
          # back would leave the build before it to run under.
          pin || die "${tag} is live and healthy under this checkout's nginx configuration, but the pin could not be
renamed into .env, which still pins ${prev:-no build}, the build a later failing run would go back to. Pin ${tag}
by hand from the file staged for it:  mv -f .env.next .env"
        fi
        ok "${tag} is live.${prev:+ The build before it was ${prev}.}"
        exit 0
      fi
      # 3 is the restart's own failure, whose `failure` above says all there is.
      if (( read_rc < 3 )); then read_failure "nginx came up on this checkout's configuration" "$read_rc"; fi
    fi
  else
    read_failure "${tag} came up" "$read_rc"
  fi
fi

show_failure
if (( ! ROLLBACK )); then
  die "${failure}. --no-rollback leaves the stack as it stands, .env pinning ${tag}.${prev:+
The build before it was ${prev}.}"
fi
# Never to the tag that has just failed.
if [[ -z "$prev" || "$prev" == "$tag" ]]; then
  die "${failure}, and no other build is pinned to go back to, so the stack stands as it is."
fi

# The images alone go back: the checkout's compose file and nginx's configuration stay as pulled.
# nginx is not restarted again, so it runs the configuration it had before this run unless the start
# above recreated it or the run restarted it on this checkout's, which the failure then names.
step "Going back to ${prev}"
export TAG="$prev"
back_rc=1
if up; then
  back_rc=0
  read_states || back_rc=$?
fi
if (( back_rc == 0 )); then
  die "${failure}, so the stack went back to ${prev}, which is live."
fi
show_failure
# `up` answered 0 and nothing read the services after it, so the build is neither live nor down.
if (( back_rc == 2 )); then
  die "${failure}, so the stack went back to ${prev}, but compose could not read each service's state after it. .env pins ${prev}."
fi
die "${failure}, and ${prev} did not come up either when the stack went back to it. .env pins ${prev}."
