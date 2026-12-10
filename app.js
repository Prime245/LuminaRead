/* ==========================================================================
   LUMINAREAD AI — FAST CORE APPLICATION ENGINE (v2.0)
   Free-Tier Optimized ($0 Default), IndexedDB Cache, Prefetch & Rich Features
   ========================================================================== */

window.currentMode = "story";
window.activeChapterIdx = 0;
window.visualSeed = 101;
window.currentLang = localStorage.getItem("luminaread_lang_v1") || "en";

const LANG_META = {
  en: { code: "en", name: "English", nativeName: "English", bcp47: "en-US", prefix: "en", rtl: false },
  ur: { code: "ur", name: "Urdu", nativeName: "اردو", bcp47: "ur-PK", prefix: "ur", rtl: true },
  hi: { code: "hi", name: "Hindi", nativeName: "हिंदी", bcp47: "hi-IN", prefix: "hi", rtl: false },
  tr: { code: "tr", name: "Turkish", nativeName: "Türkçe", bcp47: "tr-TR", prefix: "tr", rtl: false }
};
if (!LANG_META[window.currentLang]) window.currentLang = "en";

let voiceEngineMode = localStorage.getItem("luminaread_voice_engine_v1") || "auto";
let activeCloudAudio = null;
let ttsSessionId = 0;
const clientTtsBlobCache = new Map();
const inFlightTranslations = new Map();

let activeStageTab = "lesson";
let storyDrawerOpen = false;
let fontSizeIdx = Number(localStorage.getItem("luminaread_font_idx") || "1"); // 0=compact, 1=normal, 2=large
let lastSearchCandidates = [];
let forceTopCount = null;
let lastCertaintyScore = 92;

let isSpeaking = false;
let speechRate = 1.0;
let selectedVoiceURI = "";
let availableVoices = [];
let audioCtx = null;
let ambientNodes = [];
let ambientGain = null;

let pomoSeconds = 25 * 60;
let pomoInterval = null;

// Persistent Mastery, Completion & Quiz State
const PROGRESS_STORAGE_KEY = "luminaread_progress_v2";
const COVER_CACHE_KEY = "luminaread_cover_cache_v1";
const USAGE_STATS_KEY = "luminaread_usage_stats_v1";
const SHELF_KEY = "luminaread_user_bookshelf_v1";
const ACTIVE_BOOK_KEY = "luminaread_active_book_title_v1";

const savedProgress = loadJsonStorage(PROGRESS_STORAGE_KEY, {
  masteredDefs: [],
  completedChapters: [],
  quizAnswers: {}
});
const masteredDefs = new Set(savedProgress.masteredDefs || []);
const completedChapters = new Set(savedProgress.completedChapters || []);
const quizAnswersState = savedProgress.quizAnswers || {};
const dirtyTabs = new Set(["summary", "quiz", "notes"]);

let usageStats = loadJsonStorage(USAGE_STATS_KEY, {
  totalCalls: 0,
  promptTokens: 0,
  outputTokens: 0,
  estimatedPaidUsd: 0,
  lastLatencyMs: 0
});

let aiConfig = loadJsonStorage("luminaread_ai_config", null) || {
  provider: "gemini",
  ollamaUrl: "http://localhost:11434",
  ollamaModel: "llama3.2",
  apiKey: "",
  openaiModel: "gpt-4o-mini",
  prefetchNext: true,
  enforceBudgetCap: true,
  budgetCapUsd: 3.0
};
if (aiConfig.provider === "ollama" && !localStorage.getItem("luminaread_ai_config")) {
  aiConfig.provider = "gemini";
}
if (typeof aiConfig.prefetchNext !== "boolean") aiConfig.prefetchNext = true;
if (typeof aiConfig.enforceBudgetCap !== "boolean") aiConfig.enforceBudgetCap = true;

const inFlightRequests = new Map();
let prefetchTimer = null;

function loadJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function persistProgressState() {
  try {
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify({
      masteredDefs: Array.from(masteredDefs),
      completedChapters: Array.from(completedChapters),
      quizAnswers: quizAnswersState
    }));
  } catch (e) {
    console.warn("Could not persist progress state", e);
  }
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
window.escapeHtml = escapeHtml;

function showToast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.add("hidden"), 2800);
}
window.showToast = showToast;

/* ==========================================================================
   INDEXEDDB HYBRID BOOK STORAGE (Eliminates 5MB localStorage bottleneck)
   ========================================================================== */
