const crypto = require("crypto");

// Lightweight warm-instance LRU cache to avoid duplicate Gemini calls and preserve Free-Tier quota
const RESPONSE_CACHE = new Map();
const MAX_CACHE_ENTRIES = 80;
const CACHE_TTL_MS = 1000 * 60 * 30; // 30 minutes

function getCacheKey(prompt, schema, mode) {
  const hash = crypto.createHash("sha256");
  hash.update(String(mode || "json"));
  hash.update("|");
  hash.update(prompt);
  if (schema) {
    hash.update("|");
    hash.update(JSON.stringify(schema));
  }
  return hash.digest("hex");
}

function readCache(key) {
  const hit = RESPONSE_CACHE.get(key);
  if (!hit) return null;
  if (Date.now() - hit.timestamp > CACHE_TTL_MS) {
    RESPONSE_CACHE.delete(key);
    return null;
  }
  // Refresh LRU order
  RESPONSE_CACHE.delete(key);
  RESPONSE_CACHE.set(key, hit);
  return hit;
}

function writeCache(key, payload) {
  if (RESPONSE_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = RESPONSE_CACHE.keys().next().value;
    if (oldestKey) RESPONSE_CACHE.delete(oldestKey);
  }
  RESPONSE_CACHE.set(key, { ...payload, timestamp: Date.now() });
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "Set GEMINI_API_KEY in .env (local) or Vercel Environment Variables."
    });
  }

  const {
    prompt,
    responseJsonSchema,
    maxOutputTokens = 4096,
    temperature = 0.35,
    bypassCache = false
  } = req.body || {};

  if (!prompt || typeof prompt !== "string") {
    return res.status(400).json({ error: "Missing prompt" });
  }

  const cacheKey = getCacheKey(prompt, responseJsonSchema, "json");
  if (!bypassCache) {
    const cached = readCache(cacheKey);
    if (cached) {
      return res.status(200).json({
        text: cached.text,
        model: cached.model,
        usage: cached.usage,
        cached: true,
        latencyMs: 0
      });
    }
  }

  // Fast Free-Tier friendly model cascade
  const models = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-2.5-flash"
  ];
  const totalTimeoutMs = 45000;
  const startedAt = Date.now();
  const deadline = startedAt + totalTimeoutMs;

  const safeMaxTokens = Math.min(8192, Math.max(512, Number(maxOutputTokens) || 4096));
  const generationConfig = {
    responseMimeType: "application/json",
    maxOutputTokens: safeMaxTokens,
    temperature: Number(temperature) || 0.35
  };
  if (responseJsonSchema) {
    generationConfig.responseJsonSchema = responseJsonSchema;
  }

  let lastError = "Gemini request failed";

  for (const model of models) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 1500) break;

    const perModelTimeout = Math.min(remainingMs, 24000);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), perModelTimeout);
    let response, data;

    try {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig
          }),
          signal: controller.signal
        }
      );
      data = await response.json();
    } catch (err) {
      lastError = controller.signal.aborted
        ? `Gemini timed out on ${model}, trying fallback...`
        : err.message;
      continue;
    } finally {
      clearTimeout(timeoutId);
    }

    const candidate = data?.candidates?.[0];
    if (response.ok && candidate?.finishReason === "MAX_TOKENS") {
      lastError = `Gemini reached the output token limit on ${model}; try a smaller lesson.`;
      continue;
    }

    const text = candidate?.content?.parts?.[0]?.text;
    if (response.ok && text) {
      const usage = {
        promptTokens: data?.usageMetadata?.promptTokenCount || 0,
        outputTokens: data?.usageMetadata?.candidatesTokenCount || 0,
        totalTokens: data?.usageMetadata?.totalTokenCount || 0
      };
      const latencyMs = Date.now() - startedAt;
      writeCache(cacheKey, { text, model, usage });
      return res.status(200).json({
        text,
        model,
        usage,
        cached: false,
        latencyMs
      });
    }

    lastError = data?.error?.message || `HTTP ${response.status} on ${model}`;
    // Stop immediately on auth / invalid key errors
    if ([401, 403].includes(response.status)) break;
  }

  return res.status(502).json({
    error:
      lastError === "Gemini request failed"
        ? `Gemini request exceeded its ${totalTimeoutMs / 1000}-second time budget.`
        : lastError
  });
};
