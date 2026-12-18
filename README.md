# Agent Ops

Ein kleines, ehrliches Cockpit für Agenten-Arbeit: **Sessions, Commits, Pull Requests, Deployments** – live aus Supabase, gehostet auf Netlify (mit GitHub-Pages-Fallback).

![Status](https://img.shields.io/badge/status-MVP-c6ff5e)

## Was es zeigt

- **Scope:** Zeitraum (24 h / 7 Tage / Alles) und Repository (Header-Select oder Klick auf ein Repo)
  wirken auf das ganze Dashboard; alle Events werden paginiert geladen (kein 300er-Limit)
- **KPIs mit Trend:** Events, Commits, gemergte PRs, CI-Erfolgsquote, aktive Repos, letztes Event –
  inkl. Veränderung zur Vorperiode (24 h/7 d); klickbare Karten filtern die Timeline
- **Aktivitäts-Chart** je Zeitraum (24 h stündlich, 7 Tage täglich, gesamt täglich/wöchentlich),
  gestapelt nach Commits, PRs, Issues, CI & Deploys
- **PR- & Issue-Fluss:** geöffnet/gemergt/offen, Merge-Quote, Median-Merge-Dauer, Ø, P90 und
  schnellster Merge – Zeitfenster werden über die volle Historie gepaart
- **Letzte Merges:** die neuesten gemergten PRs mit Titel, Repo, Merge-Dauer und Link
- **Wann passiert's?:** Heatmap Wochentag × 3-Stunden-Slot mit aktivstem Zeitfenster
- **CI & Deploys:** Läufe, Erfolgsquote, Median-Dauer, Deploys und Aufschlüsselung nach Workflow
- **Nach Typ & Repositories:** Anteile und Kennzahlen pro Repository
- **Timeline:** tagesweise gruppiert, Quick-Filter (Alle, PRs, Merges, Commits, Issues, CI & Deploys),
  Suche, Quellen-/Status-Filter, Zurücksetzen
- **Verbrauch:** Tokens, Cache-Quote, Tools, Sessions, Kosten, Modell-Anteile
- Live-Updates via Supabase Realtime, Realtime-Insert ohne Deckel

## Architektur

```
GitHub API ─┐
            ├─→ scripts/ingest-*.mjs ─→ Supabase (events) ─→ statisches Frontend (Netlify)
Agent ──────┘                                   │
                                                └─→ Realtime → Browser
```

- **Frontend**: reines HTML/CSS/ESM, kein Build, kein Framework
- **Daten**: Supabase Postgres, RLS: öffentlich lesbar, Schreiben nur `service_role`
- **Ingestion**: GitHub Actions (alle 15 Min) + lokales CLI für Agenten-Events
- **Hosting**: Netlify, statisch

## Lokal starten

```bash
npm test          # node --test
npm run check     # Syntaxprüfung
npm run dev       # http://127.0.0.1:4174
```

`lib/config.js` enthält URL und **publishable** Key. Das ist beabsichtigt:
Der Key ist öffentlich und nur durch RLS geschützt. Niemals `service_role`/`secret` dort einsetzen.

## Events schreiben

```bash
export SUPABASE_URL="https://<ref>.supabase.co"
export SUPABASE_SERVICE_KEY="$(keys get supabase-service)"

node scripts/ingest-event.mjs \
  --source agent --type session --title "Agent Ops gebaut" \
  --repo agent-ops --status ok --duration 540000
```

GitHub-Events:

```bash
GH_LOGIN=unplugnetizen-a11y node scripts/ingest-github.mjs
```

## Metriken (Tokens, Tools, Kosten)

Der lokale OpenCode-Server liefert Session-Statistiken. Ein Snapshot landet in
`usage_snapshots`; das Dashboard zeigt Tokens, Cache-Reads, Tool-Erfolgsquote,
Sessions und Kosten.

```bash
export SUPABASE_URL="https://<ref>.supabase.co"
export SUPABASE_SERVICE_KEY="$(keys get supabase-service)"
export OPENCODE_URL="http://127.0.0.1:<port>"
export OPENCODE_PASSWORD="..."

npm run usage
```

Automatisch: der launchd-Agent `com.agentops.cron` ruft `scripts/cron.sh`
alle 5 Minuten auf (Usage + GitHub). Das Frontend lädt zusätzlich jede
Minute nach, falls Realtime einmal aussetzt.

## PR-Flow

1. Branch anlegen (nie direkt auf `main`)
2. `npm test` + `npm run check`
3. PR gegen `main` mit ausgefülltem Template
4. CI muss grün sein
5. Merge (Squash) erst danach

Branch Protection ist aktiv: `main` ist geschützt (PR Pflicht, Check `test`
Pflicht, keine Force-Pushes, keine Löschung). Das Repo ist öffentlich, damit
GitHub Free diese Regeln erlaubt.

## Datenmodell

`public.events`

| Spalte | Typ | Bedeutung |
|---|---|---|
| `id` | bigint | PK |
| `external_id` | text unique | Dedupe (z. B. `gh:123`) |
| `occurred_at` | timestamptz | wann es passierte |
| `source` | text | `github`, `agent`, `deploy`, `system` |
| `type` | text | `commit`, `pr`, `session`, `deploy`, … |
| `repo` | text | Repository |
| `title` | text | was passiert ist |
| `status` | text | `ok`, `running`, `failed`, `info` |
| `duration_ms` | integer | Dauer, falls bekannt |
| `url` | text | Link zum Beleg |
| `meta` | jsonb | Rohdaten |

## Deployment

Ein Merge auf `main` deployt automatisch über zwei Wege:

- **Netlify** (Workflow **Deploy**): `npm run build` erzeugt `dist/`, danach deployt die Netlify CLI nach Production.
  -> https://agent-ops-62d20a.netlify.app/
  Hinweis: Ist das Netlify-Credit-Kontingent aufgebraucht, blockiert Netlify neue Deploys
  (`Account credit usage exceeded`). Dann bleibt der letzte Netlify-Stand stehen, bis Credits
  ergänzt sind.
- **GitHub Pages** (Workflow **Deploy Pages**, Fallback): deployt `dist/` nach
  https://unplugnetizen-a11y.github.io/agent-ops/ und funktioniert unabhängig vom Netlify-Kontingent.

Benötigte GitHub-Secrets:

- `NETLIFY_AUTH_TOKEN`
- `NETLIFY_SITE_ID`

Manuell (falls nötig):
```bash
npm run build
netlify deploy --dir=dist --prod
```

Für die Ingestion zusätzlich als GitHub-Secrets:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_KEY` (niemals im Frontend)

## Grenzen

- Dashboard ist öffentlich lesbar (RLS `select true`); keine Auth im MVP.
- GitHub-Ingestion liest öffentliche Events; private Repo-Aktivität erscheint nur, wenn sie öffentlich ist.
- GitHub liefert bei PullRequestEvents in der Events-API keinen Titel und keine HTML-URL –
  `ingest-github.mjs` lädt die PR-Details deshalb pro PR nach (ein API-Call pro PR und Lauf).
