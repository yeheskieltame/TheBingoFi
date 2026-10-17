#!/usr/bin/env sh
# Prove the newest dump restores: load it into a throwaway Postgres on the VPS and count every table's rows.
#   deploy/restore-test.sh production|staging user@host
# Touches nothing live: the scratch container reads the backups volume read-only and is removed after.
set -eu
usage="usage: deploy/restore-test.sh staging|production user@host"
case ${1:?$usage} in
  staging) project=thebingofi-staging ;;
  production) project=thebingofi ;;
  *) echo "$usage" >&2; exit 1 ;;
esac
ssh "${2:?$usage}" "docker run --rm --memory 256m -e POSTGRES_HOST_AUTH_METHOD=trust \
  -v ${project}_pg_backups:/backups:ro postgres:17-alpine sh -c '
  f=\$(ls -t /backups/*.dump | head -1); echo \"restoring \$f\"
  docker-entrypoint.sh postgres >/dev/null 2>&1 &
  # The init-time server listens on the socket only, so TCP readiness means the real one is up.
  until pg_isready -q -h 127.0.0.1 -U postgres; do sleep 1; done
  pg_restore --no-owner -h 127.0.0.1 -U postgres -d postgres \"\$f\"
  for t in \$(psql -h 127.0.0.1 -U postgres -Atc \"select tablename from pg_tables where schemaname = '\\''public'\\'' order by 1\"); do
    echo \"\$t \$(psql -h 127.0.0.1 -U postgres -Atc \"select count(*) from \$t\")\"
  done'"
