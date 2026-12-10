/* ==========================================================================
   LUMINAREAD AI — STUDIO VISUAL ENGINE & INTERACTIVE ANALYTICS SUITE
   High-DPI Multi-Layer Procedural Canvas + Semantic Vector Compositions
   Zero paid image API cost ($0), instant 0ms local rendering
   ========================================================================== */

const VISUAL_THEMES = {
  compass_voyage: {
    label: "Celestial Voyage",
    sky: ["#090d1e", "#171c3a", "#2c1d3d"],
    accents: ["#f59e0b", "#ec4899", "#38bdf8"],
    symbol: "compass"
  },
  citadel_library: {
    label: "Sanctuary Archive",
    sky: ["#120c1c", "#241634", "#3b1f2b"],
    accents: ["#fbbf24", "#f472b6", "#c084fc"],
    symbol: "lantern"
  },
  mountain_summit: {
    label: "Threshold Ascent",
    sky: ["#071322", "#122944", "#2a2344"],
    accents: ["#38bdf8", "#f59e0b", "#34d399"],
    symbol: "summit"
  },
  clockwork_forge: {
    label: "Systems Forge",
    sky: ["#120b09", "#261612", "#1b162a"],
    accents: ["#f97316", "#fbbf24", "#ec4899"],
    symbol: "gears"
  },
  neural_constellation: {
    label: "Cognitive Cosmos",
    sky: ["#060919", "#101938", "#1f163d"],
    accents: ["#818cf8", "#38bdf8", "#f472b6"],
    symbol: "constellation"
  },
  alchemical_garden: {
    label: "Latent Growth",
    sky: ["#071517", "#0f292b", "#1e2538"],
    accents: ["#34d399", "#fbbf24", "#38bdf8"],
    symbol: "tree"
  },
  storm_lighthouse: {
    label: "Guiding Beacon",
    sky: ["#08111f", "#14243b", "#232942"],
    accents: ["#fbbf24", "#38bdf8", "#f43f5e"],
    symbol: "lighthouse"
  },
  prism_horizon: {
    label: "Clarity Prism",
    sky: ["#090814", "#181430", "#251938"],
    accents: ["#ec4899", "#f59e0b", "#06b6d4"],
    symbol: "prism"
  }
};

const THEME_KEYS = Object.keys(VISUAL_THEMES);

function inferVisualThemeKey(chapter, seedOffset = 0) {
  if (chapter?.visualScene?.theme && VISUAL_THEMES[chapter.visualScene.theme]) {
    if (seedOffset === 0) return chapter.visualScene.theme;
  }
  const blob = `${chapter?.title || ""} ${(chapter?.topicsCovered || []).join(" ")} ${(chapter?.storyNarrative || []).join(" ")}`.toLowerCase();
  if (seedOffset === 0) {
    if (/habit|compound|grow|bamboo|ice|seed|tree|root|organic|life/.test(blob)) return "alchemical_garden";
    if (/system|machine|forge|build|loop|process|clock|engine|work/.test(blob)) return "clockwork_forge";
    if (/brain|mind|think|memory|decision|cognitive|neural|attention|focus/.test(blob)) return "neural_constellation";
    if (/history|empire|book|archive|philosophy|ancient|castle|hall|king/.test(blob)) return "citadel_library";
    if (/storm|risk|crisis|fear|ocean|wave|guide|danger|money/.test(blob)) return "storm_lighthouse";
    if (/peak|goal|climb|summit|threshold|plateau|valley|mountain/.test(blob)) return "mountain_summit";
    if (/light|truth|clear|lens|view|perspective|science|quantum/.test(blob)) return "prism_horizon";
  }
  const idx = Math.abs((Number(chapter?.number || 1) * 7 + Number(window.visualSeed || 101) + seedOffset)) % THEME_KEYS.length;
  return THEME_KEYS[idx];
}

