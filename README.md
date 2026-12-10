# LuminaRead AI (v2.0)

Fast, dual-mode **Story & Study Book Companion** that turns any searched or uploaded book into immersive Story narratives, interactive Systems Blueprints, active-recall flashcards, mastery quizzes, and data-driven analytics graphs — optimized to run at **$0 spend on the Google Gemini Free Tier**.

---

## Key Upgrades in v2.0

- **3–4x Faster Gemini Flash-Lite Pipeline ($0 Free Tier Default):**
  - Replaced bloated inline XML SVG generation inside LLM JSON payloads with compact semantic `visualScene` + quantitative `graphData` descriptors (~65% fewer output tokens), cutting chapter generation latency to **~1.2–2.8 seconds** on `gemini-3.5-flash-lite` (with automatic fallback to `gemini-3.1-flash-lite` and `gemini-2.5-flash`).
  - Added a warm-instance **LRU response cache** in `/api/gemini` and **idle lookahead chapter prefetching** so subsequent chapters open in **0ms**.
  - Optional **$3.00 Safety Spend Guard** in the AI Engine modal tracks token telemetry and caps spend automatically if a personal paid API key is ever supplied.
- **Studio Multi-Layer Canvas & Interactive Vector Visuals (`visuals.js`):**
  - **Story Mode:** High-DPI atmospheric procedural Canvas (8 curated themes with volumetric light rays, celestial embers, and parallax ridges) paired with crisp thematic vector centerpieces, archetype badges, fullscreen lightbox, and **1600×730 PNG snapshot download**.
  - **Study Mode:** High-DPI dark-blueprint schematic with interactive 4-node causal flow & feedback loop inspection tooltips.
- **Interactive 3-Chart Analytics Suite:**
  - **Smooth Cubic-Bezier Trajectory & Retention Curve** with gradient area fill, crosshair guide, and delta hover tooltips.
  - **Analytical Pillars & Leverage Weights** with rounded gradient bars and hover tier insights.
  - **5-Axis Cognitive & Live Mastery Radar** overlaying the chapter's conceptual profile against your live flashcard, completion, and quiz mastery.
- **Storage, Upload & UX Improvements:**
  - **IndexedDB + LocalStorage Hybrid Persistence:** Full uploaded books, chapter completions, mastered flashcards, and quiz scores persist across refreshes without hitting browser `localStorage` 5MB limits.
  - **Lazy-Loaded PDF Engine & Smart Heading Detection:** `pdf.js` loads on demand only when uploading a `.pdf` (up to 150 pages non-blocking with live progress bar and drag-and-drop support).
  - **Instant AI Chapter Lens:** 1-click *Explain Simply*, *3-Step Action Plan*, *Critical Counterpoint*, or custom Q&A for any chapter.
- **Multilingual Text & Neural Voice Translation (English, Urdu, Hindi, Turkish):**
  - Switch any lesson, 4-Act Book Story, flashcard deck, mastery quiz, or AI Chapter Lens answer between **English (`en`)**, **Urdu (`اردو`)**, **Hindi (`हिंदी`)**, and **Turkish (`Türkçe`)** with IndexedDB caching for **0ms** repeat toggles.
  - Scoped **Right-to-Left (RTL)** Nastaliq/Naskh typography for Urdu and Devanagari typography for Hindi without disrupting dashboard controls.
  - **Dual-Engine Multilingual Voice Narration (`/api/tts`):** Combines Gemini Neural TTS (`gemini-3.8-flash-lite-tts` 24kHz WAV), automatic cloud stream TTS fallback, and native device voices with next-sentence audio lookahead prefetching so Urdu, Hindi, and Turkish narration plays reliably on every browser and device.

---

## Run Locally (`npm start`)

1. Copy `.env.example` to `.env` and add your free Google AI Studio key:
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   PORT=3000
   ```
2. Start the zero-dependency local server:
   ```bash
   npm start
   ```
3. Open `http://localhost:3000` in your browser. (Even without an API key, Smart Local Synthesis Mode works out of the box!)

---

## Deploy to Vercel (With Shared `GEMINI_API_KEY`)

1. Push this repository to GitHub and import it into **Vercel** (`vercel deploy`).
2. In **Vercel Dashboard → Project Settings → Environment Variables**, add:
   - **Name:** `GEMINI_API_KEY`
   - **Value:** Your Google Gemini API key
3. Redeploy. Visitors automatically use the server-side `/api/gemini` endpoint without exposing your key to browsers.