const LuminaDB = {
  dbPromise: null,
  open() {
    if (this.dbPromise) return this.dbPromise;
    if (!("indexedDB" in window)) return Promise.resolve(null);
    this.dbPromise = new Promise((resolve) => {
      const req = indexedDB.open("luminaread_books_v2", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("books")) {
          db.createObjectStore("books", { keyPath: "slug" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    return this.dbPromise;
  },
  async putBook(book) {
    const db = await this.open();
    if (!db || !book?.title) return;
    const slug = normalizeStr(book.title);
    return new Promise((resolve) => {
      try {
        const tx = db.transaction("books", "readwrite");
        tx.objectStore("books").put({ slug, updatedAt: Date.now(), book });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  },
  async getBook(title) {
    const db = await this.open();
    if (!db || !title) return null;
    const slug = normalizeStr(title);
    return new Promise((resolve) => {
      try {
        const tx = db.transaction("books", "readonly");
        const req = tx.objectStore("books").get(slug);
        req.onsuccess = () => resolve(req.result?.book || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  },
  async deleteBook(title) {
    const db = await this.open();
    if (!db || !title) return;
    const slug = normalizeStr(title);
    return new Promise((resolve) => {
      try {
        const tx = db.transaction("books", "readwrite");
        tx.objectStore("books").delete(slug);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }
};

/* ==========================================================================
   CURATED STARTER BOOK LIBRARY
   ========================================================================== */
const BOOK_LIBRARY = {
  "atomic-habits": {
    title: "Atomic Habits",
    author: "James Clear",
    year: "2018",
    category: "Behavioral Psychology & Systems",
    coverEmoji: "⚛️",
    coverUrl: "https://covers.openlibrary.org/b/id/10521270-L.jpg",
    summaryIntro: "Imagine two pilots taking off from Los Angeles bound for New York. Before takeoff, one pilot adjusts the heading by just 3.5 degrees south. At first, nobody notices. Yet across the continent, that tiny shift lands the plane in Washington D.C. instead of New York. Atomic Habits is the story of how invisible daily adjustments reshape human destiny.",
    storyActs: [
      { act: "Act I: The Invisible Compass", title: "Why Tiny Changes Outperform Grand Ambitions", story: "Our hero begins trapped in the Valley of Disappointment, working hard for weeks with zero visible reward. Then they discover the secret of the melting ice cube: ice sits at 29, 30, and 31 degrees with no change, until a single degree shift to 32 unleashes a torrent." },
      { act: "Act II: The Mirror of Identity", title: "Becoming the Architect Instead of the Prisoner", story: "Most travelers try to change what they do without changing who they believe they are. In Act Two, the protagonist casts tiny daily votes for a new self-image." },
      { act: "Act III: The Four Laws of the Forge", title: "Designing Environments Where Good Choices Are Automatic", story: "Rather than relying on exhausting willpower, our protagonist redesigns the castle itself, placing tools of craft in plain sight, shrinking action to two minutes, and celebrating every stone laid." },
      { act: "Act IV: The Goldilocks Mastery", title: "Staying on the Edge of Flow Without Complacency", story: "At the summit, the master learns that habits make actions automatic, while deliberate reflection keeps skill alive." }
    ],
    chapters: [
      {
        number: 1,
        title: "The Surprising Power of Tiny 1% Shifts",
        aiEnhanced: true,
        visualScene: {
          theme: "alchemical_garden",
          symbol: "tree",
          headline: "1% Marginal Gains & The Latent Threshold",
          nodes: [
            { label: "1% Marginal Gains", role: "01 • INPUT", detail: "Improving every micro-component by 1% daily compounds to 37.78x over a year." },
            { label: "Latent Plateau", role: "02 • MECHANISM", detail: "Stored effort accumulates invisibly below the surface like bamboo roots before erupting." },
            { label: "Systemic Mastery", role: "03 • OUTCOME", detail: "Continuous daily systems reliably outperform static goal obsession." }
          ]
        },
        storyVisualCaption: "Studio Scene: Root-to-crown compounding growth across the Plateau of Latent Potential.",
        studyVisualCaption: "Systems Blueprint: Marginal Gains → Latent Threshold → Exponential Output Loop.",
        storyNarrative: [
          "In 2003, British Cycling had endured nearly a century of mediocrity, winning just a single gold medal in a hundred years and being turned away by bike manufacturers who feared their brand would suffer.",
          "Then arrived Dave Brailsford with a quiet philosophy called the aggregation of marginal gains: break everything about riding a bicycle down and improve each tiny piece by just one percent.",
          "They redesigned bike seats, rubbed alcohol on tires for grip, tested massage gels, and even taught riders how to wash their hands to avoid catching colds during training.",
          "No single adjustment looked heroic on its own, yet just five years later at the Beijing Olympics, British riders captured 60 percent of all available gold medals.",
          "Like an ice cube sitting in a cold room that suddenly melts at 32 degrees, your daily habits store invisible potential until you cross the Plateau of Latent Potential."
        ],
        studyNarrative: [
          "Core Principle: Behavioral outcomes follow a non-linear compounding trajectory governed by Vf = V0(1 + r)^t.",
          "A 1% daily improvement (1.01^365 = 37.78) yields a 37.8x capability gain over one year, whereas a 1% daily decline degrades performance to 0.03.",
          "The Plateau of Latent Potential describes the phase lag between behavioral input and observable output, frequently misdiagnosed as failure inside the Valley of Disappointment.",
          "Systems vs. Goals: Goals specify static endpoints, whereas Systems engineer the continuous feedback loops that produce sustainable results."
        ],
        storyMoral: "An ice cube sits at 28, 30, and 31 degrees without melting—yet no heat was wasted. At 32 degrees, one tiny shift unleashes the thaw.",
        studyTakeaway: "Optimize daily system throughput rather than static goals; surviving the non-linear lag phase unlocks exponential compounding.",
        storyCharacters: ["Dave Brailsford (The Systems Architect)", "British Cycling Team (The Underdogs)", "The 32°F Ice Cube (Threshold Metaphor)"],
        storyNextBridge: "Once you see how tiny 1% shifts compound, Chapter 2 reveals why reshaping your identity is the fastest way to make habits stick permanently.",
        chapterSummary: "Small 1% daily improvements compound exponentially over time, though early progress hides inside the Valley of Disappointment. Lasting mastery comes from engineering daily systems rather than fixating on goals.",
        pointsToRemember: [
          "1% better every day for 365 days compounds to 37.78x; 1% worse erodes capability to 0.03.",
          "Breakthroughs are delayed harvests of many prior actions crossing a critical threshold.",
          "Winners and losers share identical goals—daily systems are the true differentiator.",
          "Persist through the Valley of Disappointment by trusting process feedback loops."
        ],
        topicsCovered: ["Marginal Gains", "Compound Curves", "Plateau of Latent Potential", "Systems vs. Goals"],
        definitions: [
          { term: "Aggregation of Marginal Gains", cat: "Core Principle", def: "Isolating every micro-component of a process and improving each by 1% for cumulative exponential advantage.", ex: "Optimizing sleep pillows, tire grip, and handwashing simultaneously." },
          { term: "Plateau of Latent Potential", cat: "System Dynamics", def: "The threshold phase where accumulated effort stores energy invisibly before triggering a visible breakthrough.", ex: "Bamboo growing underground roots for 5 years before shooting 90 feet in 6 weeks." },
          { term: "Valley of Disappointment", cat: "Cognitive Bias", def: "The discouraging early gap between linear human expectations and exponential compounding reality.", ex: "Quitting workouts in week 3 because visible physique changes lag neural adaptation." }
        ],
        graphData: {
          chart1Title: "Compound Habit Trajectory vs. Linear Expectation",
          chart2Title: "Behavioral Leverage Pillars",
          lineLabels: ["M1", "M2", "M4", "M6", "M9", "M12"],
          primarySeries: [4, 9, 18, 34, 64, 98],
          secondarySeries: [16, 32, 48, 64, 80, 92],
          primaryLabel: "1% Compound Output",
          secondaryLabel: "Linear Expectation",
          barLabels: ["System Design", "Daily Consistency", "Environment", "Raw Willpower"],
          barValues: [95, 92, 87, 31],
          radarValues: [90, 96, 86, 94, 93]
        },
        quiz: [
          { q: "Why do most people abandon productive habits during the first few weeks?", options: ["They expect linear progress and lose motivation in the Valley of Disappointment", "1% improvements mathematically cancel out over time", "Goals matter more than daily processes"], answer: 0, explanation: "Compounding starts flat before curving steeply upward, creating an early gap below linear expectations." },
          { q: "What distinguishes Systems from Goals according to James Clear?", options: ["Goals are about outcomes you want; Systems are the daily processes that generate those outcomes", "Goals are permanent while Systems are one-time events", "Systems require no feedback"], answer: 0, explanation: "Fixing the daily system automatically resolves the downstream outcome." },
          { q: "Mathematically, what does improving by 1% every day for 365 days yield?", options: ["3.65x", "37.78x", "12.0x"], answer: 1, explanation: "1.01 raised to the 365th power equals 37.78." }
        ]
      },
      {
        number: 2,
        title: "How Your Habits Shape Your Identity (and Vice Versa)",
        aiEnhanced: true,
        visualScene: {
          theme: "compass_voyage",
          symbol: "compass",
          headline: "Identity-Driven Habits: Casting Daily Votes",
          nodes: [
            { label: "Core Identity", role: "01 • INPUT", detail: "Who you believe you are ('I am a writer') anchors long-term behavior." },
            { label: "Daily Habit Votes", role: "02 • MECHANISM", detail: "Each small action is a vote providing evidence for your new identity." },
            { label: "Intrinsic Pride", role: "03 • OUTCOME", detail: "When behavior aligns with self-image, willpower friction disappears." }
          ]
        },
        storyVisualCaption: "Studio Scene: The three concentric rings of change—Outcome, Process, and Core Identity.",
        studyVisualCaption: "Systems Blueprint: Belief Anchor → Behavioral Vote → Identity Reinforcement Loop.",
        storyNarrative: [
          "Two people are offered a cigarette at a party; the first tenses up and says, 'No thanks, I am trying to quit,' still seeing themselves as a smoker fighting temptation.",
          "The second smiles calmly and says, 'No thanks, I am not a smoker'—a tiny shift in words that signals a complete transformation in identity.",
          "True behavior change is like an onion with three layers: outcomes on the outside, processes in the middle, and your deepest self-image glowing at the core.",
          "Every action you take today acts like a ballot dropped into a glass jar: one page written does not make a novelist, yet three hundred daily ballots prove beyond doubt who you have become."
        ],
        studyNarrative: [
          "Three Layers of Behavior Change: (1) Outcome-based focuses on external results, (2) Process-based modifies routines, and (3) Identity-based updates core self-beliefs.",
          "Cognitive dissonance sabotages habits that conflict with existing self-identity; sustainable change requires aligning daily actions with desired identity.",
          "Bidirectional Feedback Loop: Habits embody identity, while repeated micro-behaviors generate empirical evidence ('votes') that recalibrate self-concept."
        ],
        storyMoral: "Every tiny habit is a vote cast in favor of the person you wish to become—you don't need a unanimous election, just a majority.",
        studyTakeaway: "Anchor habits in identity ('Who do I become?') rather than outcomes ('What do I get?') to eliminate cognitive dissonance.",
        storyCharacters: ["The Identity Architect (Inner Self)", "The Three Concentric Rings (Outcome, Process, Identity)", "The Ballot Jar (Daily Evidence)"],
        storyNextBridge: "With identity anchored at the center, the next lessons unveil the Four Laws of Behavior Change—turning cues, cravings, responses, and rewards into an effortless engine.",
        chapterSummary: "Lasting habit change starts from the inside out—shifting focus from what you want to achieve (outcomes) to who you wish to become (identity). Every small action serves as evidence that reinforces your self-image.",
        pointsToRemember: [
          "Change operates across 3 layers: Outcomes (what you get), Processes (what you do), and Identity (what you believe).",
          "Behaviors incongruent with your identity never last over the long run.",
          "Two-step identity shift: (1) Decide the type of person you want to be, (2) Prove it to yourself with small wins."
        ],
        topicsCovered: ["Identity-Based Habits", "Three Layers of Change", "Behavioral Votes", "Self-Image Alignment"],
        definitions: [
          { term: "Identity-Based Habits", cat: "Behavioral Architecture", def: "Building habits by starting with who you wish to become rather than the external outcome you want.", ex: "Saying 'I am a runner' instead of 'I need to run a 10K'." },
          { term: "Behavioral Voting", cat: "Reinforcement", def: "Treating each micro-action as empirical evidence that strengthens a chosen self-concept.", ex: "Studying 15 minutes daily casts a vote that you are a disciplined scholar." },
          { term: "Identity Friction", cat: "Cognitive Dissonance", def: "Internal resistance experienced when new routines contradict old self-labels.", ex: "Sabotaging study plans because you still label yourself 'bad at math'." }
        ],
        graphData: {
          chart1Title: "12-Month Habit Adherence: Identity vs. Outcome Focus",
          chart2Title: "Retention Drivers Across Behavior Layers",
          lineLabels: ["W2", "M1", "M3", "M6", "M9", "M12"],
          primarySeries: [88, 86, 84, 87, 91, 94],
          secondarySeries: [85, 64, 38, 24, 18, 14],
          primaryLabel: "Identity-Anchored",
          secondaryLabel: "Outcome-Only",
          barLabels: ["Identity Alignment", "Small Win Evidence", "Process Clarity", "External Pressure"],
          barValues: [96, 91, 84, 29],
          radarValues: [93, 94, 84, 96, 92]
        },
        quiz: [
          { q: "Which layer sit at the deepest core of durable behavior change?", options: ["Identity (what you believe about yourself)", "Outcomes (the targets you set)", "External accountability"], answer: 0, explanation: "Identity drives processes, which in turn generate outcomes." },
          { q: "How is a new identity realistically built?", options: ["By casting small daily behavioral votes that provide evidence to yourself", "By repeating affirmations without taking action", "By waiting for dramatic life events"], answer: 0, explanation: "Self-belief follows concrete, repeated micro-evidence." }
        ]
      }
    ]
  }
};

window.activeBook = BOOK_LIBRARY["atomic-habits"];

/* ==========================================================================
   1. FAST AI ENGINE (COMPACT SCHEMA -> 3-4x FASTER FLASH-LITE)
   ========================================================================== */

// Compact schema: semantic visualScene + real quantitative graphData (no bloated raw SVG XML!)
const CHAPTER_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    cleanTitle: { type: "string" },
    storyNarrative: { type: "array", items: { type: "string" } },
    studyNarrative: { type: "array", items: { type: "string" } },
    storyMoral: { type: "string" },
    studyTakeaway: { type: "string" },
    storyCharacters: { type: "array", items: { type: "string" } },
    storyNextBridge: { type: "string" },
    chapterSummary: { type: "string" },
    pointsToRemember: { type: "array", items: { type: "string" } },
    topicsCovered: { type: "array", items: { type: "string" } },
    visualScene: {
      type: "object",
      properties: {
        theme: { type: "string" },
        symbol: { type: "string" },
        headline: { type: "string" },
        nodes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              label: { type: "string" },
              role: { type: "string" },
              detail: { type: "string" }
            },
            required: ["label", "role", "detail"]
          }
        }
      },
      required: ["theme", "symbol", "headline", "nodes"]
    },
    graphData: {
      type: "object",
      properties: {
        chart1Title: { type: "string" },
        chart2Title: { type: "string" },
        lineLabels: { type: "array", items: { type: "string" } },
        primarySeries: { type: "array", items: { type: "integer" } },
        secondarySeries: { type: "array", items: { type: "integer" } },
        primaryLabel: { type: "string" },
        secondaryLabel: { type: "string" },
        barLabels: { type: "array", items: { type: "string" } },
        barValues: { type: "array", items: { type: "integer" } },
        radarValues: { type: "array", items: { type: "integer" } }
      },
      required: [
        "chart1Title", "chart2Title", "lineLabels", "primarySeries",
        "secondarySeries", "primaryLabel", "secondaryLabel",
        "barLabels", "barValues", "radarValues"
      ]
    },
    definitions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          term: { type: "string" },
          cat: { type: "string" },
          def: { type: "string" },
          ex: { type: "string" }
        },
        required: ["term", "cat", "def", "ex"]
      }
    },
    quiz: {
      type: "array",
      items: {
        type: "object",
        properties: {
          q: { type: "string" },
          options: { type: "array", items: { type: "string" } },
          answer: { type: "integer" },
          explanation: { type: "string" }
        },
        required: ["q", "options", "answer", "explanation"]
      }
    }
  },
  required: [
    "cleanTitle", "storyNarrative", "studyNarrative", "storyMoral", "studyTakeaway",
    "storyCharacters", "storyNextBridge", "chapterSummary", "pointsToRemember",
    "topicsCovered", "visualScene", "graphData", "definitions", "quiz"
  ]
};

function chapterNeedsAI(ch) {
  return Boolean(ch && !ch.aiEnhanced);
}

function openAiModal() {
  document.getElementById("aiProviderSelect").value = aiConfig.provider;
  document.getElementById("ollamaUrlInput").value = aiConfig.ollamaUrl;
  document.getElementById("ollamaModelInput").value = aiConfig.ollamaModel;
  document.getElementById("apiKeyInput").value = aiConfig.apiKey || "";
  document.getElementById("openaiModelInput").value = aiConfig.openaiModel || "gpt-4o-mini";
  document.getElementById("prefetchToggleInput").checked = aiConfig.prefetchNext !== false;
  document.getElementById("budgetCapToggleInput").checked = aiConfig.enforceBudgetCap !== false;
  updateUsageTrackerUi();
  toggleAiProviderFields();
  document.getElementById("aiModal").classList.remove("hidden");
  if (aiConfig.provider === "ollama") detectOllamaModels();
}

function closeAiModal() {
  document.getElementById("aiModal").classList.add("hidden");
}

function toggleAiProviderFields() {
  const p = document.getElementById("aiProviderSelect").value;
  document.getElementById("ollamaFields").classList.toggle("hidden", p !== "ollama");
  document.getElementById("cloudApiFields").classList.toggle("hidden", p === "ollama");
  const oaGroup = document.getElementById("openaiModelGroup");
  if (oaGroup) oaGroup.classList.toggle("hidden", p !== "openai");
}

async function detectOllamaModels() {
  const url = (document.getElementById("ollamaUrlInput").value || "http://localhost:11434").replace(/\/$/, "");
  const statusEl = document.getElementById("ollamaStatus");
  statusEl.textContent = "Checking local Ollama...";
  try {
    const res = await fetch(`${url}/api/tags`);
    if (!res.ok) throw new Error("Not reachable");
    const data = await res.json();
    const models = (data.models || []).map(m => m.name);
    if (models.length) {
      statusEl.textContent = `✅ Connected! Models: ${models.slice(0, 4).join(", ")}`;
      if (!models.includes(document.getElementById("ollamaModelInput").value)) {
        document.getElementById("ollamaModelInput").value = models[0];
      }
    } else {
      statusEl.textContent = "⚠️ Ollama running, no models pulled yet.";
    }
  } catch {
    statusEl.textContent = "⚠️ Ollama not detected at localhost:11434";
  }
}

function saveAiSettings() {
  aiConfig = {
    provider: document.getElementById("aiProviderSelect").value,
    ollamaUrl: document.getElementById("ollamaUrlInput").value.trim().replace(/\/$/, "") || "http://localhost:11434",
    ollamaModel: document.getElementById("ollamaModelInput").value.trim() || "llama3.2",
    apiKey: document.getElementById("apiKeyInput").value.trim(),
    openaiModel: document.getElementById("openaiModelInput").value.trim() || "gpt-4o-mini",
    prefetchNext: document.getElementById("prefetchToggleInput").checked,
    enforceBudgetCap: document.getElementById("budgetCapToggleInput").checked,
    budgetCapUsd: 3.0
  };
  localStorage.setItem("luminaread_ai_config", JSON.stringify(aiConfig));
  updateUsageTrackerUi();
  closeAiModal();
  showToast(`🤖 AI Engine configured: ${aiConfig.provider.toUpperCase()}`);
  const ch = window.activeBook.chapters[window.activeChapterIdx];
  if (ch) generateChapterWithAI(ch, true);
}

function resetUsageStats() {
  usageStats = { totalCalls: 0, promptTokens: 0, outputTokens: 0, estimatedPaidUsd: 0, lastLatencyMs: 0 };
  localStorage.setItem(USAGE_STATS_KEY, JSON.stringify(usageStats));
  updateUsageTrackerUi();
  showToast("🔄 Usage stats reset to $0.000");
}

function recordTokenUsage(promptTokens = 0, outputTokens = 0, latencyMs = 0) {
  usageStats.totalCalls += 1;
  usageStats.promptTokens += promptTokens;
  usageStats.outputTokens += outputTokens;
  usageStats.lastLatencyMs = latencyMs;

  // Free tier server Gemini or Ollama = $0.000; only track conservative estimate if personal paid cloud key is used
  if (aiConfig.apiKey && ["openai", "groq", "gemini"].includes(aiConfig.provider)) {
    const inCost = (promptTokens / 1_000_000) * 0.25;
    const outCost = (outputTokens / 1_000_000) * 1.50;
    usageStats.estimatedPaidUsd += inCost + outCost;
  }
  localStorage.setItem(USAGE_STATS_KEY, JSON.stringify(usageStats));
  updateUsageTrackerUi();
}

function updateUsageTrackerUi() {
  const trackerEl = document.getElementById("spendTrackerText");
  if (trackerEl) trackerEl.textContent = `$${usageStats.estimatedPaidUsd.toFixed(4)} est.`;
  const badge = document.getElementById("engineSpeedBadge");
  if (badge) {
    const pLabel = aiConfig.provider === "gemini" ? "Flash-Lite" : aiConfig.provider.toUpperCase();
    const costLabel = aiConfig.apiKey ? `$${usageStats.estimatedPaidUsd.toFixed(2)}/${(aiConfig.budgetCapUsd || 3).toFixed(0)}` : "$0 Free";
    badge.textContent = usageStats.lastLatencyMs > 0
      ? `⚡ ${pLabel} • ${(usageStats.lastLatencyMs / 1000).toFixed(1)}s • ${costLabel}`
      : `⚡ ${pLabel} • ${costLabel}`;
  }
}

async function fetchJsonWithTimeout(url, options, timeoutMs = 45000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    let data;
    try {
      data = await response.json();
    } catch (error) {
      if (controller.signal.aborted) throw error;
      throw new Error(`Invalid JSON response (HTTP ${response.status})`);
    }
    return { response, data };
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s.`);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function callConfiguredLLM(promptText, responseSchema = null, opts = {}) {
  if (aiConfig.enforceBudgetCap && aiConfig.apiKey && usageStats.estimatedPaidUsd >= (aiConfig.budgetCapUsd || 3.0)) {
    throw new Error(`Safety cap ($${(aiConfig.budgetCapUsd || 3.0).toFixed(2)}) reached. Using $0 Smart Local Mode.`);
  }

  const startedAt = performance.now();
  const maxOutputTokens = opts.maxOutputTokens || 3600;
  const generationConfig = {
    responseMimeType: opts.plainText ? "text/plain" : "application/json",
    maxOutputTokens,
    temperature: 0.35
  };
  if (responseSchema && !opts.plainText) generationConfig.responseJsonSchema = responseSchema;

  if (aiConfig.provider === "ollama") {
    const body = { model: aiConfig.ollamaModel, prompt: promptText, stream: false };
    if (!opts.plainText) body.format = "json";
    const res = await fetch(`${aiConfig.ollamaUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error("Ollama server error");
    const json = await res.json();
    recordTokenUsage(json.prompt_eval_count || 400, json.eval_count || 600, Math.round(performance.now() - startedAt));
    return { text: json.response, model: aiConfig.ollamaModel, latencyMs: Math.round(performance.now() - startedAt), cached: false };
  }

  if (aiConfig.provider === "gemini") {
    if (!aiConfig.apiKey) {
      if (location.protocol === "file:") {
        throw new Error("Run `npm start` locally or deploy to Vercel to reach /api/gemini.");
      }
      const { response: proxyRes, data: proxyData } = await fetchJsonWithTimeout("/api/gemini", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: promptText,
          responseJsonSchema: opts.plainText ? null : responseSchema,
          maxOutputTokens,
          bypassCache: Boolean(opts.bypassCache)
        })
      });
      if (proxyRes.status === 404) throw new Error("Endpoint /api/gemini not found. Run `npm start` or deploy to Vercel.");
      if (proxyRes.ok && proxyData.text) {
        const lat = proxyData.latencyMs ?? Math.round(performance.now() - startedAt);
        recordTokenUsage(proxyData.usage?.promptTokens || 0, proxyData.usage?.outputTokens || 0, lat);
        return { text: proxyData.text, model: proxyData.model || "gemini-3.5-flash-lite", latencyMs: lat, cached: Boolean(proxyData.cached) };
      }
      throw new Error(proxyData.error || `Gemini service HTTP ${proxyRes.status}`);
    }

    let lastError = "Gemini API request failed.";
    for (const model of ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.5-flash"]) {
      const { response: res, data } = await fetchJsonWithTimeout(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(aiConfig.apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ parts: [{ text: promptText }] }], generationConfig })
        }
      );
      const candidate = data.candidates?.[0];
      if (res.ok && candidate?.finishReason === "MAX_TOKENS") {
        lastError = `Token limit reached on ${model}`;
        continue;
      }
      if (res.ok && candidate?.content?.parts?.[0]?.text) {
        const lat = Math.round(performance.now() - startedAt);
        recordTokenUsage(
          data?.usageMetadata?.promptTokenCount || 450,
          data?.usageMetadata?.candidatesTokenCount || 850,
          lat
        );
        return { text: candidate.content.parts[0].text, model, latencyMs: lat, cached: false };
      }
      lastError = data?.error?.message || `Gemini HTTP ${res.status}`;
      if ([401, 403].includes(res.status)) throw new Error(lastError);
    }
    throw new Error(lastError);
  }

  if ((aiConfig.provider === "openai" || aiConfig.provider === "groq") && aiConfig.apiKey) {
    const endpoint = aiConfig.provider === "groq"
      ? "https://api.groq.com/openai/v1/chat/completions"
      : "https://api.openai.com/v1/chat/completions";
    const model = aiConfig.provider === "groq" ? "llama-3.3-70b-versatile" : (aiConfig.openaiModel || "gpt-4o-mini");
    const payload = {
      model,
      temperature: 0.35,
      messages: [{ role: "user", content: promptText }]
    };
    if (!opts.plainText) payload.response_format = { type: "json_object" };
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${aiConfig.apiKey}` },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`${aiConfig.provider.toUpperCase()} API error (${res.status})`);
    const json = await res.json();
    const lat = Math.round(performance.now() - startedAt);
    recordTokenUsage(json.usage?.prompt_tokens || 450, json.usage?.completion_tokens || 850, lat);
    return { text: json.choices[0].message.content, model, latencyMs: lat, cached: false };
  }

  throw new Error("Add an API key in 🤖 AI Engine or run with GEMINI_API_KEY.");
}

async function generateChapterWithAI(ch, forceRefresh = false, isBackgroundPrefetch = false) {
  if (!ch) return;
  if (!chapterNeedsAI(ch) && !forceRefresh) return;

  const bookRef = window.activeBook;
  const reqKey = `${normalizeStr(bookRef.title)}-ch-${ch.number}`;
  if (inFlightRequests.has(reqKey) && !forceRefresh) {
    return inFlightRequests.get(reqKey);
  }

  const banner = document.getElementById("aiStatusBanner");
  const statusText = document.getElementById("aiBannerText");
  const telemetryEl = document.getElementById("aiTelemetryBadge");

  if (!isBackgroundPrefetch && bookRef.chapters[window.activeChapterIdx] === ch) {
    banner.classList.remove("hidden");
    banner.classList.add("generating");
    telemetryEl.classList.add("hidden");
    statusText.textContent = `⚡ ${aiConfig.provider.toUpperCase()} Flash-Lite is synthesizing Story, Blueprint, Graphs & Quiz for Ch. ${ch.number}...`;
  }

  const sourceSlice = (ch.rawExcerpt || (ch.storyNarrative || []).join(" ")).slice(0, 2800);
  const prompt = `Analyze this book chapter as a master storyteller and analytical educator. Return ONLY valid JSON.
Book: "${bookRef.title}" by ${bookRef.author} (${bookRef.category})
Chapter ${ch.number}: "${ch.title}"
Source Excerpt: """${sourceSlice}"""

JSON Requirements:
- cleanTitle: Crisp, compelling chapter title
- storyNarrative: 4 vivid, immersive storytelling sentences teaching the chapter naturally
- studyNarrative: 4 rigorous academic sentences explaining mechanisms, formulas, or frameworks
- storyMoral: 1 memorable metaphor or moral
- studyTakeaway: 1 high-precision analytical takeaway
- storyCharacters: 2-3 key figures, archetypes, or metaphors with roles in parentheses
- storyNextBridge: 1 sentence connecting to what comes next
- chapterSummary: 2-sentence executive summary
- pointsToRemember: 4 high-yield study bullets
- topicsCovered: 3-4 concise concept tags
- visualScene: {
    "theme": one of ["compass_voyage","citadel_library","mountain_summit","clockwork_forge","neural_constellation","alchemical_garden","storm_lighthouse","prism_horizon"],
    "symbol": one of ["compass","lantern","summit","gears","constellation","tree","lighthouse","prism"],
    "headline": "Short visual title (<52 chars)",
    "nodes": 3 objects [{"label":"<=20 chars","role":"01 • INPUT / 02 • MECHANISM / 03 • OUTCOME","detail":"1 concise sentence"}]
  }
- graphData: {
    "chart1Title": "Specific dynamic trajectory title",
    "chart2Title": "Specific analytical pillars title",
    "lineLabels": 6 short progression labels (e.g. ["W1","M1","M3","M6","M9","M12"]),
    "primarySeries": 6 integers (0-100) modeling this chapter's core effect,
    "secondarySeries": 6 integers (0-100) modeling baseline/counterfactual comparison,
    "primaryLabel": "Short series name",
    "secondaryLabel": "Short baseline name",
    "barLabels": 4 chapter-specific driver names (<=20 chars),
    "barValues": 4 integers (15-99) representing relative leverage/weight,
    "radarValues": 5 integers (40-99) for [Depth, Utility, Rigor, Clarity, Synthesis]
  }
- definitions: 3 flashcards [{"term","cat","def","ex"}]
- quiz: 3 multiple-choice questions [{"q","options":[3 choices],"answer":0-2,"explanation"}]`;

  const task = (async () => {
    try {
      const result = await callConfiguredLLM(prompt, CHAPTER_RESPONSE_SCHEMA, {
        maxOutputTokens: 3200,
        bypassCache: forceRefresh
      });
      const parsed = JSON.parse(result.text.replace(/```json|```/g, "").trim());

      if (parsed.cleanTitle) ch.title = parsed.cleanTitle;
      if (Array.isArray(parsed.storyNarrative) && parsed.storyNarrative.length) ch.storyNarrative = parsed.storyNarrative;
      if (Array.isArray(parsed.studyNarrative) && parsed.studyNarrative.length) ch.studyNarrative = parsed.studyNarrative;
      if (parsed.storyMoral) ch.storyMoral = parsed.storyMoral;
      if (parsed.studyTakeaway) ch.studyTakeaway = parsed.studyTakeaway;
      if (Array.isArray(parsed.storyCharacters) && parsed.storyCharacters.length) ch.storyCharacters = parsed.storyCharacters;
      if (parsed.storyNextBridge) ch.storyNextBridge = parsed.storyNextBridge;
      if (parsed.chapterSummary) ch.chapterSummary = parsed.chapterSummary;
      if (Array.isArray(parsed.pointsToRemember) && parsed.pointsToRemember.length) ch.pointsToRemember = parsed.pointsToRemember;
      if (Array.isArray(parsed.topicsCovered) && parsed.topicsCovered.length) ch.topicsCovered = parsed.topicsCovered;
      if (parsed.visualScene && typeof parsed.visualScene === "object") {
        ch.visualScene = parsed.visualScene;
        ch.storyVisualCaption = `Studio Scene: ${parsed.visualScene.headline || ch.title}`;
        ch.studyVisualCaption = `Systems Blueprint: ${(parsed.visualScene.nodes || []).map(n => n.label).join(" → ") || ch.title}`;
      }
      if (parsed.graphData && typeof parsed.graphData === "object") ch.graphData = parsed.graphData;
      if (Array.isArray(parsed.definitions) && parsed.definitions.length) ch.definitions = parsed.definitions;
      if (Array.isArray(parsed.quiz) && parsed.quiz.length) ch.quiz = parsed.quiz;

      ch.aiEnhanced = true;
      ch.aiModelUsed = result.model;
      ch.aiLatencyMs = result.latencyMs;
      saveBookToUserShelf(bookRef);

      if (window.activeBook === bookRef && bookRef.chapters[window.activeChapterIdx] === ch) {
        banner.classList.remove("hidden", "generating");
        statusText.textContent = `✨ AI-Enhanced Lesson, Blueprint & Calibrated Graphs (${result.model})`;
        telemetryEl.textContent = result.cached ? "⚡ Instant Cache (0ms)" : `⚡ ${(result.latencyMs / 1000).toFixed(1)}s`;
        telemetryEl.classList.remove("hidden");
        dirtyTabs.add("quiz");
        renderBookWorkspace();
        if (!isBackgroundPrefetch) showToast(`✨ Chapter ${ch.number} enhanced in ${(result.latencyMs / 1000).toFixed(1)}s!`);
      } else {
        renderChapterListOnly();
      }

      if (!isBackgroundPrefetch) scheduleNextChapterPrefetch();
    } catch (err) {
      if (!isBackgroundPrefetch && window.activeBook === bookRef && bookRef.chapters[window.activeChapterIdx] === ch) {
        banner.classList.remove("generating");
        banner.classList.remove("hidden");
        statusText.textContent = `📐 Smart Local Synthesis Active (${err.message})`;
        telemetryEl.classList.add("hidden");
        renderChapterContent();
      }
    } finally {
      inFlightRequests.delete(reqKey);
    }
  })();

  inFlightRequests.set(reqKey, task);
  return task;
}

function scheduleNextChapterPrefetch() {
  clearTimeout(prefetchTimer);
  if (!aiConfig.prefetchNext) return;
  const nextCh = window.activeBook?.chapters?.[window.activeChapterIdx + 1];
  if (!nextCh || !chapterNeedsAI(nextCh)) return;

  prefetchTimer = setTimeout(() => {
    if (window.activeBook?.chapters?.[window.activeChapterIdx + 1] === nextCh && chapterNeedsAI(nextCh)) {
      generateChapterWithAI(nextCh, false, true);
    }
  }, 1600);
}

async function askChapterLens(mode) {
  const ch = window.activeBook.chapters[window.activeChapterIdx];
  if (!ch) return;
  const outEl = document.getElementById("chapterLensOutput");
  const inp = document.getElementById("chapterQuestionInput");
  const btn = document.getElementById("askLensBtn");

  let question = "";
  if (mode === "eli12") question = "Explain this chapter's core idea simply using an everyday analogy a 12-year-old would never forget.";
  else if (mode === "action") question = "Give me a concrete 3-step daily action checklist I can apply today from this chapter.";
  else if (mode === "counter") question = "What is the strongest nuance, boundary condition, or critical counterpoint to this chapter's thesis?";
  else {
    question = inp.value.trim();
    if (!question) { inp.focus(); return; }
  }

  outEl.classList.remove("hidden");
  outEl.textContent = "⚡ Thinking with Flash-Lite...";
  if (btn) btn.disabled = true;

  const langMeta = LANG_META[window.currentLang] || LANG_META.en;
  const langDirective = window.currentLang === "en"
    ? "Respond clearly in English."
    : `Respond naturally and fluently in ${langMeta.name} (${langMeta.nativeName} script). Keep key technical terms clear.`;

  const prompt = `Book: "${window.activeBook.title}" by ${window.activeBook.author}
Chapter ${ch.number}: "${ch.title}"
Context: ${(ch.studyNarrative || []).join(" ")} ${ch.chapterSummary || ""}
Reader Request: ${question}
Language Instruction: ${langDirective}

Return ONLY JSON: {"answer": "Concise, high-impact response in 3-5 short bullet points or sentences"}`;

  try {
    const res = await callConfiguredLLM(prompt, {
      type: "object",
      properties: { answer: { type: "string" } },
      required: ["answer"]
    }, { maxOutputTokens: 750 });
    const parsed = JSON.parse(res.text.replace(/```json|```/g, "").trim());
    outEl.textContent = parsed.answer || res.text;
  } catch {
    const loc = getLocalizedChapterView(ch);
    if (mode === "eli12") {
      outEl.textContent = `💡 ${loc.storyMoral}\n${loc.chapterSummary || loc.studyTakeaway}`;
    } else if (mode === "action") {
      outEl.textContent = `🛠️ 1. ${(loc.topicsCovered || ["Focus"])[0]}\n2. ${(loc.pointsToRemember || [loc.studyTakeaway])[0]}\n3. ${loc.studyTakeaway}`;
    } else {
      outEl.textContent = `📐 ${loc.studyTakeaway}\n• ${(loc.pointsToRemember || [])[1] || loc.storyMoral}`;
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function generateBookStorySummaryWithAI() {
  showToast("⚡ Synthesizing 4-Act Book Story...");
  const allTitles = window.activeBook.chapters.slice(0, 20).map(c => `Ch.${c.number}: ${c.title}`).join("; ");
  const prompt = `Summarize "${window.activeBook.title}" by ${window.activeBook.author} (${allTitles}) into a vivid 4-Act Story Arc. Return ONLY JSON:
{
  "summaryIntro": "Engaging 2-sentence story hook",
  "storyActs": [
    {"act": "Act I: The Spark", "title": "Title", "story": "2-3 vivid sentences"},
    {"act": "Act II: The Hidden Forces", "title": "Title", "story": "2-3 vivid sentences"},
    {"act": "Act III: The Crucible", "title": "Title", "story": "2-3 vivid sentences"},
    {"act": "Act IV: The Legacy", "title": "Title", "story": "2-3 vivid sentences"}
  ]
}`;
  try {
    const res = await callConfiguredLLM(prompt, null, { maxOutputTokens: 1500, bypassCache: true });
    const parsed = JSON.parse(res.text.replace(/```json|```/g, "").trim());
    if (parsed.summaryIntro) window.activeBook.summaryIntro = parsed.summaryIntro;
    if (Array.isArray(parsed.storyActs) && parsed.storyActs.length) window.activeBook.storyActs = parsed.storyActs;
    saveBookToUserShelf(window.activeBook);
    renderBookStorySummary();
    showToast("🌟 4-Act Book Story synthesized!");
  } catch (e) {
    showToast(`⚠️ ${e.message}`);
  }
}

function saveKeyPointsToNotes() {
  const baseCh = window.activeBook.chapters[window.activeChapterIdx];
  if (!baseCh) return;
  const ch = getLocalizedChapterView(baseCh);
  const notes = getSavedNotes();
  (ch.pointsToRemember || ch.studyNarrative || []).slice(0, 4).forEach(pt => {
    if (!notes.some(n => n.text === pt)) {
      notes.unshift({ ch: `Ch. ${baseCh.number} (${window.currentLang.toUpperCase()})`, text: pt, date: new Date().toLocaleDateString() });
    }
  });
  saveNotesList(notes);
  renderNotesTab();
  showToast("📌 Saved high-yield chapter points to Knowledge Vault!");
}

/* ==========================================================================
   2. DRY METADATA FILTER & NATURAL SPEECH PREPROCESSOR
   ========================================================================== */
function stripDryMetadata(rawText) {
  if (!rawText) return "";
  return String(rawText)
    .replace(/https?:\/\/\S+|www\.\S+/gi, " ")
    .replace(/\bISBN[-\s:]*[\dXx-]+/gi, " ")
    .replace(/Copyright\s*©?.*?(\n|$)/gi, " ")
    .replace(/All rights reserved\.?/gi, " ")
    .replace(/\bPage\s+\d+\s+of\s+\d+\b/gi, " ")
    .replace(/(?:^|\s)\d{1,3}\s*$/gm, " ")
    .replace(/\.{3,}\s*\d+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function prepareSpeechText(rawText, lang = window.currentLang) {
  if (!rawText) return "";
  let cleaned = stripDryMetadata(rawText)
    .replace(/[*_`~#<>[\]{}|\\]/g, " ")
    .replace(/\.{2,}/g, ", ")
    .replace(/[•▪▫◦–—]/g, ", ")
    .replace(/["'“”‘’]/g, " ");

  if (lang === "en") {
    cleaned = cleaned
      .replace(/\bCh\.\s*(\d+)/gi, "Chapter $1")
      .replace(/\bDr\./g, "Doctor")
      .replace(/\be\.g\./gi, "for example")
      .replace(/\bi\.e\./gi, "that is")
      .replace(/\bvs\./gi, "versus")
      .replace(/\betc\./gi, "and so on")
      .replace(/(\d+(?:\.\d+)?)\s*\^\s*(\d+(?:\.\d+)?)/g, "$1 to the power of $2")
      .replace(/(\d+(?:\.\d+)?)\s*x\b/gi, "$1 times")
      .replace(/%/g, " percent")
      .replace(/\s*&\s*/g, " and ")
      .replace(/\s*→\s*|\s*->\s*/g, " leads to ")
      .replace(/\s*=\s*/g, " equals ")
      .replace(/\s*\+\s*/g, " plus ")
      .replace(/([A-Za-z0-9])\s*\/\s*([A-Za-z0-9])/g, "$1 or $2");
  } else if (lang === "ur") {
    cleaned = cleaned.replace(/%/g, " فیصد ").replace(/\s*→\s*|\s*->\s*/g, " سے ");
  } else if (lang === "hi") {
    cleaned = cleaned.replace(/%/g, " प्रतिशत ").replace(/\s*→\s*|\s*->\s*/g, " से ");
  } else if (lang === "tr") {
    cleaned = cleaned.replace(/(\d+(?:[.,]\d+)?)\s*%/g, "yüzde $1").replace(/\s*→\s*|\s*->\s*/g, " ");
  }

  return cleaned
    .replace(/[()/]/g, " ")
    .replace(/\s+([.,!?;:۔،])/g, "$1")
    .replace(/([.,!?;:۔،])\1+/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim()
    .replace(/[.,;:]+$/, "");
}

function getMatchingDeviceVoices(langCode) {
  const prefix = (LANG_META[langCode] || LANG_META.en).prefix;
  return availableVoices.filter(v => (v.lang || "").toLowerCase().startsWith(prefix));
}

function loadAvailableVoices() {
  const sel = document.getElementById("voiceSelect");
  const voices = ("speechSynthesis" in window) ? window.speechSynthesis.getVoices() : [];
  const activePrefix = (LANG_META[window.currentLang] || LANG_META.en).prefix;
  const langInfo = LANG_META[window.currentLang] || LANG_META.en;

  const ranked = [...voices].sort((a, b) => {
    const score = (v) =>
      ((v.lang || "").toLowerCase().startsWith(activePrefix) ? 120 : 0) +
      ((v.lang || "").toLowerCase().startsWith("en") ? 25 : 0) +
      (/natural|neural|online|google|microsoft|samantha|aria|jenny|uzma|asad|swara|madhur|emel|ahmet/i.test(v.name) ? 45 : 0);
    return score(b) - score(a);
  });
  availableVoices = ranked;

  if (sel) {
    const matching = ranked.filter(v => (v.lang || "").toLowerCase().startsWith(activePrefix));
    let optionsHtml = "";
    if (!matching.length || window.currentLang !== "en") {
      optionsHtml += `<option value="__cloud_neural__">☁️ Neural ${escapeHtml(langInfo.name)} Voice (${escapeHtml(langInfo.nativeName)})</option>`;
    }
    optionsHtml += ranked.slice(0, 14).map(v =>
      `<option value="${escapeHtml(v.voiceURI)}">${escapeHtml(v.name.slice(0, 32))} (${escapeHtml(v.lang)})</option>`
    ).join("");
    sel.innerHTML = optionsHtml;

    if (window.currentLang !== "en" && (!matching.length || voiceEngineMode === "cloud")) {
      selectedVoiceURI = "__cloud_neural__";
    } else if (matching[0]) {
      selectedVoiceURI = matching[0].voiceURI;
    } else if (ranked[0]) {
      selectedVoiceURI = ranked[0].voiceURI;
    }
    sel.value = selectedVoiceURI;
  }
}
if ("speechSynthesis" in window) window.speechSynthesis.onvoiceschanged = loadAvailableVoices;

/* ==========================================================================
   3. PERSONALIZED TRENDING CAROUSEL & CACHED GOOGLE BOOKS HD COVERS
   ========================================================================== */
const TRENDING_BOOKS_CATALOG = [
  { title: "Atomic Habits", author: "James Clear", year: "2018", category: "Behavioral Psychology", tags: ["habits", "behavioral", "psychology", "productivity", "systems"], coverUrl: "https://covers.openlibrary.org/b/id/10521270-L.jpg" },
  { title: "Sapiens", author: "Yuval Noah Harari", year: "2011", category: "History & Anthropology", tags: ["history", "anthropology", "human", "civilization", "science"], coverUrl: "https://covers.openlibrary.org/b/id/8375046-L.jpg" },
  { title: "The Psychology of Money", author: "Morgan Housel", year: "2020", category: "Finance & Behavior", tags: ["finance", "money", "behavior", "psychology", "investing"], coverUrl: "https://covers.openlibrary.org/b/id/10604642-L.jpg" },
  { title: "Dune", author: "Frank Herbert", year: "1965", category: "Science Fiction", tags: ["science", "fiction", "fantasy", "adventure", "politics"], coverUrl: "https://covers.openlibrary.org/b/id/12627392-L.jpg" },
  { title: "Thinking, Fast and Slow", author: "Daniel Kahneman", year: "2011", category: "Psychology & Decision Science", tags: ["psychology", "decision", "science", "behavior", "thinking"], coverUrl: "https://covers.openlibrary.org/b/id/8231990-L.jpg" },
  { title: "The Alchemist", author: "Paulo Coelho", year: "1988", category: "Philosophy & Fiction", tags: ["philosophy", "fiction", "journey", "meaning", "inspiration"], coverUrl: "https://covers.openlibrary.org/b/id/12547191-L.jpg" },
  { title: "Deep Work", author: "Cal Newport", year: "2016", category: "Productivity & Focus", tags: ["productivity", "focus", "work", "habits", "attention"], coverUrl: "https://covers.openlibrary.org/b/id/8228691-L.jpg" },
  { title: "Meditations", author: "Marcus Aurelius", year: "180", category: "Philosophy & Stoicism", tags: ["philosophy", "stoicism", "history", "mindfulness", "meaning"], coverUrl: "https://covers.openlibrary.org/b/id/12860354-L.jpg" },
  { title: "1984", author: "George Orwell", year: "1949", category: "Classic Fiction", tags: ["fiction", "classic", "politics", "dystopia", "society"], coverUrl: "https://covers.openlibrary.org/b/id/7222246-L.jpg" },
  { title: "Zero to One", author: "Peter Thiel", year: "2014", category: "Startups & Innovation", tags: ["startups", "innovation", "business", "technology", "entrepreneurship"], coverUrl: "https://covers.openlibrary.org/b/id/8259443-L.jpg" }
];

function getPersonalizedCatalog() {
  const stopWords = new Set(["about", "after", "also", "book", "from", "into", "that", "their", "them", "there", "these", "this", "with"]);
  const interests = new Set();
  getUserBookshelf().forEach(book => {
    const topics = (book.chapters || []).flatMap(chapter => chapter.topicsCovered || []);
    `${book.title || ""} ${book.author || ""} ${book.category || ""} ${topics.join(" ")}`.toLowerCase()
      .match(/[a-z0-9]{3,}/g)?.forEach(word => {
        if (!stopWords.has(word)) interests.add(word);
      });
  });

  return TRENDING_BOOKS_CATALOG.map((book, index) => {
    const terms = `${book.title} ${book.author} ${book.category} ${book.tags.join(" ")}`.toLowerCase()
      .match(/[a-z0-9]{3,}/g) || [];
    const score = terms.reduce((total, term) => total + (interests.has(term) ? 1 : 0), 0);
    return { ...book, isForYou: score > 0, score, index };
  }).sort((a, b) => b.score - a.score || a.index - b.index);
}

function renderTopTrendingCarousel() {
  const host = document.getElementById("trendingCarouselSection");
  if (!host) return;
  const catalog = getPersonalizedCatalog();
  const buildCard = (book, idx) => `
    <button class="carousel-book-card" type="button" onclick="selectCarouselBook(${idx})" aria-label="Open ${escapeHtml(book.title)} by ${escapeHtml(book.author)}">
      <span class="carousel-badge">${book.isForYou ? "✨ For You" : "🔥 Trending"}</span>
      <img class="carousel-cover" loading="lazy" decoding="async" src="${escapeHtml(book.coverUrl)}" data-fallback-src="${escapeHtml(book.fallbackCoverUrl || "")}" alt="Cover of ${escapeHtml(book.title)}" onerror="if(this.dataset.fallbackSrc){this.src=this.dataset.fallbackSrc;this.dataset.fallbackSrc=''}else{this.hidden=true;this.nextElementSibling.hidden=false}" />
      <span class="carousel-cover-placeholder" hidden aria-hidden="true">📘</span>
      <span class="carousel-book-title">${escapeHtml(book.title)}</span>
      <span class="carousel-book-author">${escapeHtml(book.author)}</span>
    </button>`;
  const cardsHtml = catalog.map(buildCard).join("");
  host.innerHTML = `
    <div class="book-carousel-wrap" role="region" aria-label="Book recommendations">
      <div class="carousel-header-label">
        <span>📚 Popular Around the World · Personalized For Your Shelf</span>
        <span class="carousel-hint">Hover to pause · Click any cover to open</span>
      </div>
      <div class="carousel-marquee">
        <div class="carousel-track">${cardsHtml}</div>
        <div class="carousel-track" aria-hidden="true" inert>${cardsHtml}</div>
      </div>
    </div>`;
}

function getBestGoogleBookCover(imageLinks) {
  const imageUrl = imageLinks && (imageLinks.extraLarge || imageLinks.large || imageLinks.medium || imageLinks.small || imageLinks.thumbnail || imageLinks.smallThumbnail);
  if (!imageUrl) return "";
  try {
    const url = new URL(imageUrl);
    url.protocol = "https:";
    url.searchParams.set("zoom", "2");
    return url.href;
  } catch {
    return "";
  }
}

async function loadGoogleBookCovers() {
  const cacheObj = loadJsonStorage(COVER_CACHE_KEY, { ts: 0, urls: {} });
  const now = Date.now();
  const isFresh = now - (cacheObj.ts || 0) < 1000 * 60 * 60 * 24 * 7; // 7-day cache
  const urls = cacheObj.urls || {};

  let updated = false;
  const toFetch = [];

  TRENDING_BOOKS_CATALOG.forEach(book => {
    const key = normalizeStr(`${book.title} ${book.author}`);
    if (isFresh && urls[key]) {
      if (!book.fallbackCoverUrl) book.fallbackCoverUrl = book.coverUrl;
      book.coverUrl = urls[key];
      updated = true;
    } else {
      toFetch.push({ book, key });
    }
  });

  if (updated) renderTopTrendingCarousel();
  if (!toFetch.length) return;

  for (let i = 0; i < toFetch.length; i += 4) {
    const batch = toFetch.slice(i, i + 4);
    const results = await Promise.all(batch.map(async ({ book, key }) => {
      try {
        const q = `intitle:"${book.title}" inauthor:"${book.author}"`;
        const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=3&printType=books`);
        if (!res.ok) return { key, url: "", status: res.status };
        const data = await res.json();
        const target = normalizeStr(book.title);
        const match = (data.items || []).find(v => normalizeStr(v.volumeInfo?.title).includes(target));
        return { book, key, url: match ? getBestGoogleBookCover(match.volumeInfo?.imageLinks) : "", status: 200 };
      } catch {
        return { book, key, url: "", status: 0 };
      }
    }));

    let hitRateLimit = false;
    results.forEach(({ book, key, url, status }) => {
      if (status === 429) hitRateLimit = true;
      if (url && book) {
        if (!book.fallbackCoverUrl) book.fallbackCoverUrl = book.coverUrl;
        book.coverUrl = url;
        urls[key] = url;
        updated = true;
      }
    });
    if (hitRateLimit) break;
  }

  try {
    localStorage.setItem(COVER_CACHE_KEY, JSON.stringify({ ts: now, urls }));
  } catch {}
  if (updated) renderTopTrendingCarousel();
}

async function selectCarouselBook(index) {
  const book = getPersonalizedCatalog()[index];
  if (!book) return;
  await activateOrSynthesizeBook({
    ...book,
    description: `An interactive exploration of ${book.title} by ${book.author} (${book.category}).`
  });
}

async function activateOrSynthesizeBook(meta) {
  // Check IndexedDB / user shelf first so previously AI-enhanced chapters load in 0ms!
  const cachedBook = await LuminaDB.getBook(meta.title);
  if (cachedBook && Array.isArray(cachedBook.chapters) && cachedBook.chapters.length) {
    window.activeBook = cachedBook;
  } else if (normalizeStr(meta.title).includes("atomic habits")) {
    window.activeBook = JSON.parse(JSON.stringify(BOOK_LIBRARY["atomic-habits"]));
  } else {
    window.activeBook = synthesizeBookPackage(meta);
  }
  window.activeChapterIdx = 0;
  dirtyTabs.add("summary");
  dirtyTabs.add("quiz");
  dirtyTabs.add("notes");
  saveBookToUserShelf(window.activeBook);
  renderBookWorkspace();
  stopAllAudio();
  showToast(`📚 Opened "${window.activeBook.title}"`);
  if (window.currentLang !== "en") {
    ensureChapterTranslated(window.activeBook.chapters[0], window.currentLang);
  } else if (chapterNeedsAI(window.activeBook.chapters[0])) {
    generateChapterWithAI(window.activeBook.chapters[0]);
  } else {
    scheduleNextChapterPrefetch();
  }
}

/* ==========================================================================
   4. VISUAL LOADER BRIDGE
   ========================================================================== */
function loadChapterVisuals(baseCh) {
  const canvas = document.getElementById("procVisualCanvas");
  const container = document.getElementById("svgVisualContainer");
  const pill = document.getElementById("visualStatusPill");
  if (!canvas || !container || !baseCh) return;

  const ch = getLocalizedChapterView(baseCh);
  renderProceduralCanvasArt(canvas, baseCh, window.currentMode);
  const customSvg = window.currentMode === "story" ? ch.storySvg : ch.studySvg;
  container.innerHTML = customSvg || buildChapterSvgOverlay(ch, window.currentMode);
  bindVisualNodeInteractions(container, ch);

  const palette = getScenePalette(baseCh);
  if (pill) {
    pill.textContent = window.currentMode === "story"
      ? `✨ Studio Scene • ${palette.label}`
      : `📐 Interactive Systems Blueprint`;
  }
}

function toggleVisualFrame() {
  const frame = document.getElementById("visualFrame");
  const btn = document.getElementById("toggleVisBtn");
  if (!frame) return;
  const hidden = frame.classList.toggle("hidden");
  if (btn) btn.textContent = hidden ? "👁️ Show Visual" : "🙈 Hide Visual";
}

function regenerateVisualScene() {
  window.visualSeed = Math.floor(Math.random() * 9000) + 100;
  const ch = window.activeBook.chapters[window.activeChapterIdx];
  if (ch) loadChapterVisuals(ch);
  showToast("🎨 Remixed visual palette & composition!");
}

/* ==========================================================================
   5. INTERNET SEARCH & LAZY-LOADED MULTI-CHAPTER BOOK UPLOAD
   ========================================================================== */
function normalizeStr(s) {
  return (s || "").toLowerCase().replace(/[^a-z0-9\s]/g, "").trim();
}

function clearSearchInput() {
  const inp = document.getElementById("searchInput");
  inp.value = "";
  document.getElementById("clearSearchBtn")?.classList.add("hidden");
  inp.focus();
}

function toggleDiscoveryPanel() {
  const panel = document.getElementById("discoveryPanel");
  const btn = document.getElementById("toggleDiscoveryBtn");
  if (!panel) return;
  const hidden = panel.classList.toggle("hidden");
  if (btn) btn.textContent = hidden ? "🔎 Show Search" : "🔎 Library";
}

function computeMatchCertainty(query, topCandidate) {
  const q = normalizeStr(query), t = normalizeStr(topCandidate.title), a = normalizeStr(topCandidate.author);
  if (!q || !t) return 50;
  if (t === q || (`${t} ${a}`.includes(q) && q.split(" ").length >= 2)) return 95;
  if (t.startsWith(q) && q.length >= 7) return 89;
  const qTokens = q.split(/\s+/).filter(Boolean);
  const tTokens = new Set([...t.split(/\s+/), ...a.split(/\s+/)]);
  let hits = 0;
  qTokens.forEach(tok => { if (tTokens.has(tok)) hits++; });
  if (qTokens.length === 1 && q.length <= 10 && t !== q) return 62;
  return Math.min(96, Math.max(48, Math.round((hits / Math.max(1, qTokens.length)) * 85 + (qTokens.length > 2 ? 10 : -5))));
}

async function searchInternetBooks() {
  const query = document.getElementById("searchInput").value.trim();
  if (!query) return;
  const btn = document.getElementById("searchBtn");
  btn.textContent = "⏳ Searching...";
  btn.disabled = true;
  forceTopCount = null;

  try {
    const [gbData, olData] = await Promise.all([
      fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=8`).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=8`).then(r => r.ok ? r.json() : null).catch(() => null)
    ]);

    const candidates = [], seenTitles = new Set();
    if (gbData?.items) {
      gbData.items.forEach(item => {
        const info = item.volumeInfo || {}, title = info.title || "Untitled Book", key = normalizeStr(title);
        if (!seenTitles.has(key)) {
          seenTitles.add(key);
          candidates.push({
            id: item.id,
            title,
            author: info.authors?.[0] || "Unknown Author",
            year: (info.publishedDate || "2020").slice(0, 4),
            category: info.categories?.[0] || "Non-Fiction & Literature",
            description: stripDryMetadata(info.description || ""),
            coverUrl: getBestGoogleBookCover(info.imageLinks)
          });
        }
      });
    }
    if (olData?.docs) {
      olData.docs.forEach(doc => {
        const title = doc.title || "Untitled", key = normalizeStr(title);
        if (!seenTitles.has(key) && candidates.length < 8) {
          seenTitles.add(key);
          candidates.push({
            id: doc.key || key,
            title,
            author: doc.author_name?.[0] || "Unknown Author",
            year: String(doc.first_publish_year || "2019"),
            category: doc.subject?.[0] || "Literature & Knowledge",
            description: stripDryMetadata(doc.first_sentence ? (Array.isArray(doc.first_sentence) ? doc.first_sentence[0] : doc.first_sentence) : ""),
            coverUrl: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg` : ""
          });
        }
      });
    }
    if (!candidates.length) {
      candidates.push({
        id: "custom-" + Date.now(),
        title: query,
        author: "Global Archive",
        year: "2025",
        category: "Universal Synthesis",
        description: `Comprehensive exploration of ${query}.`,
        coverUrl: ""
      });
    }
    lastSearchCandidates = candidates.slice(0, 5);
    lastCertaintyScore = computeMatchCertainty(query, lastSearchCandidates[0]);
    renderSearchResults();
  } finally {
    btn.textContent = "🔍 Search Internet";
    btn.disabled = false;
  }
}

function quickSearch(q) {
  const inp = document.getElementById("searchInput");
  inp.value = q;
  document.getElementById("clearSearchBtn")?.classList.remove("hidden");
  searchInternetBooks();
}

function toggleTopCountOverride() {
  forceTopCount = getEffectiveResultCount() === 3 ? 5 : 3;
  renderSearchResults();
}

function getEffectiveResultCount() {
  return forceTopCount ? forceTopCount : (lastCertaintyScore >= 80 ? 3 : 5);
}

function renderSearchResults() {
  const drawer = document.getElementById("searchResultsDrawer");
  const badge = document.getElementById("certaintyBadge");
  const grid = document.getElementById("resultsGrid");
  drawer.classList.remove("hidden");
  const countToShow = getEffectiveResultCount();
  const isHigh = lastCertaintyScore >= 80 && countToShow === 3;
  badge.className = isHigh ? "cert-badge cert-high" : "cert-badge cert-broad";
  badge.textContent = isHigh
    ? `🎯 High Certainty Match (${lastCertaintyScore}%) — Top 3 Selected`
    : `🧭 Broad Query (${lastCertaintyScore}% Certainty) — Top ${countToShow} Results`;

  grid.innerHTML = lastSearchCandidates.slice(0, countToShow).map((cand, idx) => {
    const coverHtml = cand.coverUrl
      ? `<img src="${escapeHtml(cand.coverUrl)}" loading="lazy" class="result-cover" alt="Cover" onerror="this.outerHTML='<div class=\\'result-cover\\'>📘</div>'" />`
      : `<div class="result-cover">📘</div>`;
    return `
      <div class="result-card ${idx === 0 ? "active" : ""}" onclick="selectSearchedBook(${idx})">
        ${coverHtml}
        <div class="result-meta">
          <div class="result-rank">Match #${idx + 1} • ${Math.max(65, lastCertaintyScore - idx * 5)}%</div>
          <div class="result-title">${escapeHtml(cand.title)}</div>
          <div class="result-author">${escapeHtml(cand.author)} (${escapeHtml(cand.year)})</div>
          <span class="match-pill">${escapeHtml(cand.category.slice(0, 26))}</span>
        </div>
      </div>`;
  }).join("");
}

async function selectSearchedBook(idx) {
  const cand = lastSearchCandidates[idx];
  if (!cand) return;
  await activateOrSynthesizeBook(cand);
}

function extractKeyTermsFromText(text) {
  const words = (text || "").match(/\b[A-Z][a-z]{3,}(?:\s+[A-Z][a-z]{3,})?\b/g) || [];
  const freq = {};
  const stop = new Set(["Chapter", "Section", "Week", "Topic", "Module", "These", "There", "Their", "Where", "Which", "While", "About", "After", "Before", "Through", "First", "Second", "Every", "When", "What", "This", "That"]);
  words.forEach(w => { if (!stop.has(w)) freq[w] = (freq[w] || 0) + 1; });
  const top = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 4).map(e => e[0]);
  const fallbacks = ["Core Framework", "Causal Mechanism", "System Equilibrium", "Applied Mastery"];
  while (top.length < 3) top.push(fallbacks[top.length]);
  return top;
}

