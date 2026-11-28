#!/bin/bash
# Cron-Einstieg: Usage-Snapshot + GitHub-Events. Für launchd alle 5 Minuten.
set -u

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:${PATH:-}"

REPO="${AGENT_OPS_REPO:-$(cd "$(dirname "$0")/.." && pwd)}"
cd "$REPO" || exit 0

# 1) Usage (Tokens/Tools/Kosten)
./scripts/usage-snapshot.sh >> /tmp/agent-ops-usage.log 2>&1 || true

# 2) GitHub-Events
SUPABASE_URL="${SUPABASE_URL:-https://bvmvzmbhsceknejytzee.supabase.co}"
SERVICE_KEY="${SUPABASE_SERVICE_KEY:-$(keys get supabase-service 2>/dev/null || true)}"
GH_TOKEN="${GH_TOKEN:-$(keys get github 2>/dev/null || true)}"

if [ -n "$SERVICE_KEY" ] && [ -n "$GH_TOKEN" ]; then
  SUPABASE_URL="$SUPABASE_URL" \
  SUPABASE_SERVICE_KEY="$SERVICE_KEY" \
  GH_LOGIN="unplugnetizen-a11y" \
  GH_REPOS="unplugnetizen-a11y/agent-ops" \
  GH_TOKEN="$GH_TOKEN" \
  node scripts/ingest-github.mjs >> /tmp/agent-ops-ingest.log 2>&1 || true
else
  echo "cron: Supabase- oder GitHub-Key fehlt" >> /tmp/agent-ops-ingest.log
fi
