# Meloniq — AI Skin Analysis

A modern full-stack, mobile-first web application: a phone or desktop browser captures (or uploads) a face photo, sends it to the **Perfect Corp YouCam Skin Analysis API (v2.1)**, and renders a plain-language skin-type report (skin type, moisture index, care tips, soap recommendations, and publication-ready A4 PDF download). Built as a standalone Node/Express + React application with the **Meloniq** botanical brand design system.

## What it does

1. A camera viewfinder is shown in the browser (`getUserMedia`, with an upload/camera-roll fallback when restricted by in-app browsers or HTTP).
2. On **Capture & analyze**, client-side preflight checks validate resolution, lighting, and sharpness, then `POST /analyze` sends the image as multipart form-data.
3. The backend runs concurrent YouCam Skin Analysis requests (or returns mock data when `MOCK=true`), enforces per-IP rate limits, and generates local care tips and soap recommendations.
4. The report renders with the Meloniq botanical aesthetic: skin type, moisture index, care tips, and recommended soaps.
5. **A4 PDF Export**: Users can download an A4 PDF document (`meloniq-skin-report-YYYY-MM-DD.pdf`) with official Meloniq letterhead, photo thumbnail, metric grid, and soap recommendations.

The photo is only ever sent to the skin analysis API for that single request — this app does not store, log, or persist images anywhere.

**This is not a medical device.** It gives general, cosmetic skin-type insight only, and explicitly does not diagnose skin conditions. Point people with real skin concerns to a dermatologist.

## Design System & Branding (Meloniq)

- **Palette**:
  - **Muted Sage Light** (`#E2E7DA`): Primary background.
  - **Deep Olive** (`#434E3F`): Headings, text, icons, buttons, and decorative underlines.
  - **Soft Off-White Cream** (`#F4F6F0`): Report card containers and scan frame.
- **Typography & Wordmark**:
  - `Playfair Display` serif for titles and wordmarks.
  - Customized **Meloniq Wordmark**: "Mel" + stylized "o" with 3 nested concentric arches SVG + "niq" + geometric baseline alignment line.

## Requirements