function getScenePalette(chapter, seedOffset = 0) {
  const themeKey = inferVisualThemeKey(chapter, seedOffset);
  const base = VISUAL_THEMES[themeKey];
  const aiColors = Array.isArray(chapter?.visualScene?.moodPalette)
    ? chapter.visualScene.moodPalette.filter(c => /^#[0-9a-fA-F]{6}$/.test(c))
    : [];
  return {
    themeKey,
    label: base.label,
    symbol: chapter?.visualScene?.symbol || base.symbol,
    sky: base.sky,
    accents: aiColors.length >= 2 ? [...aiColors, base.accents[2]] : base.accents
  };
}

function renderProceduralCanvasArt(canvas, chapter, mode, seedOffset = 0) {
  if (!canvas || !canvas.parentElement) return;
  const rect = canvas.parentElement.getBoundingClientRect();
  const w = Math.max(240, rect.width || 800);
  const h = Math.max(120, rect.height || 365);
  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const seed = ((chapter?.number || 1) * 97 + (window.visualSeed || 101) + seedOffset) % 360;
  const palette = getScenePalette(chapter, seedOffset);

  if (mode === "story") {
    // 1. Deep multi-stop atmospheric sky
    const sky = ctx.createLinearGradient(0, 0, w * 0.35, h);
    sky.addColorStop(0, palette.sky[0]);
    sky.addColorStop(0.54, palette.sky[1]);
    sky.addColorStop(1, palette.sky[2]);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // 2. Volumetric celestial aura & light beams
    const orbX = w * (0.28 + ((seed % 44) / 100));
    const orbY = h * 0.34;
    const aura = ctx.createRadialGradient(orbX, orbY, 8, orbX, orbY, Math.max(w, h) * 0.46);
    aura.addColorStop(0, hexToRgba(palette.accents[0], 0.55));
    aura.addColorStop(0.35, hexToRgba(palette.accents[1], 0.22));
    aura.addColorStop(0.7, hexToRgba(palette.accents[2], 0.08));
    aura.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, w, h);

    // Subtle diagonal volumetric light rays
    ctx.save();
    for (let r = 0; r < 4; r++) {
      const rayGrad = ctx.createLinearGradient(orbX, orbY - 40, orbX + (r - 1.5) * 190, h);
      rayGrad.addColorStop(0, hexToRgba(palette.accents[0], 0.09));
      rayGrad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = rayGrad;
      ctx.beginPath();
      ctx.moveTo(orbX - 18, orbY);
      ctx.lineTo(orbX + 18, orbY);
      ctx.lineTo(orbX + (r - 1.2) * 240, h);
      ctx.lineTo(orbX + (r - 1.8) * 240, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 3. Crisp starlight & glowing bokeh embers
    for (let i = 0; i < 78; i++) {
      const sx = (i * 149 + seed * 17) % w;
      const sy = (i * 83 + seed * 11) % (h * 0.76);
      const radius = i % 9 === 0 ? 2.4 : i % 3 === 0 ? 1.4 : 0.8;
      ctx.fillStyle = i % 7 === 0
        ? hexToRgba(palette.accents[0], 0.72)
        : `rgba(255, 250, 240, ${0.25 + (i % 5) * 0.13})`;
      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Layered parallax horizon silhouettes
    const drawHorizonLayer = (yBase, amp, freq, fill, phase) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 16; x += 14) {
        const y = yBase
          + Math.sin(x * freq + phase) * amp
          + Math.cos(x * freq * 2.1 + phase * 1.4) * (amp * 0.38);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    };

    drawHorizonLayer(h * 0.66, 28, 0.009, "rgba(26, 19, 46, 0.62)", seed * 0.08);
    drawHorizonLayer(h * 0.76, 20, 0.013, "rgba(16, 12, 30, 0.84)", seed * 0.15 + 1.7);
    drawHorizonLayer(h * 0.87, 11, 0.018, "#07050d", seed * 0.22 + 3.4);

    // Horizon rim glow
    const rim = ctx.createLinearGradient(0, h * 0.72, 0, h);
    rim.addColorStop(0, hexToRgba(palette.accents[1], 0.09));
    rim.addColorStop(1, "rgba(0,0,0,0.45)");
    ctx.fillStyle = rim;
    ctx.fillRect(0, h * 0.72, w, h * 0.28);
  } else {
    // STUDY MODE: Precision Blueprint Canvas
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, "#040b16");
    bg.addColorStop(0.5, "#071527");
    bg.addColorStop(1, "#040d1a");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Soft dual focal glows behind schematic nodes
    const g1 = ctx.createRadialGradient(w * 0.25, h * 0.5, 10, w * 0.25, h * 0.5, w * 0.35);
    g1.addColorStop(0, "rgba(6, 182, 212, 0.14)");
    g1.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, h);

    const g2 = ctx.createRadialGradient(w * 0.75, h * 0.5, 10, w * 0.75, h * 0.5, w * 0.35);
    g2.addColorStop(0, "rgba(59, 130, 246, 0.13)");
    g2.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, w, h);

    // Minor & major blueprint grid
    const step = 28;
    for (let x = 0, col = 0; x < w; x += step, col++) {
      ctx.strokeStyle = col % 4 === 0 ? "rgba(6, 182, 212, 0.14)" : "rgba(6, 182, 212, 0.055)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0, row = 0; y < h; y += step, row++) {
      ctx.strokeStyle = row % 4 === 0 ? "rgba(6, 182, 212, 0.14)" : "rgba(6, 182, 212, 0.055)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Technical corner registration marks
    ctx.strokeStyle = "rgba(56, 189, 248, 0.35)";
    ctx.lineWidth = 1.5;
    const m = 18, len = 12;
    [[m, m, 1, 1], [w - m, m, -1, 1], [m, h - m, 1, -1], [w - m, h - m, -1, -1]].forEach(([cx, cy, dx, dy]) => {
      ctx.beginPath();
      ctx.moveTo(cx, cy + dy * len);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + dx * len, cy);
      ctx.stroke();
    });
  }
}