function splitBookIntoSemanticChapters(rawText, maxChars = 1650) {
  // 1. Try detecting natural Chapter / Part / Markdown headings first
  const headingRegex = /(?:^|\n)\s*(?:#{1,3}\s+([^\n]{3,80})|((?:CHAPTER|Chapter|PART|Part)\s+(?:\d+|[IVXLCDM]+)(?:[:.\-–—]\s*[^\n]{2,70})?))\s*(?:\n|$)/g;
  const matches = [...rawText.matchAll(headingRegex)];

  if (matches.length >= 2) {
    const sections = [];
    for (let i = 0; i < matches.length; i++) {
      const start = matches[i].index + matches[i][0].length;
      const end = i + 1 < matches.length ? matches[i + 1].index : rawText.length;
      const headingTitle = (matches[i][1] || matches[i][2] || `Chapter ${i + 1}`).trim();
      const body = stripDryMetadata(rawText.slice(start, end));
      if (body.length < 140) continue;
      if (body.length <= maxChars * 1.4) {
        sections.push({ heading: headingTitle, excerpt: body });
      } else {
        const subChunks = splitTextChunks(body, maxChars);
        subChunks.forEach((sc, sIdx) => {
          sections.push({
            heading: subChunks.length > 1 ? `${headingTitle} (Part ${sIdx + 1})` : headingTitle,
            excerpt: sc
          });
        });
      }
    }
    if (sections.length >= 2) return sections.slice(0, 65);
  }

  // 2. Fallback: Clean sentence-aware chunking
  const clean = stripDryMetadata(rawText);
  return splitTextChunks(clean, maxChars).slice(0, 65).map((slice, i) => {
    const terms = extractKeyTermsFromText(slice);
    return { heading: `Lesson ${i + 1}: ${terms[0]} & ${terms[1]}`, excerpt: slice };
  });
}

function splitTextChunks(text, maxChars = 1650) {
  const sentences = (text.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [text]).map(s => s.trim()).filter(Boolean);
  const chunks = [];
  let current = "";
  const flush = () => { if (current) chunks.push(current); current = ""; };

  for (const sentence of sentences) {
    if (sentence.length <= maxChars) {
      if (current && current.length + sentence.length + 1 > maxChars) flush();
      current = current ? `${current} ${sentence}` : sentence;
    } else {
      flush();
      for (const word of sentence.split(/\s+/)) {
        if (current && current.length + word.length + 1 > maxChars) flush();
        current = current ? `${current} ${word}` : word;
      }
      flush();
    }
  }
  flush();
  return chunks;
}

function synthesizeBookPackage(meta, rawChapters = null) {
  const title = meta.title || "Selected Book";
  const author = meta.author || "Distinguished Author";
  const category = meta.category || "Interdisciplinary Mastery";
  const desc = stripDryMetadata(meta.description) || `An in-depth exploration of ${title} by ${author}.`;

  const chapters = (rawChapters && rawChapters.length > 0) ? rawChapters : [
    { heading: `The Catalyst & Core Premise of ${title}`, excerpt: desc.slice(0, 520) },
    { heading: `Hidden Architecture & Causal Drivers`, excerpt: `Beneath the surface events of ${title}, ${author} uncovers the structural feedback loops, incentives, and mental models governing ${category}.` },
    { heading: `The Crucible: Turning Theory Into Practice`, excerpt: `When principles face real-world friction in ${title}, sustainable systems and disciplined execution separate enduring mastery from short-lived effort.` },
    { heading: `Synthesis, Compounding & Legacy`, excerpt: `In the culmination of ${title}, individual frameworks converge into a cohesive philosophy for long-term clarity in ${category}.` }
  ];

  const builtChapters = chapters.map((ch, i) => {
    const chNum = i + 1;
    const cleanExcerpt = stripDryMetadata(ch.excerpt);
    const cleanHeading = stripDryMetadata(ch.heading) || `Chapter ${chNum}`;
    const sentences = cleanExcerpt.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(s => s.length > 18);
    const lead = sentences[0] || cleanExcerpt.slice(0, 240);
    const next = sentences[1] || `Connecting these principles reveals the deeper architecture of ${title}.`;
    const terms = extractKeyTermsFromText(cleanExcerpt);
    const baseOffset = (chNum * 11 + cleanExcerpt.length) % 19;

    return {
      number: chNum,
      title: cleanHeading,
      rawExcerpt: cleanExcerpt,
      aiEnhanced: false,
      storyVisualCaption: `Studio Scene (Ch. ${chNum}): Visual narrative of ${cleanHeading}.`,
      studyVisualCaption: `Systems Blueprint (Ch. ${chNum}): ${terms[0]} → ${terms[1]} → ${terms[2] || "Outcome"}.`,
      storyNarrative: [
        `Step inside ${title}, where ${terms[0]} sets the narrative of Chapter ${chNum} in motion.`,
        lead,
        next,
        `Through the interplay of ${terms[0]} and ${terms[1]}, the central lesson comes into sharp focus.`
      ],
      studyNarrative: [
        `Core Thesis (Ch. ${chNum}): Analyzes how ${terms[0]} interacts with ${terms[1]} across ${category}.`,
        lead,
        next,
        `Analytical Takeaway: Evaluate how ${terms[0]} governs downstream system behavior and retention.`
      ],
      storyMoral: `Like a keystone locking an arch together, ${terms[0]} quietly supports every insight in this lesson.`,
      studyTakeaway: `Map the causal link between ${terms[0]} and ${terms[1]} to apply this chapter effectively.`,
      storyCharacters: [`${terms[0]} (Primary Driver)`, `${terms[1]} (Catalyst Mechanism)`],
      storyNextBridge: i + 1 < chapters.length
        ? `Next, Lesson ${chNum + 1} builds directly on ${terms[0]} to expand the framework.`
        : `You have reached the synthesis of ${title}—review the 4-Act Story or test your mastery!`,
      chapterSummary: `${cleanHeading} examines how ${terms[0]} and ${terms[1]} shape outcomes within ${title}.`,
      pointsToRemember: [
        lead.slice(0, 140),
        `Understand the feedback relationship linking ${terms[0]} and ${terms[1]}.`,
        `Translate abstract concepts into repeatable daily decisions.`
      ],
      topicsCovered: terms.slice(0, 4),
      definitions: terms.slice(0, 3).map((term, tIdx) => ({
        term,
        cat: ["Core Concept", "Mechanism", "Applied Pillar"][tIdx],
        def: `Key construct in Chapter ${chNum} of ${title} shaping ${cleanHeading}.`,
        ex: `Observed directly when applying ${term} in ${category.toLowerCase()}.`
      })),
      graphData: {
        chart1Title: `Mastery & Concept Integration (Ch. ${chNum})`,
        chart2Title: `Analytical Leverage Breakdown`,
        lineLabels: ["S1", "S2", "S3", "S4", "S5", "S6"],
        primarySeries: [16 + (baseOffset % 9), 31 + (baseOffset % 8), 49 + (baseOffset % 7), 68 + (baseOffset % 9), 84 + (baseOffset % 6), 95],
        secondarySeries: [22, 31, 40, 49, 58, 67],
        primaryLabel: terms[0].slice(0, 18),
        secondaryLabel: "Passive Baseline",
        barLabels: [terms[0].slice(0, 18), terms[1].slice(0, 18), "Practical Utility", "Retention"],
        barValues: [84 + (baseOffset % 12), 79 + ((baseOffset * 3) % 15), 88 - (baseOffset % 9), 91],
        radarValues: [82 + (baseOffset % 12), 88, 79 + (baseOffset % 14), 86, 90]
      },
      quiz: [
        {
          q: `Which central concept anchors Chapter ${chNum} (${cleanHeading})?`,
          options: [`The interaction between ${terms[0]} and ${terms[1]}`, `Disregarding structural feedback loops`, `Relying on isolated memorization`],
          answer: 0,
          explanation: `${terms[0]} and ${terms[1]} form the core analytical spine of this section.`
        },
        {
          q: `What is the most effective way to apply the takeaway from "${cleanHeading}"?`,
          options: [`Wait for external conditions to become effortless`, `Operationalize ${terms[0]} within repeatable daily systems`, `Focus solely on short-term spikes`],
          answer: 1,
          explanation: `Translating ${terms[0]} into a repeatable process turns theory into durable capability.`
        }
      ]
    };
  });

  return {
    title,
    author,
    year: meta.year || "2025",
    category,
    coverEmoji: "📚",
    coverUrl: meta.coverUrl || "",
    summaryIntro: `The overarching narrative of ${title} by ${author}, distilled into a four-act journey.`,
    storyActs: [
      { act: "Act I: The Spark", title: `The Question Behind ${title}`, story: `Our journey begins with an unsolved tension in ${category}. ${desc.slice(0, 220)}` },
      { act: "Act II: The Hidden Machinery", title: "Seeing Beneath the Surface", story: `What first appeared random reveals an elegant system of cause, incentive, and feedback.` },
      { act: "Act III: The Crucible", title: "Principles Under Pressure", story: `Tested against real-world friction, clear mental models prove far stronger than guesswork.` },
      { act: "Act IV: The Legacy", title: `Mastering ${title}`, story: `The synthesis leaves the reader with an enduring compass for ${category}.` }
    ],
    chapters: builtChapters
  };
}

let pdfJsLoadPromise = null;
function ensurePdfJsLoaded() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (pdfJsLoadPromise) return pdfJsLoadPromise;
  pdfJsLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
    script.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      resolve(window.pdfjsLib);
    };
    script.onerror = () => reject(new Error("Could not load PDF parser."));
    document.head.appendChild(script);
  });
  return pdfJsLoadPromise;
}

