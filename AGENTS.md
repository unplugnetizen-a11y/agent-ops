# AGENTS.md

Kurzanleitung für Agenten, die in diesem Repo arbeiten.

## Commands

```bash
npm test            # node:test, muss grün sein
npm run check       # Syntax aller JS-Dateien
npm run dev         # statischer Server auf 127.0.0.1:4174
npm run build       # baut dist/ für Netlify
npm run usage       # Snapshot der OpenCode-Session-Metriken (Env nötig)
./scripts/usage-snapshot.sh   # dasselbe, findet Port/Passwort selbst (Cron)
./scripts/cron.sh             # Usage + GitHub-Events, für launchd alle 5 Min
```

## PR-Regel

`main` ist geschützt: Änderungen laufen über einen Branch + PR, nicht direkt
auf `main`. Der PR braucht grüne CI (`npm test`, `npm run check`).

## Struktur

- `index.html`, `styles.css` – UI, keine Frameworks
- `app.js` – Rendering, Supabase-Client, Realtime
- `lib/stats.js` – **pure** Helfer; hier gehört Logik hin, die Tests braucht
- `lib/config.js` – öffentliche Supabase-Config (publishable Key)
- `scripts/ingest-*.mjs` – schreiben Events in Supabase
- `supabase/migrations/` – Schema, RLS, Realtime
- `test/` – Tests für `lib/stats.js`

## Konventionen

- ES Modules, kein Build-Step, keine neuen Runtime-Dependencies ohne Not.
- Neue Logik in `lib/` + Test in `test/`.
- UI-Texte deutsch, Code/Kommentare englisch oder deutsch – konsistent bleiben.
- Jede Änderung an `lib/stats.js` braucht einen Test.
- Keine Secrets committen. `service_role`/`secret` nur als Env in CI.

## Grenzen

- **Nicht** auf `main` force-pushen.
- **Nicht** `lib/config.js` mit Service-Keys befüllen.
- **Nicht** RLS deaktivieren.
- Keine öffentlichen Schreibrechte auf `events` (nur `select`).
- Keine Änderungen an `occurred_at`-Semantik ohne Migration.

## Definition of Done

1. `npm test` grün
2. `npm run check` grün
3. Bei UI-Änderungen: kurz gegen `npm run dev` geprüft
4. Bei Schema-Änderungen: Migration + RLS + Realtime bedacht
5. PR beschreibt, was sichtbar anders ist
