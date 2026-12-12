#!/bin/sh
# Rehearse only in a new, network-isolated container using an already available image.
set -eu
if [ "${1:-}" = --local ]; then
  bin=${2:?Specify the directory containing the mysqld and mysql binaries}
  [ -x "$bin/mysqld" ] && [ -x "$bin/mysql" ] || exit 2
  dir=$(mktemp -d "${TMPDIR:-/tmp}/pt-dual.XXXXXXXX")
  # Use a short Unix socket path even on macOS. Never use the default socket.
  socket="$dir/m.sock"
  server_pid=''
  cleanup() {
    if [ -n "$server_pid" ]; then kill "$server_pid" 2>/dev/null || true; wait "$server_pid" 2>/dev/null || true; fi
    rm -rf -- "$dir"
  }
  trap cleanup EXIT
  "$bin/mysqld" --no-defaults --initialize-insecure --datadir="$dir/data" --log-error="$dir/init.log"
  "$bin/mysqld" --no-defaults --datadir="$dir/data" --socket="$socket" --skip-networking --mysqlx=OFF \
    --pid-file="$dir/mysql.pid" --skip-log-bin --log-error="$dir/server.log" &
  server_pid=$!
  for attempt in $(seq 1 90); do
    if [ -S "$socket" ] && "$bin/mysqladmin" --no-defaults --socket="$socket" -uroot ping >/dev/null 2>&1; then break; fi
    kill -0 "$server_pid" 2>/dev/null || exit 1
    sleep 1
  done
  [ -S "$socket" ] || exit 1
  run_fixture() { PATH="$bin:$PATH" MYSQL_UNIX_PORT="$socket" MYSQL_TEST_LOGIN_FILE="$dir/no-login" sh -s; }
else
  image=${1:-mysql:8.0.46}
  case "$image" in mysql:8.0.*) ;; *) echo 'Specify a locally cached official MySQL 8.0 version' >&2; exit 2;; esac
  name=pt-rotation-fixture-$$
  docker run --pull=never --detach --name "$name" --network none --tmpfs /var/lib/mysql \
    -e MYSQL_ALLOW_EMPTY_PASSWORD=yes "$image" >/dev/null
  trap 'docker rm -f "$name" >/dev/null' EXIT
  run_fixture() { docker exec -i "$name" sh -s; }
fi
run_fixture <<'CHECK'
set -eu
# The official entrypoint can start a temporary initialization server first.
if [ -z "${MYSQL_UNIX_PORT:-}" ]; then
 for attempt in $(seq 1 120); do
  if [ "$(cat /proc/1/comm)" = mysqld ] && mysqladmin --protocol=socket -uroot ping >/dev/null 2>&1; then break; fi
  sleep 1
 done
fi
root_sql() { mysql --no-defaults --protocol=socket -uroot --batch --skip-column-names; }
fresh() { MYSQL_PWD="$2" mysql --no-defaults --protocol=socket -u"$1" --batch -e 'SELECT 1' >/dev/null 2>&1; }
random_hex() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }
printf 'SELECT VERSION();\n' | root_sql
for account in synthetic_main synthetic_clinical; do
  before=$(random_hex)
  after=$(random_hex)
  # Suppress SQL client errors because diagnostics can quote a failed statement.
  printf "CREATE USER '%s'@'%%' IDENTIFIED BY '%s';\n" "$account" "$before" | root_sql >/dev/null 2>&1
  fresh "$account" "$before"
  printf "ALTER USER '%s'@'%%' IDENTIFIED BY '%s' RETAIN CURRENT PASSWORD;\n" "$account" "$after" | root_sql >/dev/null 2>&1
  fresh "$account" "$before"
  fresh "$account" "$after"
  printf "ALTER USER '%s'@'%%' DISCARD OLD PASSWORD;\n" "$account" | root_sql >/dev/null 2>&1
  fresh "$account" "$after"
  if fresh "$account" "$before"; then exit 1; fi
done
echo 'Both synthetic accounts passed overlap, fallback, new login and retirement checks'
CHECK