async function handleBookUpload(event) {
  const file = event?.target?.files?.[0] || event?.dataTransfer?.files?.[0];
  if (!file) return;
  const progWrap = document.getElementById("uploadProgressWrap");
  const progBar = document.getElementById("uploadProgressBar");
  const progLbl = document.getElementById("uploadProgressLabel");
  progWrap?.classList.remove("hidden");
  if (progBar) progBar.style.width = "10%";
  if (progLbl) progLbl.textContent = `Opening "${file.name}"...`;

  try {
    const ext = file.name.split(".").pop().toLowerCase();
    let rawText = "";

    if (ext === "pdf") {
      if (progLbl) progLbl.textContent = "Loading PDF engine...";
      const pdfjs = await ensurePdfJsLoaded();
      const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
      const maxPages = Math.min(pdf.numPages, 150);
      for (let p = 1; p <= maxPages; p++) {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        const pageStr = content.items.map(it => it.str).join(" ");
        if (!/^(?:table of contents|contents|copyright|all rights reserved)/i.test(pageStr.trim().slice(0, 120))) {
          rawText += pageStr + "\n\n";
        }
        if (p % 5 === 0 || p === maxPages) {
          const pct = Math.round((p / maxPages) * 85) + 10;
          if (progBar) progBar.style.width = `${pct}%`;
          if (progLbl) progLbl.textContent = `Extracted ${p}/${maxPages} pages...`;
          await new Promise(r => setTimeout(r, 0)); // Keep UI 60fps responsive
        }
      }
    } else if (ext === "json") {
      const parsed = JSON.parse(await file.text());
      if (parsed.title && Array.isArray(parsed.chapters)) {
        window.activeBook = parsed;
        window.activeChapterIdx = 0;
        saveBookToUserShelf(window.activeBook);
        renderBookWorkspace();
        showToast(`📚 Imported "${parsed.title}"!`);
        return;
      }
      rawText = JSON.stringify(parsed);
    } else {
      rawText = await file.text();
    }

    if (progBar) progBar.style.width = "96%";
    if (progLbl) progLbl.textContent = "Structuring chapters...";
    const cleanTitle = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]+/g, " ").trim();
    const extractedChapters = splitBookIntoSemanticChapters(rawText);

    window.activeBook = synthesizeBookPackage({
      title: cleanTitle,
      author: "Personal Uploaded Edition",
      year: String(new Date().getFullYear()),
      category: `Uploaded Book (${ext.toUpperCase()})`,
      description: stripDryMetadata(rawText).slice(0, 360)
    }, extractedChapters);

    window.activeChapterIdx = 0;
    dirtyTabs.add("summary");
    dirtyTabs.add("quiz");
    dirtyTabs.add("notes");
    saveBookToUserShelf(window.activeBook);
    renderBookWorkspace();
    stopAllAudio();
    showToast(`📂 Ready! Divided "${cleanTitle}" into ${extractedChapters.length} lessons.`);
    generateChapterWithAI(window.activeBook.chapters[0]);
  } catch (err) {
    showToast(`⚠️ Upload failed: ${err.message}`);
  } finally {
    setTimeout(() => progWrap?.classList.add("hidden"), 900);
    if (event?.target && "value" in event.target) event.target.value = "";
  }
}