function buildCenterpieceMotifSvg(symbol, c1, c2, c3) {
  switch (symbol) {
    case "tree":
      return `
        <g transform="translate(400, 152)">
          <circle r="72" fill="url(#emblemGlow)" />
          <circle r="58" fill="rgba(10,14,24,0.62)" stroke="${c1}" stroke-width="1.8" stroke-dasharray="5 4"/>
          <path d="M0,42 L0,-18 M0,10 L-24,-12 M0,2 L24,-18 M0,-8 L-16,-30 M0,-12 L17,-32" stroke="${c2}" stroke-width="3.2" stroke-linecap="round"/>
          <circle cx="0" cy="-34" r="14" fill="${c1}" fill-opacity="0.88"/>
          <circle cx="-25" cy="-15" r="10" fill="${c1}" fill-opacity="0.75"/>
          <circle cx="25" cy="-20" r="10" fill="${c3}" fill-opacity="0.78"/>
          <circle cx="-17" cy="-32" r="8" fill="${c2}" fill-opacity="0.82"/>
          <circle cx="18" cy="-34" r="8" fill="${c1}" fill-opacity="0.82"/>
          <path d="M-22,42 Q0,34 22,42" fill="none" stroke="${c1}" stroke-width="2.2"/>
        </g>`;
    case "gears":
      return `
        <g transform="translate(400, 150)">
          <circle r="72" fill="url(#emblemGlow)" />
          <circle cx="-18" cy="-6" r="32" fill="rgba(10,12,22,0.72)" stroke="${c1}" stroke-width="3" stroke-dasharray="9 5"/>
          <circle cx="-18" cy="-6" r="13" fill="none" stroke="${c2}" stroke-width="2"/>
          <circle cx="24" cy="14" r="24" fill="rgba(10,12,22,0.72)" stroke="${c3}" stroke-width="2.8" stroke-dasharray="7 4"/>
          <circle cx="24" cy="14" r="9" fill="${c1}"/>
          <circle cx="-18" cy="-6" r="5" fill="${c2}"/>
        </g>`;
    case "lantern":
      return `
        <g transform="translate(400, 150)">
          <circle r="74" fill="url(#emblemGlow)" />
          <rect x="-22" y="-34" width="44" height="62" rx="10" fill="rgba(12,10,24,0.72)" stroke="${c1}" stroke-width="2.2"/>
          <path d="M-14,-34 L0,-50 L14,-34" fill="none" stroke="${c1}" stroke-width="2.2"/>
          <path d="M0,-16 C10,-4 10,12 0,18 C-10,12 -10,-4 0,-16 Z" fill="${c1}"/>
          <path d="M0,-8 C5,-1 5,8 0,13 C-5,8 -5,-1 0,-8 Z" fill="#fff7ed"/>
          <line x1="-30" y1="30" x2="30" y2="30" stroke="${c2}" stroke-width="2.5" stroke-linecap="round"/>
        </g>`;
    case "summit":
      return `
        <g transform="translate(400, 154)">
          <circle r="74" fill="url(#emblemGlow)" />
          <polygon points="-56,36 -8,-36 38,36" fill="rgba(14,22,38,0.82)" stroke="${c1}" stroke-width="2.2"/>
          <polygon points="-12,36 26,-18 60,36" fill="rgba(10,16,30,0.88)" stroke="${c3}" stroke-width="2"/>
          <polygon points="-8,-36 -21,-15 -6,-19 5,-14" fill="#f8fafc" opacity="0.9"/>
          <circle cx="-8" cy="-48" r="6" fill="${c2}"/>
        </g>`;
    case "constellation":
      return `
        <g transform="translate(400, 150)">
          <circle r="74" fill="url(#emblemGlow)" />
          <path d="M-42,16 L-14,-24 L26,-14 L44,20 L-4,30 Z" fill="rgba(16,24,48,0.45)" stroke="${c2}" stroke-width="1.8"/>
          <line x1="-14" y1="-24" x2="-4" y2="30" stroke="${c1}" stroke-width="1.4" stroke-dasharray="4 3"/>
          <circle cx="-42" cy="16" r="6" fill="${c1}"/>
          <circle cx="-14" cy="-24" r="7.5" fill="${c2}"/>
          <circle cx="26" cy="-14" r="6.5" fill="${c3}"/>
          <circle cx="44" cy="20" r="5.5" fill="${c1}"/>
          <circle cx="-4" cy="30" r="6.5" fill="#fff"/>
        </g>`;
    case "lighthouse":
      return `
        <g transform="translate(400, 154)">
          <circle r="74" fill="url(#emblemGlow)" />
          <polygon points="0,-28 140,-58 140,-4" fill="${c1}" opacity="0.22"/>
          <polygon points="0,-28 -140,-58 -140,-4" fill="${c1}" opacity="0.14"/>
          <polygon points="-16,38 -9,-22 9,-22 16,38" fill="rgba(15,23,42,0.9)" stroke="${c1}" stroke-width="2.2"/>
          <rect x="-11" y="-34" width="22" height="12" rx="3" fill="${c1}"/>
          <path d="M-44,40 Q-20,32 0,40 T44,40" fill="none" stroke="${c2}" stroke-width="2.4"/>
        </g>`;
    case "prism":
      return `
        <g transform="translate(400, 152)">
          <circle r="74" fill="url(#emblemGlow)" />
          <line x1="-110" y1="10" x2="-22" y2="-2" stroke="#ffffff" stroke-width="2.6" opacity="0.85"/>
          <line x1="20" y1="-8" x2="115" y2="-28" stroke="${c1}" stroke-width="2.8"/>
          <line x1="22" y1="0" x2="115" y2="2" stroke="${c2}" stroke-width="2.8"/>
          <line x1="20" y1="8" x2="115" y2="30" stroke="${c3}" stroke-width="2.8"/>
          <polygon points="0,-38 -36,28 36,28" fill="rgba(255,255,255,0.1)" stroke="#f8fafc" stroke-width="2.2"/>
        </g>`;
    default: // compass
      return `
        <g transform="translate(400, 148)">
          <circle r="74" fill="url(#emblemGlow)" />
          <circle r="58" fill="rgba(10, 9, 20, 0.58)" stroke="${c1}" stroke-opacity="0.8" stroke-width="1.8" stroke-dasharray="7 4"/>
          <circle r="41" fill="none" stroke="${c2}" stroke-width="1.5" stroke-opacity="0.75"/>
          <polygon points="0,-36 9,-9 36,0 9,9 0,36 -9,9 -36,0 -9,-9" fill="${c1}" opacity="0.95"/>
          <polygon points="0,-20 5,-5 20,0 5,5 0,20 -5,5 -20,0 -5,-5" fill="#fffbeb" opacity="0.9"/>
          <circle r="4" fill="${c2}"/>
        </g>`;
  }
}

function getChapterVisualNodes(chapter) {
  if (Array.isArray(chapter?.visualScene?.nodes) && chapter.visualScene.nodes.length >= 3) {
    return chapter.visualScene.nodes.slice(0, 4);
  }
  const defs = chapter?.definitions || [];
  const topics = chapter?.topicsCovered || [];
  const fallbackTerms = [
    defs[0]?.term || topics[0] || "Catalyst Trigger",
    defs[1]?.term || topics[1] || "Core Mechanism",
    defs[2]?.term || topics[2] || "Compound Outcome",
    topics[3] || "Feedback Loop"
  ];
  const roles = ["01 • TRIGGER", "02 • MECHANISM", "03 • OUTCOME", "04 • FEEDBACK"];
  return fallbackTerms.slice(0, 4).map((label, idx) => ({
    label: String(label).slice(0, 26),
    role: roles[idx],
    detail: defs[idx]?.def || chapter?.studyTakeaway || chapter?.chapterSummary || "Central chapter concept."
  }));
}

