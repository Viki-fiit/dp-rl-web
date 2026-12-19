/* ═══════════════════════════════════════════════════════
   RL GridAgent — script.js
   Bc. Viktória Bordácsová · STU FIIT · 2026
   Backend: žiadny — statický režim (static-api.js + data/)
═══════════════════════════════════════════════════════ */

const API = "static://api";   // zachytáva static-api.js (žiadny server)
const GRID = 8;
const CELL = 44; // px per cell on canvas

// ─── Environment: 0=Simple, 1=Obstacles+Traps ─────────
// Matches GridAgent.cs environmentMode
let currentEnv = 0;

// Walls from GridAgent.cs walls[] — between two adjacent cells
// Each entry: [[x1,y1],[x2,y2]]
const WALLS = [
  // Ľavá vertikálna stena
  [[1,7],[2,7]], [[1,6],[2,6]], [[1,5],[2,5]], [[1,4],[2,4]], [[1,3],[2,3]],
  // Horná horizontálna stena
  [[2,5],[2,6]], [[3,5],[3,6]], [[4,5],[4,6]],
  // Steny v pravej/strednej časti
  [[4,3],[5,3]], [[5,3],[6,3]],
  // Spodná pravá vertikálna stena
  [[4,2],[5,2]], [[4,1],[5,1]],
  // Dodatočná stena
  [[5,2],[5,3]],
];

// Traps from GridAgent.cs traps[]
const TRAPS = [[1,5],[4,4],[6,2],[3,1]];

function isWallBetween(x1, y1, x2, y2) {
  if (currentEnv === 0) return false;
  return WALLS.some(([[ax,ay],[bx,by]]) =>
    (ax===x1 && ay===y1 && bx===x2 && by===y2) ||
    (ax===x2 && ay===y2 && bx===x1 && by===y1)
  );
}

function isTrap(x, y) {
  if (currentEnv === 0) return false;
  return TRAPS.some(([tx,ty]) => tx===x && ty===y);
}

// ─── Shared state ──────────────────────────────────────
let currentMode = "justright";
let checkpoints  = [];
let rewardChart  = null;
let rewardData   = [];

// Map currentEnv int → backend env string
function envStr() { return currentEnv === 1 ? "obstacles" : "simple"; }

// Update the model badge in the header
function updateModelBadge() {
  const el = document.getElementById("model-badge");
  if (!el) return;
  const envLabel  = currentEnv === 1 ? "🧱 S prekážkami" : "🟢 Jednoduché";
  const modeLabel = currentMode === "too_dense" ? "Príliš hustá" : currentMode === "dense" ? "Hustá" : currentMode === "justright" ? "Vyvážená" : "Riedka";
  el.textContent = T(`${envLabel} · ${modeLabel}`);
}

// Policy canvas: agent & goal positions (shared across tabs)
let agentX = 2, agentY = 2;
let goalX  = 5, goalY  = 5;

// ─── Page tab switching ────────────────────────────────
// Tabyy: training (default), simulate, compare-algo
// policy + value sú skryté (zachované pre JS kompatibilitu)
document.querySelectorAll(".page-tab").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".page-tab").forEach(b => b.classList.remove("active"));
    // Skryť len viditeľné panely (policy a value sú display:none)
    ["page-training","page-simulate","page-compare-algo","page-network","page-blind","page-marl"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.classList.remove("active");
    });
    btn.classList.add("active");
    const id = "page-" + btn.dataset.page;
    document.getElementById(id).classList.add("active");

    // lazy redraw on tab open
    if (btn.dataset.page === "training")      drawTrainCanvas(trainCtx, trainPolicyData, trainHovX, trainHovY);
    if (btn.dataset.page === "simulate")      drawSimCanvas();
    if (btn.dataset.page === "compare-algo")  initAlgoCanvas();
    if (btn.dataset.page === "network")       setTimeout(() => { if (typeof resizeNetCanvas === "function") { resizeNetCanvas(); drawNetPolicyGrid(); } }, 50);
    if (btn.dataset.page === "blind")         blindInit();

    // Hore sa už neprepína prostredie: všetky záložky okrem porovnania algoritmov
    // používajú jednoduché prostredie, porovnanie algoritmov potrebuje prekážky a pasce.
    const wantEnv = btn.dataset.page === "compare-algo" ? 1 : 0;
    if (wantEnv !== currentEnv) applyEnv(wantEnv);
    document.dispatchEvent(new CustomEvent("pagechange", { detail: btn.dataset.page }));
  });
});

// ─── Mode selectors ────────────────────────────────────
function applyGlobalMode(mode) {
  currentMode = mode;
  currentTrainMode = mode;
  // Sync selectors across tabs
  ["sim-mode-select","train-mode-select"].forEach(id => {
    const el = document.getElementById(id);
    if (el && el.value !== mode) el.value = mode;
  });

  updateModelBadge();

  // Reload everything
  fetchAndDrawPolicy(policyCtx, policyCanvas, goalX, goalY, null, true);
  loadCheckpoints();
  loadRewards();
}

// train-mode-select je teraz hlavný selektor
document.getElementById("train-mode-select")?.addEventListener("change", e => {
  applyGlobalMode(e.target.value);
});

// ─── Set-positions button (shared handler) ─────────────────────────────
function applySetPositions(pfx = "") {
  // pfx = "" (policy tab), "train-" (training tab), "sim-" (simulation tab)
  agentX = clamp(Number(document.getElementById(pfx + "agent-x").value), 0, 7);
  agentY = clamp(Number(document.getElementById(pfx + "agent-y").value), 0, 7);
  goalX  = clamp(Number(document.getElementById(pfx + "goal-x").value),  0, 7);
  goalY  = clamp(Number(document.getElementById(pfx + "goal-y").value),  0, 7);
  // Sync all input sets
  ["agent-x","agent-y","goal-x","goal-y"].forEach(id => {
    const val = document.getElementById(pfx + id)?.value;
    ["", "train-", "sim-"].forEach(p => {
      if (p === pfx) return;
      const el = document.getElementById(p + id);
      if (el) el.value = val;
    });
  });
  // Sync algo tab so it uses the same goal as policy canvas
  algoStart = { x: agentX, y: agentY };
  algoGoal  = { x: goalX,  y: goalY  };
  document.getElementById("algo-start-label").textContent = `(${agentX}, ${agentY})`;
  document.getElementById("algo-goal-label").textContent  = `(${goalX}, ${goalY})`;
  // Clear old algo results (they used a different goal)
  algoPaths   = { bfs: null, dfs: null, astar: null, rl: null };
  algoVisited = { bfs: [], dfs: [], astar: [] };
  fetchAndDrawPolicy(policyCtx, policyCanvas, goalX, goalY, null, true);
  // Also refresh training canvas with new goal
  fetchAndDrawPolicy(trainCtx, trainCanvas, goalX, goalY,
    checkpoints[document.getElementById("training-step")?.value || 0], false);
  simReset(agentX, agentY);
}
document.getElementById("set-positions")?.addEventListener("click", () => applySetPositions(""));
document.getElementById("set-positions-train")?.addEventListener("click", () => applySetPositions("train-"));
document.getElementById("set-positions-sim")?.addEventListener("click", () => applySetPositions("sim-"));

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

// ═══════════════════════════════════════════════════════
// CANVAS DRAWING UTILITIES
// ═══════════════════════════════════════════════════════

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function canvasY(y) { return (GRID - 1 - y) * CELL; }

function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  canvas.width  = GRID * CELL * dpr;
  canvas.height = GRID * CELL * dpr;
  canvas.style.width  = (GRID * CELL) + "px";
  canvas.style.height = (GRID * CELL) + "px";
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  return ctx;
}

function drawGrid(ctx) {
  ctx.clearRect(0, 0, GRID * CELL, GRID * CELL);
  for (let x = 0; x < GRID; x++) {
    for (let y = 0; y < GRID; y++) {
      const cy = canvasY(y);
      ctx.fillStyle = cssVar("--surface");
      ctx.fillRect(x * CELL + 1, cy + 1, CELL - 2, CELL - 2);
      ctx.strokeStyle = cssVar("--border");
      ctx.lineWidth = 0.5;
      ctx.strokeRect(x * CELL + 0.5, cy + 0.5, CELL - 1, CELL - 1);
    }
  }
}

// Draw walls and traps overlay on top of the grid
function drawEnvOverlay(ctx) {
  if (currentEnv === 0) return;

  // Traps — red tinted cell
  ctx.save();
  TRAPS.forEach(([tx, ty]) => {
    ctx.fillStyle = "rgba(200,40,40,0.18)";
    ctx.fillRect(tx * CELL + 1, canvasY(ty) + 1, CELL - 2, CELL - 2);
    // skull icon text
    ctx.fillStyle = "rgba(200,40,40,0.85)";
    ctx.font = "bold 13px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("☠", tx * CELL + CELL / 2, canvasY(ty) + CELL / 2);
  });
  ctx.restore();

  // Walls — thick colored segment on the shared edge
  // Unity coords: (0,0) = bottom-left, Y up. Canvas: canvasY flips Y.
  // Same X, different Y → horizontal wall (vodorovná čiara medzi riadkami)
  // Same Y, different X → vertical wall (zvislá čiara medzi stĺpcami)
  ctx.save();
  ctx.strokeStyle = "#c07000";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  WALLS.forEach(([[ax, ay], [bx, by]]) => {
    let sx, sy, ex, ey;
    if (ax === bx) {
      // Same column (X equal), Y differs → horizontal wall between rows
      // Edge is between the two rows: top of lower cell = canvasY(min(ay,by)+1) = canvasY(ay) or canvasY(by), whichever is larger canvas Y (= smaller game Y)
      const lowerGameY = Math.min(ay, by); // lower in game coords = higher canvas Y value
      const wallCanvasY = canvasY(lowerGameY) + CELL; // bottom edge of upper cell = top edge of lower cell... wait:
      // canvasY(y) = (GRID-1-y)*CELL = top of cell y on canvas
      // wall between lowerGameY and lowerGameY+1:
      //   bottom of cell (lowerGameY+1) on canvas = canvasY(lowerGameY+1) + CELL
      //   = canvasY(lowerGameY)  (since canvasY decreases by CELL each row)
      // So the shared edge canvas Y = canvasY(lowerGameY+1) + CELL = canvasY(lowerGameY)
      const edgeY = canvasY(lowerGameY + 1) + CELL; // = canvasY(lowerGameY)
      sx = ax * CELL + 3;
      sy = edgeY;
      ex = ax * CELL + CELL - 3;
      ey = edgeY;
    } else {
      // Same row (Y equal), X differs → vertical wall between columns
      const leftX = Math.min(ax, bx);
      const edgeX = (leftX + 1) * CELL; // right edge of left cell = left edge of right cell
      const topCanvasY = canvasY(ay); // both have same game Y
      sx = edgeX;
      sy = topCanvasY + 3;
      ex = edgeX;
      ey = topCanvasY + CELL - 3;
    }

    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  });
  ctx.restore();
}