/* ==========================================================================
   6. WORKSPACE, LAZY TABS, FLASHCARDS, QUIZ, NOTES & AUDIO
   ========================================================================== */
function applyFontSizeClass() {
  document.body.classList.remove("font-compact", "font-large");
  if (fontSizeIdx === 0) document.body.classList.add("font-compact");
  if (fontSizeIdx === 2) document.body.classList.add("font-large");
  const btn = document.getElementById("fontSizeBtn");
  if (btn) btn.textContent = ["Aa-", "Aa", "Aa+"][fontSizeIdx] || "Aa";
}

function cycleFontSize() {
  fontSizeIdx = (fontSizeIdx + 1) % 3;
  localStorage.setItem("luminaread_font_idx", String(fontSizeIdx));
  applyFontSizeClass();
  showToast(`🔤 Text size: ${["Compact", "Standard", "Large"][fontSizeIdx]}`);
}

function setAppMode(mode) {
  window.currentMode = mode;
  document.body.classList.toggle("mode-study", mode === "study");
  document.getElementById("btnStoryMode").classList.toggle("active", mode === "story");
  document.getElementById("btnStudyMode").classList.toggle("active", mode === "study");
  document.getElementById("brandIcon").textContent = mode === "story" ? "📖" : "📐";
  document.getElementById("modeSubtitle").textContent = mode === "story"
    ? "Story Mode • Narrative Immersion & Studio Visuals"
    : "Study Mode • Systems Blueprints, Flashcards, Quizzes & Analytics";
  document.getElementById("audioModeLabel").textContent = mode === "story"
    ? "Warm Storyteller Voice + Cinematic Pad"
    : "Crisp Academic Voice + 40Hz Gamma Focus";
  renderChapterContent();
  if (isSpeaking) startAmbientSoundscape();
}

function toggleStoryStudyDrawer() {
  storyDrawerOpen = !storyDrawerOpen;
  renderChapterContent();
}

function switchStageTab(tab) {
  activeStageTab = tab;
  ["lesson", "summary", "quiz", "notes"].forEach(t => {
    document.getElementById("tab" + t.charAt(0).toUpperCase() + t.slice(1)).classList.toggle("active", tab === t);
    document.getElementById("view" + t.charAt(0).toUpperCase() + t.slice(1)).classList.toggle("hidden", tab !== t);
  });
  if (tab === "lesson") renderChapterContent();
  if (tab === "summary") {
    renderBookStorySummary();
    dirtyTabs.delete("summary");
    if (window.currentLang !== "en") ensureSummaryTranslated(window.activeBook, window.currentLang);
  }
  if (tab === "quiz") { renderChapterQuiz(); dirtyTabs.delete("quiz"); }
  if (tab === "notes") { renderNotesTab(); dirtyTabs.delete("notes"); }
}

function toggleChapterComplete(idx) {
  const key = `${normalizeStr(window.activeBook.title)}-ch-${idx + 1}`;
  if (completedChapters.has(key)) completedChapters.delete(key);
  else completedChapters.add(key);
  persistProgressState();
  renderBookWorkspace();
}

function getChapterUserMasteryPct(ch, chIdx) {
  const bookSlug = normalizeStr(window.activeBook.title);
  const isDone = completedChapters.has(`${bookSlug}-ch-${chIdx + 1}`) ? 1 : 0;
  const defs = ch.definitions || [];
  const defDone = defs.length
    ? defs.filter(d => masteredDefs.has(`${window.activeBook.title}-${ch.number}-${d.term}`)).length / defs.length
    : 0;
  const qKey = `${bookSlug}-ch-${ch.number}`;
  const qMap = quizAnswersState[qKey] || {};
  const qList = ch.quiz || [];
  let qCorrect = 0;
  qList.forEach((q, i) => { if (qMap[i] === q.answer) qCorrect++; });
  const qRatio = qList.length ? qCorrect / qList.length : 0;
  return Math.max(12, Math.round((isDone * 35 + defDone * 35 + qRatio * 30)));
}

function renderChapterListOnly() {
  const filterVal = (document.getElementById("chapterFilterInput")?.value || "").trim().toLowerCase();
  const bookSlug = normalizeStr(window.activeBook.title);
  const listEl = document.getElementById("chapterList");
  if (!listEl) return;

  const html = window.activeBook.chapters.map((baseCh, idx) => {
    const ch = getLocalizedChapterView(baseCh);
    if (filterVal && !`${baseCh.number} ${baseCh.title} ${ch.title}`.toLowerCase().includes(filterVal)) return "";
    const isDone = completedChapters.has(`${bookSlug}-ch-${idx + 1}`);
    const aiDot = baseCh.aiEnhanced ? `<span class="ch-ai-dot" title="AI-Enhanced">✦</span>` : "";
    return `
      <button class="chapter-item ${idx === window.activeChapterIdx ? "active" : ""}" type="button" onclick="selectChapter(${idx})">
        <div style="display:flex;align-items:center;gap:0.55rem;min-width:0;">
          <span class="ch-badge">${baseCh.number}</span>
          <span style="line-height:1.28;overflow:hidden;text-overflow:ellipsis;">${aiDot}${escapeHtml(ch.title)}</span>
        </div>
        <span>${isDone ? "✅" : ""}</span>
      </button>`;
  }).join("");

  listEl.innerHTML = html || `<div style="font-size:0.78rem;color:var(--text-muted);padding:0.4rem;">No matching chapters.</div>`;
}

function renderBookWorkspace() {
  const book = window.activeBook;
  document.getElementById("activeBookTitle").textContent = book.title;
  document.getElementById("activeBookAuthor").textContent = `by ${book.author}`;
  document.getElementById("activeBookCategory").textContent = `${book.category} • ${book.year}`;
  const coverEl = document.getElementById("activeBookCover");
  coverEl.innerHTML = book.coverUrl
    ? `<img src="${escapeHtml(book.coverUrl)}" style="width:100%;height:100%;object-fit:cover;border-radius:9px;" onerror="this.parentElement.textContent='📘'" />`
    : (book.coverEmoji || "📘");

  const bookSlug = normalizeStr(book.title);
  const totalCh = book.chapters.length;
  const doneCh = book.chapters.filter((_, i) => completedChapters.has(`${bookSlug}-ch-${i + 1}`)).length;
  document.getElementById("bookProgressText").textContent = `${doneCh}/${totalCh} Completed`;
  document.getElementById("bookProgressFill").style.width = `${Math.round((doneCh / Math.max(1, totalCh)) * 100)}%`;
  document.getElementById("chapterCountLabel").textContent = `${totalCh} ${totalCh === 1 ? "Lesson" : "Lessons"}`;
  document.getElementById("chapterFilterWrap")?.classList.toggle("hidden", totalCh < 5);

  renderChapterListOnly();
  updateTabBadges();

  // Only render the active visible tab immediately for maximum UI responsiveness
  if (activeStageTab === "lesson") renderChapterContent();
  else if (activeStageTab === "summary") renderBookStorySummary();
  else if (activeStageTab === "quiz") renderChapterQuiz();
  else if (activeStageTab === "notes") renderNotesTab();
}

function updateTabBadges() {
  const notesCount = getSavedNotes().length;
  const notesBadge = document.getElementById("notesTabBadge");
  if (notesBadge) notesBadge.textContent = String(notesCount);

  const ch = window.activeBook.chapters[window.activeChapterIdx];
  const quizBadge = document.getElementById("quizTabBadge");
  if (quizBadge && ch) {
    const qKey = `${normalizeStr(window.activeBook.title)}-ch-${ch.number}`;
    const ans = quizAnswersState[qKey] || {};
    const total = (ch.quiz || []).length;
    const answered = Object.keys(ans).length;
    if (answered > 0 && total > 0) {
      let correct = 0;
      (ch.quiz || []).forEach((q, idx) => { if (ans[idx] === q.answer) correct++; });
      quizBadge.textContent = `${correct}/${total}`;
    } else {
      quizBadge.textContent = total ? `${total}Q` : "";
    }
  }
}

function selectChapter(idx) {
  if (idx < 0 || idx >= window.activeBook.chapters.length) return;
  window.activeChapterIdx = idx;
  document.getElementById("chapterLensOutput")?.classList.add("hidden");
  dirtyTabs.add("quiz");
  switchStageTab("lesson");
  renderBookWorkspace();
  stopAllAudio();

  const ch = window.activeBook.chapters[idx];
  if (window.currentLang !== "en") {
    ensureChapterTranslated(ch, window.currentLang);
  } else if (ch && chapterNeedsAI(ch)) {
    generateChapterWithAI(ch);
  } else {
    scheduleNextChapterPrefetch();
  }
}

function renderChapterContent() {
  const baseCh = window.activeBook.chapters[window.activeChapterIdx] || window.activeBook.chapters[0];
  if (!baseCh) return;
  const ch = getLocalizedChapterView(baseCh);
  const isStory = window.currentMode === "story";
  const bookSlug = normalizeStr(window.activeBook.title);
  const langMeta = LANG_META[window.currentLang] || LANG_META.en;
  const langSuffix = window.currentLang !== "en" ? ` • ${langMeta.nativeName.toUpperCase()}` : "";

  document.getElementById("lessonEyebrow").textContent = `CHAPTER ${baseCh.number} • ${isStory ? "STORY IMMERSION MODE" : "STUDY & ANALYTICAL MODE"}${langSuffix}`;
  document.getElementById("lessonTitle").textContent = ch.title;

  const isDone = completedChapters.has(`${bookSlug}-ch-${window.activeChapterIdx + 1}`);
  document.getElementById("completeChBtn").textContent = isDone ? "✅ Completed" : "☑️ Mark Complete";

  const sentences = isStory ? (ch.storyNarrative || []) : (ch.studyNarrative || []);
  const wordCount = sentences.join(" ").split(/\s+/).filter(Boolean).length;
  const readMins = Math.max(1, Math.round(wordCount / 130));
  const readPill = document.getElementById("readTimePill");
  if (readPill) readPill.textContent = `⏱ ~${readMins} min • ${wordCount} words`;

  loadChapterVisuals(baseCh);
  document.getElementById("visualCaption").textContent = isStory ? ch.storyVisualCaption : ch.studyVisualCaption;

  document.getElementById("lessonNarrativeBox").innerHTML = sentences.map((s, idx) => `
    <span class="sent-wrap">
      <span class="sent" id="sent-${idx}" onclick="speakFromSentence(${idx})" title="Click to narrate from here">${escapeHtml(s)}</span>
      <button type="button" class="pin-sent-btn" title="Pin sentence to Knowledge Vault" onclick="saveSentenceNote(${idx})">📌</button>
    </span>`).join(" ");

  document.getElementById("calloutHeading").textContent = isStory ? "✨ Core Story Moral & Metaphor" : "📐 Key Analytical Takeaway & Mental Model";
  document.getElementById("calloutBody").textContent = isStory ? ch.storyMoral : ch.studyTakeaway;

  document.getElementById("storyEnrichmentBlock").classList.toggle("hidden", !isStory);
  document.getElementById("studyEnrichmentBlock").classList.toggle("hidden", isStory);

  if (isStory) {
    document.getElementById("storyCharactersList").innerHTML = (ch.storyCharacters || ["Central Archetype"]).map(c => `<li>${escapeHtml(c)}</li>`).join("");
    document.getElementById("storyNextBridgeText").textContent = ch.storyNextBridge || "Continue to the next lesson to see how this insight unfolds.";
    const peekBtn = document.getElementById("peekAnalyticsBtn");
    if (peekBtn) {
      peekBtn.textContent = storyDrawerOpen
        ? "🙈 Hide Flashcards & Analytics"
        : "📊 Show Flashcards & Analytics Below";
    }
  } else {
    document.getElementById("studyChapterSummary").textContent = ch.chapterSummary || ch.studyTakeaway;
    document.getElementById("studyTopicsPills").innerHTML = (ch.topicsCovered || ["Core Concept"]).map(t => `<span class="topic-pill">${escapeHtml(t)}</span>`).join("");
    document.getElementById("studyPointsList").innerHTML = (ch.pointsToRemember || ch.studyNarrative || []).map(p => `<li>${escapeHtml(p)}</li>`).join("");
  }

  // Keep Story Mode clean & immersive unless reader opens drawer; always visible in Study Mode
  const showExtras = !isStory || storyDrawerOpen;
  const extrasEl = document.getElementById("studyExtrasSection");
  extrasEl.classList.toggle("hidden", !showExtras);

  if (showExtras) {
    const baseDefs = baseCh.definitions || [];
    const locDefs = ch.definitions || baseDefs;
    document.getElementById("definitionsGrid").innerHTML = locDefs.map((d, dIdx) => {
      const canonicalTerm = baseDefs[dIdx]?.term || d.term;
      const key = `${window.activeBook.title}-${baseCh.number}-${canonicalTerm}`;
      const isMastered = masteredDefs.has(key);
      return `
        <div class="def-card ${isMastered ? "mastered" : ""}" onclick="flipFlashcard(this)">
          <div>
            <div class="def-term">
              <span>${escapeHtml(d.term)}</span>
              <span class="match-pill">${escapeHtml(d.cat)}</span>
            </div>
            <div class="def-front-prompt hidden">Tap to reveal definition &amp; example</div>
            <div class="def-answer">
              <div class="def-body">${escapeHtml(d.def)}</div>
              <div class="def-ex">${escapeHtml(d.ex)}</div>
            </div>
          </div>
          <div class="def-footer">
            <span style="font-size:0.69rem;color:var(--text-muted);">Click card to test recall</span>
            <button type="button" class="btn btn-xs" onclick="event.stopPropagation();toggleMastered(${dIdx})">${isMastered ? "✅ Mastered" : "Mark Mastered"}</button>
          </div>
        </div>`;
    }).join("");
    updateMasteryProgress(baseDefs, baseCh.number);

    const masteryPct = getChapterUserMasteryPct(baseCh, window.activeChapterIdx);
    requestAnimationFrame(() => drawStudyGraphs(baseCh, masteryPct));
  }

  // Footer Chapter Navigation
  const total = window.activeBook.chapters.length;
  const prevBtn = document.getElementById("prevChapterBtn");
  const nextBtn = document.getElementById("nextChapterBtn");
  const posLbl = document.getElementById("chapterPosLabel");
  if (prevBtn) prevBtn.disabled = window.activeChapterIdx <= 0;
  if (nextBtn) nextBtn.disabled = window.activeChapterIdx >= total - 1;
  if (posLbl) posLbl.textContent = `Lesson ${window.activeChapterIdx + 1} of ${total}`;

  document.getElementById("audioTrackName").textContent = `Ch. ${baseCh.number}: ${ch.title}`;
}

function flipFlashcard(cardEl) {
  cardEl.classList.toggle("flipped");
  cardEl.querySelector(".def-answer")?.classList.toggle("hidden");
  cardEl.querySelector(".def-front-prompt")?.classList.toggle("hidden");
}

function toggleMastered(defIdx) {
  const ch = window.activeBook.chapters[window.activeChapterIdx];
  const d = ch?.definitions?.[defIdx];
  if (!d) return;
  const key = `${window.activeBook.title}-${ch.number}-${d.term}`;
  if (masteredDefs.has(key)) masteredDefs.delete(key);
  else masteredDefs.add(key);
  persistProgressState();
  renderChapterContent();
}

function updateMasteryProgress(defs, chNum) {
  const total = Math.max(1, defs.length);
  const done = defs.filter(d => masteredDefs.has(`${window.activeBook.title}-${chNum}-${d.term}`)).length;
  document.getElementById("masteryText").textContent = `${done}/${defs.length} Mastered`;
  document.getElementById("masteryFill").style.width = `${Math.round((done / total) * 100)}%`;
}

function renderBookStorySummary() {
  const sumView = getLocalizedSummaryView(window.activeBook);
  document.getElementById("summaryBookTitle").textContent = sumView.headingTitle || `The Story of ${window.activeBook.title}`;
  document.getElementById("summaryIntroText").textContent = sumView.summaryIntro;
  const acts = sumView.storyActs || [];
  document.getElementById("storySummaryActs").innerHTML = acts.map((act, idx) => `
    <div class="act-card">
      <div class="act-thumb"><canvas id="actCanvas-${idx}"></canvas></div>
      <div>
        <div class="eyebrow">${escapeHtml(act.act)}</div>
        <h3 style="font-family:var(--font-heading);font-size:1.18rem;margin:0.18rem 0 0.45rem;">${escapeHtml(act.title)}</h3>
        <p style="font-size:0.93rem;color:var(--text-secondary);">${escapeHtml(act.story)}</p>
      </div>
    </div>`).join("");
  requestAnimationFrame(() => {
    acts.forEach((_, idx) => {
      renderProceduralCanvasArt(document.getElementById(`actCanvas-${idx}`), { number: idx + 1, title: acts[idx].title }, "story", idx * 47);
    });
  });
}

