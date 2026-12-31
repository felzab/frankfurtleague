#!/usr/bin/env bash
#
# Raises the end-to-end stack (docker-compose.e2e.yml) with keys of its own and the made-up league in it.
#
#   ./scripts/ops/e2e_stack.sh [--build]  new keys, an empty stack and mail sink, with --build its images built from
#                                         source, then the database and the backend waited for, the made-up league
#                                         loaded (scripts/ops/made_up_seed.sh), and the rest started
#   ./scripts/ops/e2e_stack.sh --help
#
# With STUBPUNCH_URL and STUBPUNCH_KEY_FILE set, the site sells its matches through the StubPunch at
# that address, as the frontend's container reaches it, by the website key that file holds. One
# running on this computer answers to its own name alone, so a proxy naming it stands between.
#
# Without --build, the images are the ones docker-compose.e2e.yml names, and no image is built.
#
# Exit codes:
#   0          up
#   1          something to correct, the seed's among them, and any failure of the build or of a start that waits,
#              Compose answering a service that never came up healthy and its own error alike
#   2          refused, the seed's refusal among them
#   130        interrupted
#   3 or more  a step that crashed, the seed's own status kept where it is 3 or more

source "$(dirname "${BASH_SOURCE[0]}")/../lib/_lib.sh" || exit 3

BUILD=0
for arg in "$@"; do
  case "$arg" in
    --build) BUILD=1 ;;
    --help|-h) usage ;;
    *) refuse "Unknown option: ${arg}. Try --help." ;;
  esac
done

# Set whatever the caller's environment says, since the start deletes the volume of the stack these files name, and the
# local stack's holds the developer's database.
export COMPOSE_PATH_SEPARATOR=":"
export COMPOSE_FILE="docker-compose.yml:docker-compose.local.yml:docker-compose.e2e.yml"
# The stack's name as docker-compose.e2e.yml gives it, which a caller's variable or a `.env` would outrank.
export COMPOSE_PROJECT_NAME="frankfurtleague-e2e"
# Compose demands the base file's tag before merging the files that replace its images with this stack's own.
export TAG=e2e

# Everything the stack holds on the host, at the paths docker-compose.e2e.yml names.
E2E_DIR="${REPO_ROOT}/.tmp-e2e"
E2E_KEYS=(auth_secret internal_api_key_base internal_api_key_system internal_api_key_admin)

# Generated on every start rather than copied from `secrets/`, since the stack shares nothing with the local one, and a
# key it held for longer than one run would be a key to keep.
new_key() { # $1 the file
  openssl rand -hex 32 | tr -d '\r\n' > "$1"
}
write_keys() {
  local name=""
  mkdir -p "${E2E_DIR}/secrets"
  for name in "${E2E_KEYS[@]}"; do new_key "${E2E_DIR}/secrets/${name}"; done
  # Empty: without STUBPUNCH_KEY_FILE this stack sells no ticket.
  : > "${E2E_DIR}/secrets/stubpunch_key"
  # Readable by every user, since on Linux a container's own user reads a bind-mounted file by its host mode.
  chmod 644 "${E2E_DIR}/secrets/"*
}

require_docker
require_compose

# First, so every file docker-compose.e2e.yml names exists before compose is asked anything.
step "This run's own keys"
write_keys
ok "generated under .tmp-e2e — none printed, none copied from secrets/"

# Every start from nothing, so no journey reads what an earlier run left: its database and its sign-in store.
step "An empty end-to-end stack"
quietly docker compose down -v --remove-orphans
ok "torn down"

# Emptied, so a code an earlier run filed never reads as current, and made here writable by every user, since the
# engine would make a bind-mount source root's and the frontend writes as `nextjs`.
step "Where the frontend writes the mail it does not send"
rm -rf "${E2E_DIR:?}/mail"
mkdir -p "${E2E_DIR}/mail"
chmod 777 "${E2E_DIR}/mail"
ok "emptied — this run's withheld mail lands in .tmp-e2e/mail"

if (( BUILD )); then
  step "Building images from source"
  docker compose build || die "the image build failed; its own output is above."
  ok "images built"
fi

# After the backend's boot, which gives every collection its indexes, so each insert meets them as it lands.
step "The database and the backend, healthy"
quietly docker compose up -d --no-build --wait --wait-timeout 180 mongo backend \
  || die "the database and the backend did not both come up healthy; compose's own account is above."
ok "database and backend up"

# Before the frontend's start, so no page renders, and no cache keeps, a read of a database still filling.
run_contract --summary \
  "the made-up seed failed, and the lines above name what to correct. The frontend and nginx have not been started." \
  "the made-up seed was refused, and the lines above say why. The frontend and nginx have not been started." \
  "${REPO_ROOT}/scripts/ops/made_up_seed.sh"

step "The rest of the stack"
quietly docker compose up -d --no-build --remove-orphans --wait --wait-timeout 240 \
  || die "the stack came up unhealthy; compose's own account is above."
ok "every service is healthy"

step "The pages a deploy looks at"
missing="$(pages_not_whole http://localhost:3000)"
[[ -z "$missing" ]] || die "not opened whole, as scripts/lib/_lib.sh :: pages_not_whole judges it:
${missing}
Mend the page, or the words that function looks for where the page was reworded."
ok "each opens whole"
