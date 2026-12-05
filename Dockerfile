# =====================================================
# Meloniq — Unified Production Docker Image
# Builds the React frontend and serves it alongside the
# Express API on a single origin for Cloudflare Tunnel.
# =====================================================

FROM node:22-alpine AS frontend-builder

WORKDIR /app/frontend

COPY frontend/package*.json ./
RUN npm ci

COPY frontend/ ./

# Empty base URL builds same-origin relative API paths (/analyze, /soaps)
ARG VITE_API_BASE_URL=""
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV NODE_OPTIONS="--max-old-space-size=768"

RUN npm run build


FROM node:22-alpine AS runtime

WORKDIR /app

COPY backend/package*.json ./
RUN npm ci --omit=dev

COPY backend/server.js ./server.js
COPY backend/src ./src
COPY backend/public ./public
COPY --from=frontend-builder /app/frontend/dist ./public_dist

ENV NODE_ENV=production \
    PORT=5000 \
    SERVE_STATIC=true \
    STATIC_DIR=/app/public_dist \
    TRUST_PROXY=1 \
    TRUST_CLOUDFLARE=true

USER node

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "server.js"]
