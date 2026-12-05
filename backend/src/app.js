import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { CORS_ORIGINS, TRUST_PROXY, SERVE_STATIC, STATIC_DIR } from "./config/index.js";
import defaultApiRoutes from "./routes/api.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Build configured Express application for Meloniq public API
 * (and optional same-origin static frontend for single-container hosting).
 */
export function createApp({
  corsOrigins = CORS_ORIGINS,
  trustProxy = TRUST_PROXY,
  serveStatic = SERVE_STATIC,
  staticDir = STATIC_DIR,
  apiRoutes = defaultApiRoutes,
} = {}) {
  const app = express();

  app.set("trust proxy", trustProxy);
  app.disable("x-powered-by");

  const allowedSet = new Set(
    (corsOrigins || []).map((origin) => origin.trim().replace(/\/+$/, "")).filter(Boolean)
  );

  app.use((req, res, next) => {
    const requestOrigin = typeof req.headers.origin === "string"
      ? req.headers.origin.trim().replace(/\/+$/, "")
      : "";

    if (allowedSet.size === 0) {
      res.header("Access-Control-Allow-Origin", "*");
    } else if (requestOrigin && allowedSet.has(requestOrigin)) {
      res.header("Access-Control-Allow-Origin", requestOrigin);
      res.header("Vary", "Origin");
    } else if (requestOrigin) {
      if (req.method === "OPTIONS") {
        return res.sendStatus(403);
      }
      return res.status(403).json({ error: "Origin not allowed by CORS policy." });
    }

    res.header(
      "Access-Control-Allow-Headers",
      "Origin, X-Requested-With, Content-Type, Accept"
    );
    res.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    if (req.method === "OPTIONS") {
      return res.sendStatus(200);
    }
    return next();
  });

  app.use("/soaps", express.static(path.join(__dirname, "../public/soaps")));

  const hasStaticBuild = serveStatic && staticDir && fs.existsSync(path.join(staticDir, "index.html"));
  if (serveStatic && !hasStaticBuild) {
    console.warn(`⚠️  SERVE_STATIC=true but index.html was not found in ${staticDir}`);
  }

  if (hasStaticBuild) {
    app.use(express.static(staticDir));
  }

  app.use(apiRoutes);

  if (hasStaticBuild) {
    const indexHtml = path.join(staticDir, "index.html");
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/") || req.path === "/analyze") {
        return next();
      }
      return res.sendFile(indexHtml);
    });
  }

  return app;
}