function drawArrow(ctx, x, y, dx, dy, alpha = 1, onHeat = false) {
  const cx = x * CELL + CELL / 2;
  const cy = canvasY(y) + CELL / 2;
  const len = 13;
  const tx = cx + dx * len;
  const ty = cy - dy * len; // canvas y flipped

  const color = onHeat ? "#ffffff" : cssVar("--ink");

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = "round";

  // shadow/outline pre lepší kontrast na heatmape
  if (onHeat) {
    ctx.strokeStyle = "rgba(0,0,0,0.55)";
    ctx.fillStyle   = "rgba(0,0,0,0.55)";
    ctx.lineWidth   = 3.8;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(tx, ty); ctx.stroke();
    const a0 = Math.atan2(ty - cy, tx - cx);
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - 7 * Math.cos(a0 - 0.42), ty - 7 * Math.sin(a0 - 0.42));
    ctx.lineTo(tx - 7 * Math.cos(a0 + 0.42), ty - 7 * Math.sin(a0 + 0.42));
    ctx.closePath(); ctx.fill();
  }

  ctx.strokeStyle = color;
  ctx.fillStyle   = color;
  ctx.lineWidth   = 1.8;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(tx, ty);
  ctx.stroke();
  const angle = Math.atan2(ty - cy, tx - cx);
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx - 6 * Math.cos(angle - 0.42), ty - 6 * Math.sin(angle - 0.42));
  ctx.lineTo(tx - 6 * Math.cos(angle + 0.42), ty - 6 * Math.sin(angle + 0.42));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawCellLabel(ctx, x, y, text, color, size = 11) {
  const cx = x * CELL + CELL / 2;
  const cy = canvasY(y) + CELL / 2;
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = `bold ${size}px ${cssVar("--mono") || "monospace"}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, cx, cy);
  ctx.restore();
}

function highlightCell(ctx, x, y, color) {
  ctx.save();
  ctx.strokeStyle = color || cssVar("--accent");
  ctx.lineWidth = 2.5;
  ctx.strokeRect(x * CELL + 1.5, canvasY(y) + 1.5, CELL - 3, CELL - 3);
  ctx.restore();
}

const ACTIONS = [
  { name: "↑", label: "Hore",   dx:  0, dy:  1 },
  { name: "↓", label: "Dole",   dx:  0, dy: -1 },
  { name: "←", label: "Vľavo", dx: -1, dy:  0 },
  { name: "→", label: "Vpravo", dx:  1, dy:  0 },
];

// ═══════════════════════════════════════════════════════
// PAGE 1 — POLICY CANVAS
// ═══════════════════════════════════════════════════════

const policyCanvas = document.getElementById("policyCanvas");
const policyCtx = setupCanvas(policyCanvas);

// policy[x][y] = action index (0-3), or null
let policyData = {}; // "x,y" → action index
let policyLogits = {}; // "x,y" → [4 logits] (from /policy_logits endpoint)
let polHovX = -1, polHovY = -1;
let polSelX = -1, polSelY = -1;

// ── Unified view mode: šípky + heatmapa ───────────────
// "arrows" | "heatmap" | "both"
let polViewMode = "arrows";

// V(s) data pre policy canvas (zdieľané s value tab)
// valueData a valMin/valMax sú definované ďalej pri page-value,
// tu len referencia — funkcie sa volajú až po ich definícii
function getValueFill(x, y) {
  if (typeof valueData === "undefined") return null;
  const v = valueData[`${x},${y}`];
  if (v === undefined) return null;
  const t = (valMax > valMin) ? (v - valMin) / (valMax - valMin) : 0.5;
  return lerpBlue(t);
}

// Funkcia na načítanie V(s) pre konkrétny step (pre live update počas slideru)
let _valueFetchController = null;
function fetchValueForStep(step) {
  if (typeof valueData === "undefined") return;
  if (_valueFetchController) _valueFetchController.abort();
  _valueFetchController = new AbortController();
  fetch(`${API}/value/${envStr()}/${currentTrainMode || currentMode}/${goalX}/${goalY}${step !== null && step !== undefined ? '/' + step : ''}`,
    { signal: _valueFetchController.signal })
    .then(r => r.json())
    .then(data => {
      valueData = data;
      const vals = Object.values(data);
      valMin = Math.min(...vals);
      valMax = Math.max(...vals);
      const vmaxEl = document.getElementById("val-max");
      const vminEl = document.getElementById("val-min");
      if (vmaxEl) vmaxEl.textContent = valMax.toFixed(3);
      if (vminEl) vminEl.textContent = valMin.toFixed(3);
      drawPolicyCanvas();
      drawTrainCanvas(trainCtx, trainPolicyData, trainHovX, trainHovY);
      if (typeof drawValueCanvas === "function") drawValueCanvas();
    })
    .catch(() => {});
}

function drawPolicyCanvas() {
  drawGrid(policyCtx);

  const showHeat   = polViewMode === "heatmap" || polViewMode === "both";
  const showArrows = polViewMode === "arrows"  || polViewMode === "both";

  for (let x = 0; x < GRID; x++) {
    for (let y = 0; y < GRID; y++) {
      const cy      = canvasY(y);
      const isGoal  = x === goalX && y === goalY;
      const isAgent = x === agentX && y === agentY;
      const isDim   = (polSelX >= 0 && (x !== polSelX || y !== polSelY));

      // ── V(s) heatmapa layer (pod šípky) ──
      if (showHeat && !isGoal) {
        const fill = getValueFill(x, y);
        if (fill) {
          policyCtx.globalAlpha = isDim ? 0.25 : (showArrows ? 0.55 : 0.9);
          policyCtx.fillStyle = fill;
          policyCtx.fillRect(x * CELL + 1, cy + 1, CELL - 2, CELL - 2);
          policyCtx.globalAlpha = 1;
          // V(s) číslo v bunke (len keď nie sú šípky, aby to neprekážalo)
          if (!showArrows) {
            const v = typeof valueData !== "undefined" ? valueData[`${x},${y}`] : undefined;
            if (v !== undefined) {
              const t = (valMax > valMin) ? (v - valMin) / (valMax - valMin) : 0.5;
              policyCtx.globalAlpha = isDim ? 0.3 : 1;
              policyCtx.fillStyle = t > 0.55 ? "rgba(255,255,255,0.92)" : "rgba(0,0,0,0.7)";
              policyCtx.font = "9px monospace";
              policyCtx.textAlign = "center";
              policyCtx.textBaseline = "middle";
              policyCtx.fillText(v.toFixed(2), x * CELL + CELL / 2, cy + CELL / 2);
              policyCtx.globalAlpha = 1;
            }
          }
        }
      }

      // tint goal cell
      if (isGoal) {
        policyCtx.fillStyle = cssVar("--goal") + "33";
        policyCtx.fillRect(x * CELL + 1, cy + 1, CELL - 2, CELL - 2);
        drawCellLabel(policyCtx, x, y, "G", cssVar("--goal"));
        continue;
      }

      if (!showArrows) continue;

      const action = policyData[`${x},${y}`];
      if (action === undefined) continue;
      const a = ACTIONS[action];
      const alpha = isDim ? 0.2 : 1;

      if (isAgent) {
        // agent cell: blue tint + arrow
        if (!showHeat) {
          policyCtx.fillStyle = cssVar("--agent") + "22";
          policyCtx.fillRect(x * CELL + 1, cy + 1, CELL - 2, CELL - 2);
        }
        drawArrow(policyCtx, x, y, a.dx, a.dy, alpha, showHeat);
        // agent dot
        policyCtx.save();
        policyCtx.globalAlpha = alpha;
        policyCtx.fillStyle = cssVar("--agent");
        policyCtx.beginPath();
        policyCtx.arc(x * CELL + CELL / 2, cy + CELL / 2, 6, 0, Math.PI * 2);
        policyCtx.fill();
        policyCtx.restore();
      } else {
        drawArrow(policyCtx, x, y, a.dx, a.dy, alpha, showHeat);
      }
    }
  }

  drawEnvOverlay(policyCtx);

  // highlight hovered
  if (polHovX >= 0) highlightCell(policyCtx, polHovX, polHovY, cssVar("--accent") + "88");
  if (polSelX >= 0) highlightCell(policyCtx, polSelX, polSelY, cssVar("--accent"));
}

function fetchAndDrawPolicy(ctx, canvas, gx, gy, step, isMain, onDone) {
  // For training tab use currentTrainMode; for main policy tab use currentMode
  const mode = isMain ? currentMode : (currentTrainMode || currentMode);
  // Always use mode-specific endpoint — get_policy without step uses _default_model (justright always)
  // For isMain without explicit step: fetch latest checkpoint step first
  if (isMain && (step === null || step === undefined)) {
    // Use latest checkpoint for currentMode via checkpoints endpoint
    fetch(`${API}/checkpoints/${envStr()}/${mode}`)
      .then(r => r.json())
      .then(cps => {
        const latest = cps.length > 0 ? Math.max(...cps) : null;
        if (latest === null) return Promise.reject("no checkpoints");
        return fetch(`${API}/policy/${envStr()}/${mode}/${gx}/${gy}/${latest}`).then(r => r.json());
      })
      .then(data => {
        policyData = data;
        // V(s) computed locally from this policy
        computeValueFromPolicy(data);
        drawPolicyCanvas();
        drawSimCanvas();
        if (onDone) onDone(data);
      })
      .catch(() => {});
    return;
  }

  const url = (step !== null && step !== undefined)
    ? `${API}/policy/${envStr()}/${mode}/${gx}/${gy}/${step}`
    : null;
  if (!url) return;

  fetch(url)
    .then(r => r.json())
    .then(data => {
      if (isMain) {
        policyData = data;
        computeValueFromPolicy(data);
        drawPolicyCanvas();
        drawSimCanvas();
        if (onDone) onDone(data);
      } else {
        // training tab — compute V(s) from THIS checkpoint's policy (live update!)
        trainPolicyData = data;
        computeValueFromPolicy(data);
        drawTrainCanvas(trainCtx, trainPolicyData, trainHovX, trainHovY);
        drawPolicyCanvas(); // refresh policy tab overlay too if open
        if (onDone) onDone(data);
      }
    })
    .catch(() => {});
}

// Canvas interaction
policyCanvas.addEventListener("mousemove", e => {
  const [gx, gy] = canvasCoords(e, policyCanvas);
  if (gx < 0) return;
  polHovX = gx; polHovY = gy;
  document.getElementById("polHoverInfo").textContent = `(${gx}, ${gy}) · akcia: ${ACTIONS[policyData[`${gx},${gy}`]]?.name || "—"}`;
  drawPolicyCanvas();
});
policyCanvas.addEventListener("mouseleave", () => {
  polHovX = -1; polHovY = -1;
  drawPolicyCanvas();
  document.getElementById("polHoverInfo").textContent = "— prejdi myšou nad bunku —";
});
policyCanvas.addEventListener("click", e => {
  const [gx, gy] = canvasCoords(e, policyCanvas);
  if (gx < 0) return;
  if (polSelX === gx && polSelY === gy) { polSelX = -1; polSelY = -1; clearPolicyInspector(); }
  else { polSelX = gx; polSelY = gy; updatePolicyInspector(gx, gy); }
  drawPolicyCanvas();
});

function updatePolicyInspector(x, y) {
  // Aktualizuj počet vstupov podľa env
const inputLabel = document.getElementById("dp-input-label");
if (inputLabel) inputLabel.innerHTML = `${currentEnv === 1 ? 12 : 4}<br><span>vstupy</span>`;
  document.getElementById("pol-pos").textContent  = `(${x}, ${y})`;
  const isGoal  = x === goalX  && y === goalY;
  const isAgent = x === agentX && y === agentY;
  const isTrapCell = isTrap(x, y);
  document.getElementById("pol-type").textContent =
    isGoal    ? "Cieľ 🎯"  :
    isAgent   ? "Agent 🤖" :
    isTrapCell? "Pasca ☠"  : "Voľná";

  // fetch logits for this cell
  fetch(`${API}/policy_logits/${envStr()}/${currentMode}/${x}/${y}/${goalX}/${goalY}`)
    .then(r => r.json())
    .then(data => renderActionBars(data.logits, data.action, data.obs))
    .catch(() => {
      // fallback: show best action only from policyData
      const act = policyData[`${x},${y}`];
      if (act !== undefined) {
        const fakeLogits = [0, 0, 0, 0];
        fakeLogits[act] = 3;
        renderActionBars(fakeLogits, act);
      }
    });

  // info box
  const act = policyData[`${x},${y}`];
  const actName = act !== undefined ? ACTIONS[act].label : "?";
  document.getElementById("pol-info-box").className = "info-box";
  document.getElementById("pol-info-box").innerHTML =
    `Najpravdepodobnejšia akcia: <strong>${actName}</strong>.<br>Politika π(a|s) je výstup siete 4→128→128→4 (SiLU aktivácia, PPO tréning).`;
}

function clearPolicyInspector() {
  document.getElementById("pol-pos").textContent  = "—";
  document.getElementById("pol-type").textContent = "—";
  document.getElementById("pol-action-bars").innerHTML = '<div class="empty-hint">Kliknite na bunku v mriežke</div>';
  document.getElementById("pol-info-box").innerHTML = "Šípka v každej bunke zobrazuje <strong>najpravdepodobnejšiu akciu</strong> podľa naučenej politiky.";
}

function renderActionBars(logits, bestAction, obs) {
  // softmax
  const max  = Math.max(...logits);
  const exps = logits.map(l => Math.exp(l - max));
  const sum  = exps.reduce((a, b) => a + b, 0);
  const probs = exps.map(e => e / sum);
  const entropy = -probs.reduce((h, p) => h + (p > 1e-9 ? p * Math.log(p) : 0), 0);

  // ① Vstupný vektor (obs)
  const obsEl = document.getElementById("pol-obs-grid");
  if (obsEl) {
    const isObstacles = currentEnv === 1;
    const obsNames = isObstacles
      ? ["agentX/n","agentY/n","goalX/n","goalY/n","wall ↑","wall ↓","wall ←","wall →","trap ↑","trap ↓","trap ←","trap →"]
      : ["agentX/n","agentY/n","goalX/n","goalY/n"];
    const vals = obs && obs.length ? obs : Array(obsNames.length).fill(0);
    obsEl.innerHTML = obsNames.map((name, i) => {
      const val = (+vals[i]).toFixed(3);
      const active = parseFloat(val) > 0.01;
      const pct = Math.min(100, Math.abs(parseFloat(val)) * 100);
      return `<div class="dp-obs-row${active ? " dp-obs-active" : ""}">
        <span class="dp-obs-name">${name}</span>
        <span class="dp-obs-val">${val}</span>
        <div class="dp-obs-bar"><div class="dp-obs-fill" style="width:${pct}%"></div></div>
      </div>`;
    }).join("");
  }

  // ③ Logits → Softmax → Akcia
  const container = document.getElementById("pol-action-bars");
  container.innerHTML = ACTIONS.map((a, i) => {
    const pct  = (probs[i] * 100).toFixed(1);
    const best = i === bestAction;
    return `<div class="action-row${best ? " best-action" : ""}">
      <span class="action-name">${a.name}</span>
      <span class="action-logit">${logits[i].toFixed(2)}</span>
      <div class="bar-track"><div class="bar-fill${best ? " best" : ""}" style="width:${pct}%"></div></div>
      <span class="bar-pct">${pct}%${best ? " ★" : ""}</span>
    </div>`;
  }).join("") +
  `<div class="dp-entropy-row">H(π) = ${entropy.toFixed(3)} nat · ${entropy < 0.3 ? "istá voľba" : entropy < 0.9 ? "mierna neistota" : "vysoká neistota"}</div>`;
}
// ═══════════════════════════════════════════════════════
// PAGE 2 — TRAINING / CHECKPOINT
// ═══════════════════════════════════════════════════════

// ── Sub-tab switching ──────────────────────────────────
document.querySelectorAll(".sub-tab").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".sub-tab").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".sub-panel").forEach(p => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById("sub-" + btn.dataset.sub).classList.add("active");
    if (btn.dataset.sub === "compare") initCompare();
  });
});

// ── Single-mode canvas ─────────────────────────────────
const trainCanvas = document.getElementById("trainCanvas");
const trainCtx = setupCanvas(trainCanvas);
let trainPolicyData = {};
let trainHovX = -1, trainHovY = -1;

// Separate mode selector for training tab
let currentTrainMode = "justright";
const trainModeSelect = document.getElementById("train-mode-select");
if (trainModeSelect) {
  trainModeSelect.addEventListener("change", e => {
    currentTrainMode = e.target.value;
    loadCheckpoints();
    loadRewards();
  });
}

function drawTrainCanvas(ctx = trainCtx, data = trainPolicyData, hovX = trainHovX, hovY = trainHovY) {
  drawGrid(ctx);
  const showHeat   = polViewMode === "heatmap" || polViewMode === "both";
  const showArrows = polViewMode === "arrows"  || polViewMode === "both";

  for (let x = 0; x < GRID; x++) {
    for (let y = 0; y < GRID; y++) {
      const cy     = canvasY(y);
      const isGoal = x === goalX && y === goalY;
      const isDim  = hovX >= 0 && (x !== hovX || y !== hovY);

      // V(s) heatmapa layer
      if (showHeat && !isGoal) {
        const fill = getValueFill(x, y);
        if (fill) {
          ctx.globalAlpha = isDim ? 0.25 : (showArrows ? 0.55 : 0.9);
          ctx.fillStyle = fill;
          ctx.fillRect(x * CELL + 1, cy + 1, CELL - 2, CELL - 2);
          ctx.globalAlpha = 1;
          if (!showArrows) {
            const v = typeof valueData !== "undefined" ? valueData[`${x},${y}`] : undefined;
            if (v !== undefined) {
              const t = (valMax > valMin) ? (v - valMin) / (valMax - valMin) : 0.5;
              ctx.globalAlpha = isDim ? 0.3 : 1;
              ctx.fillStyle = t > 0.55 ? "rgba(255,255,255,0.92)" : "rgba(0,0,0,0.7)";
              ctx.font = "9px monospace";
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.fillText(v.toFixed(2), x * CELL + CELL / 2, cy + CELL / 2);
              ctx.globalAlpha = 1;
            }
          }
        }
      }

      const isAgent = x === agentX && y === agentY;

      if (isGoal) {
        ctx.fillStyle = cssVar("--goal") + "33";
        ctx.fillRect(x * CELL + 1, cy + 1, CELL - 2, CELL - 2);
        drawCellLabel(ctx, x, y, "G", cssVar("--goal"));
        continue;
      }

      const action = data[`${x},${y}`];
      const a = action !== undefined ? ACTIONS[action] : null;
      const alpha = isDim ? 0.2 : 1;

      if (isAgent) {
        // agent tint (len keď nie je heatmapa)
        if (!showHeat) {
          ctx.fillStyle = cssVar("--agent") + "22";
          ctx.fillRect(x * CELL + 1, cy + 1, CELL - 2, CELL - 2);
        }
        if (showArrows && a) drawArrow(ctx, x, y, a.dx, a.dy, alpha, showHeat);
        // agent dot
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = cssVar("--agent");
        ctx.beginPath();
        ctx.arc(x * CELL + CELL / 2, cy + CELL / 2, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = cssVar("--surface");
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
        continue;
      }

      if (!showArrows || !a) continue;
      drawArrow(ctx, x, y, a.dx, a.dy, alpha, showHeat);
    }
  }
  drawEnvOverlay(ctx);
  if (hovX >= 0) highlightCell(ctx, hovX, hovY, cssVar("--accent") + "88");
}

trainCanvas.addEventListener("mousemove", e => {
  const [gx, gy] = canvasCoords(e, trainCanvas);
  trainHovX = gx; trainHovY = gy;
  const hoverAction = gx >= 0 ? (ACTIONS[trainPolicyData[`${gx},${gy}`]]?.name || "—") : "—";
  const hoverV = gx >= 0 && typeof valueData !== "undefined" ? valueData[`${gx},${gy}`] : undefined;
  document.getElementById("trainHoverInfo").textContent = gx >= 0
    ? `(${gx}, ${gy}) · ${hoverAction} · V(s)=${hoverV !== undefined ? hoverV.toFixed(3) : "—"}`
    : "— prejdi myšou nad bunku —";
  drawTrainCanvas();
});
trainCanvas.addEventListener("mouseleave", () => {
  trainHovX = -1; trainHovY = -1;
  document.getElementById("trainHoverInfo").textContent = "— prejdi myšou nad bunku —";
  drawTrainCanvas();
});
trainCanvas.addEventListener("click", e => {
  const [gx, gy] = canvasCoords(e, trainCanvas);
  if (gx < 0) return;
  // Update detail panel
  const v = typeof valueData !== "undefined" ? valueData[`${gx},${gy}`] : undefined;
  document.getElementById("train-cell-pos").textContent = `(${gx}, ${gy})`;
  document.getElementById("train-cell-v").textContent   = v !== undefined ? v.toFixed(4) : "—";
  // Action bars — fetch logits
  fetch(`${API}/policy_logits/${envStr()}/${currentTrainMode || currentMode}/${gx}/${gy}/${goalX}/${goalY}`)
    .then(r => r.json())
    .then(data => renderTrainActionBars(data.logits, data.action))
    .catch(() => {
      const act = trainPolicyData[`${gx},${gy}`];
      if (act !== undefined) {
        const fake = [0,0,0,0]; fake[act] = 3;
        renderTrainActionBars(fake, act);
      }
    });
});

function renderTrainActionBars(logits, bestAction) {
  const max  = Math.max(...logits);
  const exps = logits.map(l => Math.exp(l - max));
  const sum  = exps.reduce((a,b) => a+b, 0);
  const probs = exps.map(e => e / sum);
  const container = document.getElementById("train-action-bars");
  if (!container) return;
  container.innerHTML = ACTIONS.map((a, i) => {
    const pct  = (probs[i] * 100).toFixed(1);
    const best = i === bestAction ? " best" : "";
    return `<div class="action-row">
      <span class="action-name">${a.name}</span>
      <div class="bar-track"><div class="bar-fill${best}" style="width:${pct}%"></div></div>
      <span class="bar-pct">${pct}%</span>
    </div>`;
  }).join("");
}

// Checkpoints
const slider     = document.getElementById("training-step");
const stepValue  = document.getElementById("step-value");
const cpNumber   = document.getElementById("checkpoint-number");
const cpTotal    = document.getElementById("checkpoint-total");

// Per-mode cached data for compare tab
const cmpData = {
  too_dense: { checkpoints: [], rewardData: [] },
  dense:     { checkpoints: [], rewardData: [] },
  justright: { checkpoints: [], rewardData: [] },
  sparse:    { checkpoints: [], rewardData: [] },
};

// ── Entropy helpers ────────────────────────────────────
function computeEntropy(logits) {
  const max  = Math.max(...logits);
  const exps = logits.map(l => Math.exp(l - max));
  const sum  = exps.reduce((a, b) => a + b, 0);
  const probs = exps.map(e => e / sum);
  return -probs.reduce((h, p) => h + (p > 1e-9 ? p * Math.log(p) : 0), 0);
}

function avgEntropyFromPolicy(policyObj) {
  // Fallback: approximate from argmax only (used when real logits unavailable)
  // A policy that always picks one action with high confidence → low H
  // Without real logits we can only say H is "low" — but not how low.
  // Returns NaN to signal "use fetchRealEntropy instead".
  return NaN;
}

// Sample a grid of cells and fetch real logits → compute average H(π)
async function fetchRealEntropy(mode, step, gx, gy) {
  // Sample every 2nd cell (4×4 = 16 cells) to keep requests fast
  const sample = [];
  for (let x = 0; x < GRID; x += 2) {
    for (let y = 0; y < GRID; y += 2) {
      if (x === gx && y === gy) continue;
      sample.push([x, y]);
    }
  }
  try {
    const stepSuffix = step !== null && step !== undefined ? `/${step}` : "";
    const results = await Promise.all(
      sample.map(([x, y]) =>
        fetch(`${API}/policy_logits/${envStr()}/${mode}/${x}/${y}/${gx}/${gy}${stepSuffix}`)
          .then(r => r.json())
          .catch(() => null)
      )
    );
    const entropies = results
      .filter(d => d && d.logits)
      .map(d => computeEntropy(d.logits));
    if (entropies.length === 0) return null;
    return entropies.reduce((a, b) => a + b, 0) / entropies.length;
  } catch { return null; }
}

// ── Entropy sparkline ──────────────────────────────────
let entropyHistory = []; // [{step, h}]
let entropyChart   = null;

function updateEntropyChart() {
  const el = document.getElementById("entropyChart");
  if (!el) return;
  const isDark = window.matchMedia("(prefers-color-scheme: dark)").matches
    || document.documentElement.getAttribute("data-theme") === "dark";
  const gridColor = isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.05)";
  const textColor = isDark ? "#c3c2b7" : "#52514e";

  if (entropyChart) entropyChart.destroy();
  entropyChart = new Chart(el, {
    type: "line",
    data: {
      labels: entropyHistory.map(d => d.step),
      datasets: [{
        label: "Entropia H(π)",
        data: entropyHistory.map(d => d.h),
        borderColor: "#7c4dce",
        backgroundColor: "rgba(124,77,206,0.10)",
        borderWidth: 1.5,
        pointRadius: 2,
        tension: 0.3,
        fill: true,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 0 },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: items => `Krok: ${items[0].label}`,
            label: item => `H = ${Number(item.raw).toFixed(3)} nat`
          }
        }
      },
      scales: {
        x: {
          ticks: { color: textColor, maxTicksLimit: 5, font: { size: 10 } },
          grid: { color: gridColor },
          title: { display: true, text: T("Kontrolný bod"), color: textColor, font: { size: 10 } }
        },
        y: {
          min: 0,
          ticks: { color: textColor, font: { size: 10 } },
          grid: { color: gridColor },
          title: { display: true, text: "H(π) [nat]", color: textColor, font: { size: 10 } }
        }
      }
    }
  });
}

// ── First-success detection ────────────────────────────
function detectFirstSuccess(rewData) {
  if (!Array.isArray(rewData)) return null;
  // first data point where reward > threshold (e.g. 0.3)
  const threshold = 0.3;
  const pt = rewData.find(d => d.reward > threshold);
  return pt ? pt.step : null;
}

// ── Animate button — single mode ──────────────────────
let animTimer     = null;
let animIdx       = 0;
let animRunning   = false;
const MAX_ENTROPY = Math.log(4); // ln(4) ≈ 1.386, uniform policy

function setAnimPhase(step, totalSteps) {
  const el = document.getElementById("anim-phase-label");
  if (!el) return;
  const pct = step / Math.max(1, totalSteps);
  let phase;
  if (pct < 0.15)      phase = "Inicializácia";
  else if (pct < 0.40) phase = "Explorácia";
  else if (pct < 0.70) phase = "Konvergencia";
  else                  phase = "Naučená politika";
  el.textContent = phase;
}

async function animStep() {
  if (!checkpoints.length) return;
  animIdx = (animIdx + 1) % checkpoints.length;
  slider.value = animIdx;
  slider.dispatchEvent(new Event("input"));

  const step = checkpoints[animIdx];
  setAnimPhase(animIdx, checkpoints.length);

  // Skip if we already have this checkpoint's entropy
  if (entropyHistory.find(d => d.step === step)) return;

  // Fetch real logits for a sample of cells
  const h = await fetchRealEntropy(currentTrainMode, step, goalX, goalY);
  if (h === null) return;

  entropyHistory.push({ step, h });
  entropyHistory.sort((a, b) => a.step - b.step);

  const hStr = h.toFixed(3) + " nat";
  document.getElementById("stat-entropy").textContent = hStr;
  const ev = document.getElementById("entropy-val");
  if (ev) ev.textContent = hStr;
  updateEntropyChart();
}

function startAnim() {
  const fps   = parseInt(document.getElementById("animSpeed")?.value || 4);
  const delay = Math.round(1000 / fps);
  animRunning = true;
  animTimer   = setInterval(animStep, delay);
  document.getElementById("btnAnimate").textContent = "⏸ Pauza";
}

function stopAnim() {
  clearInterval(animTimer);
  animTimer   = null;
  animRunning = false;
  document.getElementById("btnAnimate").textContent = "▶ Animovať učenie";
}

document.getElementById("btnAnimate")?.addEventListener("click", () => {
  if (animRunning) { stopAnim(); }
  else {
    entropyHistory = [];
    animIdx = 0;
    startAnim();
  }
});

document.getElementById("animSpeed")?.addEventListener("input", e => {
  const el = document.getElementById("animSpeedVal");
  if (el) el.textContent = e.target.value;
  if (animRunning) { stopAnim(); startAnim(); }
});

function loadCheckpoints() {
  const mode = trainModeSelect ? trainModeSelect.value : currentMode;
  currentTrainMode = mode;
  fetch(`${API}/checkpoints/${envStr()}/${mode}`)
    .then(r => r.json())
    .then(data => {
      checkpoints = data;
      if (data.length === 0) return;
      slider.max   = checkpoints.length - 1;
      slider.value = 0;
      stepValue.textContent  = checkpoints[0];
      cpNumber.textContent   = 1;
      cpTotal.textContent    = checkpoints.length;
      fetchAndDrawPolicy(trainCtx, trainCanvas, goalX, goalY, checkpoints[0], false);

      // first success
      // We update this when rewards are loaded in loadRewards
    });
}

slider.addEventListener("input", () => {
  const step = checkpoints[slider.value];
  stepValue.textContent = step;
  cpNumber.textContent  = Number(slider.value) + 1;
  fetchAndDrawPolicy(trainCtx, trainCanvas, goalX, goalY, step, false);
  setAnimPhase(Number(slider.value), checkpoints.length);

  // V(s) sa aktualizuje automaticky v fetchAndDrawPolicy → computeValueFromPolicy

  // sync reward chart highlight
  if (rewardChart && rewardData.length > 0) {
    const idx = rewardData.reduce((best, item, i) =>
      Math.abs(item.step - step) < Math.abs(rewardData[best].step - step) ? i : best, 0);
    rewardChart.setActiveElements([{ datasetIndex: 0, index: idx }]);
    rewardChart.tooltip.setActiveElements([{ datasetIndex: 0, index: idx }]);
    rewardChart.update();
  }
});

document.getElementById("step-left").addEventListener("click", () => {
  if (animRunning) stopAnim();
  if (slider.value > 0) { slider.value--; slider.dispatchEvent(new Event("input")); }
});
document.getElementById("step-right").addEventListener("click", () => {
  if (animRunning) stopAnim();
  if (slider.value < checkpoints.length - 1) { slider.value++; slider.dispatchEvent(new Event("input")); }
});

// ═══════════════════════════════════════════════════════
// COMPARE MODE — 3 simultaneous canvases
// ═══════════════════════════════════════════════════════

const CMP_MODES = ["too_dense", "dense", "justright", "sparse"];
const cmpCanvases = {
  too_dense: document.getElementById("cmpTooDenseCanvas"),
  dense:     document.getElementById("cmpDenseCanvas"),
  justright: document.getElementById("cmpJrCanvas"),
  sparse:    document.getElementById("cmpSparseCanvas"),
};
const cmpCtx = {};
for (const m of CMP_MODES) {
  if (cmpCanvases[m]) cmpCtx[m] = setupCanvas(cmpCanvases[m]);
}

let cmpCheckpoints = { too_dense: [], dense: [], justright: [], sparse: [] };
let cmpIdx = 0;
let cmpRunning = false;
let cmpTimer   = null;
let cmpChart   = null;
let cmpInited  = false;

function drawCmpCanvas(mode, policyData) {
  if (!cmpCtx[mode]) return;
  drawTrainCanvas(cmpCtx[mode], policyData, -1, -1);
}

async function fetchCmpPolicy(mode, step) {
  try {
    const r = await fetch(`${API}/policy/${envStr()}/${mode}/${goalX}/${goalY}/${step}`);
    return await r.json();
  } catch { return {}; }
}

async function renderCmpStep(idx) {
  const cps = cmpCheckpoints;
  const tdStep    = cps.too_dense.length > 0 ? cps.too_dense[Math.min(idx, cps.too_dense.length - 1)]   : null;
  const denseStep = cps.dense.length   > 0 ? cps.dense[Math.min(idx, cps.dense.length - 1)]             : null;
  const jrStep    = cps.justright.length > 0 ? cps.justright[Math.min(idx, cps.justright.length - 1)]   : null;
  const sStep     = cps.sparse.length  > 0 ? cps.sparse[Math.min(idx, cps.sparse.length - 1)]           : null;

  const [tdData, dData, jData, sData] = await Promise.all([
    tdStep    !== null ? fetchCmpPolicy("too_dense", tdStep)    : Promise.resolve(null),
    denseStep !== null ? fetchCmpPolicy("dense",     denseStep) : Promise.resolve(null),
    jrStep    !== null ? fetchCmpPolicy("justright", jrStep)    : Promise.resolve(null),
    sStep     !== null ? fetchCmpPolicy("sparse",    sStep)     : Promise.resolve(null),
  ]);

  if (tdData !== null) drawCmpCanvas("too_dense", tdData); else markCmpUnavailable("too_dense");
  if (dData  !== null) drawCmpCanvas("dense",     dData);  else markCmpUnavailable("dense");
  if (jData  !== null) drawCmpCanvas("justright", jData);  else markCmpUnavailable("justright");
  if (sData  !== null) drawCmpCanvas("sparse",    sData);  else markCmpUnavailable("sparse");

  // mini-stats: entropy per mode
  const hTD = avgEntropyFromPolicy(tdData);
  const hD  = avgEntropyFromPolicy(dData);
  const hJ  = avgEntropyFromPolicy(jData);
  const hS  = avgEntropyFromPolicy(sData);
  const safe = (v) => (typeof v === "number" && !isNaN(v)) ? v.toFixed(3) : "—";

  const hMap = { too_dense: hTD, dense: hD, justright: hJ, sparse: hS };
  const elH = { too_dense: "cmp-h-toodense", dense: "cmp-h-dense", justright: "cmp-h-jr", sparse: "cmp-h-sparse" };
  for (const [m, eid] of Object.entries(elH)) {
    const el = document.getElementById(eid);
    if (el) el.textContent = safe(hMap[m]) + " nat";
  }

  // avg reward lookup
  const rewAt = (data, step) => {
    if (!data || !data.length || !step) return "—";
    const pt = data.reduce((b, d) => Math.abs(d.step - step) < Math.abs(b.step - step) ? d : b);
    return pt ? pt.reward.toFixed(3) : "—";
  };
  const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setT("cmp-r-toodense", rewAt(cmpData.too_dense.rewardData, tdStep));
  setT("cmp-r-dense",    rewAt(cmpData.dense.rewardData,     denseStep));
  setT("cmp-r-jr",       rewAt(cmpData.justright.rewardData, jrStep));
  setT("cmp-r-sparse",   rewAt(cmpData.sparse.rewardData,    sStep));

  // cmp-slider + labels
  const maxLen = Math.max(cps.too_dense.length, cps.dense.length, cps.justright.length, cps.sparse.length);
  const cmpSlider = document.getElementById("cmp-slider");
  if (cmpSlider) { cmpSlider.max = Math.max(0, maxLen - 1); cmpSlider.value = idx; }
  // Checkpoint counter
  const cpNumEl  = document.getElementById("cmp-cp");
  const cpTotEl  = document.getElementById("cmp-total");
  const stepEl   = document.getElementById("cmp-step");
  if (cpNumEl) cpNumEl.textContent  = idx + 1;
  if (cpTotEl) cpTotEl.textContent  = maxLen;
  // Show actual training step for the dominant mode
  const dominantStep = tdStep ?? denseStep ?? jrStep ?? sStep;
  if (stepEl) stepEl.textContent = dominantStep !== null ? dominantStep.toLocaleString() : "—";
}

// Labels for unavailable modes in compare tab
const CMP_MODE_LABELS = { too_dense: "Príliš hustá", dense: "Hustá", justright: "Vyvážená", sparse: "Riedka" };

function markCmpUnavailable(mode) {
  // Mark canvas column as "not trained"
  const ctx = cmpCtx[mode];
  if (ctx) {
    drawGrid(ctx);
    ctx.save();
    ctx.fillStyle = "rgba(180,60,40,0.10)";
    ctx.fillRect(0, 0, GRID * CELL, GRID * CELL);
    ctx.fillStyle = "rgba(180,60,40,0.7)";
    ctx.font = "bold 13px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("⚠ Nenatrénované", GRID * CELL / 2, GRID * CELL / 2 - 10);
    ctx.font = "11px sans-serif";
    ctx.fillStyle = "rgba(120,40,20,0.8)";
    ctx.fillText(`(${envStr()} · ${CMP_MODE_LABELS[mode]})`, GRID * CELL / 2, GRID * CELL / 2 + 12);
    ctx.restore();
  }
  // Show status in entropy-mini row
  const hEl = document.getElementById({ too_dense: "cmp-h-toodense", dense: "cmp-h-dense", justright: "cmp-h-jr", sparse: "cmp-h-sparse" }[mode]);
  if (hEl) hEl.textContent = "—";
  const rEl = document.getElementById({ too_dense: "cmp-r-toodense", dense: "cmp-r-dense", justright: "cmp-r-jr", sparse: "cmp-r-sparse" }[mode]);
  if (rEl) rEl.textContent = "nenatrén.";
  // Update label badge
  const labelEl = document.querySelector(`.cmp-col .${mode === "dense" ? "dense" : mode === "justright" ? "jr" : "sparse"}-label`);
  // Skip label modification — it's already clearly marked in canvas
}

async function initCompare() {
  if (cmpInited) return;
  cmpInited = true;

  // Fetch checkpoints and rewards for all 3 modes; gracefully handle 404 (not trained)
  await Promise.all(CMP_MODES.map(async m => {
    try {
      const cpRes = await fetch(`${API}/checkpoints/${envStr()}/${m}`);
      if (!cpRes.ok) {
        // Model not trained for this env+mode
        cmpCheckpoints[m] = [];
        markCmpUnavailable(m);
        return;
      }
      const cps = await cpRes.json();
      if (!Array.isArray(cps) || cps.length === 0) {
        cmpCheckpoints[m] = [];
        markCmpUnavailable(m);
        return;
      }
      const rewRes = await fetch(`${API}/rewards/${envStr()}/${m}`);
      const rew = rewRes.ok ? await rewRes.json() : [];
      cmpCheckpoints[m]         = cps;
      cmpData[m].checkpoints    = cps;
      cmpData[m].rewardData     = Array.isArray(rew) ? rew : [];
    } catch {
      cmpCheckpoints[m] = [];
      markCmpUnavailable(m);
    }
  }));

  // Build combined reward chart (only with data that exists)
  buildCmpChart();

  // Draw step 0 for available modes
  cmpIdx = 0;
  await renderCmpStep(0);
}

function buildCmpChart() {
  const el = document.getElementById("cmp-chart");
  if (!el) return;
  if (cmpChart) cmpChart.destroy();

  const isDark = window.matchMedia("(prefers-color-scheme: dark)").matches
    || document.documentElement.getAttribute("data-theme") === "dark";
  const gridColor = isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.05)";
  const textColor = isDark ? "#c3c2b7" : "#52514e";

  const tooDenseRew = cmpData.too_dense.rewardData;
  const denseRew    = cmpData.dense.rewardData;
  const jrRew       = cmpData.justright.rewardData;
  const sparseRew   = cmpData.sparse.rewardData;

  cmpChart = new Chart(el, {
    type: "line",
    data: {
      datasets: [
        {
          label: T("Príliš hustá"),
          data: tooDenseRew.map(d => ({ x: d.step, y: d.reward })),
          borderColor: "#c0392b",
          backgroundColor: "rgba(192,57,43,0.08)",
          borderWidth: 2, pointRadius: 1, tension: 0.3, fill: false,
        },
        {
          label: T("Hustá"),
          data: denseRew.map(d => ({ x: d.step, y: d.reward })),
          borderColor: "#c07000",
          backgroundColor: "rgba(192,112,0,0.08)",
          borderWidth: 2, pointRadius: 1, tension: 0.3, fill: false,
        },
        {
          label: "JustRight",
          data: jrRew.map(d => ({ x: d.step, y: d.reward })),
          borderColor: "#1c7a3c",
          backgroundColor: "rgba(28,122,60,0.08)",
          borderWidth: 2, pointRadius: 1, tension: 0.3, fill: false,
        },
        {
          label: T("Riedka"),
          data: sparseRew.map(d => ({ x: d.step, y: d.reward })),
          borderColor: "#7a1c6e",
          backgroundColor: "rgba(122,28,110,0.08)",
          borderWidth: 2, pointRadius: 1, tension: 0.3, fill: false,
        },
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      animation: { duration: 0 },
      parsing: false,
      plugins: {
        legend: {
          display: true,
          position: "top",
          labels: { color: textColor, font: { size: 11 }, boxWidth: 12, padding: 12 }
        },
        tooltip: {
          callbacks: {
            title: items => `Krok: ${items[0].parsed.x}`,
            label: item => `${item.dataset.label}: ${item.parsed.y.toFixed(3)}`
          }
        }
      },
      scales: {
        x: {
          type: "linear",
          ticks: { color: textColor, maxTicksLimit: 6, font: { size: 10 } },
          grid: { color: gridColor },
          title: { display: true, text: "Krok tréningu", color: textColor, font: { size: 10 } }
        },
        y: {
          ticks: { color: textColor, font: { size: 10 } },
          grid: { color: gridColor },
          title: { display: true, text: "Odmena", color: textColor, font: { size: 10 } }
        }
      }
    }
  });
}

// Compare slider + buttons
document.getElementById("cmp-slider")?.addEventListener("input", async e => {
  cmpIdx = parseInt(e.target.value);
  await renderCmpStep(cmpIdx);
});
document.getElementById("cmp-left")?.addEventListener("click", async () => {
  if (cmpIdx > 0) { cmpIdx--; await renderCmpStep(cmpIdx); }
});
document.getElementById("cmp-right")?.addEventListener("click", async () => {
  const maxLen = Math.max(
    cmpCheckpoints.too_dense.length,
    cmpCheckpoints.dense.length,
    cmpCheckpoints.justright.length,
    cmpCheckpoints.sparse.length
  );
  if (cmpIdx < maxLen - 1) { cmpIdx++; await renderCmpStep(cmpIdx); }
});

// Compare animate
function cmpAnimStep() {
  const maxLen = Math.max(
    cmpCheckpoints.too_dense.length,
    cmpCheckpoints.dense.length,
    cmpCheckpoints.justright.length,
    cmpCheckpoints.sparse.length
  );
  cmpIdx = (cmpIdx + 1) % Math.max(1, maxLen);
  renderCmpStep(cmpIdx);
}

document.getElementById("btnCmpAnimate")?.addEventListener("click", () => {
  if (cmpRunning) {
    clearInterval(cmpTimer); cmpTimer = null; cmpRunning = false;
    document.getElementById("btnCmpAnimate").textContent = "▶ Animovať porovnanie";
  } else {
    cmpRunning = true;
    document.getElementById("btnCmpAnimate").textContent = "⏸ Pauza";
    cmpTimer = setInterval(cmpAnimStep, 600);
  }
});

function loadRewards() {
  const mode = trainModeSelect ? trainModeSelect.value : currentMode;
  fetch(`${API}/rewards/${envStr()}/${mode}`)
    .then(r => r.json())
    .then(data => {
      rewardData = data;
      cmpData[mode].rewardData = data;

      // First-success detection
      const fsStep = detectFirstSuccess(data);
      const fsEl   = document.getElementById("stat-first-success");
      if (fsEl) fsEl.textContent = fsStep !== null ? `${fsStep.toLocaleString()} krokov` : "—";

      if (rewardChart) rewardChart.destroy();

      const isDark = window.matchMedia("(prefers-color-scheme: dark)").matches
        || document.documentElement.getAttribute("data-theme") === "dark";
      const gridColor = isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.05)";
      const textColor = isDark ? "#c3c2b7" : "#52514e";

      rewardChart = new Chart(document.getElementById("reward-chart"), {
        type: "line",
        data: {
          labels: data.map(d => d.step),
          datasets: [{
            label: "Kumulatívna odmena",
            data: data.map(d => d.reward),
            borderColor: "#2a78d6",
            backgroundColor: "rgba(42,120,214,0.10)",
            borderWidth: 2,
            pointRadius: 2,
            pointHoverRadius: 5,
            tension: 0.25,
            fill: true,
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: true,
          animation: { duration: 0 },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                title: items => `Krok: ${items[0].label}`,
                label: item => `Odmena: ${item.raw.toFixed(3)}`
              }
            }
          },
          scales: {
            x: {
              ticks: { color: textColor, maxTicksLimit: 6, font: { size: 11 } },
              grid: { color: gridColor },
              title: { display: true, text: "Krok tréningu", color: textColor, font: { size: 11 } }
            },
            y: {
              ticks: { color: textColor, font: { size: 11 } },
              grid: { color: gridColor },
              title: { display: true, text: "Odmena", color: textColor, font: { size: 11 } }
            }
          }
        }
      });
    });
}

// ═══════════════════════════════════════════════════════
// PAGE 3 — VALUE FUNCTION
// ═══════════════════════════════════════════════════════

const valueCanvas = document.getElementById("valueCanvas");
const valueCtx = setupCanvas(valueCanvas);
let valueData = {}; // "x,y" → float
let valHovX = -1, valHovY = -1;
let valMin = 0, valMax = 1;

function lerpBlue(t) {
  // #cde2fb → #1c5cab
  const r = Math.round(0xcd + (0x1c - 0xcd) * t);
  const g = Math.round(0xe2 + (0x5c - 0xe2) * t);
  const b = Math.round(0xfb + (0xab - 0xfb) * t);
  return `rgb(${r},${g},${b})`;
}

function drawValueCanvas() {
  valueCtx.clearRect(0, 0, GRID * CELL, GRID * CELL);
  for (let x = 0; x < GRID; x++) {
    for (let y = 0; y < GRID; y++) {
      const cy = canvasY(y);
      const key = `${x},${y}`;
      const v   = valueData[key];
      const dim = valHovX >= 0 && (x !== valHovX || y !== valHovY);

      let fill;
      if (v === undefined) fill = cssVar("--surface");
      else {
        const t = valMax > valMin ? (v - valMin) / (valMax - valMin) : 0.5;
        fill = lerpBlue(t);
      }

      valueCtx.globalAlpha = dim ? 0.45 : 1;
      valueCtx.fillStyle = fill;
      valueCtx.fillRect(x * CELL + 1, cy + 1, CELL - 2, CELL - 2);
      valueCtx.globalAlpha = 1;

      valueCtx.strokeStyle = cssVar("--border");
      valueCtx.lineWidth = 0.5;
      valueCtx.strokeRect(x * CELL + 0.5, cy + 0.5, CELL - 1, CELL - 1);

      // label
      if (x === goalX && y === goalY) {
        drawCellLabel(valueCtx, x, y, "G", "#fff");
      } else if (v !== undefined) {
        const t2 = valMax > valMin ? (v - valMin) / (valMax - valMin) : 0.5;
        valueCtx.globalAlpha = dim ? 0.45 : 1;
        valueCtx.fillStyle = t2 > 0.55 ? "rgba(255,255,255,0.92)" : "rgba(0,0,0,0.7)";
        valueCtx.font = `9px monospace`;
        valueCtx.textAlign = "center";
        valueCtx.textBaseline = "middle";
        valueCtx.fillText(v.toFixed(2), x * CELL + CELL / 2, cy + CELL / 2);
        valueCtx.globalAlpha = 1;
      }
    }
  }
  drawEnvOverlay(valueCtx);
  if (valHovX >= 0) highlightCell(valueCtx, valHovX, valHovY, cssVar("--accent"));
}

function loadValueFunction() {
  // Use latest checkpoint policy to compute V via /value endpoint
  // Fallback: approximate locally from /policy endpoint
  fetch(`${API}/value/${envStr()}/${currentMode}/${goalX}/${goalY}`)
    .then(r => r.json())
    .then(data => {
      valueData = data;
      const vals = Object.values(data);
      valMin = Math.min(...vals);
      valMax = Math.max(...vals);
      document.getElementById("val-max").textContent = valMax.toFixed(3);
      document.getElementById("val-min").textContent = valMin.toFixed(3);
      drawValueCanvas();
    })
    .catch(() => {
      // approximate locally: BFS-based from policy actions
      computeLocalValue();
    });
}

// Vypočíta V(s) lokálne simulovaným rolloutom z policy objektu
// Volá sa po každom fetchAndDrawPolicy — funguje pre akýkoľvek checkpoint
function computeValueFromPolicy(policy) {
  const GAMMA = 0.99;
  const MAX_STEPS = 40;
  const vals = {};

  for (let x = 0; x < GRID; x++) {
    for (let y = 0; y < GRID; y++) {
      // Goal cell — diskontovaná odmena keby sme tam stáli (t=0)
      if (x === goalX && y === goalY) { vals[`${x},${y}`] = 10.0; continue; }

      let cx = x, cy2 = y, v = 0, gamma = 1;
      const visited = new Set([`${cx},${cy2}`]);

      // Step cost závisí od reward módu
      const stepR = (currentMode === "dense") ? 0.1 : (currentMode === "too_dense")  ? 0.5 : (currentMode === "sparse") ? 0.0 : -0.01;

      for (let i = 0; i < MAX_STEPS; i++) {
        const act = policy[`${cx},${cy2}`];
        if (act === undefined) break;
        const a = ACTIONS[act];
        const nx = cx + a.dx, ny = cy2 + a.dy;
        if (nx < 0 || nx >= GRID || ny < 0 || ny >= GRID || isWallBetween(cx, cy2, nx, ny)) {
          v += gamma * stepR; // krok na mieste (stena)
          break;
        }
        cx = nx; cy2 = ny;
        const key2 = `${cx},${cy2}`;
        if (cx === goalX && cy2 === goalY) { v += gamma * 10.0; break; }  // +10 ako GridAgent.cs
        if (isTrap(cx, cy2)) { v += gamma * (-5.0); break; }              // -5 ako GridAgent.cs
        if (visited.has(key2)) { v += gamma * (-0.3); break; }            // cyklus penalty
        visited.add(key2);
        v += gamma * stepR;
        gamma *= GAMMA;
      }
      vals[`${x},${y}`] = v; // bez clampu — normalizácia cez valMin/valMax
    }
  }

  valueData = vals;
  const arr = Object.values(vals);
  valMin = Math.min(...arr); valMax = Math.max(...arr);
  // Update training inspector stats (unique IDs, not duplicates)
  const vmaxEl = document.getElementById("train-val-max");
  const vminEl = document.getElementById("train-val-min");
  if (vmaxEl) vmaxEl.textContent = valMax.toFixed(3);
  if (vminEl) vminEl.textContent = valMin.toFixed(3);
  // Also update hidden value tab if present
  const vmaxEl2 = document.getElementById("val-max");
  const vminEl2 = document.getElementById("val-min");
  if (vmaxEl2) vmaxEl2.textContent = valMax.toFixed(3);
  if (vminEl2) vminEl2.textContent = valMin.toFixed(3);
  if (typeof drawValueCanvas === "function") drawValueCanvas();
}

// Zachovaný alias pre kompatibilitu (volá sa z loadValueFunction fallback)
function computeLocalValue() { computeValueFromPolicy(policyData); }

valueCanvas.addEventListener("mousemove", e => {
  const [gx, gy] = canvasCoords(e, valueCanvas);
  valHovX = gx; valHovY = gy;
  const v = gx >= 0 ? valueData[`${gx},${gy}`] : undefined;
  document.getElementById("valHoverInfo").textContent = gx >= 0
    ? `(${gx}, ${gy})  V(s) = ${v !== undefined ? v.toFixed(4) : "—"}`
    : "— prejdi myšou nad bunku —";
  if (gx >= 0) {
    document.getElementById("val-pos").textContent = `(${gx}, ${gy})`;
    document.getElementById("val-v").textContent   = v !== undefined ? v.toFixed(4) : "—";
  }
  drawValueCanvas();
});
valueCanvas.addEventListener("mouseleave", () => {
  valHovX = -1; valHovY = -1;
  document.getElementById("valHoverInfo").textContent = "— prejdi myšou nad bunku —";
  drawValueCanvas();
});

// ═══════════════════════════════════════════════════════
// PAGE 4 — SIMULATION
// ═══════════════════════════════════════════════════════

const simCanvas = document.getElementById("simCanvas");
const simCtx = setupCanvas(simCanvas);

let sim = {
  x: 0, y: 0,
  step: 0, reward: 0,
  history: [], visitCount: {},
  running: false, timer: null, done: false
};

function simReset(sx = 0, sy = 0) {
  if (sim.timer) { clearInterval(sim.timer); sim.timer = null; }
  sim = {
    x: sx, y: sy,
    step: 0, reward: 0,
    history: [{ x: sx, y: sy }],
    visitCount: { [`${sx},${sy}`]: 1 },
    running: false, timer: null, done: false
  };
  document.getElementById("sim-step").textContent   = "0";
  document.getElementById("sim-reward").textContent = "0.000";
  document.getElementById("sim-status").textContent = "Nečinný";
  document.getElementById("sim-status").className   = "stat-value";
  document.getElementById("sim-action").textContent = "—";
  document.getElementById("sim-warning").style.display = "none";
  document.getElementById("traceLog").innerHTML = "—";
  document.getElementById("btnStart").textContent = "▶ Spustiť";
  drawSimCanvas();
}

function drawSimCanvas() {
  drawGrid(simCtx);

  // faint arrows from last loaded policy
  for (let x = 0; x < GRID; x++) {
    for (let y = 0; y < GRID; y++) {
      if (x === goalX && y === goalY) {
        simCtx.fillStyle = cssVar("--goal") + "33";
        simCtx.fillRect(x * CELL + 1, canvasY(y) + 1, CELL - 2, CELL - 2);
        drawCellLabel(simCtx, x, y, "G", cssVar("--goal"));
        continue;
      }
      const act = policyData[`${x},${y}`];
      if (act !== undefined) drawArrow(simCtx, x, y, ACTIONS[act].dx, ACTIONS[act].dy, 0.15);
    }
  }

  // trail
  sim.history.forEach(({ x, y }, i) => {
    const a = 0.12 + 0.55 * (i / Math.max(1, sim.history.length - 1));
    simCtx.fillStyle = `rgba(42,120,214,${a})`;
    simCtx.beginPath();
    simCtx.arc(x * CELL + CELL / 2, canvasY(y) + CELL / 2, 4, 0, Math.PI * 2);
    simCtx.fill();
  });

  drawEnvOverlay(simCtx);

  // agent
  const { x, y } = sim;
  simCtx.fillStyle   = cssVar("--agent");
  simCtx.strokeStyle = cssVar("--surface");
  simCtx.lineWidth   = 2.5;
  simCtx.beginPath();
  simCtx.arc(x * CELL + CELL / 2, canvasY(y) + CELL / 2, 10, 0, Math.PI * 2);
  simCtx.fill();
  simCtx.stroke();
  simCtx.fillStyle = "#fff";
  simCtx.font = "bold 11px monospace";
  simCtx.textAlign = "center";
  simCtx.textBaseline = "middle";
  simCtx.fillText("A", x * CELL + CELL / 2, canvasY(y) + CELL / 2);
}

// Visited penalty pre simuláciu — rovnaká logika ako v app.py
function simChooseAction(x, y, visitedSet) {
  const SIM_PENALTY = 5.0;
  // Potrebujeme raw logity → fetchujeme z backendu asynchrónne,
  // ale simStep je synchrónny, takže používame fallback: policyData + penalty prepočítaná lokálne.
  // Keďže nemáme raw logity, penalty aplikujeme ako hard-block: ak je pohyb na navštívenú bunku,
  // vylúčime ho a vyberieme najlepšiu z ostatných smerov podľa poradia ACTIONS.
  const env = currentEnv === 1 ? 'obstacles' : 'simple';

  // Zoradíme ACTIONS podľa "preferencie" — primárne je policyData akcia, ostatné sú zálohy
  const preferred = policyData[`${x},${y}`];
  // Skúšame v poradí: preferovaná akcia → ostatné v poradí
  const order = preferred !== undefined
    ? [preferred, ...ACTIONS.map((_,i)=>i).filter(i=>i!==preferred)]
    : ACTIONS.map((_,i)=>i);

  for (const actIdx of order) {
    const a = ACTIONS[actIdx];
    const nx = clamp(x + a.dx, 0, 7);
    const ny = clamp(y + a.dy, 0, 7);
    const blocked = isWallBetween(x, y, nx, ny);
    const visited = visitedSet.has(`${nx},${ny}`);
    if (!visited && !blocked) return actIdx;  // prvá nenavštívená, neprekrytá stena
  }
  // Všetky smery vedú na navštívené bunky → vráť preferovanú akciu (stuck)
  return preferred !== undefined ? preferred : 0;
}

function simStep() {
  if (sim.done) return;
  const { x, y } = sim;
  if (x === goalX && y === goalY) { simFinish(); return; }
  if (sim.step >= 64) { simFinish(); return; }

  // Visited set z histórie
  const visitedSet = new Set(sim.history.slice(0, -1).map(p => `${p.x},${p.y}`));
  visitedSet.add(`${x},${y}`);

  const actIdx = simChooseAction(x, y, visitedSet);
  if (actIdx === undefined) { simFinish(); return; }
  const a = ACTIONS[actIdx];
  let nx = clamp(x + a.dx, 0, 7);
  let ny = clamp(y + a.dy, 0, 7);

  // Wall blocking (obstacles environment only)
  const blockedByWall = isWallBetween(x, y, nx, ny);
  if (blockedByWall) { nx = x; ny = y; }

  const moved = (nx !== x || ny !== y);

  // Reward matching GridAgent.cs exactly:
  //   Dense:    +0.1 every step (rewardMode==0 → AddReward(0.1f)), trap -5 on entry, goal +10
  //   JustRight:-0.01 every step, trap -5 on entry, goal +10
  //   Sparse:   nothing per step, trap -5 on entry, goal +10
  let rew = 0;
  const atGoal = nx === goalX && ny === goalY;

  // Trap penalty — only on actual entry (moved && is trap)
  const enteredTrap = moved && isTrap(nx, ny);
  if (enteredTrap) rew += -5.0;

  // Step reward (added AFTER trap, same order as GridAgent.cs)
  if (currentMode === "dense") {
    rew += 0.1;  // AddReward(0.1f) in rewardMode==0
  } else if (currentMode === "too_dense") {
    rew += 0.5;  // AddReward(0.5f) in rewardMode==3
  } else if (currentMode === "justright") {
    rew += -0.01;
  }
  // sparse: no step reward

  // Goal reward (overrides / adds on top — but goal ends episode anyway)
  if (atGoal) {
    rew += 10.0; // AddReward(10.0f) in GridAgent.cs
  }

  sim.x = nx; sim.y = ny;
  sim.step++;
  sim.reward += rew;
  sim.history.push({ x: nx, y: ny });
  // In obstacles env, trap ends the episode (like EndEpisode after trap in training)
  const trapFinish = enteredTrap && currentEnv === 1;
  const key = `${nx},${ny}`;
  sim.visitCount[key] = (sim.visitCount[key] || 0) + 1;
  const cycle = sim.visitCount[key] >= 3;

  document.getElementById("sim-step").textContent   = sim.step;
  document.getElementById("sim-reward").textContent = sim.reward.toFixed(3);
  document.getElementById("sim-action").textContent = `${a.name} ${a.label}`;
  document.getElementById("sim-status").textContent = moved ? (enteredTrap ? "Pasca!" : "Pohyb") : "Blokovaný";
  if (cycle) document.getElementById("sim-warning").style.display = "";

  const log = document.getElementById("traceLog");
  if (log.innerHTML === "—") log.innerHTML = "";
  const wallNote  = (!moved && !blockedByWall) ? ` <span class="t-wall">[OKRAJ]</span>` : "";
  const wallNote2 = blockedByWall ? ` <span class="t-wall">[STENA]</span>` : "";
  const trapNote  = enteredTrap  ? ` <span class="t-cycle">[PASCA -5]</span>` : "";
  const cycNote   = cycle        ? ` <span class="t-cycle">[CYKLUS×${sim.visitCount[key]}]</span>` : "";
  log.innerHTML += `<div>${sim.step}: (${x},${y})${a.name}→(${nx},${ny}) r=${rew.toFixed(2)}${wallNote}${wallNote2}${trapNote}${cycNote}</div>`;
  log.scrollTop = log.scrollHeight;

  drawSimCanvas();
  // Cycle → end episode (agent is stuck in local minimum, identical input = identical output)
  if ((nx === goalX && ny === goalY) || trapFinish || cycle || sim.step >= 64) simFinish();
}

function simFinish() {
  if (sim.timer) { clearInterval(sim.timer); sim.timer = null; }
  sim.running = false; sim.done = true;
  const isGoal  = sim.x === goalX && sim.y === goalY;
  const inTrap  = isTrap(sim.x, sim.y);
  const hasCycle = document.getElementById("sim-warning").style.display !== "none";
  const cls    = isGoal ? "good" : "crit";
  const text   = isGoal    ? "✓ Cieľ dosiahnutý"
               : inTrap    ? "☠ Pasca"
               : hasCycle  ? "⚠ Slučka (agent uviazol)"
               : sim.step >= 64 ? "⏱ Vypršal limit krokov"
               : "✗ Koniec";
  document.getElementById("sim-status").textContent = text;
  document.getElementById("sim-status").className   = "stat-value " + cls;
  document.getElementById("btnStart").textContent = "▶ Spustiť";

  const log = document.getElementById("traceLog");
  log.innerHTML += `<div class="${isGoal ? "t-success" : "t-cycle"}">═══ ${text} (${sim.step} krokov) ═══</div>`;
  log.scrollTop = log.scrollHeight;
}

document.getElementById("btnStart").addEventListener("click", () => {
  if (sim.done) { simReset(sim.x, sim.y); }
  if (sim.running) {
    clearInterval(sim.timer); sim.timer = null; sim.running = false;
    document.getElementById("btnStart").textContent = "▶ Pokračovať";
  } else {
    sim.running = true;
    document.getElementById("btnStart").textContent = "⏸ Pauza";
    const delay = () => 820 - parseInt(document.getElementById("speedSlider").value);
    sim.timer = setInterval(simStep, delay());
  }
});

document.getElementById("btnReset").addEventListener("click", () => simReset(agentX, agentY));

document.getElementById("speedSlider").addEventListener("input", () => {
  if (sim.running && sim.timer) {
    clearInterval(sim.timer);
    sim.timer = setInterval(simStep, 820 - parseInt(document.getElementById("speedSlider").value));
  }
});

simCanvas.addEventListener("click", e => {
  const [gx, gy] = canvasCoords(e, simCanvas);
  if (gx < 0 || (gx === goalX && gy === goalY)) return;
  simReset(gx, gy);
  document.getElementById("simHoverInfo").textContent = `Štart: (${gx}, ${gy}) — stlač Spustiť`;
});

simCanvas.addEventListener("mousemove", e => {
  const [gx, gy] = canvasCoords(e, simCanvas);
  document.getElementById("simHoverInfo").textContent = gx >= 0
    ? `(${gx}, ${gy}) — kliknite pre nastavenie štartu`
    : "Kliknite na bunku pre nastavenie štartu";
});

// ═══════════════════════════════════════════════════════
// UTILITIES
// ═══════════════════════════════════════════════════════

function canvasCoords(e, canvas) {
  const r = canvas.getBoundingClientRect();
  const scaleX = (GRID * CELL) / r.width;
  const scaleY = (GRID * CELL) / r.height;
  const px = (e.clientX - r.left) * scaleX;
  const py = (e.clientY - r.top)  * scaleY;
  const gx = Math.floor(px / CELL);
  const gy = GRID - 1 - Math.floor(py / CELL);
  if (gx < 0 || gx >= GRID || gy < 0 || gy >= GRID) return [-1, -1];
  return [gx, gy];
}

// Redraw on theme change
const mq = window.matchMedia("(prefers-color-scheme: dark)");
mq.addEventListener("change", () => {
  drawPolicyCanvas(); drawTrainCanvas(trainCtx, trainPolicyData, trainHovX, trainHovY); drawValueCanvas(); drawSimCanvas();
});
new MutationObserver(() => {
  drawPolicyCanvas(); drawTrainCanvas(trainCtx, trainPolicyData, trainHovX, trainHovY); drawValueCanvas(); drawSimCanvas();
}).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

// ═══════════════════════════════════════════════════════
// PAGE 5 — POROVNANIE ALGORITMOV (BFS / DFS / A* / RL)
// ═══════════════════════════════════════════════════════

const algoCanvas = document.getElementById("algoCanvas");
let algoCtx = null; // initialized lazily when PAGE 5 is first opened

function initAlgoCanvas() {
  if (!algoCanvas) return;
  algoCtx = setupCanvas(algoCanvas);
  drawAlgoCanvas();
}

let algoStart  = { x: agentX, y: agentY }; // sync with policy canvas agent
let algoGoal   = { x: goalX,  y: goalY  }; // sync with policy canvas goal
let algoPolicy = {}; // separate from policyData — fetched for algoGoal

// Paths found by each algorithm: array of {x,y}
let algoPaths = { bfs: null, dfs: null, astar: null, rl: null };
// Visited cells (for showing exploration)
let algoVisited = { bfs: [], dfs: [], astar: [] };

// ── Trap awareness toggle ──────────────────────────────
// false (default) = algos ignore traps (realistic — no reward fn)
// true            = algos treat traps as obstacles (for comparison)
let algoTrapAware = false;

// ── Grid movement (respects walls; optionally treats traps as walls) ───
function algoNeighbours(x, y) {
  const nb = [];
  const dirs = [[0,1],[0,-1],[-1,0],[1,0]];
  for (const [dx, dy] of dirs) {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || nx >= GRID || ny < 0 || ny >= GRID) continue;
    if (isWallBetween(x, y, nx, ny)) continue;
    if (algoTrapAware && isTrap(nx, ny)) continue; // treat trap as obstacle when aware
    nb.push([nx, ny]);
  }
  return nb;
}

// Helper: does a path pass through any trap?
function pathHasTrap(path) {
  if (!path) return false;
  return path.some(({ x, y }) => isTrap(x, y));
}

// Helper: count traps on a path
function countTrapsOnPath(path) {
  if (!path) return 0;
  return path.filter(({ x, y }) => isTrap(x, y)).length;
}

function manhattan(ax, ay, bx, by) { return Math.abs(ax-bx) + Math.abs(ay-by); }

// ── BFS ───────────────────────────────────────────────
function runBFS(start, goal) {
  const visited = new Set();
  const parent  = new Map();
  const queue   = [[start.x, start.y]];
  const key     = (x, y) => `${x},${y}`;
  visited.add(key(start.x, start.y));
  const visitOrder = [];

  while (queue.length) {
    const [cx, cy] = queue.shift();
    visitOrder.push({x: cx, y: cy});
    if (cx === goal.x && cy === goal.y) {
      // reconstruct path
      const path = [];
      let k = key(cx, cy);
      while (k) { const [px,py] = k.split(",").map(Number); path.unshift({x:px,y:py}); k = parent.get(k); }
      return { path, visited: visitOrder };
    }
    for (const [nx, ny] of algoNeighbours(cx, cy)) {
      const nk = key(nx, ny);
      if (!visited.has(nk)) {
        visited.add(nk);
        parent.set(nk, key(cx, cy));
        queue.push([nx, ny]);
      }
    }
  }
  return { path: null, visited: visitOrder };
}

// ── DFS ───────────────────────────────────────────────
function runDFS(start, goal) {
  const visited = new Set();
  const visitOrder = [];
  let found = null;

  function dfs(x, y, path) {
    const k = `${x},${y}`;
    if (visited.has(k)) return false;
    visited.add(k);
    visitOrder.push({x, y});
    path = [...path, {x, y}];
    if (x === goal.x && y === goal.y) { found = path; return true; }
    for (const [nx, ny] of algoNeighbours(x, y)) {
      if (dfs(nx, ny, path)) return true;
    }
    return false;
  }

  dfs(start.x, start.y, []);
  return { path: found, visited: visitOrder };
}

// ── A* ────────────────────────────────────────────────
function runAStar(start, goal) {
  const key   = (x, y) => `${x},${y}`;
  const open  = [{ x: start.x, y: start.y, g: 0, f: manhattan(start.x, start.y, goal.x, goal.y) }];
  const cameFrom = new Map();
  const gScore   = new Map([[key(start.x, start.y), 0]]);
  const visitOrder = [];
  const closed = new Set();

  while (open.length) {
    open.sort((a, b) => a.f - b.f);
    const { x: cx, y: cy, g } = open.shift();
    const ck = key(cx, cy);
    if (closed.has(ck)) continue;
    closed.add(ck);
    visitOrder.push({ x: cx, y: cy });

    if (cx === goal.x && cy === goal.y) {
      const path = [];
      let k = ck;
      while (k) { const [px,py] = k.split(",").map(Number); path.unshift({x:px,y:py}); k = cameFrom.get(k); }
      return { path, visited: visitOrder };
    }

    for (const [nx, ny] of algoNeighbours(cx, cy)) {
      const nk = key(nx, ny);
      if (closed.has(nk)) continue;
      const ng = g + 1;
      if (ng < (gScore.get(nk) ?? Infinity)) {
        gScore.set(nk, ng);
        cameFrom.set(nk, ck);
        open.push({ x: nx, y: ny, g: ng, f: ng + manhattan(nx, ny, goal.x, goal.y) });
      }
    }
  }
  return { path: null, visited: visitOrder };
}

// ── RL agent path (from algoPolicy — fetched for algoGoal) ─
function runRL(start, goal) {
  const path    = [{ x: start.x, y: start.y }];
  const visited = new Set([`${start.x},${start.y}`]);
  let cx = start.x, cy = start.y;

  for (let i = 0; i < 64; i++) {
    if (cx === goal.x && cy === goal.y) break;
    const act = algoPolicy[`${cx},${cy}`];
    if (act === undefined) break;
    const { dx, dy } = ACTIONS[act];
    let nx = clamp(cx + dx, 0, 7);
    let ny = clamp(cy + dy, 0, 7);
    // Wall blocking in obstacles env
    if (isWallBetween(cx, cy, nx, ny)) { nx = cx; ny = cy; }
    const nk = `${nx},${ny}`;
    if (visited.has(nk)) { path.push({ x: nx, y: ny, cycle: true }); break; }
    visited.add(nk);
    cx = nx; cy = ny;
    path.push({ x: cx, y: cy });
  }
  return { path };
}

// ── Draw algo canvas ───────────────────────────────────
const ALGO_COLORS = {
  bfs:   "#2a78d6",
  dfs:   "#c07000",
  astar: "#1c7a3c",
  rl:    "#7a1c6e",
};

// Static draw (all visited + all paths fully visible)
function drawAlgoCanvas() {
  const maxV = Math.max(
    (algoVisited.bfs   || []).length,
    (algoVisited.dfs   || []).length,
    (algoVisited.astar || []).length
  );
  const maxP = Math.max(
    (algoPaths.bfs   || []).length,
    (algoPaths.dfs   || []).length,
    (algoPaths.astar || []).length,
    (algoPaths.rl    || []).length
  );
  drawAlgoFrame(maxV, maxP);
}

// algo RL animation state
let algoAnimTimer = null;
let algoAnimRunning = false;
let algoAnimIdx = 0;   // current step in RL path being animated

function showAlgoResults() {
  const stepCount  = p => p ? p.length - 1 : "—";
  const visitCount = v => v ? v.length : "—";

  document.getElementById("algo-bfs-steps").textContent   = stepCount(algoPaths.bfs)   + " krokov";
  document.getElementById("algo-dfs-steps").textContent   = stepCount(algoPaths.dfs)   + " krokov";
  document.getElementById("algo-astar-steps").textContent = stepCount(algoPaths.astar) + " krokov";
  document.getElementById("algo-rl-steps").textContent    = stepCount(algoPaths.rl)    + " krokov";

  const hasCycle    = algoPaths.rl && algoPaths.rl.at(-1)?.cycle;
  const reachedGoal = algoPaths.rl && algoPaths.rl.at(-1)?.x === algoGoal.x && algoPaths.rl.at(-1)?.y === algoGoal.y;

  // Trap info (only meaningful in obstacles env)
  const trapSuffix = (path) => {
    if (currentEnv !== 1) return "";
    const n = countTrapsOnPath(path);
    return n > 0 ? ` <span style="color:#c0392b">☠ ${n} pasca${n>1?"e":""}</span>` : " ✓ bez pascí";
  };

  const trapNote = currentEnv === 1 && !algoTrapAware
    ? `<div style="margin-top:8px;padding:6px 8px;border-radius:6px;background:rgba(192,57,43,0.08);border:1px solid rgba(192,57,43,0.2);font-size:0.73rem;color:#c0392b">
        ☠ Klasické algoritmy nevedia o pasciach — červená čiara = cesta cez pascu. Zapni prepínač vyššie, aby videli pasce ako prekážky.
       </div>`
    : algoTrapAware
    ? `<div style="margin-top:8px;padding:6px 8px;border-radius:6px;background:rgba(28,122,60,0.08);border:1px solid rgba(28,122,60,0.2);font-size:0.73rem;color:#1c7a3c">
        Algoritmy teraz obchádzajú pasce ako steny.
       </div>`
    : "";

  document.getElementById("algo-results").innerHTML = `
    <div style="display:grid;grid-template-columns:auto 1fr;gap:4px 12px;align-items:baseline">
      <span style="color:#2a78d6;font-weight:600">BFS</span><span>${stepCount(algoPaths.bfs)} krokov · ${visitCount(algoVisited.bfs)} buniek${trapSuffix(algoPaths.bfs)}</span>
      <span style="color:#c07000;font-weight:600">DFS</span><span>${stepCount(algoPaths.dfs)} krokov · ${visitCount(algoVisited.dfs)} buniek${trapSuffix(algoPaths.dfs)}</span>
      <span style="color:#1c7a3c;font-weight:600">A*</span><span>${stepCount(algoPaths.astar)} krokov · ${visitCount(algoVisited.astar)} buniek${trapSuffix(algoPaths.astar)}</span>
      <span style="color:#7a1c6e;font-weight:600">RL</span><span>${stepCount(algoPaths.rl)} krokov ${hasCycle ? '⚠ slučka' : reachedGoal ? '✓ cieľ' : ''}${trapSuffix(algoPaths.rl)}</span>
    </div>
    <div style="margin-top:8px;font-size:0.72rem;color:var(--muted)">Tieňované bodky = prehľadané bunky algoritmov</div>
    ${trapNote}
  `;
}

async function runAllAlgos() {
  const btn = document.getElementById("btnRunAlgos");
  if (btn) { btn.disabled = true; btn.textContent = "⏳ Načítavam…"; }

  // Fetch policy for algoGoal into separate algoPolicy (don't touch global policyData)
  // Must use mode-specific checkpoint — /policy/{gx}/{gy} always uses _default_model (justright)
  try {
    // Get latest checkpoint for currentMode + currentEnv
    const cps = await fetch(`${API}/checkpoints/${envStr()}/${currentMode}`).then(r => r.json());
    const latest = cps.length > 0 ? Math.max(...cps) : null;
    if (latest !== null) {
      algoPolicy = await fetch(`${API}/policy/${envStr()}/${currentMode}/${algoGoal.x}/${algoGoal.y}/${latest}`)
        .then(r => r.json());
    } else {
      algoPolicy = {};
    }
  } catch { algoPolicy = {}; }

  const bfsResult   = runBFS(algoStart, algoGoal);
  const dfsResult   = runDFS(algoStart, algoGoal);
  const astarResult = runAStar(algoStart, algoGoal);
  const rlResult    = runRL(algoStart, algoGoal);

  algoPaths.bfs   = bfsResult.path;
  algoPaths.dfs   = dfsResult.path;
  algoPaths.astar = astarResult.path;
  algoPaths.rl    = rlResult.path;

  algoVisited.bfs   = bfsResult.visited;
  algoVisited.dfs   = dfsResult.visited;
  algoVisited.astar = astarResult.visited;

  // Compute max lengths for animation
  algoAnimMaxVisited = Math.max(
    (algoVisited.bfs   || []).length,
    (algoVisited.dfs   || []).length,
    (algoVisited.astar || []).length
  );
  algoAnimMaxPath = Math.max(
    (algoPaths.bfs   || []).length,
    (algoPaths.dfs   || []).length,
    (algoPaths.astar || []).length,
    (algoPaths.rl    || []).length
  );

  showAlgoResults();
  drawAlgoCanvas();

  if (btn) { btn.disabled = false; btn.textContent = "▶ Spustiť všetky"; }
  const animBtn = document.getElementById("btnAlgoAnimate");
  if (animBtn) animBtn.disabled = false;
}

// ── Full animation: sweep visited cells then draw paths ─
// Two phases:
//   Phase 0 (0..maxVisited-1): show explored cells up to frame index
//   Phase 1 (maxVisited..maxVisited+maxPath-1): show path steps
let algoAnimPhase = 0;  // 0=explore, 1=paths
let algoAnimFrame = 0;
let algoAnimMaxVisited = 0;
let algoAnimMaxPath = 0;

function stopAlgoAnim() {
  if (algoAnimTimer) { clearInterval(algoAnimTimer); algoAnimTimer = null; }
  algoAnimRunning = false;
  const btn = document.getElementById("btnAlgoAnimate");
  if (btn) btn.textContent = "▶ Animovať prieskum";
}

function drawAlgoFrame(visitedUpTo, pathUpTo) {
  if (!algoCtx) return;
  drawGrid(algoCtx);

  const showBfs   = document.getElementById("show-bfs")?.checked   ?? true;
  const showDfs   = document.getElementById("show-dfs")?.checked   ?? true;
  const showAstar = document.getElementById("show-astar")?.checked ?? true;
  const showRl    = document.getElementById("show-rl")?.checked    ?? true;

  // Visited cells — each algo gets a corner dot so overlapping cells show all 3 colors
  // BFS: top-left dot  |  DFS: top-right dot  |  A*: bottom-right dot
  const VISIT_CONFIGS = {
    bfs:   { ox: 0.18, oy: 0.18, r: 4.5 },  // top-left
    dfs:   { ox: 0.82, oy: 0.18, r: 4.5 },  // top-right
    astar: { ox: 0.82, oy: 0.82, r: 4.5 },  // bottom-right
  };

  const paintVisitedUpTo = (cells, color, upTo, cfg) => {
    if (!cells || !cfg) return;
    algoCtx.save();
    algoCtx.fillStyle = color + "b0"; // 69% opacity dot
    cells.slice(0, upTo).forEach(({ x, y }) => {
      const bx = x * CELL + cfg.ox * CELL;
      const by = canvasY(y) + cfg.oy * CELL;
      algoCtx.beginPath();
      algoCtx.arc(bx, by, cfg.r, 0, Math.PI * 2);
      algoCtx.fill();
    });
    algoCtx.restore();
  };

  if (showBfs)   paintVisitedUpTo(algoVisited.bfs,   ALGO_COLORS.bfs,   visitedUpTo, VISIT_CONFIGS.bfs);
  if (showDfs)   paintVisitedUpTo(algoVisited.dfs,   ALGO_COLORS.dfs,   visitedUpTo, VISIT_CONFIGS.dfs);
  if (showAstar) paintVisitedUpTo(algoVisited.astar, ALGO_COLORS.astar, visitedUpTo, VISIT_CONFIGS.astar);

  // Paths up to pathUpTo — segments through traps drawn in red
  const paintPathUpTo = (path, color, upTo) => {
    if (!path || path.length < 2 || upTo < 1) return;
    const end = Math.min(upTo + 1, path.length);
    const pts = path.slice(0, end);

    // Draw in segments: normal color vs trap-danger red
    // We split at trap entries so each segment is one color
    algoCtx.save();
    algoCtx.lineWidth   = 3;
    algoCtx.lineCap     = "round";
    algoCtx.lineJoin    = "round";
    algoCtx.globalAlpha = 0.9;

    let segStart = 0;
    const flushSegment = (endIdx, inTrapSeg) => {
      if (endIdx <= segStart) return;
      const seg = pts.slice(segStart, endIdx + 1);
      if (seg.length < 2) return;
      algoCtx.strokeStyle = inTrapSeg ? "#c0392b" : color;
      algoCtx.lineWidth   = inTrapSeg ? 4 : 3;
      algoCtx.beginPath();
      seg.forEach(({ x, y }, i) => {
        const cx2 = x * CELL + CELL / 2;
        const cy2 = canvasY(y) + CELL / 2;
        i === 0 ? algoCtx.moveTo(cx2, cy2) : algoCtx.lineTo(cx2, cy2);
      });
      algoCtx.stroke();
    };

    // Walk through points, grouping by whether each point is a trap
    let currentInTrap = isTrap(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      const nowInTrap = isTrap(pts[i].x, pts[i].y);
      if (nowInTrap !== currentInTrap) {
        flushSegment(i, currentInTrap);
        segStart = i;
        currentInTrap = nowInTrap;
      }
    }
    flushSegment(pts.length - 1, currentInTrap);

    // Draw skull icon on trap cells in path
    if (currentEnv === 1) {
      pts.forEach(({ x, y }) => {
        if (isTrap(x, y)) {
          algoCtx.font = "13px sans-serif";
          algoCtx.textAlign = "center";
          algoCtx.textBaseline = "middle";
          algoCtx.fillText("☠", x * CELL + CELL / 2, canvasY(y) + CELL / 2);
        }
      });
    }

    algoCtx.restore();
  };

  if (showBfs)   paintPathUpTo(algoPaths.bfs,   ALGO_COLORS.bfs,   pathUpTo);
  if (showDfs)   paintPathUpTo(algoPaths.dfs,   ALGO_COLORS.dfs,   pathUpTo);
  if (showAstar) paintPathUpTo(algoPaths.astar, ALGO_COLORS.astar, pathUpTo);

  // RL path + moving dot
  if (showRl) {
    paintPathUpTo(algoPaths.rl, ALGO_COLORS.rl, pathUpTo);
    if (algoPaths.rl && pathUpTo >= 0 && algoPaths.rl.length > 0) {
      const ptIdx = Math.min(pathUpTo, algoPaths.rl.length - 1);
      const pt = algoPaths.rl[ptIdx];
      if (pt) {
        algoCtx.save();
        algoCtx.fillStyle   = ALGO_COLORS.rl;
        algoCtx.strokeStyle = cssVar("--surface");
        algoCtx.lineWidth   = 2.5;
        algoCtx.beginPath();
        algoCtx.arc(pt.x * CELL + CELL / 2, canvasY(pt.y) + CELL / 2, 8, 0, Math.PI * 2);
        algoCtx.fill(); algoCtx.stroke();
        algoCtx.restore();
      }
    }
  }

  // Start / goal
  algoCtx.fillStyle = cssVar("--agent") + "33";
  algoCtx.fillRect(algoStart.x * CELL + 1, canvasY(algoStart.y) + 1, CELL - 2, CELL - 2);
  drawCellLabel(algoCtx, algoStart.x, algoStart.y, "S", cssVar("--agent"), 13);
  algoCtx.fillStyle = cssVar("--goal") + "33";
  algoCtx.fillRect(algoGoal.x * CELL + 1, canvasY(algoGoal.y) + 1, CELL - 2, CELL - 2);
  drawCellLabel(algoCtx, algoGoal.x, algoGoal.y, "G", cssVar("--goal"), 13);

  drawEnvOverlay(algoCtx);
}

function algoAnimTick() {
  algoAnimFrame++;
  const maxV = algoAnimMaxVisited;
  const maxP = algoAnimMaxPath;

  if (algoAnimFrame <= maxV) {
    // Phase 0: reveal visited cells
    drawAlgoFrame(algoAnimFrame, -1);
  } else {
    // Phase 1: reveal paths step by step
    const pathFrame = algoAnimFrame - maxV;
    if (pathFrame > maxP + 4) {
      // loop
      algoAnimFrame = 0;
      drawAlgoFrame(0, -1);
    } else {
      drawAlgoFrame(maxV, pathFrame);
    }
  }
}

if (algoCanvas) {
  algoCanvas.addEventListener("click", e => {
    const [gx, gy] = canvasCoords(e, algoCanvas);
    if (gx < 0) return;
    if (e.shiftKey) {
      algoGoal = { x: gx, y: gy };
      document.getElementById("algo-goal-label").textContent = `(${gx}, ${gy})`;
    } else {
      algoStart = { x: gx, y: gy };
      document.getElementById("algo-start-label").textContent = `(${gx}, ${gy})`;
    }
    algoPaths = { bfs: null, dfs: null, astar: null, rl: null };
    algoVisited = { bfs: [], dfs: [], astar: [] };
    drawAlgoCanvas();
  });

  algoCanvas.addEventListener("mousemove", e => {
    const [gx, gy] = canvasCoords(e, algoCanvas);
    document.getElementById("algoHoverInfo").textContent = gx >= 0
      ? `(${gx}, ${gy}) · Klik = štart · Shift + klik = cieľ`
      : "Kliknite na bunku pre nastavenie štartu · Shift + klik pre cieľ";
  });

  document.getElementById("btnRunAlgos")?.addEventListener("click", runAllAlgos);

  document.getElementById("btnAlgoAnimate")?.addEventListener("click", () => {
    if (algoAnimMaxVisited === 0) {
      // nothing run yet — run first then animate
      runAllAlgos().then(() => startAlgoAnim());
      return;
    }
    if (algoAnimRunning) { stopAlgoAnim(); }
    else { startAlgoAnim(); }
  });

  function startAlgoAnim() {
    algoAnimFrame = 0;
    algoAnimRunning = true;
    const btn = document.getElementById("btnAlgoAnimate");
    if (btn) btn.textContent = "⏸ Pauza";
    algoAnimTimer = setInterval(algoAnimTick, 40); // ~25fps — fast explore, slower path
  }

  document.getElementById("btnClearAlgos")?.addEventListener("click", () => {
    algoPaths   = { bfs: null, dfs: null, astar: null, rl: null };
    algoVisited = { bfs: [], dfs: [], astar: [] };
    document.getElementById("algo-results").innerHTML = "— stlač Spustiť —";
    ["bfs","dfs","astar","rl"].forEach(a => {
      document.getElementById(`algo-${a}-steps`).textContent = "—";
    });
    drawAlgoCanvas();
  });

  ["show-bfs","show-dfs","show-astar","show-rl"].forEach(id => {
    document.getElementById(id)?.addEventListener("change", drawAlgoCanvas);
  });

  document.getElementById("algo-trap-aware")?.addEventListener("change", e => {
    algoTrapAware = e.target.checked;
    // Re-run automatically if results already exist
    if (algoPaths.bfs || algoPaths.dfs || algoPaths.astar) runAllAlgos();
    else drawAlgoCanvas();
  });
}

// ═══════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════

// Local mode selectors for Value and Sim tabs
document.getElementById("value-mode-select")?.addEventListener("change", e => {
  currentMode = e.target.value;
  // sync policy tab selector
  const rw = document.getElementById("reward-mode");
  if (rw) rw.value = e.target.value;
  loadValueFunction();
});

document.getElementById("sim-mode-select")?.addEventListener("change", e => {
  currentMode = e.target.value;
  // sync policy tab selector too
  const rw = document.getElementById("reward-mode");
  if (rw) rw.value = e.target.value;
  // Re-fetch policy for current goal so sim uses right mode — simReset AFTER fetch completes
  fetchAndDrawPolicy(policyCtx, policyCanvas, goalX, goalY, null, true, () => {
    simReset(sim.x, sim.y);
  });
});

// ─── View mode toggle (šípky / V(s) / oboje) ──────────
function applyViewMode(mode) {
  polViewMode = mode;
  // Sync both toggles (policy tab + training tab)
  ["polViewToggle", "trainViewToggle"].forEach(groupId => {
    document.querySelectorAll(`#${groupId} .view-toggle-btn`).forEach(btn => {
      btn.classList.toggle("active", btn.dataset.view === mode);
    });
  });
  // Zobraz/skry colorbar na policy tab
  const cb = document.getElementById("pol-colorbar-row");
  if (cb) cb.style.display = (mode === "heatmap" || mode === "both") ? "" : "none";

  // Ak potrebujeme V(s) data a ešte ich nemáme, načítame
  if (mode !== "arrows" && Object.keys(valueData).length === 0) {
    loadValueFunction();
  } else {
    drawPolicyCanvas();
    drawTrainCanvas(trainCtx, trainPolicyData, trainHovX, trainHovY);
  }
}

