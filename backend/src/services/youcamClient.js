import { YOUCAM_API_KEY } from "../config/index.js";

const YOUCAM_BASE_URL = "https://yce-api-01.makeupar.com";
const POLL_INTERVAL_MS = 1500;
const MAX_POLL_TRIES = 20;
const REQUESTED_ACTIONS = ["moisture", "oiliness", "skin_type"];

const ERROR_MESSAGES = {
  error_src_face_too_small: "Your face is too small in the frame. Please move closer to the camera.",
  error_lighting_dark: "The lighting is too dark. Please move to a brighter, evenly lit area.",
  error_below_min_image_size: "The image resolution is too low. Please capture a clearer photo.",
  error_src_face_out_of_bound: "Your face is partially out of frame. Please center your face inside the guide.",
};

function mapYouCamError(payload) {
  const code = payload?.data?.error || payload?.error || payload?.data?.error_code || "";
  if (typeof code === "string" && ERROR_MESSAGES[code]) {
    return { message: ERROR_MESSAGES[code], status: 422 };
  }
  const msg = payload?.data?.error_message || code || JSON.stringify(payload);
  return { message: `YouCam analysis failed: ${msg}`, status: 502 };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const BASE_SKIN_TYPES = ["combination", "oily", "dry", "normal"];

function findEntry(output, keys) {
  if (Array.isArray(output)) {
    return output.find((item) => {
      const t = typeof item?.type === "string" ? item.type.toLowerCase() : "";
      const a = typeof item?.action === "string" ? item.action.toLowerCase() : "";
      return keys.includes(t) || keys.includes(a);
    }) ?? null;
  }
  if (output && typeof output === "object") {
    for (const key of keys) {
      if (output[key] !== undefined && output[key] !== null) return output[key];
    }
  }
  return null;
}

function extractScore(entry, preferRaw = false) {
  if (entry === null || entry === undefined) return null;
  const raw = typeof entry === "number" || typeof entry === "string"
    ? entry
    : preferRaw
      ? (entry.raw_score ?? entry.ui_score ?? entry.score)
      : (entry.ui_score ?? entry.score ?? entry.raw_score);
  if (raw === null || raw === undefined || raw === "") return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0 || num > 100) return null;
  return num;
}

function extractSkinTypeString(entry) {
  if (!entry) return null;
  if (typeof entry === "string") return entry;
  if (typeof entry !== "object") return null;

  const candidates = [
    entry.skin_type,
    entry.value,
    entry.result,
    entry.label,
    entry.whole?.skin_type,
    entry.whole?.value,
    typeof entry.whole === "string" ? entry.whole : null,
    entry.subcategories?.whole,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) return c;
  }
  if (typeof entry.type === "string") {
    const lower = entry.type.toLowerCase();
    if (lower !== "skin_type" && lower !== "hd_skin_type") return entry.type;
  }
  return null;
}

/**
 * Convert raw Perfect Corp skin analysis output into { skinType, moisture, oiliness } (+ redness if present).
 * Defensive: never throws, returns null for missing fields.
 * @param {any} output
 * @returns {{ skinType: string|null, moisture: number|null, oiliness: number|null, redness?: boolean }}
 */
export function parse(output) {
  try {
    const source = output?.results?.output ?? output?.output ?? output;
    if (!source || typeof source !== "object") {
      return { skinType: null, moisture: null, oiliness: null };
    }

    const skinEntry = findEntry(source, ["skin_type", "skinType"]);
    const moistureEntry = findEntry(source, ["moisture"]);
    const oilinessEntry = findEntry(source, ["oiliness"]);

    const rawSkin = extractSkinTypeString(skinEntry);
    let skinType = null;
    let hasRedness = false;

    if (rawSkin) {
      const lower = rawSkin.trim().toLowerCase();
      hasRedness = lower.includes("redness");
      skinType = BASE_SKIN_TYPES.find((t) => lower.includes(t)) ?? null;
    }

    const result = {
      skinType,
      moisture: extractScore(moistureEntry),
      oiliness: extractScore(oilinessEntry),
    };
    if (moistureEntry && typeof moistureEntry === "object" && moistureEntry.raw_score !== undefined) {
      result.moistureRaw = extractScore(moistureEntry, true);
    }
    if (hasRedness) {
      result.redness = true;
    }
    return result;
  } catch {
    return { skinType: null, moisture: null, oiliness: null };
  }
}

