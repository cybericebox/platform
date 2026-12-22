#!/usr/bin/env bash
# The stack the contract tests run against: a throwaway Postgres in Docker and the backend of ../backend (or CONTRACT_BACKEND),
# started on this machine with secrets generated for this run only. No file of ours with secrets is read.
#   scripts/contract-stack.sh up     builds and starts it; prints the file with the settings of the run
#   scripts/contract-stack.sh down   stops everything it started and removes its folder
# The state folder is CONTRACT_STATE (default: a new folder under TMPDIR); "down" needs the same one.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# The checkout may be a worktree: the backend sits beside the main checkout of this repository.
repo="$(dirname "$(git -C "$root" rev-parse --path-format=absolute --git-common-dir)")"
backend="${CONTRACT_BACKEND:-$repo/../backend}"
state="${CONTRACT_STATE:-}"
domain="example.test"
port="${CONTRACT_PORT:-18080}"
name="cib-contract-$$"
heavy=()
command -v heavy >/dev/null 2>&1 && heavy=(heavy --)

up() {
  [ -d "$backend/cmd/daemon" ] || { echo "contract-stack: no backend at $backend (set CONTRACT_BACKEND)" >&2; exit 2; }
  command -v docker >/dev/null || { echo "contract-stack: docker is needed" >&2; exit 2; }
  [ -n "$state" ] || state="$(mktemp -d "${TMPDIR:-/tmp}/cib-contract.XXXXXX")"
  mkdir -p "$state/bin"; chmod 700 "$state"
  echo "$state" > "$state/path"

  rand() { openssl rand -hex "$1"; }
  local pgpass; pgpass="$(rand 16)"
  # An unused local port for Postgres.
  docker run -d --rm --name "$name" -e POSTGRES_PASSWORD="$pgpass" -e POSTGRES_DB=contract -p 127.0.0.1::5432 postgres:18-alpine > /dev/null
  echo "$name" > "$state/container"
  local pgport; pgport="$(docker port "$name" 5432/tcp | head -1 | sed 's/.*://')"
  for _ in $(seq 1 60); do docker exec "$name" pg_isready -U postgres -d contract >/dev/null 2>&1 && break; sleep 1; done

  cat > "$state/backend.env" <<EOF
ENV=development
POSTGRES_HOST=127.0.0.1
POSTGRES_PORT=$pgport
POSTGRES_USER=postgres
POSTGRES_PASSWORD=$pgpass
POSTGRES_DB=contract
POSTGRES_SSL_MODE=disable
SUPPORT_EMAIL=support@$domain
DOMAIN=$domain
SESSION_ENCRYPTION_KEY=$(rand 32)
RENDER_SECRET=$(rand 24)
RECAPTCHA_SECRET=$(rand 8)
JWT_TOKEN_SIGNATURE=$(rand 24)
OAUTH_STATE_SIGNATURE=$(rand 24)
SECRETS_MASTER_KEY=$(rand 32)
HTTP_SERVER_PORT=$port
EOF
  chmod 600 "$state/backend.env"

  echo "contract-stack: building the backend from $backend" >&2
  (cd "$backend" && ${heavy[@]+"${heavy[@]}"} env GOWORK=off go build -o "$state/bin/" ./cmd/daemon ./cmd/seed ./cmd/loadtest-users)

  # The daemon reads the migrations of the checkout it runs in (development mode).
  (cd "$backend" && set -a && . "$state/backend.env" && set +a && exec "$state/bin/daemon") > "$state/daemon.log" 2>&1 &
  echo $! > "$state/daemon.pid"
  for _ in $(seq 1 120); do
    kill -0 "$(cat "$state/daemon.pid")" 2>/dev/null || { echo "contract-stack: the backend stopped; see $state/daemon.log" >&2; tail -20 "$state/daemon.log" >&2; exit 1; }
    curl -s -o /dev/null -m 2 "http://127.0.0.1:$port/" && break
    sleep 1
  done

  (cd "$backend" && set -a && . "$state/backend.env" && set +a \
    && "$state/bin/seed" --infrastructure=false --credentials "$state/seed-creds.txt" > "$state/seed.log" 2>&1 \
    && "$state/bin/loadtest-users" create --run contract --count 5 --manual 0 --out "$state/accounts.json" > "$state/users.log" 2>&1)
  chmod 600 "$state/accounts.json" "$state/seed-creds.txt" 2>/dev/null || true

  local psql=(docker exec -i "$name" psql -U postgres -d contract -At)
  local event; event="$("${psql[@]}" -c "select id || ' ' || tag from events limit 1")"
  local first; first="$(sed -n 's/.*"userId": *"\([^"]*\)".*/\1/p' "$state/accounts.json" | head -1)"
  # The organizer: a platform admin (a super admin needs a second factor) and the owner of the event.
  "${psql[@]}" -c "update users set role='admin', access_version=access_version+1 where id='$first'" > /dev/null
  "${psql[@]}" -c "insert into event_managers(event_id,user_id,role,created_at) values ('${event%% *}','$first',0,now())" > /dev/null

  cat > "$state/contract.env" <<EOF
CONTRACT_API=http://127.0.0.1:$port
CONTRACT_EVENT_ID=${event%% *}
CONTRACT_TAG=${event##* }
CONTRACT_ACCOUNTS=$state/accounts.json
CONTRACT_DB_CONTAINER=$name
CONTRACT_DB_NAME=contract
EOF
  echo "$state/contract.env"
}

down() {
  [ -n "$state" ] || { echo "contract-stack: give CONTRACT_STATE" >&2; exit 2; }
  [ -d "$state" ] || exit 0
  if [ -f "$state/daemon.pid" ]; then kill "$(cat "$state/daemon.pid")" 2>/dev/null || true; fi
  if [ -f "$state/container" ]; then docker rm -f "$(cat "$state/container")" >/dev/null 2>&1 || true; fi
  rm -rf "$state"
}

case "${1:-}" in
  up) up ;;
  down) down ;;
  *) echo "usage: contract-stack.sh up|down" >&2; exit 2 ;;
esac