function buildChapterSvgOverlay(chapter, mode) {
  const esc = window.escapeHtml || ((s) => String(s || ""));
  const palette = getScenePalette(chapter);
  const [c1, c2, c3] = palette.accents;
  const nodes = getChapterVisualNodes(chapter);

  if (mode === "story") {
    const chars = (chapter.storyCharacters || []).slice(0, 2);
    const leftPill = chars[0] ? chars[0].split("(")[0].trim().slice(0, 26) : nodes[0].label;
    const rightPill = chars[1] ? chars[1].split("(")[0].trim().slice(0, 26) : nodes[1].label;
    const headline = (chapter?.visualScene?.headline || chapter.title || "").slice(0, 64);
    const moralSnippet = (chapter.storyMoral || "").slice(0, 88) + ((chapter.storyMoral || "").length > 88 ? "…" : "");

    return `
      <svg viewBox="0 0 800 365" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <radialGradient id="emblemGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="${c1}" stop-opacity="0.42"/>
            <stop offset="60%" stop-color="${c2}" stop-opacity="0.14"/>
            <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
          </radialGradient>
        </defs>

        <!-- Decorative orbital arc -->
        <path d="M 135 205 Q 400 45 665 205" fill="none" stroke="${c1}" stroke-opacity="0.28" stroke-width="1.5" stroke-dasharray="6 6"/>

        <!-- Left & Right Interactive Archetype Badges -->
        <g class="svg-interactive-node" data-node-idx="0" transform="translate(56, 132)" style="cursor:pointer;">
          <rect width="186" height="58" rx="12" fill="rgba(10, 9, 22, 0.76)" stroke="${c1}" stroke-opacity="0.6" stroke-width="1.4"/>
          <text x="16" y="22" fill="${c1}" font-family="JetBrains Mono, monospace" font-size="9.5" font-weight="700">ARCHETYPE • 01</text>
          <text x="16" y="42" fill="#faf6ee" font-family="Plus Jakarta Sans, sans-serif" font-size="12.5" font-weight="700">${esc(leftPill)}</text>
        </g>

        <g class="svg-interactive-node" data-node-idx="1" transform="translate(558, 132)" style="cursor:pointer;">
          <rect width="186" height="58" rx="12" fill="rgba(10, 9, 22, 0.76)" stroke="${c2}" stroke-opacity="0.6" stroke-width="1.4"/>
          <text x="16" y="22" fill="${c2}" font-family="JetBrains Mono, monospace" font-size="9.5" font-weight="700">CATALYST • 02</text>
          <text x="16" y="42" fill="#faf6ee" font-family="Plus Jakarta Sans, sans-serif" font-size="12.5" font-weight="700">${esc(rightPill)}</text>
        </g>

        <!-- Thematic Vector Centerpiece -->
        ${buildCenterpieceMotifSvg(palette.symbol, c1, c2, c3)}

        <!-- Story Plaque -->
        <g transform="translate(110, 268)">
          <rect width="580" height="72" rx="14" fill="rgba(8, 7, 18, 0.78)" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>
          <text x="290" y="27" text-anchor="middle" fill="#faf6ee" font-family="Playfair Display, Georgia, serif" font-size="16" font-weight="700">Ch. ${chapter.number}: ${esc(headline)}</text>
          <text x="290" y="50" text-anchor="middle" fill="#cbd5e1" font-family="Plus Jakarta Sans, sans-serif" font-size="11.5" font-style="italic">"${esc(moralSnippet)}"</text>
        </g>
      </svg>`;
  }

  // STUDY MODE: Interactive 4-Node System Schematic & Feedback Loop
  const n0 = nodes[0], n1 = nodes[1], n2 = nodes[2];
  const loopLabel = (chapter?.topicsCovered?.[0] || "CONTINUOUS REINFORCEMENT & FEEDBACK LOOP").toUpperCase().slice(0, 46);

  return `
    <svg viewBox="0 0 800 365" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <marker id="arrowCyan" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#06b6d4"/>
        </marker>
        <marker id="arrowBlue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#3b82f6"/>
        </marker>
        <marker id="arrowAmber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b"/>
        </marker>
      </defs>

      <!-- Top Reinforcement Arc -->
      <path d="M 655 122 Q 400 36 145 122" fill="none" stroke="#f59e0b" stroke-width="2" stroke-dasharray="6 4" marker-end="url(#arrowAmber)"/>
      <rect x="235" y="52" width="330" height="24" rx="12" fill="rgba(7, 16, 30, 0.9)" stroke="rgba(245, 158, 11, 0.45)" stroke-width="1"/>
      <text x="400" y="68" text-anchor="middle" fill="#fbbf24" font-family="JetBrains Mono, monospace" font-size="10" font-weight="600">↻ ${esc(loopLabel)}</text>

      <!-- Forward Connectors -->
      <line x1="244" y1="182" x2="302" y2="182" stroke="#06b6d4" stroke-width="2.6" marker-end="url(#arrowCyan)"/>
      <line x1="498" y1="182" x2="556" y2="182" stroke="#3b82f6" stroke-width="2.6" marker-end="url(#arrowBlue)"/>

      <!-- Node 1 -->
      <g class="svg-interactive-node" data-node-idx="0" transform="translate(54, 130)" style="cursor:pointer;">
        <rect width="188" height="104" rx="14" fill="rgba(8, 20, 38, 0.92)" stroke="#06b6d4" stroke-width="2"/>
        <rect x="14" y="14" width="84" height="20" rx="6" fill="rgba(6, 182, 212, 0.16)"/>
        <text x="56" y="28" text-anchor="middle" fill="#22d3ee" font-family="JetBrains Mono, monospace" font-size="9.5" font-weight="700">01 • INPUT</text>
        <text x="94" y="60" text-anchor="middle" fill="#f0f9ff" font-family="Plus Jakarta Sans, sans-serif" font-size="13" font-weight="700">${esc(n0.label.slice(0, 22))}</text>
        <text x="94" y="82" text-anchor="middle" fill="#94a3b8" font-family="Plus Jakarta Sans, sans-serif" font-size="10.5">Click to inspect</text>
      </g>

      <!-- Node 2 -->
      <g class="svg-interactive-node" data-node-idx="1" transform="translate(306, 130)" style="cursor:pointer;">
        <rect width="188" height="104" rx="14" fill="rgba(8, 20, 38, 0.92)" stroke="#3b82f6" stroke-width="2"/>
        <rect x="14" y="14" width="106" height="20" rx="6" fill="rgba(59, 130, 246, 0.18)"/>
        <text x="67" y="28" text-anchor="middle" fill="#60a5fa" font-family="JetBrains Mono, monospace" font-size="9.5" font-weight="700">02 • MECHANISM</text>
        <text x="94" y="60" text-anchor="middle" fill="#f0f9ff" font-family="Plus Jakarta Sans, sans-serif" font-size="13" font-weight="700">${esc(n1.label.slice(0, 22))}</text>
        <text x="94" y="82" text-anchor="middle" fill="#94a3b8" font-family="Plus Jakarta Sans, sans-serif" font-size="10.5">Core transformation</text>
      </g>

      <!-- Node 3 -->
      <g class="svg-interactive-node" data-node-idx="2" transform="translate(558, 130)" style="cursor:pointer;">
        <rect width="188" height="104" rx="14" fill="rgba(8, 20, 38, 0.92)" stroke="#10b981" stroke-width="2"/>
        <rect x="14" y="14" width="96" height="20" rx="6" fill="rgba(16, 185, 129, 0.16)"/>
        <text x="62" y="28" text-anchor="middle" fill="#34d399" font-family="JetBrains Mono, monospace" font-size="9.5" font-weight="700">03 • OUTCOME</text>
        <text x="94" y="60" text-anchor="middle" fill="#f0f9ff" font-family="Plus Jakarta Sans, sans-serif" font-size="13" font-weight="700">${esc(n2.label.slice(0, 22))}</text>
        <text x="94" y="82" text-anchor="middle" fill="#94a3b8" font-family="Plus Jakarta Sans, sans-serif" font-size="10.5">Measurable gain</text>
      </g>

      <!-- Bottom Analytical Thesis Strip -->
      <g transform="translate(80, 274)">
        <rect width="640" height="54" rx="12" fill="rgba(5, 13, 25, 0.86)" stroke="rgba(6, 182, 212, 0.28)" stroke-width="1"/>
        <text x="320" y="22" text-anchor="middle" fill="#38bdf8" font-family="JetBrains Mono, monospace" font-size="9.5" font-weight="700">SYSTEM THESIS • CHAPTER ${chapter.number}</text>
        <text x="320" y="41" text-anchor="middle" fill="#cbd5e1" font-family="Plus Jakarta Sans, sans-serif" font-size="11.5">${esc((chapter.studyTakeaway || chapter.title || "").slice(0, 86))}</text>
      </g>
    </svg>`;
}

