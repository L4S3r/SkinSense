import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createApp } from "../app.js";
import { createApiRouter } from "./api.js";
import { createAnalyzeLimiter, extractClientIp } from "../middleware/rateLimit.js";

/**
 * Build a minimal valid PNG buffer with dimensions 500x500 (passes MIN_SHORT_SIDE_PX=480).
 * Only IHDR dimensions are inspected by image-size.
 */
function createMinimalPng(width = 500, height = 500) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrLen = Buffer.alloc(4);
  ihdrLen.writeUInt32BE(13, 0);
  const ihdrType = Buffer.from("IHDR");
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 2; // color type RGB
  const ihdrCrc = Buffer.alloc(4);
  return Buffer.concat([sig, ihdrLen, ihdrType, ihdrData, ihdrCrc]);
}

function buildMultipartForm(pngBuffer, filename = "face.png") {
  const form = new FormData();
  const blob = new Blob([pngBuffer], { type: "image/png" });
  form.append("image", blob, filename);
  return form;
}

async function startTestServer(app) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test("extractClientIp normalizes IPv6-mapped IPv4, Azure ip:port, and Cloudflare CF-Connecting-IP", () => {
  assert.equal(extractClientIp({ ip: "::ffff:203.0.113.5" }), "203.0.113.5");
  assert.equal(extractClientIp({ ip: "203.0.113.5:54321" }), "203.0.113.5");
  assert.equal(extractClientIp({ ip: "2001:db8::1" }), "2001:db8::1");
  assert.equal(
    extractClientIp({ ip: "127.0.0.1", headers: { "cf-connecting-ip": "198.51.100.77" } }, { trustCloudflare: false }),
    "127.0.0.1"
  );
  assert.equal(
    extractClientIp({ ip: "127.0.0.1", headers: { "cf-connecting-ip": "198.51.100.77" } }, { trustCloudflare: true }),
    "198.51.100.77"
  );
});

test("POST /analyze runs concurrently for multiple users without singleton locking", async () => {
  let activeCalls = 0;
  let maxConcurrent = 0;

  const router = createApiRouter({
    mockMode: false,
    apiKey: "test-key",
    analyzeFn: async () => {
      activeCalls += 1;
      maxConcurrent = Math.max(maxConcurrent, activeCalls);
      await new Promise((r) => setTimeout(r, 60));
      activeCalls -= 1;
      return {
        skin_type: { skin_type: "oily" },
        moisture: { ui_score: 45, raw_score: 45 },
        oiliness: { ui_score: 72 },
      };
    },
    limiter: createAnalyzeLimiter({ maxPerWindow: 5, dailyMaxPerIp: 10, burstMaxPerWindow: 20 }),
  });

  const srv = await startTestServer(createApp({ corsOrigins: [], apiRoutes: router }));
  try {
    const img1 = createMinimalPng(500, 500);
    const img2 = createMinimalPng(501, 500);

    const [res1, res2] = await Promise.all([
      fetch(`${srv.baseUrl}/analyze`, {
        method: "POST",
        headers: { "X-Forwarded-For": "198.51.100.10:1111" },
        body: buildMultipartForm(img1),
      }),
      fetch(`${srv.baseUrl}/analyze`, {
        method: "POST",
        headers: { "X-Forwarded-For": "198.51.100.11:2222" },
        body: buildMultipartForm(img2),
      }),
    ]);

    assert.equal(res1.status, 200);
    assert.equal(res2.status, 200);
    assert.equal(maxConcurrent, 2, "Expected both requests to execute concurrently");

    const body1 = await res1.json();
    assert.equal(body1.skinType, "oily");
    assert.ok(Array.isArray(body1.products) && body1.products.length > 0);
  } finally {
    await srv.close();
  }
});

