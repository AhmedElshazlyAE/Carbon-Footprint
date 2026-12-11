/**
 * CarbonMind Full-Viewport 2D Metallic Hairline Triangulated Mesh Background
 *
 * Sits directly in front of body's lime-white/dark background and behind the
 * 5-panel accordion tabs, navbar, and footer:
 *  - Non-crossing equilateral hex-lattice triangulation with disciplined jitter
 *    (uniformly shaped triangles, zero tiny slivers or crossed edges)
 *  - Brushed metallic gray gradient finish in Light mode; luminous silver-sage
 *    metallic finish in Dark mode, with Botanical Emerald radial hover bloom
 *  - Seamless periodic horizontal looping drift (zero jump/seam)
 *  - Randomized organic expanding & shrinking pulse pockets + per-node harmonics
 *  - Pointer hover radial expansion tested against undisplaced rest coords (no flicker)
 *  - Native Light/Dark theme token sync, HiDPI crispness, reduced-motion & offscreen sleep
 */

function hash(x, y, s) {
  const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453123;
  return v - Math.floor(v);
}

function parseRgb(str, fallback) {
  if (!str) return fallback;
  const s = str.trim();
  if (s.startsWith("#")) {
    const h = s.slice(1);
    if (h.length === 3) {
      return [
        parseInt(h[0] + h[0], 16),
        parseInt(h[1] + h[1], 16),
        parseInt(h[2] + h[2], 16)
      ];
    }
    if (h.length >= 6) {
      return [
        parseInt(h.slice(0, 2), 16),
        parseInt(h.slice(2, 4), 16),
        parseInt(h.slice(4, 6), 16)
      ];
    }
  }
  const m = s.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return fallback;
}

