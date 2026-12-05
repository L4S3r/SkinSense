/**
 * Extract normalized client IP from Express request, handling Cloudflare Tunnel's
 * CF-Connecting-IP header (when trusted), IPv6-mapped IPv4, and Azure `ip:port` headers.
 * @param {import("express").Request} req
 * @param {{ trustCloudflare?: boolean }} [options]
 * @returns {string}
 */
export function extractClientIp(req, { trustCloudflare = false } = {}) {
  const cfIp = trustCloudflare ? req.headers?.["cf-connecting-ip"] : null;
  const raw = (typeof cfIp === "string" && cfIp.trim())
    ? cfIp
    : (req.ip || req.socket?.remoteAddress || "unknown");
  let ip = String(raw).split(",")[0].trim();

  if (ip.startsWith("::ffff:")) {
    ip = ip.slice(7);
  }

  // Strip port suffix from IPv4 addresses (e.g. Azure App Service X-Forwarded-For "1.2.3.4:54321")
  const ipv4WithPort = ip.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
  if (ipv4WithPort) {
    ip = ipv4WithPort[1];
  }

  return ip || "unknown";
}

function getTodayKey(nowMs) {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/**
 * Create a per-IP rate limiter + optional global daily circuit breaker.
 * Separates cheap request bursts from expensive real-analysis quota consumption.
 */
export function createAnalyzeLimiter({
  windowMs = 15 * 60 * 1000,
  maxPerWindow = 5,
  dailyMaxPerIp = 15,
  burstMaxPerWindow = 30,
  dailyGlobalMax = 0,
  trustCloudflare = false,
  nowFn = () => Date.now(),
} = {}) {
  const ipState = new Map();
  let globalDaily = { date: getTodayKey(nowFn()), count: 0 };

  function pruneOldEntries(now) {
    if (ipState.size < 1000) return;
    const today = getTodayKey(now);
    const cutoff = now - windowMs;
    for (const [ip, entry] of ipState.entries()) {
      entry.bursts = entry.bursts.filter((t) => t > cutoff);
      entry.analyses = entry.analyses.filter((t) => t > cutoff);
      if (entry.bursts.length === 0 && entry.analyses.length === 0 && entry.day !== today) {
        ipState.delete(ip);
      }
    }
  }

  function getOrCreateEntry(ip, now) {
    const today = getTodayKey(now);
    let entry = ipState.get(ip);
    if (!entry) {
      entry = { bursts: [], analyses: [], day: today, dailyCount: 0 };
      ipState.set(ip, entry);
    }
    const cutoff = now - windowMs;
    entry.bursts = entry.bursts.filter((t) => t > cutoff);
    entry.analyses = entry.analyses.filter((t) => t > cutoff);
    if (entry.day !== today) {
      entry.day = today;
      entry.dailyCount = 0;
    }
    if (globalDaily.date !== today) {
      globalDaily = { date: today, count: 0 };
    }
    return entry;
  }

  function setRateHeaders(res, entry, now) {
    const remaining = Math.max(0, maxPerWindow - entry.analyses.length);
    const oldest = entry.analyses[0];
    const resetSec = oldest ? Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)) : Math.ceil(windowMs / 1000);
    res.setHeader("RateLimit-Limit", String(maxPerWindow));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(resetSec));
  }

  function reject(res, retryAfterSec, message) {
    res.setHeader("Retry-After", String(Math.max(1, retryAfterSec)));
    return res.status(429).json({ error: message });
  }

  function checkAndRecordBurst(req, res, next) {
    const now = nowFn();
    pruneOldEntries(now);
    const ip = extractClientIp(req, { trustCloudflare });
    const entry = getOrCreateEntry(ip, now);

    entry.bursts.push(now);
    setRateHeaders(res, entry, now);

    if (entry.bursts.length > burstMaxPerWindow) {
      const retryAfter = Math.ceil((entry.bursts[0] + windowMs - now) / 1000);
      return reject(res, retryAfter, "Too many requests from this network. Please wait a few minutes and try again.");
    }

    if (entry.analyses.length >= maxPerWindow) {
      const retryAfter = Math.ceil((entry.analyses[0] + windowMs - now) / 1000);
      return reject(
        res,
        retryAfter,
        `Scan limit reached (${maxPerWindow} scans per ${Math.round(windowMs / 60000)} minutes). Please wait a moment and try again.`
      );
    }

    if (entry.dailyCount >= dailyMaxPerIp) {
      return reject(res, 3600, `Daily scan limit (${dailyMaxPerIp}) reached for this device/network. Please try again tomorrow.`);
    }

    if (dailyGlobalMax > 0 && globalDaily.count >= dailyGlobalMax) {
      return reject(res, 3600, "Service daily scan capacity reached. Please try again tomorrow.");
    }

    req._rateLimitIp = ip;
    return next();
  }

  function consumeAnalysisQuota(req) {
    const now = nowFn();
    const ip = req._rateLimitIp || extractClientIp(req, { trustCloudflare });
    const entry = getOrCreateEntry(ip, now);

    if (entry.analyses.length >= maxPerWindow || entry.dailyCount >= dailyMaxPerIp) {
      return { allowed: false, reason: "Rate limit exceeded." };
    }
    if (dailyGlobalMax > 0 && globalDaily.count >= dailyGlobalMax) {
      return { allowed: false, reason: "Service daily scan capacity reached. Please try again tomorrow." };
    }

    entry.analyses.push(now);
    entry.dailyCount += 1;
    globalDaily.count += 1;
    return { allowed: true };
  }

  return { checkAndRecordBurst, consumeAnalysisQuota };
}