test("POST /analyze enforces per-IP rate limit while allowing other IPs and sparing 422 errors", async () => {
  const router = createApiRouter({
    mockMode: true,
    limiter: createAnalyzeLimiter({
      windowMs: 60_000,
      maxPerWindow: 2,
      dailyMaxPerIp: 5,
      burstMaxPerWindow: 10,
    }),
  });

  const srv = await startTestServer(createApp({ corsOrigins: [], apiRoutes: router }));
  try {
    const validImg = createMinimalPng(500, 500);
    const tooSmallImg = createMinimalPng(100, 100);

    // 422 validation error should NOT consume the 2-scan IP quota
    const badRes = await fetch(`${srv.baseUrl}/analyze`, {
      method: "POST",
      headers: { "X-Forwarded-For": "203.0.113.50:40001" },
      body: buildMultipartForm(tooSmallImg),
    });
    assert.equal(badRes.status, 422);

    // Two valid scans from same IP (even with changing ephemeral Azure ports) succeed
    const ok1 = await fetch(`${srv.baseUrl}/analyze`, {
      method: "POST",
      headers: { "X-Forwarded-For": "203.0.113.50:40002" },
      body: buildMultipartForm(validImg),
    });
    const ok2 = await fetch(`${srv.baseUrl}/analyze`, {
      method: "POST",
      headers: { "X-Forwarded-For": "203.0.113.50:40003" },
      body: buildMultipartForm(validImg),
    });
    assert.equal(ok1.status, 200);
    assert.equal(ok2.status, 200);

    // 3rd scan from same IP is rate limited (429)
    const blocked = await fetch(`${srv.baseUrl}/analyze`, {
      method: "POST",
      headers: { "X-Forwarded-For": "203.0.113.50:40004" },
      body: buildMultipartForm(validImg),
    });
    assert.equal(blocked.status, 429);
    assert.ok(blocked.headers.get("retry-after"));

    // Different user IP still succeeds
    const otherUser = await fetch(`${srv.baseUrl}/analyze`, {
      method: "POST",
      headers: { "X-Forwarded-For": "203.0.113.99:50001" },
      body: buildMultipartForm(validImg),
    });
    assert.equal(otherUser.status, 200);
  } finally {
    await srv.close();
  }
});

test("CORS allows configured origins, rejects disallowed origins, and legacy booth routes return 404", async () => {
  const router = createApiRouter({ mockMode: true });
  const srv = await startTestServer(
    createApp({ corsOrigins: ["https://meloniq.azurestaticapps.net"], apiRoutes: router })
  );
  try {
    const allowed = await fetch(`${srv.baseUrl}/api/health`, {
      headers: { Origin: "https://meloniq.azurestaticapps.net" },
    });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get("access-control-allow-origin"), "https://meloniq.azurestaticapps.net");

    const disallowed = await fetch(`${srv.baseUrl}/api/health`, {
      headers: { Origin: "https://evil.example.com" },
    });
    assert.equal(disallowed.status, 403);

    const legacyBooth = await fetch(`${srv.baseUrl}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: "data:image/jpeg;base64,abc" }),
    });
    assert.equal(legacyBooth.status, 404);
  } finally {
    await srv.close();
  }
});

test("SERVE_STATIC serves frontend index.html on GET / while keeping API endpoints and CF-Connecting-IP rate limits active", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "meloniq-static-"));
  fs.writeFileSync(path.join(tempDir, "index.html"), "<!doctype html><html><body>Meloniq Static</body></html>");

  const router = createApiRouter({
    mockMode: true,
    limiter: createAnalyzeLimiter({
      windowMs: 60_000,
      maxPerWindow: 1,
      dailyMaxPerIp: 5,
      burstMaxPerWindow: 10,
      trustCloudflare: true,
    }),
  });

  const srv = await startTestServer(
    createApp({ corsOrigins: [], serveStatic: true, staticDir: tempDir, apiRoutes: router })
  );

  try {
    const pageRes = await fetch(`${srv.baseUrl}/`);
    assert.equal(pageRes.status, 200);
    assert.match(await pageRes.text(), /Meloniq Static/);

    const healthRes = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, "ok");

    const img = createMinimalPng(500, 500);
    const phone1First = await fetch(`${srv.baseUrl}/analyze`, {
      method: "POST",
      headers: { "CF-Connecting-IP": "203.0.113.10" },
      body: buildMultipartForm(img),
    });
    const phone1Second = await fetch(`${srv.baseUrl}/analyze`, {
      method: "POST",
      headers: { "CF-Connecting-IP": "203.0.113.10" },
      body: buildMultipartForm(img),
    });
    const phone2First = await fetch(`${srv.baseUrl}/analyze`, {
      method: "POST",
      headers: { "CF-Connecting-IP": "203.0.113.11" },
      body: buildMultipartForm(img),
    });

    assert.equal(phone1First.status, 200);
    assert.equal(phone1Second.status, 429);
    assert.equal(phone2First.status, 200);
  } finally {
    await srv.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
