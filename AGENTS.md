# Darts App — Agent Instructions

This repo is the darts scoring/practice app (Go backend + static frontend). Keep this file up to date when you change architecture, workflows, commands, or important conventions.

## What this app is
- Darts game tracker/practice tool: X01, Cricket, Around-the-World (ATW), Bob's 27 doubles drill, practice drills, matches/tournaments, player profiles/stats.
- Backend is the source of truth for game logic/scoring/stats; frontend renders state from the API.

## Repo layout
- `backend/` — Go API/server (Chi router, SQLite via `modernc.org/sqlite`).
  - `main.go` — server entrypoint; serves API on `:8080` (see `DARTS_DB_PATH`, default/local DB handling in code).
  - `api/routes.go` — HTTP routes.
  - `handlers/` — HTTP handlers (games, matches, practice/ATW, profiles, stats, tournaments, opponents).
  - `engine/` — core game logic (x01, cricket, atw, match/tournament, stats/advice). Has tests.
  - `db/` — schema/models/queries (`schema.sql`).
- `frontend/` — UI.
  - `static/` — **deployed UI** (vanilla JS/CSS/HTML, PWA assets). `frontend/Dockerfile` copies `static/` into nginx and proxies `/api` to backend. **Edit this for production UI changes.**
  - `src/` — React/Vite/TS app (exists, but not what the current `frontend/Dockerfile` serves). Only change if explicitly asked or if deployment is switched.
  - `nginx.conf` — nginx template (backend host substituted via `DARTS_BACKEND_HOST`).
- `docker-compose.yml` — local stack (backend `:8080`, frontend `:8081`).
- `k8s/` — app k8s manifests for this repo; cluster ops/config may also be managed in the separate `k8s` config repo.
- `build-push-darts.sh` — build/push helper script; passes the git SHA (or `<sha>-dirty`) as the frontend `DARTS_VERSION` build-arg.

## Local dev / verification
- Backend (preferred checks before/after backend changes):
  - `cd backend && go test ./...`
  - `cd backend && go vet ./...`
  - `cd backend && go build ./...`
- Run locally with Docker Compose:
  - `docker compose up --build -d` (frontend http://localhost:8081, backend http://localhost:8080)
- SQLite DB file (`backend/darts.db*`) may exist locally; do not commit DB changes/artifacts.

## Conventions / gotchas
- Keep game rules/scoring in `backend/engine` (tested) rather than duplicating logic in the frontend.
- When changing API payloads/shape, update backend handler + frontend static app (`frontend/static/app.js`) together.
- ATW drill state includes visit/accuracy stats; practice handlers and static UI both participate. Check `backend/handlers/practice.go`, `backend/engine/atw.go`, and `frontend/static/app.js` for ATW changes.
- Bob's 27 drill: solo run in `backend/engine/bobs27.go` + `backend/handlers/practice_bobs27.go` (`/practice/bobs27`), self-reported hit/miss darts, hard/reverse/even options. Its recent-results rows carry a structured `bob` field (score, hits, darts, per-double tallies) that the stats page reads for the "Bob's 27" card — keep that shape stable.
- Cricket drill (solo, `/practice/cricket` in `backend/handlers/practice.go`): no points — it tracks visits and marks per visit (MPR); the play screen reuses the cricket match board (`cboard`) for input. Its recent-results rows carry a structured `cricket` field (darts, visits, marks, mpr) that feeds the stats page's cricket MPR trend alongside match rows — keep that shape stable.
- 301 drill: solo X01 game from 301 in `backend/handlers/practice_x01.go` (`/practice/x01`), reusing `engine.X01GameState` for scoring/busts; the handler derives visits, busts, 0-score (non-bust) visits, and 3-/1-dart averages from the dart history. Its recent-results rows carry a structured `x01` field (starting, darts, visits, busts, zero_visits, avg3, avg1, cleared) that the stats page reads for the "301" card — keep that shape stable.
- **Undo last dart:** match and practice modes expose undo. Backend: `POST /api/games/{id}/undo`, `POST /api/matches/{id}/undo`, and `POST /api/practice/{checkout|x01|target|atw|cricket|bobs27}/{id}/undo`. Engine undo is in `backend/engine` (`X01/Cricket/Atw/Bobs27`); solo X01/Cricket practice handlers reopen an auto-committed visit when needed so the last dart can be undone. Frontend (`frontend/static/app.js`) shows an "Undo last dart" action during play and, for matches, an explicit "End turn" after the 3rd dart/bust so a mistaken dart can be corrected before commit.
- **Deleting saved results:** the results page detail sheet offers "Delete result" (two-tap confirm). It removes the row from the profile's `recent` list and best-effort deletes the backend record: `DELETE /api/matches/{id}` for match rows (cascades to their games) and `DELETE /api/practice/sessions/{id}` for practice rows (handler `DeletePracticeSession` in `backend/handlers/practice.go`, removes the `practice_sessions` row plus in-memory drill state for all six kinds). Finished practice rows carry `practiceId` so their backend session can be cleaned up; keep that field stable.
- Prefer small, focused changes; preserve existing API/style patterns.
- **Version footer:** `frontend/Dockerfile` bakes `DARTS_VERSION` (git SHA, default `dev`) and `DARTS_BUILD_TIME` (UTC timestamp, default `unknown`) into `version.json` (`{"version","builtAt"}`); `frontend/static/app.js` fetches it on boot and shows it in the page footer (`#app-version` in `index.html`) (e.g. `v<sha> · built <time>`) so you can tell which build is deployed and when. `frontend/nginx.conf` serves `/version.json` with `Cache-Control: no-cache`. Keep this pipeline intact when touching the frontend Dockerfile, nginx template, or build script.
- **Two build paths must pass `DARTS_VERSION` (and ideally `DARTS_BUILD_TIME`):** (1) `build-push-darts.sh` passes the local git short SHA (and UTC build time); (2) the in-cluster auto-deploy (`~/k8s` config repo, `apps/darts/auto-deploy/controller.sh`, Kaniko) passes the deployed commit SHA. If either path stops passing the build args, the footer can regress to `dev`/missing build time.
- **New-version detection:** the same `app.js` boot also starts an update watch that re-polls `/version.json` every 5 minutes and on tab/PWA refocus (throttled to 1 min); when the deployed version differs from the one the page loaded against, it shows a persistent "A new version is available — Reload" toast (click-to-reload, never automatic, so a game in progress isn't yanked mid-throw). A missing/HTML `version.json` (old image, SPA fallback) is ignored.
- If you add/change endpoints, game modes, or deployment behavior, update this `AGENTS.md` and relevant README/docs.

## Agent workflow notes
- Work in the current repo/workdir. Summarize what changed and how to verify.
- Run relevant tests (`go test ./...` in `backend/`) for backend changes when feasible.
- Do not commit secrets or local DB/runtime artifacts.
