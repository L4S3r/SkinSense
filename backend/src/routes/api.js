import crypto from "crypto";
import { Router } from "express";
import multer from "multer";
import { imageSize } from "image-size";
import { YOUCAM_API_KEY, MOCK_MODE, MAX_REAL_ANALYSES } from "../config/index.js";
import { broadcastToDisplays } from "../websocket/displayChannel.js";
import { analyzeWithYouCam, parse as parseYouCamOutput } from "../services/youcamClient.js";
import { buildAdvice } from "../services/recommend.js";

const router = Router();
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MIN_SHORT_SIDE_PX = 480;
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png"]);
const MAX_CACHE_ENTRIES = 50;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
});

let analysisInProgress = false;
let realAnalysisTracker = { date: new Date().toISOString().slice(0, 10), count: 0 };
const analysisCache = new Map();

function getDailyTracker() {
  const today = new Date().toISOString().slice(0, 10);
  if (realAnalysisTracker.date !== today) {
    realAnalysisTracker = { date: today, count: 0 };
  }
  return realAnalysisTracker;
}

function setCachedResult(hash, payload) {
  if (analysisCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = analysisCache.keys().next().value;
    analysisCache.delete(oldestKey);
  }
  analysisCache.set(hash, payload);
}

function blockPreflight(res, checkName, message) {
  console.warn(`[Preflight Blocked] ${checkName}: ${message}`);
  return res.status(422).json({ error: message });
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

// Root status endpoint for backend API
router.get("/", (req, res) => {
  res.json({
    service: "Meloniq AI Backend API",
    status: "running",
    endpoints: {
      health: "GET /api/health",
      analyze: "POST /analyze",
      websocket: "WS /ws/display",
    },
  });
});

// Health check endpoint
router.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    mockMode: MOCK_MODE,
    hasApiKey: Boolean(YOUCAM_API_KEY),
  });
});

// YouCam Skin Analysis endpoint (multipart/form-data, memory storage, 10MB limit)
router.post("/analyze", handleImageUpload, async (req, res) => {
  let acquiredLock = false;
  try {
    if (!MOCK_MODE && !YOUCAM_API_KEY) {
      return blockPreflight(res, "missing_api_key", "Server is missing YOUCAM_API_KEY configuration.");
    }

    const file = req.file || req.files?.[0];
    const fileError = validateUploadedFile(file);
    if (fileError) {
      return blockPreflight(res, fileError.check, fileError.message);
    }

    if (MOCK_MODE) {
      const mockResult = { skinType: "combination", moisture: 38, oiliness: 62 };
      console.log("[YouCam MOCK Raw Output]", JSON.stringify(mockResult));
      return res.json({ ...mockResult, ...buildAdvice(mockResult) });
    }

    const imageHash = crypto.createHash("sha256").update(file.buffer).digest("hex");
    if (analysisCache.has(imageHash)) {
      console.log(`[YouCam Cache Hit] Returning cached result for sha256=${imageHash.slice(0, 12)} (0 units spent)`);
      return res.json(analysisCache.get(imageHash));
    }

    if (analysisInProgress) {
      return blockPreflight(
        res,
        "concurrent_request_in_progress",
        "Another analysis is currently in progress. Please wait a moment and try again."
      );
    }

    const tracker = getDailyTracker();
    if (tracker.count >= MAX_REAL_ANALYSES) {
      return blockPreflight(
        res,
        `max_real_analyses_reached(${tracker.count}/${MAX_REAL_ANALYSES})`,
        `Daily analysis limit (${MAX_REAL_ANALYSES}) reached. Please try again tomorrow.`
      );
    }

    analysisInProgress = true;
    acquiredLock = true;
    tracker.count += 1;
    console.log(`YOUCAM CALL #${tracker.count} (units may be consumed)`);

    const rawOutput = await analyzeWithYouCam(file.buffer, file.mimetype, file.originalname);
    const parsed = parseYouCamOutput(rawOutput);
    const responsePayload = { ...parsed, ...buildAdvice(parsed) };
    setCachedResult(imageHash, responsePayload);
    return res.json(responsePayload);
  } catch (err) {
    console.error("[YouCam Analyze Error]", err.message);
    return res.status(err.status || 500).json({ error: err.message });
  } finally {
    if (acquiredLock) {
      analysisInProgress = false;
    }
  }
});

// JSON base64 analysis endpoint (for mobile/display clients)
router.post("/api/analyze", async (req, res) => {
  try {
    const { image } = req.body;
    if (!image || typeof image !== "string" || !image.startsWith("data:image/")) {
      return res.status(400).json({ error: "No valid image was provided." });
    }

    let result;
    if (MOCK_MODE) {
      const mockResult = { skinType: "combination", moisture: 38, oiliness: 62 };
      result = { ...mockResult, ...buildAdvice(mockResult) };
    } else {
      const match = image.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (!match) {
        return res.status(400).json({ error: "Invalid base64 image data URL." });
      }
      const mimeType = match[1];
      const buffer = Buffer.from(match[2], "base64");
      const rawOutput = await analyzeWithYouCam(buffer, mimeType, "capture.jpg");
      const parsed = parseYouCamOutput(rawOutput);
      result = { ...parsed, ...buildAdvice(parsed) };
    }

    broadcastToDisplays({ type: "report", report: result, image });
    return res.json({ report: result });
  } catch (err) {
    console.error("[API Analyze Error]", err.message);
    return res.status(err.status || 500).json({
      error: "An unexpected error occurred during skin analysis. " + err.message,
    });
  }
});

export default router;