document.querySelectorAll("#polViewToggle .view-toggle-btn, #trainViewToggle .view-toggle-btn").forEach(btn => {
  btn.addEventListener("click", () => applyViewMode(btn.dataset.view));
});

// ─── Environment selector (all tabs) ──────────────────
function applyEnv(envIdx) {
  currentEnv = envIdx;
  updateModelBadge();
  // Reset compare tab so it re-initializes for new env
  cmpInited = false;
  cmpCheckpoints = { too_dense: [], dense: [], justright: [], sparse: [] };
  cmpData.too_dense.rewardData = []; cmpData.dense.rewardData = []; cmpData.justright.rewardData = []; cmpData.sparse.rewardData = [];
  // Re-fetch data for new environment
  loadCheckpoints();
  loadRewards();
  fetchAndDrawPolicy(policyCtx, policyCanvas, goalX, goalY, null, true);
  loadValueFunction();
  // Redraw overlays immediately (walls/traps toggle)
  drawPolicyCanvas();
  drawTrainCanvas(trainCtx, trainPolicyData, trainHovX, trainHovY);
  drawValueCanvas();
  drawSimCanvas();
  if (algoCtx) drawAlgoCanvas();
  // Reset algo results — paths change with walls
  algoPaths   = { bfs: null, dfs: null, astar: null, rl: null };
  algoVisited = { bfs: [], dfs: [], astar: [] };
  const resEl = document.getElementById("algo-results");
  if (resEl) resEl.innerHTML = "— stlač Spustiť po zmene prostredia —";
}

