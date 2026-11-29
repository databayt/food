#!/usr/bin/env bash
# Install or update Evolution API on Hetzner twenty-1. Idempotent.
#   infra/evolution/provision.sh            # copy compose, create secrets once, up -d, add Caddy site
# The API key is kept in the macOS Keychain as cf-food-EVOLUTION_API_KEY (created on first run).
set -euo pipefail
cd "$(dirname "$0")"
HOST=root@2.31.202.201; KEY=~/.ssh/hetzner_twenty
ssh_() { ssh -i "$KEY" -o BatchMode=yes "$HOST" "$@"; }
API_KEY=$(security find-generic-password -s cf-food-EVOLUTION_API_KEY -w 2>/dev/null || true)
if [[ -z "$API_KEY" ]]; then
  API_KEY=$(openssl rand -hex 24)
  security add-generic-password -a "$USER" -s cf-food-EVOLUTION_API_KEY -w "$API_KEY" -U
  echo "created Keychain cf-food-EVOLUTION_API_KEY"
fi
ssh_ 'mkdir -p /opt/evolution'
scp -i "$KEY" -q docker-compose.yml "$HOST:/opt/evolution/docker-compose.yml"
# .env: keep an existing DB password; always write the current API key. Value goes over stdin.
printf '%s' "$API_KEY" | ssh_ 'set -e; cd /opt/evolution; umask 077
  K=$(cat); P=$(grep -s ^EVOLUTION_DB_PASSWORD= .env | cut -d= -f2- || true)
  [ -n "$P" ] || P=$(openssl rand -hex 24)
  printf "EVOLUTION_API_KEY=%s\nEVOLUTION_DB_PASSWORD=%s\n" "$K" "$P" > .env
  docker compose pull -q && docker compose up -d'
if ! ssh_ 'grep -q "^evo.databayt.org" /etc/caddy/Caddyfile'; then
  ssh_ 'cat >> /etc/caddy/Caddyfile' < Caddyfile.snippet
  ssh_ 'caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null && systemctl reload caddy'
  echo "added evo.databayt.org to Caddy"
fi
ssh_ 'cd /opt/evolution && docker compose ps --format "{{.Name}} {{.Status}}"'