/**
 * Run Perfect Corp YouCam AI Skin Analysis v2.1 on an image buffer.
 * @param {Buffer} buffer
 * @param {string} contentType
 * @param {string} fileName
 * @returns {Promise<any>}
 */
export async function analyzeWithYouCam(buffer, contentType = "image/jpeg", fileName = "skin.jpg") {
  if (!YOUCAM_API_KEY) {
    const err = new Error("YOUCAM_API_KEY is not configured in backend/.env.");
    err.status = 500;
    throw err;
  }

  const authHeaders = {
    Authorization: `Bearer ${YOUCAM_API_KEY}`,
  };

  // 1. Register image and get file_id + presigned upload URL
  const fileRes = await fetch(`${YOUCAM_BASE_URL}/s2s/v2.0/file`, {
    method: "POST",
    headers: {
      ...authHeaders,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      files: [
        {
          content_type: contentType,
          file_name: fileName,
          file_size: buffer.length,
        },
      ],
    }),
  });

  const fileData = await fileRes.json().catch(() => ({}));
  const registeredFile = fileData?.data?.files?.[0];
  const fileId = registeredFile?.file_id;
  const uploadReq = registeredFile?.requests?.[0];
  const uploadUrl = uploadReq?.url;

  if (!fileRes.ok || !fileId || !uploadUrl) {
    const err = new Error(`YouCam file registration failed (HTTP ${fileRes.status}): ${JSON.stringify(fileData)}`);
    err.status = fileRes.status >= 400 ? fileRes.status : 502;
    throw err;
  }

  // 2. PUT image bytes to the returned presigned URL
  const uploadHeaders = {
    ...(uploadReq.headers || {}),
  };
  if (!uploadHeaders["Content-Type"] && !uploadHeaders["content-type"]) {
    uploadHeaders["Content-Type"] = contentType;
  }

  const putRes = await fetch(uploadUrl, {
    method: uploadReq.method || "PUT",
    headers: uploadHeaders,
    body: buffer,
  });

  if (!putRes.ok) {
    const errText = await putRes.text().catch(() => "");
    const err = new Error(`YouCam presigned upload failed (HTTP ${putRes.status}): ${errText}`);
    err.status = 502;
    throw err;
  }

  // 3. Create skin analysis task
  const taskRes = await fetch(`${YOUCAM_BASE_URL}/s2s/v2.1/task/skin-analysis`, {
    method: "POST",
    headers: {
      ...authHeaders,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      src_file_id: fileId,
      dst_actions: REQUESTED_ACTIONS,
      miniserver_args: { enable_mask_overlay: false },
      format: "json",
    }),
  });

  const taskData = await taskRes.json().catch(() => ({}));
  const taskId = taskData?.data?.task_id;

  if (!taskRes.ok || !taskId) {
    const mapped = mapYouCamError(taskData);
    const err = new Error(
      mapped.status === 422
        ? mapped.message
        : `YouCam task creation failed (HTTP ${taskRes.status}): ${JSON.stringify(taskData)}`
    );
    err.status = mapped.status === 422 ? 422 : (taskRes.status >= 400 ? taskRes.status : 502);
    throw err;
  }

  // 4. Poll task status every 1.5s (max 20 tries) until task_status === "success"
  for (let attempt = 1; attempt <= MAX_POLL_TRIES; attempt++) {
    await sleep(POLL_INTERVAL_MS);

    const pollRes = await fetch(
      `${YOUCAM_BASE_URL}/s2s/v2.1/task/skin-analysis/${encodeURIComponent(taskId)}`,
      { headers: authHeaders }
    );
    const pollData = await pollRes.json().catch(() => ({}));

    if (!pollRes.ok) {
      const err = new Error(`YouCam task poll failed (HTTP ${pollRes.status}): ${JSON.stringify(pollData)}`);
      err.status = pollRes.status >= 400 ? pollRes.status : 502;
      throw err;
    }

    const status = pollData?.data?.task_status;
    if (status === "success") {
      const output = pollData?.data?.results?.output;
      console.log("[YouCam Raw Output]", JSON.stringify(output ?? pollData?.data?.results, null, 2));
      return output ?? pollData?.data?.results;
    }

    if (status === "error" || status === "failed") {
      const mapped = mapYouCamError(pollData);
      const err = new Error(mapped.message);
      err.status = mapped.status;
      throw err;
    }
  }

  const timeoutErr = new Error("YouCam analysis timed out after 20 polling attempts.");
  timeoutErr.status = 504;
  throw timeoutErr;
}
