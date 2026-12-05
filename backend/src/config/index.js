import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load .env file from backend directory
dotenv.config({ path: path.join(__dirname, "../../.env") });

function parsePositiveInt(value, fallback) {
  const parsed = parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseNonNegativeInt(value, fallback) {
  const parsed = parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function parseCorsOrigins(value) {
  if (!value || typeof value !== "string") return [];
  return value
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

export const PORT = process.env.PORT || 5000;
export const YOUCAM_API_KEY = process.env.YOUCAM_API_KEY && process.env.YOUCAM_API_KEY.trim();
export const MOCK_MODE = process.env.MOCK === "true";

// Comma-separated list of allowed frontend origins (e.g. https://meloniq.azurestaticapps.net)
export const CORS_ORIGINS = parseCorsOrigins(process.env.CORS_ORIGINS);

// Static frontend serving (enabled inside single-container Docker deployments)
export const SERVE_STATIC = process.env.SERVE_STATIC === "true";
export const STATIC_DIR = process.env.STATIC_DIR
  ? path.resolve(process.env.STATIC_DIR)
  : path.join(__dirname, "../../../frontend/dist");

// Trust proxy hops (1 by default for Azure / Cloudflare Tunnel / reverse proxies)
export const TRUST_PROXY = process.env.TRUST_PROXY === "false"
  ? false
  : parseNonNegativeInt(process.env.TRUST_PROXY, 1);
export const TRUST_CLOUDFLARE = process.env.TRUST_CLOUDFLARE === "true";

// Per-IP rate limiting for public access
export const RATE_LIMIT_WINDOW_MS = parsePositiveInt(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000);
export const RATE_LIMIT_MAX_PER_IP = parsePositiveInt(process.env.RATE_LIMIT_MAX_PER_IP, 5);
export const RATE_LIMIT_DAILY_PER_IP = parsePositiveInt(process.env.RATE_LIMIT_DAILY_PER_IP, 15);
export const RATE_LIMIT_BURST_PER_IP = parsePositiveInt(process.env.RATE_LIMIT_BURST_PER_IP, 30);

// Optional global daily circuit breaker (0 disables global cap)
export const DAILY_GLOBAL_BUDGET = parseNonNegativeInt(process.env.DAILY_GLOBAL_BUDGET, 0);

if (!YOUCAM_API_KEY && !MOCK_MODE) {
  console.warn(
    "\n⚠️  No YouCam API key found.\n" +
    "   Copy .env.example to .env and set YOUCAM_API_KEY (or set MOCK=true), then restart.\n"
  );
}

if (CORS_ORIGINS.length === 0) {
  console.warn(
    "⚠️  CORS_ORIGINS is not set — allowing all origins. Set CORS_ORIGINS in production."
  );
}