function bindVisualNodeInteractions(container, chapter) {
  const tooltip = document.getElementById("visualNodeTooltip");
  if (!container || !tooltip) return;
  tooltip.classList.add("hidden");
  const nodes = getChapterVisualNodes(chapter);

  container.querySelectorAll(".svg-interactive-node").forEach((el) => {
    const idx = Number(el.getAttribute("data-node-idx")) || 0;
    const info = nodes[idx] || nodes[0];
    const showTip = (ev) => {
      const stageRect = container.parentElement.getBoundingClientRect();
      const x = Math.min(stageRect.width - 115, Math.max(115, (ev.clientX || stageRect.left + stageRect.width / 2) - stageRect.left));
      const y = Math.max(68, (ev.clientY || stageRect.top + 140) - stageRect.top);
      tooltip.style.left = `${x}px`;
      tooltip.style.top = `${y}px`;
      tooltip.innerHTML = `<strong style="color:var(--accent-primary);display:block;margin-bottom:2px;">${(window.escapeHtml || String)(info.label)}</strong><span>${(window.escapeHtml || String)(info.detail.slice(0, 140))}</span>`;
      tooltip.classList.remove("hidden");
    };
    el.addEventListener("mouseenter", showTip);
    el.addEventListener("click", (ev) => { ev.stopPropagation(); showTip(ev); });
    el.addEventListener("mouseleave", () => tooltip.classList.add("hidden"));
  });
}

function openVisualLightbox() {
  const modal = document.getElementById("visualLightbox");
  const ch = window.activeBook?.chapters?.[window.activeChapterIdx];
  if (!modal || !ch) return;
  modal.classList.remove("hidden");
  const isStory = window.currentMode === "story";
  const palette = getScenePalette(ch);
  document.getElementById("lightboxEyebrow").textContent = `CHAPTER ${ch.number} • ${isStory ? palette.label.toUpperCase() : "SYSTEMS BLUEPRINT"}`;
  document.getElementById("lightboxTitle").textContent = ch.title;
  document.getElementById("lightboxCaption").textContent = isStory ? ch.storyVisualCaption : ch.studyVisualCaption;

  requestAnimationFrame(() => {
    renderProceduralCanvasArt(document.getElementById("lightboxCanvas"), ch, window.currentMode);
    const customSvg = isStory ? ch.storySvg : ch.studySvg;
    document.getElementById("lightboxSvgContainer").innerHTML = customSvg || buildChapterSvgOverlay(ch, window.currentMode);
  });
}

function closeVisualLightbox() {
  document.getElementById("visualLightbox")?.classList.add("hidden");
}

function downloadVisualSnapshot() {
  const ch = window.activeBook?.chapters?.[window.activeChapterIdx];
  if (!ch) return;
  const outW = 1600, outH = 730;
  const offCanvas = document.createElement("canvas");
  offCanvas.width = outW;
  offCanvas.height = outH;
  const tempWrap = document.createElement("div");
  tempWrap.style.width = `${outW}px`;
  tempWrap.style.height = `${outH}px`;
  const bgCanvas = document.createElement("canvas");
  tempWrap.appendChild(bgCanvas);
  Object.defineProperty(tempWrap, "getBoundingClientRect", {
    value: () => ({ width: outW, height: outH })
  });
  renderProceduralCanvasArt(bgCanvas, ch, window.currentMode);

  const ctx = offCanvas.getContext("2d");
  ctx.drawImage(bgCanvas, 0, 0, outW, outH);

  const svgEl = document.querySelector("#svgVisualContainer svg");
  if (!svgEl) return;
  const clone = svgEl.cloneNode(true);
  clone.setAttribute("width", String(outW));
  clone.setAttribute("height", String(outH));
  const svgXml = new XMLSerializer().serializeToString(clone);
  const svgBlob = new Blob([svgXml], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    ctx.drawImage(img, 0, 0, outW, outH);
    URL.revokeObjectURL(url);
    const link = document.createElement("a");
    link.download = `luminaread-ch${ch.number}-${window.currentMode}.png`;
    link.href = offCanvas.toDataURL("image/png");
    link.click();
    if (window.showToast) window.showToast("📷 Downloaded High-Res PNG Visual!");
  };
  img.onerror = () => URL.revokeObjectURL(url);
  img.src = url;
}