export function initBgHairlineMesh(canvas) {
  if (!canvas || typeof window === "undefined") return () => {};
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return () => {};

  const reducedMotionMq = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reducedMotion = reducedMotionMq.matches;

  const palette = {
    isDark: false,
    edge: [110, 122, 128],
    sheen: [154, 166, 172],
    node: [86, 98, 104],
    hi: [11, 107, 79],
    edgeAlpha: 0.34,
    sheenAlpha: 0.50,
    nodeAlpha: 0.52,
    hiAlpha: 0.72
  };

  let metalStroke = null;

  function rebuildMetallicGradient() {
    if (!vw || !vh) return;
    const [er, eg, eb] = palette.edge;
    const [sr, sg, sb] = palette.sheen;
    const g = ctx.createLinearGradient(0, 0, vw, vh);
    g.addColorStop(0.0, `rgba(${er},${eg},${eb},${palette.edgeAlpha})`);
    g.addColorStop(0.28, `rgba(${sr},${sg},${sb},${palette.sheenAlpha})`);
    g.addColorStop(0.55, `rgba(${er},${eg},${eb},${(palette.edgeAlpha * 0.92).toFixed(3)})`);
    g.addColorStop(0.82, `rgba(${sr},${sg},${sb},${palette.sheenAlpha})`);
    g.addColorStop(1.0, `rgba(${er},${eg},${eb},${palette.edgeAlpha})`);
    metalStroke = g;
  }

  function syncThemeColors() {
    const cs = getComputedStyle(document.documentElement);
    const isDark = document.documentElement.dataset.theme === "dark";
    palette.isDark = isDark;
    palette.edge = parseRgb(cs.getPropertyValue("--mesh-edge"), isDark ? [92, 116, 106] : [110, 122, 128]);
    palette.sheen = parseRgb(cs.getPropertyValue("--mesh-edge-sheen"), isDark ? [142, 178, 163] : [154, 166, 172]);
    palette.node = parseRgb(cs.getPropertyValue("--mesh-node"), isDark ? [127, 163, 148] : [86, 98, 104]);
    palette.hi = parseRgb(cs.getPropertyValue("--mesh-hi") || cs.getPropertyValue("--primary"), isDark ? [34, 197, 139] : [11, 107, 79]);
    // Light mode: crisp brushed metallic gray over lime-white #F4F7F5
    // Dark mode: luminous brushed silver-sage metallic over #0B120F
    palette.edgeAlpha = isDark ? 0.24 : 0.34;
    palette.sheenAlpha = isDark ? 0.36 : 0.48;
    palette.nodeAlpha = isDark ? 0.42 : 0.52;
    palette.hiAlpha = isDark ? 0.78 : 0.72;
    rebuildMetallicGradient();
  }

  let vw = 0;
  let vh = 0;
  let dpr = 1;
  let cellW = 68;
  let cellH = 59; // cellW * sqrt(3)/2 for clean uniform equilateral triangles
  let periodCols = 24;
  let periodW = periodCols * cellW;
  let rows = 16;
  let gridCols = 24;
  let nodes = [];
  let edges = [];

  // Randomized organic breathing pockets (expand & shrink slowly in asynchronous loops)
  const pockets = [
    { u: 0.15, v: 0.25, r: 210, amp: 9.5, freq: 0.38, phase: 0.4, vx: 0.006, vy: 0.0045 },
    { u: 0.48, v: 0.72, r: 235, amp: 10.5, freq: 0.30, phase: 2.1, vx: -0.005, vy: 0.004 },
    { u: 0.82, v: 0.30, r: 195, amp: 9.0, freq: 0.44, phase: 4.0, vx: 0.0045, vy: -0.0055 },
    { u: 0.30, v: 0.54, r: 185, amp: 8.5, freq: 0.52, phase: 1.3, vx: -0.0065, vy: -0.0035 },
    { u: 0.68, v: 0.62, r: 220, amp: 10.0, freq: 0.34, phase: 5.1, vx: 0.004, vy: 0.005 },
    { u: 0.90, v: 0.82, r: 190, amp: 9.0, freq: 0.48, phase: 3.2, vx: -0.0045, vy: -0.0045 }
  ];

  // Pointer state (smoothly tracked across window, canvas stays pointer-events: none)
  const pointer = {
    x: -9999,
    y: -9999,
    tx: -9999,
    ty: -9999,
    active: false,
    strength: 0,
    radius: 225
  };

  function buildMesh() {
    vw = Math.max(320, window.innerWidth);
    vh = Math.max(320, window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    canvas.style.position = "fixed";
    canvas.style.inset = "0";
    canvas.style.zIndex = "0";
    canvas.style.pointerEvents = "none";
    canvas.style.display = "block";
    canvas.style.width = `${vw}px`;
    canvas.style.height = `${vh}px`;

    const compact = vw < 720;
    cellW = compact ? 58 : 68;
    cellH = Math.round(cellW * 0.8660254);
    pointer.radius = compact ? 165 : 225;

    periodCols = Math.max(16, Math.ceil(vw / cellW) + 5);
    periodW = periodCols * cellW;
    gridCols = periodCols;
    rows = Math.ceil(vh / cellH) + 3;

    // Disciplined +-20% jitter keeps every triangle uniformly well-shaped (zero tiny slivers)
    const maxJx = cellW * 0.40;
    const maxJy = cellH * 0.38;

    nodes = new Array(rows * gridCols);
    for (let r = 0; r < rows; r++) {
      const rowShift = (r & 1) ? cellW * 0.5 : 0;
      for (let c = 0; c < gridCols; c++) {
        const jx = (hash(c, r, 1) - 0.5) * maxJx;
        const jy = (hash(c, r, 2) - 0.5) * maxJy;
        nodes[r * gridCols + c] = {
          baseX: c * cellW + rowShift + jx,
          baseY: (r - 1) * cellH + jy,
          phaseA: hash(c, r, 3) * Math.PI * 2,
          phaseB: hash(c, r, 4) * Math.PI * 2,
          freqA: 0.28 + hash(c, r, 5) * 0.42,
          freqB: 0.18 + hash(c, r, 6) * 0.32,
          ampA: 2.2 + hash(c, r, 7) * 3.0,
          ang: hash(c, r, 8) * Math.PI * 2,
          hx: 0,
          hy: 0,
          glow: 0,
          x: 0,
          y: 0
        };
      }
    }

    // Exact non-crossing equilateral hex-lattice triangulation (wraps cleanly modulo gridCols)
    edges = [];
    for (let r = 0; r < rows - 1; r++) {
      const odd = (r & 1) === 1;
      for (let c = 0; c < gridCols; c++) {
        const cNext = (c + 1) % gridCols;
        const a = r * gridCols + c;
        const b = r * gridCols + cNext;
        const dLeft = (r + 1) * gridCols + c;
        const dRight = (r + 1) * gridCols + cNext;

        edges.push([a, b]);
        edges.push([a, dLeft]);
        if (odd) {
          edges.push([a, dRight]);
        } else {
          edges.push([b, dLeft]);
        }
      }
    }
    const lastRow = (rows - 1) * gridCols;
    for (let c = 0; c < gridCols; c++) {
      edges.push([lastRow + c, lastRow + ((c + 1) % gridCols)]);
    }

    rebuildMetallicGradient();
  }

  let elapsed = 0;
  let driftX = 0;
  let lastTs = 0;
  let rafId = 0;
  let disposed = false;

  const DRIFT_PX_PER_SEC = 8.5;

  function stepAndRender(dt) {
    if (!reducedMotion) {
      elapsed += dt;
      driftX = (driftX + DRIFT_PX_PER_SEC * dt) % periodW;
    }

    const targetStrength = pointer.active ? 1 : 0;
    const smooth = reducedMotion ? 1 : 1 - Math.exp(-dt * 11);
    pointer.strength += (targetStrength - pointer.strength) * smooth;
    if (pointer.active) {
      if (pointer.x < -1000) {
        pointer.x = pointer.tx;
        pointer.y = pointer.ty;
      } else {
        const ps = 1 - Math.exp(-dt * 18);
        pointer.x += (pointer.tx - pointer.x) * ps;
        pointer.y += (pointer.ty - pointer.y) * ps;
      }
    }

    const activePockets = pockets.map((p) => {
      const cx = (((p.u + Math.sin(elapsed * p.vx * 6 + p.phase) * 0.14) % 1) + 1) % 1 * vw;
      const cy = (((p.v + Math.cos(elapsed * p.vy * 6 + p.phase) * 0.14) % 1) + 1) % 1 * vh;
      const pulse = reducedMotion ? 0 : Math.sin(elapsed * p.freq + p.phase) * p.amp;
      return { cx, cy, r: p.r, pulse };
    });

    const hoverR = pointer.radius;
    const hoverR2 = hoverR * hoverR;
    const hoverEase = reducedMotion ? 1 : 1 - Math.exp(-dt * 10);
    const maxExpand = 23;

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      let rx = (n.baseX + driftX) % periodW;
      if (rx > periodW - cellW) rx -= periodW;
      let ry = n.baseY;

      let bx = 0;
      let by = 0;
      if (!reducedMotion) {
        const w1 = Math.sin(elapsed * n.freqA + n.phaseA);
        const w2 = Math.cos(elapsed * n.freqB + n.phaseB);
        bx = Math.cos(n.ang) * w1 * n.ampA + Math.sin(n.ang) * w2 * (n.ampA * 0.45);
        by = Math.sin(n.ang) * w1 * n.ampA - Math.cos(n.ang) * w2 * (n.ampA * 0.45);

        for (let k = 0; k < activePockets.length; k++) {
          const pk = activePockets[k];
          const pdx = rx - pk.cx;
          const pdy = ry - pk.cy;
          const dist2 = pdx * pdx + pdy * pdy;
          if (dist2 < pk.r * pk.r && dist2 > 0.01) {
            const dist = Math.sqrt(dist2);
            const u = 1 - dist / pk.r;
            const ring = Math.sin(u * Math.PI);
            const push = pk.pulse * ring;
            bx += (pdx / dist) * push;
            by += (pdy / dist) * push;
          }
        }
        const maxB = cellW * 0.22;
        const bLen = Math.hypot(bx, by);
        if (bLen > maxB) {
          bx = (bx / bLen) * maxB;
          by = (by / bLen) * maxB;
        }
      }

      // Pointer hover radial expansion (tested against undisplaced rest coords rx, ry)
      let thx = 0;
      let thy = 0;
      let tGlow = 0;
      if (pointer.strength > 0.005) {
        const dx = rx - pointer.x;
        const dy = ry - pointer.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < hoverR2 && d2 > 0.01) {
          const d = Math.sqrt(d2);
          const u = 1 - d / hoverR;
          const falloff = u * u * (3 - 2 * u);
          const mag = falloff * maxExpand * pointer.strength;
          thx = (dx / d) * mag;
          thy = (dy / d) * mag;
          tGlow = falloff * pointer.strength;
        }
      }

      n.hx += (thx - n.hx) * hoverEase;
      n.hy += (thy - n.hy) * hoverEase;
      n.glow += (tGlow - n.glow) * hoverEase;

      n.x = rx + bx + n.hx;
      n.y = ry + by + n.hy;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);

    const [er, eg, eb] = palette.edge;
    const [nr, ng, nb] = palette.node;
    const [hr, hg, hb] = palette.hi;

    // Pass 1: brushed metallic triangulated wireframe edges
    ctx.beginPath();
    const hotEdges = [];
    for (let i = 0; i < edges.length; i++) {
      const a = nodes[edges[i][0]];
      const b = nodes[edges[i][1]];
      if (Math.abs(a.x - b.x) > cellW * 2.1) continue;
      if (
        (a.x < -50 && b.x < -50) ||
        (a.x > vw + 50 && b.x > vw + 50) ||
        (a.y < -50 && b.y < -50) ||
        (a.y > vh + 50 && b.y > vh + 50)
      ) {
        continue;
      }
      const g = Math.max(a.glow, b.glow);
      if (g > 0.04) {
        hotEdges.push(a, b, g);
      } else {
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
    }
    ctx.strokeStyle = metalStroke || `rgba(${er},${eg},${eb},${palette.edgeAlpha})`;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Pass 2: pointer-expanded hover radius edges
    for (let i = 0; i < hotEdges.length; i += 3) {
      const a = hotEdges[i];
      const b = hotEdges[i + 1];
      const g = hotEdges[i + 2];
      const r = Math.round(er + (hr - er) * g);
      const gr = Math.round(eg + (hg - eg) * g);
      const bl = Math.round(eb + (hb - eb) * g);
      const al = palette.edgeAlpha + (palette.hiAlpha - palette.edgeAlpha) * g;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = `rgba(${r},${gr},${bl},${al.toFixed(3)})`;
      ctx.lineWidth = 0.9 + g * 0.6;
      ctx.stroke();
    }

    // Pass 3: crisp metallic vertex pins
    ctx.beginPath();
    const hotNodes = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.x < -20 || n.x > vw + 20 || n.y < -20 || n.y > vh + 20) continue;
      if (n.glow > 0.04) {
        hotNodes.push(n);
      } else {
        ctx.moveTo(n.x + 1.5, n.y);
        ctx.arc(n.x, n.y, 1.5, 0, Math.PI * 2);
      }
    }
    ctx.fillStyle = `rgba(${nr},${ng},${nb},${palette.nodeAlpha})`;
    ctx.fill();

    for (let i = 0; i < hotNodes.length; i++) {
      const n = hotNodes[i];
      const g = n.glow;
      const r = Math.round(nr + (hr - nr) * g);
      const gr = Math.round(ng + (hg - ng) * g);
      const bl = Math.round(nb + (hb - nb) * g);
      const al = palette.nodeAlpha + (0.90 - palette.nodeAlpha) * g;
      ctx.beginPath();
      ctx.arc(n.x, n.y, 1.5 + g * 1.15, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${r},${gr},${bl},${al.toFixed(3)})`;
      ctx.fill();
    }
  }

  function frame(ts) {
    if (disposed) return;
    if (document.hidden) {
      rafId = 0;
      return;
    }
    const dt = lastTs ? Math.min((ts - lastTs) / 1000, 0.05) : 0.016;
    lastTs = ts;
    stepAndRender(dt);
    if (!reducedMotion || pointer.strength > 0.005 || pointer.active) {
      rafId = requestAnimationFrame(frame);
    } else {
      rafId = 0;
    }
  }

  function wake() {
    if (disposed || document.hidden || rafId) return;
    lastTs = 0;
    rafId = requestAnimationFrame(frame);
  }

  function onPointerMove(e) {
    pointer.tx = e.clientX;
    pointer.ty = e.clientY;
    pointer.active = true;
    wake();
  }

  function onPointerLeave() {
    pointer.active = false;
    wake();
  }

  let resizeTimer = 0;
  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      buildMesh();
      stepAndRender(0);
      wake();
    }, 90);
  }

  function onVisibility() {
    if (!document.hidden) wake();
  }

  function onMotionChange(e) {
    reducedMotion = e.matches;
    if (reducedMotion) {
      stepAndRender(0);
    } else {
      wake();
    }
  }

  const themeObserver = new MutationObserver(() => {
    syncThemeColors();
    if (!rafId) stepAndRender(0);
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"]
  });

  window.addEventListener("pointermove", onPointerMove, { passive: true });
  document.addEventListener("pointerleave", onPointerLeave, { passive: true });
  window.addEventListener("blur", onPointerLeave);
  window.addEventListener("resize", onResize, { passive: true });
  document.addEventListener("visibilitychange", onVisibility);
  reducedMotionMq.addEventListener("change", onMotionChange);

  syncThemeColors();
  buildMesh();
  stepAndRender(0);
  if (!reducedMotion) wake();

  return () => {
    disposed = true;
    if (rafId) cancelAnimationFrame(rafId);
    clearTimeout(resizeTimer);
    themeObserver.disconnect();
    window.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("pointerleave", onPointerLeave);
    window.removeEventListener("blur", onPointerLeave);
    window.removeEventListener("resize", onResize);
    document.removeEventListener("visibilitychange", onVisibility);
    reducedMotionMq.removeEventListener("change", onMotionChange);
  };
}
