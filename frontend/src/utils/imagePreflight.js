export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png"];
export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
export const MIN_SHORT_SIDE_PX = 480;
export const MIN_BRIGHTNESS = 0.25;
export const MAX_BRIGHTNESS = 0.85;
export const BLUR_VARIANCE_THRESHOLD = 35;
export const MIN_FACE_WIDTH_RATIO = 0.6;
const ANALYSIS_CANVAS_MAX_DIM = 128;

function loadImageElement(fileOrBlob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(fileOrBlob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not decode image file. Please select a valid JPEG or PNG."));
    };
    img.src = url;
  });
}

function analyzePixelMetrics(img) {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const scale = Math.min(1, ANALYSIS_CANVAS_MAX_DIM / Math.max(w, h));
  const cw = Math.max(8, Math.round(w * scale));
  const ch = Math.max(8, Math.round(h * scale));

  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, cw, ch);

  const { data } = ctx.getImageData(0, 0, cw, ch);
  const pixelCount = cw * ch;
  const gray = new Float32Array(pixelCount);
  let lumSum = 0;

  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    lumSum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    gray[p] = 0.299 * r + 0.587 * g + 0.114 * b;
  }

  const avgBrightness = lumSum / pixelCount;

  // 4-neighbor Laplacian variance for blur estimation
  let lapSum = 0;
  let lapSqSum = 0;
  let lapCount = 0;

  for (let y = 1; y < ch - 1; y += 1) {
    for (let x = 1; x < cw - 1; x += 1) {
      const idx = y * cw + x;
      const lap =
        gray[idx - 1] +
        gray[idx + 1] +
        gray[idx - cw] +
        gray[idx + cw] -
        4 * gray[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      lapCount += 1;
    }
  }

  const meanLap = lapCount > 0 ? lapSum / lapCount : 0;
  const blurVariance = lapCount > 0 ? lapSqSum / lapCount - meanLap * meanLap : 0;

  return { avgBrightness, blurVariance };
}

async function runFaceCheck(img) {
  if (typeof window === "undefined" || !("FaceDetector" in window)) {
    return { status: "skipped", error: null };
  }

  try {
    const detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 5 });
    const faces = await detector.detect(img);

    if (faces.length === 0) {
      return {
        status: "failed",
        error: "No face detected. Please face the camera directly with even lighting.",
      };
    }
    if (faces.length > 1) {
      return {
        status: "failed",
        error: "Multiple faces detected. Please capture only one person.",
      };
    }
    const faceWidth = faces[0]?.boundingBox?.width || 0;
    if (faceWidth < img.naturalWidth * MIN_FACE_WIDTH_RATIO) {
      return {
        status: "failed",
        error: "Your face is too small in the frame. Move closer so it fills at least 60% of the width.",
      };
    }
    return { status: "passed", error: null };
  } catch {
    // Some Chromium builds expose FaceDetector without a supported runtime backend
    return { status: "skipped", error: null };
  }
}

/**
 * Run all client-side pre-flight checks before calling POST /analyze.
 * @param {File|Blob} fileOrBlob
 * @returns {Promise<{ valid: boolean, error: string|null, warning: string|null, faceCheckStatus: string }>}
 */
export async function validateImagePreflight(fileOrBlob) {
  if (!fileOrBlob) {
    return { valid: false, error: "Please select or capture a photo first.", warning: null, faceCheckStatus: "skipped" };
  }

  if (!ALLOWED_IMAGE_TYPES.includes(fileOrBlob.type)) {
    return {
      valid: false,
      error: "Unsupported file type. Please upload a JPEG or PNG image.",
      warning: null,
      faceCheckStatus: "skipped",
    };
  }

  if (fileOrBlob.size >= MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: "Image is too large. Please choose a file under 10 MB.",
      warning: null,
      faceCheckStatus: "skipped",
    };
  }

  let img;
  try {
    img = await loadImageElement(fileOrBlob);
  } catch (err) {
    return { valid: false, error: err.message, warning: null, faceCheckStatus: "skipped" };
  }

  const width = img.naturalWidth;
  const height = img.naturalHeight;

  if (Math.min(width, height) < MIN_SHORT_SIDE_PX) {
    return {
      valid: false,
      error: `Image resolution is too small (${width}x${height}). Shorter side must be at least ${MIN_SHORT_SIDE_PX} px.`,
      warning: null,
      faceCheckStatus: "skipped",
    };
  }

  const warning =
    width > height
      ? "Landscape photo detected — portrait orientation is recommended for best accuracy."
      : null;

  const { avgBrightness, blurVariance } = analyzePixelMetrics(img);

  if (avgBrightness < MIN_BRIGHTNESS) {
    return {
      valid: false,
      error: "Photo is too dark, please use brighter, even lighting.",
      warning,
      faceCheckStatus: "skipped",
    };
  }

  if (avgBrightness > MAX_BRIGHTNESS) {
    return {
      valid: false,
      error: "Photo is too bright or overexposed, please use softer, even lighting.",
      warning,
      faceCheckStatus: "skipped",
    };
  }

  if (blurVariance < BLUR_VARIANCE_THRESHOLD) {
    return {
      valid: false,
      error: "Photo appears blurry. Please hold steady and ensure your face is in focus.",
      warning,
      faceCheckStatus: "skipped",
    };
  }

  const faceResult = await runFaceCheck(img);
  if (faceResult.error) {
    return {
      valid: false,
      error: faceResult.error,
      warning,
      faceCheckStatus: faceResult.status,
    };
  }

  return {
    valid: true,
    error: null,
    warning,
    faceCheckStatus: faceResult.status,
  };
}