function hexToRgba(hex, alpha) {
  const clean = String(hex || "#f59e0b").replace("#", "");
  if (clean.length !== 6) return `rgba(245, 158, 11, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/* ==========================================================================
   INTERACTIVE 3-CHART ANALYTICS SUITE (SMOOTH BEZIER, PILLARS, 5-AXIS RADAR)
   ========================================================================== */

function computeChapterGraphData(chapter, userMasteryPct = 0) {
  const g = chapter?.graphData || {};
  const text = `${(chapter?.storyNarrative || []).join(" ")} ${(chapter?.studyNarrative || []).join(" ")} ${chapter?.rawExcerpt || ""}`;
  const words = text.split(/\s+/).filter(Boolean);
  const avgWordLen = words.length ? words.reduce((s, w) => s + w.replace(/[^a-zA-Z]/g, "").length, 0) / words.length : 5.2;
  const chSeed = (Number(chapter?.number || 1) * 19 + words.length) % 23;

  const lineLabels = Array.isArray(g.lineLabels) && g.lineLabels.length >= 4
    ? g.lineLabels.slice(0, 6)
    : ["Phase 1", "Phase 2", "Phase 3", "Phase 4", "Phase 5", "Phase 6"];

  const primarySeries = Array.isArray(g.primarySeries) && g.primarySeries.length === lineLabels.length
    ? g.primarySeries.map(v => clampNum(v, 2, 100))
    : [12 + (chSeed % 8), 24 + (chSeed % 9), 41 + (chSeed % 10), 63 + (chSeed % 8), 82 + (chSeed % 7), 95];

  const secondarySeries = Array.isArray(g.secondarySeries) && g.secondarySeries.length === lineLabels.length
    ? g.secondarySeries.map(v => clampNum(v, 2, 100))
    : [18, 28, 38, 48, 58, 68];

  const topics = chapter?.topicsCovered || [];
  const barLabels = Array.isArray(g.barLabels) && g.barLabels.length >= 3
    ? g.barLabels.slice(0, 4)
    : [
        (topics[0] || "Core Framework").slice(0, 20),
        (topics[1] || "Applied Systems").slice(0, 20),
        (topics[2] || "Empirical Evidence").slice(0, 20),
        "Long-Term Retention"
      ];

  const barValues = Array.isArray(g.barValues) && g.barValues.length >= barLabels.length
    ? g.barValues.slice(0, barLabels.length).map(v => clampNum(v, 10, 100))
    : [
        clampNum(Math.round(78 + (chSeed % 16)), 55, 98),
        clampNum(Math.round(74 + ((chSeed * 3) % 20)), 50, 97),
        clampNum(Math.round(68 + avgWordLen * 3.5), 48, 96),
        clampNum(Math.round(82 + ((chSeed * 5) % 14)), 60, 99)
      ];

  const radarLabels = ["Depth", "Utility", "Rigor", "Clarity", "Synthesis"];
  const radarValues = Array.isArray(g.radarValues) && g.radarValues.length === 5
    ? g.radarValues.map(v => clampNum(v, 25, 100))
    : [
        clampNum(Math.round(72 + avgWordLen * 3.2), 55, 98),
        clampNum(barValues[1] || 86, 55, 98),
        clampNum(barValues[2] || 82, 50, 97),
        clampNum(88 - Math.max(0, Math.round((avgWordLen - 6) * 6)), 62, 97),
        clampNum(Math.round((primarySeries[primarySeries.length - 1] + (barValues[0] || 85)) / 2), 60, 99)
      ];

  return {
    chart1Title: g.chart1Title || (chapter?.aiEnhanced ? "AI Concept Trajectory & Compounding" : "Concept Trajectory & Retention Curve"),
    chart2Title: g.chart2Title || "Chapter Analytical Pillars & Weight",
    chart3Title: "5-Axis Cognitive & Mastery Radar",
    lineLabels,
    primarySeries,
    secondarySeries,
    primaryLabel: g.primaryLabel || "Chapter Trajectory",
    secondaryLabel: g.secondaryLabel || "Linear Baseline",
    barLabels,
    barValues,
    radarLabels,
    radarValues,
    userMasteryPct: clampNum(userMasteryPct, 8, 100)
  };
}

function clampNum(val, min, max) {
  const n = Number(val);
  if (Number.isNaN(n)) return min;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function drawSmoothSpline(ctx, pts) {
  if (!pts.length) return;
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i === 0 ? i : i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2 < pts.length ? i + 2 : i + 1];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
  }
}

function drawRoundedBar(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, height / 2, width / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawStudyGraphs(chapter, userMasteryPct = 0) {
  if (!chapter) return;
  const isStudy = window.currentMode === "study";
  const accent = isStudy ? "#06b6d4" : "#f59e0b";
  const accent2 = isStudy ? "#3b82f6" : "#ec4899";
  const accent3 = "#10b981";
  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  const data = computeChapterGraphData(chapter, userMasteryPct);

  const t1 = document.getElementById("chart1Title");
  const t2 = document.getElementById("chart2Title");
  const t3 = document.getElementById("chart3Title");
  const srcBadge = document.getElementById("graphSourceBadge");
  if (t1) t1.textContent = data.chart1Title;
  if (t2) t2.textContent = data.chart2Title;
  if (t3) t3.textContent = data.chart3Title;
  if (srcBadge) srcBadge.textContent = chapter.aiEnhanced ? "✨ AI-Calibrated Metrics" : "📐 Lexical & Structural Model";

  renderTrajectoryChart(data, accent, accent2, dpr);
  renderPillarsChart(data, accent, accent2, dpr);
  renderRadarChart(data, accent, accent3, dpr);
}

function renderTrajectoryChart(data, accent, accent2, dpr, hoverIdx = -1) {
  const c1 = document.getElementById("studyChart1");
  if (!c1 || !c1.parentElement) return;
  const w = Math.max(220, c1.parentElement.clientWidth || 340);
  const h = 235;
  c1.width = Math.round(w * dpr);
  c1.height = Math.round(h * dpr);
  const ctx = c1.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const padL = 38, padR = 16, padT = 32, padB = 32;
  const plotW = w - padL - padR, plotH = h - padT - padB;

  // Grid lines
  for (let i = 0; i <= 4; i++) {
    const y = padT + (plotH * i) / 4;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
    ctx.fillStyle = "#64748b";
    ctx.font = "600 10px 'JetBrains Mono', monospace";
    ctx.textAlign = "right";
    ctx.fillText(`${100 - i * 25}%`, padL - 6, y + 3);
  }

  const count = data.lineLabels.length;
  const ptsPrimary = data.primarySeries.map((val, idx) => ({
    x: padL + (plotW * idx) / Math.max(1, count - 1),
    y: padT + plotH - (val / 100) * plotH,
    val,
    label: data.lineLabels[idx]
  }));
  const ptsSecondary = data.secondarySeries.map((val, idx) => ({
    x: padL + (plotW * idx) / Math.max(1, count - 1),
    y: padT + plotH - (val / 100) * plotH,
    val
  }));

  // Hover vertical crosshair
  if (hoverIdx >= 0 && ptsPrimary[hoverIdx]) {
    const hx = ptsPrimary[hoverIdx].x;
    ctx.strokeStyle = hexToRgba(accent, 0.45);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(hx, padT);
    ctx.lineTo(hx, padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Secondary dashed smooth spline
  ctx.strokeStyle = "rgba(148, 163, 184, 0.72)";
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  drawSmoothSpline(ctx, ptsSecondary);
  ctx.stroke();
  ctx.setLineDash([]);

  // Primary smooth area fill
  const areaGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
  areaGrad.addColorStop(0, hexToRgba(accent, 0.34));
  areaGrad.addColorStop(1, hexToRgba(accent2, 0.02));
  ctx.fillStyle = areaGrad;
  ctx.beginPath();
  drawSmoothSpline(ctx, ptsPrimary);
  ctx.lineTo(ptsPrimary[ptsPrimary.length - 1].x, padT + plotH);
  ctx.lineTo(ptsPrimary[0].x, padT + plotH);
  ctx.closePath();
  ctx.fill();

  // Primary smooth curve
  const lineGrad = ctx.createLinearGradient(padL, 0, w - padR, 0);
  lineGrad.addColorStop(0, accent);
  lineGrad.addColorStop(1, accent2);
  ctx.strokeStyle = lineGrad;
  ctx.lineWidth = 3;
  ctx.beginPath();
  drawSmoothSpline(ctx, ptsPrimary);
  ctx.stroke();

  // Data nodes & X-axis labels
  ptsPrimary.forEach((pt, idx) => {
    const isHov = idx === hoverIdx;
    if (isHov) {
      ctx.fillStyle = hexToRgba(accent, 0.28);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#0b1120";
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, isHov ? 5.2 : 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isHov ? "#ffffff" : accent;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.fillStyle = isHov ? "#f8fafc" : "#94a3b8";
    ctx.font = `${isHov ? "700" : "500"} 10px 'Plus Jakarta Sans', sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText(pt.label.slice(0, 8), pt.x, h - 10);
  });

  // Legend
  ctx.font = "600 10.5px 'Plus Jakarta Sans', sans-serif";
  ctx.textAlign = "left";
  ctx.fillStyle = accent;
  ctx.fillText(`● ${data.primaryLabel.slice(0, 22)}`, padL, 16);
  ctx.fillStyle = "#94a3b8";
  ctx.fillText(`┄ ${data.secondaryLabel.slice(0, 20)}`, Math.min(w - 115, padL + 148), 16);

  c1._hitData = { ptsPrimary, ptsSecondary, data, accent, accent2, dpr };
  if (!c1._boundInteractive) {
    c1._boundInteractive = true;
    const tip = document.getElementById("chartTooltip1");
    c1.addEventListener("mousemove", (e) => {
      const st = c1._hitData;
      if (!st) return;
      const rect = c1.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      let best = 0, bestDist = Infinity;
      st.ptsPrimary.forEach((p, idx) => {
        const d = Math.abs(p.x - mx);
        if (d < bestDist) { bestDist = d; best = idx; }
      });
      renderTrajectoryChart(st.data, st.accent, st.accent2, st.dpr, best);
      if (tip) {
        const p = st.ptsPrimary[best];
        const s = st.ptsSecondary[best]?.val ?? 0;
        const diff = p.val - s;
        tip.style.left = `${Math.min(rect.width - 75, Math.max(75, p.x))}px`;
        tip.style.top = `${Math.max(42, p.y)}px`;
        tip.innerHTML = `<strong>${(window.escapeHtml || String)(p.label)}</strong><br/>${(window.escapeHtml || String)(st.data.primaryLabel)}: <strong>${p.val}%</strong><br/>${(window.escapeHtml || String)(st.data.secondaryLabel)}: ${s}% <span style="color:${diff >= 0 ? '#34d399' : '#f87171'};">(${diff >= 0 ? '+' : ''}${diff}%)</span>`;
        tip.classList.remove("hidden");
      }
    });
    c1.addEventListener("mouseleave", () => {
      const st = c1._hitData;
      if (st) renderTrajectoryChart(st.data, st.accent, st.accent2, st.dpr, -1);
      tip?.classList.add("hidden");
    });
  }
}

