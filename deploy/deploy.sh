#!/usr/bin/env sh
# Ship a pushed branch to the VPS and (re)start that environment's backend:
#   deploy/deploy.sh staging    root@<vps>   # origin/main       → /opt/thebingofi-staging
#   deploy/deploy.sh production root@<vps>   # origin/production → /opt/thebingofi
# A running stack is dumped first, so the migrations this deploy runs always have a restore point.
# Files removed from the repo don't linger; deploy/.env on the VPS is kept; the previous tree stays as .prev.
set -eu
usage="usage: deploy/deploy.sh staging|production user@host"
env=${1:?$usage}
host=${2:?$usage}
case $env in
  staging) ref=origin/main dir=/opt/thebingofi-staging project=thebingofi-staging ;;
  production) ref=origin/production dir=/opt/thebingofi project=thebingofi ;;
  *) echo "$usage" >&2; exit 1 ;;
esac
git fetch --quiet origin
echo "$env ← $(git log -1 --format='%h %s' "$ref")"
git archive "$ref" | ssh "$host" "rm -rf $dir.new && mkdir -p $dir.new && tar -x -C $dir.new"
ssh "$host" "set -e
  c() { docker compose -p $project -f deploy/compose.yml \"\$@\"; }
  [ -f $dir/deploy/.env ] && cp -p $dir/deploy/.env $dir.new/deploy/.env
  [ -f $dir.new/deploy/.env ] || { echo 'missing $dir/deploy/.env (copy deploy/.env.example)'; exit 1; }
  if [ -d $dir ] && (cd $dir && c ps --status running --services | grep -qx backup); then
    f=/backups/predeploy-\$(date -u +%Y%m%d-%H%M%S).dump
    (cd $dir && c exec -T backup sh -c \"pg_dump -Fc -f \$f.tmp && mv \$f.tmp \$f\") && echo \"backup \$f\"
  fi
  rm -rf $dir.prev
  [ -d $dir ] && mv $dir $dir.prev
  mv $dir.new $dir
  cd $dir && c up -d --build
  c ps"
