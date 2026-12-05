import crypto from "crypto";
import { Router } from "express";
import multer from "multer";
import { imageSize } from "image-size";
import {
  YOUCAM_API_KEY,
  MOCK_MODE,
  RATE_LIMIT_WINDOW_MS,
  RATE_LIMIT_MAX_PER_IP,
  RATE_LIMIT_DAILY_PER_IP,
  RATE_LIMIT_BURST_PER_IP,
  DAILY_GLOBAL_BUDGET,
  TRUST_CLOUDFLARE,
} from "../config/index.js";
import { createAnalyzeLimiter } from "../middleware/rateLimit.js";
import { analyzeWithYouCam, parse as parseYouCamOutput } from "../services/youcamClient.js";
import { buildAdvice } from "../services/recommend.js";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MIN_SHORT_SIDE_PX = 480;
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png"]);
const MAX_CACHE_ENTRIES = 50;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
});

function blockPreflight(res, checkName, message, status = 422) {
  console.warn(`[Preflight Blocked] ${checkName}: ${message}`);
  return res.status(status).json({ error: message });
}

function validateUploadedFile(file) {
  if (!file) {
    return { check: "missing_file", message: "No image file was provided." };
  }
  if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
    return {
      check: `invalid_mimetype(${file.mimetype})`,
      message: "Unsupported file format. Please upload a JPEG or PNG image.",
    };
  }
  if (!file.buffer || file.size === 0) {
    return { check: "empty_file", message: "Uploaded image file is empty." };
  }
  if (file.size >= MAX_IMAGE_BYTES) {
    return {
      check: `file_too_large(${file.size})`,
      message: "Image is too large. Please use a file smaller than 10 MB.",
    };
  }

  let dims;
  try {
    dims = imageSize(file.buffer);
  } catch {
    return {
      check: "invalid_image_data",
      message: "Could not read image dimensions. Please upload a valid JPEG or PNG.",
    };
  }

  if (!dims?.width || !dims?.height) {
    return {
      check: "missing_dimensions",
      message: "Could not determine image dimensions. Please upload a valid JPEG or PNG.",
    };
  }

  if (Math.min(dims.width, dims.height) < MIN_SHORT_SIDE_PX) {
    return {
      check: `dimensions_too_small(${dims.width}x${dims.height})`,
      message: `Image resolution is too small (${dims.width}x${dims.height}). Shorter side must be at least ${MIN_SHORT_SIDE_PX} px.`,
    };
  }

  return null;
}

function handleImageUpload(req, res, next) {
  upload.any()(req, res, (err) => {
    if (err) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return blockPreflight(res, "file_too_large", "Image is too large. Please use a file smaller than 10 MB.");
      }
      return blockPreflight(res, `upload_error(${err.code || "unknown"})`, err.message);
    }
    next();
  });
}

/**
 * Create Express router for skin analysis API.
 * Supports dependency injection for testing concurrency and rate limits.
 */
export function createApiRouter({
  mockMode = MOCK_MODE,
  apiKey = YOUCAM_API_KEY,
  analyzeFn = analyzeWithYouCam,
  limiter = createAnalyzeLimiter({
    windowMs: RATE_LIMIT_WINDOW_MS,
    maxPerWindow: RATE_LIMIT_MAX_PER_IP,
    dailyMaxPerIp: RATE_LIMIT_DAILY_PER_IP,
    burstMaxPerWindow: RATE_LIMIT_BURST_PER_IP,
    dailyGlobalMax: DAILY_GLOBAL_BUDGET,
    trustCloudflare: TRUST_CLOUDFLARE,
  }),
} = {}) {
  const router = Router();
  const analysisCache = new Map();

  function setCachedResult(hash, payload) {
    if (analysisCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = analysisCache.keys().next().value;
      analysisCache.delete(oldestKey);
    }
    analysisCache.set(hash, payload);
  }

  router.get("/", (req, res) => {
    res.json({
      service: "Meloniq AI Backend API",
      status: "running",
      endpoints: {
        health: "GET /api/health",
        analyze: "POST /analyze",
      },
    });
  });

  router.get("/api/health", (req, res) => {
    res.json({
      status: "ok",
      mockMode,
      hasApiKey: Boolean(apiKey),
    });
  });

  router.post("/analyze", limiter.checkAndRecordBurst, handleImageUpload, async (req, res) => {
    try {
      if (!mockMode && !apiKey) {
        return blockPreflight(res, "missing_api_key", "Server is missing YOUCAM_API_KEY configuration.", 500);
      }

      const file = req.file || req.files?.[0];
      const fileError = validateUploadedFile(file);
      if (fileError) {
        return blockPreflight(res, fileError.check, fileError.message);
      }

      if (mockMode) {
        const quota = limiter.consumeAnalysisQuota(req);
        if (!quota.allowed) {
          return res.status(429).json({ error: quota.reason });
        }
        const mockResult = { skinType: "combination", moisture: 38, oiliness: 62 };
        console.log("[YouCam MOCK Raw Output]", JSON.stringify(mockResult));
        return res.json({ ...mockResult, ...buildAdvice(mockResult) });
      }

      const imageHash = crypto.createHash("sha256").update(file.buffer).digest("hex");
      if (analysisCache.has(imageHash)) {
        console.log(`[YouCam Cache Hit] Returning cached result for sha256=${imageHash.slice(0, 12)} (0 units spent)`);
        return res.json(analysisCache.get(imageHash));
      }

      const quota = limiter.consumeAnalysisQuota(req);
      if (!quota.allowed) {
        return res.status(429).json({ error: quota.reason });
      }

      const rawOutput = await analyzeFn(file.buffer, file.mimetype, file.originalname);
      const parsed = parseYouCamOutput(rawOutput);
      const responsePayload = { ...parsed, ...buildAdvice(parsed) };
      setCachedResult(imageHash, responsePayload);
      return res.json(responsePayload);
    } catch (err) {
      console.error("[YouCam Analyze Error]", err.message);
      return res.status(err.status || 500).json({ error: err.message });
    }
  });

  return router;
}

export default createApiRouter();
