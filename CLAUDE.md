# CLAUDE.md — context for coding agents

Read this first. It captures the non-obvious facts about this repo so you don't
have to rediscover them. For a full narrative tour see `WALKTHROUGH.md`; for
setup/booth instructions see `README.md`.

## What this is

**Meloniq** — a public, mobile-first face-photo skin-type analyzer. A phone or desktop browser captures (or uploads) a frame, the backend validates and sends it concurrently to the **Perfect Corp YouCam Skin Analysis API (v2.1)** (or returns mock data when `MOCK=true`), and local logic builds care tips and soap recommendations.

**Not a medical device** — cosmetic skin-type insight only, never diagnostic.
The system prompt hard-forbids commenting on age/race/gender/identity. Keep it
that way.

## Gotchas that will bite you (read these)

- **YouCam API v2.1.** `backend/src/services/youcamClient.js` uploads the image and polls `https://yce-api-01.makeupar.com` using `YOUCAM_API_KEY` (or returns mock data when `MOCK=true`).
- **Server binds `0.0.0.0` and trusts proxy (`TRUST_PROXY=1`).** Required for Azure / reverse proxies; when `TRUST_CLOUDFLARE=true` (enabled in Docker), `extractClientIp` reads `CF-Connecting-IP` so Cloudflare Tunnel traffic is rate-limited per real user IP.
- **Per-IP rate limiting & CORS.** `POST /analyze` enforces burst, window, and daily per-IP limits (`backend/src/middleware/rateLimit.js`), plus optional `DAILY_GLOBAL_BUDGET`. Set `CORS_ORIGINS` to your production frontend origin(s).
- **Single-container Docker mode.** `Dockerfile` builds `frontend/` (`VITE_API_BASE_URL=""`) and runs `backend/` with `SERVE_STATIC=true`, serving both UI and API from one HTTPS origin behind Cloudflare Tunnel (`docker-compose.yml` + root `.env.example`).
- **React in `frontend/src/` is mandatory.** All web app features and UI updates must be made in `frontend/src/`. `public_vanilla/` is legacy backup/reference only — do not build features there.
- **No image storage by design.** Don't add logging/persistence of photos
  without explicit ask.

## Layout

```
backend/                  # Modular Express API server
  server.js               # Lightweight HTTP server entry point (~45 lines)
  src/
    app.js                # Express app factory (CORS, trust proxy, static soaps, routes)
    config/
      index.js            # Environment variables, CORS, proxy, and rate limit config
    middleware/
      rateLimit.js        # Per-IP burst/window/daily limiter + Azure IP normalization
    routes/
      api.js              # Express API routes (/, /api/health, POST /analyze)
      api.test.js         # Integration tests (concurrency, per-IP rate limits, CORS)
    services/
      youcamClient.js     # Perfect Corp YouCam v2.1 client & output parser
      recommend.js        # Local care tips & catalog soap recommendations
      reportFormatter.js  # JSON parser, normalization & validation
      soapRecommendation.js # Extracts skin profile & ranks matched organic soaps
    data/
      soapCatalog.js      # Catalog of botanical soaps with skin concerns & active ingredients
frontend/                 # Modular React frontend (Vite)
  src/
    main.jsx              # React entrypoint
    App.jsx               # Decoupled App container assembling state & components
    App.css               # Skincare brand design tokens, styles, and animations
    config/
      api.js              # API & WebSocket URL builder helpers
    utils/
      pdfExporter.js      # html2canvas + jsPDF A4 export utility
    components/
      Header.jsx          # Brand logo & tagline header
      Footer.jsx          # Cosmetic disclaimer footer
      ScanPanel.jsx       # Camera viewfinder & capture controls
      ReportPanel.jsx     # Analyzed skin report card & care notes
      ErrorPanel.jsx      # Error state display card & retry button
      PdfExportTemplate.jsx # Printable off-screen A4 PDF document template
      SoapRecommendationCard.jsx # Card rendering matched botanical soaps
  index.html              # Vite HTML template
  vite.config.js          # Vite config & dev server proxies
public_vanilla/           # Legacy backup folder containing vanilla JS/CSS assets
mobile/                   # Flutter capture app (Android & iOS)
  lib/main.dart           # Main capture screen & camera controller
  lib/models/soap_recommendation.dart # Soap recommendation data model
  lib/widgets/soap_recommendation_card.dart # Flutter widget for soap recommendations
FaceChain.py              # ANCESTOR Colab notebook only — not run by the app.
booth-connect.ps1         # ADB reverse helper for browser fallback booth mode
```

## Knowledge Graph & AI Workflow (`/graphify`)

This repository uses **Graphify** to maintain a queryable knowledge graph of the codebase architecture, module relationships, and dependencies.

- **Pre-built Graph**: The knowledge graph lives in `graphify-out/graph.json` with visual representation in `graphify-out/graph.html` and narrative report in `graphify-out/GRAPH_REPORT.md`.
- **Querying Codebase Context**: Before making major structural refactors, AI agents can query the graph for contextual dependencies:
  ```bash
  /graphify query "<question>"     # Query graph for cross-module relationships
  ```
- **Updating the Graph**: Whenever files or modules are created, decoupled, or refactored, AI agents MUST update the graph:
  ```bash
  /graphify                        # Re-run graphify pipeline to update graph.json & GRAPH_REPORT.md
  ```

