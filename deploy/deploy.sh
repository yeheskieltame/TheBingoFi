#!/usr/bin/env sh
# Ship the committed tree to the VPS and (re)start the backend: deploy/deploy.sh root@<vps>
# Files removed from the repo don't linger; deploy/.env on the VPS is kept; the previous tree stays as .prev.
set -eu
host=${1:?usage: deploy/deploy.sh user@host}
dir=/opt/thebingofi
git archive HEAD | ssh "$host" "rm -rf $dir.new && mkdir -p $dir.new && tar -x -C $dir.new"
ssh "$host" "set -e
  [ -f $dir/deploy/.env ] && cp -p $dir/deploy/.env $dir.new/deploy/.env
  [ -f $dir.new/deploy/.env ] || { echo 'missing $dir/deploy/.env (copy deploy/.env.example)'; exit 1; }
  rm -rf $dir.prev
  [ -d $dir ] && mv $dir $dir.prev
  mv $dir.new $dir
  cd $dir && docker compose -f deploy/compose.yml up -d --build
  docker compose -f deploy/compose.yml ps"