document.querySelectorAll(".env-select-btn[data-env]").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".env-select-btn[data-env]").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    applyEnv(parseInt(btn.dataset.env));
  });
});

// Load checkpoints & rewards → triggers first policy draw
loadCheckpoints();
loadRewards();

// Initial policy fetch for page 1
fetchAndDrawPolicy(policyCtx, policyCanvas, goalX, goalY, null, true);
loadValueFunction();
simReset(agentX, agentY);

// Show initial model badge
updateModelBadge();

// Empty entropy sparkline on load
updateEntropyChart();
setAnimPhase(0, 1);

// ══════════════════════════════════════════════════════
// SCRIPT ADDITIONS — prilepi na KONIEC script.js
// ══════════════════════════════════════════════════════

// ─────────────────────────────────────────────────────
// 1. COLLAPSIBLE SECTIONS
// ─────────────────────────────────────────────────────
document.querySelectorAll('.collapsible-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const section = document.getElementById(btn.dataset.target);
    if (section) section.classList.toggle('collapsed');
  });
});

// ─────────────────────────────────────────────────────
// 2. NETWORK TAB — Forward Pass Demo (4→16→4)
// ─────────────────────────────────────────────────────
(function () {

/* ══════════════════════════════════════════════════════
   DETERMINISTICKÉ VÁHY — seed=42
   W1: [16×4], b1: [16]   (skrytá vrstva)
   V:  [4×16], c:  [4]    (výstupná — nahradené reálnymi logitmi)
══════════════════════════════════════════════════════ */
function seededRandom(seed) {
  let x = Math.sin(seed + 1) * 10000;
  return x - Math.floor(x);
}

function makeWeights(rows, cols, seedOffset) {
  const M = [];
  let s = seedOffset;
  for (let r = 0; r < rows; r++) {
    M.push([]);
    for (let c = 0; c < cols; c++) {
      // Xavier init: uniform [-sqrt(6/(in+out)), +sqrt(6/(in+out))]
      const limit = Math.sqrt(6 / (cols + rows));
      M[r].push((seededRandom(s++) * 2 - 1) * limit);
    }
  }
  return M;
}

function makeBias(size, seedOffset) {
  const b = [];
  for (let i = 0; i < size; i++) {
    b.push((seededRandom(seedOffset + i) * 2 - 1) * 0.05);
  }
  return b;
}

const SEED = 42;
const W1 = makeWeights(16, 4, SEED);       // [16×4]
const b1 = makeBias(16, SEED + 16 * 4);    // [16]
// V a c nie sú potrebné — výstupné logity berieme z reálneho modelu

/* ══════════════════════════════════════════════════════
   AKTIVAČNÉ FUNKCIE
══════════════════════════════════════════════════════ */
function silu(x) { return x / (1 + Math.exp(-x)); }

function softmax(arr) {
  const maxV = Math.max(...arr);
  const exps = arr.map(v => Math.exp(v - maxV));
  const sum  = exps.reduce((a, b) => a + b, 0);
  return exps.map(v => v / sum);
}

/* ══════════════════════════════════════════════════════
   STAV ANIMÁCIE
══════════════════════════════════════════════════════ */
let fpAnimTimer   = null;
let fpAnimPaused  = false;
let fpAnimStep    = 0;
// kroky: 0=vstup, 1-16=hidden neuróny, 17-20=output neuróny 0-3, 21=softmax
const FP_TOTAL_STEPS = 1 + 16 + 4 + 1; // 22

let fpObs      = [0, 0, 7/8, 7/8];
let fpLogits   = null;   // načítané z backendu
let fpHidden   = [];     // [16] computed
let fpProbs    = null;
let fpBestAct  = 0;
// deterministické váhy výstupnej vrstvy (fallback pre vizualizáciu krokov)
const V_VIZ = makeWeights(4, 16, SEED + 300);
const c_VIZ = makeBias(4, SEED + 400);

const SPEED_MS = [600, 400, 250, 120, 50]; // rýchlosti

function getSpeedMs() {
  const sl = document.getElementById('fpnet-speed');
  const v  = sl ? parseInt(sl.value) : 3;
  return SPEED_MS[Math.min(Math.max(v - 1, 0), 4)];
}

/* ══════════════════════════════════════════════════════
   CANVAS KRESLENIE
══════════════════════════════════════════════════════ */
const FP_CANVAS_H = 340;

function fpnetGetCanvas() { return document.getElementById('fpnetCanvas'); }

function fpnetInitCanvas() {
  const c = fpnetGetCanvas();
  if (!c) return;
  const w = c.parentElement.clientWidth - 24;
  c.width  = Math.max(w, 200);
  c.height = FP_CANVAS_H;
}

function fpnetDraw(activeHiddenUpTo, activeOutIdx) {
  // activeHiddenUpTo: -999=dim, 0-15=hidden neuróny 0..n lit, >=16=hidden all lit
  // activeOutIdx: undefined=všetky rovnaké, 0-3=práve počítaný output neurón
  const c = fpnetGetCanvas();
  if (!c) return;
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;

  const dark = document.documentElement.dataset.theme === 'dark' ||
    (!document.documentElement.dataset.theme &&
     window.matchMedia('(prefers-color-scheme: dark)').matches);

  const bg       = dark ? '#141824' : '#f7f9fc';
  const dimFill  = dark ? '#1e2434' : '#e8ecf5';
  const dimStroke= dark ? '#2d3550' : '#c8d0e0';
  const accBlue  = '#2a78d6';
  const accGreen = '#16a34a';
  const textCol  = dark ? '#8a9ab8' : '#6677aa';
  const inkCol   = dark ? '#c8d4ec' : '#2a3560';

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const padL = 18, padR = 18, padT = 32, padB = 28;
  const usableW = W - padL - padR;
  const usableH = H - padT - padB;
  const midY    = padT + usableH / 2;

  // ── Neuróny ────────────────────────────────────────────────────────────
  const N_IN  = 4;
  const N_H   = 16;
  const N_OUT = 4;

  const rIn  = Math.min(16, Math.max(10, usableH / (N_IN * 3.2)));
  const rH   = Math.min(12, Math.max(6,  usableH / (N_H  * 2.6)));
  const rOut = Math.min(16, Math.max(10, usableH / (N_OUT * 3.2)));

  const gapIn  = rIn  * 3.0;
  const gapH   = rH   * 2.4;
  const gapOut = rOut * 3.0;

  const hGridH = (N_H - 1) * gapH;

  // Horizontálne pozície — skrytá vrstva presne v strede
  const xIn   = padL + rIn;
  const xOut  = W - padR - rOut;
  const xH    = (xIn + xOut) / 2;   // presný stred

  function colY(n, gap, i) { return midY - (n - 1) * gap / 2 + i * gap; }

  const inYs  = Array.from({length: N_IN},  (_, i) => colY(N_IN,  gapIn,  i));
  const hYs   = Array.from({length: N_H},   (_, i) => colY(N_H,   gapH,   i));
  const outYs = Array.from({length: N_OUT}, (_, i) => colY(N_OUT, gapOut, i));

  // ── Spojenia In→H ──────────────────────────────────────────────────────
  for (let h = 0; h < N_H; h++) {
    const hLit = activeHiddenUpTo >= h;
    for (let inp = 0; inp < N_IN; inp++) {
      const w = W1[h][inp];
      const strength = Math.abs(w) / 0.5; // normalizácia
      ctx.beginPath();
      ctx.moveTo(xIn + rIn, inYs[inp]);
      ctx.lineTo(xH - rH, hYs[h]);
      if (hLit) {
        const alpha = 0.12 + strength * 0.45;
        ctx.strokeStyle = w > 0
          ? `rgba(42,120,214,${alpha})`
          : `rgba(200,60,80,${alpha})`;
        ctx.lineWidth = 0.8 + strength * 0.7;
      } else {
        ctx.strokeStyle = dark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.05)';
        ctx.lineWidth = 0.5;
      }
      ctx.stroke();
    }
  }

  // ── Spojenia H→Out ─────────────────────────────────────────────────────
  const outLit = activeHiddenUpTo >= N_H;
  for (let o = 0; o < N_OUT; o++) {
    for (let h = 0; h < N_H; h++) {
      ctx.beginPath();
      ctx.moveTo(xH + rH, hYs[h]);
      ctx.lineTo(xOut - rOut, outYs[o]);
      if (outLit) {
        ctx.strokeStyle = dark ? 'rgba(42,120,214,0.2)' : 'rgba(42,120,214,0.15)';
        ctx.lineWidth = 0.6;
      } else {
        ctx.strokeStyle = dark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.04)';
        ctx.lineWidth = 0.4;
      }
      ctx.stroke();
    }
  }

  // ── Input neuróny ──────────────────────────────────────────────────────
  const inLit = activeHiddenUpTo >= 0;
  for (let i = 0; i < N_IN; i++) {
    const val = fpObs[i] || 0;
    const lit = inLit;
    ctx.save();
    if (lit) { ctx.shadowColor = accBlue; ctx.shadowBlur = 8; }
    ctx.fillStyle   = lit ? `rgba(42,120,214,${0.2 + val * 0.7})` : dimFill;
    ctx.strokeStyle = lit ? accBlue : dimStroke;
    ctx.lineWidth   = lit ? 2 : 1;
    ctx.beginPath(); ctx.arc(xIn, inYs[i], rIn, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
    // hodnota
    ctx.fillStyle = lit ? (dark ? '#a0c0ff' : '#1a5fc8') : textCol;
    ctx.font = `${Math.max(8, rIn * 0.7)}px monospace`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(val.toFixed(2), xIn, inYs[i]);
  }

  // ── Hidden neuróny ─────────────────────────────────────────────────────
  for (let h = 0; h < N_H; h++) {
    const hVal = fpHidden[h] !== undefined ? fpHidden[h] : 0;
    const hLit = activeHiddenUpTo > h;
    const hActive = activeHiddenUpTo === h; // práve sa počíta

    ctx.save();
    if (hLit || hActive) {
      ctx.shadowColor = accBlue;
      ctx.shadowBlur  = hActive ? 14 : 5;
    }
    const alpha = hLit ? Math.min(0.9, 0.15 + Math.abs(hVal) * 0.7) : (hActive ? 0.4 : 0.03);
    ctx.fillStyle   = (hLit || hActive) ? `rgba(42,120,214,${alpha})` : dimFill;
    ctx.strokeStyle = hActive ? '#f0b429' : (hLit ? accBlue : dimStroke);
    ctx.lineWidth   = hActive ? 2.5 : (hLit ? 1.5 : 0.8);
    ctx.beginPath(); ctx.arc(xH, hYs[h], rH, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
    if (hLit) {
      ctx.fillStyle = dark ? '#90b8f8' : '#1a4fc0';
      ctx.font = `${Math.max(7, rH * 0.7)}px monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(hVal.toFixed(2), xH, hYs[h]);
    }
  }

  // ── Output neuróny ─────────────────────────────────────────────────────
  const ACTION_NAMES = ['↑','↓','←','→'];
  const hasOutIdx = activeOutIdx !== undefined && activeOutIdx !== null;
  for (let o = 0; o < N_OUT; o++) {
    const oActive = hasOutIdx && o === activeOutIdx;        // práve počítaný
    const oDone   = hasOutIdx && o < activeOutIdx;          // už hotový
    const oLit    = outLit && fpLogits !== null && !hasOutIdx; // step 21+ bez výberu
    const isBest  = oLit && o === fpBestAct;
    ctx.save();
    if (oActive)     { ctx.shadowColor = '#f0b429'; ctx.shadowBlur = 14; }
    else if (isBest) { ctx.shadowColor = accGreen;  ctx.shadowBlur = 12; }
    else if (oLit || oDone) { ctx.shadowColor = accBlue; ctx.shadowBlur = 5; }
    const prob = (oLit && fpProbs) ? fpProbs[o] : 0;
    ctx.fillStyle   = oActive  ? 'rgba(240,180,40,0.5)'
                    : isBest   ? 'rgba(22,163,74,0.6)'
                    : oDone    ? 'rgba(42,120,214,0.25)'
                    : oLit     ? `rgba(42,120,214,${0.1 + prob * 0.6})`
                    : dimFill;
    ctx.strokeStyle = oActive  ? '#f0b429'
                    : isBest   ? accGreen
                    : (oLit || oDone) ? accBlue
                    : dimStroke;
    ctx.lineWidth   = oActive ? 2.5 : (isBest ? 2.5 : ((oLit || oDone) ? 1.5 : 0.8));
    ctx.beginPath(); ctx.arc(xOut, outYs[o], rOut, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();

    // Text — pri výstupných neutrónoch zobraz logit ak vieme
    const showLogit = (oDone || (oLit && fpLogits)) && fpLogits;
    ctx.fillStyle = oActive ? '#c86800'
                  : isBest  ? '#fff'
                  : (oLit || oDone) ? (dark ? '#a0c0ff' : '#1a5fc8')
                  : textCol;
    if (showLogit) {
      ctx.font = `bold ${Math.max(7, rOut * 0.55)}px monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(fpLogits[o].toFixed(1), xOut, outYs[o]);
    } else {
      ctx.font = `bold ${Math.max(9, rOut * 0.75)}px sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(ACTION_NAMES[o], xOut, outYs[o]);
    }
  }

  // ── Šípka H→konkrétny Out neurón (kroky 17-20) ────────────────────────
  if (hasOutIdx) {
    const ax1 = xH + rH + 5;
    const ax2 = xOut - rOut - 5;
    const ay1 = midY;
    const ay2 = outYs[activeOutIdx];
    ctx.strokeStyle = '#f0b429'; ctx.lineWidth = 1.5; ctx.setLineDash([4,4]);
    ctx.beginPath(); ctx.moveTo(ax1, ay1); ctx.lineTo(ax2 - 7, ay2); ctx.stroke();
    ctx.setLineDash([]);
    // šípka
    const angle = Math.atan2(ay2 - ay1, ax2 - ax1);
    ctx.fillStyle = '#f0b429';
    ctx.beginPath();
    ctx.moveTo(ax2, ay2);
    ctx.lineTo(ax2 - 9 * Math.cos(angle - 0.4), ay2 - 9 * Math.sin(angle - 0.4));
    ctx.lineTo(ax2 - 9 * Math.cos(angle + 0.4), ay2 - 9 * Math.sin(angle + 0.4));
    ctx.closePath(); ctx.fill();
  }

  // ── Popisky vrstiev ────────────────────────────────────────────────────
  ctx.font = `600 ${Math.max(9,11)}px sans-serif`;
  ctx.textAlign = 'center';

  ctx.fillStyle = inLit ? accBlue : textCol;
  ctx.fillText('Vstup (4)', xIn, padT - 12);

  ctx.fillStyle = activeHiddenUpTo >= 0 ? accBlue : textCol;
  ctx.fillText('Skrytá (16)', xH, padT - 12);

  ctx.fillStyle = outLit ? (fpProbs ? accGreen : accBlue) : textCol;
  ctx.fillText('Výstup (4)', xOut, padT - 12);

  // ── Pohyblivá šípka In→H (len počas hidden fázy) ──────────────────────
  if (!hasOutIdx && activeHiddenUpTo >= 0 && activeHiddenUpTo < N_H) {
    const ax1 = xIn + rIn + 5;
    const ax2 = xH - rH - 5;
    const ay  = midY;
    ctx.strokeStyle = '#f0b429'; ctx.lineWidth = 2; ctx.setLineDash([5,4]);
    ctx.beginPath(); ctx.moveTo(ax1, ay); ctx.lineTo(ax2 - 8, ay); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#f0b429';
    ctx.beginPath();
    ctx.moveTo(ax2, ay); ctx.lineTo(ax2 - 9, ay - 5); ctx.lineTo(ax2 - 9, ay + 5);
    ctx.closePath(); ctx.fill();
  } else if (!hasOutIdx && outLit) {
    // H→Out globálna šípka (step 21 = softmax)
    const ax1 = xH + rH + 5;
    const ax2 = xOut - rOut - 5;
    const ay  = midY;
    ctx.strokeStyle = accGreen; ctx.lineWidth = 2; ctx.setLineDash([5,4]);
    ctx.beginPath(); ctx.moveTo(ax1, ay); ctx.lineTo(ax2 - 8, ay); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = accGreen;
    ctx.beginPath();
    ctx.moveTo(ax2, ay); ctx.lineTo(ax2 - 9, ay - 5); ctx.lineTo(ax2 - 9, ay + 5);
    ctx.closePath(); ctx.fill();
  }
}

/* ══════════════════════════════════════════════════════
   UI RENDER — bočné karty
══════════════════════════════════════════════════════ */
function fpnetSetCardState(id, state) {
  // state: 'idle' | 'active' | 'done'
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove('fpnet-active', 'fpnet-done');
  if (state === 'active') { el.classList.add('fpnet-active'); el.style.opacity = '1'; }
  else if (state === 'done') { el.classList.add('fpnet-done'); el.style.opacity = '1'; }
  else { el.style.opacity = '0.45'; }
}

function fpnetRenderInputCard() {
  const el = document.getElementById('fpnet-input-rows');
  if (!el) return;
  const names = ['Agent X/8', 'Agent Y/8', 'Cieľ X/8', 'Cieľ Y/8'];
  el.innerHTML = fpObs.map((v, i) => `
    <div class="fpnet-bar-row">
      <span class="fpnet-label">${names[i]}</span>
      <div class="fpnet-bar-wrap"><div class="fpnet-bar" style="width:${Math.abs(v)*100}%"></div></div>
      <span class="fpnet-val">${v.toFixed(3)}</span>
    </div>`).join('');
}

function fpnetRenderHiddenCell(idx) {
  const grid = document.getElementById('fpnet-hidden-grid');
  if (!grid) return;
  const cells = grid.children;
  if (cells[idx]) {
    const v = fpHidden[idx];
    const pct = Math.min(1, Math.max(0, (v + 1) / 2));
    const cell = cells[idx];
    cell.classList.remove('active', 'done');
    cell.classList.add('done');
    cell.style.background = `rgba(42,120,214,${0.15 + pct * 0.65})`;
    cell.style.color = '#fff';
    cell.style.borderColor = '#2a78d6';
    cell.textContent = v.toFixed(2);
  }
}

function fpnetInitHiddenGrid() {
  const grid = document.getElementById('fpnet-hidden-grid');
  if (!grid) return;
  grid.innerHTML = '';
  for (let i = 0; i < 16; i++) {
    const cell = document.createElement('div');
    cell.className = 'fpnet-neuron-cell';
    cell.textContent = 'h' + i;
    grid.appendChild(cell);
  }
}

function fpnetMarkHiddenActive(idx) {
  const grid = document.getElementById('fpnet-hidden-grid');
  if (!grid) return;
  const cells = grid.children;
  if (cells[idx]) {
    cells[idx].classList.add('active');
    cells[idx].style.background = 'rgba(240,180,40,0.5)';
    cells[idx].style.color = '#fff';
    cells[idx].style.borderColor = '#f0b429';
  }
}

function fpnetShowHiddenFormula(idx) {
  const el = document.getElementById('fpnet-hidden-formula');
  const pr = document.getElementById('fpnet-hidden-progress');
  if (!el) return;
  const dot = W1[idx].map((w, i) => `${w.toFixed(3)}·${fpObs[i].toFixed(3)}`).join(' + ');
  const preAct = W1[idx].reduce((s, w, i) => s + w * fpObs[i], 0) + b1[idx];
  const act    = silu(preAct);
  el.style.display = 'block';
  el.innerHTML =
    `<b>h[${idx}]</b> = SiLU(${dot}<br>` +
    `&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;+ b[${idx}])<br>` +
    `= SiLU(${preAct.toFixed(4)}) = <b style="color:var(--accent)">${act.toFixed(4)}</b>`;
  if (pr) pr.textContent = `Neurón ${idx + 1} / 16`;
}

// Zobraz výstupné neuróny postupne — upTo = počet hotových (0-4)
function fpnetRenderOutputCard(logits, upTo, activeIdx) {
  const el = document.getElementById('fpnet-output-rows');
  if (!el) return;
  const names = ['↑ Hore', '↓ Dole', '← Vľavo', '→ Vpravo'];
  const maxL = logits ? Math.max(...logits) : 0;
  const minL = logits ? Math.min(...logits) : 0;
  const rng  = Math.max(0.01, maxL - minL);
  const count = (upTo !== undefined) ? upTo : (logits ? 4 : 0);

  let html = '';
  for (let i = 0; i < 4; i++) {
    if (i < count && logits) {
      const l = logits[i];
      const isBest = (count === 4) && i === fpBestAct;
      html += `<div class="fpnet-bar-row${isBest ? ' best' : ''}">
        <span class="fpnet-label">${names[i]}${isBest ? ' ✓' : ''}</span>
        <div class="fpnet-bar-wrap"><div class="fpnet-bar" style="width:${((l - minL) / rng * 100).toFixed(1)}%"></div></div>
        <span class="fpnet-val">${l.toFixed(3)}</span>
      </div>`;
    } else if (i === activeIdx) {
      // práve sa počíta — zvýrazniť
      html += `<div class="fpnet-bar-row" style="opacity:1">
        <span class="fpnet-label" style="color:var(--accent2)">${names[i]} ←</span>
        <div class="fpnet-bar-wrap"><div class="fpnet-bar" style="width:0%;background:var(--accent2)"></div></div>
        <span class="fpnet-val" style="color:var(--accent2)">…</span>
      </div>`;
    } else {
      html += `<div class="fpnet-bar-row" style="opacity:0.3">
        <span class="fpnet-label">${names[i]}</span>
        <div class="fpnet-bar-wrap"></div>
        <span class="fpnet-val">—</span>
      </div>`;
    }
  }
  el.innerHTML = html;
}

// Zobraz vzorec pre jeden výstupný neurón
function fpnetShowOutputFormula(idx, logit) {
  const el = document.getElementById('fpnet-output-formula');
  const pr = document.getElementById('fpnet-output-progress');
  if (!el) return;
  // Prvé 4 váhy z V_VIZ[idx], potom '+ …' (len ilustračne — reálne logity z backendu)
  const dot = V_VIZ[idx].slice(0, 4).map((w, i) => `${w.toFixed(2)}·${(fpHidden[i] || 0).toFixed(2)}`).join(' + ') + ' + …';
  el.style.display = 'block';
  el.innerHTML =
    `<b style="color:var(--accent2)">logit[${idx}]</b> = V[${idx}]·<b>h</b> + c[${idx}]<br>` +
    `≈ ${dot}<br>` +
    `= <b style="color:var(--accent)">${logit !== null ? logit.toFixed(4) : '…'}</b>`;
  if (pr) pr.textContent = `Neurón ${idx + 1} / 4`;
}

function fpnetRenderSoftmaxCard(probs) {
  const el = document.getElementById('fpnet-softmax-rows');
  if (!el || !probs) return;
  const names = ['↑ Hore', '↓ Dole', '← Vľavo', '→ Vpravo'];
  el.innerHTML = probs.map((p, i) => `
    <div class="fpnet-bar-row${i === fpBestAct ? ' best' : ''}">
      <span class="fpnet-label">${names[i]}</span>
      <div class="fpnet-bar-wrap">
        <div class="fpnet-bar" style="width:${(p * 100).toFixed(1)}%"></div>
      </div>
      <span class="fpnet-val">${(p * 100).toFixed(1)}%</span>
      <span class="fpnet-prob">${i === fpBestAct ? '✓' : ''}</span>
    </div>`).join('');

  const dec = document.getElementById('fpnet-decision');
  if (dec) {
    const actName = ['↑ Hore', '↓ Dole', '← Vľavo', '→ Vpravo'][fpBestAct];
    dec.style.display = 'block';
    dec.style.color = 'var(--good, #006300)';
    dec.innerHTML = `Zvolená akcia: <b>${actName}</b> — ${(probs[fpBestAct]*100).toFixed(1)}%`;
  }
}

function fpnetUpdateObsDisplay() {
  const el = document.getElementById('fpnet-obs-display');
  if (el) el.textContent = fpObs.map(v => v.toFixed(3)).join(', ');
}

function fpnetUpdateStatus(txt) {
  const el = document.getElementById('fpnet-status');
  if (el) el.textContent = txt;
}

function fpnetUpdateProgress(step) {
  const bar = document.getElementById('fpnet-progress-bar');
  const wrap = document.getElementById('fpnet-progress-bar-wrap');
  if (wrap) wrap.style.display = 'block';
  if (bar) bar.style.width = `${(step / (FP_TOTAL_STEPS - 1) * 100).toFixed(1)}%`;
  const lbl = document.getElementById('fpnet-step-label');
  if (lbl) lbl.textContent = `${step} / ${FP_TOTAL_STEPS - 1}`;
}

/* ══════════════════════════════════════════════════════
   ANIMÁCIA
══════════════════════════════════════════════════════ */
function fpnetComputeHidden() {
  fpHidden = [];
  for (let h = 0; h < 16; h++) {
    let pre = b1[h];
    for (let i = 0; i < 4; i++) pre += W1[h][i] * fpObs[i];
    fpHidden.push(silu(pre));
  }
}

function fpnetStepRun(step) {
  fpAnimStep = step;
  fpnetUpdateProgress(step);

  if (step === 0) {
    // Krok 0: Vstup
    fpnetSetCardState('fpnet-card-input', 'active');
    fpnetSetCardState('fpnet-card-hidden', 'idle');
    fpnetSetCardState('fpnet-card-output', 'idle');
    fpnetSetCardState('fpnet-card-softmax', 'idle');
    fpnetRenderInputCard();
    fpnetInitHiddenGrid();
    const formula = document.getElementById('fpnet-hidden-formula');
    if (formula) formula.style.display = 'none';
    const dec = document.getElementById('fpnet-decision');
    if (dec) dec.style.display = 'none';
    const pr = document.getElementById('fpnet-hidden-progress');
    if (pr) pr.textContent = '';
    document.getElementById('fpnet-output-rows') && (document.getElementById('fpnet-output-rows').innerHTML = '');
    document.getElementById('fpnet-softmax-rows') && (document.getElementById('fpnet-softmax-rows').innerHTML = '');
    fpnetUpdateStatus('Vstupný vektor obs');
    fpnetDraw(-1 + 1); // inYs lit

  } else if (step >= 1 && step <= 16) {
    // Kroky 1-16: Skrytá vrstva, neurón po neuróne
    const h = step - 1;
    if (step === 1) {
      fpnetSetCardState('fpnet-card-input', 'done');
      fpnetSetCardState('fpnet-card-hidden', 'active');
    }
    fpnetMarkHiddenActive(h);
    fpnetShowHiddenFormula(h);
    fpnetComputeHidden();
    // Vyrenderuj všetky hotové
    for (let i = 0; i < h; i++) fpnetRenderHiddenCell(i);
    // Aktuálny
    fpnetRenderHiddenCell(h);
    fpnetUpdateStatus(`Skrytá vrstva — neurón ${h + 1}/16`);
    fpnetDraw(h);

  } else if (step >= 17 && step <= 20) {
    // Kroky 17-20: Výstupné neuróny jeden po jednom
    const outIdx = step - 17; // 0,1,2,3
    if (step === 17) {
      fpnetSetCardState('fpnet-card-hidden', 'done');
      fpnetSetCardState('fpnet-card-output', 'active');
      const pr = document.getElementById('fpnet-hidden-progress');
      if (pr) pr.textContent = 'Všetky neuróny vypočítané ✓';
    }
    // Logit pre aktuálny neurón (z reálnych logitov alebo fallback)
    const logitNow = fpLogits ? fpLogits[outIdx] : null;
    // Zobraz vzorec
    fpnetShowOutputFormula(outIdx, logitNow);
    // Zobraz tabuľku výstupov — hotové až po outIdx
    fpnetRenderOutputCard(fpLogits, outIdx, outIdx);
    fpnetUpdateStatus(`Výstupný neurón ${outIdx + 1}/4`);
    // Canvas: všetky hidden lit, aktuálny output neuron zvýraznený, predchádzajúce hotové
    fpnetDraw(16, outIdx);

  } else if (step === 21) {
    // Krok 21: Softmax → akcia
    fpnetSetCardState('fpnet-card-output', 'done');
    fpnetSetCardState('fpnet-card-softmax', 'active');
    const outFormula = document.getElementById('fpnet-output-formula');
    if (outFormula) outFormula.style.display = 'none';
    const outPr = document.getElementById('fpnet-output-progress');
    if (outPr) outPr.textContent = 'Všetky logity vypočítané ✓';
    if (fpLogits) {
      fpProbs   = softmax(fpLogits);
      fpBestAct = fpProbs.indexOf(Math.max(...fpProbs));
      fpnetRenderOutputCard(fpLogits, 4, undefined); // všetky hotové
      fpnetRenderSoftmaxCard(fpProbs);
    }
    fpnetUpdateStatus('Hotovo! Akcia zvolená.');
    fpnetDraw(16); // plne lit, bez activeOutIdx

    // Dokončenie
    setTimeout(() => {
      fpnetSetCardState('fpnet-card-softmax', 'done');
      const bar = document.getElementById('fpnet-progress-bar');
      if (bar) bar.style.width = '100%';
      const runBtn = document.getElementById('fpnet-btn-run');
      if (runBtn) { runBtn.textContent = '▶ Spustiť'; runBtn.dataset.state = 'idle'; }
      fpAnimPaused = false;
    }, 400);
  }
}

function fpnetReset() {
  if (fpAnimTimer) { clearInterval(fpAnimTimer); fpAnimTimer = null; }
  fpAnimStep = 0;
  fpHidden   = [];
  fpProbs    = null;

  fpnetSetCardState('fpnet-card-input',   'idle');
  fpnetSetCardState('fpnet-card-hidden',  'idle');
  fpnetSetCardState('fpnet-card-output',  'idle');
  fpnetSetCardState('fpnet-card-softmax', 'idle');

  fpnetInitHiddenGrid();
  const formula = document.getElementById('fpnet-hidden-formula');
  if (formula) { formula.style.display = 'none'; formula.innerHTML = ''; }
  const pr = document.getElementById('fpnet-hidden-progress');
  if (pr) pr.textContent = '';
  const outFormula = document.getElementById('fpnet-output-formula');
  if (outFormula) { outFormula.style.display = 'none'; outFormula.innerHTML = ''; }
  const outPr = document.getElementById('fpnet-output-progress');
  if (outPr) outPr.textContent = '';
  const dec = document.getElementById('fpnet-decision');
  if (dec) dec.style.display = 'none';
  const wrap = document.getElementById('fpnet-progress-bar-wrap');
  if (wrap) wrap.style.display = 'none';
  const bar = document.getElementById('fpnet-progress-bar');
  if (bar) bar.style.width = '0%';
  const lbl = document.getElementById('fpnet-step-label');
  if (lbl) lbl.textContent = '';
  const od = document.getElementById('fpnet-output-rows');
  if (od) od.innerHTML = '';
  const sd = document.getElementById('fpnet-softmax-rows');
  if (sd) sd.innerHTML = '';

  fpAnimPaused = false;
  const runBtn = document.getElementById('fpnet-btn-run');
  if (runBtn) { runBtn.textContent = '▶ Spustiť'; runBtn.dataset.state = 'idle'; }

  fpnetUpdateStatus('Stlačte Spustiť');
  fpnetDraw(null); // all dim
}

function fpnetDraw_allDim() {
  const c = fpnetGetCanvas();
  if (!c) return;
  // Just draw with activeHiddenUpTo = null (dim everything)
  fpnetDraw(-999);
}

function fpnetStartTimer() {
  if (fpAnimTimer) return;
  const ms = getSpeedMs();
  fpAnimTimer = setInterval(() => {
    fpAnimStep++;
    if (fpAnimStep > FP_TOTAL_STEPS - 1) {
      clearInterval(fpAnimTimer); fpAnimTimer = null; return;
    }
    fpnetStepRun(fpAnimStep);
  }, ms);
}

function fpnetRun() {
  const runBtn = document.getElementById('fpnet-btn-run');

  // Ak beží — pauzuj
  if (fpAnimTimer && !fpAnimPaused) {
    clearInterval(fpAnimTimer); fpAnimTimer = null;
    fpAnimPaused = true;
    if (runBtn) { runBtn.textContent = '▶ Pokračovať'; runBtn.dataset.state = 'paused'; }
    return;
  }

  // Ak je pauzovaný — pokračuj
  if (fpAnimPaused) {
    fpAnimPaused = false;
    if (runBtn) { runBtn.textContent = '⏸ Pauza'; runBtn.dataset.state = 'running'; }
    fpnetStartTimer();
    return;
  }

  // Nový štart
  fpAnimPaused = false;
  fpnetReadInputs();

  const ax = parseInt(document.getElementById('fpnet-ax').value) || 0;
  const ay = parseInt(document.getElementById('fpnet-ay').value) || 0;
  const gx = parseInt(document.getElementById('fpnet-gx').value) || 7;
  const gy = parseInt(document.getElementById('fpnet-gy').value) || 7;

  fpLogits  = null;
  fpProbs   = null;
  fpBestAct = 0;

  fpAnimStep = 0;
  fpnetStepRun(0);

  if (runBtn) { runBtn.textContent = '⏸ Pauza'; runBtn.dataset.state = 'running'; }

  fpnetStartTimer();

  // Fetch logits v pozadí
  fetch(`${API}/policy_logits/simple/justright/${ax}/${ay}/${gx}/${gy}`)
    .then(r => r.json())
    .then(data => {
      if (data.logits) {
        fpLogits  = data.logits;
        fpProbs   = softmax(fpLogits);
        fpBestAct = fpProbs.indexOf(Math.max(...fpProbs));
        // Ak sme už na krokoch 17-21, refresh
        if (fpAnimStep >= 17) {
          const outDone = Math.min(4, fpAnimStep - 17);
          const outActive = fpAnimStep <= 20 ? fpAnimStep - 17 : undefined;
          fpnetRenderOutputCard(fpLogits, outDone, outActive);
          if (fpAnimStep >= 21) fpnetRenderSoftmaxCard(fpProbs);
        }
      }
    })
    .catch(() => {
      // Fallback — deterministické váhy
      if (!fpLogits && fpHidden.length === 16) {
        fpLogits = Array.from({length: 4}, (_, o) => {
          let s = c_VIZ[o];
          for (let h = 0; h < 16; h++) s += V_VIZ[o][h] * (fpHidden[h] || 0);
          return s;
        });
        fpProbs   = softmax(fpLogits);
        fpBestAct = fpProbs.indexOf(Math.max(...fpProbs));
      }
    });
}

function fpnetReadInputs() {
  const ax = Math.min(7, Math.max(0, parseInt(document.getElementById('fpnet-ax').value) || 0));
  const ay = Math.min(7, Math.max(0, parseInt(document.getElementById('fpnet-ay').value) || 0));
  const gx = Math.min(7, Math.max(0, parseInt(document.getElementById('fpnet-gx').value) || 7));
  const gy = Math.min(7, Math.max(0, parseInt(document.getElementById('fpnet-gy').value) || 7));
  fpObs = [ax / 8, ay / 8, gx / 8, gy / 8];
  fpnetUpdateObsDisplay();
}

function fpnetManualStep() {
  if (fpAnimTimer) { clearInterval(fpAnimTimer); fpAnimTimer = null; }
  if (fpAnimStep === 0 && !document.getElementById('fpnet-card-input').classList.contains('fpnet-active')) {
    // Ešte nespustené — inicializuj
    fpnetReadInputs();
    fpLogits = null; fpProbs = null; fpBestAct = 0;
    // Fetch logits
    const ax = parseInt(document.getElementById('fpnet-ax').value) || 0;
    const ay = parseInt(document.getElementById('fpnet-ay').value) || 0;
    const gx = parseInt(document.getElementById('fpnet-gx').value) || 7;
    const gy = parseInt(document.getElementById('fpnet-gy').value) || 7;
    fetch(`${API}/policy_logits/simple/justright/${ax}/${ay}/${gx}/${gy}`)
      .then(r => r.json()).then(data => {
        if (data.logits) { fpLogits = data.logits; fpProbs = softmax(fpLogits); fpBestAct = fpProbs.indexOf(Math.max(...fpProbs)); }
      }).catch(() => {});
  }
  const maxStep = FP_TOTAL_STEPS - 1;
  if (fpAnimStep <= maxStep) {
    fpnetStepRun(fpAnimStep);
    fpAnimStep = Math.min(maxStep, fpAnimStep + 1);
  }
  // Tlačidlo zostáva na ▶ Spustiť / ▶ Pokračovať — manuálny krok = vždy pauzovaný
  fpAnimPaused = true;
  const runBtn = document.getElementById('fpnet-btn-run');
  if (runBtn && fpAnimStep > 0 && fpAnimStep <= maxStep) {
    runBtn.textContent = '▶ Pokračovať'; runBtn.dataset.state = 'paused';
  }
}

/* ══════════════════════════════════════════════════════
   INICIALIZÁCIA
══════════════════════════════════════════════════════ */
function fpnetInit() {
  fpnetInitCanvas();
  fpnetInitHiddenGrid();
  fpnetUpdateObsDisplay();
  fpnetDraw(-999); // všetko tmavé

  // Tlačidlá
  const btnRun   = document.getElementById('fpnet-btn-run');
  const btnStep  = document.getElementById('fpnet-btn-step');
  const btnReset = document.getElementById('fpnet-btn-reset');

  if (btnRun)   btnRun.addEventListener('click',   fpnetRun);
  if (btnStep)  btnStep.addEventListener('click',  fpnetManualStep);
  if (btnReset) btnReset.addEventListener('click', () => {
    fpnetReset();
    fpnetDraw(-999);
  });

  // Rýchlosť
  const speedSl = document.getElementById('fpnet-speed');
  const speedLbl = document.getElementById('fpnet-speed-label');
  const SPEED_LABELS = ['Veľmi pomaly', 'Pomaly', 'Stredná', 'Rýchlo', 'Veľmi rýchlo'];
  if (speedSl && speedLbl) {
    speedLbl.textContent = SPEED_LABELS[parseInt(speedSl.value) - 1];
    speedSl.addEventListener('input', () => {
      speedLbl.textContent = SPEED_LABELS[parseInt(speedSl.value) - 1];
    });
  }

  // Vstupy
  ['fpnet-ax','fpnet-ay','fpnet-gx','fpnet-gy'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', () => {
      fpnetReadInputs();
      if (fpAnimTimer) return; // neresetuj počas animácie
      fpnetReset();
      fpnetDraw(-999);
    });
  });

  // Sync so global agentX/Y, goalX/Y
  try {
    const axEl = document.getElementById('fpnet-ax');
    const ayEl = document.getElementById('fpnet-ay');
    const gxEl = document.getElementById('fpnet-gx');
    const gyEl = document.getElementById('fpnet-gy');
    if (axEl && typeof agentX !== 'undefined') axEl.value = agentX;
    if (ayEl && typeof agentY !== 'undefined') ayEl.value = agentY;
    if (gxEl && typeof goalX  !== 'undefined') gxEl.value = goalX;
    if (gyEl && typeof goalY  !== 'undefined') gyEl.value = goalY;
    fpnetReadInputs();
  } catch(e) {}
}

// Spusti pri prechode na tab
document.querySelectorAll('.page-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    if (tab.dataset.page === 'network') {
      setTimeout(() => {
        fpnetInit();
      }, 60);
    }
  });
});

window.addEventListener('resize', () => {
  const netPanel = document.getElementById('page-network');
  if (netPanel && netPanel.classList.contains('active')) {
    fpnetInitCanvas();
    if (fpAnimStep > 0) fpnetDraw(fpAnimStep - 1);
    else fpnetDraw(-999);
  }
});

})(); // end IIFE

// Zachované pre spätnú kompatibilitu (iné tabuly môžu volať tieto funkcie)
function initNetCanvas()  {}
function resizeNetCanvas() {}
function drawNetPolicyGrid() {}

const netPolicyCanvas  = null; // bol odstránený z HTML


// ─────────────────────────────────────────────────────
// 3. TOO_DENSE FIX in simStep
// MANUÁLNA ZMENA — nájdi v script.js funkciu simStep()
// a za tento blok:
//
//   } else if (currentMode === "justright") {
//     rew += -0.01;
//   }
//   // sparse: no step reward
//
// pridaj:
//
//   } else if (currentMode === "too_dense") {
//     rew += 0.5;
//   }
//
// (pred riadok: // sparse: no step reward)
// ─────────────────────────────────────────────────────


/* ═══════════════════════════════════════════════════════
   BLIND AGENT MODULE
   Fog-of-war vizualizácia + LSTM pamäť
═══════════════════════════════════════════════════════ */

(function () {
  // ── Konštanty ──────────────────────────────────────
  const DIR_NAMES  = ["↑ Hore", "↓ Dole", "← Vľavo", "→ Vpravo"];
  const DIR_COLORS = ["#2a78d6","#e67e22","#8e44ad","#16a34a"];
  const OBS_LABELS = ["kraj","stena","pasca","cieľ"];
  const OBS_COLORS = ["#2a78d6","#c07000","#c0392b","#16a34a"];

  // ── Stav ────────────────────────────────────────────
  let blindCanvas, blindCtx;
  let blindPath     = [];   // celá cesta zo servera
  let blindStep     = 0;    // aktuálny krok animácie
  let blindTimer    = null;
  let blindRunning  = false;
  let blindAX = 0, blindAY = 0;
  let blindGX = 7, blindGY = 7;
  let blindInitDone = false;
  let blindRewardChart = null;
  let blindHNormChart  = null;
  let blindEnv = "obstacles";

  // Checkpoint (tréningová fáza) stav
  let blindCkpts    = [];   // zoznam dostupných krokov tréningu [10000, 50000, ...]
  let blindCkptIdx  = 0;   // index do blindCkpts = aktuálna tréningová fáza
  let blindCkptPath = [];  // simulovaná cesta pre aktuálny checkpoint
  let blindCkptAnimTimer = null;
  let blindCkptAnimRunning = false;
  let blindCkptAnimStep = 0;

  // ── Init ─────────────────────────────────────────────
  function blindInit() {
    if (blindInitDone) { blindDrawFrame(); return; }
    blindInitDone = true;

    blindCanvas = document.getElementById("blindCanvas");
    if (!blindCanvas) return;
    const size = blindCanvas.parentElement.clientWidth - 32;
    blindCanvas.width  = size;
    blindCanvas.height = size;
    blindCtx = blindCanvas.getContext("2d");

    // Klik na canvas = nastav štart
    blindCanvas.addEventListener("click", e => {
      const r = blindCanvas.getBoundingClientRect();
      const cs = Math.floor(blindCanvas.width / GRID);
      const gx = Math.floor((e.clientX - r.left)  / cs);
      const gy = 7 - Math.floor((e.clientY - r.top) / cs);
      if (gx < 0 || gx > 7 || gy < 0 || gy > 7) return;
      blindAX = gx; blindAY = gy;
      document.getElementById("blind-agent-x").value = gx;
      document.getElementById("blind-agent-y").value = gy;
      blindReset();
    });

    // Tlačidlá
    document.getElementById("btnBlindRun")?.addEventListener("click", blindRun);
    document.getElementById("btnBlindReset")?.addEventListener("click", blindReset);

    // Speed slider
    const speedSlider = document.getElementById("blindSpeed");
    const speedVal    = document.getElementById("blindSpeedVal");
    speedSlider?.addEventListener("input", () => {
      if (speedVal) speedVal.textContent = speedSlider.value;
    });

    // Prepínač env (Simple / Obstacles)
    document.querySelectorAll(".blind-env-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const env = btn.dataset.blindEnv;
        if (env === blindEnv) return;
        blindEnv = env;
        document.querySelectorAll(".blind-env-btn").forEach(b => b.classList.toggle("active", b.dataset.blindEnv === env));
        blindReset();
        blindLoadRewards();
        blindLoadCheckpoints();  // načítaj checkpointy pre nové prostredie
      });
    });

    // Checkpoint slider — posun na konkrétny tréningový krok
    document.getElementById("blindCkptSlider")?.addEventListener("input", e => {
      blindCkptIdx = parseInt(e.target.value, 10);
      updateCkptUI();
      blindFetchCkptPath();
    });

    // Play/Stop
    document.getElementById("btnBlindCkptPlay")?.addEventListener("click", () => {
      if (blindCkptAnimRunning) {
        blindCkptStopPlay();
      } else {
        blindCkptStartPlay();
      }
    });

    // Predchádzajúci checkpoint
    document.getElementById("btnBlindCkptPrev")?.addEventListener("click", () => {
      if (blindCkptIdx > 0) {
        blindCkptIdx--;
        updateCkptUI();
        blindFetchCkptPath();
      }
    });

    // Nasledujúci checkpoint
    document.getElementById("btnBlindCkptNext")?.addEventListener("click", () => {
      if (blindCkptIdx < blindCkpts.length - 1) {
        blindCkptIdx++;
        updateCkptUI();
        blindFetchCkptPath();
      }
    });

    blindDrawFrame();
    blindLoadRewards();
    blindLoadCheckpoints();
  }

  // ── Checkpoint (tréningová fáza) ────────────────────

  function ckptStepLabel(step) {
    if (step === undefined) return "—";
    if (step >= 1_000_000) return (step/1e6).toFixed(1) + "M";
    if (step >= 1000)      return (step/1000).toFixed(0) + "k";
    return String(step);
  }

  function updateCkptUI() {
    const step = blindCkpts[blindCkptIdx];
    const lbl = document.getElementById("blindCkptLabel");
    if (lbl) lbl.textContent = step !== undefined ? ckptStepLabel(step) + " krokov" : "—";
    const sl = document.getElementById("blindCkptSlider");
    if (sl) sl.value = blindCkptIdx;
  }

  async function blindLoadCheckpoints() {
    const sl = document.getElementById("blindCkptSlider");
    if (!sl) return;
    try {
      const res = await fetch(`${API}/blind/checkpoints/${blindEnv}`);
      if (!res.ok) throw new Error("not ok");
      const ckpts = await res.json();
      blindCkpts = Array.isArray(ckpts) ? ckpts : [];
    } catch (e) {
      blindCkpts = [];
    }
    sl.min = 0;
    sl.max = Math.max(0, blindCkpts.length - 1);
    blindCkptIdx = blindCkpts.length > 0 ? blindCkpts.length - 1 : 0;
    updateCkptUI();
    if (blindCkpts.length > 0) {
      await blindFetchCkptPath();
    }
  }

  async function blindFetchCkptPath() {
    blindCkptStopPlay();
    const step = blindCkpts[blindCkptIdx];
    if (step === undefined) return;
    const ax = clamp(Number(document.getElementById("blind-agent-x")?.value ?? 0), 0, 7);
    const ay = clamp(Number(document.getElementById("blind-agent-y")?.value ?? 0), 0, 7);
    const gx = clamp(Number(document.getElementById("blind-goal-x")?.value  ?? 7), 0, 7);
    const gy = clamp(Number(document.getElementById("blind-goal-y")?.value  ?? 7), 0, 7);
    const lbl = document.getElementById("blindCkptLabel");
    if (lbl) lbl.textContent = "Načítava...";
    try {
      const res = await fetch(`${API}/blind/path/${blindEnv}/${ax}/${ay}/${gx}/${gy}/${step}`);
      if (!res.ok) throw new Error("not ok");
      const data = await res.json();
      blindCkptPath = data.path || [];
    } catch (e) {
      blindCkptPath = [];
    }
    blindCkptAnimStep = 0;
    updateCkptUI();
    // Zobraziť prvý krok novej cesty
    if (blindCkptPath.length > 0) {
      blindShowStep(0, blindCkptPath);
    }
  }

  function blindCkptStopPlay() {
    clearTimeout(blindCkptAnimTimer);
    blindCkptAnimRunning = false;
    const btn = document.getElementById("btnBlindCkptPlay");
    if (btn) btn.textContent = "▶ Prehrať";
  }

  function blindCkptStartPlay() {
    if (!blindCkptPath.length) return;
    blindCkptAnimRunning = true;
    blindCkptAnimStep = 0;
    const btn = document.getElementById("btnBlindCkptPlay");
    if (btn) btn.textContent = "⏸ Stop";
    blindCkptAnimTick();
  }

  function blindCkptAnimTick() {
    if (!blindCkptAnimRunning) return;
    if (blindCkptAnimStep >= blindCkptPath.length) {
      blindCkptStopPlay();
      return;
    }
    blindShowStep(blindCkptAnimStep, blindCkptPath);
    blindCkptAnimStep++;
    const delay = Number(document.getElementById("blindSpeed")?.value ?? 900);
    blindCkptAnimTimer = setTimeout(blindCkptAnimTick, delay);
  }

  // ── Načítaj odmeny pre reward chart ─────────────────
  async function blindLoadRewards() {
    try {
      const res = await fetch(`${API}/blind/rewards/${blindEnv}`);
      if (!res.ok) return;
      const data = await res.json();
      if (!data.length) return;
      const labels = data.map(d => d.step);
      const values = data.map(d => d.reward);
      const chartEl = document.getElementById("blindRewardChart");
      if (!chartEl) return;
      if (blindRewardChart) blindRewardChart.destroy();
      blindRewardChart = new Chart(chartEl.getContext("2d"), {
        type: "line",
        data: {
          labels,
          datasets: [{
            label: T("Slepý agent — vyvážená odmena"),
            data: values,
            borderColor: "#7c3aed",
            backgroundColor: "rgba(124,58,237,0.1)",
            borderWidth: 1.5,
            pointRadius: 0,
            tension: 0.3,
          }]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          animation: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { display: false },
            y: { grid: { color: "rgba(128,128,128,0.12)" },
                 ticks: { font: { size: 10 } } }
          }
        }
      });
    } catch (e) { /* backend nie je dostupný */ }
  }

  // ── Spustiť simuláciu ────────────────────────────────
  async function blindRun() {
    blindStop();
    blindCkptStopPlay();
    blindCkptPath = [];
    blindAX = clamp(Number(document.getElementById("blind-agent-x")?.value ?? 0), 0, 7);
    blindAY = clamp(Number(document.getElementById("blind-agent-y")?.value ?? 0), 0, 7);
    blindGX = clamp(Number(document.getElementById("blind-goal-x")?.value  ?? 7), 0, 7);
    blindGY = clamp(Number(document.getElementById("blind-goal-y")?.value  ?? 7), 0, 7);

    document.getElementById("blind-status").textContent = "Načítava...";

    try {
      const res = await fetch(
        `${API}/blind/path/${blindEnv}/${blindAX}/${blindAY}/${blindGX}/${blindGY}`
      );
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      blindPath = data.path || [];
      blindStep = 0;
      blindRunning = true;
      document.getElementById("blind-status").textContent = "Beží...";
      blindAnimate();
    } catch (err) {
      document.getElementById("blind-status").textContent = "Chyba: model nie je natrénovaný";
      blindDrawFrame(); // prázdna mapa
    }
  }

  function blindStop() {
    clearTimeout(blindTimer);
    blindRunning = false;
  }

  function blindReset() {
    blindStop();
    blindPath  = [];
    blindStep  = 0;
    document.getElementById("blind-step").textContent = "0";
    document.getElementById("blind-action").textContent = "—";
    document.getElementById("blind-status").textContent = "Nečinný";
    document.getElementById("blind-visited-count").textContent = "0";
    document.getElementById("blind-mem-h").textContent = "—";
    document.getElementById("blind-mem-c").textContent = "—";
    document.getElementById("blindTraceLog").textContent = "—";
    document.getElementById("blind-output-bars").innerHTML =
      '<div class="net-input-placeholder">Spustite simuláciu</div>';
    const _bog = document.getElementById("blind-obs-grid"); if (_bog) _bog.innerHTML = "";
    clearMemoryBar();
    clearBlindHeatmap();
    resetCompass();
    if (blindHNormChart) { blindHNormChart.destroy(); blindHNormChart = null; }
    blindCkptStopPlay();
    blindDrawFrame();
  }

  function blindAnimate() {
    if (!blindRunning || blindStep >= blindPath.length) {
      const last = blindPath[blindPath.length - 1];
      if (last) {
        const reached = last.x === blindGX && last.y === blindGY;
        document.getElementById("blind-status").textContent =
          reached ? "✅ Cieľ dosiahnutý!" : "⏹ Epizóda skončila";
      }
      blindRunning = false;
      return;
    }
    const delay = Number(document.getElementById("blindSpeed")?.value ?? 900);
    blindShowStep(blindStep, blindPath);
    blindStep++;
    blindTimer = setTimeout(blindAnimate, delay);
  }

  // ── Zobraziť jeden krok ────────────────────────────────
  // path: pole krokov (blindPath alebo blindCkptPath)
  function blindShowStep(idx, path) {
    const activePath = path || blindPath;
    const frame = activePath[idx];
    if (!frame) return;

    // Štatistiky
    document.getElementById("blind-step").textContent = idx;
    document.getElementById("blind-action").textContent = DIR_NAMES[frame.action] || "—";
    document.getElementById("blind-visited-count").textContent = frame.visited?.length ?? 0;

    // Mapa
    blindDrawFrame(frame);

    // Vstupy — kompasová vizualizácia
    renderBlindCompass(frame.obs);

    // LSTM pamäť
    if (frame.memory) {
      document.getElementById("blind-mem-h").textContent = frame.memory.h_norm.toFixed(3);
      document.getElementById("blind-mem-c").textContent = frame.memory.c_norm.toFixed(3);
      // 8×8 heatmapa h-vektoru
      drawBlindHeatmap(frame.memory.h_vals);
      // ‖h‖ norm krivka — zozbieraj normy celej cesty do tohto kroku
      const norms = activePath.slice(0, idx + 1).map(f => f.memory?.h_norm ?? 0);
      drawHNormChart(norms);
    }

    // Výstup siete (logits + probs)
    renderBlindOutput(frame.logits, frame.probs, frame.action);

    // Trace log
    addBlindTrace(idx, frame);
  }

  // ── Vykresliť mriežku s fog-of-war ──────────────────
  function blindDrawFrame(frame) {
    if (!blindCtx || !blindCanvas) return;
    const W  = blindCanvas.width;
    const CS = Math.floor(W / GRID); // cell size

    const canY = y => (7 - y) * CS; // game y → canvas y

    const cx = frame?.x ?? blindAX;
    const cy = frame?.y ?? blindAY;
    const visibleSet = new Set((frame?.visible ?? []).map(([vx,vy]) => `${vx},${vy}`));
    const visitedSet = new Set((frame?.visited ?? []).map(([vx,vy]) => `${vx},${vy}`));

    // Farby témou
    const isDark = document.documentElement.getAttribute("data-theme") === "dark" ||
      (!document.documentElement.getAttribute("data-theme") &&
       window.matchMedia("(prefers-color-scheme: dark)").matches);

    const COL_BG       = isDark ? "#1a1a2e" : "#f8f9fa";
    const COL_VISIBLE  = isDark ? "#2d2d44" : "#ffffff";
    const COL_FOG      = isDark ? "rgba(0,0,0,0.65)" : "rgba(20,20,40,0.52)";
    const COL_VISITED  = isDark ? "rgba(42,120,214,0.18)" : "rgba(42,120,214,0.12)";
    const COL_GRID     = isDark ? "#333355" : "#dde3ec";
    const COL_TRAP     = "rgba(192,57,43,0.22)";

    blindCtx.clearRect(0, 0, W, W);

    for (let gy = 0; gy < GRID; gy++) {
      for (let gx = 0; gx < GRID; gx++) {
        const px = gx * CS;
        const py = canY(gy);
        const key = `${gx},${gy}`;
        const visible = visibleSet.has(key);
        const visited = visitedSet.has(key);
        const isTrapCell = blindEnv === "obstacles" && TRAPS.some(([tx,ty]) => tx===gx && ty===gy);

        // Základná farba bunky
        blindCtx.fillStyle = visible ? COL_VISIBLE : COL_BG;
        blindCtx.fillRect(px, py, CS, CS);

        // Navštívené bunky (modrý odtieň)
        if (visited && !visible) {
          blindCtx.fillStyle = COL_VISITED;
          blindCtx.fillRect(px, py, CS, CS);
        }

        // Pasca (len pre obstacles env, viditeľná len keď visible alebo visited)
        if (blindEnv === "obstacles" && isTrapCell && (visible || visited)) {
          blindCtx.fillStyle = COL_TRAP;
          blindCtx.fillRect(px, py, CS, CS);
          if (visible || visited) {
            blindCtx.font = `${Math.floor(CS * 0.45)}px sans-serif`;
            blindCtx.textAlign = "center";
            blindCtx.textBaseline = "middle";
            blindCtx.fillStyle = visible ? "rgba(192,57,43,0.9)" : "rgba(192,57,43,0.4)";
            blindCtx.fillText("☠", px + CS/2, py + CS/2);
          }
        }

        // Fog overlay na neviditeľné bunky
        if (!visible) {
          blindCtx.fillStyle = COL_FOG;
          blindCtx.fillRect(px, py, CS, CS);
          // Otáznik v tme
          if (!visited) {
            blindCtx.font = `${Math.floor(CS * 0.3)}px sans-serif`;
            blindCtx.textAlign = "center";
            blindCtx.textBaseline = "middle";
            blindCtx.fillStyle = isDark ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.12)";
            blindCtx.fillText("?", px + CS/2, py + CS/2);
          }
        }

        // Mriežka
        blindCtx.strokeStyle = COL_GRID;
        blindCtx.lineWidth = 0.5;
        blindCtx.strokeRect(px, py, CS, CS);
      }
    }

    // Steny (len pre obstacles env)
    if (blindEnv === "obstacles") {
    blindCtx.save();
    blindCtx.strokeStyle = "rgba(192,112,0,0.85)";
    blindCtx.lineWidth = 3;
    blindCtx.lineCap = "round";
    WALLS.forEach(([[ax,ay],[bx,by]]) => {
      const sameCol = ax === bx;
      if (sameCol) {
        // horizontálna stena — medzi (ax,ay) a (ax,ay+1), alebo (ax,ay-1)
        const lowerY = Math.min(ay, by);
        const wx = ax * CS;
        const wy = canY(lowerY + 1) + CS;
        blindCtx.beginPath();
        blindCtx.moveTo(wx, wy);
        blindCtx.lineTo(wx + CS, wy);
        blindCtx.stroke();
      } else {
        // vertikálna stena — medzi (ax,ay) a (ax+1,ay)
        const lowerX = Math.min(ax, bx);
        const wx = (lowerX + 1) * CS;
        const wy = canY(ay);
        blindCtx.beginPath();
        blindCtx.moveTo(wx, wy);
        blindCtx.lineTo(wx, wy + CS);
        blindCtx.stroke();
      }
    });
    blindCtx.restore();
    } // end if blindEnv === "obstacles"

    // Cieľ G
    const gpx = blindGX * CS + CS/2;
    const gpy = canY(blindGY) + CS/2;
    blindCtx.beginPath();
    blindCtx.arc(gpx, gpy, CS * 0.28, 0, Math.PI*2);
    blindCtx.fillStyle = "#16a34a";
    blindCtx.fill();
    blindCtx.font = `bold ${Math.floor(CS * 0.36)}px sans-serif`;
    blindCtx.textAlign = "center";
    blindCtx.textBaseline = "middle";
    blindCtx.fillStyle = "#fff";
    blindCtx.fillText("G", gpx, gpy);

    // Agent A
    const apx = cx * CS + CS/2;
    const apy = canY(cy) + CS/2;
    blindCtx.beginPath();
    blindCtx.arc(apx, apy, CS * 0.28, 0, Math.PI*2);
    blindCtx.fillStyle = "#7c3aed";
    blindCtx.fill();
    blindCtx.font = `bold ${Math.floor(CS * 0.36)}px sans-serif`;
    blindCtx.textAlign = "center";
    blindCtx.textBaseline = "middle";
    blindCtx.fillStyle = "#fff";
    blindCtx.fillText("A", apx, apy);
  }

  // ── Kompasová vizualizácia vstupov (16 bitov) ────────
  // obs: [outOfBounds_U, wall_U, trap_U, goal_U,  outOfBounds_D, wall_D, ..., L..., R...]
  // smery v obs: 0=hore(N), 1=dole(S), 2=vľavo(W), 3=vpravo(E)
  const COMPASS_IDS   = ["compass-N", "compass-S", "compass-W", "compass-E"];
  const COMPASS_ARROWS = ["↑", "↓", "←", "→"];
  const COMPASS_LABELS = ["kraj","stena","pasca","cieľ"];
  const COMPASS_COLORS = ["#6366f1", "#f59e0b", "#ef4444", "#22c55e"];

  function resetCompass() {
    COMPASS_IDS.forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.innerHTML = `<span class="dir-arrow">${COMPASS_ARROWS[COMPASS_IDS.indexOf(id)]}</span><div class="dir-bits">${COMPASS_LABELS.map((_,i) => `<span class="bit-dot"></span>`).join("")}</div>`;
    });
  }

  function renderBlindCompass(obs) {
    if (!obs) return;
    COMPASS_IDS.forEach((id, d) => {
      const el = document.getElementById(id);
      if (!el) return;
      const bits = [obs[d*4+0], obs[d*4+1], obs[d*4+2], obs[d*4+3]];
      const anyActive = bits.some(v => v > 0.5);
      el.style.borderColor = anyActive ? "var(--accent)" : "var(--border)";
      el.style.background  = anyActive ? "var(--accent)1a" : "var(--surface)";
      el.innerHTML = `
        <span class="dir-arrow" style="color:${anyActive ? "var(--accent)" : "var(--ink2)"}">${COMPASS_ARROWS[d]}</span>
        <div class="dir-bits">
          ${bits.map((v,b) => {
            const active = v > 0.5;
            return `<span class="bit-dot${active ? " active-"+b : ""}" title="${COMPASS_LABELS[b]}${active ? " ✓" : ""}"></span>`;
          }).join("")}
        </div>
      `;
    });
  }

  // ── Top-12 najaktívnejších neurónov (horizontálne bary) ────────────
  function drawBlindHeatmap(hVals) {
    const container = document.getElementById("blindTopNeurons");
    if (!container || !hVals || !hVals.length) return;
    container.innerHTML = "";

    const n = Math.min(hVals.length, 64);
    const maxV = Math.max(...hVals.slice(0, n).map(Math.abs)) || 1;

    // Zoraď neurony podľa absolútnej hodnoty zostupne, vezmi top 12
    const indexed = Array.from({length: n}, (_, i) => ({ i, v: hVals[i] }));
    indexed.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    const top = indexed.slice(0, 12);

    top.forEach(({ i, v }) => {
      const norm = v / maxV;           // −1 … +1
      const pct  = Math.abs(norm) * 100;
      const isPos = v >= 0;
      const barColor = isPos ? "#7c3aed" : "#dc2626";
      const barColorLight = isPos ? "rgba(124,58,237,0.18)" : "rgba(220,38,38,0.18)";
      const sign = isPos ? "+" : "−";

      const row = document.createElement("div");
      row.style.cssText = "display:grid;grid-template-columns:38px 1fr 44px;align-items:center;gap:5px;height:16px";
      row.innerHTML = `
        <span style="font-size:0.67rem;font-family:var(--mono);color:var(--muted);text-align:right">n${String(i).padStart(2,'0')}</span>
        <div style="position:relative;height:10px;background:var(--surface);border-radius:3px;overflow:hidden;border:1px solid var(--border)">
          <div style="position:absolute;top:0;left:0;height:100%;width:${pct.toFixed(1)}%;background:${barColor};border-radius:3px;transition:width 0.15s ease"></div>
        </div>
        <span style="font-size:0.67rem;font-family:var(--mono);color:${barColor};font-weight:600;text-align:right;white-space:nowrap">${sign}${Math.abs(v).toFixed(2)}</span>
      `;
      container.appendChild(row);
    });
  }

  function clearBlindHeatmap() {
    const container = document.getElementById("blindTopNeurons");
    if (!container) return;
    container.innerHTML = `<div style="font-size:0.71rem;color:var(--muted);font-style:italic">Spustite simuláciu</div>`;
  }

  // ── ‖h‖ norm krivka počas epizódy ────────────────
  function drawHNormChart(norms) {
    const chartEl = document.getElementById("blindHNormChart");
    if (!chartEl) return;
    const labels = norms.map((_, i) => i);
    if (blindHNormChart) {
      // Rýchla aktualizácia bez destroy
      blindHNormChart.data.labels = labels;
      blindHNormChart.data.datasets[0].data = norms;
      blindHNormChart.update("none");
      return;
    }
    blindHNormChart = new Chart(chartEl.getContext("2d"), {
      type: "line",
      data: {
        labels,
        datasets: [{
          data: norms,
          borderColor: "#7c3aed",
          backgroundColor: "rgba(124,58,237,0.08)",
          borderWidth: 1.5,
          pointRadius: 0,
          fill: true,
          tension: 0.35,
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        animation: false,
        plugins: { legend: { display: false }, tooltip: {
          callbacks: { label: ctx => `‖h‖ = ${ctx.parsed.y.toFixed(3)}` }
        }},
        scales: {
          x: { display: false },
          y: {
            min: 0,
            grid: { color: "rgba(128,128,128,0.1)" },
            ticks: { font: { size: 9 }, maxTicksLimit: 4 }
          }
        }
      }
    });
  }

  // ── Výstup siete ────────────────────────────────────
  function renderBlindOutput(logits, probs, bestAction) {
    const container = document.getElementById("blind-output-bars");
    if (!container || !logits) return;
    container.innerHTML = "";
    const maxL = Math.max(...logits.map(Math.abs)) || 1;
    DIR_NAMES.forEach((name, i) => {
      const isBest = i === bestAction;
      const row = document.createElement("div");
      row.className = "net-out-row" + (isBest ? " best-action" : "");
      row.innerHTML = `
        <span class="net-out-label">${name}</span>
        <div class="net-out-bar-wrap">
          <div class="net-out-bar" style="width:${Math.abs(probs[i]*100).toFixed(1)}%"></div>
        </div>
        <span class="net-out-logit">${logits[i].toFixed(2)}</span>
        <span class="net-out-prob">${(probs[i]*100).toFixed(1)}%</span>
      `;
      container.appendChild(row);
    });
  }

  // ── LSTM memory bar ──────────────────────────────────
  function drawMemoryBar(hVals) {
    const canvas = document.getElementById("blindMemoryBar");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    canvas.width  = canvas.offsetWidth * (window.devicePixelRatio || 1);
    canvas.height = 48 * (window.devicePixelRatio || 1);
    ctx.scale(window.devicePixelRatio || 1, window.devicePixelRatio || 1);
    const W = canvas.offsetWidth, H = 48;
    ctx.clearRect(0, 0, W, H);
    if (!hVals || !hVals.length) return;

    const n = hVals.length;
    const bw = W / n;
    const maxV = Math.max(...hVals.map(Math.abs)) || 1;

    hVals.forEach((v, i) => {
      const norm = v / maxV;
      const barH = Math.abs(norm) * (H * 0.42);
      const x = i * bw + 1;
      const bColor = v >= 0 ? "rgba(124,58,237,0.75)" : "rgba(220,80,80,0.75)";
      const y = v >= 0 ? H/2 - barH : H/2;
      ctx.fillStyle = bColor;
      ctx.fillRect(x, y, bw - 2, barH);
    });

    // Stredová čiara
    ctx.strokeStyle = "rgba(128,128,128,0.3)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, H/2);
    ctx.lineTo(W, H/2);
    ctx.stroke();
  }

  function clearMemoryBar() {
    const canvas = document.getElementById("blindMemoryBar");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  // ── Trace log ─────────────────────────────────────────
  function addBlindTrace(idx, frame) {
    const log = document.getElementById("blindTraceLog");
    if (!log) return;
    if (idx === 0) log.innerHTML = "";
    const line = document.createElement("div");
    line.style.cssText = "padding:1px 0;border-bottom:1px solid var(--border)";
    line.innerHTML = `<span style="color:var(--muted)">${String(idx).padStart(2,"0")}</span> `+
      `(${frame.x},${frame.y}) ${DIR_NAMES[frame.action]} ` +
      `<span style="color:var(--muted);font-size:0.68rem">${(frame.probs[frame.action]*100).toFixed(0)}%</span>`;
    log.appendChild(line);
    log.scrollTop = log.scrollHeight;
  }

  // Exportuj blindInit do globálneho scope
  window.blindInit = blindInit;

})(); // koniec IIFE