## Backend contract

- `POST /analyze` — `multipart/form-data` with field `image` (JPEG/PNG, `<10 MB`, shorter side `>= 480 px`).
  - Rate-limited per client IP (`429` with `Retry-After` if exceeded); `422` for invalid/small images; `500` if no API key; `502`/`504` on YouCam failure/timeout.
  - Concurrent requests are supported; identical image SHA-256 hashes hit an in-memory cache (`50` entries).
  - Returns `{ skinType, moisture, oiliness, moistureRaw?, redness?, tips, products, moistureLevel }`.
- `GET /api/health` — returns `{ status: "ok", mockMode, hasApiKey }`.

## Config (`backend/.env` & `frontend/.env`)

### Backend (`backend/.env`)
| var | default | note |
|---|---|---|
| `PORT` | `5000` | port backend listens on (Azure injects `PORT`) |
| `YOUCAM_API_KEY` | — | required when `MOCK=false` |
| `MOCK` | `true` | set to `true` for mock analysis output |
| `CORS_ORIGINS` | _(all)_ | comma-separated allowed frontend origins for production |
| `TRUST_PROXY` | `1` | reverse proxy hops (`1` for Azure / Cloudflare Tunnel) |
| `TRUST_CLOUDFLARE` | `false` | `true` in Docker to read `CF-Connecting-IP` for per-user rate limits |
| `SERVE_STATIC` | `false` | `true` in Docker to serve built `frontend/dist` from Express |
| `RATE_LIMIT_WINDOW_MS` | `900000` | sliding window duration (15 min) |
| `RATE_LIMIT_MAX_PER_IP` | `5` | max real analyses per IP per window |
| `RATE_LIMIT_DAILY_PER_IP` | `15` | max real analyses per IP per day |
| `RATE_LIMIT_BURST_PER_IP` | `30` | max `/analyze` requests (incl. invalid) per IP per window |
| `DAILY_GLOBAL_BUDGET` | `0` | optional global daily circuit breaker (`0` = unlimited) |

### Frontend (`frontend/.env`)
| var | default | note |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:5000` | backend API base URL (empty for same-origin proxy) |

## Commands

```bash
# backend / web
npm run install:all           # Installs both backend and frontend dependencies
npm run backend               # Starts standalone Express + WebSocket server on port 3000 (cd backend && npm start)
npm run frontend              # Starts Vite React dev server on port 5173 (cd frontend && npm run dev)
npm run build                 # Builds React frontend bundle into dist/ (cd frontend && npm run build)

# flutter app  (dev machine: Node 24 present, Flutter 3.x)
cd mobile
flutter pub get
flutter analyze               # MUST be clean before you call Flutter work done
flutter run                   # onto a connected Android device
flutter build apk --debug     # ~9 min first build; the camera KGP warning is benign

# iOS builds via Codemagic CI/CD (codemagic.yaml configured in root & mobile/)
# Workflows: ios-release, ios-debug, android-release
```

npm --prefix backend test       # Runs soap recommendation unit tests + API concurrency/rate-limit/CORS tests

## Modularity & Code Organization Rules (Strict Guideline)

- **No Monolithic Files**: Never write or group core application logic, routes, configurations, or services into a single big monolithic file. Always decouple features into focused, single-responsibility files and subdirectories (`src/config/`, `src/routes/`, `src/services/`, `src/websocket/`, `src/components/`).
- **Single Responsibility Principle**: Each service file must handle one domain (e.g., `youcamClient.js` for API calls & parsing, `recommend.js` for tips & soap matching, `reportFormatter.js` for validation, `displayChannel.js` for WebSockets).
- **Maintainability & Easy Debugging**: Keeping files small and decoupled (<150-200 lines) ensures features are easy to debug, test, and extend without risking side effects across unrelated logic.

## Conventions / expectations

- **React Only (`frontend/src/`)**: All web frontend feature work, UI updates, and bug fixes MUST be implemented exclusively in the React codebase under `frontend/src/` (`frontend/src/App.jsx`, `frontend/src/App.css`, etc.).
- **Backend (`backend/`)**: Headless Express API (`backend/server.js` + `backend/src/app.js`). Handles `POST /analyze`, `GET /api/health`, static `/soaps`, and optional `SERVE_STATIC=true` frontend hosting inside Docker.
- **`public_vanilla/` is Legacy**: The `public_vanilla/` directory is kept for historical reference only. Do NOT make new changes, add features, or write code in `public_vanilla/`.
- Frontend inserts model output using React state bindings, safeguarding against raw HTML injection.
- Flutter: front camera default (selfie face-scan), front preview mirrored,
  rear preview un-mirrored. `flutter analyze` clean is the bar.
- Firewall rules (port 3000):
  - Linux (Ubuntu/Debian): `sudo ufw allow 3000/tcp`
  - Linux (Fedora/RHEL): `sudo firewall-cmd --zone=public --add-port=3000/tcp --permanent && sudo firewall-cmd --reload`
  - Windows PowerShell: `New-NetFirewallRule -DisplayName "Meloniq Backend 3000" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow -Profile Any`
- Don't commit or push unless explicitly asked. Secrets live in `.env` /
  the gitignored key file — never stage them, never echo their values.
- Match existing style: `server.js` is ES modules; the web app is React using Vite.