function renderPillarsChart(data, accent, accent2, dpr, hoverIdx = -1) {
  const c2 = document.getElementById("studyChart2");
  if (!c2 || !c2.parentElement) return;
  const w = Math.max(220, c2.parentElement.clientWidth || 340);
  const h = 235;
  c2.width = Math.round(w * dpr);
  c2.height = Math.round(h * dpr);
  const ctx = c2.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const count = data.barLabels.length;
  const topPad = 14;
  const rowH = (h - topPad - 12) / Math.max(1, count);
  const barX = 12, barMaxW = w - 24;
  const rows = [];

  data.barLabels.forEach((lbl, idx) => {
    const val = data.barValues[idx];
    const y = topPad + idx * rowH;
    const isHov = idx === hoverIdx;

    ctx.fillStyle = isHov ? "#ffffff" : "#e2e8f0";
    ctx.font = `${isHov ? "700" : "600"} 11.5px 'Plus Jakarta Sans', sans-serif`;
    ctx.textAlign = "left";
    ctx.fillText(lbl.slice(0, 26), barX, y + 14);

    ctx.fillStyle = isHov ? accent : "#94a3b8";
    ctx.font = "700 11px 'JetBrains Mono', monospace";
    ctx.textAlign = "right";
    ctx.fillText(`${val}%`, barX + barMaxW, y + 14);

    // Track
    ctx.fillStyle = "rgba(255, 255, 255, 0.07)";
    drawRoundedBar(ctx, barX, y + 20, barMaxW, 11, 6);
    ctx.fill();

    // Fill
    const fillW = Math.max(10, (barMaxW * val) / 100);
    const grad = ctx.createLinearGradient(barX, 0, barX + fillW, 0);
    grad.addColorStop(0, accent);
    grad.addColorStop(1, accent2);
    ctx.fillStyle = grad;
    drawRoundedBar(ctx, barX, y + 20, fillW, 11, 6);
    ctx.fill();

    if (isHov) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    rows.push({ yMin: y, yMax: y + rowH, label: lbl, val, centerY: y + 22 });
  });

  c2._hitData = { rows, data, accent, accent2, dpr };
  if (!c2._boundInteractive) {
    c2._boundInteractive = true;
    const tip = document.getElementById("chartTooltip2");
    c2.addEventListener("mousemove", (e) => {
      const st = c2._hitData;
      if (!st) return;
      const rect = c2.getBoundingClientRect();
      const my = e.clientY - rect.top;
      const idx = st.rows.findIndex(r => my >= r.yMin && my <= r.yMax);
      renderPillarsChart(st.data, st.accent, st.accent2, st.dpr, idx);
      if (tip && idx >= 0) {
        const r = st.rows[idx];
        const tier = r.val >= 85 ? "Critical High-Leverage Pillar" : r.val >= 70 ? "Core Supporting Driver" : "Secondary Moderator";
        tip.style.left = `${rect.width / 2}px`;
        tip.style.top = `${Math.max(40, r.centerY)}px`;
        tip.innerHTML = `<strong>${(window.escapeHtml || String)(r.label)}: ${r.val}%</strong><br/><span style="color:#94a3b8;">${tier}</span>`;
        tip.classList.remove("hidden");
      } else {
        tip?.classList.add("hidden");
      }
    });
    c2.addEventListener("mouseleave", () => {
      const st = c2._hitData;
      if (st) renderPillarsChart(st.data, st.accent, st.accent2, st.dpr, -1);
      tip?.classList.add("hidden");
    });
  }
}

