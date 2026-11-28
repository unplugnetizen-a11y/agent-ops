#!/usr/bin/env bash
# Schreibt einen Usage-Snapshot des lokalen OpenCode-Servers nach Supabase.
# Robust für Cron/Automation: findet den T3-Server-Port selbst.
set -euo pipefail

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:${PATH:-}"

cd "$(dirname "$0")/.."

PORT="$(ps ax -o command | sed -n 's/.*opencode serve --hostname=127\.0\.0\.1 --port=\([0-9][0-9]*\).*/\1/p' | head -1)"
if [ -z "$PORT" ]; then
  echo "usage-snapshot: kein laufender T3-OpenCode-Server gefunden"
  exit 0
fi

PASS="${OPENCODE_PASSWORD:-}"
if [ -z "$PASS" ]; then
  PASS="$(keys get opencode-server 2>/dev/null || true)"
fi
if [ -z "$PASS" ]; then
  echo "usage-snapshot: kein OpenCode-Passwort (OPENCODE_PASSWORD oder keys opencode-server)"
  exit 1
fi

SUPABASE_URL="${SUPABASE_URL:-https://bvmvzmbhsceknejytzee.supabase.co}"
if [ -z "${SUPABASE_SERVICE_KEY:-}" ]; then
  SUPABASE_SERVICE_KEY="$(keys get supabase-service)"
fi

export SUPABASE_URL SUPABASE_SERVICE_KEY
export OPENCODE_URL="http://127.0.0.1:${PORT}"
export OPENCODE_PASSWORD="$PASS"

node scripts/ingest-usage.mjs
