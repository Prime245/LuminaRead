const crypto = require("crypto");

// Warm-instance audio cache so replaying sentences is 0ms and saves quota
const AUDIO_CACHE = new Map();
const MAX_AUDIO_CACHE = 60;
const AUDIO_TTL_MS = 1000 * 60 * 30;

const SUPPORTED_LANGS = {
  en: { code: "en", bcp47: "en-US", label: "English" },
  ur: { code: "ur", bcp47: "ur-PK", label: "Urdu" },
  hi: { code: "hi", bcp47: "hi-IN", label: "Hindi" },
  tr: { code: "tr", bcp47: "tr-TR", label: "Turkish" }
};

function pcm16ToWavBuffer(pcmBuffer, sampleRate = 24000, numChannels = 1) {
  const byteRate = sampleRate * numChannels * 2;
  const blockAlign = numChannels * 2;
  const wav = Buffer.alloc(44 + pcmBuffer.length);

  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + pcmBuffer.length, 4);
  wav.write("WAVE", 8);
  wav.write("fmt ", 12);
  wav.writeUInt32LE(16, 16); // PCM chunk size
  wav.writeUInt16LE(1, 20);  // Audio format 1 = PCM
  wav.writeUInt16LE(numChannels, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(byteRate, 28);
  wav.writeUInt16LE(blockAlign, 32);
  wav.writeUInt16LE(16, 34); // 16-bit
  wav.write("data", 36);
  wav.writeUInt32LE(pcmBuffer.length, 40);
  pcmBuffer.copy(wav, 44);
  return wav;
}

function readAudioCache(key) {
  const hit = AUDIO_CACHE.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > AUDIO_TTL_MS) {
    AUDIO_CACHE.delete(key);
    return null;
  }
  AUDIO_CACHE.delete(key);
  AUDIO_CACHE.set(key, hit);
  return hit;
}

function writeAudioCache(key, buffer, mimeType, provider) {
  if (AUDIO_CACHE.size >= MAX_AUDIO_CACHE) {
    const oldest = AUDIO_CACHE.keys().next().value;
    if (oldest) AUDIO_CACHE.delete(oldest);
  }
  AUDIO_CACHE.set(key, { buffer, mimeType, provider, ts: Date.now() });
}

async function tryGeminiNeuralTts(text, mode, apiKey) {
  if (!apiKey) return null;
  const voiceName = mode === "study" ? "Puck" : "Kore";
  const ttsModels = ["gemini-3.8-flash-lite-tts", "gemini-2.5-flash-preview-tts"];

  for (const model of ttsModels) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text }] }],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName }
                }
              }
            }
          }),
          signal: controller.signal
        }
      );
      if (!res.ok) continue;
      const data = await res.json();
      const inline = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (inline?.data) {
        const rawBytes = Buffer.from(inline.data, "base64");
        const mime = String(inline.mimeType || "").toLowerCase();
        if (mime.includes("wav") || mime.includes("mp3") || mime.includes("mpeg")) {
          return { buffer: rawBytes, mimeType: inline.mimeType, provider: model };
        }
        const rateMatch = mime.match(/rate=(\d+)/);
        const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
        return {
          buffer: pcm16ToWavBuffer(rawBytes, sampleRate, 1),
          mimeType: "audio/wav",
          provider: model
        };
      }
    } catch {
      // Fall through to next model or fallback TTS
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

function splitTtsChunks(text, maxLen = 185) {
  const words = text.split(/\s+/).filter(Boolean);
  const chunks = [];
  let cur = "";
  for (const w of words) {
    if (cur && (cur.length + w.length + 1) > maxLen) {
      chunks.push(cur);
      cur = w;
    } else {
      cur = cur ? `${cur} ${w}` : w;
    }
  }
  if (cur) chunks.push(cur);
  return chunks.slice(0, 6);
}

async function tryPublicStreamTts(text, langCode) {
  const chunks = splitTtsChunks(text, 185);
  const buffers = [];
  for (const chunk of chunks) {
    const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(langCode)}&q=${encodeURIComponent(chunk)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
        },
        signal: controller.signal
      });
      if (!res.ok) return null;
      const arrBuf = await res.arrayBuffer();
      buffers.push(Buffer.from(arrBuf));
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  if (!buffers.length) return null;
  return {
    buffer: Buffer.concat(buffers),
    mimeType: "audio/mpeg",
    provider: "google-tts-fallback"
  };
}

async function translateArrayFallback(texts, targetLang) {
  const joined = texts.join("\n ||| \n");
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(joined)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: controller.signal
    });
    if (!res.ok) return null;
    const data = await res.json();
    const full = (data?.[0] || []).map(seg => seg?.[0] || "").join("");
    return full.split(/\s*\|\|\|\s*/);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (req.body?.action === "translate_fallback") {
    const { texts, targetLang } = req.body;
    if (!Array.isArray(texts) || !texts.length || !SUPPORTED_LANGS[targetLang]) {
      return res.status(400).json({ error: "Invalid translation payload" });
    }
    const translated = await translateArrayFallback(texts.slice(0, 35), targetLang);
    if (!translated) {
      return res.status(502).json({ error: "Translation fallback unavailable" });
    }
    return res.status(200).json({ translated });
  }

  const { text, lang = "en", mode = "story", preferFastFallback = false } = req.body || {};
  const cleanText = String(text || "").trim().slice(0, 900);
  if (!cleanText) {
    return res.status(400).json({ error: "Missing text for TTS" });
  }

  const langInfo = SUPPORTED_LANGS[lang] || SUPPORTED_LANGS.en;
  const cacheKey = crypto
    .createHash("sha256")
    .update(`${langInfo.code}|${mode}|${preferFastFallback ? "fast" : "neural"}|${cleanText}`)
    .digest("hex");

  const cached = readAudioCache(cacheKey);
  if (cached) {
    return res.status(200).json({
      audioBase64: cached.buffer.toString("base64"),
      mimeType: cached.mimeType,
      provider: cached.provider,
      cached: true
    });
  }

  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  let result = null;

  if (!preferFastFallback && apiKey) {
    result = await tryGeminiNeuralTts(cleanText, mode, apiKey);
  }
  if (!result) {
    result = await tryPublicStreamTts(cleanText, langInfo.code);
  }

  if (!result) {
    return res.status(502).json({ error: "Multilingual TTS temporarily unavailable." });
  }

  writeAudioCache(cacheKey, result.buffer, result.mimeType, result.provider);
  return res.status(200).json({
    audioBase64: result.buffer.toString("base64"),
    mimeType: result.mimeType,
    provider: result.provider,
    cached: false
  });
};