function renderRadarChart(data, accent, masteryColor, dpr, hoverIdx = -1) {
  const c3 = document.getElementById("studyChart3");
  if (!c3 || !c3.parentElement) return;
  const w = Math.max(220, c3.parentElement.clientWidth || 340);
  const h = 235;
  c3.width = Math.round(w * dpr);
  c3.height = Math.round(h * dpr);
  const ctx = c3.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2, cy = h / 2 + 8;
  const radius = Math.min(w * 0.32, h * 0.34);
  const axes = data.radarLabels.length;
  const angleFor = (i) => -Math.PI / 2 + (i * Math.PI * 2) / axes;

  // Concentric pentagons
  for (let ring = 1; ring <= 4; ring++) {
    const r = (radius * ring) / 4;
    ctx.strokeStyle = ring === 4 ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.07)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < axes; i++) {
      const a = angleFor(i);
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }

  // Axis spokes & labels
  const vertices = [];
  for (let i = 0; i < axes; i++) {
    const a = angleFor(i);
    ctx.strokeStyle = "rgba(255,255,255,0.09)";
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
    ctx.stroke();

    const lx = cx + Math.cos(a) * (radius + 18);
    const ly = cy + Math.sin(a) * (radius + 14);
    ctx.fillStyle = i === hoverIdx ? "#ffffff" : "#94a3b8";
    ctx.font = `${i === hoverIdx ? "700" : "600"} 10.5px 'Plus Jakarta Sans', sans-serif`;
    ctx.textAlign = Math.abs(Math.cos(a)) < 0.2 ? "center" : Math.cos(a) > 0 ? "left" : "right";
    ctx.fillText(data.radarLabels[i], lx, ly + 3);

    const val = data.radarValues[i];
    const vx = cx + Math.cos(a) * ((radius * val) / 100);
    const vy = cy + Math.sin(a) * ((radius * val) / 100);
    vertices.push({ x: vx, y: vy, label: data.radarLabels[i], val });
  }

  // User Mastery Overlay Polygon
  const mPct = data.userMasteryPct;
  ctx.fillStyle = hexToRgba(masteryColor, 0.14);
  ctx.strokeStyle = hexToRgba(masteryColor, 0.72);
  ctx.lineWidth = 1.6;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  for (let i = 0; i < axes; i++) {
    const a = angleFor(i);
    const mr = (radius * mPct) / 100;
    const mx = cx + Math.cos(a) * mr, my = cy + Math.sin(a) * mr;
    if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);

  // Chapter Cognitive Profile Polygon
  ctx.fillStyle = hexToRgba(accent, 0.26);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  vertices.forEach((v, i) => {
    if (i === 0) ctx.moveTo(v.x, v.y); else ctx.lineTo(v.x, v.y);
  });
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  vertices.forEach((v, i) => {
    ctx.fillStyle = i === hoverIdx ? "#ffffff" : accent;
    ctx.beginPath();
    ctx.arc(v.x, v.y, i === hoverIdx ? 5 : 3.5, 0, Math.PI * 2);
    ctx.fill();
  });

  // Top Legend
  ctx.font = "600 10px 'Plus Jakarta Sans', sans-serif";
  ctx.textAlign = "left";
  ctx.fillStyle = accent;
  ctx.fillText("● Chapter Profile", 10, 14);
  ctx.fillStyle = masteryColor;
  ctx.fillText(`┄ Your Mastery (${mPct}%)`, w - 122, 14);

  c3._hitData = { vertices, data, accent, masteryColor, dpr };
  if (!c3._boundInteractive) {
    c3._boundInteractive = true;
    const tip = document.getElementById("chartTooltip3");
    c3.addEventListener("mousemove", (e) => {
      const st = c3._hitData;
      if (!st) return;
      const rect = c3.getBoundingClientRect();
      const mx = e.clientX - rect.left, my = e.clientY - rect.top;
      let best = -1, bestDist = 36;
      st.vertices.forEach((v, idx) => {
        const d = Math.hypot(v.x - mx, v.y - my);
        if (d < bestDist) { bestDist = d; best = idx; }
      });
      renderRadarChart(st.data, st.accent, st.masteryColor, st.dpr, best);
      if (tip && best >= 0) {
        const v = st.vertices[best];
        tip.style.left = `${Math.min(rect.width - 70, Math.max(70, v.x))}px`;
        tip.style.top = `${Math.max(40, v.y)}px`;
        tip.innerHTML = `<strong>${(window.escapeHtml || String)(v.label)}: ${v.val}/100</strong><br/>Your Mastery: ${st.data.userMasteryPct}%`;
        tip.classList.remove("hidden");
      } else {
        tip?.classList.add("hidden");
      }
    });
    c3.addEventListener("mouseleave", () => {
      const st = c3._hitData;
      if (st) renderRadarChart(st.data, st.accent, st.masteryColor, st.dpr, -1);
      tip?.classList.add("hidden");
    });
  }
}