function renderChapterQuiz() {
  const baseCh = window.activeBook.chapters[window.activeChapterIdx] || window.activeBook.chapters[0];
  if (!baseCh) return;
  const ch = getLocalizedChapterView(baseCh);
  const qList = ch.quiz || baseCh.quiz || [];
  const qKey = `${normalizeStr(window.activeBook.title)}-ch-${baseCh.number}`;
  const savedAns = quizAnswersState[qKey] || {};
  const letters = ["A", "B", "C", "D"];

  let correctCount = 0;
  const answeredCount = Object.keys(savedAns).length;
  qList.forEach((q, idx) => { if (savedAns[idx] === q.answer) correctCount++; });

  const bannerEl = document.getElementById("quizScoreBanner");
  if (bannerEl) {
    const pct = qList.length ? Math.round((correctCount / qList.length) * 100) : 0;
    bannerEl.innerHTML = answeredCount === 0
      ? `<span>🎯 Select an option below to test active recall (${qList.length} questions)</span><span class="match-pill">Unanswered</span>`
      : `<span>🏆 Score: <strong>${correctCount}/${qList.length}</strong> (${pct}% Mastery)</span><span class="match-pill">${answeredCount}/${qList.length} Answered</span>`;
  }

  document.getElementById("quizContainer").innerHTML = qList.map((qItem, qIdx) => {
    const chosen = savedAns[qIdx];
    const hasAnswered = typeof chosen === "number";
    const isRight = chosen === qItem.answer;
    return `
      <div class="quiz-item">
        <div style="font-weight:700;margin-bottom:0.55rem;">Q${qIdx + 1}. ${escapeHtml(qItem.q)}</div>
        ${qItem.options.map((opt, oIdx) => {
          let cls = "quiz-opt";
          if (hasAnswered) {
            if (oIdx === qItem.answer) cls += " correct";
            else if (oIdx === chosen) cls += " wrong";
          }
          return `
            <button type="button" class="${cls}" onclick="checkQuizAnswer(${qIdx}, ${oIdx})">
              <span class="quiz-opt-letter">${letters[oIdx] || oIdx + 1}</span>
              <span>${escapeHtml(opt)}</span>
            </button>`;
        }).join("")}
        <div class="quiz-exp ${hasAnswered ? "" : "hidden"}">
          ${hasAnswered ? (isRight ? "✅ Correct! " : "❌ Not quite. ") + escapeHtml(qItem.explanation || "") : ""}
        </div>
      </div>`;
  }).join("");
}

function checkQuizAnswer(qIdx, chosenIdx) {
  const ch = window.activeBook.chapters[window.activeChapterIdx];
  if (!ch) return;
  const qKey = `${normalizeStr(window.activeBook.title)}-ch-${ch.number}`;
  if (!quizAnswersState[qKey]) quizAnswersState[qKey] = {};
  quizAnswersState[qKey][qIdx] = chosenIdx;
  persistProgressState();
  renderChapterQuiz();
  updateTabBadges();
}

function resetChapterQuiz() {
  const ch = window.activeBook.chapters[window.activeChapterIdx];
  if (!ch) return;
  const qKey = `${normalizeStr(window.activeBook.title)}-ch-${ch.number}`;
  delete quizAnswersState[qKey];
  persistProgressState();
  renderChapterQuiz();
  updateTabBadges();
  showToast("🔄 Quiz answers reset!");
}

/* ==========================================================================
   NOTES / PERSONAL KNOWLEDGE VAULT
   ========================================================================== */
function getNotesKey() {
  return `luminaread_notes_${normalizeStr(window.activeBook.title)}`;
}
function getSavedNotes() {
  return loadJsonStorage(getNotesKey(), []);
}
function saveNotesList(arr) {
  localStorage.setItem(getNotesKey(), JSON.stringify(arr));
  updateTabBadges();
}

function saveSentenceNote(idx) {
  const baseCh = window.activeBook.chapters[window.activeChapterIdx];
  const ch = getLocalizedChapterView(baseCh);
  const text = (window.currentMode === "story" ? ch.storyNarrative : ch.studyNarrative)?.[idx];
  if (!text) return;
  const notes = getSavedNotes();
  notes.unshift({ ch: `Ch. ${baseCh.number} (${window.currentLang.toUpperCase()})`, text, date: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
  saveNotesList(notes);
  if (activeStageTab === "notes") renderNotesTab();
  showToast("📌 Highlight saved to Knowledge Vault!");
}

function addCustomNote() {
  const inp = document.getElementById("customNoteInput");
  const text = inp.value.trim();
  if (!text) return;
  const ch = window.activeBook.chapters[window.activeChapterIdx];
  const notes = getSavedNotes();
  notes.unshift({ ch: `Ch. ${ch.number}`, text, date: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
  saveNotesList(notes);
  inp.value = "";
  renderNotesTab();
}

function deleteNote(idx) {
  const notes = getSavedNotes();
  notes.splice(idx, 1);
  saveNotesList(notes);
  renderNotesTab();
}

function exportNotesOnly() {
  const notes = getSavedNotes();
  if (!notes.length) { showToast("No notes saved yet for this book."); return; }
  const formatted = notes.map(n => `[${n.ch}] ${n.text}`).join("\n");
  navigator.clipboard?.writeText(formatted);
  showToast("📋 Copied all study notes to clipboard!");
}

function renderNotesTab() {
  const container = document.getElementById("notesListContainer");
  if (!container) return;
  const query = (document.getElementById("notesSearchInput")?.value || "").trim().toLowerCase();
  const notes = getSavedNotes();
  const filtered = notes
    .map((n, originalIdx) => ({ ...n, originalIdx }))
    .filter(n => !query || `${n.ch} ${n.text}`.toLowerCase().includes(query));

  container.innerHTML = !filtered.length
    ? `<p style="color:var(--text-muted);font-size:0.88rem;padding:0.5rem 0;">${notes.length ? "No notes match your filter." : "No notes yet. Click 📌 next to any sentence, save key points in Study Mode, or write a takeaway above."}</p>`
    : filtered.map((n) => `
      <div class="note-item">
        <div>
          <span class="match-pill" style="margin-bottom:0.35rem;">${escapeHtml(n.ch)} • ${escapeHtml(n.date)}</span>
          <div style="font-size:0.91rem;">${escapeHtml(n.text)}</div>
        </div>
        <button type="button" class="btn btn-sm" onclick="deleteNote(${n.originalIdx})" title="Delete note">🗑️</button>
      </div>`).join("");
}

/* ==========================================================================
   WEB AUDIO AMBIENT SOUNDSCAPE & SPEECH NARRATION
   ========================================================================== */
function initAudioContext() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AC();
  }
  if (audioCtx.state === "suspended") audioCtx.resume();
}

function startAmbientSoundscape() {
  stopAmbientSoundscape();
  const tuneChoice = document.getElementById("bgTuneSelect").value;
  if (tuneChoice === "off") return;
  initAudioContext();
  const effectiveTune = tuneChoice === "auto"
    ? (window.currentMode === "story" ? "story_pad" : "study_binaural")
    : tuneChoice;
  ambientGain = audioCtx.createGain();
  ambientGain.gain.setValueAtTime(0.026, audioCtx.currentTime);
  ambientGain.connect(audioCtx.destination);
  const freqs = effectiveTune === "story_pad"
    ? [130.81, 196.00, 329.63]
    : effectiveTune === "study_binaural"
      ? [200, 240]
      : [174.61, 220.00, 261.63, 329.63];
  freqs.forEach(freq => {
    const osc = audioCtx.createOscillator();
    osc.type = effectiveTune === "study_lofi" ? "triangle" : "sine";
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    osc.connect(ambientGain);
    osc.start();
    ambientNodes.push(osc);
  });
}

function stopAmbientSoundscape() {
  ambientNodes.forEach(n => { try { n.stop(); n.disconnect(); } catch {} });
  ambientNodes = [];
}

function changeAmbientTune() { if (isSpeaking) startAmbientSoundscape(); }
function changeVoiceEngine(val) {
  voiceEngineMode = val || "auto";
  localStorage.setItem("luminaread_voice_engine_v1", voiceEngineMode);
  loadAvailableVoices();
  if (isSpeaking) { stopAllAudio(); toggleSpeechPlayback(); }
}
function changeNarratorVoice(uri) { selectedVoiceURI = uri; if (isSpeaking) { stopAllAudio(); toggleSpeechPlayback(); } }
function updateSpeechRate(val) {
  speechRate = parseFloat(val) || 1.0;
  if (activeCloudAudio) activeCloudAudio.playbackRate = speechRate;
  else if (isSpeaking) { stopAllAudio(); toggleSpeechPlayback(); }
}
function toggleSpeechPlayback() { if (isSpeaking) stopAllAudio(); else speakFromSentence(0); }

function shouldUseCloudNeuralTts(langCode) {
  if (location.protocol === "file:") return false;
  if (voiceEngineMode === "cloud" || selectedVoiceURI === "__cloud_neural__") return true;
  if (voiceEngineMode === "device") return false;
  const matches = getMatchingDeviceVoices(langCode);
  if (!matches.length) return true;
  if (langCode !== "en") {
    const hasHighQualityLocal = matches.some(v => /natural|neural|online|google|microsoft/i.test(v.name));
    if (!hasHighQualityLocal) return true;
  }
  return false;
}

async function fetchCloudTtsAudioUrl(text, langCode) {
  const cacheKey = `${langCode}|${window.currentMode}|${text}`;
  if (clientTtsBlobCache.has(cacheKey)) return clientTtsBlobCache.get(cacheKey);
  const promise = (async () => {
    const res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, lang: langCode, mode: window.currentMode })
    });
    if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
    const data = await res.json();
    if (!data.audioBase64) throw new Error("Empty TTS payload");
    const bin = atob(data.audioBase64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: data.mimeType || "audio/wav" });
    return URL.createObjectURL(blob);
  })();
  clientTtsBlobCache.set(cacheKey, promise);
  promise.catch(() => clientTtsBlobCache.delete(cacheKey));
  return promise;
}

function speakWithDeviceFallback(cleanText, langCode, mySession, onDone) {
  if (!("speechSynthesis" in window)) { stopAllAudio(); return; }
  window.speechSynthesis.cancel();
  const langInfo = LANG_META[langCode] || LANG_META.en;
  const utter = new SpeechSynthesisUtterance(cleanText);
  utter.lang = langInfo.bcp47;
  const matching = getMatchingDeviceVoices(langCode);
  const chosenVoice = availableVoices.find(v => v.voiceURI === selectedVoiceURI && (v.lang || "").toLowerCase().startsWith(langInfo.prefix))
    || matching[0]
    || (langCode === "ur" ? getMatchingDeviceVoices("hi")[0] : null);
  if (chosenVoice) utter.voice = chosenVoice;
  utter.rate = speechRate * (window.currentMode === "story" ? 0.97 : 1.03);
  utter.pitch = window.currentMode === "story" ? 0.98 : 1.01;
  utter.onend = () => { if (isSpeaking && ttsSessionId === mySession) onDone(); };
  utter.onerror = () => { if (ttsSessionId === mySession) stopAllAudio(); };
  window.speechSynthesis.speak(utter);
}

async function playSingleUtterance(rawSentence, langCode, mySession, onDone) {
  const cleanText = prepareSpeechText(rawSentence, langCode);
  if (!cleanText) { onDone(); return; }

  if (shouldUseCloudNeuralTts(langCode)) {
    try {
      const blobUrl = await fetchCloudTtsAudioUrl(cleanText, langCode);
      if (!isSpeaking || ttsSessionId !== mySession) return;
      if (activeCloudAudio) {
        activeCloudAudio.pause();
        activeCloudAudio = null;
      }
      const audio = new Audio(blobUrl);
      activeCloudAudio = audio;
      audio.playbackRate = speechRate;
      audio.onended = () => { if (isSpeaking && ttsSessionId === mySession) onDone(); };
      audio.onerror = () => speakWithDeviceFallback(cleanText, langCode, mySession, onDone);
      await audio.play();
      return;
    } catch {
      if (!isSpeaking || ttsSessionId !== mySession) return;
    }
  }
  speakWithDeviceFallback(cleanText, langCode, mySession, onDone);
}