- Node.js 18+
- A **Perfect Corp YouCam API key** (or `MOCK=true` in `backend/.env` for local testing)
- For the web camera: a browser that supports `getUserMedia` and a **secure origin** — `localhost` for dev, or HTTPS if deployed.
- For booth mode: Flutter 3.x + an Android phone (see [Booth setup](#booth-setup-phone-capture--big-screen)).

## Setup

1. **Install dependencies**:
   ```bash
   # Option A: Install both backend and frontend dependencies from root
   npm run install:all

   # Option B: Install individually
   cd backend && npm install
   cd ../frontend && npm install
   ```

2. **Configure Environment Variables**:
   - **Backend Configuration**:
     ```bash
     cp backend/.env.example backend/.env
     # Set YOUCAM_API_KEY to your Perfect Corp YouCam API key (or MOCK=true for mock mode)
     ```
   - **Frontend Configuration**:
     ```bash
     cp frontend/.env.example frontend/.env
     # Set VITE_API_BASE_URL to your backend / mini-server URL (default: http://localhost:3000)
     ```

3. **Running Backend & Frontend as Separate Entities**:

   - **Standalone Backend Server (Port 5000)**:
     Launch the headless Express API server independently on port 5000 (or `PORT` injected by Azure).
     ```bash
     cd backend
     npm start
     # Or from root: npm run backend
     ```
     Test backend health: **http://localhost:5000/api/health**

   - **Frontend Application (Port 5173)**:
     Launch the Meloniq web UI using Vite React dev server on port 5173:
     ```bash
     cd frontend
     npm run dev
     # Or from root: npm run frontend
     ```
     Open **http://localhost:5173** in your browser.

   - **Docker + Cloudflare Tunnel (Single-Container Same-Origin)**:
     1. Copy the master environment template:
        ```bash
        cp .env.example .env
        ```
        Fill in `YOUCAM_API_KEY`, set `MOCK=false`, set `CORS_ORIGINS=https://your-domain.com`, and (if running the bundled `cloudflared` sidecar) set `CLOUDFLARE_TUNNEL_TOKEN`.
     2. Build and start the container:
        ```bash
        # Option A: App container only (if cloudflared runs on your host pointing to http://127.0.0.1:5000)
        docker compose up -d --build

        # Option B: App + bundled cloudflared tunnel container (point tunnel hostname to http://meloniq:5000)
        docker compose --profile tunnel up -d --build
        ```
     3. **Auto-deploy on push (`master`):**
        `.github/workflows/deploy.yml` runs backend tests + frontend build, then SSHes into `/srv/meloniq` to pull `origin/master` and rebuild via Docker Compose. Configure repository secrets `VM_HOST`, `VM_USER`, and `VM_SSH_KEY` in GitHub Settings → Secrets and variables → Actions.

   - **Azure Deployment Notes**:
     - Host `frontend/dist` on **Azure Static Web Apps** (or App Service) over HTTPS (required by mobile browsers for `getUserMedia`). Set `VITE_API_BASE_URL` at build time to your backend HTTPS URL (e.g. `https://meloniq-api.azurewebsites.net`).
     - Host `backend/` on **Azure App Service** or **Azure Container Apps**. Configure `YOUCAM_API_KEY`, `MOCK=false`, `CORS_ORIGINS=https://<your-frontend>.azurestaticapps.net`, `TRUST_PROXY=1`, and per-IP rate limits (`RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX_PER_IP`, `RATE_LIMIT_DAILY_PER_IP`).

## Configuration

### Backend (`backend/.env`)

| Env var | Default | What it does |
|---|---|---|
| `PORT` | `5000` | Port the backend server listens on (Azure injects `PORT`). |
| `YOUCAM_API_KEY` | _(none)_ | Your Perfect Corp YouCam Skin Analysis API key. Required when `MOCK=false`. |
| `MOCK` | `true` | Set to `true` to return mock skin analysis data without calling the YouCam API. |
| `CORS_ORIGINS` | _(all)_ | Comma-separated allowed frontend origins for CORS in production. |
| `TRUST_PROXY` | `1` | Reverse proxy hop count (`1` for Azure App Service / Container Apps / Cloudflare). |
| `TRUST_CLOUDFLARE` | `false` | Set to `true` (default in Docker) to read `CF-Connecting-IP` behind a Cloudflare Tunnel. |
| `SERVE_STATIC` | `false` | Set to `true` (default in Docker) to serve built `frontend/dist` from the same origin. |
| `RATE_LIMIT_WINDOW_MS` | `900000` | Sliding rate-limit window in milliseconds (default 15 minutes). |
| `RATE_LIMIT_MAX_PER_IP` | `5` | Maximum real analyses allowed per IP per window. |
| `RATE_LIMIT_DAILY_PER_IP` | `15` | Maximum real analyses allowed per IP per UTC day. |
| `RATE_LIMIT_BURST_PER_IP` | `30` | Maximum total `/analyze` requests per IP per window. |
| `DAILY_GLOBAL_BUDGET` | `0` | Optional global daily circuit breaker (`0` = unlimited). |

### Frontend (`frontend/.env`)

| Env var | Default | What it does |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:5000` | Backend API base URL. Set to your Azure backend HTTPS URL when building for production. |

## Publication-Ready A4 PDF Export

The application includes a dedicated, off-screen A4 print rendering engine:
- **Dimensions**: Exact A4 standard (210mm × 297mm / 794px × 1123px) with ~18–20mm margins.
- **Letterhead**: Official Meloniq letterhead, confidential cosmetic report tag, generation date, and document ID.
- **Thumbnail Layout**: Compact, framed portrait photo alongside skin type diagnosis and summary.
- **File Naming**: Formatted as `meloniq-skin-report-YYYY-MM-DD.pdf`.
- **Availability**: Accessible via the **"Download as PDF"** button on the report screen.

## Project structure

```
Face-skin/
├── backend/                # Modular Express API server
│   ├── server.js           # Lightweight HTTP server entry point
│   ├── src/
│   │   ├── app.js                    # Express app factory (CORS, trust proxy, routes)
│   │   ├── config/
│   │   │   └── index.js              # Environment, CORS, proxy, and rate limit config
│   │   ├── middleware/
│   │   │   └── rateLimit.js          # Per-IP burst/window/daily limiter
│   │   ├── routes/
│   │   │   ├── api.js                # Express API routes (/, /api/health, POST /analyze)
│   │   │   └── api.test.js           # API concurrency, rate limit, and CORS tests
│   │   ├── services/
│   │   │   ├── youcamClient.js       # Perfect Corp YouCam v2.1 client & output parser
│   │   │   ├── recommend.js          # Local care tips & catalog soap recommendations
│   │   │   ├── reportFormatter.js    # JSON parser, normalization & validation
│   │   │   └── soapRecommendation.js # Organic soap recommendation & scoring algorithm
│   │   ├── data/
│   │   │   └── soapCatalog.js        # Catalog of botanical soaps with skin concerns & ingredients
│   │   └── types/
│   │       └── soap.js               # JSDoc type definitions for soap entities
│   ├── package.json        # backend deps: express, multer, image-size, dotenv
│   ├── .env.example        # template — copy to .env
│   └── .env                # your real key (gitignored)
├── frontend/               # Modular React frontend (Vite)
│   ├── src/
│   │   ├── main.jsx        # React entrypoint
│   │   ├── App.jsx         # Decoupled App container assembling state & components
│   │   ├── App.css         # Skincare brand design tokens, styles, and animations
│   │   ├── config/
│   │   │   └── api.js      # API URL builder helper
│   │   ├── utils/
│   │   │   ├── imagePreflight.js # Client-side resolution, brightness, blur & face checks
│   │   │   └── pdfExporter.js # html2canvas + jsPDF A4 export utility
│   │   └── components/
│   │       ├── Header.jsx   # Brand logo & tagline header
│   │       ├── Footer.jsx   # Cosmetic disclaimer footer
│   │       ├── ScanPanel.jsx # Camera viewfinder, upload fallback & capture controls
│   │       ├── ReportPanel.jsx # Analyzed skin report card & care notes
│   │       ├── ErrorPanel.jsx  # Error state display card & retry button
│   │       ├── PdfExportTemplate.jsx # Printable off-screen A4 PDF document template
│   │       └── SoapRecommendationCard.jsx # Card rendering matched botanical soaps
│   ├── index.html          # Vite HTML entrypoint template with Google Fonts
│   ├── vite.config.js      # Vite config with React plugin and proxy settings
│   └── package.json        # frontend deps: react, react-dom, jspdf, html2canvas, vite
├── package.json            # Root workspace package with npm run backend / frontend scripts
├── FaceChain.py            # original Colab notebook (ancestor, not run by app)
├── README.md               # setup + Azure deployment + PDF export docs
├── WALKTHROUGH.md          # full guided tour of the codebase
├── public_vanilla/         # Backup of legacy vanilla JS/CSS assets
└── mobile/                 # Legacy Flutter capture app (retained for reference)
```

## Notes

- All frontend and backend endpoints should be served over **HTTPS** in production so mobile browsers allow `getUserMedia` camera access.
- For multi-instance scaling on Azure (multiple backend replicas), replace the in-memory `createAnalyzeLimiter` store in `backend/src/middleware/rateLimit.js` with an Azure Cache for Redis store.