function speakFromSentence(startIndex) {
  stopAllAudio();
  if (!availableVoices.length) loadAvailableVoices();
  const baseCh = window.activeBook.chapters[window.activeChapterIdx] || window.activeBook.chapters[0];
  const ch = getLocalizedChapterView(baseCh);
  const sentences = (window.currentMode === "story" ? ch.storyNarrative : ch.studyNarrative) || [];
  if (!sentences.length) return;

  const langCode = window.currentLang;
  const mySession = ++ttsSessionId;
  isSpeaking = true;
  updateAudioUiState(true);
  startAmbientSoundscape();
  let idx = startIndex;

  function speakNext() {
    if (!isSpeaking || ttsSessionId !== mySession || idx >= sentences.length) {
      if (ttsSessionId === mySession) stopAllAudio();
      return;
    }
    document.querySelectorAll(".sent").forEach(el => el.classList.remove("speaking"));
    const activeSpan = document.getElementById(`sent-${idx}`);
    if (activeSpan) {
      activeSpan.classList.add("speaking");
      activeSpan.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    // Lookahead prefetch next sentence's neural audio while current sentence speaks!
    if (idx + 1 < sentences.length && shouldUseCloudNeuralTts(langCode)) {
      const nextClean = prepareSpeechText(sentences[idx + 1], langCode);
      if (nextClean) fetchCloudTtsAudioUrl(nextClean, langCode).catch(() => {});
    }
    playSingleUtterance(sentences[idx], langCode, mySession, () => {
      idx++;
      speakNext();
    });
  }
  speakNext();
}

function speakFullBookStory() {
  stopAllAudio();
  if (!availableVoices.length) loadAvailableVoices();
  const sumView = getLocalizedSummaryView(window.activeBook);
  const segments = [
    sumView.summaryIntro,
    ...(sumView.storyActs || []).map(a => `${a.act}. ${a.title}. ${a.story}`)
  ].filter(Boolean);
  if (!segments.length) return;

  const langCode = window.currentLang;
  const mySession = ++ttsSessionId;
  isSpeaking = true;
  updateAudioUiState(true);
  startAmbientSoundscape();
  let idx = 0;

  function nextSeg() {
    if (!isSpeaking || ttsSessionId !== mySession || idx >= segments.length) {
      if (ttsSessionId === mySession) stopAllAudio();
      return;
    }
    if (idx + 1 < segments.length && shouldUseCloudNeuralTts(langCode)) {
      const nextClean = prepareSpeechText(segments[idx + 1], langCode);
      if (nextClean) fetchCloudTtsAudioUrl(nextClean, langCode).catch(() => {});
    }
    playSingleUtterance(segments[idx], langCode, mySession, () => {
      idx++;
      nextSeg();
    });
  }
  nextSeg();
}

function stopAllAudio() {
  isSpeaking = false;
  ttsSessionId++;
  if (activeCloudAudio) {
    try { activeCloudAudio.pause(); activeCloudAudio.currentTime = 0; } catch {}
    activeCloudAudio = null;
  }
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  stopAmbientSoundscape();
  document.querySelectorAll(".sent").forEach(el => el.classList.remove("speaking"));
  updateAudioUiState(false);
}

function updateAudioUiState(playing) {
  document.getElementById("dockPlayBtn").textContent = playing ? "⏸" : "▶";
  document.getElementById("heroSpeakBtn").textContent = playing ? "⏸ Pause" : "🔊 Listen";
  document.getElementById("eqVisualizer").classList.toggle("active", playing);
}

/* ==========================================================================
   POMODORO & EXPORT
   ========================================================================== */
function updatePomodoroDisplay() {
  const el = document.getElementById("pomoDisplay");
  if (el) {
    el.textContent = `${String(Math.floor(pomoSeconds / 60)).padStart(2, "0")}:${String(pomoSeconds % 60).padStart(2, "0")}`;
  }
}

function togglePomodoro() {
  const btn = document.getElementById("pomoBtn");
  if (pomoInterval) {
    clearInterval(pomoInterval);
    pomoInterval = null;
    btn.textContent = "Start";
  } else {
    btn.textContent = "Pause";
    pomoInterval = setInterval(() => {
      if (pomoSeconds > 0) {
        pomoSeconds--;
        updatePomodoroDisplay();
      } else {
        clearInterval(pomoInterval);
        pomoInterval = null;
        pomoSeconds = 25 * 60;
        updatePomodoroDisplay();
        btn.textContent = "Start";
        showToast("🍅 25-Minute Focus Session Complete! Take a 5-min breather.");
      }
    }, 1000);
  }
}

function resetPomodoro() {
  if (pomoInterval) { clearInterval(pomoInterval); pomoInterval = null; }
  pomoSeconds = 25 * 60;
  updatePomodoroDisplay();
  const btn = document.getElementById("pomoBtn");
  if (btn) btn.textContent = "Start";
}

function exportBookGuide() {
  const book = window.activeBook;
  let md = `# ${book.title} — LuminaRead AI Story & Study Guide\n**Author:** ${book.author} | **Category:** ${book.category} | **Year:** ${book.year}\n\n`;
  md += `## Complete 4-Act Book Story\n${book.summaryIntro}\n\n`;
  (book.storyActs || []).forEach(a => { md += `### ${a.act}: ${a.title}\n${a.story}\n\n`; });
  md += `---\n## Chapters & Study Synthesis\n\n`;
  book.chapters.forEach(c => {
    md += `### Chapter ${c.number}: ${c.title}\n`;
    md += `**Executive Summary:** ${c.chapterSummary || c.studyTakeaway || ""}\n\n`;
    md += `#### Story Narrative\n${(c.storyNarrative || []).join(" ")}\n\n`;
    md += `#### Analytical Narrative\n${(c.studyNarrative || []).join(" ")}\n\n`;
    md += `#### High-Yield Points\n- ${(c.pointsToRemember || []).join("\n- ")}\n\n`;
    md += `#### Flashcards & Key Definitions\n${(c.definitions || []).map(d => `- **${d.term}** (*${d.cat}*): ${d.def} — _Example: ${d.ex}_`).join("\n")}\n\n`;
  });
  const notes = getSavedNotes();
  if (notes.length) {
    md += `---\n## Personal Knowledge Vault Notes\n${notes.map(n => `- **[${n.ch}]** ${n.text}`).join("\n")}\n`;
  }
  const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${book.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-study-guide.md`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast("📥 Exported Complete Markdown Study Guide!");
}

/* ==========================================================================
   7. PRIVATE PER-USER BOOKSHELF (Slim Index + IndexedDB Deep Storage)
   ========================================================================== */
function getUserBookshelf() {
  return loadJsonStorage(SHELF_KEY, []);
}

function buildSlimShelfEntry(bookObj) {
  // Keep localStorage lightweight even for 60-chapter books; full chapters live in IndexedDB
  return {
    title: bookObj.title,
    author: bookObj.author,
    year: bookObj.year,
    category: bookObj.category,
    coverEmoji: bookObj.coverEmoji,
    coverUrl: bookObj.coverUrl,
    summaryIntro: bookObj.summaryIntro,
    storyActs: bookObj.storyActs,
    chapters: (bookObj.chapters || []).slice(0, 12)
  };
}

function saveBookToUserShelf(bookObj) {
  if (!bookObj || !bookObj.title) return;
  LuminaDB.putBook(bookObj);

  const shelf = getUserBookshelf();
  const slim = buildSlimShelfEntry(bookObj);
  const idx = shelf.findIndex(b => normalizeStr(b.title) === normalizeStr(bookObj.title));
  if (idx >= 0) shelf[idx] = slim;
  else shelf.unshift(slim);

  try {
    localStorage.setItem(SHELF_KEY, JSON.stringify(shelf.slice(0, 20)));
    localStorage.setItem(ACTIVE_BOOK_KEY, bookObj.title);
  } catch (e) {
    console.warn("LocalStorage quota full; book safely persisted in IndexedDB.", e);
  }
  renderUserBookshelf();
  renderTopTrendingCarousel();
}

async function loadBookFromUserShelf(idx) {
  const shelf = getUserBookshelf();
  const item = shelf[idx];
  if (!item) return;
  const fullFromDb = await LuminaDB.getBook(item.title);
  window.activeBook = fullFromDb || item;
  window.activeChapterIdx = 0;
  localStorage.setItem(ACTIVE_BOOK_KEY, window.activeBook.title);
  renderBookWorkspace();
  stopAllAudio();
  renderTopTrendingCarousel();
  showToast(`📖 Opened "${window.activeBook.title}"`);
  if (window.currentLang !== "en") {
    ensureChapterTranslated(window.activeBook.chapters[0], window.currentLang);
  } else if (chapterNeedsAI(window.activeBook.chapters[0])) {
    generateChapterWithAI(window.activeBook.chapters[0]);
  } else {
    scheduleNextChapterPrefetch();
  }
}

function deleteBookFromUserShelf(idx, event) {
  event.stopPropagation();
  const shelf = getUserBookshelf();
  const removed = shelf.splice(idx, 1)[0];
  localStorage.setItem(SHELF_KEY, JSON.stringify(shelf));
  if (removed?.title) LuminaDB.deleteBook(removed.title);

  if (removed && normalizeStr(window.activeBook.title) === normalizeStr(removed.title)) {
    window.activeBook = shelf[0] || BOOK_LIBRARY["atomic-habits"];
    window.activeChapterIdx = 0;
    localStorage.setItem(ACTIVE_BOOK_KEY, window.activeBook.title);
    renderBookWorkspace();
  } else {
    renderUserBookshelf();
  }
  renderTopTrendingCarousel();
  showToast(`🗑️ Removed "${removed?.title || "Book"}" from shelf`);
}

function renderUserBookshelf() {
  const container = document.getElementById("userBookshelfList");
  const countBadge = document.getElementById("shelfCountBadge");
  if (!container) return;
  const shelf = getUserBookshelf();
  if (countBadge) countBadge.textContent = String(shelf.length);

  if (!shelf.length) {
    container.innerHTML = `<div style="font-size:0.75rem;color:var(--text-muted);padding:0.35rem 0;">Books you search or upload are saved privately here.</div>`;
    return;
  }
  container.innerHTML = shelf.map((b, idx) => {
    const isAct = normalizeStr(b.title) === normalizeStr(window.activeBook.title);
    return `
      <div class="chapter-item ${isAct ? "active" : ""}" onclick="loadBookFromUserShelf(${idx})" style="padding:0.44rem 0.65rem;">
        <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;font-size:0.79rem;">📘 ${escapeHtml(b.title)}</span>
        <button type="button" class="btn btn-xs" onclick="deleteBookFromUserShelf(${idx}, event)" title="Remove from private shelf">🗑️</button>
      </div>`;
  }).join("");
}

/* ==========================================================================
   INITIALIZATION, DRAG-AND-DROP & KEYBOARD SHORTCUTS
   ========================================================================== */
window.addEventListener("DOMContentLoaded", async () => {
  applyFontSizeClass();
  applyLanguageUiState();
  updateUsageTrackerUi();
  loadAvailableVoices();

  // Search clear button visibility
  const searchInp = document.getElementById("searchInput");
  searchInp?.addEventListener("input", () => {
    document.getElementById("clearSearchBtn")?.classList.toggle("hidden", !searchInp.value);
  });

  // Drag & drop book upload support
  const dropZone = document.getElementById("uploadDropZone");
  if (dropZone) {
    ["dragenter", "dragover"].forEach(evt => {
      dropZone.addEventListener(evt, (e) => { e.preventDefault(); dropZone.classList.add("drag-over"); });
    });
    ["dragleave", "drop"].forEach(evt => {
      dropZone.addEventListener(evt, (e) => { e.preventDefault(); dropZone.classList.remove("drag-over"); });
    });
    dropZone.addEventListener("drop", (e) => {
      if (e.dataTransfer?.files?.length) handleBookUpload(e);
    });
  }

  // Restore last active book from IndexedDB / localStorage
  const savedShelf = getUserBookshelf();
  const lastTitle = localStorage.getItem(ACTIVE_BOOK_KEY);
  if (lastTitle) {
    const dbBook = await LuminaDB.getBook(lastTitle);
    const fallbackShelfBook = savedShelf.find(b => b.title === lastTitle);
    if (dbBook) window.activeBook = dbBook;
    else if (fallbackShelfBook) window.activeBook = fallbackShelfBook;
  } else if (savedShelf[0]) {
    const dbBook = await LuminaDB.getBook(savedShelf[0].title);
    window.activeBook = dbBook || savedShelf[0];
  }

  hydrateStarterTranslations(window.activeBook);
  renderTopTrendingCarousel();
  renderBookWorkspace();
  renderUserBookshelf();

  const initialChapter = window.activeBook.chapters[window.activeChapterIdx];
  if (window.currentLang !== "en" && initialChapter) {
    ensureChapterTranslated(initialChapter, window.currentLang);
  } else if (initialChapter && chapterNeedsAI(initialChapter)) {
    generateChapterWithAI(initialChapter);
  } else {
    scheduleNextChapterPrefetch();
  }

  loadGoogleBookCovers();

  // Debounced rAF resize redraw for High-DPI canvases
  let resizeRaf = null;
  window.addEventListener("resize", () => {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      const ch = window.activeBook.chapters[window.activeChapterIdx];
      if (!ch) return;
      renderProceduralCanvasArt(document.getElementById("procVisualCanvas"), ch, window.currentMode);
      if (window.currentMode === "study" || storyDrawerOpen) {
        drawStudyGraphs(ch, getChapterUserMasteryPct(ch, window.activeChapterIdx));
      }
    });
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeAiModal();
      closeVisualLightbox();
      return;
    }
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    if (e.code === "Space") { e.preventDefault(); toggleSpeechPlayback(); }
    if (e.key === "ArrowRight" && window.activeChapterIdx < window.activeBook.chapters.length - 1) selectChapter(window.activeChapterIdx + 1);
    if (e.key === "ArrowLeft" && window.activeChapterIdx > 0) selectChapter(window.activeChapterIdx - 1);
    if (e.key.toLowerCase() === "m") setAppMode(window.currentMode === "story" ? "study" : "story");
  });
});


/* ==========================================================================
   8. MULTILINGUAL TEXT & NEURAL VOICE ENGINE (URDU, HINDI, TURKISH)
   ========================================================================== */
const STARTER_CH1_TRANSLATIONS = {
  ur: {
    title: "روزانہ 1% معمولی تبدیلیوں کی حیرت انگیز طاقت",
    storyVisualCaption: "اسٹوڈیو منظر: پوشیدہ صلاحیت کی سطح سے گزر کر مرکب ترقی کا سفر۔",
    studyVisualCaption: "سسٹمز بلیو پرنٹ: 1% معمولی بہتری ← پوشیدہ ذخیرہ ← غیر معمولی نتائج۔",
    storyNarrative: [
      "2003 میں برطانوی سائیکلنگ ٹیم ایک صدی سے معمولی کارکردگی کا شکار تھی اور سو سال میں صرف ایک گولڈ میڈل جیت سکی تھی۔",
      "پھر ڈیو بریلزفورڈ نے ’معمولی فوائد کے مجموعے‘ کا خاموش فلسفہ متعارف کرایا: ہر چھوٹے حصے کو الگ کریں اور اس میں صرف ایک فیصد بہتری لائیں۔",
      "انہوں نے سائیکل کی سیٹیں بہتر کیں، ٹائروں کی گرفت مضبوط کی اور کھلاڑیوں کو بیماری سے بچنے کے لیے ہاتھ دھونے تک کے بہترین طریقے سکھائے۔",
      "محض پانچ سال بعد بیجنگ اولمپکس میں برطانوی سائیکلسٹوں نے ساٹھ فیصد گولڈ میڈلز جیت کر دنیا کو حیران کر دیا۔",
      "جیسے ٹھنڈے کمرے میں رکھا برف کا ٹکڑا 32 ڈگری پر پہنچتے ہی اچانک پگھلنے لگتا ہے، آپ کی روزمرہ عادتیں پوشیدہ صلاحیت جمع کرتی رہتی ہیں۔"
    ],
    studyNarrative: [
      "بنیادی اصول: انسانی رویوں کے نتائج لکیری نہیں بلکہ مرکب مساوات Vf = V0(1 + r)^t کے مطابق بڑھتے ہیں۔",
      "روزانہ صرف 1% بہتری سال بھر میں آپ کی صلاحیت کو 37.78 گنا بڑھا دیتی ہے، جبکہ 1% بگاڑ صلاحیت کو تقریباً صفر کے قریب لے آتا ہے۔",
      "پوشیدہ صلاحیت کی سطح (Plateau of Latent Potential) محنت اور ظاہری نتائج کے درمیانی وقفے کو ظاہر کرتی ہے جسے اکثر لوگ مایوسی کی وادی میں ناکامی سمجھ لیتے ہیں۔",
      "اہداف بمقابلہ نظام (Systems vs. Goals): اہداف صرف منزل بتاتے ہیں جبکہ مضبوط نظام وہ روزمرہ عمل ہے جو کامیابی کو یقینی بناتا ہے۔"
    ],
    storyMoral: "برف کا ٹکڑا 28، 30 اور 31 ڈگری پر نہیں پگھلتا مگر کوئی حرارت ضائع نہیں ہوتی—32 ڈگری پر صرف ایک درجہ تبدیلی انقلاب لے آتی ہے۔",
    studyTakeaway: "صرف اہداف پر نظر رکھنے کے بجائے اپنے روزمرہ نظام (System) کو بہتر بنائیں؛ صبر سے ابتدائی وقفہ گزارنا مرکب کامیابی کی کنجی ہے۔",
    storyCharacters: ["ڈیو بریلزفورڈ (نظام کا معمار)", "برطانوی سائیکلنگ ٹیم (عزم کی علامت)", "32 ڈگری برف کا ٹکڑا (تبدیلی کی دہلیز)"],
    storyNextBridge: "جب آپ 1% بہتری کی طاقت سمجھ لیتے ہیں تو اگلا باب بتاتا ہے کہ اپنی شناخت بدلنا عادتوں کو مستقل بنانے کا سب سے تیز راستہ کیوں ہے۔",
    chapterSummary: "روزانہ 1% چھوٹی تبدیلیاں وقت کے ساتھ غیر معمولی مرکب نتائج دیتی ہیں، اگرچہ شروعات میں نتائج مایوسی کی وادی میں چھپے رہتے ہیں۔ پائیدار کامیابی اہداف کے بجائے مضبوط روزمرہ نظام بنانے سے ملتی ہے۔",
    pointsToRemember: [
      "سال بھر روزانہ 1% بہتری آپ کو 37.78 گنا بہتر بناتی ہے۔",
      "بڑی کامیابی اچانک نہیں بلکہ پچھلے بے شمار چھوٹے اقدامات کا نتیجہ ہوتی ہے۔",
      "جیتنے اور ہارنے والوں کے اہداف یکساں ہوتے ہیں—فرق ان کے روزمرہ نظام کا ہوتا ہے۔",
      "مایوسی کی وادی (Valley of Disappointment) میں اپنے عمل پر بھروسہ رکھیں۔"
    ],
    topicsCovered: ["معمولی فوائد (Marginal Gains)", "مرکب ترقی", "پوشیدہ صلاحیت کی سطح", "نظام بمقابلہ اہداف"],
    definitions: [
      { term: "معمولی فوائد کا مجموعہ (Marginal Gains)", cat: "بنیادی اصول", def: "کسی بڑے عمل کے ہر چھوٹے حصے میں 1% بہتری لا کر مجموعی طور پر غیر معمولی برتری حاصل کرنا۔", ex: "مثال: نیند، خوراک اور مشق کے ہر پہلو کو تھوڑا تھوڑا بہتر بنانا۔" },
      { term: "پوشیدہ صلاحیت کی سطح (Latent Plateau)", cat: "سسٹم ڈائنامکس", def: "وہ مرحلہ جہاں مسلسل محنت اندرونی طور پر جمع ہوتی رہتی ہے اور پھر اچانک بڑی کامیابی کی صورت میں ظاہر ہوتی ہے۔", ex: "مثال: بانس کا پودا پانچ سال زمین کے نیچے جڑیں مضبوط کرتا ہے اور پھر چھ ہفتوں میں 90 فٹ بڑھ جاتا ہے۔" },
      { term: "مایوسی کی وادی (Valley of Disappointment)", cat: "ذہنی رجحان", def: "عادت کے ابتدائی دنوں میں انسانی توقعات اور مرکب حقیقت کے درمیان حوصلہ شکن خلا۔", ex: "مثال: تین ہفتے ورزش کے بعد فوری نتیجہ نہ دیکھ کر ہمت ہار دینا۔" }
    ],
    quiz: [
      { q: "زیادہ تر لوگ چند ہفتوں میں اچھی عادتیں کیوں چھوڑ دیتے ہیں؟", options: ["وہ فوری لکیری نتائج کی توقع رکھتے ہیں اور مایوسی کی وادی میں ہمت ہار دیتے ہیں", "1% تبدیلیاں ریاضیاتی طور پر بے اثر ہو جاتی ہیں", "اہداف روزمرہ نظام سے زیادہ اہم ہوتے ہیں"], answer: 0, explanation: "مرکب ترقی ابتدا میں آہستہ نظر آتی ہے جس سے لوگ وقت سے پہلے رک جاتے ہیں۔" },
      { q: "جیمز کلیئر کے مطابق اہداف اور نظام (Systems) میں بنیادی فرق کیا ہے؟", options: ["اہداف وہ نتائج ہیں جو آپ چاہتے ہیں، جبکہ نظام وہ روزمرہ عمل ہے جو ان نتائج تک پہنچاتا ہے", "اہداف مستقل اور نظام عارضی ہوتے ہیں", "دونوں میں کوئی عملی فرق نہیں"], answer: 0, explanation: "روزمرہ نظام درست کرنے سے نتائج خود بخود بہتر ہو جاتے ہیں۔" },
      { q: "روزانہ 1% بہتری 365 دنوں میں ریاضیاتی طور پر کتنی ترقی دیتی ہے؟", options: ["3.65 گنا", "37.78 گنا", "12 گنا"], answer: 1, explanation: "1.01 کی طاقت 365 کا جواب 37.78 بنتا ہے۔" }
    ]
  },
  hi: {
    title: "रोज़ाना 1% छोटे बदलावों की अद्भुत शक्ति",
    storyVisualCaption: "स्टूडियो दृश्य: सुप्त क्षमता के पठार को पार कर चक्रवृद्धि विकास की यात्रा।",
    studyVisualCaption: "सिस्टम्स ब्लूप्रिंट: 1% सूक्ष्म सुधार → सुप्त संचय → घातीय परिणाम।",
    storyNarrative: [
      "2003 में ब्रिटिश साइक्लिंग टीम लगभग एक सदी से साधारण प्रदर्शन से जूझ रही थी और सौ वर्षों में केवल एक स्वर्ण पदक जीत पाई थी।",
      "तब डेव ब्रेल्सफोर्ड ने 'सूक्ष्म लाभों के संचय' का शांत दर्शन पेश किया: साइकिल चलाने से जुड़े हर छोटे हिस्से को अलग करें और उसमें मात्र एक प्रतिशत सुधार करें।",
      "उन्होंने सीटों को नया रूप दिया, टायरों की पकड़ बढ़ाई और खिलाड़ियों को संक्रमण से बचने के लिए हाथ धोने की सही तकनीक भी सिखाई।",
      "केवल पाँच वर्ष बाद बीजिंग ओलंपिक में ब्रिटिश साइकिल चालकों ने 60 प्रतिशत स्वर्ण पदक जीतकर इतिहास रच दिया।",
      "जैसे ठंडे कमरे में रखा बर्फ़ का टुकड़ा 32 डिग्री पर पहुँचते ही अचानक पिघल पड़ता है, आपकी दैनिक आदतें अदृश्य ऊर्जा संचित करती रहती हैं।"
    ],
    studyNarrative: [
      "मूल सिद्धांत: व्यवहारिक परिणाम रैखिक नहीं बल्कि चक्रवृद्धि सूत्र Vf = V0(1 + r)^t के अनुसार बढ़ते हैं।",
      "प्रतिदिन 1% सुधार (1.01^365 = 37.78) एक वर्ष में क्षमता को 37.8 गुना बढ़ा देता है, जबकि 1% गिरावट उसे लगभग शून्य कर देती है।",
      "सुप्त क्षमता का पठार (Plateau of Latent Potential) प्रयास और दृश्य परिणाम के बीच के विलंब को दर्शाता है, जिसे अक्सर निराशा की घाटी में विफलता समझ लिया जाता है।",
      "प्रणाली बनाम लक्ष्य (Systems vs. Goals): लक्ष्य केवल वांछित परिणाम बताते हैं, जबकि प्रणालियाँ वे सतत प्रक्रियाएँ हैं जो परिणाम उत्पन्न करती हैं।"
    ],
    storyMoral: "बर्फ़ का टुकड़ा 28, 30 और 31 डिग्री पर नहीं पिघलता, पर कोई ऊर्जा व्यर्थ नहीं जाती—32 डिग्री का एक छोटा बदलाव बहाव शुरू कर देता है।",
    studyTakeaway: "केवल लक्ष्यों के बजाय दैनिक प्रणाली (System) को अनुकूलित करें; शुरुआती विलंब चरण को पार करना ही चक्रवृद्धि सफलता का रहस्य है।",
    storyCharacters: ["डेव ब्रेल्सफोर्ड (प्रणाली वास्तुकार)", "ब्रिटिश साइक्लिंग टीम (चुनौती विजेता)", "32°F बर्फ़ का टुकड़ा (दहलीज़ रूपक)"],
    storyNextBridge: "जब आप 1% सुधार की शक्ति देख लेते हैं, तो अगला अध्याय बताता है कि अपनी पहचान बदलना आदतों को स्थायी बनाने का सबसे तेज़ तरीका क्यों है।",
    chapterSummary: "रोज़ाना 1% छोटे सुधार समय के साथ असाधारण चक्रवृद्धि परिणाम देते हैं, भले ही शुरुआती प्रगति निराशा की घाटी में छिपी रहे। स्थायी सफलता लक्ष्यों के बजाय मज़बूत दैनिक प्रणालियों से मिलती है।",
    pointsToRemember: [
      "365 दिनों तक प्रतिदिन 1% बेहतर होना आपको 37.78 गुना बेहतर बनाता है।",
      "बड़ी सफलताएँ अचानक नहीं, बल्कि पिछले कई छोटे प्रयासों के दहलीज़ पार करने से मिलती हैं।",
      "विजेताओं और हारने वालों के लक्ष्य समान होते हैं—अंतर उनकी दैनिक प्रणाली का होता है।",
      "निराशा की घाटी (Valley of Disappointment) में अपनी प्रक्रिया पर विश्वास बनाए रखें।"
    ],
    topicsCovered: ["सूक्ष्म लाभ (Marginal Gains)", "चक्रवृद्धि वक्र", "सुप्त क्षमता का पठार", "प्रणाली बनाम लक्ष्य"],
    definitions: [
      { term: "सूक्ष्म लाभों का संचय (Marginal Gains)", cat: "मूल सिद्धांत", def: "किसी प्रक्रिया के हर सूक्ष्म घटक को अलग कर उसमें 1% सुधार करना ताकि संचयी घातीय लाभ मिल सके।", ex: "उदाहरण: नींद, पोषण और अभ्यास के हर छोटे हिस्से को थोड़ा-थोड़ा सुधारना।" },
      { term: "सुप्त क्षमता का पठार (Latent Plateau)", cat: "सिस्टम डायनेमिक्स", def: "वह चरण जहाँ संचित प्रयास दृश्य सफलता दिखाने से पहले अदृश्य रूप से ऊर्जा जमा करता है।", ex: "उदाहरण: बाँस का पौधा 5 साल ज़मीन के नीचे जड़ें फैलाता है और फिर 6 हफ़्तों में 90 फीट बढ़ जाता है।" },
      { term: "निराशा की घाटी (Valley of Disappointment)", cat: "संज्ञानात्मक पूर्वाग्रह", def: "आदत के शुरुआती चरण में रैखिक अपेक्षाओं और चक्रवृद्धि वास्तविकता के बीच का निराशाजनक अंतर।", ex: "उदाहरण: तीन सप्ताह जिम जाने के बाद तुरंत बदलाव न दिखने पर अभ्यास छोड़ देना।" }
    ],
    quiz: [
      { q: "अधिकांश लोग शुरुआती कुछ हफ़्तों में ही अच्छी आदतें क्यों छोड़ देते हैं?", options: ["वे रैखिक प्रगति की उम्मीद करते हैं और निराशा की घाटी में हतोत्साहित हो जाते हैं", "1% सुधार समय के साथ आपस में कट जाते हैं", "लक्ष्य दैनिक प्रणालियों से अधिक महत्वपूर्ण होते हैं"], answer: 0, explanation: "चक्रवृद्धि विकास शुरू में धीमा दिखता है, जिससे लोग दहलीज़ पार करने से पहले ही रुक जाते हैं।" },
      { q: "जेम्स क्लियर के अनुसार लक्ष्य और प्रणाली (Systems) में मुख्य अंतर क्या है?", options: ["लक्ष्य वे परिणाम हैं जो आप चाहते हैं; प्रणाली वह दैनिक प्रक्रिया है जो उन परिणामों को जन्म देती है", "लक्ष्य स्थायी हैं और प्रणाली एक बार की घटना", "प्रणाली में फीडबैक की आवश्यकता नहीं होती"], answer: 0, explanation: "दैनिक प्रक्रिया को सुधारने से परिणाम स्वतः सुधर जाते हैं।" },
      { q: "गणितीय रूप से 365 दिनों तक प्रतिदिन 1% सुधार किसके बराबर होता है?", options: ["3.65 गुना", "37.78 गुना", "12.0 गुना"], answer: 1, explanation: "1.01 की घात 365 का मान 37.78 होता है।" }
    ]
  },
  tr: {
    title: "Küçük %1'lik Değişimlerin Şaşırtıcı Gücü",
    storyVisualCaption: "Stüdyo Sahnesi: Gizli Potansiyel Platosunu aşarak bileşik büyüme yolculuğu.",
    studyVisualCaption: "Sistem Şeması: %1 Marjinal Kazançlar → Gizli Eşik → Üstel Çıktı Döngüsü.",
    storyNarrative: [
      "2003 yılında İngiliz Bisiklet Takımı neredeyse bir asır boyunca sıradanlığa mahkûm olmuş, yüz yılda yalnızca tek bir altın madalya kazanabilmişti.",
      "Ardından Dave Brailsford 'marjinal kazançların birikimi' adlı sessiz bir felsefeyle geldi: bisiklet sürmeyle ilgili her küçük parçayı ayır ve her birini yalnızca yüzde bir geliştir.",
      "Seleleri yeniden tasarladılar, lastik tutuşunu artırdılar ve sporculara soğuk algınlığından korunmaları için en doğru el yıkama yöntemlerini bile öğrettiler.",
      "Tek başına hiçbir dokunuş kahramanca görünmüyordu; ancak yalnızca beş yıl sonra Pekin Olimpiyatları'nda İngiliz bisikletçiler tüm altın madalyaların yüzde altmışını topladı.",
      "Soğuk bir odada durup 32 fahrenhaytta aniden erimeye başlayan bir buz küpü gibi, günlük alışkanlıklarınız da Gizli Potansiyel Platosunu aşana dek görünmez bir güç biriktirir."
    ],
    studyNarrative: [
      "Temel İlke: Davranışsal sonuçlar doğrusal değil, Vf = V0(1 + r)^t denklemiyle yönetilen üstel bir bileşik yörünge izler.",
      "Günlük %1'lik bir gelişim (1.01^365 = 37.78) bir yılda kapasiteyi 37,8 kat artırırken, günlük %1'lik gerileme performansı neredeyse sıfıra indirir.",
      "Gizli Potansiyel Platosu (Plateau of Latent Potential), çaba ile gözlemlenebilir sonuç arasındaki faz gecikmesini tanımlar ve Hayal Kırıklığı Vadisi'nde sıklıkla başarısızlık sanılır.",
      "Sistemler ve Hedefler: Hedefler arzulanan statik sonuçları belirlerken, Sistemler bu sonuçları sürekli üreten geri bildirim döngülerini kurar."
    ],
    storyMoral: "Bir buz küpü 28, 30 ve 31 derecede erimez ama hiçbir ısı boşa gitmemiştir; 32 derecedeki tek bir derecelik artış tüm çözülmeyi başlatır.",
    studyTakeaway: "Statik hedefler yerine günlük sistem verimliliğini optimize edin; doğrusal olmayan gecikme evresini sabırla aşmak üstel büyümeyi açığa çıkarır.",
    storyCharacters: ["Dave Brailsford (Sistem Mimarı)", "İngiliz Bisiklet Takımı (Azimli Meydan Okuyanlar)", "Erime Eşiğindeki Buz Küpü (Eşik Metaforu)"],
    storyNextBridge: "Küçük %1'lik adımların nasıl bileşik büyüdüğünü gördükten sonra, 2. Bölüm alışkanlıkları kalıcı kılmanın en hızlı yolunun neden kimliğinizi değiştirmek olduğunu açıklıyor.",
    chapterSummary: "Günlük %1'lik küçük iyileştirmeler zamanla üstel olarak büyür, ancak ilk sonuçlar Hayal Kırıklığı Vadisi'nde gizlenir. Kalıcı ustalık hedeflere takılmaktan değil, güvenilir günlük sistemler kurmaktan geçer.",
    pointsToRemember: [
      "365 gün boyunca her gün %1 daha iyi olmak sizi 37,78 kat geliştirir.",
      "Büyük kırılma anları, kritik eşiği aşan sayısız küçük eylemin gecikmeli hasadıdır.",
      "Kazananlar ve kaybedenler aynı hedefleri paylaşır; farkı yaratan günlük sistemlerdir.",
      "Hayal Kırıklığı Vadisi'nde sürecinize güvenerek istikrarı koruyun."
    ],
    topicsCovered: ["Marjinal Kazançlar", "Bileşik Eğriler", "Gizli Potansiyel Platosu", "Sistemler ve Hedefler"],
    definitions: [
      { term: "Marjinal Kazançların Birikimi (Marginal Gains)", cat: "Temel İlke", def: "Bir sürecin her mikro bileşenini ayırıp her birini %1 geliştirerek kümülatif üstel avantaj sağlama.", ex: "Örnek: Uyku kalitesi, beslenme ve antrenman detaylarını aynı anda %1 iyileştirmek." },
      { term: "Gizli Potansiyel Platosu (Latent Plateau)", cat: "Sistem Dinamiği", def: "Biriken çabanın görünür bir sıçrama yaratmadan önce enerjiyi görünmez biçimde depoladığı eşik evresi.", ex: "Örnek: Bambunun 5 yıl toprak altında kök salıp ardından 6 haftada 27 metre uzaması." },
      { term: "Hayal Kırıklığı Vadisi (Valley of Disappointment)", cat: "Bilişsel Yanılgı", def: "Alışkanlığın ilk aşamalarında doğrusal beklentiler ile üstel gerçeklik arasındaki moral bozucu boşluk.", ex: "Örnek: Üç haftalık spordan sonra hemen görsel fark görmeyip bırakmak." }
    ],
    quiz: [
      { q: "İnsanların çoğu verimli alışkanlıkları neden ilk birkaç hafta içinde bırakır?", options: ["İlerlemenin doğrusal olacağını sanıp Hayal Kırıklığı Vadisi'nde cesaretlerini kaybederler", "%1'lik gelişmeler zamanla birbirini sıfırlar", "Hedefler günlük sistemlerden daha önemlidir"], answer: 0, explanation: "Bileşik büyüme başta yatay seyreder ve doğrusal beklentinin altında görünür." },
      { q: "James Clear'a göre Hedefler ile Sistemler arasındaki temel fark nedir?", options: ["Hedefler ulaşmak istediğiniz sonuçlardır; Sistemler o sonuçlara götüren günlük süreçlerdir", "Hedefler kalıcı, sistemler geçicidir", "Sistemler geri bildirim gerektirmez"], answer: 0, explanation: "Günlük sistemi iyileştirdiğinizde sonuçlar kendiliğinden düzelir." },
      { q: "365 gün boyunca her gün %1 gelişmek matematiksel olarak neye eşittir?", options: ["3,65 kat", "37,78 kat", "12,0 kat"], answer: 1, explanation: "1,01 üzeri 365 işlemi 37,78 sonucunu verir." }
    ]
  }
};

function hydrateStarterTranslations(book) {
  if (!book || !Array.isArray(book.chapters)) return;
  if (normalizeStr(book.title).includes("atomic habits") && book.chapters[0]) {
    if (!book.chapters[0].translations) {
      book.chapters[0].translations = JSON.parse(JSON.stringify(STARTER_CH1_TRANSLATIONS));
    }
  }
}

function getLocalizedChapterView(ch) {
  if (!ch || window.currentLang === "en") return ch;
  const tr = ch.translations?.[window.currentLang];
  if (!tr) return ch;
  return { ...ch, ...tr };
}

function getLocalizedSummaryView(book) {
  if (!book) return { summaryIntro: "", storyActs: [] };
  if (window.currentLang === "en") {
    return {
      headingTitle: `The Story of ${book.title}`,
      summaryIntro: book.summaryIntro,
      storyActs: book.storyActs
    };
  }
  const tr = book.summaryTranslations?.[window.currentLang];
  if (!tr) {
    return {
      headingTitle: `${book.title}`,
      summaryIntro: book.summaryIntro,
      storyActs: book.storyActs
    };
  }
  return {
    headingTitle: tr.headingTitle || book.title,
    summaryIntro: tr.summaryIntro || book.summaryIntro,
    storyActs: Array.isArray(tr.storyActs) && tr.storyActs.length ? tr.storyActs : book.storyActs
  };
}

function applyLanguageUiState() {
  const lang = window.currentLang || "en";
  document.body.classList.toggle("lang-ur", lang === "ur");
  document.body.classList.toggle("lang-hi", lang === "hi");
  document.body.classList.toggle("lang-tr", lang === "tr");

  const langSel = document.getElementById("langSelect");
  if (langSel) langSel.value = lang;

  const veSel = document.getElementById("voiceEngineSelect");
  if (veSel) veSel.value = voiceEngineMode;
}

async function setAppLanguage(lang) {
  if (!LANG_META[lang]) lang = "en";
  window.currentLang = lang;
  localStorage.setItem("luminaread_lang_v1", lang);
  stopAllAudio();
  applyLanguageUiState();
  loadAvailableVoices();
  hydrateStarterTranslations(window.activeBook);

  const info = LANG_META[lang];
  showToast(`🌐 Language: ${info.nativeName} (${info.name})`);
  renderBookWorkspace();

  if (lang !== "en") {
    const ch = window.activeBook?.chapters?.[window.activeChapterIdx];
    if (ch) await ensureChapterTranslated(ch, lang);
    if (activeStageTab === "summary") await ensureSummaryTranslated(window.activeBook, lang);
  }
}

const CHAPTER_TRANSLATION_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    storyNarrative: { type: "array", items: { type: "string" } },
    studyNarrative: { type: "array", items: { type: "string" } },
    storyMoral: { type: "string" },
    studyTakeaway: { type: "string" },
    storyCharacters: { type: "array", items: { type: "string" } },
    storyNextBridge: { type: "string" },
    chapterSummary: { type: "string" },
    pointsToRemember: { type: "array", items: { type: "string" } },
    topicsCovered: { type: "array", items: { type: "string" } },
    definitions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          term: { type: "string" },
          cat: { type: "string" },
          def: { type: "string" },
          ex: { type: "string" }
        },
        required: ["term", "cat", "def", "ex"]
      }
    },
    quiz: {
      type: "array",
      items: {
        type: "object",
        properties: {
          q: { type: "string" },
          options: { type: "array", items: { type: "string" } },
          answer: { type: "integer" },
          explanation: { type: "string" }
        },
        required: ["q", "options", "answer", "explanation"]
      }
    }
  },
  required: [
    "title", "storyNarrative", "studyNarrative", "storyMoral", "studyTakeaway",
    "storyCharacters", "storyNextBridge", "chapterSummary", "pointsToRemember",
    "topicsCovered", "definitions", "quiz"
  ]
};

async function translateChapterViaFallbackEndpoint(ch, lang) {
  const flat = [
    ch.title || "",
    ...(ch.storyNarrative || []),
    ...(ch.studyNarrative || []),
    ch.storyMoral || "",
    ch.studyTakeaway || "",
    ch.chapterSummary || "",
    ch.storyNextBridge || "",
    ...(ch.pointsToRemember || [])
  ];
  const res = await fetch("/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "translate_fallback", targetLang: lang, texts: flat })
  });
  if (!res.ok) throw new Error("Fallback translation failed");
  const data = await res.json();
  const arr = data.translated || [];
  let ptr = 0;
  const take = () => arr[ptr++] || "";
  const takeN = (n) => { const out = []; for (let i = 0; i < n; i++) out.push(take()); return out.filter(Boolean); };

  const sLen = (ch.storyNarrative || []).length;
  const stLen = (ch.studyNarrative || []).length;
  const ptLen = (ch.pointsToRemember || []).length;

  return {
    title: take() || ch.title,
    storyNarrative: takeN(sLen),
    studyNarrative: takeN(stLen),
    storyMoral: take() || ch.storyMoral,
    studyTakeaway: take() || ch.studyTakeaway,
    chapterSummary: take() || ch.chapterSummary,
    storyNextBridge: take() || ch.storyNextBridge,
    pointsToRemember: takeN(ptLen)
  };
}

async function ensureChapterTranslated(ch, lang) {
  if (!ch || lang === "en" || !LANG_META[lang]) return;
  hydrateStarterTranslations(window.activeBook);
  if (ch.translations?.[lang]?.storyNarrative?.length) return;

  const bookRef = window.activeBook;
  const key = `${normalizeStr(bookRef.title)}-ch-${ch.number}-tr-${lang}`;
  if (inFlightTranslations.has(key)) return inFlightTranslations.get(key);

  const info = LANG_META[lang];
  const banner = document.getElementById("aiStatusBanner");
  const statusText = document.getElementById("aiBannerText");
  const telemetryEl = document.getElementById("aiTelemetryBadge");

  if (bookRef.chapters[window.activeChapterIdx] === ch) {
    banner?.classList.remove("hidden");
    banner?.classList.add("generating");
    telemetryEl?.classList.add("hidden");
    if (statusText) statusText.textContent = `🌐 Translating Chapter ${ch.number} into ${info.nativeName} (${info.name})...`;
  }

  const payloadToTranslate = {
    title: ch.title,
    storyNarrative: ch.storyNarrative,
    studyNarrative: ch.studyNarrative,
    storyMoral: ch.storyMoral,
    studyTakeaway: ch.studyTakeaway,
    storyCharacters: ch.storyCharacters,
    storyNextBridge: ch.storyNextBridge,
    chapterSummary: ch.chapterSummary,
    pointsToRemember: ch.pointsToRemember,
    topicsCovered: ch.topicsCovered,
    definitions: ch.definitions,
    quiz: ch.quiz
  };

  const scriptHint = lang === "ur"
    ? "authentic Urdu script (اردو), keeping key English study terms in parentheses inside definitions"
    : lang === "hi"
      ? "natural Hindi Devanagari script (हिंदी), keeping key English study terms in parentheses inside definitions"
      : "natural, fluent Turkish (Türkçe), keeping key English study terms in parentheses where helpful";

  const prompt = `Translate this book chapter lesson into ${scriptHint}. Preserve exact array lengths and quiz answer integer indices. Return ONLY valid JSON.
Source JSON:
${JSON.stringify(payloadToTranslate)}`;

  const task = (async () => {
    const t0 = performance.now();
    try {
      let translatedObj = null;
      try {
        const res = await callConfiguredLLM(prompt, CHAPTER_TRANSLATION_SCHEMA, { maxOutputTokens: 3400 });
        translatedObj = JSON.parse(res.text.replace(/```json|```/g, "").trim());
      } catch {
        translatedObj = await translateChapterViaFallbackEndpoint(ch, lang);
      }

      if (translatedObj) {
        if (!ch.translations) ch.translations = {};
        ch.translations[lang] = translatedObj;
        saveBookToUserShelf(bookRef);

        if (window.activeBook === bookRef && bookRef.chapters[window.activeChapterIdx] === ch) {
          const sec = ((performance.now() - t0) / 1000).toFixed(1);
          banner?.classList.remove("generating");
          if (statusText) statusText.textContent = `🌐 Translated to ${info.nativeName} (${info.name}) • Voice Narration Ready`;
          if (telemetryEl) {
            telemetryEl.textContent = `⚡ ${sec}s`;
            telemetryEl.classList.remove("hidden");
          }
          renderBookWorkspace();
        } else {
          renderChapterListOnly();
        }
      }
    } catch (err) {
      banner?.classList.remove("generating");
      if (statusText) statusText.textContent = `⚠️ Translation unavailable (${err.message})`;
    } finally {
      inFlightTranslations.delete(key);
    }
  })();

  inFlightTranslations.set(key, task);
  return task;
}

async function ensureSummaryTranslated(book, lang) {
  if (!book || lang === "en" || !LANG_META[lang]) return;
  if (book.summaryTranslations?.[lang]?.storyActs?.length) return;

  const info = LANG_META[lang];
  const key = `${normalizeStr(book.title)}-sum-tr-${lang}`;
  if (inFlightTranslations.has(key)) return inFlightTranslations.get(key);

  const prompt = `Translate this 4-Act Book Story Summary into fluent ${info.name} (${info.nativeName}). Return ONLY valid JSON:
{
  "headingTitle": "Translated title for 'The Story of ${book.title}'",
  "summaryIntro": "Translated summaryIntro",
  "storyActs": [{"act": "...", "title": "...", "story": "..."}]
}
Source:
${JSON.stringify({ summaryIntro: book.summaryIntro, storyActs: book.storyActs })}`;

  const task = (async () => {
    try {
      const res = await callConfiguredLLM(prompt, null, { maxOutputTokens: 1800 });
      const parsed = JSON.parse(res.text.replace(/```json|```/g, "").trim());
      if (!book.summaryTranslations) book.summaryTranslations = {};
      book.summaryTranslations[lang] = parsed;
      saveBookToUserShelf(book);
      if (window.activeBook === book && activeStageTab === "summary") {
        renderBookStorySummary();
      }
    } catch {
      // Fallback via /api/tts translate_fallback
      try {
        const texts = [book.summaryIntro || "", ...(book.storyActs || []).flatMap(a => [a.act, a.title, a.story])];
        const r = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "translate_fallback", targetLang: lang, texts })
        });
        if (r.ok) {
          const d = await r.json();
          const arr = d.translated || [];
          const acts = (book.storyActs || []).map((a, i) => ({
            act: arr[1 + i * 3] || a.act,
            title: arr[2 + i * 3] || a.title,
            story: arr[3 + i * 3] || a.story
          }));
          if (!book.summaryTranslations) book.summaryTranslations = {};
          book.summaryTranslations[lang] = { headingTitle: book.title, summaryIntro: arr[0] || book.summaryIntro, storyActs: acts };
          saveBookToUserShelf(book);
          if (window.activeBook === book && activeStageTab === "summary") renderBookStorySummary();
        }
      } catch {}
    } finally {
      inFlightTranslations.delete(key);
    }
  })();

  inFlightTranslations.set(key, task);
  return task;
}
